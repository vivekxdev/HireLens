from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Literal

from pydantic import BaseModel, ConfigDict

if TYPE_CHECKING:
    from app.models import UploadBatch


class UploadResult(BaseModel):
    filename: str
    status: Literal["accepted", "rejected"]
    resume_id: uuid.UUID | None = None
    reason: str | None = None


class UploadBatchRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    org_id: uuid.UUID
    job_id: uuid.UUID
    uploaded_by_user_id: uuid.UUID | None
    total_files: int
    accepted_files: int
    rejected_files: int
    completed_files: int
    failed_files: int
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_batch(cls, batch: UploadBatch) -> UploadBatchRead:
        return cls.model_validate(batch)


class ResumeUploadResponse(BaseModel):
    batch: UploadBatchRead
    results: list[UploadResult]
