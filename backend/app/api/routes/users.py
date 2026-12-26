from __future__ import annotations

import hashlib
import hmac
import math
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy import func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import require_admin
from app.core.config import get_settings
from app.core.security import hash_password
from app.db.session import get_db
from app.models import Organization, TeamInvitation, User, UserSession
from app.repositories._like import escape_like
from app.schemas.auth import MessageResponse
from app.schemas.user import (
    TeamInvitationAcceptRequest,
    TeamInvitationCreate,
    TeamInvitationListResponse,
    TeamInvitationRead,
    TeamInvitationRejectRequest,
    TeamMemberListResponse,
    UserCreate,
    UserRead,
    UserRole,
    UserUpdateRequest,
)
from app.services.audit_service import record_audit_log
from app.services.auth_otp_service import invalidate_outstanding_otps
from app.services.auth_rate_limit_service import (
    RateLimitRule,
    enforce_auth_rate_limits,
)
from app.services.email_service import (
    EmailDeliveryError,
    send_team_invitation_email,
)
from app.services.notification_service import emit_notifications_in_tx

router = APIRouter(prefix="/users", tags=["users"])

INVITATION_EXPIRE_DAYS = 7
_INVITE_ACTION_IP_RULES: tuple[RateLimitRule, ...] = (
    RateLimitRule(
        scope="team_invite_action_ip",
        limit=20,
        window_seconds=900,
        detail="Too many invitation attempts. Please try again later.",
    ),
)
_INVITE_CREATE_IP_RULES: tuple[RateLimitRule, ...] = (
    RateLimitRule(
        scope="team_invite_create_ip",
        limit=20,
        window_seconds=3600,
        detail="Too many invitations sent. Please try again later.",
    ),
)


def _hash_invitation_token(raw_token: str) -> str:
    settings = get_settings()
    key = b"hirelens:team-invite\x00" + settings.jwt_secret.encode()
    return hmac.new(key, raw_token.encode("utf-8"), hashlib.sha256).hexdigest()


def _count_active_admins_locked(db: Session, org_id: uuid.UUID) -> int:
    rows = list(
        db.scalars(
            select(User.id)
            .where(
                User.org_id == org_id,
                User.role == "admin",
                User.is_active.is_(True),
            )
            .with_for_update()
        )
    )
    return len(rows)


