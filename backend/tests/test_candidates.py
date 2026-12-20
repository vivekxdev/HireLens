from __future__ import annotations

import hashlib
import logging
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from types import SimpleNamespace
from typing import Any

import pytest
from sqlalchemy import event, select
from sqlalchemy.orm import Session

from app.models import Candidate, Resume, ResumeExtraction, User
from app.repositories.candidate_repository import CandidateRepository
from app.services.candidate_service import CandidateService

PASSWORD = "correct-horse-battery"
CANDIDATES_BASE = "/api/v1/candidates"
JOBS_BASE = "/api/v1/jobs"
BASE_TIME = datetime(2026, 1, 1, 9, 0, 0, tzinfo=timezone.utc)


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


def _create_recruiter(
    client,
    admin_token: str,
    *,
    email: str = "recruiter@acme.example.com",
):
    response = client.post(
        "/users",
        headers=_headers(admin_token),
        json={"email": email, "password": PASSWORD, "role": "recruiter"},
    )
    assert response.status_code == 201, response.text
    return response.json(), _login(client, email)


def _create_job(client, token: str, **overrides):
    payload = {
        "title": "Backend Engineer",
        "description": "Build APIs.",
        "department": "Engineering",
    }
    payload.update(overrides)
    response = client.post(JOBS_BASE, headers=_headers(token), json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def _seed_candidate(
    db_session: Session,
    *,
    org_id: uuid.UUID,
    full_name: str | None = None,
    email: str | None = None,
    phone: str | None = None,
    created_at: datetime | None = None,
) -> Candidate:
    candidate = Candidate(
        org_id=org_id,
        full_name=full_name,
        email=email,
        phone=phone,
    )
    if created_at is not None:
        candidate.created_at = created_at
        candidate.updated_at = created_at
    db_session.add(candidate)
    db_session.commit()
    return candidate


def _seed_resume(
    db_session: Session,
    *,
    candidate: Candidate,
    job_id: uuid.UUID,
    filename: str = "candidate.pdf",
    processing_status: str = "completed",
    created_at: datetime | None = None,
    processed_at: datetime | None = None,
    page_count: int | None = 1,
    extracted_text: str | None = "Private raw resume text: Alice Example",
) -> Resume:
    suffix = uuid.uuid4().hex
    terminal = processing_status in ("completed", "failed")
    resume = Resume(
        org_id=candidate.org_id,
        job_id=job_id,
        candidate_id=candidate.id,
        original_filename=filename,
        storage_key=f"resumes/{candidate.org_id}/{suffix}.pdf",
        file_size=4096,
        mime_type="application/pdf",
        sha256_hash=hashlib.sha256(suffix.encode()).hexdigest(),
        processing_status=processing_status,
        extracted_text=extracted_text if processing_status == "completed" else None,
        extraction_error=(
            "PDF contains no extractable text"
            if processing_status == "failed"
            else None
        ),
        page_count=page_count if processing_status == "completed" else None,
        processing_started_at=(
            created_at if processing_status in ("processing", "completed", "failed")
            else None
        ),
        processed_at=(
            processed_at
            if processed_at is not None
            else (created_at if terminal else None)
        ),
    )
    if created_at is not None:
        resume.created_at = created_at
        resume.updated_at = created_at
    db_session.add(resume)
    db_session.commit()
    return resume


def _seed_extraction(
    db_session: Session,
    resume: Resume,
    *,
    status: str = "completed",
    structured_data: dict[str, Any] | None = None,
    error_category: str | None = None,
    attempt_number: int = 1,
    created_at: datetime | None = None,
    updated_at: datetime | None = None,
) -> ResumeExtraction:
    if status == "completed" and structured_data is None:
        structured_data = {
            "skills": [{"name": "Python"}, {"name": "PostgreSQL"}],
            "professional_summary": {"summary": "Backend engineer"},
        }
    if status == "failed" and error_category is None:
        error_category = "timeout"
    if status in ("pending", "processing"):
        structured_data = None
        error_category = None
    extraction = ResumeExtraction(
        org_id=resume.org_id,
        resume_id=resume.id,
        extraction_status=status,
        structured_data=structured_data,
        model_name="gpt-4o-mini-2024-07-18",
        prompt_version="resume-extraction-v1",
        input_tokens=1200 if status == "completed" else None,
        output_tokens=300 if status == "completed" else None,
        total_tokens=1500 if status == "completed" else None,
        estimated_cost=Decimal("0.000360") if status == "completed" else None,
        processing_duration_ms=250 if status == "completed" else None,
        attempt_number=attempt_number,
        error_category=error_category,
    )
    if created_at is not None:
        extraction.created_at = created_at
        extraction.updated_at = updated_at or created_at
    elif updated_at is not None:
        extraction.updated_at = updated_at
    db_session.add(extraction)
    db_session.commit()
    return extraction


def _seed_candidate_with_completed_extraction(
    db_session: Session,
    *,
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    full_name: str | None = None,
    email: str | None = None,
    skills: list[str] | None = None,
    created_at: datetime | None = None,
    extraction_created_at: datetime | None = None,
) -> Candidate:
    candidate = _seed_candidate(
        db_session,
        org_id=org_id,
        full_name=full_name,
        email=email,
        created_at=created_at,
    )
    resume = _seed_resume(
        db_session,
        candidate=candidate,
        job_id=job_id,
        created_at=extraction_created_at or created_at,
    )
    _seed_extraction(
        db_session,
        resume,
        structured_data={
            "skills": [{"name": skill} for skill in (skills or ["Python"])],
        },
        created_at=extraction_created_at or created_at,
    )
    return candidate


def _parse_dt(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def test_candidate_endpoints_require_authentication(client, db_session):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(client, token)
    candidate = _seed_candidate(
        db_session,
        org_id=org_id,
        full_name="Alice Example",
        email="alice@example.com",
    )

    list_path = CANDIDATES_BASE
    detail_path = f"{CANDIDATES_BASE}/{candidate.id}"
    assert client.get(list_path).status_code == 401
    assert client.get(detail_path).status_code == 401

    bad_headers = _headers("not-a-jwt")
    assert client.get(list_path, headers=bad_headers).status_code == 401
    assert client.get(detail_path, headers=bad_headers).status_code == 401
    assert job["org_id"] == admin["org_id"]


def test_list_candidates_is_scoped_to_organization(client, db_session):
    admin_a = _register(
        client,
        email="admin@org-a.example.com",
        organization_name="Org A",
    )
    token_a = _login(client, "admin@org-a.example.com")
    _register(
        client,
        email="admin@org-b.example.com",
        organization_name="Org B",
    )
    token_b = _login(client, "admin@org-b.example.com")
    job_a = _create_job(client, token_a, title="Org A Role")
    job_b = _create_job(client, token_b, title="Org B Role")
    org_a = uuid.UUID(admin_a["org_id"])

    org_b_row = db_session.scalar(
        select(User).where(User.email == "admin@org-b.example.com")
    )
    assert org_b_row is not None

    candidate_a = _seed_candidate_with_completed_extraction(
        db_session,
        org_id=org_a,
        job_id=uuid.UUID(job_a["id"]),
        full_name="Alice Org A",
        email="alice@org-a.example.com",
        created_at=BASE_TIME,
    )
    candidate_b = _seed_candidate_with_completed_extraction(
        db_session,
        org_id=org_b_row.org_id,
        job_id=uuid.UUID(job_b["id"]),
        full_name="Bob Org B",
        email="bob@org-b.example.com",
        created_at=BASE_TIME + timedelta(minutes=5),
    )

    response_a = client.get(CANDIDATES_BASE, headers=_headers(token_a))
    assert response_a.status_code == 200, response_a.text
    body_a = response_a.json()
    assert body_a["total"] == 1
    assert [item["id"] for item in body_a["items"]] == [str(candidate_a.id)]
    assert body_a["items"][0]["org_id"] == admin_a["org_id"]
    assert "Bob Org B" not in response_a.text
    assert "bob@org-b.example.com" not in response_a.text

    response_b = client.get(CANDIDATES_BASE, headers=_headers(token_b))
    assert response_b.status_code == 200, response_b.text
    body_b = response_b.json()
    assert body_b["total"] == 1
    assert [item["id"] for item in body_b["items"]] == [str(candidate_b.id)]
    assert "Alice Org A" not in response_b.text


def test_list_candidates_summary_shape_and_no_sensitive_data(client, db_session):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(client, token, title="Backend Engineer")
    candidate = _seed_candidate(
        db_session,
        org_id=org_id,
        full_name="Alice Example",
        email="alice@example.com",
        phone="+15550100",
        created_at=BASE_TIME,
    )
    resume_created = BASE_TIME + timedelta(minutes=1)
    resume_processed = BASE_TIME + timedelta(minutes=2)
    resume = _seed_resume(
        db_session,
        candidate=candidate,
        job_id=uuid.UUID(job["id"]),
        filename="alice-resume.pdf",
        created_at=resume_created,
        processed_at=resume_processed,
        extracted_text="Private raw resume text: Alice Example",
    )
    _seed_extraction(
        db_session,
        resume,
        structured_data={
            "skills": [
                {"name": "Python"},
                {"name": "python"},
                {"name": "PostgreSQL"},
            ],
            "professional_summary": {"summary": "Backend engineer"},
        },
        created_at=BASE_TIME + timedelta(minutes=3),
    )
    bare_candidate = _seed_candidate(
        db_session,
        org_id=org_id,
        full_name="Bare Candidate",
        created_at=BASE_TIME - timedelta(minutes=10),
    )

    response = client.get(CANDIDATES_BASE, headers=_headers(token))
    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body) == {
        "items",
        "total",
        "page",
        "page_size",
        "total_pages",
        "has_next",
        "has_previous",
    }
    assert body["total"] == 2
    items_by_id = {item["id"]: item for item in body["items"]}
    item = items_by_id[str(candidate.id)]
    assert set(item) == {
        "id",
        "org_id",
        "full_name",
        "email",
        "resume_count",
        "latest_resume",
        "extraction_status",
        "skills",
        "created_at",
        "updated_at",
    }
    assert item["org_id"] == admin["org_id"]
    assert item["full_name"] == "Alice Example"
    assert item["email"] == "alice@example.com"
    assert item["resume_count"] == 1
    assert item["extraction_status"] == "completed"
    assert item["skills"] == ["Python", "PostgreSQL"]
    assert item["latest_resume"] == {
        "id": str(resume.id),
        "job_id": job["id"],
        "job_title": "Backend Engineer",
        "processing_status": "completed",
        "uploaded_at": item["latest_resume"]["uploaded_at"],
        "processed_at": item["latest_resume"]["processed_at"],
    }
    assert set(item["latest_resume"]) == {
        "id",
        "job_id",
        "job_title",
        "processing_status",
        "uploaded_at",
        "processed_at",
    }
    assert _parse_dt(item["latest_resume"]["uploaded_at"]) == resume_created
    assert _parse_dt(item["latest_resume"]["processed_at"]) == resume_processed

    bare = items_by_id[str(bare_candidate.id)]
    assert bare["resume_count"] == 0
    assert bare["latest_resume"] is None
    assert bare["extraction_status"] == "not_started"
    assert bare["skills"] == []

    for forbidden in (
        "Private raw resume text",
        "storage_key",
        "resumes/",
        "sha256",
        "processing_token",
        "processing_attempts",
        "original_filename",
        "alice-resume.pdf",
        "extracted_profile",
        "structured_profile",
        "Backend engineer",
        "phone",
        "+15550100",
    ):
        assert forbidden not in response.text


def test_list_candidates_pagination_and_sort_order(client, db_session):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(client, token)
    job_id = uuid.UUID(job["id"])
    candidates = [
        _seed_candidate_with_completed_extraction(
            db_session,
            org_id=org_id,
            job_id=job_id,
            full_name=f"Candidate {index}",
            email=f"candidate{index}@example.com",
            created_at=BASE_TIME + timedelta(minutes=index),
        )
        for index in range(5)
    ]
    ordered_ids = [str(candidate.id) for candidate in candidates]

    collected: list[str] = []
    for page in (1, 2, 3):
        response = client.get(
            CANDIDATES_BASE,
            headers=_headers(token),
            params={"page": page, "page_size": 2},
        )
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["page"] == page
        assert body["page_size"] == 2
        assert body["total"] == 5
        assert body["total_pages"] == 3
        assert body["has_next"] is (page < 3)
        assert body["has_previous"] is (page > 1)
        collected.extend(item["id"] for item in body["items"])

    assert collected == list(reversed(ordered_ids))

    first = client.get(
        CANDIDATES_BASE,
        headers=_headers(token),
        params={"page": 1, "page_size": 2},
    ).json()
    repeat = client.get(
        CANDIDATES_BASE,
        headers=_headers(token),
        params={"page": 1, "page_size": 2},
    ).json()
    assert [item["id"] for item in repeat["items"]] == [
        item["id"] for item in first["items"]
    ]

    beyond = client.get(
        CANDIDATES_BASE,
        headers=_headers(token),
        params={"page": 4, "page_size": 2},
    ).json()
    assert beyond["items"] == []
    assert beyond["total"] == 5
    assert beyond["total_pages"] == 3
    assert beyond["has_next"] is False
    assert beyond["has_previous"] is True

    ascending = client.get(
        CANDIDATES_BASE,
        headers=_headers(token),
        params={"sort_by": "created_at", "sort_order": "asc", "page_size": 2},
    )
    assert ascending.status_code == 200, ascending.text
    assert [item["id"] for item in ascending.json()["items"]] == ordered_ids[:2]


def test_list_candidates_search_by_name_and_email(client, db_session):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(client, token)
    job_id = uuid.UUID(job["id"])
    seed_values = [
        ("Alice Example", "alice@example.com"),
        ("Bob Builder", "bob@builder.example.com"),
        ("Alice Cooper", "alice.cooper@example.com"),
        ("100% Match", "percent@example.com"),
        ("100X Match", "xmatch@example.com"),
        ("Node_JS Dev", "nodejs@example.com"),
        ("NodeXJS Dev", "nodexjs@example.com"),
        (None, "noname@example.com"),
    ]
    seeded = {}
    for index, (name, email) in enumerate(seed_values):
        candidate = _seed_candidate(
            db_session,
            org_id=org_id,
            full_name=name,
            email=email,
            created_at=BASE_TIME + timedelta(minutes=index),
        )
        seeded[email] = str(candidate.id)

    def _search(term: str) -> list[str]:
        response = client.get(
            CANDIDATES_BASE,
            headers=_headers(token),
            params={"search": term},
        )
        assert response.status_code == 200, response.text
        return [item["email"] for item in response.json()["items"]]

    assert set(_search("alice")) == {
        "alice@example.com",
        "alice.cooper@example.com",
    }
    assert _search("  ALICE@EXAMPLE.COM  ") == ["alice@example.com"]
    assert _search("COOPER") == ["alice.cooper@example.com"]
    assert _search("noname@") == ["noname@example.com"]
    assert _search("%") == ["percent@example.com"]
    assert _search("_") == ["nodejs@example.com"]
    assert _search("no-such-person") == []

    empty = client.get(
        CANDIDATES_BASE,
        headers=_headers(token),
        params={"search": "no-such-person"},
    ).json()
    assert empty["total"] == 0
    assert empty["items"] == []
    assert empty["total_pages"] == 0
    assert empty["has_next"] is False
    assert empty["has_previous"] is False
    assert set(seeded.values())


def test_list_candidates_filters_by_job_without_duplicates(client, db_session):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    other_admin = _register(
        client,
        email="admin@other.example.com",
        organization_name="Other",
    )
    other_token = _login(client, "admin@other.example.com")
    other_org = uuid.UUID(other_admin["org_id"])

    job_one = _create_job(client, token, title="Job One")
    job_two = _create_job(client, token, title="Job Two")
    archived_job = _create_job(client, token, title="Archived Job")
    other_job = _create_job(client, other_token, title="Other Org Job")
    archived_response = client.delete(
        f"{JOBS_BASE}/{archived_job['id']}", headers=_headers(token)
    )
    assert archived_response.status_code == 204

    candidate_one = _seed_candidate(
        db_session, org_id=org_id, full_name="One", created_at=BASE_TIME
    )
    _seed_resume(
        db_session, candidate=candidate_one, job_id=uuid.UUID(job_one["id"])
    )
    candidate_two = _seed_candidate(
        db_session,
        org_id=org_id,
        full_name="Two",
        created_at=BASE_TIME + timedelta(minutes=1),
    )
    _seed_resume(
        db_session, candidate=candidate_two, job_id=uuid.UUID(job_two["id"])
    )
    candidate_both = _seed_candidate(
        db_session,
        org_id=org_id,
        full_name="Both Jobs",
        created_at=BASE_TIME + timedelta(minutes=2),
    )
    _seed_resume(
        db_session,
        candidate=candidate_both,
        job_id=uuid.UUID(job_one["id"]),
        filename="first.pdf",
    )
    _seed_resume(
        db_session,
        candidate=candidate_both,
        job_id=uuid.UUID(job_two["id"]),
        filename="second.pdf",
    )
    candidate_archived = _seed_candidate(
        db_session,
        org_id=org_id,
        full_name="Archived Candidate",
        created_at=BASE_TIME + timedelta(minutes=3),
    )
    _seed_resume(
        db_session,
        candidate=candidate_archived,
        job_id=uuid.UUID(archived_job["id"]),
    )
    other_candidate = _seed_candidate(
        db_session, org_id=other_org, full_name="Other Candidate"
    )
    _seed_resume(
        db_session,
        candidate=other_candidate,
        job_id=uuid.UUID(other_job["id"]),
    )

    by_job_one = client.get(
        CANDIDATES_BASE,
        headers=_headers(token),
        params={"job_id": job_one["id"]},
    )
    assert by_job_one.status_code == 200, by_job_one.text
    assert by_job_one.json()["total"] == 2
    assert [item["id"] for item in by_job_one.json()["items"]] == [
        str(candidate_both.id),
        str(candidate_one.id),
    ]

    combined = client.get(
        CANDIDATES_BASE,
        headers=_headers(token),
        params={"job_id": job_two["id"], "search": "both"},
    )
    assert combined.status_code == 200, combined.text
    assert [item["id"] for item in combined.json()["items"]] == [
        str(candidate_both.id)
    ]

    for unknown_job in (
        str(archived_job["id"]),
        str(other_job["id"]),
        str(uuid.uuid4()),
    ):
        missing = client.get(
            CANDIDATES_BASE,
            headers=_headers(token),
            params={"job_id": unknown_job},
        )
        assert missing.status_code == 404, missing.text
        assert missing.json() == {"detail": "Job not found"}

    unfiltered = client.get(CANDIDATES_BASE, headers=_headers(token)).json()
    assert unfiltered["total"] == 4
    archived_item = next(
        item
        for item in unfiltered["items"]
        if item["id"] == str(candidate_archived.id)
    )
    assert archived_item["latest_resume"]["job_title"] == "Archived Job"


def test_list_candidates_filters_by_extraction_status(client, db_session):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(client, token)
    job_id = uuid.UUID(job["id"])

    def seed_candidate(name: str):
        candidate = _seed_candidate(
            db_session, org_id=org_id, full_name=name
        )
        resume = _seed_resume(db_session, candidate=candidate, job_id=job_id)
        return candidate, resume

    not_started, _ = seed_candidate("Not Started")

    pending, pending_resume = seed_candidate("Pending")
    _seed_extraction(db_session, pending_resume, status="pending")
    assert pending.id

    processing, processing_resume = seed_candidate("Processing")
    _seed_extraction(db_session, processing_resume, status="processing")
    assert processing.id

    completed, completed_resume = seed_candidate("Completed")
    _seed_extraction(
        db_session,
        completed_resume,
        status="failed",
        error_category="timeout",
        attempt_number=1,
        created_at=BASE_TIME + timedelta(minutes=1),
    )
    _seed_extraction(
        db_session,
        completed_resume,
        status="completed",
        attempt_number=2,
        created_at=BASE_TIME + timedelta(minutes=2),
    )

    failed, failed_resume = seed_candidate("Failed")
    _seed_extraction(
        db_session,
        failed_resume,
        status="failed",
        error_category="invalid_structured_output",
        created_at=BASE_TIME,
    )

    restarted_failed, restarted_failed_resume = seed_candidate("Restarted Failed")
    _seed_extraction(
        db_session,
        restarted_failed_resume,
        status="completed",
        attempt_number=1,
        created_at=BASE_TIME + timedelta(minutes=1),
    )
    _seed_extraction(
        db_session,
        restarted_failed_resume,
        status="failed",
        error_category="timeout",
        attempt_number=2,
        created_at=BASE_TIME + timedelta(minutes=2),
    )

    restarted_completed, restarted_completed_resume = seed_candidate(
        "Restarted Completed"
    )
    _seed_extraction(
        db_session,
        restarted_completed_resume,
        status="failed",
        error_category="timeout",
        attempt_number=1,
        created_at=BASE_TIME + timedelta(minutes=1),
    )
    _seed_extraction(
        db_session,
        restarted_completed_resume,
        status="completed",
        attempt_number=2,
        created_at=BASE_TIME + timedelta(minutes=2),
    )

    multi_resume, multi_resume_one = seed_candidate("Multi Resume")
    _seed_extraction(
        db_session,
        multi_resume_one,
        status="completed",
        created_at=BASE_TIME + timedelta(minutes=1),
    )
    other_job = _create_job(client, token, title="Second Job")
    resume_two = _seed_resume(
        db_session,
        candidate=multi_resume,
        job_id=uuid.UUID(other_job["id"]),
        filename="second.pdf",
        created_at=BASE_TIME + timedelta(minutes=3),
    )
    _seed_extraction(
        db_session,
        resume_two,
        status="pending",
        created_at=BASE_TIME + timedelta(minutes=5),
    )

    expected = {
        "not_started": {str(not_started.id)},
        "pending": {str(pending.id), str(multi_resume.id)},
        "processing": {str(processing.id)},
        "completed": {str(completed.id), str(restarted_completed.id)},
        "failed": {str(failed.id), str(restarted_failed.id)},
    }
    for status_value, expected_ids in expected.items():
        response = client.get(
            CANDIDATES_BASE,
            headers=_headers(token),
            params={"extraction_status": status_value, "page_size": 100},
        )
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["total"] == len(expected_ids)
        assert {item["id"] for item in body["items"]} == expected_ids
        assert all(
            item["extraction_status"] == status_value for item in body["items"]
        )


def test_list_candidates_filters_by_skill_from_latest_completed_extraction(
    client, db_session
):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(client, token)
    job_id = uuid.UUID(job["id"])

    python_candidate = _seed_candidate_with_completed_extraction(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Python Candidate",
        skills=["Python", "FastAPI"],
        created_at=BASE_TIME,
    )
    postgres_candidate = _seed_candidate_with_completed_extraction(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Postgres Candidate",
        skills=["PostgreSQL"],
        created_at=BASE_TIME + timedelta(minutes=1),
    )
    failed_latest = _seed_candidate(
        db_session, org_id=org_id, full_name="Failed Latest"
    )
    failed_latest_resume = _seed_resume(
        db_session, candidate=failed_latest, job_id=job_id
    )
    _seed_extraction(
        db_session,
        failed_latest_resume,
        status="completed",
        attempt_number=1,
        structured_data={"skills": [{"name": "Python"}]},
        created_at=BASE_TIME + timedelta(minutes=1),
    )
    _seed_extraction(
        db_session,
        failed_latest_resume,
        status="failed",
        error_category="timeout",
        attempt_number=2,
        created_at=BASE_TIME + timedelta(minutes=2),
    )

    pending_candidate = _seed_candidate(
        db_session, org_id=org_id, full_name="Pending Candidate"
    )
    pending_resume = _seed_resume(
        db_session, candidate=pending_candidate, job_id=job_id
    )
    _seed_extraction(db_session, pending_resume, status="pending")

    not_started_candidate = _seed_candidate(
        db_session, org_id=org_id, full_name="Not Started Candidate"
    )
    _seed_resume(db_session, candidate=not_started_candidate, job_id=job_id)

    def _filter(skill: str) -> list[str]:
        response = client.get(
            CANDIDATES_BASE,
            headers=_headers(token),
            params={"skill": skill, "page_size": 100},
        )
        assert response.status_code == 200, response.text
        return [item["id"] for item in response.json()["items"]]

    assert _filter("python") == [str(python_candidate.id)]
    assert _filter("PYTHON") == [str(python_candidate.id)]
    assert _filter("  Python  ") == [str(python_candidate.id)]
    assert _filter("fastapi") == [str(python_candidate.id)]
    assert _filter("postgresql") == [str(postgres_candidate.id)]
    assert _filter("cobol") == []
    assert str(failed_latest.id) not in _filter("python")
    assert str(pending_candidate.id) not in _filter("python")
    assert str(not_started_candidate.id) not in _filter("python")


def test_get_candidate_detail_returns_profile_resumes_jobs_and_timestamps(
    client, db_session
):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(
        client,
        token,
        title="Backend Engineer",
        department="Engineering",
    )
    candidate_created = BASE_TIME
    candidate = _seed_candidate(
        db_session,
        org_id=org_id,
        full_name="Alice Example",
        email="alice@example.com",
        phone="+15550100",
        created_at=candidate_created,
    )
    resume_uploaded = BASE_TIME + timedelta(minutes=1)
    resume_processed = BASE_TIME + timedelta(minutes=2)
    resume = _seed_resume(
        db_session,
        candidate=candidate,
        job_id=uuid.UUID(job["id"]),
        filename="alice-resume.pdf",
        created_at=resume_uploaded,
        processed_at=resume_processed,
        page_count=3,
        extracted_text="Private raw resume text: Alice Example",
    )
    first_attempt_at = BASE_TIME + timedelta(minutes=3)
    second_attempt_at = BASE_TIME + timedelta(minutes=4)
    _seed_extraction(
        db_session,
        resume,
        status="failed",
        error_category="timeout",
        attempt_number=1,
        created_at=first_attempt_at,
    )
    _seed_extraction(
        db_session,
        resume,
        status="completed",
        attempt_number=2,
        structured_data={
            "professional_summary": {
                "summary": "Backend engineer with API experience",
            },
            "skills": [
                {"name": "Python", "category": "language"},
                {"name": "FastAPI", "category": "framework"},
                {"name": "python"},
            ],
            "work_experience": [
                {"company_name": "Acme", "job_title": "Engineer"},
            ],
        },
        created_at=second_attempt_at,
    )

    response = client.get(
        f"{CANDIDATES_BASE}/{candidate.id}",
        headers=_headers(token),
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body) == {
        "id",
        "org_id",
        "full_name",
        "email",
        "phone",
        "created_at",
        "updated_at",
        "resume_count",
        "extraction_status",
        "skills",
        "extracted_profile",
        "jobs",
        "resumes",
    }
    assert body["id"] == str(candidate.id)
    assert body["org_id"] == admin["org_id"]
    assert body["full_name"] == "Alice Example"
    assert body["email"] == "alice@example.com"
    assert body["phone"] == "+15550100"
    assert _parse_dt(body["created_at"]) == candidate_created
    assert _parse_dt(body["updated_at"]) == candidate_created
    assert body["resume_count"] == 1
    assert body["extraction_status"] == "completed"
    assert body["skills"] == ["Python", "FastAPI"]
    assert body["extracted_profile"]["professional_summary"]["summary"] == (
        "Backend engineer with API experience"
    )
    assert [skill["name"] for skill in body["extracted_profile"]["skills"]] == [
        "Python",
        "FastAPI",
        "python",
    ]
    assert body["jobs"] == [
        {
            "id": job["id"],
            "title": "Backend Engineer",
            "department": "Engineering",
            "status": "open",
            "archived_at": None,
            "resume_count": 1,
        }
    ]

    assert len(body["resumes"]) == 1
    resume_body = body["resumes"][0]
    assert set(resume_body) == {
        "id",
        "job_id",
        "job_title",
        "original_filename",
        "file_size",
        "mime_type",
        "page_count",
        "processing_status",
        "processing_started_at",
        "processed_at",
        "uploaded_at",
        "updated_at",
        "extraction",
    }
    assert resume_body["id"] == str(resume.id)
    assert resume_body["job_id"] == job["id"]
    assert resume_body["job_title"] == "Backend Engineer"
    assert resume_body["original_filename"] == "alice-resume.pdf"
    assert resume_body["file_size"] == 4096
    assert resume_body["mime_type"] == "application/pdf"
    assert resume_body["page_count"] == 3
    assert resume_body["processing_status"] == "completed"
    assert _parse_dt(resume_body["processing_started_at"]) == resume_uploaded
    assert _parse_dt(resume_body["processed_at"]) == resume_processed
    assert _parse_dt(resume_body["uploaded_at"]) == resume_uploaded
    assert _parse_dt(resume_body["updated_at"]) == resume_uploaded

    extraction_body = resume_body["extraction"]
    assert set(extraction_body) == {
        "extraction_status",
        "attempt_number",
        "error_category",
        "created_at",
        "updated_at",
        "structured_profile",
    }
    assert extraction_body["extraction_status"] == "completed"
    assert extraction_body["attempt_number"] == 2
    assert extraction_body["error_category"] is None
    assert _parse_dt(extraction_body["created_at"]) == second_attempt_at
    assert _parse_dt(extraction_body["updated_at"]) == second_attempt_at
    assert extraction_body["structured_profile"]["skills"][0]["name"] == "Python"

    for forbidden in (
        "Private raw resume text",
        "storage_key",
        "resumes/",
        "sha256",
        "processing_token",
        "processing_attempts",
        "prompt_version",
        "model_name",
        "gpt-4o-mini",
        "resume-extraction-v1",
        "input_tokens",
        "estimated_cost",
        "api_key",
        "system_prompt",
    ):
        assert forbidden not in response.text


def test_candidate_detail_multi_resume_uses_latest_extraction_attempt(
    client, db_session
):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    first_job = _create_job(client, token, title="First Job")
    second_job = _create_job(client, token, title="Second Job")

    candidate = _seed_candidate(
        db_session,
        org_id=org_id,
        full_name="Multi Resume",
        email="multi@example.com",
        created_at=BASE_TIME,
    )
    old_resume = _seed_resume(
        db_session,
        candidate=candidate,
        job_id=uuid.UUID(first_job["id"]),
        filename="old.pdf",
        created_at=BASE_TIME + timedelta(minutes=1),
        processed_at=BASE_TIME + timedelta(minutes=2),
    )
    _seed_extraction(
        db_session,
        old_resume,
        status="completed",
        structured_data={
            "skills": [{"name": "Python"}, {"name": "Go"}],
            "professional_summary": {"summary": "Older summary"},
        },
        created_at=BASE_TIME + timedelta(minutes=3),
    )
    new_resume = _seed_resume(
        db_session,
        candidate=candidate,
        job_id=uuid.UUID(second_job["id"]),
        filename="new.pdf",
        created_at=BASE_TIME + timedelta(minutes=5),
        processed_at=BASE_TIME + timedelta(minutes=6),
    )
    _seed_extraction(
        db_session,
        new_resume,
        status="failed",
        error_category="rate_limit",
        attempt_number=1,
        created_at=BASE_TIME + timedelta(minutes=7),
    )

    detail = client.get(
        f"{CANDIDATES_BASE}/{candidate.id}",
        headers=_headers(token),
    )
    assert detail.status_code == 200, detail.text
    body = detail.json()
    assert body["resume_count"] == 2
    assert body["extraction_status"] == "failed"
    assert body["skills"] == []
    assert body["extracted_profile"] is None
    assert [resume["id"] for resume in body["resumes"]] == [
        str(new_resume.id),
        str(old_resume.id),
    ]
    assert [(job_item["id"], job_item["resume_count"]) for job_item in body["jobs"]] == [
        (second_job["id"], 1),
        (first_job["id"], 1),
    ]

    newest, older = body["resumes"]
    assert newest["extraction"]["extraction_status"] == "failed"
    assert newest["extraction"]["error_category"] == "rate_limit"
    assert newest["extraction"]["structured_profile"] is None
    assert older["extraction"]["extraction_status"] == "completed"
    assert older["extraction"]["attempt_number"] == 1
    assert older["extraction"]["structured_profile"]["professional_summary"][
        "summary"
    ] == "Older summary"
    assert [skill["name"] for skill in older["extraction"]["structured_profile"]["skills"]] == [
        "Python",
        "Go",
    ]

    listed = client.get(CANDIDATES_BASE, headers=_headers(token)).json()
    summary = listed["items"][0]
    assert summary["resume_count"] == 2
    assert summary["extraction_status"] == "failed"
    assert summary["skills"] == []
    assert summary["latest_resume"]["id"] == str(new_resume.id)
    assert summary["latest_resume"]["job_id"] == second_job["id"]
    assert summary["latest_resume"]["job_title"] == "Second Job"
    assert summary["latest_resume"]["processing_status"] == "completed"

    completed_candidate = _seed_candidate(
        db_session,
        org_id=org_id,
        full_name="Both Completed",
        created_at=BASE_TIME + timedelta(minutes=10),
    )
    completed_old = _seed_resume(
        db_session,
        candidate=completed_candidate,
        job_id=uuid.UUID(first_job["id"]),
        created_at=BASE_TIME + timedelta(minutes=11),
    )
    _seed_extraction(
        db_session,
        completed_old,
        status="completed",
        structured_data={"skills": [{"name": "Go"}]},
        created_at=BASE_TIME + timedelta(minutes=12),
    )
    completed_new = _seed_resume(
        db_session,
        candidate=completed_candidate,
        job_id=uuid.UUID(second_job["id"]),
        created_at=BASE_TIME + timedelta(minutes=13),
    )
    _seed_extraction(
        db_session,
        completed_new,
        status="completed",
        structured_data={
            "skills": [{"name": "Rust"}],
            "professional_summary": {"summary": "Newest summary"},
        },
        created_at=BASE_TIME + timedelta(minutes=14),
    )

    completed_detail = client.get(
        f"{CANDIDATES_BASE}/{completed_candidate.id}",
        headers=_headers(token),
    ).json()
    assert completed_detail["extraction_status"] == "completed"
    assert completed_detail["skills"] == ["Rust"]
    assert completed_detail["extracted_profile"]["professional_summary"][
        "summary"
    ] == "Newest summary"


def test_get_candidate_bare_candidate_returns_empty_associations(
    client, db_session
):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    candidate = _seed_candidate(
        db_session,
        org_id=org_id,
        full_name="No Resumes",
        created_at=BASE_TIME,
    )

    response = client.get(
        f"{CANDIDATES_BASE}/{candidate.id}",
        headers=_headers(token),
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["full_name"] == "No Resumes"
    assert body["resume_count"] == 0
    assert body["extraction_status"] == "not_started"
    assert body["skills"] == []
    assert body["extracted_profile"] is None
    assert body["jobs"] == []
    assert body["resumes"] == []


def test_candidate_detail_missing_cross_org_and_invalid_ids(client, db_session):
    admin_a = _register(
        client,
        email="admin@org-a.example.com",
        organization_name="Org A",
    )
    token_a = _login(client, "admin@org-a.example.com")
    org_a = uuid.UUID(admin_a["org_id"])
    job_a = _create_job(client, token_a, title="Org A Role")
    candidate_a = _seed_candidate_with_completed_extraction(
        db_session,
        org_id=org_a,
        job_id=uuid.UUID(job_a["id"]),
        full_name="Secret Org A Candidate",
        email="secret@org-a.example.com",
    )
    _register(
        client,
        email="admin@org-b.example.com",
        organization_name="Org B",
    )
    token_b = _login(client, "admin@org-b.example.com")

    missing = client.get(
        f"{CANDIDATES_BASE}/{uuid.uuid4()}",
        headers=_headers(token_a),
    )
    assert missing.status_code == 404
    assert missing.json() == {"detail": "Candidate not found"}

    cross_org = client.get(
        f"{CANDIDATES_BASE}/{candidate_a.id}",
        headers=_headers(token_b),
    )
    assert cross_org.status_code == 404
    assert cross_org.json() == {"detail": "Candidate not found"}
    assert "Secret Org A Candidate" not in cross_org.text
    assert "secret@org-a.example.com" not in cross_org.text

    invalid = client.get(
        f"{CANDIDATES_BASE}/not-a-uuid",
        headers=_headers(token_a),
    )
    assert invalid.status_code == 422


def test_recruiter_can_list_and_view_candidates_and_org_scoping_holds(
    client, db_session
):
    admin_a = _register(
        client,
        email="admin@org-a.example.com",
        organization_name="Org A",
    )
    token_a = _login(client, "admin@org-a.example.com")
    org_a = uuid.UUID(admin_a["org_id"])
    recruiter, recruiter_token = _create_recruiter(client, token_a)
    job_a = _create_job(client, token_a, title="Org A Role")
    candidate_a = _seed_candidate_with_completed_extraction(
        db_session,
        org_id=org_a,
        job_id=uuid.UUID(job_a["id"]),
        full_name="Scoped Candidate",
        email="scoped@org-a.example.com",
        skills=["Python"],
    )
    _register(
        client,
        email="admin@org-b.example.com",
        organization_name="Org B",
    )
    token_b = _login(client, "admin@org-b.example.com")
    org_b_user = db_session.scalar(
        select(User).where(User.email == "admin@org-b.example.com")
    )
    assert org_b_user is not None
    job_b = _create_job(client, token_b, title="Org B Role")
    candidate_b = _seed_candidate_with_completed_extraction(
        db_session,
        org_id=org_b_user.org_id,
        job_id=uuid.UUID(job_b["id"]),
        full_name="Other Org Candidate",
        email="other@org-b.example.com",
        skills=["Python"],
    )

    listed = client.get(CANDIDATES_BASE, headers=_headers(recruiter_token))
    assert listed.status_code == 200, listed.text
    assert recruiter["org_id"] == admin_a["org_id"]
    assert [item["id"] for item in listed.json()["items"]] == [
        str(candidate_a.id)
    ]

    detail = client.get(
        f"{CANDIDATES_BASE}/{candidate_a.id}",
        headers=_headers(recruiter_token),
    )
    assert detail.status_code == 200, detail.text
    assert detail.json()["id"] == str(candidate_a.id)

    search_other = client.get(
        CANDIDATES_BASE,
        headers=_headers(token_a),
        params={"search": "Other Org Candidate"},
    )
    assert search_other.status_code == 200
    assert search_other.json()["items"] == []

    skill_filter = client.get(
        CANDIDATES_BASE,
        headers=_headers(token_a),
        params={"skill": "python"},
    )
    assert skill_filter.status_code == 200
    assert [item["id"] for item in skill_filter.json()["items"]] == [
        str(candidate_a.id)
    ]

    spoofed_list = client.get(
        CANDIDATES_BASE,
        headers=_headers(token_a),
        params={
            "org_id": str(org_b_user.org_id),
            "organization_id": str(org_b_user.org_id),
        },
    )
    assert spoofed_list.status_code == 200
    assert [item["id"] for item in spoofed_list.json()["items"]] == [
        str(candidate_a.id)
    ]

    spoofed_detail = client.get(
        f"{CANDIDATES_BASE}/{candidate_b.id}",
        headers=_headers(token_a),
        params={"org_id": admin_a["org_id"], "organization_id": admin_a["org_id"]},
    )
    assert spoofed_detail.status_code == 404
    assert spoofed_detail.json() == {"detail": "Candidate not found"}


def test_list_candidates_empty_results(client):
    _register(client)
    token = _login(client)

    response = client.get(CANDIDATES_BASE, headers=_headers(token))
    assert response.status_code == 200, response.text
    assert response.json() == {
        "items": [],
        "total": 0,
        "page": 1,
        "page_size": 20,
        "total_pages": 0,
        "has_next": False,
        "has_previous": False,
    }

    filtered = client.get(
        CANDIDATES_BASE,
        headers=_headers(token),
        params={
            "search": "nobody",
            "extraction_status": "completed",
            "skill": "Python",
        },
    )
    assert filtered.status_code == 200, filtered.text
    assert filtered.json()["items"] == []
    assert filtered.json()["total"] == 0


@pytest.mark.parametrize(
    "params",
    [
        {"page": 0},
        {"page": -1},
        {"page": "abc"},
        {"page_size": 0},
        {"page_size": 101},
        {"page_size": "many"},
        {"job_id": "not-a-uuid"},
        {"extraction_status": "unknown"},
        {"skill": "   "},
        {"skill": "x" * 101},
        {"search": "x" * 321},
        {"sort_by": "updated_at"},
        {"sort_order": "sideways"},
    ],
)
def test_list_candidates_rejects_invalid_query_params(client, params):
    _register(client)
    token = _login(client)
    response = client.get(
        CANDIDATES_BASE,
        headers=_headers(token),
        params=params,
    )
    assert response.status_code == 422, response.text


def test_list_candidates_pagination_query_count_is_constant(
    client, db_session, test_engine
):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(client, token)
    job_id = uuid.UUID(job["id"])
    caller = SimpleNamespace(org_id=org_id, id=uuid.UUID(admin["id"]))
    service = CandidateService(CandidateRepository(db_session))

    def seed(index: int) -> uuid.UUID:
        candidate = _seed_candidate(
            db_session,
            org_id=org_id,
            full_name=f"Candidate {index}",
            email=f"candidate{index}@example.com",
            created_at=BASE_TIME + timedelta(minutes=index),
        )
        candidate_id = candidate.id
        timestamp = BASE_TIME + timedelta(minutes=index)
        resume = _seed_resume(
            db_session,
            candidate=candidate,
            job_id=job_id,
            filename=f"candidate-{index}.pdf",
            created_at=timestamp,
        )
        _seed_extraction(db_session, resume, created_at=timestamp)
        return candidate_id

    def run_list() -> tuple[list[Any], int, list[str]]:
        statements: list[str] = []

        def before_cursor_execute(
            conn, cursor, statement, parameters, context, executemany
        ):
            statements.append(statement)

        event.listen(test_engine, "before_cursor_execute", before_cursor_execute)
        try:
            items, total = service.list_candidates(
                current_user=caller,
                page=1,
                page_size=20,
                search=None,
                job_id=None,
                extraction_status=None,
                skill=None,
                sort_by="created_at",
                sort_order="desc",
            )
        finally:
            event.remove(
                test_engine, "before_cursor_execute", before_cursor_execute
            )
        return items, total, statements

    first_id = seed(0)
    items_small, total_small, small_queries = run_list()
    assert total_small == 1
    assert len(items_small) == 1

    candidate_ids = [first_id]
    for index in range(1, 6):
        candidate_ids.append(seed(index))
    items_large, total_large, large_queries = run_list()
    assert total_large == 6
    assert len(items_large) == 6
    assert {item.id for item in items_large} == set(candidate_ids)
    assert len(large_queries) == len(small_queries) == 5, large_queries

    detail_statements: list[str] = []

    def before_detail(conn, cursor, statement, parameters, context, executemany):
        detail_statements.append(statement)

    event.listen(test_engine, "before_cursor_execute", before_detail)
    try:
        detail = service.get_candidate(current_user=caller, candidate_id=first_id)
    finally:
        event.remove(test_engine, "before_cursor_execute", before_detail)
    assert detail.id == first_id
    assert detail.resume_count == 1
    assert len(detail_statements) == 4, detail_statements


def test_corrupt_structured_profile_is_hidden_in_candidate_responses(
    client, db_session, caplog
):
    caplog.set_level(logging.ERROR)
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(client, token)
    candidate = _seed_candidate(
        db_session,
        org_id=org_id,
        full_name="Corrupt Profile",
        created_at=BASE_TIME,
    )
    resume = _seed_resume(
        db_session,
        candidate=candidate,
        job_id=uuid.UUID(job["id"]),
        created_at=BASE_TIME,
    )
    _seed_extraction(
        db_session,
        resume,
        status="completed",
        structured_data={
            "overall_score": 100,
            "secret": "stored-only-value",
        },
        created_at=BASE_TIME + timedelta(minutes=1),
    )

    listed = client.get(CANDIDATES_BASE, headers=_headers(token))
    assert listed.status_code == 200, listed.text
    item = listed.json()["items"][0]
    assert item["extraction_status"] == "completed"
    assert item["skills"] == []
    assert "stored-only-value" not in listed.text

    detail = client.get(
        f"{CANDIDATES_BASE}/{candidate.id}",
        headers=_headers(token),
    )
    assert detail.status_code == 200, detail.text
    body = detail.json()
    assert body["extraction_status"] == "completed"
    assert body["skills"] == []
    assert body["extracted_profile"] is None
    assert body["resumes"][0]["extraction"]["extraction_status"] == "completed"
    assert body["resumes"][0]["extraction"]["structured_profile"] is None
    assert "stored-only-value" not in detail.text
    assert "overall_score" not in detail.text
    assert "stored-only-value" not in caplog.text


def test_archived_job_associations_remain_visible_without_job_filter(
    client, db_session
):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(client, token, title="Soon Archived")
    candidate = _seed_candidate_with_completed_extraction(
        db_session,
        org_id=org_id,
        job_id=uuid.UUID(job["id"]),
        full_name="Archived Job Candidate",
        created_at=BASE_TIME,
    )
    archived = client.delete(f"{JOBS_BASE}/{job['id']}", headers=_headers(token))
    assert archived.status_code == 204

    listed = client.get(CANDIDATES_BASE, headers=_headers(token))
    assert listed.status_code == 200, listed.text
    assert [item["id"] for item in listed.json()["items"]] == [
        str(candidate.id)
    ]
    assert listed.json()["items"][0]["latest_resume"]["job_title"] == "Soon Archived"

    detail = client.get(
        f"{CANDIDATES_BASE}/{candidate.id}",
        headers=_headers(token),
    ).json()
    assert detail["jobs"][0]["id"] == job["id"]
    assert detail["jobs"][0]["archived_at"] is not None

    filtered = client.get(
        CANDIDATES_BASE,
        headers=_headers(token),
        params={"job_id": job["id"]},
    )
    assert filtered.status_code == 404
    assert filtered.json() == {"detail": "Job not found"}
