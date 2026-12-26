from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.orm import Session

from app.models import Notification


class NotificationRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def get_by_id(
        self,
        *,
        org_id: uuid.UUID,
        recipient_user_id: uuid.UUID,
        notification_id: uuid.UUID,
    ) -> Notification | None:
        return self.db.scalar(
            select(Notification).where(
                Notification.id == notification_id,
                Notification.org_id == org_id,
                Notification.recipient_user_id == recipient_user_id,
            )
        )

    def list_for_recipient(
        self,
        *,
        org_id: uuid.UUID,
        recipient_user_id: uuid.UUID,
        page: int = 1,
        page_size: int = 20,
        read_filter: str = "all",
        notification_type: str | None = None,
        search: str | None = None,
    ) -> tuple[list[Notification], int]:
        filters = [
            Notification.org_id == org_id,
            Notification.recipient_user_id == recipient_user_id,
        ]
        if read_filter == "unread":
            filters.append(Notification.read_at.is_(None))
        elif read_filter == "read":
            filters.append(Notification.read_at.is_not(None))

        if notification_type:
            filters.append(Notification.notification_type == notification_type)

        if search:
            cleaned = search.strip()
            if cleaned:
                escaped = (
                    cleaned.replace("\\", "\\\\")
                    .replace("%", "\\%")
                    .replace("_", "\\_")
                )
                pattern = f"%{escaped}%"
                filters.append(
                    or_(
                        Notification.title.ilike(pattern, escape="\\"),
                        Notification.message.ilike(pattern, escape="\\"),
                    )
                )

        total = (
            self.db.scalar(select(func.count(Notification.id)).where(*filters))
            or 0
        )

        statement = (
            select(Notification)
            .where(*filters)
            .order_by(Notification.created_at.desc(), Notification.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        items = list(self.db.scalars(statement).all())
        return items, total

    def count_unread(
        self, *, org_id: uuid.UUID, recipient_user_id: uuid.UUID
    ) -> int:
        return (
            self.db.scalar(
                select(func.count(Notification.id)).where(
                    Notification.org_id == org_id,
                    Notification.recipient_user_id == recipient_user_id,
                    Notification.read_at.is_(None),
                )
            )
            or 0
        )

    def mark_read(self, notification: Notification) -> Notification:
        if notification.read_at is None:
            notification.read_at = datetime.now(timezone.utc)
            try:
                self.db.commit()
            except Exception:
                self.db.rollback()
                raise
            self.db.refresh(notification)
        return notification

    def mark_all_read(
        self, *, org_id: uuid.UUID, recipient_user_id: uuid.UUID
    ) -> int:
        now = datetime.now(timezone.utc)
        try:
            result = self.db.execute(
                update(Notification)
                .where(
                    Notification.org_id == org_id,
                    Notification.recipient_user_id == recipient_user_id,
                    Notification.read_at.is_(None),
                )
                .values(read_at=now)
            )
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise
        return int(result.rowcount or 0)

    def delete(self, notification: Notification) -> None:
        self.db.delete(notification)
        try:
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise

    def delete_all(
        self, *, org_id: uuid.UUID, recipient_user_id: uuid.UUID
    ) -> int:
        try:
            result = self.db.execute(
                delete(Notification).where(
                    Notification.org_id == org_id,
                    Notification.recipient_user_id == recipient_user_id,
                )
            )
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise
        return int(result.rowcount or 0)
