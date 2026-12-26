from __future__ import annotations

import logging
import uuid
from collections.abc import Sequence
from datetime import datetime
from typing import TYPE_CHECKING

from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from app.ai.schemas.resume_profile import ResumeProfile
from app.schemas.extraction import ExtractionStatus
from app.schemas.job import JobStatus
from app.schemas.resume import ProcessingStatus

if TYPE_CHECKING:
    from app.models import Candidate, Resume, ResumeExtraction

logger = logging.getLogger(__name__)


def _parse_structured_profile(
    extraction: ResumeExtraction | None,
) -> ResumeProfile | None:
    if extraction is None or extraction.extraction_status != "completed":
        return None
    if not extraction.structured_data:
        return None
    try:
        return ResumeProfile.model_validate(extraction.structured_data)
    except ValidationError:
        logger.error(
            "Stored resume extraction data failed schema validation extraction_id=%s",
            extraction.id,
        )
        return None


def _skill_names(profile: ResumeProfile | None) -> list[str]:
    if profile is None:
        return []
    names: list[str] = []
    seen: set[str] = set()
    for skill in profile.skills:
        key = skill.name.casefold()
        if key in seen:
            continue
        seen.add(key)
        names.append(skill.name)
    return names


def _latest_resume(resumes: Sequence[Resume]) -> Resume | None:
    if not resumes:
        return None
    return max(resumes, key=lambda resume: (resume.created_at, resume.id))


def _current_extraction(
    resumes: Sequence[Resume],
    latest_by_resume: dict[uuid.UUID, ResumeExtraction],
) -> ResumeExtraction | None:
    attempts = [
        latest_by_resume[resume.id]
        for resume in resumes
        if resume.id in latest_by_resume
    ]
    if not attempts:
        return None
    return max(
        attempts,
        key=lambda extraction: (
            extraction.created_at,
            extraction.attempt_number,
            extraction.id,
        ),
    )


class CandidateLatestResume(BaseModel):
    id: uuid.UUID
    job_id: uuid.UUID
    job_title: str
    processing_status: ProcessingStatus
    uploaded_at: datetime
    processed_at: datetime | None


class CandidateSummary(BaseModel):
    id: uuid.UUID
    org_id: uuid.UUID
    full_name: str | None
    email: str | None
    resume_count: int
    latest_resume: CandidateLatestResume | None
    extraction_status: ExtractionStatus
    skills: list[str]
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_candidate(
        cls,
        candidate: Candidate,
        *,
        resumes: Sequence[Resume],
        latest_by_resume: dict[uuid.UUID, ResumeExtraction],
    ) -> CandidateSummary:
        latest_resume = _latest_resume(resumes)
        current_extraction = _current_extraction(resumes, latest_by_resume)
        profile = _parse_structured_profile(current_extraction)
        return cls(
            id=candidate.id,
            org_id=candidate.org_id,
            full_name=candidate.full_name,
            email=candidate.email,
            resume_count=len(resumes),
            latest_resume=(
                CandidateLatestResume(
                    id=latest_resume.id,
                    job_id=latest_resume.job_id,
                    job_title=latest_resume.job.title,
                    processing_status=latest_resume.processing_status,
                    uploaded_at=latest_resume.created_at,
                    processed_at=latest_resume.processed_at,
                )
                if latest_resume is not None
                else None
            ),
            extraction_status=(
                current_extraction.extraction_status
                if current_extraction is not None
                else "not_started"
            ),
            skills=_skill_names(profile),
            created_at=candidate.created_at,
            updated_at=candidate.updated_at,
        )


class CandidateListResponse(BaseModel):
    items: list[CandidateSummary]
    total: int
    page: int
    page_size: int
    total_pages: int
    has_next: bool
    has_previous: bool


class CandidateCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: str | None = Field(default=None, max_length=255)
    email: str | None = Field(default=None, max_length=320)
    phone: str | None = Field(default=None, max_length=50)

    @field_validator("full_name", "email", "phone", mode="before")
    @classmethod
    def _clean_optional_text(cls, value: object) -> object:
        if isinstance(value, str):
            cleaned = value.strip()
            return cleaned or None
        return value

    @field_validator("email")
    @classmethod
    def _validate_optional_email(cls, value: str | None) -> str | None:
        if value is None:
            return None
        lowered = value.lower()
        local, sep, domain = lowered.partition("@")
        if not sep or not local or not domain or "." not in domain or " " in lowered:
            raise ValueError("Invalid email address")
        return lowered


class CandidateUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: str | None = Field(default=None, max_length=255)
    email: str | None = Field(default=None, max_length=320)
    phone: str | None = Field(default=None, max_length=50)

    @field_validator("full_name", "email", "phone", mode="before")
    @classmethod
    def _clean_optional_text(cls, value: object) -> object:
        if isinstance(value, str):
            cleaned = value.strip()
            return cleaned or None
        return value

    @field_validator("email")
    @classmethod
    def _validate_optional_email(cls, value: str | None) -> str | None:
        if value is None:
            return None
        lowered = value.lower()
        local, sep, domain = lowered.partition("@")
        if not sep or not local or not domain or "." not in domain or " " in lowered:
            raise ValueError("Invalid email address")
        return lowered


class CandidateResumeExtractionRead(BaseModel):
    extraction_status: ExtractionStatus
    attempt_number: int | None
    error_category: str | None
    created_at: datetime | None
    updated_at: datetime | None
    structured_profile: ResumeProfile | None

    @classmethod
    def from_extraction(
        cls, extraction: ResumeExtraction | None
    ) -> CandidateResumeExtractionRead:
        if extraction is None:
            return cls(
                extraction_status="not_started",
                attempt_number=None,
                error_category=None,
                created_at=None,
                updated_at=None,
                structured_profile=None,
            )
        return cls(
            extraction_status=extraction.extraction_status,
            attempt_number=extraction.attempt_number,
            error_category=extraction.error_category,
            created_at=extraction.created_at,
            updated_at=extraction.updated_at,
            structured_profile=_parse_structured_profile(extraction),
        )


class CandidateResumeRead(BaseModel):
    id: uuid.UUID
    job_id: uuid.UUID
    job_title: str
    original_filename: str
    file_size: int
    mime_type: str
    page_count: int | None
    processing_status: ProcessingStatus
    processing_started_at: datetime | None
    processed_at: datetime | None
    uploaded_at: datetime
    updated_at: datetime
    extraction: CandidateResumeExtractionRead

    @classmethod
    def from_resume(
        cls,
        resume: Resume,
        extraction: ResumeExtraction | None,
    ) -> CandidateResumeRead:
        return cls(
            id=resume.id,
            job_id=resume.job_id,
            job_title=resume.job.title,
            original_filename=resume.original_filename,
            file_size=resume.file_size,
            mime_type=resume.mime_type,
            page_count=resume.page_count,
            processing_status=resume.processing_status,
            processing_started_at=resume.processing_started_at,
            processed_at=resume.processed_at,
            uploaded_at=resume.created_at,
            updated_at=resume.updated_at,
            extraction=CandidateResumeExtractionRead.from_extraction(extraction),
        )


class CandidateJobRead(BaseModel):
    id: uuid.UUID
    title: str
    department: str | None
    status: JobStatus
    archived_at: datetime | None
    resume_count: int


class CandidateDetail(BaseModel):
    id: uuid.UUID
    org_id: uuid.UUID
    full_name: str | None
    email: str | None
    phone: str | None
    created_at: datetime
    updated_at: datetime
    resume_count: int
    extraction_status: ExtractionStatus
    skills: list[str]
    extracted_profile: ResumeProfile | None
    jobs: list[CandidateJobRead]
    resumes: list[CandidateResumeRead]

    @classmethod
    def from_candidate(
        cls,
        candidate: Candidate,
        *,
        resumes: Sequence[Resume],
        latest_by_resume: dict[uuid.UUID, ResumeExtraction],
    ) -> CandidateDetail:
        ordered_resumes = sorted(
            resumes,
            key=lambda resume: (resume.created_at, resume.id),
            reverse=True,
        )
        current_extraction = _current_extraction(ordered_resumes, latest_by_resume)
        profile = _parse_structured_profile(current_extraction)

        jobs_by_id: dict[uuid.UUID, CandidateJobRead] = {}
        for resume in ordered_resumes:
            job = resume.job
            existing = jobs_by_id.get(job.id)
            if existing is None:
                jobs_by_id[job.id] = CandidateJobRead(
                    id=job.id,
                    title=job.title,
                    department=job.department,
                    status=job.status,
                    archived_at=job.archived_at,
                    resume_count=1,
                )
            else:
                jobs_by_id[job.id] = existing.model_copy(
                    update={"resume_count": existing.resume_count + 1}
                )

        return cls(
            id=candidate.id,
            org_id=candidate.org_id,
            full_name=candidate.full_name,
            email=candidate.email,
            phone=candidate.phone,
            created_at=candidate.created_at,
            updated_at=candidate.updated_at,
            resume_count=len(ordered_resumes),
            extraction_status=(
                current_extraction.extraction_status
                if current_extraction is not None
                else "not_started"
            ),
            skills=_skill_names(profile),
            extracted_profile=profile,
            jobs=list(jobs_by_id.values()),
            resumes=[
                CandidateResumeRead.from_resume(
                    resume, latest_by_resume.get(resume.id)
                )
                for resume in ordered_resumes
            ],
        )
