from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Uuid,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.candidate import Candidate
    from app.models.interview_feedback import InterviewFeedback
    from app.models.job import Job
    from app.models.organization import Organization
    from app.models.user import User

INTERVIEW_ROUNDS = (
    "screening",
    "technical",
    "system_design",
    "behavioral",
    "managerial",
    "final",
    "other",
)

INTERVIEW_TYPES = (
    "video",
    "phone",
    "in_person",
    "panel",
    "technical_test",
)

INTERVIEW_STATUSES = (
    "scheduled",
    "completed",
    "cancelled",
    "no_show",
)


class Interview(Base):
    __tablename__ = "interviews"
    __table_args__ = (
        CheckConstraint(
            "interview_round IN ('screening', 'technical', 'system_design', "
            "'behavioral', 'managerial', 'final', 'other')",
            name="interview_round_valid",
        ),
        CheckConstraint(
            "interview_type IN ('video', 'phone', 'in_person', "
            "'panel', 'technical_test')",
            name="interview_type_valid",
        ),
        CheckConstraint(
            "status IN ('scheduled', 'completed', 'cancelled', 'no_show')",
            name="status_valid",
        ),
        CheckConstraint(
            "duration_minutes >= 15 AND duration_minutes <= 480",
            name="duration_minutes_valid",
        ),
        Index("ix_interviews_org_scheduled", "org_id", "scheduled_at"),
        Index("ix_interviews_org_status", "org_id", "status"),
        Index("ix_interviews_job_candidate", "job_id", "candidate_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        server_default=text("gen_random_uuid()"),
    )
    org_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    candidate_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("candidates.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    job_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("jobs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    interviewer_user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    interview_round: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default="screening",
        server_default="screening",
    )
    interview_type: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="video",
        server_default="video",
    )
    scheduled_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
    )
    duration_minutes: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=60,
        server_default=text("60"),
    )
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="scheduled",
        server_default="scheduled",
    )
    location_or_link: Mapped[str | None] = mapped_column(
        String(500), nullable=True
    )
    notes: Mapped[str | None] = mapped_column(String(2000), nullable=True)
    cancellation_reason: Mapped[str | None] = mapped_column(
        String(500), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )

    organization: Mapped[Organization] = relationship(
        back_populates="interviews"
    )
    candidate: Mapped[Candidate] = relationship(back_populates="interviews")
    job: Mapped[Job] = relationship(back_populates="interviews")
    interviewer: Mapped[User | None] = relationship(
        foreign_keys=[interviewer_user_id]
    )
    created_by: Mapped[User | None] = relationship(
        foreign_keys=[created_by_user_id]
    )
    feedback_entries: Mapped[list[InterviewFeedback]] = relationship(
        back_populates="interview",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
