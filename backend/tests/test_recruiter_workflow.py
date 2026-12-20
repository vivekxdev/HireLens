from __future__ import annotations

import hashlib
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from types import SimpleNamespace

import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import (
    Candidate,
    CandidateApplication,
    CandidateApplicationHistory,
    Resume,
    User,
)
from app.repositories.candidate_application_repository import (
    CandidateApplicationRepository,
)
from app.schemas.recruiter_workflow import DecisionCreate
from app.services.recruiter_workflow_service import (
    RecruiterWorkflowService,
    WorkflowValidationError,
)

PASSWORD = "correct-horse-battery"
JOBS_BASE = "/api/v1/jobs"
ALL_STATUSES = (
    "new",
    "shortlisted",
    "interview",
    "selected",
    "hired",
    "rejected",
    "withdrawn",
)
VALID_TRANSITIONS = {
    "new": {"shortlisted", "rejected", "withdrawn"},
    "shortlisted": {"interview", "rejected", "withdrawn", "new"},
    "interview": {"selected", "rejected", "withdrawn"},
    "selected": {"hired", "rejected", "withdrawn"},
    "hired": set(),
    "rejected": set(),
    "withdrawn": set(),
}
STATUS_PATHS = {
    "new": [],
    "shortlisted": ["shortlisted"],
    "interview": ["shortlisted", "interview"],
    "selected": ["shortlisted", "interview", "selected"],
    "hired": ["shortlisted", "interview", "selected", "hired"],
    "rejected": ["rejected"],
    "withdrawn": ["withdrawn"],
}
DECISION_CASES = [
    ("move_to_interview", ["shortlisted"], "interview"),
    ("select", ["shortlisted", "interview"], "selected"),
    ("reject", [], "rejected"),
    ("hire", ["shortlisted", "interview", "selected"], "hired"),
    ("withdraw", ["shortlisted"], "withdrawn"),
]


