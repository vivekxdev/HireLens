from __future__ import annotations

from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select

from auth_helpers import (
    latest_verification_code,
    register_and_verify,
    request_password_reset,
)
from app.models import AuthRateLimit, UserSession
from app.services.auth_rate_limit_service import rate_limit_key
from app.services.email_service import clear_captured_emails, get_captured_emails

PASSWORD = "correct-horse-battery"


def _register_unverified(client, email: str = "admin@acme.example.com"):
    response = client.post(
        "/auth/register",
        json={
            "email": email,
            "password": PASSWORD,
            "organization_name": "Acme",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def _expire_rate_limit(
    db_session, *, scope: str, email: str, window_seconds: int
) -> None:
    row = db_session.get(AuthRateLimit, rate_limit_key(scope, email))
    assert row is not None
    row.window_start = datetime.now(timezone.utc) - timedelta(
        seconds=window_seconds + 1
    )
    db_session.commit()


def test_login_rate_limit_returns_429_and_recovers_after_window(client, db_session):
    created = register_and_verify(client)
    email = created["email"]

    for _ in range(10):
        failed = client.post(
            "/auth/login",
            json={"email": email, "password": "wrong-password"},
        )
        assert failed.status_code == 401
        assert failed.json()["detail"] == "Invalid email or password"

    limited = client.post(
        "/auth/login",
        json={"email": email, "password": PASSWORD},
    )
    assert limited.status_code == 429
    assert limited.json()["detail"] == (
        "Too many sign-in attempts. Please try again later."
    )
    assert 1 <= int(limited.headers["Retry-After"]) <= 900
    assert "access_token" not in limited.json()
    assert db_session.scalar(select(func.count()).select_from(UserSession)) == 0

    key = rate_limit_key("login", email)
    row = db_session.get(AuthRateLimit, key)
    assert row is not None
    assert row.count == 10
    assert key.startswith("login:")
    assert email not in key

    _expire_rate_limit(
        db_session, scope="login", email=email, window_seconds=900
    )
    success = client.post(
        "/auth/login",
        json={"email": email, "password": PASSWORD},
    )
    assert success.status_code == 200, success.text


def test_verify_email_rate_limit_returns_429_after_ten_attempts(client, db_session):
    created = _register_unverified(client)
    email = created["email"]
    code = latest_verification_code(email)
    wrong = f"{(int(code) + 1) % 1_000_000:06d}"

    for _ in range(10):
        response = client.post(
            "/auth/verify-email",
            json={"email": email, "code": wrong},
        )
        assert response.status_code == 400

    limited = client.post(
        "/auth/verify-email",
        json={"email": email, "code": code},
    )
    assert limited.status_code == 429
    assert limited.json()["detail"] == (
        "Too many verification attempts. Please try again later."
    )
    assert 1 <= int(limited.headers["Retry-After"]) <= 900

    key = rate_limit_key("verify_email", email)
    row = db_session.get(AuthRateLimit, key)
    assert row is not None
    assert row.count == 10
    assert key.startswith("verify_email:")
    assert email not in key


def test_resend_hourly_limit_blocks_after_five_emails(client, db_session):
    created = _register_unverified(client)
    email = created["email"]
    clear_captured_emails()

    for expected_count in range(1, 5):
        _expire_rate_limit(
            db_session,
            scope="verification_email_cooldown",
            email=email,
            window_seconds=60,
        )
        response = client.post(
            "/auth/resend-verification",
            json={"email": email},
        )
        assert response.status_code == 202, response.text
        assert len(get_captured_emails()) == expected_count

    _expire_rate_limit(
        db_session,
        scope="verification_email_cooldown",
        email=email,
        window_seconds=60,
    )
    limited = client.post(
        "/auth/resend-verification",
        json={"email": email},
    )
    assert limited.status_code == 429
    assert limited.json()["detail"] == (
        "Too many verification emails requested. Please try again later."
    )
    assert 1 <= int(limited.headers["Retry-After"]) <= 3600
    assert len(get_captured_emails()) == 4

    hourly_key = rate_limit_key("verification_email_hourly", email)
    hourly_row = db_session.get(AuthRateLimit, hourly_key)
    assert hourly_row is not None
    assert hourly_row.count == 5
    assert email not in hourly_key


def test_forgot_password_cooldown_and_hourly_limit(client, db_session):
    created = register_and_verify(client)
    email = created["email"]
    clear_captured_emails()

    first = client.post("/auth/forgot-password", json={"email": email})
    assert first.status_code == 202, first.text
    assert len(get_captured_emails()) == 1

    cooldown = client.post("/auth/forgot-password", json={"email": email})
    assert cooldown.status_code == 429
    assert cooldown.json()["detail"] == (
        "Please wait before requesting another password reset code."
    )
    assert 1 <= int(cooldown.headers["Retry-After"]) <= 60
    assert len(get_captured_emails()) == 1

    for expected_count in range(2, 6):
        _expire_rate_limit(
            db_session,
            scope="password_reset_email_cooldown",
            email=email,
            window_seconds=60,
        )
        response = client.post("/auth/forgot-password", json={"email": email})
        assert response.status_code == 202, response.text
        assert len(get_captured_emails()) == expected_count

    _expire_rate_limit(
        db_session,
        scope="password_reset_email_cooldown",
        email=email,
        window_seconds=60,
    )
    limited = client.post("/auth/forgot-password", json={"email": email})
    assert limited.status_code == 429
    assert limited.json()["detail"] == (
        "Too many password reset emails requested. Please try again later."
    )
    assert 1 <= int(limited.headers["Retry-After"]) <= 3600
    assert len(get_captured_emails()) == 5

    hourly_key = rate_limit_key("password_reset_email_hourly", email)
    hourly_row = db_session.get(AuthRateLimit, hourly_key)
    assert hourly_row is not None
    assert hourly_row.count == 5
    assert hourly_key.startswith("password_reset_email_hourly:")
    assert email not in hourly_key

    unknown_email = "missing@acme.example.com"
    unknown_first = client.post(
        "/auth/forgot-password", json={"email": unknown_email}
    )
    unknown_second = client.post(
        "/auth/forgot-password", json={"email": unknown_email}
    )
    assert unknown_first.status_code == 202
    assert unknown_second.status_code == 429
    assert unknown_second.json()["detail"] == (
        "Please wait before requesting another password reset code."
    )
    assert len(get_captured_emails()) == 5


def test_reset_password_rate_limit_returns_429_after_ten_attempts(
    client, db_session
):
    created = register_and_verify(client)
    email = created["email"]
    clear_captured_emails()
    code = request_password_reset(client, email)
    wrong = f"{(int(code) + 1) % 1_000_000:06d}"

    for _ in range(10):
        failed = client.post(
            "/auth/reset-password",
            json={"email": email, "code": wrong, "new_password": PASSWORD + "-new"},
        )
        assert failed.status_code == 400
        assert failed.json()["detail"] == "Invalid or expired reset code."

    limited = client.post(
        "/auth/reset-password",
        json={"email": email, "code": code, "new_password": PASSWORD + "-new"},
    )
    assert limited.status_code == 429
    assert limited.json()["detail"] == (
        "Too many password reset attempts. Please try again later."
    )
    assert 1 <= int(limited.headers["Retry-After"]) <= 900

    key = rate_limit_key("reset_password", email)
    row = db_session.get(AuthRateLimit, key)
    assert row is not None
    assert row.count == 10
    assert key.startswith("reset_password:")
    assert email not in key

    old_password_login = client.post(
        "/auth/login",
        json={"email": email, "password": PASSWORD},
    )
    assert old_password_login.status_code == 200, old_password_login.text
