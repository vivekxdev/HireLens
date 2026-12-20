from __future__ import annotations

import hashlib
import logging
import uuid
from collections.abc import Iterator
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from types import SimpleNamespace
from typing import Any

import pytest
from sqlalchemy import event
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.matching.weights import MatchWeights
from app.models import Candidate, Resume, ResumeExtraction
from app.repositories.job_repository import JobRepository
from app.repositories.matching_repository import MatchingRepository
from app.services.matching_service import MatchingService

PASSWORD = "correct-horse-battery"
JOBS_BASE = "/api/v1/jobs"
BASE_TIME = datetime(2026, 1, 1, 9, 0, 0, tzinfo=timezone.utc)

EXPECTED_ITEM_KEYS = {
    "candidate_id",
    "full_name",
    "email",
    "match_status",
    "overall_score",
    "matched_required_skills",
    "missing_required_skills",
    "matched_preferred_skills",
    "required_skill_coverage",
    "evidence_completeness",
    "applied_weights",
    "signals",
    "missing_or_insufficient_evidence",
    "resume_id",
    "extraction_id",
}


def _is_canonical_uuid_string(value: str) -> bool:
    try:
        return str(uuid.UUID(value)) == value.lower()
    except ValueError:
        return False


def _iter_json_nodes(value: Any, path: str = "$") -> Iterator[tuple[str, Any]]:
    yield path, value
    if isinstance(value, dict):
        for key, child in value.items():
            yield from _iter_json_nodes(child, f"{path}.{key}")
    elif isinstance(value, list):
        for index, child in enumerate(value):
            yield from _iter_json_nodes(child, f"{path}[{index}]")


def _matches_url(job_id: str) -> str:
    return f"{JOBS_BASE}/{job_id}/matches"


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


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


def _profile_payload(
    *,
    skills: list[str] | None = None,
    work_experience: list[dict] | None = None,
    education: list[dict] | None = None,
    certifications: list[dict] | None = None,
    projects: list[dict] | None = None,
    additional_information: dict | None = None,
) -> dict:
    data: dict = {}
    if skills is not None:
        data["skills"] = [{"name": name} for name in skills]
    if work_experience is not None:
        data["work_experience"] = work_experience
    if education is not None:
        data["education"] = education
    if certifications is not None:
        data["certifications"] = certifications
    if projects is not None:
        data["projects"] = projects
    if additional_information is not None:
        data["additional_information"] = additional_information
    return data


def _role(start: str, end: str) -> dict:
    return {
        "company_name": "Acme",
        "job_title": "Engineer",
        "start_date": start,
        "end_date": end,
    }


def _seed_candidate(
    db_session: Session,
    *,
    org_id: uuid.UUID,
    full_name: str | None = None,
    email: str | None = None,
    phone: str | None = "555-0100",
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
    extracted_text: str | None = "Private raw resume text: secret-resume-text",
) -> Resume:
    suffix = uuid.uuid4().hex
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
        extracted_text=(
            extracted_text if processing_status == "completed" else None
        ),
        extraction_error=(
            "PDF contains no extractable text"
            if processing_status == "failed"
            else None
        ),
        page_count=2 if processing_status == "completed" else None,
        processed_at=created_at if processing_status == "completed" else None,
        processing_started_at=(
            created_at if processing_status in ("processing", "completed") else None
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
    structured_data: Any = None,
    error_category: str | None = None,
    attempt_number: int = 1,
    created_at: datetime | None = None,
    model_name: str = "gpt-4o-mini",
    prompt_version: str = "resume-extraction-v1",
) -> ResumeExtraction:
    if status == "completed" and structured_data is None:
        structured_data = _profile_payload(skills=["Python"])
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
        model_name=model_name,
        prompt_version=prompt_version,
        input_tokens=111 if status == "completed" else None,
        output_tokens=222 if status == "completed" else None,
        total_tokens=333 if status == "completed" else None,
        estimated_cost=Decimal("0.123456") if status == "completed" else None,
        processing_duration_ms=123 if status == "completed" else None,
        attempt_number=attempt_number,
        error_category=error_category,
    )
    if created_at is not None:
        extraction.created_at = created_at
        extraction.updated_at = created_at
    db_session.add(extraction)
    db_session.commit()
    return extraction


def _seed_candidate_profile(
    db_session: Session,
    *,
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    full_name: str,
    email: str | None = None,
    phone: str | None = "555-0100",
    profile: dict | None = None,
    created_at: datetime | None = None,
    resume_created_at: datetime | None = None,
    extraction_created_at: datetime | None = None,
    model_name: str = "gpt-4o-mini",
    prompt_version: str = "resume-extraction-v1",
) -> tuple[Candidate, Resume, ResumeExtraction]:
    candidate = _seed_candidate(
        db_session,
        org_id=org_id,
        full_name=full_name,
        email=email,
        phone=phone,
        created_at=created_at,
    )
    resume = _seed_resume(
        db_session,
        candidate=candidate,
        job_id=job_id,
        created_at=resume_created_at or created_at,
    )
    extraction = _seed_extraction(
        db_session,
        resume,
        structured_data=profile if profile is not None else None,
        created_at=extraction_created_at or resume_created_at or created_at,
        model_name=model_name,
        prompt_version=prompt_version,
    )
    return candidate, resume, extraction


def _items_by_candidate(body: dict) -> dict[str, dict]:
    return {item["candidate_id"]: item for item in body["items"]}


