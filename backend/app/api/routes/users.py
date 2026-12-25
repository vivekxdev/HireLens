from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.core.security import hash_password
from app.db.session import get_db
from app.models import Organization, User
from app.schemas.user import UserCreate, UserRead
from app.services.notification_service import emit_notifications_in_tx

router = APIRouter(prefix="/users", tags=["users"])


@router.post("", response_model=UserRead, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: UserCreate,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> User:
    existing_user_id = db.scalar(
        select(User.id).where(
            User.org_id == admin.org_id,
            User.email == payload.email,
        )
    )
    if existing_user_id is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email already registered",
        )

    user = User(
        org_id=admin.org_id,
        email=payload.email,
        first_name=payload.first_name,
        password_hash=hash_password(payload.password),
        role=payload.role,
        email_verified_at=datetime.now(timezone.utc),
    )
    db.add(user)
    try:
        db.flush()
        org_name = (
            db.scalar(
                select(Organization.name).where(
                    Organization.id == admin.org_id
                )
            )
            or "your organization"
        )
        emit_notifications_in_tx(
            db,
            org_id=admin.org_id,
            actor_user_id=admin.id,
            recipient_user_ids=[user.id],
            notification_type="team_member_added",
            title="Welcome to HireLens",
            message=(
                f"Your {user.role} account was added to {org_name}."
            ),
            related_entity_type=None,
            related_entity_id=user.id,
            action_url="/dashboard",
            dedupe_key=f"team_member_added:{user.id}",
        )
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email already registered",
        ) from exc
    db.refresh(user)
    return user
