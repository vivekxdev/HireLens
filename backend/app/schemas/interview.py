from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

if TYPE_CHECKING:
    from app.models import Interview, InterviewFeedback, User

InterviewRound = Literal[
    "screening",
    "technical",
    "system_design",
    "behavioral",
    "managerial",
    "final",
    "other",
]
InterviewType = Literal[
    "video",
    "phone",
    "in_person",
    "panel",
    "technical_test",
]
InterviewStatus = Literal[
    "scheduled",
    "completed",
    "cancelled",
    "no_show",
]
InterviewRecommendation = Literal[
    "strong_hire",
    "hire",
    "neutral",
    "no_hire",
    "strong_no_hire",
]
InterviewScope = Literal["all", "upcoming", "past"]
InterviewSortBy = Literal["scheduled_at", "created_at"]
SortOrder = Literal["asc", "desc"]


def _strip_optional(value: object) -> object:
    if value is None:
        return None
    if isinstance(value, str):
        stripped = value.strip()
        return stripped or None
    return value


def _strip_required(value: object) -> object:
    if isinstance(value, str):
        return value.strip()
    return value


def _require_timezone(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("scheduled_at must include a timezone offset")
    return value


class InterviewMemberRead(BaseModel):
    id: uuid.UUID
    email: str
    role: Literal["admin", "recruiter"]

    @classmethod
    def from_user(cls, user: User) -> InterviewMemberRead:
        return cls(id=user.id, email=user.email, role=user.role)


class InterviewCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    candidate_id: uuid.UUID
    job_id: uuid.UUID
    title: str = Field(..., min_length=1, max_length=200)
    interview_round: InterviewRound = "screening"
    interview_type: InterviewType = "video"
    scheduled_at: datetime
    duration_minutes: int = Field(default=60, ge=15, le=480)
    interviewer_user_id: uuid.UUID | None = None
    location_or_link: str | None = Field(default=None, max_length=500)
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("title", mode="before")
    @classmethod
    def _clean_title(cls, value: object) -> object:
        return _strip_required(value)

    @field_validator("location_or_link", "notes", mode="before")
    @classmethod
    def _clean_optional_fields(cls, value: object) -> object:
        return _strip_optional(value)

    @field_validator("scheduled_at")
    @classmethod
    def _validate_tz(cls, value: datetime) -> datetime:
        return _require_timezone(value)


class InterviewUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=1, max_length=200)
    interview_round: InterviewRound | None = None
    interview_type: InterviewType | None = None
    scheduled_at: datetime | None = None
    duration_minutes: int | None = Field(default=None, ge=15, le=480)
    interviewer_user_id: uuid.UUID | None = None
    location_or_link: str | None = Field(default=None, max_length=500)
    notes: str | None = Field(default=None, max_length=2000)

    @field_validator("title", mode="before")
    @classmethod
    def _clean_title(cls, value: object) -> object:
        if value is None:
            return None
        return _strip_required(value)

    @field_validator("location_or_link", "notes", mode="before")
    @classmethod
    def _clean_optional_fields(cls, value: object) -> object:
        return _strip_optional(value)

    @field_validator("scheduled_at")
    @classmethod
    def _validate_tz(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        return _require_timezone(value)


class InterviewCancelRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str | None = Field(default=None, max_length=500)

    @field_validator("reason", mode="before")
    @classmethod
    def _clean_reason(cls, value: object) -> object:
        return _strip_optional(value)


class InterviewStatusUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: InterviewStatus
    reason: str | None = Field(default=None, max_length=500)

    @field_validator("reason", mode="before")
    @classmethod
    def _clean_reason(cls, value: object) -> object:
        return _strip_optional(value)


class InterviewFeedbackCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    technical_skills_rating: int = Field(..., ge=1, le=5)
    communication_rating: int = Field(..., ge=1, le=5)
    problem_solving_rating: int = Field(..., ge=1, le=5)
    overall_rating: int = Field(..., ge=1, le=5)
    strengths: str | None = Field(default=None, max_length=3000)
    weaknesses: str | None = Field(default=None, max_length=3000)
    comments: str | None = Field(default=None, max_length=4000)
    recommendation: InterviewRecommendation

    @field_validator("strengths", "weaknesses", "comments", mode="before")
    @classmethod
    def _clean_text(cls, value: object) -> object:
        return _strip_optional(value)


class InterviewFeedbackRead(BaseModel):
    id: uuid.UUID
    org_id: uuid.UUID
    interview_id: uuid.UUID
    reviewer_user_id: uuid.UUID | None
    reviewer_email: str | None
    technical_skills_rating: int
    communication_rating: int
    problem_solving_rating: int
    overall_rating: int
    strengths: str | None
    weaknesses: str | None
    comments: str | None
    recommendation: InterviewRecommendation
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_feedback(
        cls, feedback: InterviewFeedback
    ) -> InterviewFeedbackRead:
        return cls(
            id=feedback.id,
            org_id=feedback.org_id,
            interview_id=feedback.interview_id,
            reviewer_user_id=feedback.reviewer_user_id,
            reviewer_email=(
                feedback.reviewer.email
                if feedback.reviewer is not None
                else None
            ),
            technical_skills_rating=feedback.technical_skills_rating,
            communication_rating=feedback.communication_rating,
            problem_solving_rating=feedback.problem_solving_rating,
            overall_rating=feedback.overall_rating,
            strengths=feedback.strengths,
            weaknesses=feedback.weaknesses,
            comments=feedback.comments,
            recommendation=feedback.recommendation,
            created_at=feedback.created_at,
            updated_at=feedback.updated_at,
        )


class InterviewRead(BaseModel):
    id: uuid.UUID
    org_id: uuid.UUID
    candidate_id: uuid.UUID
    candidate_name: str | None
    candidate_email: str | None
    job_id: uuid.UUID
    job_title: str
    job_archived: bool
    interviewer_user_id: uuid.UUID | None
    interviewer_email: str | None
    created_by_user_id: uuid.UUID | None
    title: str
    interview_round: InterviewRound
    interview_type: InterviewType
    scheduled_at: datetime
    duration_minutes: int
    status: InterviewStatus
    location_or_link: str | None
    notes: str | None
    cancellation_reason: str | None
    feedback_count: int
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_interview(
        cls, interview: Interview, feedback_count: int | None = None
    ) -> InterviewRead:
        count = (
            feedback_count
            if feedback_count is not None
            else len(interview.feedback_entries)
        )
        return cls(
            id=interview.id,
            org_id=interview.org_id,
            candidate_id=interview.candidate_id,
            candidate_name=(
                interview.candidate.full_name
                if interview.candidate is not None
                else None
            ),
            candidate_email=(
                interview.candidate.email
                if interview.candidate is not None
                else None
            ),
            job_id=interview.job_id,
            job_title=(
                interview.job.title if interview.job is not None else ""
            ),
            job_archived=bool(
                interview.job is not None
                and interview.job.archived_at is not None
            ),
            interviewer_user_id=interview.interviewer_user_id,
            interviewer_email=(
                interview.interviewer.email
                if interview.interviewer is not None
                else None
            ),
            created_by_user_id=interview.created_by_user_id,
            title=interview.title,
            interview_round=interview.interview_round,
            interview_type=interview.interview_type,
            scheduled_at=interview.scheduled_at,
            duration_minutes=interview.duration_minutes,
            status=interview.status,
            location_or_link=interview.location_or_link,
            notes=interview.notes,
            cancellation_reason=interview.cancellation_reason,
            feedback_count=count,
            created_at=interview.created_at,
            updated_at=interview.updated_at,
        )


class InterviewDetailRead(InterviewRead):
    feedback: list[InterviewFeedbackRead] = Field(default_factory=list)

    @classmethod
    def from_interview_detail(
        cls,
        interview: Interview,
        feedback_items: list[InterviewFeedback],
    ) -> InterviewDetailRead:
        base = InterviewRead.from_interview(
            interview, feedback_count=len(feedback_items)
        )
        return cls(
            **base.model_dump(),
            feedback=[
                InterviewFeedbackRead.from_feedback(item)
                for item in feedback_items
            ],
        )


class InterviewListResponse(BaseModel):
    items: list[InterviewRead]
    total: int
    page: int
    page_size: int
    total_pages: int
    has_next: bool
    has_previous: bool


class InterviewFeedbackListResponse(BaseModel):
    interview_id: uuid.UUID
    items: list[InterviewFeedbackRead]
    total: int