def test_matches_require_authentication_and_allow_recruiter_role(client):
    _register(client)
    token = _login(client)
    job = _create_job(client, token)

    unauth = client.get(_matches_url(job["id"]))
    assert unauth.status_code == 401
    assert "detail" in unauth.json()

    invalid = client.get(
        _matches_url(job["id"]),
        headers=_headers("not-a-valid-token"),
    )
    assert invalid.status_code == 401

    _, recruiter_token = _create_recruiter(client, token)
    response = client.get(
        _matches_url(job["id"]),
        headers=_headers(recruiter_token),
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["job"] == {
        "id": job["id"],
        "title": "Backend Engineer",
        "experience_min": None,
        "experience_max": None,
    }
    assert body["configured_weights"] == {
        "required_skills": 40,
        "relevant_experience": 30,
        "preferred_skills": 15,
        "education": 10,
        "certifications": 5,
    }
    assert body["items"] == []
    assert body["total"] == 0
    assert body["page"] == 1
    assert body["page_size"] == 20
    assert body["total_pages"] == 0
    assert body["has_next"] is False
    assert body["has_previous"] is False


def test_exact_case_insensitive_skill_matching_preferred_and_shape(
    client, db_session
):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(
        client,
        token,
        title="Senior Backend Engineer",
        required_skills=[
            {"name": "Python", "weight": 3},
            {"name": "SQL", "weight": 1},
        ],
        preferred_skills=[{"name": "Docker", "weight": 1}],
    )
    job_id = uuid.UUID(job["id"])

    full, full_resume, full_extraction = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Full Match",
        email="full@example.com",
        profile=_profile_payload(skills=["python", "sql", "DOCKER"]),
    )
    partial, partial_resume, _ = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Partial Match",
        email="partial@example.com",
        profile=_profile_payload(skills=["Python", "Docker"]),
    )
    required_only, required_resume, _ = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Required Only",
        email="required@example.com",
        profile=_profile_payload(skills=["Python"]),
    )

    response = client.get(_matches_url(job["id"]), headers=_headers(token))
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["job"]["id"] == job["id"]
    assert body["job"]["title"] == "Senior Backend Engineer"
    assert body["total"] == 3
    assert [item["overall_score"] for item in body["items"]] == [
        100.0,
        81.82,
        54.55,
    ]
    assert [item["candidate_id"] for item in body["items"]] == [
        str(full.id),
        str(partial.id),
        str(required_only.id),
    ]

    items = _items_by_candidate(body)
    full_item = items[str(full.id)]
    assert set(full_item) == EXPECTED_ITEM_KEYS
    assert full_item["full_name"] == "Full Match"
    assert full_item["email"] == "full@example.com"
    assert full_item["match_status"] == "matched"
    assert full_item["overall_score"] == 100.0
    assert full_item["matched_required_skills"] == ["Python", "SQL"]
    assert full_item["missing_required_skills"] == []
    assert full_item["matched_preferred_skills"] == ["Docker"]
    assert full_item["resume_id"] == str(full_resume.id)
    assert full_item["extraction_id"] == str(full_extraction.id)
    assert full_item["applied_weights"] == {
        "required_skills": 72.73,
        "relevant_experience": 0.0,
        "preferred_skills": 27.27,
        "education": 0.0,
        "certifications": 0.0,
    }

    signals = full_item["signals"]
    assert set(signals) == {
        "required_skills",
        "relevant_experience",
        "preferred_skills",
        "education",
        "certifications",
    }
    required = signals["required_skills"]
    assert required["status"] == "evaluated"
    assert required["score"] == 1.0
    assert required["configured_weight"] == 40
    assert required["applied_weight"] == 72.73
    assert required["contribution"] == 72.73
    assert [
        (skill["name"], skill["weight"], skill["matched_as"])
        for skill in required["matched_skills"]
    ] == [("Python", 3, "python"), ("SQL", 1, "sql")]
    assert required["missing_skills"] == []
    preferred = signals["preferred_skills"]
    assert preferred["status"] == "evaluated"
    assert preferred["score"] == 1.0
    assert preferred["applied_weight"] == 27.27
    assert preferred["contribution"] == 27.27
    assert preferred["matched_skills"] == [
        {
            "name": "Docker",
            "weight": 1,
            "matched_as": "DOCKER",
            "evidence_type": "direct",
            "evidence": [
                {
                    "evidence_type": "direct",
                    "source": "skills",
                    "location": "skills[2]",
                    "matched_text": "DOCKER",
                    "context": None,
                }
            ],
        }
    ]
    assert signals["relevant_experience"]["status"] == "not_evaluated"
    assert signals["relevant_experience"]["reason_code"] == "no_experience_range"
    assert signals["education"]["status"] == "not_evaluated"
    assert (
        signals["education"]["reason_code"]
        == "education_requirement_unavailable"
    )
    assert signals["education"]["configured_weight"] == 10
    assert signals["education"]["applied_weight"] == 0.0
    assert signals["certifications"]["configured_weight"] == 5
    assert (
        signals["certifications"]["reason_code"]
        == "certification_requirement_unavailable"
    )
    assert signals["certifications"]["score"] is None
    notes = " ".join(full_item["missing_or_insufficient_evidence"])
    assert "no structured education requirement" in notes
    assert "no structured certification requirement" in notes

    partial_item = items[str(partial.id)]
    assert partial_item["overall_score"] == 81.82
    assert partial_item["matched_required_skills"] == ["Python"]
    assert partial_item["missing_required_skills"] == ["SQL"]
    assert partial_item["matched_preferred_skills"] == ["Docker"]
    assert partial_item["signals"]["required_skills"]["score"] == 0.75
    assert partial_item["signals"]["required_skills"]["contribution"] == 54.55
    assert partial_item["signals"]["preferred_skills"]["contribution"] == 27.27
    assert partial_item["resume_id"] == str(partial_resume.id)

    required_item = items[str(required_only.id)]
    assert required_item["overall_score"] == 54.55
    assert required_item["matched_preferred_skills"] == []
    assert required_item["missing_required_skills"] == ["SQL"]
    assert required_item["signals"]["preferred_skills"]["score"] == 0.0
    assert required_item["signals"]["preferred_skills"]["contribution"] == 0.0
    assert required_item["resume_id"] == str(required_resume.id)

    for forbidden in (
        "555-0100",
        "Private raw resume text",
        "secret-resume-text",
        "storage_key",
        "sha256",
        "gpt-4o-mini",
        "resume-extraction-v1",
        "model_name",
        "prompt_version",
        "estimated_cost",
        "input_tokens",
        "total_tokens",
        "extracted_text",
        "processing_token",
        "original_filename",
        "candidate.pdf",
    ):
        assert forbidden not in response.text


def test_missing_required_skills_and_empty_profile_score_zero(client, db_session):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(
        client,
        token,
        required_skills=[{"name": "Python"}],
    )
    job_id = uuid.UUID(job["id"])

    matching, _, _ = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Has Python",
        profile=_profile_payload(skills=["python"]),
    )
    wrong, _, _ = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Wrong Skill",
        profile=_profile_payload(skills=["Java"]),
    )
    empty, _, _ = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="No Skills",
        profile={},
    )

    response = client.get(_matches_url(job["id"]), headers=_headers(token))
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 3
    assert [item["overall_score"] for item in body["items"]] == [100.0, 0.0, 0.0]
    assert body["items"][0]["candidate_id"] == str(matching.id)
    assert {item["candidate_id"] for item in body["items"][1:]} == {
        str(wrong.id),
        str(empty.id),
    }

    items = _items_by_candidate(body)
    wrong_item = items[str(wrong.id)]
    assert wrong_item["match_status"] == "matched"
    assert wrong_item["overall_score"] == 0.0
    assert wrong_item["matched_required_skills"] == []
    assert wrong_item["missing_required_skills"] == ["Python"]
    assert wrong_item["matched_preferred_skills"] == []
    assert wrong_item["signals"]["required_skills"]["status"] == "evaluated"
    assert wrong_item["signals"]["required_skills"]["score"] == 0.0
    assert wrong_item["signals"]["required_skills"]["applied_weight"] == 100.0
    assert wrong_item["signals"]["required_skills"]["contribution"] == 0.0
    assert wrong_item["signals"]["preferred_skills"]["reason_code"] == (
        "no_preferred_skills"
    )

    empty_item = items[str(empty.id)]
    assert empty_item["overall_score"] == 0.0
    assert empty_item["missing_required_skills"] == ["Python"]
    assert any(
        "lists no skills" in note
        for note in empty_item["missing_or_insufficient_evidence"]
    )


