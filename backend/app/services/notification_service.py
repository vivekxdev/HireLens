from __future__ import annotations

import logging
import uuid
from collections.abc import Iterable

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Interview, Notification, User
from app.repositories.notification_repository import NotificationRepository

logger = logging.getLogger(__name__)


class NotificationNotFoundError(Exception):
    """Raised when a notification is not found for the current user and org."""


def sanitize_action_url(action_url: str | None) -> str | None:
    if not action_url:
        return None
    trimmed = action_url.strip()
    if not trimmed.startswith("/") or trimmed.startswith("//"):
        return None
    if "\\" in trimmed or "://" in trimmed:
        return None
    return trimmed[:500]


def get_org_admin_ids(
    db: Session,
    org_id: uuid.UUID,
    *,
    exclude_user_id: uuid.UUID | None = None,
) -> list[uuid.UUID]:
    stmt = select(User.id).where(User.org_id == org_id, User.role == "admin")
    if exclude_user_id is not None:
        stmt = stmt.where(User.id != exclude_user_id)
    return list(db.scalars(stmt).all())


def get_candidate_job_interviewer_ids(
    db: Session,
    *,
    org_id: uuid.UUID,
    job_id: uuid.UUID,
    candidate_id: uuid.UUID,
    exclude_user_id: uuid.UUID | None = None,
) -> list[uuid.UUID]:
    stmt = select(Interview.interviewer_user_id).where(
        Interview.org_id == org_id,
        Interview.job_id == job_id,
        Interview.candidate_id == candidate_id,
        Interview.interviewer_user_id.is_not(None),
        Interview.status != "cancelled",
    )
    if exclude_user_id is not None:
        stmt = stmt.where(Interview.interviewer_user_id != exclude_user_id)
    return [uid for uid in db.scalars(stmt).all() if uid is not None]


def filter_recipients(
    *,
    candidate_user_ids: Iterable[uuid.UUID | None],
    actor_user_id: uuid.UUID | None,
) -> list[uuid.UUID]:
    seen: set[uuid.UUID] = set()
    recipients: list[uuid.UUID] = []
    for uid in candidate_user_ids:
        if uid is None:
            continue
        if actor_user_id is not None and uid == actor_user_id:
            continue
        if uid in seen:
            continue
        seen.add(uid)
        recipients.append(uid)
    return recipients


def emit_notifications_in_tx(
    db: Session,
    *,
    org_id: uuid.UUID,
    actor_user_id: uuid.UUID | None,
    recipient_user_ids: Iterable[uuid.UUID | None],
    notification_type: str,
    title: str,
    message: str,
    related_entity_type: str | None = None,
    related_entity_id: uuid.UUID | None = None,
    action_url: str | None = None,
    dedupe_key: str | None = None,
) -> int:
    """Insert in-app notifications inside the caller's active transaction.

    Uses a SAVEPOINT per recipient so duplicate dedupe_key conflicts or unexpected
    notification insert failures never corrupt or roll back the owning business action.
    """
    recipients = filter_recipients(
        candidate_user_ids=recipient_user_ids,
        actor_user_id=actor_user_id,
    )
    if not recipients:
        return 0

    safe_url = sanitize_action_url(action_url)
    clean_title = title.strip()[:200]
    clean_message = message.strip()
    clean_dedupe = dedupe_key.strip()[:255] if dedupe_key else None

    # Validate recipients actually belong to the same organization before inserting.
    valid_recipients = list(
        db.scalars(
            select(User.id).where(
                User.org_id == org_id,
                User.id.in_(recipients),
            )
        ).all()
    )
    if not valid_recipients:
        return 0

    created = 0
    for recipient_id in valid_recipients:
        try:
            with db.begin_nested():
                db.add(
                    Notification(
                        org_id=org_id,
                        recipient_user_id=recipient_id,
                        actor_user_id=actor_user_id,
                        notification_type=notification_type,
                        title=clean_title,
                        message=clean_message,
                        related_entity_type=related_entity_type,
                        related_entity_id=related_entity_id,
                        action_url=safe_url,
                        dedupe_key=clean_dedupe,
                    )
                )
            created += 1
        except IntegrityError:
            # Duplicate dedupe_key for this recipient; skip cleanly.
            continue
        except Exception:
            logger.exception(
                "Failed to stage notification %s for recipient %s",
                notification_type,
                recipient_id,
            )
            continue
    return created


class NotificationService:
    def __init__(self, repository: NotificationRepository) -> None:
        self.repository = repository

    def list_notifications(
        self,
        *,
        current_user: User,
        page: int = 1,
        page_size: int = 20,
        read_filter: str = "all",
        notification_type: str | None = None,
        search: str | None = None,
    ) -> tuple[list[Notification], int, int]:
        items, total = self.repository.list_for_recipient(
            org_id=current_user.org_id,
            recipient_user_id=current_user.id,
            page=page,
            page_size=page_size,
            read_filter=read_filter,
            notification_type=notification_type,
            search=search,
        )
        unread_count = self.repository.count_unread(
            org_id=current_user.org_id,
            recipient_user_id=current_user.id,
        )
        return items, total, unread_count

    def get_unread_count(self, *, current_user: User) -> int:
        return self.repository.count_unread(
            org_id=current_user.org_id,
            recipient_user_id=current_user.id,
        )

    def get_notification(
        self, *, current_user: User, notification_id: uuid.UUID
    ) -> Notification:
        notification = self.repository.get_by_id(
            org_id=current_user.org_id,
            recipient_user_id=current_user.id,
            notification_id=notification_id,
        )
        if notification is None:
            raise NotificationNotFoundError("Notification not found")
        return notification

    def mark_read(
        self, *, current_user: User, notification_id: uuid.UUID
    ) -> Notification:
        notification = self.get_notification(
            current_user=current_user,
            notification_id=notification_id,
        )
        return self.repository.mark_read(notification)

    def mark_all_read(self, *, current_user: User) -> tuple[int, int]:
        updated = self.repository.mark_all_read(
            org_id=current_user.org_id,
            recipient_user_id=current_user.id,
        )
        return updated, 0

    def delete_notification(
        self, *, current_user: User, notification_id: uuid.UUID
    ) -> None:
        notification = self.get_notification(
            current_user=current_user,
            notification_id=notification_id,
        )
        self.repository.delete(notification)

    def clear_all(self, *, current_user: User) -> int:
        return self.repository.delete_all(
            org_id=current_user.org_id,
            recipient_user_id=current_user.id,
        )
