import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from alembic import command
from sqlalchemy import inspect, select
from sqlalchemy.orm import Session

from auth_helpers import register_and_verify
from app.api.v1.endpoints import resumes as resumes_endpoint
from app.core.config import get_settings
from app.main import app
from app.models import Candidate, Notification, Resume, UploadBatch
from app.repositories.resume_repository import ResumeRepository
from app.services.notification_service import (
    emit_notifications_in_tx,
    sanitize_action_url,
)
from app.services.pdf_extraction_service import PDFExtractionService
from app.services.resume_service import ResumeService
from app.storage.local_storage import LocalFileStorage


def _register_and_login(
    client, email: str, org_name: str, password: str = "StrongPass!123"
):
    reg = register_and_verify(
        client, email=email, password=password, organization_name=org_name
    )
    login = client.post(
        "/auth/login", json={"email": email, "password": password}
    )
    assert login.status_code == 200
    return reg, {"Authorization": f"Bearer {login.json()['access_token']}"}


def _create_recruiter(
    client,
    admin_headers: dict[str, str],
    email: str,
    password: str = "RecruiterPass!123",
):
    res = client.post(
        "/users",
        json={"email": email, "password": password, "role": "recruiter"},
        headers=admin_headers,
    )
    assert res.status_code == 201
    login = client.post(
        "/auth/login", json={"email": email, "password": password}
    )
    assert login.status_code == 200
    return res.json(), {"Authorization": f"Bearer {login.json()['access_token']}"}


def _seed_candidate_on_job(
    db_session, *, org_id, job_id, uploaded_by_user_id, full_name="Ada Lovelace"
):
    candidate = Candidate(
        org_id=org_id,
        full_name=full_name,
        email=f"{full_name.lower().replace(' ', '.')}@example.com",
    )
    batch = UploadBatch(
        org_id=org_id,
        job_id=job_id,
        uploaded_by_user_id=uploaded_by_user_id,
        total_files=1,
        accepted_files=1,
        rejected_files=0,
        completed_files=1,
        failed_files=0,
    )
    db_session.add_all([candidate, batch])
    db_session.flush()
    resume = Resume(
        org_id=org_id,
        job_id=job_id,
        candidate_id=candidate.id,
        upload_batch_id=batch.id,
        original_filename="ada.pdf",
        storage_key=f"resumes/{org_id}/{candidate.id}.pdf",
        mime_type="application/pdf",
        file_size=1234,
        sha256_hash="a" * 64,
        processing_status="completed",
    )
    db_session.add(resume)
    db_session.commit()
    db_session.refresh(candidate)
    return candidate


@pytest.fixture()
def resume_notification_env(client, db_session, tmp_path):
    base_settings = get_settings()
    settings = base_settings.model_copy(
        update={
            "upload_dir": tmp_path / "uploads",
            "max_resume_file_size_bytes": 100_000,
            "max_resume_files_per_upload": 3,
            "max_resume_pages": 3,
            "max_extracted_text_chars": 1000,
        }
    )
    env = SimpleNamespace(
        settings=settings,
        upload_dir=tmp_path / "uploads",
        dispatched=[],
        on_dispatch=None,
    )

    def dispatcher(resume_id: uuid.UUID) -> None:
        env.dispatched.append(resume_id)
        if env.on_dispatch is not None:
            env.on_dispatch(resume_id)

    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[resumes_endpoint.get_task_dispatcher] = (
        lambda: dispatcher
    )
    try:
        yield env
    finally:
        app.dependency_overrides.pop(get_settings, None)
        app.dependency_overrides.pop(
            resumes_endpoint.get_task_dispatcher, None
        )


def test_notifications_migration_roundtrip(alembic_config, test_engine):
    try:
        command.downgrade(alembic_config, "0008_templates")
        assert "notifications" not in set(inspect(test_engine).get_table_names())
    finally:
        command.upgrade(alembic_config, "head")
    assert "notifications" in set(inspect(test_engine).get_table_names())


