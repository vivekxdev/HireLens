from __future__ import annotations

import logging
from datetime import timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.deps import CurrentAuth, get_current_auth, get_current_user
from app.core.config import get_settings
from app.core.security import (
    OTP_EXPIRE_MINUTES,
    OTP_MAX_ATTEMPTS,
    create_access_token,
    hash_password,
    verify_dummy_password,
    verify_otp_code,
    verify_password,
)
from app.db.session import get_db
from app.models import AuthOtp, Organization, User, UserSession
from app.schemas.auth import (
    AccountRead,
    ChangePasswordRequest,
    ChangePasswordResponse,
    ForgotPasswordRequest,
    LoginRequest,
    MessageResponse,
    OrganizationSummary,
    RegisterRequest,
    ResendVerificationRequest,
    ResetPasswordRequest,
    TokenResponse,
    UpdateProfileRequest,
    UserSessionRead,
    VerifyEmailRequest,
)
from app.schemas.user import UserRead
from app.services.auth_otp_service import (
    EMAIL_VERIFICATION_PURPOSE,
    PASSWORD_RESET_PURPOSE,
    create_password_reset_otp,
    create_verification_otp,
    invalidate_outstanding_otps,
)
from app.services.auth_rate_limit_service import (
    CHANGE_PASSWORD_IP_RULES,
    CHANGE_PASSWORD_RULES,
    FORGOT_PASSWORD_IP_RULES,
    FORGOT_PASSWORD_RULES,
    LOGIN_IP_RULES,
    LOGIN_RULES,
    REGISTER_IP_RULES,
    RESEND_VERIFICATION_IP_RULES,
    RESEND_VERIFICATION_RULES,
    RESET_PASSWORD_IP_RULES,
    RESET_PASSWORD_RULES,
    VERIFY_EMAIL_IP_RULES,
    VERIFY_EMAIL_RULES,
    enforce_auth_rate_limits,
    utcnow,
)
from app.services.disposable_email import is_disposable_email
from app.services.email_service import (
    EmailDeliveryError,
    is_email_delivery_configured,
    send_password_reset_email,
    send_verification_email,
)

router = APIRouter(prefix="/auth", tags=["auth"])
logger = logging.getLogger(__name__)

_REGISTER_GENERIC_MESSAGE = (
    "Check your email for a verification code if this address is eligible to register."
)
_RESEND_GENERIC_MESSAGE = (
    "If that email address requires verification, a new code has been sent."
)
_INVALID_OTP_MESSAGE = "Invalid or expired verification code."
_UNVERIFIED_EMAIL_MESSAGE = (
    "Email address is not verified. Please verify your email before signing in."
)
_FORGOT_PASSWORD_GENERIC_MESSAGE = (
    "If an account exists for that email address, a password reset code has been sent."
)
_INVALID_RESET_OTP_MESSAGE = "Invalid or expired reset code."
_RESET_SUCCESS_MESSAGE = (
    "Password reset successfully. You can now sign in with your new password."
)


def _invalid_credentials() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid email or password",
        headers={"WWW-Authenticate": "Bearer"},
    )


