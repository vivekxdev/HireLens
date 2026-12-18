from __future__ import annotations

import hashlib
import uuid

import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.models import (
    Candidate,
    Job,
    Organization,
    Resume,
    ResumeExtraction,
    User,
)


def _seed_resume(db_session) -> Resume:
    suffix = uuid.uuid4().hex
    org = Organization(name=f"Schema Org {suffix[:8]}")
    db_session.add(org)
    db_session.flush()
    user = User(
        org_id=org.id,
        email=f"user-{suffix}@example.com",
        password_hash="not-used",
        role="admin",
    )
    job = Job(
        org_id=org.id,
        created_by_user_id=user.id,
        title="Backend Engineer",
        description="Build services.",
    )
    candidate = Candidate(org_id=org.id)
    db_session.add_all([user, job, candidate])
    db_session.flush()
    resume = Resume(
        org_id=org.id,
        job_id=job.id,
        candidate_id=candidate.id,
        original_filename="resume.pdf",
        storage_key=f"resumes/{org.id}/{suffix}.pdf",
        file_size=100,
        mime_type="application/pdf",
        sha256_hash=hashlib.sha256(suffix.encode()).hexdigest(),
        processing_status="completed",
        extracted_text="Python engineer",
        page_count=1,
    )
    db_session.add(resume)
    db_session.commit()
    return resume


def _extraction(resume: Resume, **overrides) -> ResumeExtraction:
    payload = {
        "org_id": resume.org_id,
        "resume_id": resume.id,
        "extraction_status": "processing",
        "structured_data": None,
        "model_name": "gpt-4o-mini",
        "prompt_version": "resume-extraction-v1",
        "attempt_number": 1,
    }
    payload.update(overrides)
    return ResumeExtraction(**payload)


def test_extraction_attempt_number_is_unique_per_resume(db_session):
    resume = _seed_resume(db_session)
    db_session.add(_extraction(resume))
    db_session.commit()

    db_session.add(_extraction(resume, attempt_number=1))
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


@pytest.mark.parametrize(
    "overrides",
    [
        {"extraction_status": "completed", "structured_data": None},
        {
            "extraction_status": "failed",
            "structured_data": None,
            "error_category": None,
        },
        {
            "extraction_status": "completed",
            "structured_data": {"skills": []},
            "error_category": "timeout",
        },
        {
            "extraction_status": "processing",
            "structured_data": {"skills": []},
        },
        {"input_tokens": -1},
        {"output_tokens": -1},
        {"total_tokens": -1},
        {"estimated_cost": -0.01},
        {"processing_duration_ms": -1},
        {"attempt_number": 0},
        {"extraction_status": "unknown"},
    ],
)
def test_extraction_check_constraints_reject_invalid_rows(
    db_session, overrides
):
    resume = _seed_resume(db_session)
    db_session.add(_extraction(resume, **overrides))

    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_deleting_resume_cascades_extractions(db_session):
    resume = _seed_resume(db_session)
    db_session.add(
        _extraction(
            resume,
            extraction_status="completed",
            structured_data={"skills": [{"name": "Python"}]},
        )
    )
    db_session.commit()
    assert db_session.scalar(
        select(func.count()).select_from(ResumeExtraction)
    ) == 1

    db_session.delete(resume)
    db_session.commit()

    assert db_session.scalar(
        select(func.count()).select_from(ResumeExtraction)
    ) == 0