def test_action_url_sanitization():
    assert sanitize_action_url("/jobs/123") == "/jobs/123"
    assert sanitize_action_url("/candidates/abc?tab=workflow") == "/candidates/abc?tab=workflow"
    assert sanitize_action_url("//evil.example.com") is None
    assert sanitize_action_url("https://evil.example.com") is None
    assert sanitize_action_url("/foo\\bar") is None
    assert sanitize_action_url(None) is None


def test_job_and_interview_and_workflow_events_generate_targeted_notifications(
    client, db_session
):
    admin, admin_headers = _register_and_login(
        client, "notif-admin@example.com", "Notif Org"
    )
    recruiter, rec_headers = _create_recruiter(
        client, admin_headers, "notif-rec@example.com"
    )

    # Newly added team member receives a welcome notification; the admin actor does not.
    rec_welcome = client.get(
        "/api/v1/notifications", headers=rec_headers
    ).json()
    assert rec_welcome["total"] == 1
    assert rec_welcome["items"][0]["notification_type"] == "team_member_added"
    assert rec_welcome["items"][0]["action_url"] == "/dashboard"
    assert (
        client.get("/api/v1/notifications/unread-count", headers=admin_headers).json()[
            "unread_count"
        ]
        == 0
    )
    assert (
        client.patch("/api/v1/notifications/read-all", headers=rec_headers).status_code
        == 200
    )

    # Admin creates a job -> sole admin should NOT receive a self-notification
    admin_job_res = client.post(
        "/api/v1/jobs",
        json={"title": "Admin Owned Role", "description": "Build things"},
        headers=admin_headers,
    )
    assert admin_job_res.status_code == 201
    admin_job_id = admin_job_res.json()["id"]
    assert (
        client.get("/api/v1/notifications/unread-count", headers=admin_headers).json()[
            "unread_count"
        ]
        == 0
    )

    # Recruiter creates a job -> admin receives job_created, recruiter does not
    rec_job_res = client.post(
        "/api/v1/jobs",
        json={"title": "Recruiter Role", "description": "Hire engineers"},
        headers=rec_headers,
    )
    assert rec_job_res.status_code == 201
    rec_job_id = rec_job_res.json()["id"]
    admin_notifs = client.get("/api/v1/notifications", headers=admin_headers).json()
    assert admin_notifs["total"] == 1
    assert admin_notifs["items"][0]["notification_type"] == "job_created"
    assert admin_notifs["items"][0]["action_url"] == f"/jobs/{rec_job_id}"
    assert (
        client.get("/api/v1/notifications/unread-count", headers=rec_headers).json()[
            "unread_count"
        ]
        == 0
    )

    # Admin closes and then reopens recruiter's job -> recruiter receives job_status_changed
    close_res = client.patch(
        f"/api/v1/jobs/{rec_job_id}",
        json={"status": "closed"},
        headers=admin_headers,
    )
    assert close_res.status_code == 200
    reopen_res = client.patch(
        f"/api/v1/jobs/{rec_job_id}",
        json={"status": "open"},
        headers=admin_headers,
    )
    assert reopen_res.status_code == 200

    # Admin archives recruiter's job -> recruiter receives job_archived
    arch_res = client.delete(
        f"/api/v1/jobs/{rec_job_id}", headers=admin_headers
    )
    assert arch_res.status_code == 204
    rec_job_notifs = client.get("/api/v1/notifications", headers=rec_headers).json()
    rec_types = [item["notification_type"] for item in rec_job_notifs["items"]]
    assert rec_types.count("job_status_changed") == 2
    assert rec_types.count("job_archived") == 1

    # Seed candidate on admin-owned job
    candidate = _seed_candidate_on_job(
        db_session,
        org_id=admin["org_id"],
        job_id=admin_job_id,
        uploaded_by_user_id=admin["id"],
    )

    # Admin schedules interview assigned to recruiter -> recruiter gets interview_scheduled
    when = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()
    iv_res = client.post(
        "/api/v1/interviews",
        json={
            "candidate_id": str(candidate.id),
            "job_id": admin_job_id,
            "title": "System Design",
            "interview_round": "system_design",
            "interview_type": "video",
            "scheduled_at": when,
            "duration_minutes": 60,
            "interviewer_user_id": recruiter["id"],
        },
        headers=admin_headers,
    )
    assert iv_res.status_code == 201
    iv_id = iv_res.json()["id"]

    # Recruiter reschedules & completes interview -> admin (creator) is notified
    new_when = (datetime.now(timezone.utc) + timedelta(days=3)).isoformat()
    resched = client.patch(
        f"/api/v1/interviews/{iv_id}",
        json={"scheduled_at": new_when},
        headers=rec_headers,
    )
    assert resched.status_code == 200
    done = client.patch(
        f"/api/v1/interviews/{iv_id}/status",
        json={"status": "completed"},
        headers=rec_headers,
    )
    assert done.status_code == 200

    # Recruiter shortlists, removes, re-shortlists, and records hiring decisions on admin's job
    s1 = client.post(
        f"/api/v1/jobs/{admin_job_id}/candidates/{candidate.id}/shortlist",
        headers=rec_headers,
    )
    assert s1.status_code in (200, 201)
    # Repeat shortlist is idempotent -> no duplicate notification
    s_dup = client.post(
        f"/api/v1/jobs/{admin_job_id}/candidates/{candidate.id}/shortlist",
        headers=rec_headers,
    )
    assert s_dup.status_code == 200

    rem = client.delete(
        f"/api/v1/jobs/{admin_job_id}/candidates/{candidate.id}/shortlist",
        headers=rec_headers,
    )
    assert rem.status_code in (200, 204)

    st = client.patch(
        f"/api/v1/jobs/{admin_job_id}/candidates/{candidate.id}/status",
        json={"status": "shortlisted"},
        headers=rec_headers,
    )
    assert st.status_code == 200

    dec = client.post(
        f"/api/v1/jobs/{admin_job_id}/candidates/{candidate.id}/decisions",
        json={"decision": "move_to_interview"},
        headers=rec_headers,
    )
    assert dec.status_code == 201

    admin_all = client.get(
        "/api/v1/notifications?page_size=50", headers=admin_headers
    ).json()
    admin_types = [n["notification_type"] for n in admin_all["items"]]
    assert "job_created" in admin_types
    assert "interview_rescheduled" in admin_types
    assert "interview_completed" in admin_types
    assert admin_types.count("candidate_shortlisted") == 1
    assert "candidate_removed_from_shortlist" in admin_types
    assert "candidate_status_changed" in admin_types
    assert "hiring_decision_recorded" in admin_types

    rec_all = client.get(
        "/api/v1/notifications?page_size=50", headers=rec_headers
    ).json()
    rec_types_all = [n["notification_type"] for n in rec_all["items"]]
    assert "interview_scheduled" in rec_types_all