@router.post(
    "/register",
    response_model=MessageResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def register(
    payload: RegisterRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> MessageResponse:
    settings = get_settings()
    if settings.disposable_email_check_enabled and is_disposable_email(
        str(payload.email),
        extra_domains=settings.extra_disposable_email_domains,
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=(
                "Disposable or temporary email addresses are not allowed. "
                "Please use a permanent work or personal email address."
            ),
        )

    if not is_email_delivery_configured(settings):
        raise EmailDeliveryError(
            "Email delivery is not configured. Configure RESEND_API_KEY and EMAIL_FROM_EMAIL (or SMTP settings)."
        )

    # Rate limit before checking whether the email already exists to throttle enumeration.
    enforce_auth_rate_limits(
        db,
        request=request,
        email=str(payload.email),
        email_rules=RESEND_VERIFICATION_RULES,
        ip_rules=REGISTER_IP_RULES,
    )

    existing_user_id = db.scalar(select(User.id).where(User.email == payload.email))
    if existing_user_id is not None:
        return MessageResponse(message=_REGISTER_GENERIC_MESSAGE)

    organization = Organization(name=payload.organization_name)
    db.add(organization)
    db.flush()
    user = User(
        org_id=organization.id,
        email=payload.email,
        first_name=payload.first_name,
        password_hash=hash_password(payload.password),
        role="admin",
    )
    db.add(user)
    try:
        db.flush()
        _, code = create_verification_otp(db, user=user)
    except IntegrityError:
        db.rollback()
        return MessageResponse(message=_REGISTER_GENERIC_MESSAGE)

    try:
        send_verification_email(
            to_email=user.email,
            code=code,
            expires_minutes=OTP_EXPIRE_MINUTES,
        )
    except EmailDeliveryError:
        db.rollback()
        logger.warning(
            "Verification email delivery failed during registration"
        )
        return MessageResponse(message=_REGISTER_GENERIC_MESSAGE)

    db.commit()
    return MessageResponse(message=_REGISTER_GENERIC_MESSAGE)


@router.post("/verify-email", response_model=MessageResponse)
def verify_email(
    payload: VerifyEmailRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> MessageResponse:
    enforce_auth_rate_limits(
        db,
        request=request,
        email=str(payload.email),
        email_rules=VERIFY_EMAIL_RULES,
        ip_rules=VERIFY_EMAIL_IP_RULES,
    )

    generic_error = HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail=_INVALID_OTP_MESSAGE,
    )
    user = db.scalar(select(User).where(User.email == payload.email))
    if user is None or user.email_verified_at is not None or not user.is_active:
        raise generic_error

    now = utcnow()
    otp = db.scalar(
        select(AuthOtp)
        .where(
            AuthOtp.user_id == user.id,
            AuthOtp.org_id == user.org_id,
            AuthOtp.purpose == EMAIL_VERIFICATION_PURPOSE,
            AuthOtp.consumed_at.is_(None),
            AuthOtp.invalidated_at.is_(None),
        )
        .order_by(AuthOtp.created_at.desc())
        .with_for_update()
    )
    if otp is None:
        raise generic_error
    if otp.expires_at <= now:
        otp.invalidated_at = now
        db.commit()
        raise generic_error
    if otp.attempt_count >= OTP_MAX_ATTEMPTS:
        otp.invalidated_at = now
        db.commit()
        raise generic_error

    if not verify_otp_code(payload.code, otp.code_hash, otp.purpose):
        otp.attempt_count += 1
        if otp.attempt_count >= OTP_MAX_ATTEMPTS:
            otp.invalidated_at = now
        db.commit()
        raise generic_error

    otp.consumed_at = now
    user.email_verified_at = now
    db.commit()
    return MessageResponse(message="Email verified successfully. You can now sign in.")


@router.post(
    "/resend-verification",
    response_model=MessageResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def resend_verification(
    payload: ResendVerificationRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> MessageResponse:
    enforce_auth_rate_limits(
        db,
        request=request,
        email=str(payload.email),
        email_rules=RESEND_VERIFICATION_RULES,
        ip_rules=RESEND_VERIFICATION_IP_RULES,
    )

    user = db.scalar(select(User).where(User.email == payload.email))
    if user is None or user.email_verified_at is not None or not user.is_active:
        return MessageResponse(message=_RESEND_GENERIC_MESSAGE)

    now = utcnow()
    _, code = create_verification_otp(db, user=user, now=now)
    try:
        send_verification_email(
            to_email=user.email,
            code=code,
            expires_minutes=OTP_EXPIRE_MINUTES,
        )
    except EmailDeliveryError:
        db.rollback()
        logger.warning(
            "Verification email delivery failed for requested account"
        )
        return MessageResponse(message=_RESEND_GENERIC_MESSAGE)

    db.commit()
    return MessageResponse(message=_RESEND_GENERIC_MESSAGE)


@router.post(
    "/forgot-password",
    response_model=MessageResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> MessageResponse:
    enforce_auth_rate_limits(
        db,
        request=request,
        email=str(payload.email),
        email_rules=FORGOT_PASSWORD_RULES,
        ip_rules=FORGOT_PASSWORD_IP_RULES,
    )

    user = db.scalar(select(User).where(User.email == payload.email))
    if user is None or user.email_verified_at is None or not user.is_active:
        return MessageResponse(message=_FORGOT_PASSWORD_GENERIC_MESSAGE)

    now = utcnow()
    _, code = create_password_reset_otp(db, user=user, now=now)
    try:
        send_password_reset_email(
            to_email=user.email,
            code=code,
            expires_minutes=OTP_EXPIRE_MINUTES,
        )
    except EmailDeliveryError:
        db.rollback()
        logger.warning(
            "Password reset email delivery failed for requested account"
        )
        return MessageResponse(message=_FORGOT_PASSWORD_GENERIC_MESSAGE)

    db.commit()
    return MessageResponse(message=_FORGOT_PASSWORD_GENERIC_MESSAGE)


@router.post("/reset-password", response_model=MessageResponse)
def reset_password(
    payload: ResetPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> MessageResponse:
    enforce_auth_rate_limits(
        db,
        request=request,
        email=str(payload.email),
        email_rules=RESET_PASSWORD_RULES,
        ip_rules=RESET_PASSWORD_IP_RULES,
    )

    generic_error = HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail=_INVALID_RESET_OTP_MESSAGE,
    )
    user = db.scalar(select(User).where(User.email == payload.email))
    if user is None or user.email_verified_at is None or not user.is_active:
        raise generic_error

    now = utcnow()
    otp = db.scalar(
        select(AuthOtp)
        .where(
            AuthOtp.user_id == user.id,
            AuthOtp.org_id == user.org_id,
            AuthOtp.purpose == PASSWORD_RESET_PURPOSE,
            AuthOtp.consumed_at.is_(None),
            AuthOtp.invalidated_at.is_(None),
        )
        .order_by(AuthOtp.created_at.desc())
        .with_for_update()
    )
    if otp is None:
        raise generic_error
    if otp.expires_at <= now:
        otp.invalidated_at = now
        db.commit()
        raise generic_error
    if otp.attempt_count >= OTP_MAX_ATTEMPTS:
        otp.invalidated_at = now
        db.commit()
        raise generic_error

    if not verify_otp_code(payload.code, otp.code_hash, otp.purpose):
        otp.attempt_count += 1
        if otp.attempt_count >= OTP_MAX_ATTEMPTS:
            otp.invalidated_at = now
        db.commit()
        raise generic_error

    otp.consumed_at = now
    user.password_hash = hash_password(payload.new_password)
    user.token_version += 1
    db.execute(
        update(UserSession)
        .where(
            UserSession.user_id == user.id,
            UserSession.org_id == user.org_id,
            UserSession.revoked_at.is_(None),
        )
        .values(revoked_at=now)
        .execution_options(synchronize_session=False)
    )
    invalidate_outstanding_otps(
        db,
        user_id=user.id,
        org_id=user.org_id,
        now=now,
        exclude_otp_id=otp.id,
    )
    db.commit()
    return MessageResponse(message=_RESET_SUCCESS_MESSAGE)


@router.post("/login", response_model=TokenResponse)
def login(
    payload: LoginRequest,
    request: Request,
    db: Session = Depends(get_db),
) -> TokenResponse:
    enforce_auth_rate_limits(
        db,
        request=request,
        email=str(payload.email),
        email_rules=LOGIN_RULES,
        ip_rules=LOGIN_IP_RULES,
    )

    user = db.scalar(select(User).where(User.email == payload.email))
    if user is None:
        verify_dummy_password(payload.password)
        raise _invalid_credentials()
    if not verify_password(payload.password, user.password_hash):
        raise _invalid_credentials()
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated. Please contact your organization administrator.",
        )
    if user.email_verified_at is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=_UNVERIFIED_EMAIL_MESSAGE,
        )

    settings = get_settings()
    now = utcnow()
    user_session = UserSession(
        org_id=user.org_id,
        user_id=user.id,
        expires_at=now + timedelta(days=settings.session_expire_days),
        last_used_at=now,
        created_at=now,
    )
    db.add(user_session)
    db.flush()
    access_token = create_access_token(
        user_id=user.id,
        org_id=user.org_id,
        role=user.role,
        token_version=user.token_version,
        session_id=user_session.id,
    )
    db.commit()
    return TokenResponse(access_token=access_token)


@router.get("/account", response_model=AccountRead)
def get_account(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AccountRead:
    organization = db.get(Organization, current_user.org_id)
    if organization is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Organization not found",
        )
    return AccountRead(
        id=current_user.id,
        email=current_user.email,
        first_name=current_user.first_name,
        role=current_user.role,
        org_id=current_user.org_id,
        organization=OrganizationSummary(
            id=organization.id,
            name=organization.name,
        ),
        email_verified=current_user.email_verified_at is not None,
        email_verified_at=current_user.email_verified_at,
        created_at=current_user.created_at,
    )


@router.get("/sessions", response_model=list[UserSessionRead])
def list_sessions(
    current_auth: CurrentAuth = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> list[UserSessionRead]:
    now = utcnow()
    sessions = db.scalars(
        select(UserSession)
        .where(
            UserSession.user_id == current_auth.user.id,
            UserSession.org_id == current_auth.user.org_id,
            UserSession.revoked_at.is_(None),
            UserSession.expires_at > now,
        )
        .order_by(UserSession.created_at.desc(), UserSession.id.desc())
    ).all()
    return [
        UserSessionRead(
            id=session.id,
            created_at=session.created_at,
            last_used_at=session.last_used_at,
            expires_at=session.expires_at,
            is_current=session.id == current_auth.session_id,
        )
        for session in sessions
    ]


@router.delete(
    "/sessions/{session_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def revoke_session(
    session_id: UUID,
    current_auth: CurrentAuth = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> Response:
    now = utcnow()
    result = db.execute(
        update(UserSession)
        .where(
            UserSession.id == session_id,
            UserSession.user_id == current_auth.user.id,
            UserSession.org_id == current_auth.user.org_id,
            UserSession.revoked_at.is_(None),
            UserSession.expires_at > now,
        )
        .values(revoked_at=now)
        .execution_options(synchronize_session=False)
    )
    if result.rowcount == 0:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Session not found",
        )
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/logout", response_model=MessageResponse)
def logout(
    current_auth: CurrentAuth = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> MessageResponse:
    if current_auth.session_id is not None:
        now = utcnow()
        db.execute(
            update(UserSession)
            .where(
                UserSession.id == current_auth.session_id,
                UserSession.user_id == current_auth.user.id,
                UserSession.org_id == current_auth.user.org_id,
                UserSession.revoked_at.is_(None),
            )
            .values(revoked_at=now)
            .execution_options(synchronize_session=False)
        )
        db.commit()
    return MessageResponse(message="Signed out successfully.")


@router.post("/logout-all", response_model=MessageResponse)
def logout_all(
    current_auth: CurrentAuth = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> MessageResponse:
    user = db.scalar(
        select(User)
        .where(
            User.id == current_auth.user.id,
            User.org_id == current_auth.user.org_id,
        )
        .with_for_update()
    )
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )

    now = utcnow()
    db.execute(
        update(UserSession)
        .where(
            UserSession.user_id == user.id,
            UserSession.org_id == user.org_id,
            UserSession.revoked_at.is_(None),
        )
        .values(revoked_at=now)
        .execution_options(synchronize_session=False)
    )
    user.token_version += 1
    db.commit()
    return MessageResponse(message="Signed out of all sessions.")


@router.post("/change-password", response_model=ChangePasswordResponse)
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    current_auth: CurrentAuth = Depends(get_current_auth),
    db: Session = Depends(get_db),
) -> ChangePasswordResponse:
    enforce_auth_rate_limits(
        db,
        request=request,
        user_id=str(current_auth.user.id),
        user_rules=CHANGE_PASSWORD_RULES,
        ip_rules=CHANGE_PASSWORD_IP_RULES,
    )

    user = db.scalar(
        select(User)
        .where(
            User.id == current_auth.user.id,
            User.org_id == current_auth.user.org_id,
        )
        .with_for_update()
    )
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )

    now = utcnow()
    user.password_hash = hash_password(payload.new_password)
    user.token_version += 1

    kept_session_id = current_auth.session_id
    if kept_session_id is not None:
        session = db.scalar(
            select(UserSession)
            .where(
                UserSession.id == kept_session_id,
                UserSession.user_id == user.id,
                UserSession.org_id == user.org_id,
                UserSession.revoked_at.is_(None),
                UserSession.expires_at > now,
            )
            .with_for_update()
        )
        if session is None:
            kept_session_id = None
        else:
            session.last_used_at = now
    else:
        session = None

    if kept_session_id is None:
        settings = get_settings()
        new_session = UserSession(
            org_id=user.org_id,
            user_id=user.id,
            expires_at=now + timedelta(days=settings.session_expire_days),
            last_used_at=now,
            created_at=now,
        )
        db.add(new_session)
        db.flush()
        kept_session_id = new_session.id

    db.execute(
        update(UserSession)
        .where(
            UserSession.user_id == user.id,
            UserSession.org_id == user.org_id,
            UserSession.revoked_at.is_(None),
            UserSession.id != kept_session_id,
        )
        .values(revoked_at=now)
        .execution_options(synchronize_session=False)
    )
    invalidate_outstanding_otps(
        db,
        user_id=user.id,
        org_id=user.org_id,
        now=now,
    )
    access_token = create_access_token(
        user_id=user.id,
        org_id=user.org_id,
        role=user.role,
        token_version=user.token_version,
        session_id=kept_session_id,
    )
    db.commit()
    return ChangePasswordResponse(
        message="Password changed successfully.",
        access_token=access_token,
    )


@router.patch("/profile", response_model=UserRead)
def update_profile(
    payload: UpdateProfileRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> User:
    user = db.scalar(
        select(User)
        .where(
            User.id == current_user.id,
            User.org_id == current_user.org_id,
        )
        .with_for_update()
    )
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )
    user.first_name = payload.first_name
    db.commit()
    db.refresh(user)
    return user


@router.get("/me", response_model=UserRead)
def me(current_user: User = Depends(get_current_user)) -> User:
    return current_user