def test_job_without_requirements_returns_insufficient_status(client, db_session):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(client, token)
    job_id = uuid.UUID(job["id"])

    valid, valid_resume, valid_extraction = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Valid Profile",
        profile=_profile_payload(skills=["Python"]),
    )
    pending_candidate = _seed_candidate(
        db_session, org_id=org_id, full_name="Pending Candidate"
    )
    pending_resume = _seed_resume(
        db_session, candidate=pending_candidate, job_id=job_id
    )
    _seed_extraction(db_session, pending_resume, status="pending")
    failed_candidate = _seed_candidate(
        db_session, org_id=org_id, full_name="Failed Candidate"
    )
    failed_resume = _seed_resume(
        db_session, candidate=failed_candidate, job_id=job_id
    )
    _seed_extraction(db_session, failed_resume, status="failed")
    no_attempt_candidate = _seed_candidate(
        db_session, org_id=org_id, full_name="No Attempt Candidate"
    )
    _seed_resume(db_session, candidate=no_attempt_candidate, job_id=job_id)

    response = client.get(_matches_url(job["id"]), headers=_headers(token))
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 4
    all_ids = [
        str(valid.id),
        str(pending_candidate.id),
        str(failed_candidate.id),
        str(no_attempt_candidate.id),
    ]
    assert [item["candidate_id"] for item in body["items"]] == sorted(all_ids)

    items = _items_by_candidate(body)
    valid_item = items[str(valid.id)]
    assert valid_item["match_status"] == "insufficient_job_requirements"
    assert valid_item["overall_score"] is None
    assert valid_item["matched_required_skills"] == []
    assert valid_item["missing_required_skills"] == []
    assert valid_item["matched_preferred_skills"] == []
    assert valid_item["applied_weights"] == {
        "required_skills": 0.0,
        "relevant_experience": 0.0,
        "preferred_skills": 0.0,
        "education": 0.0,
        "certifications": 0.0,
    }
    assert valid_item["resume_id"] == str(valid_resume.id)
    assert valid_item["extraction_id"] == str(valid_extraction.id)
    signals = valid_item["signals"]
    assert signals["required_skills"]["status"] == "not_evaluated"
    assert signals["required_skills"]["reason_code"] == "no_required_skills"
    assert signals["preferred_skills"]["reason_code"] == "no_preferred_skills"
    assert (
        signals["relevant_experience"]["reason_code"] == "no_experience_range"
    )
    assert (
        signals["education"]["reason_code"] == "education_requirement_unavailable"
    )
    assert (
        signals["certifications"]["reason_code"]
        == "certification_requirement_unavailable"
    )
    notes = " ".join(valid_item["missing_or_insufficient_evidence"])
    assert "No positive-weight job signal" in notes
    assert "no structured education requirement" in notes

    expected_statuses = {
        str(pending_candidate.id): (
            "extraction_pending",
            "latest extraction attempt is pending",
        ),
        str(failed_candidate.id): (
            "extraction_failed",
            "latest extraction attempt failed",
        ),
        str(no_attempt_candidate.id): (
            "no_extraction",
            "No extraction attempt exists",
        ),
    }
    for candidate_id, (status, note_fragment) in expected_statuses.items():
        item = items[candidate_id]
        assert item["match_status"] == status
        assert item["overall_score"] is None
        assert item["signals"] is None
        assert item["applied_weights"] is None
        assert item["resume_id"] is None
        assert item["extraction_id"] is None
        assert item["matched_required_skills"] == []
        assert item["missing_required_skills"] == []
        assert item["matched_preferred_skills"] == []
        assert len(item["missing_or_insufficient_evidence"]) == 1
        assert note_fragment in item["missing_or_insufficient_evidence"][0]


def test_candidate_readiness_statuses_and_invalid_profiles_are_not_scored(
    client, db_session, caplog
):
    caplog.set_level(logging.ERROR)
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(
        client,
        token,
        required_skills=[{"name": "Python"}],
    )
    job_id = uuid.UUID(job["id"])

    valid, valid_resume, valid_extraction = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Ready Candidate",
        profile=_profile_payload(skills=["Python"]),
    )

    def _candidate_with_extraction(
        name: str, *, status: str, structured_data: Any = None
    ) -> tuple[Candidate, ResumeExtraction]:
        candidate = _seed_candidate(db_session, org_id=org_id, full_name=name)
        resume = _seed_resume(db_session, candidate=candidate, job_id=job_id)
        extraction = _seed_extraction(
            db_session,
            resume,
            status=status,
            structured_data=structured_data,
        )
        return candidate, extraction

    no_extraction_candidate = _seed_candidate(
        db_session, org_id=org_id, full_name="No Extraction"
    )
    _seed_resume(db_session, candidate=no_extraction_candidate, job_id=job_id)
    pending, _ = _candidate_with_extraction("Pending", status="pending")
    processing, _ = _candidate_with_extraction("Processing", status="processing")
    failed, _ = _candidate_with_extraction("Failed", status="failed")
    invalid, invalid_extraction = _candidate_with_extraction(
        "Invalid Extra Field",
        status="completed",
        structured_data={
            "skills": [{"name": "Python"}],
            "unexpected_secret": "stored-only-secret",
        },
    )
    malformed, malformed_extraction = _candidate_with_extraction(
        "Invalid List Profile",
        status="completed",
        structured_data=[],
    )

    response = client.get(_matches_url(job["id"]), headers=_headers(token))
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 7
    assert body["items"][0]["candidate_id"] == str(valid.id)
    assert body["items"][0]["overall_score"] == 100.0
    assert body["items"][0]["resume_id"] == str(valid_resume.id)
    assert body["items"][0]["extraction_id"] == str(valid_extraction.id)

    items = _items_by_candidate(body)
    expected = {
        str(no_extraction_candidate.id): "no_extraction",
        str(pending.id): "extraction_pending",
        str(processing.id): "extraction_processing",
        str(failed.id): "extraction_failed",
        str(invalid.id): "extraction_invalid",
        str(malformed.id): "extraction_invalid",
    }
    for candidate_id, status in expected.items():
        item = items[candidate_id]
        assert item["match_status"] == status
        assert item["overall_score"] is None
        assert item["signals"] is None
        assert item["applied_weights"] is None
        assert item["resume_id"] is None
        assert item["extraction_id"] is None
        assert item["missing_or_insufficient_evidence"]
    assert "failed validation" in items[str(invalid.id)][
        "missing_or_insufficient_evidence"
    ][0]

    assert "stored-only-secret" not in response.text
    assert "stored-only-secret" not in caplog.text
    errors = [record.getMessage() for record in caplog.records]
    assert any(
        "failed schema validation" in message
        and str(invalid_extraction.id) in message
        for message in errors
    )
    assert any(
        "failed schema validation" in message
        and str(malformed_extraction.id) in message
        for message in errors
    )


