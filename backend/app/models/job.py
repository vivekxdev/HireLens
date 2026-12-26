from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    Uuid,
    false,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.candidate_application import CandidateApplication
    from app.models.candidate_application_history import (
        CandidateApplicationHistory,
    )
    from app.models.interview import Interview
    from app.models.job_requirement import JobRequirement
    from app.models.organization import Organization
    from app.models.resume import Resume
    from app.models.upload_batch import UploadBatch
    from app.models.user import User


class Job(Base):
    __tablename__ = "jobs"
    __table_args__ = (
        CheckConstraint("status IN ('open', 'closed')", name="status_valid"),
        CheckConstraint(
            "employment_type IS NULL OR employment_type IN "
            "('full_time', 'part_time', 'contract', 'internship', 'temporary')",
            name="employment_type_valid",
        ),
        CheckConstraint(
            "experience_min IS NULL OR experience_min >= 0",
            name="experience_min_nonnegative",
        ),
        CheckConstraint(
            "experience_max IS NULL OR experience_max >= 0",
            name="experience_max_nonnegative",
        ),
        CheckConstraint(
            "experience_min IS NULL OR experience_max IS NULL "
            "OR experience_max >= experience_min",
            name="experience_range_valid",
        ),
        CheckConstraint(
            "education_min_level IS NULL OR education_min_level IN "
            "('high_school', 'associate', 'bachelor', 'master', 'doctorate')",
            name="education_min_level_valid",
        ),
        CheckConstraint(
            "jsonb_typeof(required_certifications) = 'array'",
            name="required_certifications_is_array",
        ),
        Index(
            "ix_jobs_org_archived_status_created",
            "org_id",
            "archived_at",
            "status",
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
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    department: Mapped[str | None] = mapped_column(String(100), nullable=True)
    location: Mapped[str | None] = mapped_column(String(150), nullable=True)
    employment_type: Mapped[str | None] = mapped_column(String(20), nullable=True)
    experience_min: Mapped[int | None] = mapped_column(Integer, nullable=True)
    experience_max: Mapped[int | None] = mapped_column(Integer, nullable=True)
    education_min_level: Mapped[str | None] = mapped_column(
        String(20), nullable=True
    )
    required_certifications: Mapped[list[str]] = mapped_column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="open",
        server_default="open",
    )
    is_anonymized: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=false(),
    )
    archived_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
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

    organization: Mapped[Organization] = relationship(back_populates="jobs")
    created_by: Mapped[User | None] = relationship(foreign_keys=[created_by_user_id])
    requirements: Mapped[list[JobRequirement]] = relationship(
        back_populates="job",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    resumes: Mapped[list[Resume]] = relationship(
        back_populates="job",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    upload_batches: Mapped[list[UploadBatch]] = relationship(
        back_populates="job",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    candidate_applications: Mapped[list[CandidateApplication]] = relationship(
        back_populates="job",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    candidate_application_history: Mapped[
        list[CandidateApplicationHistory]
    ] = relationship(
        back_populates="job",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    interviews: Mapped[list[Interview]] = relationship(
        back_populates="job",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
