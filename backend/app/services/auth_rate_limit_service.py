from __future__ import annotations

import hashlib
import hmac
import ipaddress
import math
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from fastapi import Request
from sqlalchemy import delete, select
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


def _is_trusted_proxy(
    host: str, trusted_proxies: tuple[str, ...] | list[str]
) -> bool:
    if not trusted_proxies:
        return False
    try:
        peer_ip = ipaddress.ip_address(host.strip())
    except ValueError:
        return False
    for entry in trusted_proxies:
        try:
            if peer_ip in ipaddress.ip_network(entry, strict=False):
                return True
        except ValueError:
            continue
    return False


def extract_client_ip(
    request: Request, trusted_proxies: tuple[str, ...] | list[str] = ()
) -> str:
    """Resolve client IP without trusting X-Forwarded-For from untrusted peers."""
    direct_host = (
        request.client.host.strip()
        if request.client is not None and request.client.host
        else ""
    )
    if not direct_host:
        return "unknown"
    if not _is_trusted_proxy(direct_host, trusted_proxies):
        return direct_host

    forwarded = request.headers.get("x-forwarded-for", "")
    if not forwarded:
        return direct_host
    # Walk right-to-left skipping known proxy hops so spoofed left entries are ignored.
    hops = [part.strip() for part in forwarded.split(",") if part.strip()]
    for hop in reversed(hops):
        try:
            parsed = ipaddress.ip_address(hop)
        except ValueError:
            return direct_host
        if not _is_trusted_proxy(str(parsed), trusted_proxies):
            return str(parsed)
    return direct_host


def enforce_rate_limit_checks(
    db: Session,
    *,
    checks: list[tuple[str, tuple[RateLimitRule, ...]]],
    now: datetime | None = None,
) -> None:
    """Atomically enforce multiple rate-limit buckets in deterministic key order."""
    timestamp = now if now is not None else utcnow()
    buckets: dict[str, RateLimitRule] = {}
    for identifier, rules in checks:
        for rule in rules:
            buckets[rate_limit_key(rule.scope, identifier)] = rule
    if not buckets:
        return
    try:
        for key in sorted(buckets):
            rule = buckets[key]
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


def enforce_rate_limits(
    db: Session,
    *,
    identifier: str,
    rules: tuple[RateLimitRule, ...],
    now: datetime | None = None,
) -> None:
    enforce_rate_limit_checks(db, checks=[(identifier, rules)], now=now)


def enforce_auth_rate_limits(
    db: Session,
    *,
    request: Request,
    email: str | None = None,
    email_rules: tuple[RateLimitRule, ...] = (),
    user_id: str | None = None,
    user_rules: tuple[RateLimitRule, ...] = (),
    ip_rules: tuple[RateLimitRule, ...] = (),
    now: datetime | None = None,
) -> None:
    checks: list[tuple[str, tuple[RateLimitRule, ...]]] = []
    if email is not None and email_rules:
        checks.append((email, email_rules))
    if user_id is not None and user_rules:
        checks.append((user_id, user_rules))
    if ip_rules:
        settings = get_settings()
        client_ip = extract_client_ip(request, settings.trusted_proxies)
        checks.append((client_ip, ip_rules))
    enforce_rate_limit_checks(db, checks=checks, now=now)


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

LOGIN_IP_RULES: tuple[RateLimitRule, ...] = (
    RateLimitRule(
        scope="login_ip",
        limit=30,
        window_seconds=900,
        detail="Too many sign-in attempts. Please try again later.",
    ),
)

REGISTER_IP_RULES: tuple[RateLimitRule, ...] = (
    RateLimitRule(
        scope="register_ip",
        limit=10,
        window_seconds=3600,
        detail="Too many registration attempts. Please try again later.",
    ),
)

VERIFY_EMAIL_IP_RULES: tuple[RateLimitRule, ...] = (
    RateLimitRule(
        scope="verify_email_ip",
        limit=30,
        window_seconds=900,
        detail="Too many verification attempts. Please try again later.",
    ),
)

RESEND_VERIFICATION_IP_RULES: tuple[RateLimitRule, ...] = (
    RateLimitRule(
        scope="resend_verification_ip",
        limit=15,
        window_seconds=3600,
        detail="Too many verification requests. Please try again later.",
    ),
)

FORGOT_PASSWORD_IP_RULES: tuple[RateLimitRule, ...] = (
    RateLimitRule(
        scope="forgot_password_ip",
        limit=15,
        window_seconds=3600,
        detail="Too many password reset requests. Please try again later.",
    ),
)

RESET_PASSWORD_IP_RULES: tuple[RateLimitRule, ...] = (
    RateLimitRule(
        scope="reset_password_ip",
        limit=30,
        window_seconds=900,
        detail="Too many password reset attempts. Please try again later.",
    ),
)

CHANGE_PASSWORD_RULES: tuple[RateLimitRule, ...] = (
    RateLimitRule(
        scope="change_password",
        limit=10,
        window_seconds=900,
        detail="Too many password change attempts. Please try again later.",
    ),
)

CHANGE_PASSWORD_IP_RULES: tuple[RateLimitRule, ...] = (
    RateLimitRule(
        scope="change_password_ip",
        limit=30,
        window_seconds=900,
        detail="Too many password change attempts. Please try again later.",
    ),
)

_CLEANUP_SAFETY_BUFFER_SECONDS = 60


def max_rate_limit_window_seconds() -> int:
    all_rules = (
        *RESEND_VERIFICATION_RULES,
        *VERIFY_EMAIL_RULES,
        *FORGOT_PASSWORD_RULES,
        *RESET_PASSWORD_RULES,
        *LOGIN_RULES,
        *LOGIN_IP_RULES,
        *REGISTER_IP_RULES,
        *VERIFY_EMAIL_IP_RULES,
        *RESEND_VERIFICATION_IP_RULES,
        *FORGOT_PASSWORD_IP_RULES,
        *RESET_PASSWORD_IP_RULES,
        *CHANGE_PASSWORD_RULES,
        *CHANGE_PASSWORD_IP_RULES,
    )
    return max(rule.window_seconds for rule in all_rules)


def cleanup_expired_rate_limits(
    db: Session,
    *,
    now: datetime | None = None,
    max_window_seconds: int | None = None,
) -> int:
    """Delete only expired rate-limit buckets strictly older than the longest active window."""
    timestamp = now if now is not None else utcnow()
    window = (
        max_window_seconds
        if max_window_seconds is not None
        else max_rate_limit_window_seconds()
    )
    if window < 1:
        raise ValueError("max_window_seconds must be at least 1")
    cutoff = timestamp - timedelta(seconds=window + _CLEANUP_SAFETY_BUFFER_SECONDS)
    try:
        result = db.execute(
            delete(AuthRateLimit).where(AuthRateLimit.window_start < cutoff)
        )
        db.commit()
        return int(result.rowcount or 0)
    except Exception:
        db.rollback()
        raise
