from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Literal

from pydantic import BaseModel

if TYPE_CHECKING:
    from app.models import Notification

NotificationType = Literal[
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
]

NotificationReadFilter = Literal["all", "unread", "read"]

RelatedEntityType = Literal[
    "interview",
    "candidate",
    "job",
    "application",
]


class NotificationRead(BaseModel):
    id: uuid.UUID
    org_id: uuid.UUID
    recipient_user_id: uuid.UUID
    actor_user_id: uuid.UUID | None
    notification_type: NotificationType
    title: str
    message: str
    related_entity_type: RelatedEntityType | None
    related_entity_id: uuid.UUID | None
    action_url: str | None
    is_read: bool
    read_at: datetime | None
    created_at: datetime

    @classmethod
    def from_notification(cls, notification: Notification) -> NotificationRead:
        return cls(
            id=notification.id,
            org_id=notification.org_id,
            recipient_user_id=notification.recipient_user_id,
            actor_user_id=notification.actor_user_id,
            notification_type=notification.notification_type,
            title=notification.title,
            message=notification.message,
            related_entity_type=notification.related_entity_type,
            related_entity_id=notification.related_entity_id,
            action_url=notification.action_url,
            is_read=notification.read_at is not None,
            read_at=notification.read_at,
            created_at=notification.created_at,
        )


class NotificationListResponse(BaseModel):
    items: list[NotificationRead]
    total: int
    unread_count: int
    page: int
    page_size: int
    total_pages: int
    has_next: bool
    has_previous: bool


class NotificationUnreadCountResponse(BaseModel):
    unread_count: int


class NotificationMarkAllReadResponse(BaseModel):
    updated_count: int
    unread_count: int
