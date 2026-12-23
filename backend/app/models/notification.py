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
    Text,
    Uuid,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.organization import Organization
    from app.models.user import User

NOTIFICATION_TYPES: tuple[str, ...] = (
    "interview_scheduled",
    "interview_rescheduled",
    "interview_cancelled",
    "interview_completed",
    "interview_no_show",
    "candidate_added",
    "candidate_shortlisted",
    "candidate_removed_from_shortlist",
    "candidate_status_changed",
    "hiring_decision_recorded",
    "resume_processing_completed",
    "resume_processing_failed",
    "job_created",
    "job_status_changed",
    "job_archived",
    "team_member_added",
)

RELATED_ENTITY_TYPES: tuple[str, ...] = (
    "interview",
    "candidate",
    "job",
    "application",
)

_NOTIFICATION_TYPES_SQL = ", ".join(f"'{t}'" for t in NOTIFICATION_TYPES)
_ENTITY_TYPES_SQL = ", ".join(f"'{t}'" for t in RELATED_ENTITY_TYPES)


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (
        CheckConstraint(
            f"notification_type IN ({_NOTIFICATION_TYPES_SQL})",
            name="type_valid",
        ),
        CheckConstraint(
            f"related_entity_type IS NULL OR related_entity_type IN ({_ENTITY_TYPES_SQL})",
            name="entity_type_valid",
        ),
        Index(
            "ix_notifications_recipient_created",
            "org_id",
            "recipient_user_id",
            text("created_at DESC"),
        ),
        Index(
            "ix_notifications_recipient_unread",
            "org_id",
            "recipient_user_id",
            postgresql_where=text("read_at IS NULL"),
        ),
        Index(
            "uq_notifications_recipient_dedupe",
            "recipient_user_id",
            "dedupe_key",
            unique=True,
            postgresql_where=text("dedupe_key IS NOT NULL"),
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
    recipient_user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    notification_type: Mapped[str] = mapped_column(String(50), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    related_entity_type: Mapped[str | None] = mapped_column(
        String(40), nullable=True
    )
    related_entity_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), nullable=True
    )
    action_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    dedupe_key: Mapped[str | None] = mapped_column(String(255), nullable=True)
    read_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    organization: Mapped[Organization] = relationship(
        back_populates="notifications"
    )
    recipient: Mapped[User] = relationship(
        foreign_keys=[recipient_user_id]
    )
    actor: Mapped[User | None] = relationship(
        foreign_keys=[actor_user_id]
    )
