from __future__ import annotations

import hashlib
import hmac
import math
from dataclasses import dataclass
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import AuthRateLimit


@dataclass(frozen=True)
class RateLimitRule:
    scope: str
    limit: int
    window_seconds: int
    detail: str


class RateLimitExceededError(Exception):
    def __init__(self, *, retry_after_seconds: int, detail: str) -> None:
        super().__init__(detail)
        self.retry_after_seconds = retry_after_seconds
        self.detail = detail


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def rate_limit_key(scope: str, identifier: str) -> str:
    settings = get_settings()
    normalized = f"{scope}:{identifier.strip().lower()}"
    digest = hmac.new(
        settings.jwt_secret.encode(),
        normalized.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return f"{scope}:{digest}"[:255]


def enforce_rate_limits(
    db: Session,
    *,
    identifier: str,
    rules: tuple[RateLimitRule, ...],
    now: datetime | None = None,
) -> None:
    timestamp = now if now is not None else utcnow()
    try:
        for rule in rules:
            key = rate_limit_key(rule.scope, identifier)
            db.execute(
                pg_insert(AuthRateLimit)
                .values(
                    key=key,
                    count=0,
                    window_start=timestamp,
                    updated_at=timestamp,
                )
                .on_conflict_do_nothing(index_elements=[AuthRateLimit.key])
            )
            row = db.scalar(
                select(AuthRateLimit)
                .where(AuthRateLimit.key == key)
                .with_for_update()
            )
            if row is None:
                raise RuntimeError("Failed to reserve rate limit bucket")
            window_end = row.window_start.timestamp() + rule.window_seconds
            if timestamp.timestamp() >= window_end:
                row.count = 0
                row.window_start = timestamp
            if row.count >= rule.limit:
                retry_after = max(1, math.ceil(window_end - timestamp.timestamp()))
                db.rollback()
                raise RateLimitExceededError(
                    retry_after_seconds=retry_after,
                    detail=rule.detail,
                )
            row.count += 1
            row.updated_at = timestamp
            db.flush()
        db.commit()
    except RateLimitExceededError:
        raise
    except Exception:
        db.rollback()
        raise


RESEND_VERIFICATION_RULES: tuple[RateLimitRule, ...] = (
    RateLimitRule(
        scope="verification_email_cooldown",
        limit=1,
        window_seconds=60,
        detail="Please wait before requesting another verification code.",
    ),
    RateLimitRule(
        scope="verification_email_hourly",
        limit=5,
        window_seconds=3600,
        detail="Too many verification emails requested. Please try again later.",
    ),
)

VERIFY_EMAIL_RULES: tuple[RateLimitRule, ...] = (
    RateLimitRule(
        scope="verify_email",
        limit=10,
        window_seconds=900,
        detail="Too many verification attempts. Please try again later.",
    ),
)

FORGOT_PASSWORD_RULES: tuple[RateLimitRule, ...] = (
    RateLimitRule(
        scope="password_reset_email_cooldown",
        limit=1,
        window_seconds=60,
        detail="Please wait before requesting another password reset code.",
    ),
    RateLimitRule(
        scope="password_reset_email_hourly",
        limit=5,
        window_seconds=3600,
        detail="Too many password reset emails requested. Please try again later.",
    ),
)

RESET_PASSWORD_RULES: tuple[RateLimitRule, ...] = (
    RateLimitRule(
        scope="reset_password",
        limit=10,
        window_seconds=900,
        detail="Too many password reset attempts. Please try again later.",
    ),
)

LOGIN_RULES: tuple[RateLimitRule, ...] = (
    RateLimitRule(
        scope="login",
        limit=10,
        window_seconds=900,
        detail="Too many sign-in attempts. Please try again later.",
    ),
)