def test_preferred_experience_and_education_signals_in_api(client, db_session):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(
        client,
        token,
        required_skills=[{"name": "Python"}],
        preferred_skills=[{"name": "Docker"}],
        experience_min=2,
        experience_max=4,
    )
    job_id = uuid.UUID(job["id"])

    within, _, _ = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Within Range",
        profile=_profile_payload(
            skills=["Python", "Docker"],
            work_experience=[_role("Jan 2020", "Jan 2024")],
            education=[{"degree": "BSc", "field_of_study": "Computer Science"}],
            certifications=[{"name": "CKA"}],
        ),
    )
    below, _, _ = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Below Range",
        profile=_profile_payload(
            skills=["Python"],
            work_experience=[_role("Jan 2025", "Jan 2026")],
            certifications=[{"name": "AWS Certified"}],
        ),
    )

    response = client.get(_matches_url(job["id"]), headers=_headers(token))
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["job"] == {
        "id": job["id"],
        "title": "Backend Engineer",
        "experience_min": 2,
        "experience_max": 4,
    }
    assert body["total"] == 2
    assert [item["overall_score"] for item in body["items"]] == [100.0, 64.71]
    assert [item["candidate_id"] for item in body["items"]] == [
        str(within.id),
        str(below.id),
    ]

    items = _items_by_candidate(body)
    within_item = items[str(within.id)]
    assert within_item["matched_required_skills"] == ["Python"]
    assert within_item["missing_required_skills"] == []
    assert within_item["matched_preferred_skills"] == ["Docker"]
    assert within_item["applied_weights"] == {
        "required_skills": 47.06,
        "relevant_experience": 35.29,
        "preferred_skills": 17.65,
        "education": 0.0,
        "certifications": 0.0,
    }
    signals = within_item["signals"]
    assert signals["required_skills"]["contribution"] == 47.06
    assert signals["relevant_experience"]["contribution"] == 35.29
    assert signals["preferred_skills"]["contribution"] == 17.65
    assert signals["relevant_experience"]["status"] == "evaluated"
    assert signals["relevant_experience"]["comparison"] == "within_range"
    assert signals["relevant_experience"]["candidate_experience_years"] == 4.0
    assert signals["relevant_experience"]["required_min_years"] == 2
    assert signals["relevant_experience"]["required_max_years"] == 4
    assert signals["relevant_experience"]["dated_roles_used"] == 1
    assert "within the posted range (2-4 years)" in (
        signals["relevant_experience"]["explanation"]
    )
    assert signals["education"]["status"] == "not_evaluated"
    assert signals["education"]["configured_weight"] == 10
    assert signals["education"]["applied_weight"] == 0.0
    assert signals["education"]["score"] is None
    assert signals["certifications"]["status"] == "not_evaluated"
    assert signals["certifications"]["configured_weight"] == 5
    assert signals["certifications"]["applied_weight"] == 0.0
    assert signals["certifications"]["score"] is None

    below_item = items[str(below.id)]
    assert below_item["matched_required_skills"] == ["Python"]
    assert below_item["missing_required_skills"] == []
    assert below_item["matched_preferred_skills"] == []
    assert below_item["applied_weights"] == {
        "required_skills": 47.06,
        "relevant_experience": 35.29,
        "preferred_skills": 17.65,
        "education": 0.0,
        "certifications": 0.0,
    }
    signals = below_item["signals"]
    assert signals["required_skills"]["contribution"] == 47.06
    assert signals["relevant_experience"]["contribution"] == 17.65
    assert signals["preferred_skills"]["contribution"] == 0.0
    assert signals["relevant_experience"]["comparison"] == "below_minimum"
    assert signals["relevant_experience"]["candidate_experience_years"] == 1.0
    assert signals["relevant_experience"]["score"] == 0.5
    assert "below the required minimum of 2 years" in (
        signals["relevant_experience"]["explanation"]
    )
    assert signals["education"]["status"] == "not_evaluated"
    assert signals["certifications"]["status"] == "not_evaluated"


def test_scores_are_deterministic_across_identical_requests(client, db_session):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(
        client,
        token,
        required_skills=[
            {"name": "SQL", "weight": 2},
            {"name": "Python", "weight": 3},
        ],
        preferred_skills=[{"name": "Docker", "weight": 2}],
        experience_min=2,
        experience_max=6,
    )
    _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=uuid.UUID(job["id"]),
        full_name="Deterministic Candidate",
        profile=_profile_payload(
            skills=["python", "SQL", "Docker"],
            work_experience=[_role("Jan 2021", "Jan 2024")],
        ),
    )

    first = client.get(_matches_url(job["id"]), headers=_headers(token))
    second = client.get(_matches_url(job["id"]), headers=_headers(token))
    assert first.status_code == second.status_code == 200
    assert first.json() == second.json()
    assert first.text == second.text
    assert 0.0 <= first.json()["items"][0]["overall_score"] <= 100.0


def test_pagination_sorting_and_min_score_filter(client, db_session):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(
        client,
        token,
        required_skills=[
            {"name": "Python", "weight": 3},
            {"name": "SQL", "weight": 1},
        ],
    )
    job_id = uuid.UUID(job["id"])

    c100, _, _ = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Score 100",
        profile=_profile_payload(skills=["Python", "SQL"]),
        created_at=BASE_TIME,
    )
    c75, _, _ = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Score 75",
        profile=_profile_payload(skills=["Python"]),
        created_at=BASE_TIME + timedelta(minutes=1),
    )
    c25, _, _ = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Score 25",
        profile=_profile_payload(skills=["SQL"]),
        created_at=BASE_TIME + timedelta(minutes=2),
    )
    no_extraction, _, _ = _seed_candidate(
        db_session,
        org_id=org_id,
        full_name="No Extraction",
        created_at=BASE_TIME + timedelta(minutes=3),
    ), None, None
    no_extraction_resume = _seed_resume(
        db_session,
        candidate=no_extraction,
        job_id=job_id,
        created_at=BASE_TIME + timedelta(minutes=3),
    )
    assert no_extraction_resume is not None
    failed_candidate = _seed_candidate(
        db_session,
        org_id=org_id,
        full_name="Failed Extraction",
        created_at=BASE_TIME + timedelta(minutes=4),
    )
    failed_resume = _seed_resume(
        db_session,
        candidate=failed_candidate,
        job_id=job_id,
        created_at=BASE_TIME + timedelta(minutes=4),
    )
    _seed_extraction(db_session, failed_resume, status="failed")

    def _get(**params):
        response = client.get(
            _matches_url(job["id"]),
            headers=_headers(token),
            params=params,
        )
        assert response.status_code == 200, response.text
        return response.json()

    page1 = _get(page=1, page_size=2)
    assert page1["total"] == 5
    assert page1["page"] == 1
    assert page1["page_size"] == 2
    assert page1["total_pages"] == 3
    assert page1["has_next"] is True
    assert page1["has_previous"] is False
    assert [item["candidate_id"] for item in page1["items"]] == [
        str(c100.id),
        str(c75.id),
    ]
    assert [item["overall_score"] for item in page1["items"]] == [100.0, 75.0]

    page2 = _get(page=2, page_size=2)
    assert page2["has_next"] is True
    assert page2["has_previous"] is True
    assert page2["items"][0]["candidate_id"] == str(c25.id)
    assert page2["items"][0]["overall_score"] == 25.0
    assert page2["items"][1]["overall_score"] is None

    null_ids_asc = sorted([str(no_extraction.id), str(failed_candidate.id)])
    page3 = _get(page=3, page_size=2)
    assert page3["has_next"] is False
    assert page3["has_previous"] is True
    assert len(page3["items"]) == 1
    assert [item["candidate_id"] for item in page3["items"]] == [
        null_ids_asc[1]
    ]

    beyond = _get(page=99, page_size=2)
    assert beyond["items"] == []
    assert beyond["total"] == 5
    assert beyond["total_pages"] == 3
    assert beyond["has_next"] is False
    assert beyond["has_previous"] is True

    descending = _get(page=1, page_size=10, sort_order="desc")
    assert [item["overall_score"] for item in descending["items"]] == [
        100.0,
        75.0,
        25.0,
        None,
        None,
    ]
    assert [item["candidate_id"] for item in descending["items"][3:]] == (
        null_ids_asc
    )

    ascending = _get(page=1, page_size=10, sort_order="asc")
    assert [item["overall_score"] for item in ascending["items"]] == [
        25.0,
        75.0,
        100.0,
        None,
        None,
    ]
    assert [item["candidate_id"] for item in ascending["items"][3:]] == (
        null_ids_asc
    )

    filtered = _get(min_score=75)
    assert filtered["total"] == 2
    assert filtered["items"][0]["candidate_id"] == str(c100.id)
    assert filtered["items"][0]["overall_score"] == 100.0
    assert filtered["items"][1]["candidate_id"] == str(c75.id)
    assert filtered["items"][1]["overall_score"] == 75.0
    assert filtered["total_pages"] == 1

    only_perfect = _get(min_score=100)
    assert only_perfect["total"] == 1
    assert only_perfect["items"][0]["candidate_id"] == str(c100.id)

    zero_min = _get(min_score=0)
    assert zero_min["total"] == 3
    assert [item["overall_score"] for item in zero_min["items"]] == [
        100.0,
        75.0,
        25.0,
    ]

    by_created_desc = _get(sort_by="created_at", sort_order="desc")
    assert [item["candidate_id"] for item in by_created_desc["items"]] == [
        str(failed_candidate.id),
        str(no_extraction.id),
        str(c25.id),
        str(c75.id),
        str(c100.id),
    ]
    by_created_asc = _get(sort_by="created_at", sort_order="asc")
    assert [item["candidate_id"] for item in by_created_asc["items"]] == [
        str(c100.id),
        str(c75.id),
        str(c25.id),
        str(no_extraction.id),
        str(failed_candidate.id),
    ]

    for params in (
        {"page": 0},
        {"page_size": 0},
        {"page_size": 101},
        {"min_score": -0.1},
        {"min_score": 100.1},
        {"min_score": "abc"},
        {"sort_by": "title"},
        {"sort_order": "sideways"},
    ):
        invalid = client.get(
            _matches_url(job["id"]),
            headers=_headers(token),
            params=params,
        )
        assert invalid.status_code == 422, (params, invalid.text)