def test_notifications_api_crud_filters_pagination_and_isolation(
    client, db_session
):
    admin_a, headers_a = _register_and_login(
        client, "iso-a@example.com", "Org A"
    )
    rec_a, headers_rec_a = _create_recruiter(
        client, headers_a, "iso-rec-a@example.com"
    )
    _, headers_b = _register_and_login(client, "iso-b@example.com", "Org B")

    # Unauthenticated request returns 401
    assert client.get("/api/v1/notifications").status_code == 401
    assert client.get("/api/v1/notifications/unread-count").status_code == 401
    assert client.patch("/api/v1/notifications/read-all").status_code == 401
    assert client.delete("/api/v1/notifications").status_code == 401

    # Recruiter creates 3 jobs so admin A receives 3 notifications
    for i in range(3):
        r = client.post(
            "/api/v1/jobs",
            json={"title": f"Role {i}", "description": "Desc"},
            headers=headers_rec_a,
        )
        assert r.status_code == 201

    # Pagination & newest-first
    page1 = client.get(
        "/api/v1/notifications?page=1&page_size=2", headers=headers_a
    ).json()
    assert page1["total"] == 3
    assert page1["unread_count"] == 3
    assert len(page1["items"]) == 2
    assert page1["has_next"] is True
    assert page1["has_previous"] is False

    target_id = page1["items"][0]["id"]

    # Search filter
    searched = client.get(
        "/api/v1/notifications?search=Role%202", headers=headers_a
    ).json()
    assert searched["total"] == 1

    # Recipient isolation (same org, different user) & tenant isolation (other org)
    assert (
        client.get(
            f"/api/v1/notifications/{target_id}", headers=headers_rec_a
        ).status_code
        == 404
    )
    assert (
        client.patch(
            f"/api/v1/notifications/{target_id}/read", headers=headers_rec_a
        ).status_code
        == 404
    )
    assert (
        client.delete(
            f"/api/v1/notifications/{target_id}", headers=headers_rec_a
        ).status_code
        == 404
    )
    assert (
        client.get(
            f"/api/v1/notifications/{target_id}", headers=headers_b
        ).status_code
        == 404
    )

    # Mark single notification read (idempotent)
    read_res = client.patch(
        f"/api/v1/notifications/{target_id}/read", headers=headers_a
    )
    assert read_res.status_code == 200
    assert read_res.json()["is_read"] is True
    assert read_res.json()["read_at"] is not None

    # Read / unread filters
    unread_list = client.get(
        "/api/v1/notifications?status=unread", headers=headers_a
    ).json()
    assert unread_list["total"] == 2
    assert unread_list["unread_count"] == 2
    read_list = client.get(
        "/api/v1/notifications?status=read", headers=headers_a
    ).json()
    assert read_list["total"] == 1

    # Mark all read
    mark_all = client.patch(
        "/api/v1/notifications/read-all", headers=headers_a
    ).json()
    assert mark_all["updated_count"] == 2
    assert mark_all["unread_count"] == 0

    # Delete
    del_res = client.delete(
        f"/api/v1/notifications/{target_id}", headers=headers_a
    )
    assert del_res.status_code == 204
    assert (
        client.get(
            f"/api/v1/notifications/{target_id}", headers=headers_a
        ).status_code
        == 404
    )

    # Clear all only removes the current user's notifications.
    assert (
        client.get(
            "/api/v1/notifications", headers=headers_rec_a
        ).json()["total"]
        == 1
    )
    clear_res = client.delete("/api/v1/notifications", headers=headers_a)
    assert clear_res.status_code == 204
    cleared_a = client.get("/api/v1/notifications", headers=headers_a).json()
    assert cleared_a["total"] == 0
    assert cleared_a["unread_count"] == 0
    assert (
        client.get(
            "/api/v1/notifications", headers=headers_rec_a
        ).json()["total"]
        == 1
    )

    # Dedupe key prevents duplicate inserts cleanly inside tx
    first = emit_notifications_in_tx(
        db_session,
        org_id=admin_a["org_id"],
        actor_user_id=rec_a["id"],
        recipient_user_ids=[admin_a["id"]],
        notification_type="job_created",
        title="Deduped",
        message="Once",
        dedupe_key="unit:dedupe:1",
    )
    db_session.commit()
    second = emit_notifications_in_tx(
        db_session,
        org_id=admin_a["org_id"],
        actor_user_id=rec_a["id"],
        recipient_user_ids=[admin_a["id"]],
        notification_type="job_created",
        title="Deduped",
        message="Twice",
        dedupe_key="unit:dedupe:1",
    )
    db_session.commit()
    assert first == 1
    assert second == 0
    rows = list(
        db_session.scalars(
            select(Notification).where(
                Notification.dedupe_key == "unit:dedupe:1"
            )
        )
    )
    assert len(rows) == 1