def _register(
    client,
    *,
    email: str = "admin@acme.example.com",
    organization_name: str = "Acme",
):
    response = client.post(
        "/auth/register",
        json={
            "email": email,
            "password": PASSWORD,
            "organization_name": organization_name,
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def _login(client, email: str = "admin@acme.example.com") -> str:
    response = client.post(
        "/auth/login",
        json={"email": email, "password": PASSWORD},
    )
    assert response.status_code == 200, response.text
    return response.json()["access_token"]


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _create_job(client, token: str, *, title: str = "Backend Engineer"):
    response = client.post(
        JOBS_BASE,
        headers=_headers(token),
        json={"title": title, "description": "Build reliable APIs."},
    )
    assert response.status_code == 201, response.text
    return response.json()


def _seed_candidate(
    db_session: Session,
    *,
    org_id: uuid.UUID,
    full_name: str = "Alice Candidate",
    email: str | None = None,
    phone: str | None = None,
) -> Candidate:
    candidate = Candidate(
        org_id=org_id,
        full_name=full_name,
        email=email or f"candidate-{uuid.uuid4().hex}@example.com",
        phone=phone,
    )
    db_session.add(candidate)
    db_session.commit()
    return candidate


def _seed_resume(
    db_session: Session,
    *,
    candidate: Candidate,
    job_id: uuid.UUID,
    secret_text: str = "CONFIDENTIAL RAW RESUME TEXT",
) -> Resume:
    suffix = uuid.uuid4().hex
    resume = Resume(
        org_id=candidate.org_id,
        job_id=job_id,
        candidate_id=candidate.id,
        original_filename="candidate-resume.pdf",
        storage_key=f"resumes/{candidate.org_id}/{suffix}.pdf",
        file_size=4096,
        mime_type="application/pdf",
        sha256_hash=hashlib.sha256(suffix.encode()).hexdigest(),
        processing_status="completed",
        extracted_text=secret_text,
        page_count=1,
    )
    db_session.add(resume)
    db_session.commit()
    return resume


def _setup_workflow(
    client,
    db_session: Session,
    *,
    admin_email: str = "admin@acme.example.com",
    organization_name: str = "Acme",
    title: str = "Backend Engineer",
    full_name: str = "Alice Candidate",
):
    admin = _register(
        client,
        email=admin_email,
        organization_name=organization_name,
    )
    token = _login(client, admin_email)
    job = _create_job(client, token, title=title)
    org_id = uuid.UUID(admin["org_id"])
    job_id = uuid.UUID(job["id"])
    candidate = _seed_candidate(
        db_session,
        org_id=org_id,
        full_name=full_name,
    )
    resume = _seed_resume(db_session, candidate=candidate, job_id=job_id)
    return SimpleNamespace(
        admin=admin,
        token=token,
        org_id=org_id,
        user_id=uuid.UUID(admin["id"]),
        job_id=job_id,
        candidate_id=candidate.id,
        candidate=candidate,
        resume=resume,
        headers=_headers(token),
    )


def _add_candidate_with_resume(
    db_session: Session,
    *,
    ctx,
    full_name: str | None = None,
) -> Candidate:
    candidate = _seed_candidate(
        db_session,
        org_id=ctx.org_id,
        full_name=full_name or f"Candidate {uuid.uuid4().hex[:8]}",
    )
    _seed_resume(db_session, candidate=candidate, job_id=ctx.job_id)
    return candidate


def _shortlist_path(job_id: uuid.UUID, candidate_id: uuid.UUID) -> str:
    return f"{JOBS_BASE}/{job_id}/candidates/{candidate_id}/shortlist"


def _status_path(job_id: uuid.UUID, candidate_id: uuid.UUID) -> str:
    return f"{JOBS_BASE}/{job_id}/candidates/{candidate_id}/status"


def _decision_path(job_id: uuid.UUID, candidate_id: uuid.UUID) -> str:
    return f"{JOBS_BASE}/{job_id}/candidates/{candidate_id}/decisions"


def _history_path(job_id: uuid.UUID, candidate_id: uuid.UUID) -> str:
    return f"{JOBS_BASE}/{job_id}/candidates/{candidate_id}/history"


def _shortlist_list_path(job_id: uuid.UUID) -> str:
    return f"{JOBS_BASE}/{job_id}/shortlist"


def _patch_status(
    client,
    ctx,
    candidate_id: uuid.UUID,
    status: str,
    *,
    reason: str | None = None,
    expected: int = 200,
):
    payload: dict[str, object] = {"status": status}
    if reason is not None:
        payload["reason"] = reason
    response = client.patch(
        _status_path(ctx.job_id, candidate_id),
        headers=ctx.headers,
        json=payload,
    )
    assert response.status_code == expected, response.text
    return response


def _post_decision(
    client,
    ctx,
    candidate_id: uuid.UUID,
    decision: str,
    *,
    reason: str | None = None,
    expected: int = 201,
):
    payload: dict[str, object] = {"decision": decision}
    if reason is not None:
        payload["reason"] = reason
    response = client.post(
        _decision_path(ctx.job_id, candidate_id),
        headers=ctx.headers,
        json=payload,
    )
    assert response.status_code == expected, response.text
    return response


def _get_history(client, ctx, candidate_id: uuid.UUID) -> dict:
    response = client.get(
        _history_path(ctx.job_id, candidate_id),
        headers=ctx.headers,
    )
    assert response.status_code == 200, response.text
    return response.json()


def _assert_timestamp(value: str) -> datetime:
    parsed = datetime.fromisoformat(value)
    assert parsed.tzinfo is not None
    return parsed


def _history_tuple(item: dict) -> tuple:
    return (
        item["previous_status"],
        item["new_status"],
        item["action"],
        item["reason"],
        item["recruiter_user_id"],
    )


def test_shortlist_add_repeat_list_version_and_remove(client, db_session):
    ctx = _setup_workflow(client, db_session)
    other = _add_candidate_with_resume(db_session, ctx=ctx, full_name="Bob")

    first = client.post(
        _shortlist_path(ctx.job_id, ctx.candidate_id),
        headers=ctx.headers,
    )
    assert first.status_code == 201, first.text
    body = first.json()
    assert set(body) == {
        "id",
        "org_id",
        "job_id",
        "candidate_id",
        "status",
        "created_at",
        "updated_at",
    }
    assert body["org_id"] == str(ctx.org_id)
    assert body["job_id"] == str(ctx.job_id)
    assert body["candidate_id"] == str(ctx.candidate_id)
    assert body["status"] == "shortlisted"
    application_id = body["id"]

    repeat = client.post(
        _shortlist_path(ctx.job_id, ctx.candidate_id),
        headers=ctx.headers,
    )
    assert repeat.status_code == 200, repeat.text
    assert repeat.json()["id"] == application_id
    assert db_session.scalar(
        select(func.count()).select_from(CandidateApplication)
    ) == 1
    assert db_session.scalar(
        select(func.count()).select_from(CandidateApplicationHistory)
    ) == 1

    second = client.post(
        _shortlist_path(ctx.job_id, other.id),
        headers=ctx.headers,
    )
    assert second.status_code == 201, second.text

    listing = client.get(
        _shortlist_list_path(ctx.job_id),
        headers=ctx.headers,
    )
    assert listing.status_code == 200, listing.text
    listing_body = listing.json()
    assert listing_body["job_id"] == str(ctx.job_id)
    assert listing_body["total"] == 2
    assert listing_body["page"] == 1
    assert listing_body["page_size"] == 20
    assert listing_body["total_pages"] == 1
    assert listing_body["has_next"] is False
    assert listing_body["has_previous"] is False
    assert {item["candidate_id"] for item in listing_body["items"]} == {
        str(ctx.candidate_id),
        str(other.id),
    }
    item = next(
        item
        for item in listing_body["items"]
        if item["candidate_id"] == str(ctx.candidate_id)
    )
    assert item["application_id"] == application_id
    assert item["full_name"] == "Alice Candidate"
    assert item["status"] == "shortlisted"

    paged = client.get(
        _shortlist_list_path(ctx.job_id),
        headers=ctx.headers,
        params={"page": 1, "page_size": 1},
    )
    assert paged.status_code == 200, paged.text
    paged_body = paged.json()
    assert paged_body["total"] == 2
    assert paged_body["total_pages"] == 2
    assert paged_body["has_next"] is True
    assert paged_body["has_previous"] is False
    assert len(paged_body["items"]) == 1

    removed = client.delete(
        _shortlist_path(ctx.job_id, ctx.candidate_id),
        headers=ctx.headers,
    )
    assert removed.status_code == 204, removed.text
    repeated_remove = client.delete(
        _shortlist_path(ctx.job_id, ctx.candidate_id),
        headers=ctx.headers,
    )
    assert repeated_remove.status_code == 204, repeated_remove.text

    listing_after = client.get(
        _shortlist_list_path(ctx.job_id),
        headers=ctx.headers,
    )
    assert listing_after.status_code == 200, listing_after.text
    after_body = listing_after.json()
    assert after_body["total"] == 1
    assert after_body["items"][0]["candidate_id"] == str(other.id)

    history = _get_history(client, ctx, ctx.candidate_id)
    assert history["job_id"] == str(ctx.job_id)
    assert history["candidate_id"] == str(ctx.candidate_id)
    assert history["total"] == 2
    added, removed_history = history["items"]
    assert _history_tuple(added) == (
        "new",
        "shortlisted",
        "shortlist_added",
        None,
        str(ctx.user_id),
    )
    assert _history_tuple(removed_history) == (
        "shortlisted",
        "new",
        "shortlist_removed",
        None,
        str(ctx.user_id),
    )
    assert _assert_timestamp(added["created_at"]) <= _assert_timestamp(
        removed_history["created_at"]
    )
    assert added["org_id"] == str(ctx.org_id)
    assert added["job_id"] == str(ctx.job_id)
    assert added["candidate_id"] == str(ctx.candidate_id)
    assert added["recruiter_user_id"] == str(ctx.user_id)


def test_shortlist_remove_for_never_shortlisted_candidate_is_idempotent(
    client, db_session
):
    ctx = _setup_workflow(client, db_session)

    response = client.delete(
        _shortlist_path(ctx.job_id, ctx.candidate_id),
        headers=ctx.headers,
    )
    assert response.status_code == 204, response.text
    repeat = client.delete(
        _shortlist_path(ctx.job_id, ctx.candidate_id),
        headers=ctx.headers,
    )
    assert repeat.status_code == 204, repeat.text

    assert db_session.scalar(
        select(func.count()).select_from(CandidateApplication)
    ) == 0
    history = _get_history(client, ctx, ctx.candidate_id)
    assert history["items"] == []
    assert history["total"] == 0


def test_shortlist_endpoints_reject_advanced_candidate_without_history(
    client, db_session
):
    ctx = _setup_workflow(client, db_session)
    first = client.post(
        _shortlist_path(ctx.job_id, ctx.candidate_id),
        headers=ctx.headers,
    )
    assert first.status_code == 201, first.text
    _patch_status(client, ctx, ctx.candidate_id, "interview")

    add_again = client.post(
        _shortlist_path(ctx.job_id, ctx.candidate_id),
        headers=ctx.headers,
    )
    assert add_again.status_code == 422, add_again.text
    remove_again = client.delete(
        _shortlist_path(ctx.job_id, ctx.candidate_id),
        headers=ctx.headers,
    )
    assert remove_again.status_code == 422, remove_again.text

    history = _get_history(client, ctx, ctx.candidate_id)
    assert history["total"] == 2
    assert [item["action"] for item in history["items"]] == [
        "shortlist_added",
        "status_updated",
    ]
    assert history["items"][-1]["new_status"] == "interview"


def test_all_valid_status_transitions_record_history(client, db_session):
    ctx = _setup_workflow(client, db_session)
    for start_status in ALL_STATUSES:
        for target_status in sorted(VALID_TRANSITIONS[start_status]):
            candidate = _add_candidate_with_resume(db_session, ctx=ctx)
            for status in STATUS_PATHS[start_status]:
                _patch_status(client, ctx, candidate.id, status)
            response = _patch_status(
                client,
                ctx,
                candidate.id,
                target_status,
                reason=f"Move {start_status} to {target_status}",
            )
            assert response.json()["status"] == target_status
            history = _get_history(client, ctx, candidate.id)
            assert history["total"] == len(STATUS_PATHS[start_status]) + 1
            last = history["items"][-1]
            assert _history_tuple(last) == (
                start_status,
                target_status,
                "status_updated",
                f"Move {start_status} to {target_status}",
                str(ctx.user_id),
            )
            assert _assert_timestamp(last["created_at"]).tzinfo is not None


def test_all_invalid_and_terminal_status_transitions_are_rejected(
    client, db_session
):
    ctx = _setup_workflow(client, db_session)
    for start_status in ALL_STATUSES:
        for target_status in ALL_STATUSES:
            if target_status == start_status:
                continue
            if target_status in VALID_TRANSITIONS[start_status]:
                continue
            candidate = _add_candidate_with_resume(db_session, ctx=ctx)
            for status in STATUS_PATHS[start_status]:
                _patch_status(client, ctx, candidate.id, status)
            response = _patch_status(
                client,
                ctx,
                candidate.id,
                target_status,
                expected=422,
            )
            assert "Cannot transition candidate status" in response.json()["detail"]
            history = _get_history(client, ctx, candidate.id)
            assert history["total"] == len(STATUS_PATHS[start_status])
            if STATUS_PATHS[start_status]:
                assert history["items"][-1]["new_status"] == start_status
            else:
                assert history["items"] == []


def test_shortlist_pipeline_records_chronological_decisions_and_noops(
    client, db_session
):
    ctx = _setup_workflow(client, db_session)
    added = client.post(
        _shortlist_path(ctx.job_id, ctx.candidate_id),
        headers=ctx.headers,
    )
    assert added.status_code == 201, added.text

    interview = _post_decision(
        client,
        ctx,
        ctx.candidate_id,
        "move_to_interview",
        reason="  Strong backend fit  ",
    )
    interview_body = interview.json()
    assert interview_body["application"]["status"] == "interview"
    interview_history = interview_body["history"]
    assert _history_tuple(interview_history) == (
        "shortlisted",
        "interview",
        "move_to_interview",
        "Strong backend fit",
        str(ctx.user_id),
    )
    first_history = _get_history(client, ctx, ctx.candidate_id)
    assert first_history["total"] == 2

    selected = _post_decision(
        client,
        ctx,
        ctx.candidate_id,
        "select",
        reason="Panel approved",
    )
    assert selected.status_code == 201, selected.text
    assert selected.json()["application"]["status"] == "selected"

    hired = _post_decision(
        client,
        ctx,
        ctx.candidate_id,
        "hire",
        reason="Offer accepted",
    )
    assert hired.status_code == 201, hired.text
    hired_body = hired.json()
    assert hired_body["application"]["status"] == "hired"
    assert _history_tuple(hired_body["history"]) == (
        "selected",
        "hired",
        "hire",
        "Offer accepted",
        str(ctx.user_id),
    )
    assert hired_body["history"]["id"] != interview_history["id"]

    repeated = _post_decision(
        client,
        ctx,
        ctx.candidate_id,
        "hire",
        reason="Repeated request",
        expected=200,
    )
    repeated_body = repeated.json()
    assert repeated_body["application"]["status"] == "hired"
    assert repeated_body["history"] is None

    history = _get_history(client, ctx, ctx.candidate_id)
    assert history["total"] == 4
    assert [item["action"] for item in history["items"]] == [
        "shortlist_added",
        "move_to_interview",
        "select",
        "hire",
    ]
    assert [item["previous_status"] for item in history["items"]] == [
        "new",
        "shortlisted",
        "interview",
        "selected",
    ]
    assert [item["new_status"] for item in history["items"]] == [
        "shortlisted",
        "interview",
        "selected",
        "hired",
    ]
    assert [item["reason"] for item in history["items"]] == [
        None,
        "Strong backend fit",
        "Panel approved",
        "Offer accepted",
    ]
    timestamps = [_assert_timestamp(item["created_at"]) for item in history["items"]]
    assert timestamps == sorted(timestamps)
    assert first_history["items"][0] == history["items"][0]
    assert first_history["items"][1] == history["items"][1]
    assert all(
        item["recruiter_user_id"] == str(ctx.user_id)
        for item in history["items"]
    )


def test_all_decision_mappings_and_repeated_decisions(client, db_session):
    ctx = _setup_workflow(client, db_session)
    for action, path, target_status in DECISION_CASES:
        candidate = _add_candidate_with_resume(db_session, ctx=ctx)
        for status in path:
            _patch_status(client, ctx, candidate.id, status)
        previous_status = path[-1] if path else "new"
        response = _post_decision(
            client,
            ctx,
            candidate.id,
            action,
            reason=f"  {action} reason  ",
        )
        body = response.json()
        assert body["application"]["candidate_id"] == str(candidate.id)
        assert body["application"]["status"] == target_status
        history = body["history"]
        assert _history_tuple(history) == (
            previous_status,
            target_status,
            action,
            f"{action} reason",
            str(ctx.user_id),
        )
        assert history["org_id"] == str(ctx.org_id)
        assert history["job_id"] == str(ctx.job_id)
        assert history["candidate_id"] == str(candidate.id)
        assert _assert_timestamp(history["created_at"]).tzinfo is not None

        all_history = _get_history(client, ctx, candidate.id)
        assert all_history["total"] == len(path) + 1
        assert all_history["items"][-1] == history

        repeated = _post_decision(
            client,
            ctx,
            candidate.id,
            action,
            reason="duplicate",
            expected=200,
        )
        assert repeated.json()["application"]["status"] == target_status
        assert repeated.json()["history"] is None
        assert _get_history(client, ctx, candidate.id)["total"] == len(path) + 1


def test_status_update_same_status_is_noop_and_blank_reason_is_none(
    client, db_session
):
    ctx = _setup_workflow(client, db_session)
    first = _patch_status(client, ctx, ctx.candidate_id, "shortlisted")
    first_body = first.json()
    assert first_body["status"] == "shortlisted"

    repeat = _patch_status(
        client,
        ctx,
        ctx.candidate_id,
        "shortlisted",
        reason="ignored because no change",
    )
    assert repeat.status_code == 200
    repeat_body = repeat.json()
    assert repeat_body["id"] == first_body["id"]
    assert repeat_body["updated_at"] == first_body["updated_at"]

    history = _get_history(client, ctx, ctx.candidate_id)
    assert history["total"] == 1
    assert history["items"][0]["action"] == "status_updated"
    assert history["items"][0]["reason"] is None

    decision = _post_decision(
        client,
        ctx,
        ctx.candidate_id,
        "reject",
        reason="   ",
    )
    assert decision.json()["history"]["reason"] is None
    assert _get_history(client, ctx, ctx.candidate_id)["total"] == 2


def test_patch_status_new_without_application_is_noop_returning_null(
    client, db_session
):
    ctx = _setup_workflow(client, db_session)

    response = _patch_status(
        client, ctx, ctx.candidate_id, "new", reason="no implicit record"
    )

    assert response.status_code == 200
    assert response.json() is None
    assert db_session.scalar(
        select(func.count()).select_from(CandidateApplication)
    ) == 0
    assert db_session.scalar(
        select(func.count()).select_from(CandidateApplicationHistory)
    ) == 0
    history = _get_history(client, ctx, ctx.candidate_id)
    assert history["total"] == 0
    assert history["items"] == []

    shortlist = client.post(
        _shortlist_path(ctx.job_id, ctx.candidate_id),
        headers=ctx.headers,
    )
    assert shortlist.status_code == 201, shortlist.text
    assert shortlist.json()["status"] == "shortlisted"
    assert db_session.scalar(
        select(func.count()).select_from(CandidateApplication)
    ) == 1
    assert db_session.scalar(
        select(func.count()).select_from(CandidateApplicationHistory)
    ) == 1


def test_patch_status_new_with_existing_new_application_returns_application(
    client, db_session
):
    ctx = _setup_workflow(client, db_session)
    shortlisted = client.post(
        _shortlist_path(ctx.job_id, ctx.candidate_id),
        headers=ctx.headers,
    )
    assert shortlisted.status_code == 201, shortlisted.text
    application_id = shortlisted.json()["id"]
    removed = client.delete(
        _shortlist_path(ctx.job_id, ctx.candidate_id),
        headers=ctx.headers,
    )
    assert removed.status_code == 204, removed.text

    response = _patch_status(
        client, ctx, ctx.candidate_id, "new", reason="already new"
    )
    body = response.json()

    assert isinstance(body, dict)
    assert body["id"] == application_id
    assert body["status"] == "new"
    assert db_session.scalar(
        select(func.count()).select_from(CandidateApplication)
    ) == 1
    assert _get_history(client, ctx, ctx.candidate_id)["total"] == 2


def test_workflow_input_validation_rejects_bad_payloads(client, db_session):
    ctx = _setup_workflow(client, db_session)
    invalid_patch_payloads = [
        {"status": "paused"},
        {
            "status": "shortlisted",
            "reason": "x" * 1001,
        },
        {
            "status": "shortlisted",
            "org_id": str(uuid.uuid4()),
        },
    ]
    for payload in invalid_patch_payloads:
        response = client.patch(
            _status_path(ctx.job_id, ctx.candidate_id),
            headers=ctx.headers,
            json=payload,
        )
        assert response.status_code == 422, response.text

    invalid_decision_payloads = [
        {"decision": "auto_reject"},
        {"decision": "reject", "reason": "x" * 1001},
        {"decision": "reject", "org_id": str(uuid.uuid4())},
    ]
    for payload in invalid_decision_payloads:
        response = client.post(
            _decision_path(ctx.job_id, ctx.candidate_id),
            headers=ctx.headers,
            json=payload,
        )
        assert response.status_code == 422, response.text

    assert db_session.scalar(
        select(func.count()).select_from(CandidateApplication)
    ) == 0
    assert db_session.scalar(
        select(func.count()).select_from(CandidateApplicationHistory)
    ) == 0


def test_workflow_endpoints_require_authentication(client, db_session):
    ctx = _setup_workflow(client, db_session)
    calls = [
        (
            "post",
            _shortlist_path(ctx.job_id, ctx.candidate_id),
            None,
        ),
        (
            "delete",
            _shortlist_path(ctx.job_id, ctx.candidate_id),
            None,
        ),
        ("get", _shortlist_list_path(ctx.job_id), None),
        (
            "patch",
            _status_path(ctx.job_id, ctx.candidate_id),
            {"status": "shortlisted"},
        ),
        (
            "post",
            _decision_path(ctx.job_id, ctx.candidate_id),
            {"decision": "reject"},
        ),
        (
            "get",
            _history_path(ctx.job_id, ctx.candidate_id),
            None,
        ),
    ]
    for method, path, payload in calls:
        kwargs = {"json": payload} if payload is not None else {}
        response = getattr(client, method)(path, **kwargs)
        assert response.status_code == 401, (method, path, response.text)

    bad_token = getattr(client, calls[0][0])(
        calls[0][1],
        headers=_headers("not-a-valid-token"),
    )
    assert bad_token.status_code == 401


def test_cross_organization_access_returns_404(client, db_session):
    org_a = _setup_workflow(
        client,
        db_session,
        admin_email="admin@acme.example.com",
        organization_name="Acme",
        full_name="Acme Candidate",
    )
    org_b = _setup_workflow(
        client,
        db_session,
        admin_email="admin@globex.example.com",
        organization_name="Globex",
        full_name="Globex Candidate",
    )

    calls = [
        (
            "post",
            _shortlist_path(org_a.job_id, org_a.candidate_id),
            None,
            org_b.headers,
        ),
        (
            "delete",
            _shortlist_path(org_a.job_id, org_a.candidate_id),
            None,
            org_b.headers,
        ),
        (
            "get",
            _shortlist_list_path(org_a.job_id),
            None,
            org_b.headers,
        ),
        (
            "patch",
            _status_path(org_a.job_id, org_a.candidate_id),
            {"status": "shortlisted"},
            org_b.headers,
        ),
        (
            "post",
            _decision_path(org_a.job_id, org_a.candidate_id),
            {"decision": "reject"},
            org_b.headers,
        ),
        (
            "get",
            _history_path(org_a.job_id, org_a.candidate_id),
            None,
            org_b.headers,
        ),
        (
            "post",
            _shortlist_path(org_a.job_id, org_b.candidate_id),
            None,
            org_a.headers,
        ),
        (
            "delete",
            _shortlist_path(org_a.job_id, org_b.candidate_id),
            None,
            org_a.headers,
        ),
        (
            "patch",
            _status_path(org_a.job_id, org_b.candidate_id),
            {"status": "shortlisted"},
            org_a.headers,
        ),
        (
            "post",
            _decision_path(org_a.job_id, org_b.candidate_id),
            {"decision": "reject"},
            org_a.headers,
        ),
        (
            "get",
            _history_path(org_a.job_id, org_b.candidate_id),
            None,
            org_a.headers,
        ),
        (
            "post",
            _shortlist_path(org_b.job_id, org_a.candidate_id),
            None,
            org_a.headers,
        ),
    ]
    for method, path, payload, headers in calls:
        kwargs = {"headers": headers}
        if payload is not None:
            kwargs["json"] = payload
        response = getattr(client, method)(path, **kwargs)
        assert response.status_code == 404, (method, path, response.text)
        assert response.json()["detail"] in {"Job not found", "Candidate not found"}

    a_list = client.get(
        _shortlist_list_path(org_a.job_id),
        headers=org_a.headers,
    )
    assert a_list.status_code == 200
    assert a_list.json()["total"] == 0
    assert db_session.scalar(
        select(func.count()).select_from(CandidateApplication)
    ) == 0
    assert db_session.scalar(
        select(func.count()).select_from(CandidateApplicationHistory)
    ) == 0


def test_candidate_must_be_associated_with_active_org_job(client, db_session):
    ctx = _setup_workflow(client, db_session)
    unrelated_job = _create_job(client, ctx.token, title="Frontend Engineer")
    unrelated_job_id = uuid.UUID(unrelated_job["id"])
    missing_job_id = uuid.uuid4()
    missing_candidate_id = uuid.uuid4()

    association_failures = [
        (
            "post",
            _shortlist_path(unrelated_job_id, ctx.candidate_id),
            None,
        ),
        (
            "delete",
            _shortlist_path(unrelated_job_id, ctx.candidate_id),
            None,
        ),
        (
            "patch",
            _status_path(unrelated_job_id, ctx.candidate_id),
            {"status": "shortlisted"},
        ),
        (
            "post",
            _decision_path(unrelated_job_id, ctx.candidate_id),
            {"decision": "reject"},
        ),
        (
            "get",
            _history_path(unrelated_job_id, ctx.candidate_id),
            None,
        ),
    ]
    for method, path, payload in association_failures:
        kwargs = {"headers": ctx.headers}
        if payload is not None:
            kwargs["json"] = payload
        response = getattr(client, method)(path, **kwargs)
        assert response.status_code == 404, response.text
        assert response.json()["detail"] == "Candidate not associated with job"

    unrelated_list = client.get(
        _shortlist_list_path(unrelated_job_id),
        headers=ctx.headers,
    )
    assert unrelated_list.status_code == 200
    assert unrelated_list.json()["total"] == 0

    missing_job = client.post(
        _shortlist_path(missing_job_id, ctx.candidate_id),
        headers=ctx.headers,
    )
    assert missing_job.status_code == 404
    assert missing_job.json()["detail"] == "Job not found"

    missing_candidate = client.post(
        _shortlist_path(ctx.job_id, missing_candidate_id),
        headers=ctx.headers,
    )
    assert missing_candidate.status_code == 404
    assert missing_candidate.json()["detail"] == "Candidate not found"

    archived = client.delete(
        f"{JOBS_BASE}/{ctx.job_id}",
        headers=ctx.headers,
    )
    assert archived.status_code == 204, archived.text
    archived_shortlist = client.post(
        _shortlist_path(ctx.job_id, ctx.candidate_id),
        headers=ctx.headers,
    )
    assert archived_shortlist.status_code == 404
    assert archived_shortlist.json()["detail"] == "Job not found"
    archived_history = client.get(
        _history_path(ctx.job_id, ctx.candidate_id),
        headers=ctx.headers,
    )
    assert archived_history.status_code == 404


def test_workflow_responses_do_not_expose_sensitive_resume_fields(
    client, db_session
):
    ctx = _setup_workflow(client, db_session)
    secret_text = "TOP-SECRET RAW RESUME CONTENT"
    storage_key = "resumes/private/secret-storage-key.pdf"
    ctx.resume.extracted_text = secret_text
    ctx.resume.storage_key = storage_key
    ctx.resume.processing_token = "worker-secret-token"
    db_session.add(ctx.resume)
    db_session.commit()

    responses = [
        client.post(
            _shortlist_path(ctx.job_id, ctx.candidate_id),
            headers=ctx.headers,
        ),
        client.get(_shortlist_list_path(ctx.job_id), headers=ctx.headers),
        client.post(
            _decision_path(ctx.job_id, ctx.candidate_id),
            headers=ctx.headers,
            json={"decision": "move_to_interview", "reason": "fit"},
        ),
        client.get(
            _history_path(ctx.job_id, ctx.candidate_id),
            headers=ctx.headers,
        ),
    ]
    forbidden_texts = {
        secret_text,
        storage_key,
        "worker-secret-token",
        "extracted_text",
        "storage_key",
        "processing_token",
        "structured_data",
        "model_name",
        "prompt_version",
    }
    for response in responses:
        assert response.status_code < 300, response.text
        body_text = response.text
        for forbidden in forbidden_texts:
            assert forbidden not in body_text


def test_recruiter_role_can_manage_workflow_and_is_attributed(
    client, db_session
):
    admin = _register(client)
    admin_token = _login(client)
    recruiter_response = client.post(
        "/users",
        headers=_headers(admin_token),
        json={
            "email": "recruiter@acme.example.com",
            "password": PASSWORD,
            "role": "recruiter",
        },
    )
    assert recruiter_response.status_code == 201, recruiter_response.text
    recruiter = recruiter_response.json()
    recruiter_token = _login(client, "recruiter@acme.example.com")
    job = _create_job(client, admin_token)
    org_id = uuid.UUID(admin["org_id"])
    candidate = _seed_candidate(db_session, org_id=org_id)
    _seed_resume(db_session, candidate=candidate, job_id=uuid.UUID(job["id"]))
    ctx = SimpleNamespace(
        job_id=uuid.UUID(job["id"]),
        org_id=org_id,
        headers=_headers(recruiter_token),
    )

    added = client.post(
        _shortlist_path(ctx.job_id, candidate.id),
        headers=ctx.headers,
    )
    assert added.status_code == 201, added.text
    decided = _post_decision(
        client,
        ctx,
        candidate.id,
        "move_to_interview",
        reason="Recruiter shortlisted from screen",
    )
    history = decided.json()["history"]
    assert history["recruiter_user_id"] == recruiter["id"]
    history_listing = _get_history(client, ctx, candidate.id)
    assert history_listing["total"] == 2
    assert history_listing["items"][0]["recruiter_user_id"] == recruiter["id"]
    assert history_listing["items"][1]["recruiter_user_id"] == recruiter["id"]


def test_database_constraints_and_audit_attribution_persistence(
    client, db_session
):
    ctx = _setup_workflow(client, db_session)
    duplicate_payload = {
        "org_id": ctx.org_id,
        "job_id": ctx.job_id,
        "candidate_id": ctx.candidate_id,
        "status": "new",
    }
    first = CandidateApplication(**duplicate_payload)
    db_session.add(first)
    db_session.commit()

    db_session.add(CandidateApplication(**duplicate_payload))
    try:
        with pytest.raises(IntegrityError):
            db_session.commit()
    finally:
        db_session.rollback()

    second_candidate = _add_candidate_with_resume(db_session, ctx=ctx)
    invalid_status = CandidateApplication(
        org_id=ctx.org_id,
        job_id=ctx.job_id,
        candidate_id=second_candidate.id,
        status="paused",
    )
    db_session.add(invalid_status)
    try:
        with pytest.raises(IntegrityError):
            db_session.commit()
    finally:
        db_session.rollback()

    invalid_history = CandidateApplicationHistory(
        org_id=ctx.org_id,
        job_id=ctx.job_id,
        candidate_id=ctx.candidate_id,
        previous_status="new",
        new_status="new",
        action="status_updated",
        recruiter_user_id=ctx.user_id,
    )
    db_session.add(invalid_history)
    try:
        with pytest.raises(IntegrityError):
            db_session.commit()
    finally:
        db_session.rollback()

    invalid_action = CandidateApplicationHistory(
        org_id=ctx.org_id,
        job_id=ctx.job_id,
        candidate_id=ctx.candidate_id,
        previous_status="new",
        new_status="shortlisted",
        action="auto_reject",
        recruiter_user_id=ctx.user_id,
    )
    db_session.add(invalid_action)
    try:
        with pytest.raises(IntegrityError):
            db_session.commit()
    finally:
        db_session.rollback()

    decision = _post_decision(
        client,
        ctx,
        ctx.candidate_id,
        "reject",
        reason="Not a fit",
    )
    history_id = uuid.UUID(decision.json()["history"]["id"])
    user = db_session.get(User, ctx.user_id)
    assert user is not None
    db_session.delete(user)
    db_session.commit()
    db_session.expire_all()
    history = db_session.get(CandidateApplicationHistory, history_id)
    assert history is not None
    assert history.recruiter_user_id == ctx.user_id


def test_concurrent_shortlist_add_creates_one_application_and_one_history(
    client, db_session, test_engine
):
    ctx = _setup_workflow(client, db_session)
    barrier = threading.Barrier(2)

    def _add() -> bool:
        with Session(test_engine) as session:
            user = session.get(User, ctx.user_id)
            assert user is not None
            service = RecruiterWorkflowService(
                CandidateApplicationRepository(session)
            )
            barrier.wait(timeout=5)
            _, changed = service.add_to_shortlist(
                current_user=user,
                job_id=ctx.job_id,
                candidate_id=ctx.candidate_id,
            )
            return changed

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: _add(), range(2)))

    assert sorted(results) == [False, True]
    assert db_session.scalar(
        select(func.count()).select_from(CandidateApplication)
    ) == 1
    application = db_session.scalar(
        select(CandidateApplication).where(
            CandidateApplication.job_id == ctx.job_id,
            CandidateApplication.candidate_id == ctx.candidate_id,
        )
    )
    assert application is not None
    assert application.status == "shortlisted"
    assert db_session.scalar(
        select(func.count()).select_from(CandidateApplicationHistory)
    ) == 1
    history = db_session.scalar(select(CandidateApplicationHistory))
    assert history is not None
    assert history.action == "shortlist_added"


