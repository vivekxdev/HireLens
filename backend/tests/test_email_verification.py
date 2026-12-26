from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select

from auth_helpers import latest_verification_code, register_and_verify
from app.core.security import OTP_EXPIRE_MINUTES
from app.models import AuthOtp, AuthRateLimit, User
from app.services.auth_rate_limit_service import rate_limit_key
from app.services.email_service import clear_captured_emails, get_captured_emails

PASSWORD = "correct-horse-battery"


def _register_unverified(
    client,
    *,
    email: str = "admin@acme.example.com",
    password: str = PASSWORD,
    organization_name: str = "Acme",
):
    response = client.post(
        "/auth/register",
        json={
            "email": email,
            "password": password,
            "organization_name": organization_name,
        },
    )
    assert response.status_code == 202, response.text
    from auth_helpers import fetch_user_dict

    return fetch_user_dict(client, email)


def _wrong_code(code: str) -> str:
    return f"{(int(code) + 1) % 1_000_000:06d}"


def test_verify_email_success_is_single_use_and_enables_login(client, db_session):
    created = _register_unverified(client)
    user_id = uuid.UUID(created["id"])
    email = created["email"]
    code = latest_verification_code(email)

    user = db_session.get(User, user_id)
    assert user is not None
    assert user.email_verified_at is None
    otp = db_session.scalar(select(AuthOtp).where(AuthOtp.user_id == user_id))
    assert otp is not None
    assert otp.code_hash != code
    assert otp.expires_at - otp.created_at == timedelta(
        minutes=OTP_EXPIRE_MINUTES
    )

    wrong = client.post(
        "/auth/verify-email",
        json={"email": email, "code": _wrong_code(code)},
    )
    assert wrong.status_code == 400
    assert wrong.json()["detail"] == "Invalid or expired verification code."
    db_session.refresh(otp)
    assert otp.attempt_count == 1

    verified = client.post(
        "/auth/verify-email",
        json={"email": email, "code": code},
    )
    assert verified.status_code == 200, verified.text
    assert verified.json() == {
        "message": "Email verified successfully. You can now sign in."
    }
    db_session.refresh(user)
    db_session.refresh(otp)
    assert user.email_verified_at is not None
    assert otp.consumed_at is not None
    assert otp.invalidated_at is None

    login = client.post(
        "/auth/login",
        json={"email": email, "password": PASSWORD},
    )
    assert login.status_code == 200, login.text
    me = client.get(
        "/auth/me",
        headers={"Authorization": f"Bearer {login.json()['access_token']}"},
    )
    assert me.status_code == 200

    reused = client.post(
        "/auth/verify-email",
        json={"email": email, "code": code},
    )
    assert reused.status_code == 400
    assert reused.json()["detail"] == "Invalid or expired verification code."


def test_verify_unknown_and_already_verified_emails_share_generic_error(
    client, db_session
):
    created = register_and_verify(client)
    unknown = client.post(
        "/auth/verify-email",
        json={"email": "unknown@example.com", "code": "123456"},
    )
    already_verified = client.post(
        "/auth/verify-email",
        json={"email": created["email"], "code": "123456"},
    )
    assert unknown.status_code == 400
    assert already_verified.status_code == 400
    assert unknown.json()["detail"] == already_verified.json()["detail"]
    assert unknown.json()["detail"] == "Invalid or expired verification code."


def test_verify_expired_code_is_rejected_and_invalidated(client, db_session):
    created = _register_unverified(client)
    user_id = uuid.UUID(created["id"])
    code = latest_verification_code(created["email"])
    otp = db_session.scalar(select(AuthOtp).where(AuthOtp.user_id == user_id))
    assert otp is not None
    otp.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    db_session.commit()

    response = client.post(
        "/auth/verify-email",
        json={"email": created["email"], "code": code},
    )
    assert response.status_code == 400
    assert response.json()["detail"] == "Invalid or expired verification code."
    db_session.refresh(otp)
    assert otp.invalidated_at is not None
    assert otp.consumed_at is None

    user = db_session.get(User, user_id)
    assert user is not None
    assert user.email_verified_at is None