@router.get("", response_model=TeamMemberListResponse)
def list_users(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    search: str | None = Query(default=None, max_length=200),
    role: UserRole | None = Query(default=None),
    is_active: bool | None = Query(default=None),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> TeamMemberListResponse:
    filters = [User.org_id == admin.org_id]
    if role is not None:
        filters.append(User.role == role)
    if is_active is not None:
        filters.append(User.is_active.is_(is_active))
    if search:
        escaped = escape_like(search)
        if escaped:
            pattern = f"%{escaped}%"
            filters.append(
                or_(
                    User.email.ilike(pattern, escape="\\"),
                    User.first_name.ilike(pattern, escape="\\"),
                )
            )

    total = int(db.scalar(select(func.count(User.id)).where(*filters)) or 0)
    rows = list(
        db.scalars(
            select(User)
            .where(*filters)
            .order_by(User.created_at.desc(), User.id.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    )
    total_pages = math.ceil(total / page_size) if total else 0
    return TeamMemberListResponse(
        items=[UserRead.model_validate(row) for row in rows],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
        has_next=page < total_pages,
        has_previous=page > 1,
    )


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
        is_active=True,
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
            message=f"Your {user.role} account was added to {org_name}.",
            related_entity_type=None,
            related_entity_id=user.id,
            action_url="/dashboard",
            dedupe_key=f"team_member_added:{user.id}",
        )
        record_audit_log(
            db,
            org_id=admin.org_id,
            actor_user_id=admin.id,
            action="team.member_added",
            entity_type="user",
            entity_id=user.id,
            metadata={"role": user.role},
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


@router.patch("/{user_id}", response_model=UserRead)
def update_user(
    user_id: uuid.UUID,
    payload: UserUpdateRequest,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> User:
    if payload.role is None and payload.is_active is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="At least one field (role or is_active) must be provided.",
        )
    if user_id == admin.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You cannot modify your own role or deactivate your own account.",
        )

    target = db.scalar(
        select(User)
        .where(User.id == user_id, User.org_id == admin.org_id)
        .with_for_update()
    )
    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found",
        )

    losing_admin = target.role == "admin" and target.is_active and (
        payload.role == "recruiter" or payload.is_active is False
    )
    if losing_admin and _count_active_admins_locked(db, admin.org_id) <= 1:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot demote or deactivate the last active administrator.",
        )

    now = datetime.now(timezone.utc)
    if payload.role is not None and payload.role != target.role:
        prev_role = target.role
        target.role = payload.role
        record_audit_log(
            db,
            org_id=admin.org_id,
            actor_user_id=admin.id,
            action="team.role_updated",
            entity_type="user",
            entity_id=target.id,
            metadata={"previous_role": prev_role, "new_role": target.role},
        )

    if payload.is_active is not None and payload.is_active != target.is_active:
        target.is_active = payload.is_active
        if not target.is_active:
            target.token_version += 1
            db.execute(
                update(UserSession)
                .where(
                    UserSession.user_id == target.id,
                    UserSession.org_id == admin.org_id,
                    UserSession.revoked_at.is_(None),
                )
                .values(revoked_at=now)
                .execution_options(synchronize_session=False)
            )
            invalidate_outstanding_otps(
                db,
                user_id=target.id,
                org_id=admin.org_id,
                now=now,
            )
            record_audit_log(
                db,
                org_id=admin.org_id,
                actor_user_id=admin.id,
                action="team.member_deactivated",
                entity_type="user",
                entity_id=target.id,
                metadata={"is_active": False},
            )
        else:
            record_audit_log(
                db,
                org_id=admin.org_id,
                actor_user_id=admin.id,
                action="team.member_reactivated",
                entity_type="user",
                entity_id=target.id,
                metadata={"is_active": True},
            )

    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    db.refresh(target)
    return target


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_user(
    user_id: uuid.UUID,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> Response:
    if user_id == admin.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You cannot remove your own account.",
        )

    target = db.scalar(
        select(User)
        .where(User.id == user_id, User.org_id == admin.org_id)
        .with_for_update()
    )
    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not found",
        )

    if (
        target.role == "admin"
        and target.is_active
        and _count_active_admins_locked(db, admin.org_id) <= 1
    ):
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot remove the last active administrator.",
        )

    record_audit_log(
        db,
        org_id=admin.org_id,
        actor_user_id=admin.id,
        action="team.member_removed",
        entity_type="user",
        entity_id=target.id,
        metadata={"role": target.role},
    )
    try:
        db.delete(target)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/invitations",
    response_model=TeamInvitationRead,
    status_code=status.HTTP_201_CREATED,
)
def create_invitation(
    payload: TeamInvitationCreate,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> TeamInvitation:
    enforce_auth_rate_limits(
        db,
        request=request,
        user_id=str(admin.id),
        user_rules=_INVITE_CREATE_IP_RULES,
        ip_rules=_INVITE_CREATE_IP_RULES,
    )

    existing_user = db.scalar(select(User.id).where(User.email == payload.email))
    if existing_user is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    existing_invite = db.scalar(
        select(TeamInvitation.id).where(
            TeamInvitation.org_id == admin.org_id,
            TeamInvitation.email == payload.email,
            TeamInvitation.accepted_at.is_(None),
            TeamInvitation.rejected_at.is_(None),
            TeamInvitation.revoked_at.is_(None),
        )
    )
    if existing_invite is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A pending invitation already exists for this email.",
        )

    now = datetime.now(timezone.utc)
    raw_token = secrets.token_urlsafe(32)
    invitation = TeamInvitation(
        org_id=admin.org_id,
        email=payload.email,
        first_name=payload.first_name,
        role=payload.role,
        token_hash=_hash_invitation_token(raw_token),
        invited_by_user_id=admin.id,
        expires_at=now + timedelta(days=INVITATION_EXPIRE_DAYS),
        created_at=now,
    )
    db.add(invitation)
    try:
        db.flush()
        org_name = (
            db.scalar(
                select(Organization.name).where(Organization.id == admin.org_id)
            )
            or "your organization"
        )
        record_audit_log(
            db,
            org_id=admin.org_id,
            actor_user_id=admin.id,
            action="team.invitation_created",
            entity_type="team_invitation",
            entity_id=invitation.id,
            metadata={"role": invitation.role},
        )
        send_team_invitation_email(
            to_email=invitation.email,
            token=raw_token,
            organization_name=org_name,
            role=invitation.role,
            expires_days=INVITATION_EXPIRE_DAYS,
        )
        db.commit()
    except EmailDeliveryError:
        db.rollback()
        raise
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A pending invitation already exists for this email.",
        ) from exc
    db.refresh(invitation)
    return invitation


