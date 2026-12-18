from __future__ import annotations

import hashlib
import logging
import uuid
from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Candidate, Resume, ResumeExtraction, User

PASSWORD = "correct-horse-battery"
RESUMES_BASE = "/api/v1/resumes"
JOBS_BASE = "/api/v1/jobs"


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
        "/auth/login", json={"email": email, "password": PASSWORD}
    )
    assert response.status_code == 200, response.text
    return response.json()["access_token"]


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _create_recruiter(client, admin_token: str):
    response = client.post(
        "/users",
        headers=_headers(admin_token),
        json={
            "email": "recruiter@acme.example.com",
            "password": PASSWORD,
            "role": "recruiter",
        },
    )
    assert response.status_code == 201, response.text
    return response.json(), _login(client, "recruiter@acme.example.com")


def _create_job(client, token: str) -> str:
    response = client.post(
        JOBS_BASE,
        headers=_headers(token),
        json={"title": "Backend Engineer", "description": "Build APIs."},
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


def _seed_resume(
    db_session: Session,
    *,
    org_id: uuid.UUID,
    user_id: uuid.UUID,
    job_id: uuid.UUID,
) -> Resume:
    suffix = uuid.uuid4().hex
    candidate = Candidate(org_id=org_id)
    db_session.add(candidate)
    db_session.flush()
    resume = Resume(
        org_id=org_id,
        job_id=job_id,
        candidate_id=candidate.id,
        original_filename="candidate.pdf",
        storage_key=f"resumes/{org_id}/{suffix}.pdf",
        file_size=100,
        mime_type="application/pdf",
        sha256_hash=hashlib.sha256(suffix.encode()).hexdigest(),
        processing_status="completed",
        extracted_text="Private raw resume text: Alice Example",
        page_count=1,
        processed_at=datetime.now(timezone.utc),
    )
    db_session.add(resume)
    db_session.commit()
    return resume


def _seed_extraction(
    db_session: Session,
    resume: Resume,
    *,
    status: str,
    structured_data: dict | None = None,
    error_category: str | None = None,
    attempt_number: int = 1,
    input_tokens: int | None = 1200,
    output_tokens: int | None = 300,
    total_tokens: int | None = 1500,
    estimated_cost: Decimal | None = Decimal("0.000360"),
    duration_ms: int | None = 250,
) -> ResumeExtraction:
    extraction = ResumeExtraction(
        org_id=resume.org_id,
        resume_id=resume.id,
        extraction_status=status,
        structured_data=structured_data,
        model_name="gpt-4o-mini-2024-07-18",
        prompt_version="resume-extraction-v1",
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        total_tokens=total_tokens,
        estimated_cost=estimated_cost,
        processing_duration_ms=duration_ms,
        attempt_number=attempt_number,
        error_category=error_category,
    )
    db_session.add(extraction)
    db_session.commit()
    return extraction


def _current_user(db_session: Session, email: str) -> User:
    user = db_session.scalar(select(User).where(User.email == email))
    assert user is not None
    return user


def test_extraction_endpoint_requires_auth_and_returns_not_started(client, db_session):
    admin = _register(client)
    token = _login(client)
    user = _current_user(db_session, "admin@acme.example.com")
    job_id = _create_job(client, token)
    resume = _seed_resume(
        db_session,
        org_id=user.org_id,
        user_id=user.id,
        job_id=uuid.UUID(job_id),
    )

    path = f"{RESUMES_BASE}/{resume.id}/extraction"
    assert client.get(path).status_code == 401

    response = client.get(path, headers=_headers(token))
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["resume_id"] == str(resume.id)
    assert body["extraction_status"] == "not_started"
    assert body["structured_profile"] is None
    assert body["model_name"] is None
    assert body["estimated_cost"] is None
    assert body["attempt_number"] is None
    assert body["error_category"] is None
    assert "Private raw resume text" not in response.text
    assert admin["org_id"] == str(user.org_id)


def test_completed_extraction_returns_profile_metadata_and_no_raw_content(
    client, db_session
):
    _register(client)
    token = _login(client)
    user = _current_user(db_session, "admin@acme.example.com")
    job_id = _create_job(client, token)
    resume = _seed_resume(
        db_session,
        org_id=user.org_id,
        user_id=user.id,
        job_id=uuid.UUID(job_id),
    )
    _seed_extraction(
        db_session,
        resume,
        status="completed",
        structured_data={
            "skills": [{"name": "Python", "evidence": "Python APIs"}],
            "professional_summary": {"summary": "Backend engineer"},
        },
    )

    response = client.get(
        f"{RESUMES_BASE}/{resume.id}/extraction", headers=_headers(token)
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["resume_id"] == str(resume.id)
    assert body["extraction_status"] == "completed"
    assert body["structured_profile"]["skills"] == [
        {
            "name": "Python",
            "category": None,
            "evidence": "Python APIs",
            "proficiency": None,
        }
    ]
    assert body["structured_profile"]["professional_summary"]["summary"] == (
        "Backend engineer"
    )
    assert body["model_name"] == "gpt-4o-mini-2024-07-18"
    assert body["prompt_version"] == "resume-extraction-v1"
    assert body["input_tokens"] == 1200
    assert body["output_tokens"] == 300
    assert body["total_tokens"] == 1500
    assert body["estimated_cost"] == "0.000360"
    assert body["processing_duration_ms"] == 250
    assert body["attempt_number"] == 1
    assert body["error_category"] is None
    assert body["processing_timestamp"] is not None
    assert body["created_at"] is not None
    assert body["updated_at"] is not None
    assert set(body) == {
        "resume_id",
        "extraction_status",
        "structured_profile",
        "model_name",
        "prompt_version",
        "input_tokens",
        "output_tokens",
        "total_tokens",
        "estimated_cost",
        "processing_duration_ms",
        "attempt_number",
        "error_category",
        "processing_timestamp",
        "created_at",
        "updated_at",
    }
    for forbidden in (
        "extracted_text",
        "Private raw resume text",
        "storage_key",
        "original_filename",
        "api_key",
        "system_prompt",
        "messages",
        "user_payload",
    ):
        assert forbidden not in response.text


def test_extraction_endpoint_returns_latest_failed_or_processing_attempt(
    client, db_session
):
    _register(client)
    token = _login(client)
    user = _current_user(db_session, "admin@acme.example.com")
    job_id = _create_job(client, token)
    resume = _seed_resume(
        db_session,
        org_id=user.org_id,
        user_id=user.id,
        job_id=uuid.UUID(job_id),
    )
    _seed_extraction(
        db_session,
        resume,
        status="failed",
        error_category="timeout",
        attempt_number=1,
        estimated_cost=None,
    )
    _seed_extraction(
        db_session,
        resume,
        status="processing",
        attempt_number=2,
        input_tokens=None,
        output_tokens=None,
        total_tokens=None,
        estimated_cost=None,
        duration_ms=None,
    )

    response = client.get(
        f"{RESUMES_BASE}/{resume.id}/extraction", headers=_headers(token)
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["extraction_status"] == "processing"
    assert body["structured_profile"] is None
    assert body["attempt_number"] == 2
    assert body["error_category"] is None
    assert body["estimated_cost"] is None


def test_failed_extraction_returns_failure_category(client, db_session):
    _register(client)
    token = _login(client)
    user = _current_user(db_session, "admin@acme.example.com")
    job_id = _create_job(client, token)
    resume = _seed_resume(
        db_session,
        org_id=user.org_id,
        user_id=user.id,
        job_id=uuid.UUID(job_id),
    )
    _seed_extraction(
        db_session,
        resume,
        status="failed",
        error_category="invalid_structured_output",
        estimated_cost=None,
    )

    response = client.get(
        f"{RESUMES_BASE}/{resume.id}/extraction", headers=_headers(token)
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["extraction_status"] == "failed"
    assert body["error_category"] == "invalid_structured_output"
    assert body["structured_profile"] is None


def test_corrupt_stored_profile_is_hidden_without_leaking_content(
    client, db_session, caplog
):
    caplog.set_level(logging.ERROR)
    _register(client)
    token = _login(client)
    user = _current_user(db_session, "admin@acme.example.com")
    job_id = _create_job(client, token)
    resume = _seed_resume(
        db_session,
        org_id=user.org_id,
        user_id=user.id,
        job_id=uuid.UUID(job_id),
    )
    _seed_extraction(
        db_session,
        resume,
        status="completed",
        structured_data={"overall_score": 100, "secret": "stored-only-value"},
    )

    response = client.get(
        f"{RESUMES_BASE}/{resume.id}/extraction", headers=_headers(token)
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["extraction_status"] == "completed"
    assert body["structured_profile"] is None
    assert "overall_score" not in response.text
    assert "stored-only-value" not in caplog.text


def test_extraction_endpoint_enforces_tenant_isolation_and_missing_resume(
    client, db_session
):
    acme = _register(client, email="admin@acme.example.com", organization_name="Acme")
    acme_token = _login(client, "admin@acme.example.com")
    acme_user = _current_user(db_session, "admin@acme.example.com")
    acme_job_id = _create_job(client, acme_token)
    acme_resume = _seed_resume(
        db_session,
        org_id=acme_user.org_id,
        user_id=acme_user.id,
        job_id=uuid.UUID(acme_job_id),
    )
    _seed_extraction(
        db_session,
        acme_resume,
        status="completed",
        structured_data={"skills": [{"name": "Python"}]},
    )
    acme_recruiter, recruiter_token = _create_recruiter(client, acme_token)

    recruiter_response = client.get(
        f"{RESUMES_BASE}/{acme_resume.id}/extraction",
        headers=_headers(recruiter_token),
    )
    assert recruiter_response.status_code == 200, recruiter_response.text
    assert recruiter_response.json()["extraction_status"] == "completed"
    assert acme_recruiter["org_id"] == acme["org_id"]

    _register(
        client, email="admin@globex.example.com", organization_name="Globex"
    )
    globex_token = _login(client, "admin@globex.example.com")

    cross_org = client.get(
        f"{RESUMES_BASE}/{acme_resume.id}/extraction",
        headers=_headers(globex_token),
    )
    assert cross_org.status_code == 404
    assert cross_org.json()["detail"] == "Resume not found"

    missing = client.get(
        f"{RESUMES_BASE}/{uuid.uuid4()}/extraction",
        headers=_headers(acme_token),
    )
    assert missing.status_code == 404
    assert missing.json()["detail"] == "Resume not found"

    bad_id = client.get(
        f"{RESUMES_BASE}/not-a-uuid/extraction", headers=_headers(acme_token)
    )
    assert bad_id.status_code == 422
