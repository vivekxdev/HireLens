from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

if TYPE_CHECKING:
    from app.models import (
        Candidate,
        CandidateApplication,
        CandidateApplicationHistory,
    )

ApplicationStatus = Literal[
    "new",
    "shortlisted",
    "interview",
    "selected",
    "hired",
    "rejected",
    "withdrawn",
]
DecisionAction = Literal[
    "move_to_interview",
    "select",
    "reject",
    "hire",
    "withdraw",
]
HistoryAction = Literal[
    "shortlist_added",
    "shortlist_removed",
    "status_updated",
    "move_to_interview",
    "select",
    "reject",
    "hire",
    "withdraw",
]


def _clean_optional_reason(value: object) -> object:
    if value is None:
        return None
    if isinstance(value, str):
        stripped = value.strip()
        return stripped or None
    return value


class CandidateStatusUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: ApplicationStatus
    reason: str | None = Field(default=None, max_length=1000)

    @field_validator("reason", mode="before")
    @classmethod
    def _clean_reason(cls, value: object) -> object:
        return _clean_optional_reason(value)


class DecisionCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: DecisionAction
    reason: str | None = Field(default=None, max_length=1000)

    @field_validator("reason", mode="before")
    @classmethod
    def _clean_reason(cls, value: object) -> object:
        return _clean_optional_reason(value)


class CandidateApplicationRead(BaseModel):
    id: uuid.UUID
    org_id: uuid.UUID
    job_id: uuid.UUID
    candidate_id: uuid.UUID
    status: ApplicationStatus
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_application(
        cls, application: CandidateApplication
    ) -> CandidateApplicationRead:
        return cls(
            id=application.id,
            org_id=application.org_id,
            job_id=application.job_id,
            candidate_id=application.candidate_id,
            status=application.status,
            created_at=application.created_at,
            updated_at=application.updated_at,
        )


class ShortlistCandidateRead(BaseModel):
    application_id: uuid.UUID
    candidate_id: uuid.UUID
    full_name: str | None
    email: str | None
    status: ApplicationStatus
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_application(
        cls,
        application: CandidateApplication,
        candidate: Candidate,
    ) -> ShortlistCandidateRead:
        return cls(
            application_id=application.id,
            candidate_id=candidate.id,
            full_name=candidate.full_name,
            email=candidate.email,
            status=application.status,
            created_at=application.created_at,
            updated_at=application.updated_at,
        )


class ShortlistListResponse(BaseModel):
    job_id: uuid.UUID
    items: list[ShortlistCandidateRead]
    total: int
    page: int
    page_size: int
    total_pages: int
    has_next: bool
    has_previous: bool


class CandidateApplicationHistoryRead(BaseModel):
    id: uuid.UUID
    org_id: uuid.UUID
    job_id: uuid.UUID
    candidate_id: uuid.UUID
    previous_status: ApplicationStatus
    new_status: ApplicationStatus
    action: HistoryAction
    reason: str | None
    recruiter_user_id: uuid.UUID
    created_at: datetime

    @classmethod
    def from_history(
        cls, history: CandidateApplicationHistory
    ) -> CandidateApplicationHistoryRead:
        return cls(
            id=history.id,
            org_id=history.org_id,
            job_id=history.job_id,
            candidate_id=history.candidate_id,
            previous_status=history.previous_status,
            new_status=history.new_status,
            action=history.action,
            reason=history.reason,
            recruiter_user_id=history.recruiter_user_id,
            created_at=history.created_at,
        )


class CandidateDecisionRead(BaseModel):
    application: CandidateApplicationRead
    history: CandidateApplicationHistoryRead | None


class CandidateHistoryListResponse(BaseModel):
    job_id: uuid.UUID
    candidate_id: uuid.UUID
    items: list[CandidateApplicationHistoryRead]
    total: int
