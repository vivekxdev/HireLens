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
    UniqueConstraint,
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

APPLICATION_STATUSES = (
    "new",
    "shortlisted",
    "interview",
    "selected",
    "hired",
    "rejected",
    "withdrawn",
)


class CandidateApplication(Base):
    __tablename__ = "candidate_applications"
    __table_args__ = (
        CheckConstraint(
            "status IN ('new', 'shortlisted', 'interview', 'selected', "
            "'hired', 'rejected', 'withdrawn')",
            name="status_valid",
        ),
        UniqueConstraint(
            "job_id",
            "candidate_id",
            name="uq_candidate_applications_job_candidate",
        ),
        Index("ix_candidate_applications_job_status", "job_id", "status"),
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
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="new",
        server_default="new",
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
        back_populates="candidate_applications"
    )
    job: Mapped[Job] = relationship(back_populates="candidate_applications")
    candidate: Mapped[Candidate] = relationship(
        back_populates="candidate_applications"
    )
