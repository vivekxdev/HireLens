from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.interview import Interview
    from app.models.organization import Organization
    from app.models.user import User

INTERVIEW_RECOMMENDATIONS = (
    "strong_hire",
    "hire",
    "neutral",
    "no_hire",
    "strong_no_hire",
)


class InterviewFeedback(Base):
    __tablename__ = "interview_feedback"
    __table_args__ = (
        CheckConstraint(
            "technical_skills_rating >= 1 AND technical_skills_rating <= 5",
            name="technical_rating_valid",
        ),
        CheckConstraint(
            "communication_rating >= 1 AND communication_rating <= 5",
            name="communication_rating_valid",
        ),
        CheckConstraint(
            "problem_solving_rating >= 1 AND problem_solving_rating <= 5",
            name="problem_solving_rating_valid",
        ),
        CheckConstraint(
            "overall_rating >= 1 AND overall_rating <= 5",
            name="overall_rating_valid",
        ),
        CheckConstraint(
            "recommendation IN ('strong_hire', 'hire', 'neutral', "
            "'no_hire', 'strong_no_hire')",
            name="recommendation_valid",
        ),
        UniqueConstraint(
            "interview_id",
            "reviewer_user_id",
            name="uq_interview_feedback_interview_reviewer",
        ),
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
    interview_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("interviews.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    reviewer_user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    technical_skills_rating: Mapped[int] = mapped_column(
        Integer, nullable=False
    )
    communication_rating: Mapped[int] = mapped_column(Integer, nullable=False)
    problem_solving_rating: Mapped[int] = mapped_column(Integer, nullable=False)
    overall_rating: Mapped[int] = mapped_column(Integer, nullable=False)
    strengths: Mapped[str | None] = mapped_column(Text, nullable=True)
    weaknesses: Mapped[str | None] = mapped_column(Text, nullable=True)
    comments: Mapped[str | None] = mapped_column(Text, nullable=True)
    recommendation: Mapped[str] = mapped_column(String(20), nullable=False)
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
        back_populates="interview_feedback"
    )
    interview: Mapped[Interview] = relationship(
        back_populates="feedback_entries"
    )
    reviewer: Mapped[User | None] = relationship(
        foreign_keys=[reviewer_user_id]
    )