def test_concurrent_identical_decision_creates_one_history_entry(
    client, db_session, test_engine
):
    ctx = _setup_workflow(client, db_session)
    barrier = threading.Barrier(2)
    payload = DecisionCreate(decision="reject", reason="Concurrent rejection")

    def _decide() -> bool:
        with Session(test_engine) as session:
            user = session.get(User, ctx.user_id)
            assert user is not None
            service = RecruiterWorkflowService(
                CandidateApplicationRepository(session)
            )
            barrier.wait(timeout=5)
            _, history = service.record_decision(
                current_user=user,
                job_id=ctx.job_id,
                candidate_id=ctx.candidate_id,
                payload=payload,
            )
            return history is not None

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: _decide(), range(2)))

    assert sorted(results) == [False, True]
    assert db_session.scalar(
        select(func.count()).select_from(CandidateApplication)
    ) == 1
    application = db_session.scalar(select(CandidateApplication))
    assert application is not None
    assert application.status == "rejected"
    assert db_session.scalar(
        select(func.count()).select_from(CandidateApplicationHistory)
    ) == 1
    history = db_session.scalar(select(CandidateApplicationHistory))
    assert history is not None
    assert history.action == "reject"
    assert history.new_status == "rejected"
    assert history.reason == "Concurrent rejection"
    assert history.recruiter_user_id == ctx.user_id