def test_results_are_deduplicated_and_use_latest_valid_completed_extraction(
    client, db_session
):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(
        client,
        token,
        required_skills=[{"name": "Python"}],
    )
    job_id = uuid.UUID(job["id"])
    other_job = _create_job(
        client,
        token,
        title="Other Job",
        required_skills=[{"name": "Python"}],
    )

    multi = _seed_candidate(
        db_session, org_id=org_id, full_name="Two Completed Resumes"
    )
    old_resume = _seed_resume(
        db_session,
        candidate=multi,
        job_id=job_id,
        created_at=BASE_TIME,
    )
    _seed_extraction(
        db_session,
        old_resume,
        structured_data=_profile_payload(skills=["Java"]),
        created_at=BASE_TIME + timedelta(minutes=1),
    )
    new_resume = _seed_resume(
        db_session,
        candidate=multi,
        job_id=job_id,
        created_at=BASE_TIME + timedelta(minutes=10),
    )
    new_extraction = _seed_extraction(
        db_session,
        new_resume,
        structured_data=_profile_payload(skills=["Python"]),
        created_at=BASE_TIME + timedelta(minutes=11),
    )

    partial_ready = _seed_candidate(
        db_session, org_id=org_id, full_name="Older Completed Newer Pending"
    )
    ready_resume = _seed_resume(
        db_session,
        candidate=partial_ready,
        job_id=job_id,
        created_at=BASE_TIME + timedelta(minutes=20),
    )
    ready_extraction = _seed_extraction(
        db_session,
        ready_resume,
        structured_data=_profile_payload(skills=["Python"]),
        created_at=BASE_TIME + timedelta(minutes=21),
    )
    pending_resume = _seed_resume(
        db_session,
        candidate=partial_ready,
        job_id=job_id,
        created_at=BASE_TIME + timedelta(minutes=30),
    )
    _seed_extraction(
        db_session,
        pending_resume,
        status="pending",
        created_at=BASE_TIME + timedelta(minutes=31),
    )

    failed_retry = _seed_candidate(
        db_session, org_id=org_id, full_name="Completed Then Failed Attempt"
    )
    retry_resume = _seed_resume(
        db_session,
        candidate=failed_retry,
        job_id=job_id,
        created_at=BASE_TIME + timedelta(minutes=40),
    )
    _seed_extraction(
        db_session,
        retry_resume,
        structured_data=_profile_payload(skills=["Python"]),
        attempt_number=1,
        created_at=BASE_TIME + timedelta(minutes=41),
    )
    _seed_extraction(
        db_session,
        retry_resume,
        status="failed",
        attempt_number=2,
        created_at=BASE_TIME + timedelta(minutes=42),
    )

    other_job_candidate, _, _ = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=uuid.UUID(other_job["id"]),
        full_name="Other Job Candidate",
        profile=_profile_payload(skills=["Python"]),
    )

    other_admin = _register(
        client,
        email="admin@other.example.com",
        organization_name="Other Org",
    )
    other_org_id = uuid.UUID(other_admin["org_id"])
    other_org_candidate = _seed_candidate(
        db_session, org_id=other_org_id, full_name="Other Org Candidate"
    )
    _seed_resume(
        db_session,
        candidate=other_org_candidate,
        job_id=job_id,
    )

    response = client.get(_matches_url(job["id"]), headers=_headers(token))
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 3
    candidate_ids = [item["candidate_id"] for item in body["items"]]
    assert len(candidate_ids) == len(set(candidate_ids))
    assert set(candidate_ids) == {
        str(multi.id),
        str(partial_ready.id),
        str(failed_retry.id),
    }
    assert str(other_job_candidate.id) not in candidate_ids
    assert str(other_org_candidate.id) not in candidate_ids

    items = _items_by_candidate(body)
    multi_item = items[str(multi.id)]
    assert multi_item["overall_score"] == 100.0
    assert multi_item["matched_required_skills"] == ["Python"]
    assert multi_item["resume_id"] == str(new_resume.id)
    assert multi_item["extraction_id"] == str(new_extraction.id)

    ready_item = items[str(partial_ready.id)]
    assert ready_item["match_status"] == "matched"
    assert ready_item["overall_score"] == 100.0
    assert ready_item["resume_id"] == str(ready_resume.id)
    assert ready_item["extraction_id"] == str(ready_extraction.id)

    retry_item = items[str(failed_retry.id)]
    assert retry_item["match_status"] == "extraction_failed"
    assert retry_item["overall_score"] is None
    assert retry_item["signals"] is None
    assert retry_item["resume_id"] is None
    assert retry_item["extraction_id"] is None


