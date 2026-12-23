from __future__ import annotations

import math
import uuid

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models import User
from app.repositories.notification_repository import NotificationRepository
from app.schemas.notification import (
    NotificationListResponse,
    NotificationMarkAllReadResponse,
    NotificationRead,
    NotificationReadFilter,
    NotificationType,
    NotificationUnreadCountResponse,
)
from app.services.notification_service import NotificationService

router = APIRouter(prefix="/notifications", tags=["notifications"])


def get_notification_service(
    db: Session = Depends(get_db),
) -> NotificationService:
    return NotificationService(NotificationRepository(db))


@router.get("", response_model=NotificationListResponse)
def list_notifications(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    status_filter: NotificationReadFilter = Query(
        default="all", alias="status"
    ),
    notification_type: NotificationType | None = Query(
        default=None, alias="type"
    ),
    search: str | None = Query(default=None, max_length=200),
    current_user: User = Depends(get_current_user),
    service: NotificationService = Depends(get_notification_service),
) -> NotificationListResponse:
    items, total, unread_count = service.list_notifications(
        current_user=current_user,
        page=page,
        page_size=page_size,
        read_filter=status_filter,
        notification_type=notification_type,
        search=search,
    )
    total_pages = math.ceil(total / page_size) if total else 0
    return NotificationListResponse(
        items=[NotificationRead.from_notification(item) for item in items],
        total=total,
        unread_count=unread_count,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
        has_next=page < total_pages,
        has_previous=page > 1,
    )


@router.get("/unread-count", response_model=NotificationUnreadCountResponse)
def get_unread_count(
    current_user: User = Depends(get_current_user),
    service: NotificationService = Depends(get_notification_service),
) -> NotificationUnreadCountResponse:
    return NotificationUnreadCountResponse(
        unread_count=service.get_unread_count(current_user=current_user)
    )


@router.patch("/read-all", response_model=NotificationMarkAllReadResponse)
def mark_all_notifications_read(
    current_user: User = Depends(get_current_user),
    service: NotificationService = Depends(get_notification_service),
) -> NotificationMarkAllReadResponse:
    updated_count, unread_count = service.mark_all_read(
        current_user=current_user
    )
    return NotificationMarkAllReadResponse(
        updated_count=updated_count,
        unread_count=unread_count,
    )


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
def clear_notifications(
    current_user: User = Depends(get_current_user),
    service: NotificationService = Depends(get_notification_service),
) -> Response:
    service.clear_all(current_user=current_user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{notification_id}", response_model=NotificationRead)
def get_notification(
    notification_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    service: NotificationService = Depends(get_notification_service),
) -> NotificationRead:
    notification = service.get_notification(
        current_user=current_user, notification_id=notification_id
    )
    return NotificationRead.from_notification(notification)


@router.patch("/{notification_id}/read", response_model=NotificationRead)
def mark_notification_read(
    notification_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    service: NotificationService = Depends(get_notification_service),
) -> NotificationRead:
    notification = service.mark_read(
        current_user=current_user, notification_id=notification_id
    )
    return NotificationRead.from_notification(notification)


@router.delete(
    "/{notification_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_notification(
    notification_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    service: NotificationService = Depends(get_notification_service),
) -> Response:
    service.delete_notification(
        current_user=current_user, notification_id=notification_id
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
