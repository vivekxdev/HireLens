from __future__ import annotations

import uuid
from datetime import datetime, timedelta

from sqlalchemy import update
from sqlalchemy.orm import Session

from app.core.security import (
    OTP_EXPIRE_MINUTES,
    generate_otp_code,
    hash_otp_code,
)
from app.models import AuthOtp, User
from app.services.auth_rate_limit_service import utcnow

EMAIL_VERIFICATION_PURPOSE = "email_verification"
PASSWORD_RESET_PURPOSE = "password_reset"


def invalidate_active_otps(
    db: Session,
    *,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    purpose: str,
    now: datetime,
) -> None:
    db.execute(
        update(AuthOtp)
        .where(
            AuthOtp.user_id == user_id,
            AuthOtp.org_id == org_id,
            AuthOtp.purpose == purpose,
            AuthOtp.consumed_at.is_(None),
            AuthOtp.invalidated_at.is_(None),
        )
        .values(invalidated_at=now)
        .execution_options(synchronize_session=False)
    )


def invalidate_outstanding_otps(
    db: Session,
    *,
    user_id: uuid.UUID,
    org_id: uuid.UUID,
    now: datetime,
    exclude_otp_id: uuid.UUID | None = None,
) -> None:
    statement = update(AuthOtp).where(
        AuthOtp.user_id == user_id,
        AuthOtp.org_id == org_id,
        AuthOtp.consumed_at.is_(None),
        AuthOtp.invalidated_at.is_(None),
    )
    if exclude_otp_id is not None:
        statement = statement.where(AuthOtp.id != exclude_otp_id)
    db.execute(
        statement.values(invalidated_at=now).execution_options(
            synchronize_session=False
        )
    )


def _create_otp(
    db: Session,
    *,
    user: User,
    purpose: str,
    now: datetime | None = None,
) -> tuple[AuthOtp, str]:
    timestamp = now if now is not None else utcnow()
    invalidate_active_otps(
        db,
        user_id=user.id,
        org_id=user.org_id,
        purpose=purpose,
        now=timestamp,
    )
    code = generate_otp_code()
    otp = AuthOtp(
        org_id=user.org_id,
        user_id=user.id,
        purpose=purpose,
        code_hash=hash_otp_code(code, purpose),
        attempt_count=0,
        expires_at=timestamp + timedelta(minutes=OTP_EXPIRE_MINUTES),
        created_at=timestamp,
    )
    db.add(otp)
    db.flush()
    return otp, code


def create_verification_otp(
    db: Session,
    *,
    user: User,
    now: datetime | None = None,
) -> tuple[AuthOtp, str]:
    return _create_otp(
        db,
        user=user,
        purpose=EMAIL_VERIFICATION_PURPOSE,
        now=now,
    )


def create_password_reset_otp(
    db: Session,
    *,
    user: User,
    now: datetime | None = None,
) -> tuple[AuthOtp, str]:
    return _create_otp(
        db,
        user=user,
        purpose=PASSWORD_RESET_PURPOSE,
        now=now,
    )