def test_verify_code_invalidates_after_five_failed_attempts(client, db_session):
    created = _register_unverified(client)
    user_id = uuid.UUID(created["id"])
    code = latest_verification_code(created["email"])
    wrong = _wrong_code(code)
    otp = db_session.scalar(select(AuthOtp).where(AuthOtp.user_id == user_id))
    assert otp is not None

    for _ in range(5):
        response = client.post(
            "/auth/verify-email",
            json={"email": created["email"], "code": wrong},
        )
        assert response.status_code == 400
        assert response.json()["detail"] == "Invalid or expired verification code."

    db_session.refresh(otp)
    assert otp.attempt_count == 5
    assert otp.invalidated_at is not None

    correct_after_lockout = client.post(
        "/auth/verify-email",
        json={"email": created["email"], "code": code},
    )
    assert correct_after_lockout.status_code == 400
    user = db_session.get(User, user_id)
    assert user is not None
    assert user.email_verified_at is None


def test_resend_respects_cooldown_and_invalidates_previous_code(
    client, db_session, monkeypatch
):
    codes = iter(["111111", "222222"])
    monkeypatch.setattr(
        "app.services.auth_otp_service.generate_otp_code",
        lambda: next(codes),
    )
    created = _register_unverified(client)
    user_id = uuid.UUID(created["id"])
    email = created["email"]
    assert latest_verification_code(email) == "111111"
    original_otp = db_session.scalar(
        select(AuthOtp).where(AuthOtp.user_id == user_id)
    )
    assert original_otp is not None

    clear_captured_emails()
    blocked = client.post("/auth/resend-verification", json={"email": email})
    assert blocked.status_code == 429
    assert blocked.json()["detail"] == (
        "Please wait before requesting another verification code."
    )
    assert 1 <= int(blocked.headers["Retry-After"]) <= 60
    assert get_captured_emails() == []
    db_session.refresh(original_otp)
    assert original_otp.invalidated_at is None

    cooldown_key = rate_limit_key("verification_email_cooldown", email)
    cooldown_row = db_session.get(AuthRateLimit, cooldown_key)
    assert cooldown_row is not None
    cooldown_row.window_start = datetime.now(timezone.utc) - timedelta(seconds=61)
    db_session.commit()

    resent = client.post("/auth/resend-verification", json={"email": email})
    assert resent.status_code == 202, resent.text
    assert resent.json() == {
        "message": "If that email address requires verification, a new code has been sent."
    }
    assert latest_verification_code(email) == "222222"
    assert len(get_captured_emails()) == 1

    db_session.refresh(original_otp)
    assert original_otp.invalidated_at is not None
    active_otp = db_session.scalar(
        select(AuthOtp).where(
            AuthOtp.user_id == user_id,
            AuthOtp.consumed_at.is_(None),
            AuthOtp.invalidated_at.is_(None),
        )
    )
    assert active_otp is not None
    assert active_otp.id != original_otp.id
    assert active_otp.code_hash != "222222"

    old_code = client.post(
        "/auth/verify-email",
        json={"email": email, "code": "111111"},
    )
    assert old_code.status_code == 400
    new_code = client.post(
        "/auth/verify-email",
        json={"email": email, "code": "222222"},
    )
    assert new_code.status_code == 200, new_code.text


def test_resend_is_generic_for_unknown_and_verified_emails(client, db_session):
    clear_captured_emails()
    unknown = client.post(
        "/auth/resend-verification",
        json={"email": "nobody@example.com"},
    )
    assert unknown.status_code == 202
    assert unknown.json() == {
        "message": "If that email address requires verification, a new code has been sent."
    }
    assert get_captured_emails() == []

    created = register_and_verify(client)
    clear_captured_emails()
    before_count = db_session.scalar(
        select(func.count())
        .select_from(AuthOtp)
        .where(AuthOtp.user_id == uuid.UUID(created["id"]))
    )
    cooldown_key = rate_limit_key("verification_email_cooldown", created["email"])
    cooldown_row = db_session.get(AuthRateLimit, cooldown_key)
    assert cooldown_row is not None
    cooldown_row.window_start = datetime.now(timezone.utc) - timedelta(seconds=61)
    db_session.commit()
    verified_user = client.post(
        "/auth/resend-verification",
        json={"email": created["email"]},
    )
    assert verified_user.status_code == 202
    assert verified_user.json() == unknown.json()
    assert get_captured_emails() == []
    after_count = db_session.scalar(
        select(func.count())
        .select_from(AuthOtp)
        .where(AuthOtp.user_id == uuid.UUID(created["id"]))
    )
    assert after_count == before_count
