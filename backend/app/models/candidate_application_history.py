from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    Uuid,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.candidate import Candidate
    from app.models.job import Job
    from app.models.organization import Organization


class CandidateApplicationHistory(Base):
    __tablename__ = "candidate_application_history"
    __table_args__ = (
        CheckConstraint(
            "previous_status IN ('new', 'shortlisted', 'interview', "
            "'selected', 'hired', 'rejected', 'withdrawn')",
            name="previous_status_valid",
        ),
        CheckConstraint(
            "new_status IN ('new', 'shortlisted', 'interview', 'selected', "
            "'hired', 'rejected', 'withdrawn')",
            name="new_status_valid",
        ),
        CheckConstraint(
            "action IN ('shortlist_added', 'shortlist_removed', "
            "'status_updated', 'move_to_interview', 'select', 'reject', "
            "'hire', 'withdraw')",
            name="action_valid",
        ),
        CheckConstraint(
            "previous_status <> new_status",
            name="status_changed",
        ),
        Index(
            "ix_candidate_application_history_job_candidate_created",
            "job_id",
            "candidate_id",
            "created_at",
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
    job_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("jobs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    candidate_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("candidates.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    previous_status: Mapped[str] = mapped_column(String(20), nullable=False)
    new_status: Mapped[str] = mapped_column(String(20), nullable=False)
    action: Mapped[str] = mapped_column(String(30), nullable=False)
    reason: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    recruiter_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        nullable=False,
        index=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    organization: Mapped[Organization] = relationship(
        back_populates="candidate_application_history"
    )
    job: Mapped[Job] = relationship(
        back_populates="candidate_application_history"
    )
    candidate: Mapped[Candidate] = relationship(
        back_populates="candidate_application_history"
    )