def test_candidate_added_and_resume_processing_notifications(
    client, db_session, resume_notification_env, make_pdf
):
    admin, admin_headers = _register_and_login(
        client, "resume-notif-admin@example.com", "Resume Notif Org"
    )
    recruiter, rec_headers = _create_recruiter(
        client, admin_headers, "resume-notif-rec@example.com"
    )
    assert (
        client.delete("/api/v1/notifications", headers=rec_headers).status_code
        == 204
    )

    job_res = client.post(
        "/api/v1/jobs",
        json={"title": "Platform Engineer", "description": "Build systems."},
        headers=admin_headers,
    )
    assert job_res.status_code == 201
    job_id = job_res.json()["id"]

    def fail_dispatch(resume_id: uuid.UUID) -> None:
        raise RuntimeError(f"queue unavailable for {resume_id}")

    resume_notification_env.on_dispatch = fail_dispatch
    failed_upload = client.post(
        f"/api/v1/jobs/{job_id}/resumes",
        headers=rec_headers,
        files=[
            (
                "files",
                ("ada.pdf", make_pdf(["Ada Lovelace\nPython"]), "application/pdf"),
            )
        ],
    )
    assert failed_upload.status_code == 201, failed_upload.text
    failed_resume_id = failed_upload.json()["results"][0]["resume_id"]

    rec_after_failed = client.get(
        "/api/v1/notifications", headers=rec_headers
    ).json()
    assert rec_after_failed["total"] == 1
    rec_failed_item = rec_after_failed["items"][0]
    assert rec_failed_item["notification_type"] == "resume_processing_failed"
    assert rec_failed_item["action_url"] == f"/resumes/{failed_resume_id}"
    assert rec_failed_item["related_entity_type"] == "candidate"

    admin_after_failed = client.get(
        "/api/v1/notifications", headers=admin_headers
    ).json()
    assert admin_after_failed["total"] == 2
    admin_types_after_failed = [
        item["notification_type"] for item in admin_after_failed["items"]
    ]
    assert admin_types_after_failed.count("candidate_added") == 1
    assert admin_types_after_failed.count("resume_processing_failed") == 1
    candidate_added_item = next(
        item
        for item in admin_after_failed["items"]
        if item["notification_type"] == "candidate_added"
    )
    assert candidate_added_item["action_url"].startswith("/candidates/")

    resume_notification_env.on_dispatch = None
    completed_upload = client.post(
        f"/api/v1/jobs/{job_id}/resumes",
        headers=rec_headers,
        files=[
            (
                "files",
                ("grace.pdf", make_pdf(["Grace Hopper\nPython"]), "application/pdf"),
            )
        ],
    )
    assert completed_upload.status_code == 201, completed_upload.text
    completed_resume_id = uuid.UUID(
        completed_upload.json()["results"][0]["resume_id"]
    )

    service = ResumeService(
        ResumeRepository(db_session),
        storage=LocalFileStorage(resume_notification_env.upload_dir),
        extractor=PDFExtractionService(
            max_pages=resume_notification_env.settings.max_resume_pages,
            max_extracted_text_chars=(
                resume_notification_env.settings.max_extracted_text_chars
            ),
        ),
        settings=resume_notification_env.settings,
    )
    assert service.process_resume(completed_resume_id) == "completed"
    assert service.process_resume(completed_resume_id) == "already_completed"

    rec_after_completed = client.get(
        "/api/v1/notifications", headers=rec_headers
    ).json()
    rec_types = [
        item["notification_type"] for item in rec_after_completed["items"]
    ]
    assert rec_after_completed["total"] == 2
    assert rec_types.count("resume_processing_completed") == 1
    assert rec_types.count("resume_processing_failed") == 1
    assert "candidate_added" not in rec_types

    admin_after_completed = client.get(
        "/api/v1/notifications", headers=admin_headers
    ).json()
    admin_types = [
        item["notification_type"] for item in admin_after_completed["items"]
    ]
    assert admin_after_completed["total"] == 4
    assert admin_types.count("candidate_added") == 2
    assert admin_types.count("resume_processing_completed") == 1
    assert admin_types.count("resume_processing_failed") == 1
    assert admin["org_id"] == recruiter["org_id"] == job_res.json()["org_id"]
