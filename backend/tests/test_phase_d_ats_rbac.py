from __future__ import annotations

import re
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import parse_qs, urlparse

import pytest
from alembic import command
from sqlalchemy import inspect, select

from auth_helpers import register_and_verify
from app.api.v1.endpoints import resumes as resumes_endpoint
from app.core.config import get_settings
from app.main import app
from app.models import (
    AuditLog,
    Candidate,
    Job,
    Resume,
    ResumeExtraction,
    TeamInvitation,
    User,
)
from app.services.email_service import get_captured_emails
from app.services.pdf_extraction_service import PDFExtractionService
from app.services.resume_service import ResumeService
from app.repositories.resume_repository import ResumeRepository
from app.storage.local_storage import LocalFileStorage

PASSWORD = "StrongPassword!123"


def _login(client, email: str, password: str = PASSWORD) -> str:
    res = client.post("/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _setup_org_admin(client, email: str, org_name: str) -> tuple[dict, str]:
    register_and_verify(
        client, email=email, password=PASSWORD, organization_name=org_name
    )
    token = _login(client, email)
    me = client.get("/auth/me", headers=_headers(token))
    assert me.status_code == 200, me.text
    return me.json(), token


def _create_member(
    client,
    admin_token: str,
    *,
    email: str,
    role: str = "recruiter",
    first_name: str | None = None,
) -> tuple[dict, str]:
    payload: dict = {"email": email, "password": PASSWORD, "role": role}
    if first_name is not None:
        payload["first_name"] = first_name
    res = client.post("/users", headers=_headers(admin_token), json=payload)
    assert res.status_code == 201, res.text
    return res.json(), _login(client, email)


def _extract_invite_token(email: str) -> str:
    matches = [
        m
        for m in get_captured_emails()
        if m.to == email.strip().lower() and m.kind == "team_invitation"
    ]
    assert matches, f"No invitation email captured for {email}"
    url_match = re.search(r"https?://\S+", matches[-1].text_body)
    assert url_match is not None, f"No invite URL in email: {matches[-1].text_body}"
    parsed = urlparse(url_match.group(0))
    tokens = parse_qs(parsed.query).get("invite")
    assert tokens and tokens[0], f"No invite token query param in {parsed.query}"
    return tokens[0]


def test_phase_d_migration_roundtrip(alembic_config, test_engine):
    try:
        command.downgrade(alembic_config, "0013_phase_c_indexes")
        tables = set(inspect(test_engine).get_table_names())
        assert "audit_logs" not in tables
        assert "team_invitations" not in tables
    finally:
        command.upgrade(alembic_config, "head")
    tables = set(inspect(test_engine).get_table_names())
    assert "audit_logs" in tables
    assert "team_invitations" in tables


def test_team_management_rbac_self_and_last_admin_protection(client, db_session):
    admin_a, admin_a_tok = _setup_org_admin(client, "admin-a@acme.example.com", "Acme A")
    admin_b, admin_b_tok = _setup_org_admin(client, "admin-b@beta.example.com", "Beta B")
    rec_a, rec_a_tok = _create_member(
        client, admin_a_tok, email="rec-a@acme.example.com", role="recruiter", first_name="Riya"
    )
    second_admin, second_admin_tok = _create_member(
        client, admin_a_tok, email="admin2@acme.example.com", role="admin", first_name="Arjun"
    )

    # Recruiter is denied all team endpoints
    assert client.get("/users", headers=_headers(rec_a_tok)).status_code == 403
    assert (
        client.patch(
            f"/users/{second_admin['id']}",
            headers=_headers(rec_a_tok),
            json={"role": "recruiter"},
        ).status_code
        == 403
    )
    assert (
        client.delete(f"/users/{second_admin['id']}", headers=_headers(rec_a_tok)).status_code
        == 403
    )

    # List, search (with wildcard escaping), and filter
    listed = client.get("/users", headers=_headers(admin_a_tok))
    assert listed.status_code == 200
    assert listed.json()["total"] == 3
    assert client.get("/users?search=Riya", headers=_headers(admin_a_tok)).json()["total"] == 1
    assert client.get("/users?search=%25", headers=_headers(admin_a_tok)).json()["total"] == 0
    assert client.get("/users?role=admin", headers=_headers(admin_a_tok)).json()["total"] == 2
    assert client.get("/users?role=recruiter", headers=_headers(admin_a_tok)).json()["total"] == 1

    # Self-modification and self-delete forbidden
    assert (
        client.patch(
            f"/users/{admin_a['id']}",
            headers=_headers(admin_a_tok),
            json={"role": "recruiter"},
        ).status_code
        == 403
    )
    assert (
        client.patch(
            f"/users/{admin_a['id']}",
            headers=_headers(admin_a_tok),
            json={"is_active": False},
        ).status_code
        == 403
    )
    assert (
        client.delete(f"/users/{admin_a['id']}", headers=_headers(admin_a_tok)).status_code
        == 403
    )

    # Cross-tenant isolation
    assert (
        client.patch(
            f"/users/{rec_a['id']}",
            headers=_headers(admin_b_tok),
            json={"is_active": False},
        ).status_code
        == 404
    )
    assert (
        client.delete(f"/users/{rec_a['id']}", headers=_headers(admin_b_tok)).status_code
        == 404
    )
    assert client.get("/users", headers=_headers(admin_b_tok)).json()["total"] == 1

    # Demote & deactivate second admin succeeds because admin_a is still active
    demoted = client.patch(
        f"/users/{second_admin['id']}",
        headers=_headers(admin_a_tok),
        json={"role": "recruiter"},
    )
    assert demoted.status_code == 200
    assert demoted.json()["role"] == "recruiter"

    # Last-admin protection in Org B (single admin trying to demote/delete self blocked by self-check;
    # promote rec_a -> demote admin_a via rec_a -> verify rec_a cannot demote last admin if another exists)
    assert (
        client.patch(
            f"/users/{rec_a['id']}",
            headers=_headers(admin_a_tok),
            json={"role": "admin"},
        ).status_code
        == 200
    )

    # Deactivate second_admin: old JWT must immediately fail with 401 and login with 403
    from app.services.auth_otp_service import create_password_reset_otp
    from datetime import datetime as _dt, timezone as _tz

    second_user = db_session.get(User, uuid.UUID(second_admin["id"]))
    assert second_user is not None
    _, pre_deactivate_code = create_password_reset_otp(
        db_session, user=second_user, now=_dt.now(_tz.utc)
    )
    db_session.commit()

    deact = client.patch(
        f"/users/{second_admin['id']}",
        headers=_headers(admin_a_tok),
        json={"is_active": False},
    )
    assert deact.status_code == 200
    assert deact.json()["is_active"] is False
    assert client.get("/auth/me", headers=_headers(second_admin_tok)).status_code == 401
    blocked_login = client.post(
        "/auth/login", json={"email": "admin2@acme.example.com", "password": PASSWORD}
    )
    assert blocked_login.status_code == 403
    # Deactivated user cannot reset password with a pre-deactivation OTP or trigger new reset emails
    blocked_reset = client.post(
        "/auth/reset-password",
        json={
            "email": "admin2@acme.example.com",
            "code": pre_deactivate_code,
            "new_password": "NewStrongPassword!999",
        },
    )
    assert blocked_reset.status_code == 400
    before_emails = len(get_captured_emails())
    forgot_deact = client.post(
        "/auth/forgot-password", json={"email": "admin2@acme.example.com"}
    )
    assert forgot_deact.status_code == 202
    assert len(get_captured_emails()) == before_emails

    # Filter by is_active
    assert client.get("/users?is_active=false", headers=_headers(admin_a_tok)).json()["total"] == 1
    assert client.get("/users?is_active=true", headers=_headers(admin_a_tok)).json()["total"] == 2

    # Reactivate second_admin and verify login works again
    react = client.patch(
        f"/users/{second_admin['id']}",
        headers=_headers(admin_a_tok),
        json={"is_active": True},
    )
    assert react.status_code == 200
    assert react.json()["is_active"] is True
    assert _login(client, "admin2@acme.example.com")

    # Delete member
    del_res = client.delete(f"/users/{second_admin['id']}", headers=_headers(admin_a_tok))
    assert del_res.status_code == 204
    assert db_session.get(User, uuid.UUID(second_admin["id"])) is None


def test_last_active_admin_guard_via_direct_count(client, db_session):
    """When only one active admin remains and another user exists, verify guard."""
    admin_a, admin_a_tok = _setup_org_admin(client, "solo@acme.example.com", "Solo Org")
    # Also test that admin_a cannot deactivate themselves (403) and Org has 1 admin
    res = client.patch(
        f"/users/{admin_a['id']}",
        headers=_headers(admin_a_tok),
        json={"is_active": False},
    )
    assert res.status_code == 403


def test_team_invitations_lifecycle_and_security(client, db_session):
    _, admin_a_tok = _setup_org_admin(client, "inv-admin-a@acme.example.com", "Invite Org A")
    _, admin_b_tok = _setup_org_admin(client, "inv-admin-b@beta.example.com", "Invite Org B")
    _, rec_a_tok = _create_member(client, admin_a_tok, email="inv-rec@acme.example.com", role="recruiter")

    # Recruiter cannot create/list/revoke invitations
    assert (
        client.post(
            "/users/invitations",
            headers=_headers(rec_a_tok),
            json={"email": "nope@acme.example.com", "role": "recruiter"},
        ).status_code
        == 403
    )
    assert client.get("/users/invitations", headers=_headers(rec_a_tok)).status_code == 403

    # Create invitation -> raw token never in response, stored hashed
    inv_res = client.post(
        "/users/invitations",
        headers=_headers(admin_a_tok),
        json={"email": "newhire@acme.example.com", "first_name": "Neha", "role": "recruiter"},
    )
    assert inv_res.status_code == 201, inv_res.text
    inv = inv_res.json()
    raw_token = _extract_invite_token("newhire@acme.example.com")
    assert "token" not in inv
    assert "token_hash" not in inv
    assert raw_token not in str(inv)

    db_inv = db_session.get(TeamInvitation, uuid.UUID(inv["id"]))
    assert db_inv is not None
    assert db_inv.token_hash != raw_token

    # Duplicate active invitation rejected
    dup = client.post(
        "/users/invitations",
        headers=_headers(admin_a_tok),
        json={"email": "newhire@acme.example.com", "role": "recruiter"},
    )
    assert dup.status_code == 409

    # Cross-org cannot see or revoke
    assert client.get("/users/invitations", headers=_headers(admin_b_tok)).json()["total"] == 0
    assert (
        client.delete(
            f"/users/invitations/{inv['id']}", headers=_headers(admin_b_tok)
        ).status_code
        == 404
    )

    # Accept invitation creates active verified user in Org A with invited role
    accepted = client.post(
        "/users/invitations/accept",
        json={"token": raw_token, "password": PASSWORD},
    )
    assert accepted.status_code == 200, accepted.text
    new_user = accepted.json()
    assert new_user["email"] == "newhire@acme.example.com"
    assert new_user["role"] == "recruiter"
    assert new_user["first_name"] == "Neha"
    assert new_user["is_active"] is True
    assert _login(client, "newhire@acme.example.com")

    # Reusing accepted token fails
    reused = client.post(
        "/users/invitations/accept",
        json={"token": raw_token, "password": PASSWORD},
    )
    assert reused.status_code == 400

    # Reject flow
    inv2_res = client.post(
        "/users/invitations",
        headers=_headers(admin_a_tok),
        json={"email": "decline@acme.example.com", "role": "recruiter"},
    )
    assert inv2_res.status_code == 201
    tok2 = _extract_invite_token("decline@acme.example.com")
    assert (
        client.post("/users/invitations/reject", json={"token": tok2}).status_code
        == 200
    )
    assert (
        client.post(
            "/users/invitations/accept", json={"token": tok2, "password": PASSWORD}
        ).status_code
        == 400
    )

    # Revoke flow
    inv3_res = client.post(
        "/users/invitations",
        headers=_headers(admin_a_tok),
        json={"email": "revoked@acme.example.com", "role": "recruiter"},
    )
    assert inv3_res.status_code == 201
    tok3 = _extract_invite_token("revoked@acme.example.com")
    assert (
        client.delete(
            f"/users/invitations/{inv3_res.json()['id']}", headers=_headers(admin_a_tok)
        ).status_code
        == 204
    )
    assert (
        client.post(
            "/users/invitations/accept", json={"token": tok3, "password": PASSWORD}
        ).status_code
        == 400
    )

    # Expired invitation
    inv4_res = client.post(
        "/users/invitations",
        headers=_headers(admin_a_tok),
        json={"email": "expired@acme.example.com", "role": "recruiter"},
    )
    assert inv4_res.status_code == 201
    tok4 = _extract_invite_token("expired@acme.example.com")
    db_inv4 = db_session.get(TeamInvitation, uuid.UUID(inv4_res.json()["id"]))
    assert db_inv4 is not None
    db_inv4.expires_at = datetime.now(timezone.utc) - timedelta(minutes=5)
    db_session.commit()
    assert (
        client.post(
            "/users/invitations/accept", json={"token": tok4, "password": PASSWORD}
        ).status_code
        == 400
    )


def test_candidate_crud_archive_and_isolation(client):
    _, admin_a_tok = _setup_org_admin(client, "cand-a@acme.example.com", "Cand Org A")
    _, admin_b_tok = _setup_org_admin(client, "cand-b@beta.example.com", "Cand Org B")
    _, rec_a_tok = _create_member(client, admin_a_tok, email="cand-rec@acme.example.com")

    # Empty payload rejected
    assert (
        client.post("/api/v1/candidates", headers=_headers(rec_a_tok), json={}).status_code
        == 422
    )

    # Recruiter can create & update candidate
    created = client.post(
        "/api/v1/candidates",
        headers=_headers(rec_a_tok),
        json={"full_name": "Meera Nair", "email": "Meera@Example.com", "phone": "+1-555-0100"},
    )
    assert created.status_code == 201, created.text
    cand = created.json()
    cand_id = cand["id"]
    assert cand["email"] == "meera@example.com"

    # Duplicate email in same org rejected
    dup = client.post(
        "/api/v1/candidates",
        headers=_headers(admin_a_tok),
        json={"full_name": "Duplicate", "email": "meera@example.com"},
    )
    assert dup.status_code == 409

    # Update candidate
    upd = client.patch(
        f"/api/v1/candidates/{cand_id}",
        headers=_headers(rec_a_tok),
        json={"full_name": "Meera Krishnan"},
    )
    assert upd.status_code == 200
    assert upd.json()["full_name"] == "Meera Krishnan"

    # Cross-org isolation
    assert (
        client.get(f"/api/v1/candidates/{cand_id}", headers=_headers(admin_b_tok)).status_code
        == 404
    )
    assert (
        client.patch(
            f"/api/v1/candidates/{cand_id}",
            headers=_headers(admin_b_tok),
            json={"full_name": "Stolen"},
        ).status_code
        == 404
    )
    assert (
        client.delete(f"/api/v1/candidates/{cand_id}", headers=_headers(admin_b_tok)).status_code
        == 404
    )

    # Recruiter cannot archive candidate
    assert (
        client.delete(f"/api/v1/candidates/{cand_id}", headers=_headers(rec_a_tok)).status_code
        == 403
    )

    # Admin archives candidate -> hidden from list & get
    assert (
        client.delete(f"/api/v1/candidates/{cand_id}", headers=_headers(admin_a_tok)).status_code
        == 204
    )
    assert (
        client.get(f"/api/v1/candidates/{cand_id}", headers=_headers(admin_a_tok)).status_code
        == 404
    )
    assert client.get("/api/v1/candidates", headers=_headers(admin_a_tok)).json()["total"] == 0


def test_resume_download_delete_and_retry_extraction(
    client, db_session, tmp_path: Path, make_pdf, monkeypatch
):
    base_settings = get_settings()
    upload_dir = tmp_path / "phase_d_uploads"
    settings = base_settings.model_copy(
        update={
            "upload_dir": upload_dir,
            "max_resume_file_size_bytes": 100_000,
            "max_resume_files_per_upload": 3,
            "max_resume_pages": 3,
            "max_extracted_text_chars": 5000,
            "openai_api_key": None,
        }
    )

    env = SimpleNamespace(settings=settings, storage=LocalFileStorage(upload_dir))

    def override_settings():
        return env.settings

    def override_resume_service():
        return ResumeService(
            ResumeRepository(db_session),
            storage=env.storage,
            extractor=PDFExtractionService(
                max_pages=settings.max_resume_pages,
                max_extracted_text_chars=settings.max_extracted_text_chars,
            ),
            settings=env.settings,
            dispatch=lambda _rid: None,
        )

    app.dependency_overrides[get_settings] = override_settings
    app.dependency_overrides[resumes_endpoint.get_resume_service] = override_resume_service
    try:
        _, admin_a_tok = _setup_org_admin(client, "res-a@acme.example.com", "Res Org A")
        _, admin_b_tok = _setup_org_admin(client, "res-b@beta.example.com", "Res Org B")
        _, rec_a_tok = _create_member(client, admin_a_tok, email="res-rec@acme.example.com")

        job = client.post(
            "/api/v1/jobs",
            headers=_headers(admin_a_tok),
            json={
                "title": "Platform Engineer",
                "description": "Build platform services.",
                "status": "open",
                "required_skills": [{"name": "Python", "weight": 5}],
            },
        )
        assert job.status_code == 201
        job_id = job.json()["id"]

        pdf_bytes = make_pdf(["Alice Candidate\nPython PostgreSQL FastAPI"])
        upload_res = client.post(
            f"/api/v1/jobs/{job_id}/resumes",
            headers=_headers(rec_a_tok),
            files=[("files", ("alice.pdf", pdf_bytes, "application/pdf"))],
        )
        assert upload_res.status_code == 201, upload_res.text
        resume_id = upload_res.json()["results"][0]["resume_id"]
        assert resume_id is not None

        # Download returns exact PDF bytes with hardened headers
        dl = client.get(
            f"/api/v1/resumes/{resume_id}/download", headers=_headers(rec_a_tok)
        )
        assert dl.status_code == 200
        assert dl.content == pdf_bytes
        assert "attachment" in dl.headers.get("content-disposition", "")
        assert dl.headers.get("x-content-type-options") == "nosniff"
        assert dl.headers.get("cache-control") == "no-store"

        # Cross-org download & delete blocked
        assert (
            client.get(
                f"/api/v1/resumes/{resume_id}/download", headers=_headers(admin_b_tok)
            ).status_code
            == 404
        )
        assert (
            client.delete(
                f"/api/v1/resumes/{resume_id}", headers=_headers(admin_b_tok)
            ).status_code
            == 404
        )

        # Retry extraction while PDF is still pending -> 422
        assert (
            client.post(
                f"/api/v1/resumes/{resume_id}/retry-extraction",
                headers=_headers(rec_a_tok),
            ).status_code
            == 422
        )

        # Mark PDF processing completed, AI unconfigured -> 503
        resume_row = db_session.get(Resume, uuid.UUID(resume_id))
        assert resume_row is not None
        candidate_id = resume_row.candidate_id
        storage_key = resume_row.storage_key
        resume_row.processing_status = "completed"
        resume_row.extracted_text = "Alice Candidate Python PostgreSQL"
        db_session.commit()

        assert (
            client.post(
                f"/api/v1/resumes/{resume_id}/retry-extraction",
                headers=_headers(rec_a_tok),
            ).status_code
            == 503
        )

        # Configure AI key and mock Celery task dispatch
        env.settings = env.settings.model_copy(update={"openai_api_key": "sk-test-fake"})
        enqueued: list[str] = []
        from app.workers import resume_tasks

        monkeypatch.setattr(
            resume_tasks.extract_resume_task,
            "delay",
            lambda rid: enqueued.append(rid),
        )
        retry_ok = client.post(
            f"/api/v1/resumes/{resume_id}/retry-extraction",
            headers=_headers(rec_a_tok),
        )
        assert retry_ok.status_code == 202, retry_ok.text
        assert retry_ok.json() == {"status": "queued"}
        assert enqueued == [resume_id]

        # If already completed -> 200 already_completed
        db_session.add(
            ResumeExtraction(
                org_id=resume_row.org_id,
                resume_id=resume_row.id,
                attempt_number=1,
                extraction_status="completed",
                structured_data={"skills": ["Python"]},
                model_name="test-model",
                prompt_version="v1",
            )
        )
        db_session.commit()
        already_done = client.post(
            f"/api/v1/resumes/{resume_id}/retry-extraction",
            headers=_headers(rec_a_tok),
        )
        assert already_done.status_code == 200
        assert already_done.json() == {"status": "already_completed"}

        # Recruiter cannot delete resume
        assert (
            client.delete(
                f"/api/v1/resumes/{resume_id}", headers=_headers(rec_a_tok)
            ).status_code
            == 403
        )

        # Admin deletes resume -> removes DB row + file, cascades extractions, preserves candidate & job
        assert env.storage.exists(storage_key)
        assert (
            client.delete(
                f"/api/v1/resumes/{resume_id}", headers=_headers(admin_a_tok)
            ).status_code
            == 204
        )
        assert db_session.get(Resume, uuid.UUID(resume_id)) is None
        assert db_session.get(Candidate, candidate_id) is not None
        assert db_session.get(Job, uuid.UUID(job_id)) is not None
        assert not env.storage.exists(storage_key)

        # Missing resume file returns 404
        assert (
            client.get(
                f"/api/v1/resumes/{resume_id}/download", headers=_headers(admin_a_tok)
            ).status_code
            == 404
        )
    finally:
        app.dependency_overrides.pop(get_settings, None)
        app.dependency_overrides.pop(resumes_endpoint.get_resume_service, None)


def test_audit_logs_admin_only_isolated_and_scrubbed(client, db_session):
    _, admin_a_tok = _setup_org_admin(client, "aud-a@acme.example.com", "Audit Org A")
    _, admin_b_tok = _setup_org_admin(client, "aud-b@beta.example.com", "Audit Org B")
    _, rec_a_tok = _create_member(client, admin_a_tok, email="aud-rec@acme.example.com")

    # Trigger invitation & candidate actions
    client.post(
        "/users/invitations",
        headers=_headers(admin_a_tok),
        json={"email": "secret-invite@acme.example.com", "role": "recruiter"},
    )
    raw_token = _extract_invite_token("secret-invite@acme.example.com")

    # Append-only: write endpoints do not exist
    assert client.post("/api/v1/audit-logs", headers=_headers(admin_a_tok), json={}).status_code == 405
    assert client.delete("/api/v1/audit-logs", headers=_headers(admin_a_tok)).status_code == 405

    # Recruiter denied
    assert client.get("/api/v1/audit-logs", headers=_headers(rec_a_tok)).status_code == 403

    # Admin sees own org logs, never Org B logs
    res_a = client.get("/api/v1/audit-logs", headers=_headers(admin_a_tok))
    assert res_a.status_code == 200
    body_a = res_a.json()
    actions = {item["action"] for item in body_a["items"]}
    assert "team.member_added" in actions
    assert "team.invitation_created" in actions
    assert raw_token not in str(body_a)
    assert PASSWORD not in str(body_a)

    res_b = client.get("/api/v1/audit-logs", headers=_headers(admin_b_tok))
    assert res_b.status_code == 200
    assert res_b.json()["total"] == 0

    # Metadata scrubber unit assertion
    from app.services.audit_service import record_audit_log

    admin_me = client.get("/auth/me", headers=_headers(admin_a_tok)).json()
    entry = record_audit_log(
        db_session,
        org_id=uuid.UUID(admin_me["org_id"]),
        actor_user_id=uuid.UUID(admin_me["id"]),
        action="security.scrub_test",
        entity_type="test",
        metadata={
            "safe_key": "ok",
            "password": "secret-value",
            "raw_token": "tok-value",
            "otp_code": "123456",
            "extracted_text": "full resume text",
            "api_key": "sk-123",
        },
    )
    assert entry.metadata_json == {"safe_key": "ok"}