@router.get("/invitations", response_model=TeamInvitationListResponse)
def list_invitations(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> TeamInvitationListResponse:
    filters = [TeamInvitation.org_id == admin.org_id]
    total = int(
        db.scalar(select(func.count(TeamInvitation.id)).where(*filters)) or 0
    )
    rows = list(
        db.scalars(
            select(TeamInvitation)
            .where(*filters)
            .order_by(TeamInvitation.created_at.desc(), TeamInvitation.id.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    )
    total_pages = math.ceil(total / page_size) if total else 0
    return TeamInvitationListResponse(
        items=[TeamInvitationRead.model_validate(row) for row in rows],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
        has_next=page < total_pages,
        has_previous=page > 1,
    )


@router.delete(
    "/invitations/{invitation_id}", status_code=status.HTTP_204_NO_CONTENT
)
def revoke_invitation(
    invitation_id: uuid.UUID,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> Response:
    invitation = db.scalar(
        select(TeamInvitation)
        .where(
            TeamInvitation.id == invitation_id,
            TeamInvitation.org_id == admin.org_id,
        )
        .with_for_update()
    )
    if invitation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invitation not found",
        )
    if (
        invitation.accepted_at is not None
        or invitation.rejected_at is not None
        or invitation.revoked_at is not None
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Invitation is no longer active.",
        )
    invitation.revoked_at = datetime.now(timezone.utc)
    record_audit_log(
        db,
        org_id=admin.org_id,
        actor_user_id=admin.id,
        action="team.invitation_revoked",
        entity_type="team_invitation",
        entity_id=invitation.id,
        metadata={"role": invitation.role},
    )
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _get_active_invitation_by_token(
    db: Session, raw_token: str, now: datetime
) -> TeamInvitation:
    token_hash = _hash_invitation_token(raw_token)
    invitation = db.scalar(
        select(TeamInvitation)
        .where(TeamInvitation.token_hash == token_hash)
        .with_for_update()
    )
    invalid_error = HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Invalid, expired, or already used invitation.",
    )
    if invitation is None:
        raise invalid_error
    if (
        invitation.accepted_at is not None
        or invitation.rejected_at is not None
        or invitation.revoked_at is not None
        or invitation.expires_at <= now
    ):
        raise invalid_error
    return invitation


@router.post("/invitations/accept", response_model=UserRead)
def accept_invitation(
    payload: TeamInvitationAcceptRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> User:
    enforce_auth_rate_limits(
        db,
        request=request,
        ip_rules=_INVITE_ACTION_IP_RULES,
    )
    now = datetime.now(timezone.utc)
    invitation = _get_active_invitation_by_token(db, payload.token, now)
    existing_user = db.scalar(
        select(User.id).where(User.email == invitation.email)
    )
    if existing_user is not None:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    user = User(
        org_id=invitation.org_id,
        email=invitation.email,
        first_name=payload.first_name or invitation.first_name,
        password_hash=hash_password(payload.password),
        role=invitation.role,
        is_active=True,
        email_verified_at=now,
    )
    db.add(user)
    try:
        db.flush()
        invitation.accepted_at = now
        record_audit_log(
            db,
            org_id=invitation.org_id,
            actor_user_id=user.id,
            action="team.invitation_accepted",
            entity_type="team_invitation",
            entity_id=invitation.id,
            metadata={"role": invitation.role},
        )
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        ) from exc
    db.refresh(user)
    return user


@router.post("/invitations/reject", response_model=MessageResponse)
def reject_invitation(
    payload: TeamInvitationRejectRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> MessageResponse:
    enforce_auth_rate_limits(
        db,
        request=request,
        ip_rules=_INVITE_ACTION_IP_RULES,
    )
    now = datetime.now(timezone.utc)
    invitation = _get_active_invitation_by_token(db, payload.token, now)
    invitation.rejected_at = now
    record_audit_log(
        db,
        org_id=invitation.org_id,
        actor_user_id=None,
        action="team.invitation_rejected",
        entity_type="team_invitation",
        entity_id=invitation.id,
        metadata={"role": invitation.role},
    )
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    return MessageResponse(message="Invitation declined.")