def test_cross_organization_isolation_invalid_job_ids_and_archive(
    client, db_session
):
    admin_a = _register(client)
    token_a = _login(client)
    org_a = uuid.UUID(admin_a["org_id"])
    job_a = _create_job(
        client,
        token_a,
        required_skills=[{"name": "Python"}],
    )

    admin_b = _register(
        client,
        email="admin@beta.example.com",
        organization_name="Beta",
    )
    token_b = _login(client, "admin@beta.example.com")
    org_b = uuid.UUID(admin_b["org_id"])
    job_b = _create_job(
        client,
        token_b,
        title="Beta Job",
        required_skills=[{"name": "Python"}],
    )

    candidate_a, _, _ = _seed_candidate_profile(
        db_session,
        org_id=org_a,
        job_id=uuid.UUID(job_a["id"]),
        full_name="Alpha Candidate",
        profile=_profile_payload(skills=["Python"]),
    )
    candidate_b, _, _ = _seed_candidate_profile(
        db_session,
        org_id=org_b,
        job_id=uuid.UUID(job_b["id"]),
        full_name="Beta Candidate",
        profile=_profile_payload(skills=["Java"]),
    )

    own_a = client.get(_matches_url(job_a["id"]), headers=_headers(token_a))
    assert own_a.status_code == 200, own_a.text
    assert own_a.json()["total"] == 1
    assert own_a.json()["items"][0]["candidate_id"] == str(candidate_a.id)
    assert "Beta Candidate" not in own_a.text

    spoofed = client.get(
        _matches_url(job_a["id"]),
        headers=_headers(token_a),
        params={"org_id": str(org_b), "organization_id": str(org_b)},
    )
    assert spoofed.status_code == 200, spoofed.text
    assert spoofed.json()["total"] == 1
    assert spoofed.json()["items"][0]["candidate_id"] == str(candidate_a.id)
    assert "Beta Candidate" not in spoofed.text

    own_b = client.get(_matches_url(job_b["id"]), headers=_headers(token_b))
    assert own_b.status_code == 200, own_b.text
    assert own_b.json()["total"] == 1
    assert own_b.json()["items"][0]["candidate_id"] == str(candidate_b.id)
    assert "Alpha Candidate" not in own_b.text

    cross_b_to_a = client.get(
        _matches_url(job_a["id"]),
        headers=_headers(token_b),
    )
    assert cross_b_to_a.status_code == 404
    assert cross_b_to_a.json() == {"detail": "Job not found"}

    cross_a_to_b = client.get(
        _matches_url(job_b["id"]),
        headers=_headers(token_a),
    )
    assert cross_a_to_b.status_code == 404
    assert cross_a_to_b.json() == {"detail": "Job not found"}

    missing = client.get(
        _matches_url(str(uuid.uuid4())),
        headers=_headers(token_a),
    )
    assert missing.status_code == 404
    assert missing.json() == {"detail": "Job not found"}

    malformed = client.get(
        f"{JOBS_BASE}/not-a-uuid/matches",
        headers=_headers(token_a),
    )
    assert malformed.status_code == 422

    archived = client.delete(
        f"{JOBS_BASE}/{job_a['id']}",
        headers=_headers(token_a),
    )
    assert archived.status_code == 204
    after_archive = client.get(
        _matches_url(job_a["id"]),
        headers=_headers(token_a),
    )
    assert after_archive.status_code == 404
    assert after_archive.json() == {"detail": "Job not found"}

    _, recruiter_token = _create_recruiter(client, token_a)
    recruiter_other_org = client.get(
        _matches_url(job_b["id"]),
        headers=_headers(recruiter_token),
    )
    assert recruiter_other_org.status_code == 404
    active_job = _create_job(
        client,
        token_a,
        title="Second Active Job",
        required_skills=[{"name": "Python"}],
    )
    recruiter_active = client.get(
        _matches_url(active_job["id"]),
        headers=_headers(recruiter_token),
    )
    assert recruiter_active.status_code == 200, recruiter_active.text
    assert recruiter_active.json()["total"] == 0


def test_matches_response_never_leaks_sensitive_internal_fields(
    client, db_session
):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(
        client,
        token,
        required_skills=[{"name": "Python"}],
    )
    candidate = _seed_candidate(
        db_session,
        org_id=org_id,
        full_name="Private Candidate",
        email="private@example.com",
        phone="555-0199",
    )
    resume = _seed_resume(
        db_session,
        candidate=candidate,
        job_id=uuid.UUID(job["id"]),
        filename="secret-file-name.pdf",
        extracted_text="TOP-SECRET-RESUME-BODY",
    )
    resume.storage_key = "resumes/secret-storage-key.pdf"
    resume.sha256_hash = "deadbeef" * 8
    db_session.add(resume)
    db_session.commit()
    _seed_extraction(
        db_session,
        resume,
        structured_data=_profile_payload(skills=["Python"]),
        model_name="secret-model-name",
        prompt_version="secret-prompt-version",
    )

    response = client.get(_matches_url(job["id"]), headers=_headers(token))
    assert response.status_code == 200, response.text
    payload = response.json()
    item = payload["items"][0]
    assert set(item) == EXPECTED_ITEM_KEYS
    assert item["overall_score"] == 100.0

    forbidden_keys = {
        "phone",
        "storage_key",
        "sha256_hash",
        "extracted_text",
        "model_name",
        "prompt_version",
        "estimated_cost",
        "input_tokens",
        "output_tokens",
        "total_tokens",
        "processing_token",
    }
    forbidden_strings = {
        "555-0199",
        "TOP-SECRET-RESUME-BODY",
        "resumes/secret-storage-key.pdf",
        "secret-file-name.pdf",
        "deadbeef" * 8,
        "secret-model-name",
        "secret-prompt-version",
    }
    forbidden_numeric_values = {
        Decimal("111"),
        Decimal("222"),
        Decimal("333"),
        Decimal("0.123456"),
    }
    forbidden_token_strings = {"111", "222", "333", "0.123456"}

    for path, node in _iter_json_nodes(payload):
        if isinstance(node, dict):
            leaked_keys = forbidden_keys.intersection(node)
            assert not leaked_keys, (
                f"Sensitive keys leaked at {path}: {sorted(leaked_keys)}"
            )
        elif isinstance(node, bool):
            continue
        elif isinstance(node, (int, float)):
            assert Decimal(str(node)) not in forbidden_numeric_values, (
                f"Sensitive numeric value leaked at {path}"
            )
        elif isinstance(node, str):
            assert node not in forbidden_strings, (
                f"Sensitive value leaked at {path}"
            )
            assert node not in forbidden_token_strings, (
                f"Sensitive token value leaked at {path}"
            )
            if not _is_canonical_uuid_string(node):
                for marker in forbidden_strings:
                    assert marker not in node, (
                        f"Sensitive value leaked inside a string at {path}"
                    )


