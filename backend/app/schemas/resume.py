from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Literal

from pydantic import BaseModel, ConfigDict

if TYPE_CHECKING:
    from app.models import Resume

ProcessingStatus = Literal["pending", "processing", "completed", "failed"]


class ResumeRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    org_id: uuid.UUID
    job_id: uuid.UUID
    candidate_id: uuid.UUID
    upload_batch_id: uuid.UUID | None
    original_filename: str
    file_size: int
    mime_type: str
    sha256_hash: str
    processing_status: ProcessingStatus
    extraction_error: str | None
    page_count: int | None
    processing_started_at: datetime | None
    processed_at: datetime | None
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_resume(cls, resume: Resume) -> ResumeRead:
        return cls.model_validate(resume)


class ResumeDetail(ResumeRead):
    extracted_text: str | None = None

    @classmethod
    def from_resume(cls, resume: Resume) -> ResumeDetail:
        return cls.model_validate(resume)


class ResumeListResponse(BaseModel):
    items: list[ResumeRead]
    total: int
    page: int
    page_size: int
    total_pages: int
    has_next: bool
    has_previous: bool
