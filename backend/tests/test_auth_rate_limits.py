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
    assert response.status_code == 202, response.text
    from auth_helpers import fetch_user_dict

    return fetch_user_dict(client, email)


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


def test_extract_client_ip_only_trusts_configured_proxies():
    from starlette.requests import Request

    from app.services.auth_rate_limit_service import extract_client_ip

    def _make_request(peer_host: str, xff: str | None = None) -> Request:
        headers = []
        if xff is not None:
            headers.append((b"x-forwarded-for", xff.encode("latin-1")))
        return Request(
            {
                "type": "http",
                "method": "POST",
                "path": "/auth/login",
                "headers": headers,
                "client": (peer_host, 12345),
            }
        )

    assert (
        extract_client_ip(_make_request("203.0.113.5", "198.51.100.99"), [])
        == "203.0.113.5"
    )
    assert (
        extract_client_ip(
            _make_request("203.0.113.5", "198.51.100.99"), ["10.0.0.0/8"]
        )
        == "203.0.113.5"
    )
    assert (
        extract_client_ip(
            _make_request("10.0.0.2", "1.2.3.4, 203.0.113.9, 10.0.0.3"),
            ["10.0.0.0/8"],
        )
        == "203.0.113.9"
    )
    assert (
        extract_client_ip(
            _make_request("10.0.0.2", "not-an-ip"), ["10.0.0.0/8"]
        )
        == "10.0.0.2"
    )


def test_login_ip_rate_limit_blocks_rotating_emails(client, db_session):
    for idx in range(30):
        resp = client.post(
            "/auth/login",
            json={"email": f"user{idx}@acme.example.com", "password": "wrong-password"},
        )
        assert resp.status_code == 401

    limited = client.post(
        "/auth/login",
        json={"email": "fresh@acme.example.com", "password": "wrong-password"},
    )
    assert limited.status_code == 429
    assert 1 <= int(limited.headers["Retry-After"]) <= 900
    ip_key = rate_limit_key("login_ip", "testclient")
    row = db_session.get(AuthRateLimit, ip_key)
    assert row is not None
    assert row.count == 30
    assert "testclient" not in ip_key


def test_register_rate_limits_before_duplicate_check(client):
    created = _register_unverified(client, email="victim@acme.example.com")
    # Immediate duplicate hits cooldown/rate limit (429) instead of unthrottled 409 oracle.
    second = client.post(
        "/auth/register",
        json={
            "email": created["email"],
            "password": PASSWORD,
            "organization_name": "Other Org",
        },
    )
    assert second.status_code == 429


def test_resend_verification_masks_delivery_failure(client, db_session, monkeypatch):
    from app.services.email_service import EmailDeliveryError

    created = _register_unverified(client, email="unverified@acme.example.com")
    email = created["email"]

    def _fail_send(**_kwargs):
        raise EmailDeliveryError("simulated smtp outage")

    monkeypatch.setattr(
        "app.api.routes.auth.send_verification_email", _fail_send
    )
    _expire_rate_limit(
        db_session,
        scope="verification_email_cooldown",
        email=email,
        window_seconds=60,
    )

    existing = client.post(
        "/auth/resend-verification",
        json={"email": email},
    )
    unknown = client.post(
        "/auth/resend-verification",
        json={"email": "missing@acme.example.com"},
    )
    assert existing.status_code == 202
    assert unknown.status_code == 202
    assert existing.json() == unknown.json() == {
        "message": "If that email address requires verification, a new code has been sent."
    }


def test_change_password_rate_limit_returns_429(client, db_session):
    created = register_and_verify(client)
    login = client.post(
        "/auth/login",
        json={"email": created["email"], "password": PASSWORD},
    )
    token = login.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    for _ in range(10):
        resp = client.post(
            "/auth/change-password",
            headers=headers,
            json={"current_password": "wrong-password", "new_password": PASSWORD + "-new"},
        )
        assert resp.status_code == 400

    limited = client.post(
        "/auth/change-password",
        headers=headers,
        json={"current_password": PASSWORD, "new_password": PASSWORD + "-new"},
    )
    assert limited.status_code == 429
    assert 1 <= int(limited.headers["Retry-After"]) <= 900
    assert db_session.get(AuthRateLimit, rate_limit_key("change_password", created["id"])) is not None


def test_cleanup_expired_rate_limits_removes_only_expired_buckets(db_session):
    from app.services.auth_rate_limit_service import (
        cleanup_expired_rate_limits,
        max_rate_limit_window_seconds,
    )

    now = datetime.now(timezone.utc)
    max_window = max_rate_limit_window_seconds()
    active_key = rate_limit_key("login", "active@acme.example.com")
    border_key = rate_limit_key("login", "border@acme.example.com")
    expired_key = rate_limit_key("login", "expired@acme.example.com")

    db_session.add_all(
        [
            AuthRateLimit(
                key=active_key,
                count=3,
                window_start=now - timedelta(seconds=60),
                updated_at=now,
            ),
            AuthRateLimit(
                key=border_key,
                count=5,
                window_start=now - timedelta(seconds=max_window + 30),
                updated_at=now,
            ),
            AuthRateLimit(
                key=expired_key,
                count=10,
                window_start=now - timedelta(seconds=max_window + 120),
                updated_at=now,
            ),
        ]
    )
    db_session.commit()

    deleted = cleanup_expired_rate_limits(db_session, now=now)
    assert deleted == 1
    assert db_session.get(AuthRateLimit, active_key) is not None
    assert db_session.get(AuthRateLimit, border_key) is not None
    assert db_session.get(AuthRateLimit, expired_key) is None