def test_custom_weights_change_scores_and_zero_weight_is_ignored(
    client, db_session
):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(
        client,
        token,
        required_skills=[{"name": "Python"}],
        preferred_skills=[{"name": "Docker"}],
    )
    job_id = uuid.UUID(job["id"])
    _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Python Only",
        profile=_profile_payload(skills=["Python"]),
    )

    default_response = client.get(
        _matches_url(job["id"]),
        headers=_headers(token),
    )
    assert default_response.status_code == 200, default_response.text
    assert default_response.json()["items"][0]["overall_score"] == 72.73
    assert default_response.json()["configured_weights"] == {
        "required_skills": 40,
        "relevant_experience": 30,
        "preferred_skills": 15,
        "education": 10,
        "certifications": 5,
    }

    weights = MatchWeights(
        required_skills=100,
        relevant_experience=0,
        preferred_skills=0,
        education=0,
        certifications=0,
    )
    with Session(db_session.get_bind()) as session:
        service = MatchingService(
            JobRepository(session),
            MatchingRepository(session),
            weights=weights,
        )
        caller = SimpleNamespace(org_id=org_id)
        _, items, total = service.list_matches(
            current_user=caller,
            job_id=job_id,
            page=1,
            page_size=20,
            as_of=date(2026, 3, 15),
        )
    assert total == 1
    item = items[0]
    assert item.overall_score == 100.0
    assert item.applied_weights == {
        "required_skills": 100.0,
        "relevant_experience": 0.0,
        "preferred_skills": 0.0,
        "education": 0.0,
        "certifications": 0.0,
    }
    assert item.signals is not None
    assert item.signals.required_skills.status == "evaluated"
    assert item.signals.required_skills.applied_weight == 100.0
    assert item.signals.required_skills.contribution == 100.0
    assert item.signals.preferred_skills.status == "evaluated"
    assert item.signals.preferred_skills.score == 0.0
    assert item.signals.preferred_skills.applied_weight == 0.0
    assert item.signals.preferred_skills.contribution == 0.0
    assert any(
        "preferred-skills signal has configured weight 0" in note
        for note in item.missing_or_insufficient_evidence
    )


def test_matches_use_a_constant_number_of_queries(
    client, db_session, test_engine
):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(
        client,
        token,
        required_skills=[{"name": "Python"}],
        preferred_skills=[{"name": "Docker"}],
        experience_min=2,
    )
    job_id = uuid.UUID(job["id"])

    def _seed(index: int) -> None:
        _seed_candidate_profile(
            db_session,
            org_id=org_id,
            job_id=job_id,
            full_name=f"Candidate {index}",
            profile=_profile_payload(
                skills=["Python"],
                work_experience=[_role("Jan 2020", "Jan 2023")],
            ),
        )

    _seed(0)

    def _run() -> tuple[int, int, list[str]]:
        statements: list[str] = []

        def _before(conn, cursor, statement, parameters, context, executemany):
            statements.append(statement)

        with Session(test_engine) as session:
            service = MatchingService(
                JobRepository(session),
                MatchingRepository(session),
            )
            caller = SimpleNamespace(org_id=org_id)
            event.listen(test_engine, "before_cursor_execute", _before)
            try:
                _, items, total = service.list_matches(
                    current_user=caller,
                    job_id=job_id,
                    page=1,
                    page_size=20,
                    as_of=date(2026, 3, 15),
                )
            finally:
                event.remove(test_engine, "before_cursor_execute", _before)
        assert len(items) == total
        return len(items), total, statements

    small_count, small_total, small_queries = _run()
    assert small_count == small_total == 1

    for index in range(1, 5):
        _seed(index)
    large_count, large_total, large_queries = _run()
    assert large_count == large_total == 5
    assert len(small_queries) == len(large_queries) == 5, (
        small_queries,
        large_queries,
    )


def test_matches_api_applies_default_aliases_and_reports_inferred_evidence(
    client, db_session
):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(
        client,
        token,
        required_skills=[
            {"name": "PostgreSQL", "weight": 2},
            {"name": "JavaScript", "weight": 1},
            {"name": "Go", "weight": 1},
        ],
    )
    job_id = uuid.UUID(job["id"])
    candidate, resume, extraction = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Alias Candidate",
        profile=_profile_payload(
            skills=["postgres", "JS"],
            projects=[
                {
                    "name": "CLI Tool",
                    "description": "Built Golang services",
                }
            ],
        ),
    )

    response = client.get(_matches_url(job["id"]), headers=_headers(token))
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 1
    item = body["items"][0]
    assert item["candidate_id"] == str(candidate.id)
    assert item["resume_id"] == str(resume.id)
    assert item["extraction_id"] == str(extraction.id)
    assert item["match_status"] == "matched"
    assert item["overall_score"] == 100.0
    assert item["matched_required_skills"] == [
        "Go",
        "JavaScript",
        "PostgreSQL",
    ]
    assert item["missing_required_skills"] == []
    assert item["required_skill_coverage"] == 1.0
    assert item["evidence_completeness"] == 0.875
    assert item["applied_weights"] == {
        "required_skills": 100.0,
        "relevant_experience": 0.0,
        "preferred_skills": 0.0,
        "education": 0.0,
        "certifications": 0.0,
    }

    required = item["signals"]["required_skills"]
    assert required["matched_weight"] == 4
    assert required["total_weight"] == 4
    matched = required["matched_skills"]
    assert [
        (
            skill["name"],
            skill["weight"],
            skill["matched_as"],
            skill["evidence_type"],
        )
        for skill in matched
    ] == [
        ("Go", 1, "Golang", "inferred"),
        ("JavaScript", 1, "JS", "direct"),
        ("PostgreSQL", 2, "postgres", "direct"),
    ]
    assert matched[0]["evidence"] == [
        {
            "evidence_type": "inferred",
            "source": "projects",
            "location": "projects[0].description",
            "matched_text": "Golang",
            "context": "CLI Tool",
        }
    ]
    assert matched[1]["evidence"][0] == {
        "evidence_type": "direct",
        "source": "skills",
        "location": "skills[1]",
        "matched_text": "JS",
        "context": None,
    }
    notes = " ".join(item["missing_or_insufficient_evidence"])
    assert "Matched using inferred evidence" in notes
    assert "Go." in notes


def test_custom_skill_alias_setting_configures_matching_api(
    client, db_session, monkeypatch
):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(
        client,
        token,
        required_skills=[{"name": "Terraform"}],
    )
    job_id = uuid.UUID(job["id"])
    candidate, _, _ = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Alias Config Candidate",
        profile=_profile_payload(skills=["tf"]),
    )

    before = client.get(_matches_url(job["id"]), headers=_headers(token))
    assert before.status_code == 200, before.text
    before_item = before.json()["items"][0]
    assert before_item["candidate_id"] == str(candidate.id)
    assert before_item["overall_score"] == 0.0
    assert before_item["matched_required_skills"] == []
    assert before_item["missing_required_skills"] == ["Terraform"]

    custom_settings = Settings(
        _env_file=None,
        jwt_secret="test-only-unit-secret-0123456789abcdef",
        match_skill_aliases={"tf": "Terraform"},
    )
    monkeypatch.setattr(
        "app.api.v1.endpoints.matches.get_settings",
        lambda: custom_settings,
    )

    after = client.get(_matches_url(job["id"]), headers=_headers(token))
    assert after.status_code == 200, after.text
    after_item = after.json()["items"][0]
    assert after_item["overall_score"] == 100.0
    assert after_item["matched_required_skills"] == ["Terraform"]
    assert after_item["missing_required_skills"] == []
    matched = after_item["signals"]["required_skills"]["matched_skills"]
    assert matched == [
        {
            "name": "Terraform",
            "weight": 1,
            "matched_as": "tf",
            "evidence_type": "direct",
            "evidence": [
                {
                    "evidence_type": "direct",
                    "source": "skills",
                    "location": "skills[0]",
                    "matched_text": "tf",
                    "context": None,
                }
            ],
        }
    ]


def test_matches_api_scores_structured_education_and_certifications(
    client, db_session
):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(
        client,
        token,
        education_min_level="master",
        required_certifications=["AWS Certified", "CKA"],
    )
    job_id = uuid.UUID(job["id"])

    full, _, _ = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Full Credentials",
        profile=_profile_payload(
            education=[{"degree": "Master of Science"}],
            certifications=[
                {"name": "AWS Certified Solutions Architect"},
                {"name": "CKA"},
            ],
        ),
    )
    partial, _, _ = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Partial Credentials",
        profile=_profile_payload(
            education=[{"degree": "Bachelor of Science"}],
            certifications=[{"name": "CKA-Certified"}],
        ),
    )
    missing, _, _ = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Missing Credentials",
        profile={},
    )

    response = client.get(_matches_url(job["id"]), headers=_headers(token))
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total"] == 3
    assert [item["candidate_id"] for item in body["items"]] == [
        str(full.id),
        str(partial.id),
        str(missing.id),
    ]
    assert [item["overall_score"] for item in body["items"]] == [100.0, 66.67, 0.0]
    expected_weights = {
        "required_skills": 0.0,
        "relevant_experience": 0.0,
        "preferred_skills": 0.0,
        "education": 66.67,
        "certifications": 33.33,
    }
    assert all(
        item["applied_weights"] == expected_weights for item in body["items"]
    )

    items = _items_by_candidate(body)
    full_item = items[str(full.id)]
    full_signals = full_item["signals"]
    assert full_signals["required_skills"]["reason_code"] == "no_required_skills"
    assert (
        full_signals["relevant_experience"]["reason_code"]
        == "no_experience_range"
    )
    assert (
        full_signals["preferred_skills"]["reason_code"] == "no_preferred_skills"
    )
    education = full_signals["education"]
    assert education["status"] == "evaluated"
    assert education["score"] == 1.0
    assert education["comparison"] == "meets_requirement"
    assert education["required_level"] == "master"
    assert education["candidate_level"] == "master"
    assert education["candidate_degree"] == "Master of Science"
    assert education["contribution"] == 66.67
    certifications = full_signals["certifications"]
    assert certifications["status"] == "evaluated"
    assert certifications["score"] == 1.0
    assert certifications["matched_certifications"] == [
        "AWS Certified",
        "CKA",
    ]
    assert certifications["missing_certifications"] == []
    assert certifications["contribution"] == 33.33

    partial_item = items[str(partial.id)]
    partial_signals = partial_item["signals"]
    assert partial_signals["education"]["score"] == 0.75
    assert partial_signals["education"]["comparison"] == "below_requirement"
    assert partial_signals["education"]["candidate_level"] == "bachelor"
    assert partial_signals["education"]["contribution"] == 50.0
    assert partial_signals["certifications"]["score"] == 0.5
    assert partial_signals["certifications"]["matched_certifications"] == ["CKA"]
    assert partial_signals["certifications"]["missing_certifications"] == [
        "AWS Certified"
    ]
    assert partial_signals["certifications"]["contribution"] == 16.67
    assert any(
        "No evidence found for required certifications: AWS Certified."
        in note
        for note in partial_item["missing_or_insufficient_evidence"]
    )

    missing_item = items[str(missing.id)]
    missing_signals = missing_item["signals"]
    assert missing_signals["education"]["score"] == 0.0
    assert missing_signals["education"]["comparison"] == "no_education_evidence"
    assert missing_signals["education"]["candidate_level"] is None
    assert missing_signals["certifications"]["score"] == 0.0
    assert missing_signals["certifications"]["matched_certifications"] == []
    assert missing_signals["certifications"]["missing_certifications"] == [
        "AWS Certified",
        "CKA",
    ]
    missing_notes = " ".join(missing_item["missing_or_insufficient_evidence"])
    assert "No education level could be determined" in missing_notes
    assert (
        "No evidence found for required certifications: AWS Certified, CKA."
        in missing_notes
    )
    assert "lists no certification names" in missing_notes


def test_score_sort_tie_breaks_and_keeps_unscored_candidates_last(
    client, db_session
):
    admin = _register(client)
    token = _login(client)
    org_id = uuid.UUID(admin["org_id"])
    job = _create_job(
        client,
        token,
        required_skills=[{"name": "Python"}],
    )
    job_id = uuid.UUID(job["id"])

    direct_one, _, _ = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Direct One",
        profile=_profile_payload(skills=["Python"]),
    )
    direct_two, _, _ = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Direct Two",
        profile=_profile_payload(skills=["Python"]),
    )
    inferred, _, _ = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Inferred Match",
        profile=_profile_payload(
            projects=[
                {
                    "name": "API",
                    "description": "Built Python services",
                }
            ]
        ),
    )
    unmatched, _, _ = _seed_candidate_profile(
        db_session,
        org_id=org_id,
        job_id=job_id,
        full_name="Unmatched",
        profile=_profile_payload(skills=["Java"]),
    )

    pending = _seed_candidate(
        db_session, org_id=org_id, full_name="Pending Extraction"
    )
    pending_resume = _seed_resume(db_session, candidate=pending, job_id=job_id)
    _seed_extraction(db_session, pending_resume, status="pending")

    no_extraction = _seed_candidate(
        db_session, org_id=org_id, full_name="No Extraction"
    )
    _seed_resume(db_session, candidate=no_extraction, job_id=job_id)

    direct_ids = sorted([str(direct_one.id), str(direct_two.id)])
    unscored_ids = sorted([str(pending.id), str(no_extraction.id)])
    ordered = [item["candidate_id"] for item in client.get(
        _matches_url(job["id"]), headers=_headers(token)
    ).json()["items"]]
    assert ordered == [
        *direct_ids,
        str(inferred.id),
        str(unmatched.id),
        *unscored_ids,
    ]

    descending = client.get(
        _matches_url(job["id"]),
        headers=_headers(token),
        params={"sort_by": "score", "sort_order": "desc"},
    )
    assert descending.status_code == 200, descending.text
    desc_items = descending.json()["items"]
    assert [item["overall_score"] for item in desc_items] == [
        100.0,
        100.0,
        100.0,
        0.0,
        None,
        None,
    ]
    assert [item["evidence_completeness"] for item in desc_items[:4]] == [
        1.0,
        1.0,
        0.5,
        0.0,
    ]

    ascending = client.get(
        _matches_url(job["id"]),
        headers=_headers(token),
        params={"sort_by": "score", "sort_order": "asc"},
    )
    assert ascending.status_code == 200, ascending.text
    asc_items = ascending.json()["items"]
    assert [item["candidate_id"] for item in asc_items] == [
        str(unmatched.id),
        *direct_ids,
        str(inferred.id),
        *unscored_ids,
    ]
    assert [item["overall_score"] for item in asc_items] == [
        0.0,
        100.0,
        100.0,
        100.0,
        None,
        None,
    ]

    repeated = client.get(
        _matches_url(job["id"]),
        headers=_headers(token),
        params={"sort_by": "score", "sort_order": "desc"},
    )
    assert repeated.json() == descending.json()
