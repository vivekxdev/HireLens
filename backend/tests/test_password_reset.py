from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select

from auth_helpers import (
    latest_password_reset_code,
    register_and_verify,
    request_password_reset,
)
from app.core.security import (
    OTP_EXPIRE_MINUTES,
    create_access_token,
    decode_access_token,
    hash_otp_code,
    verify_password,
)
from app.models import AuthOtp, AuthRateLimit, User, UserSession
from app.services.auth_otp_service import (
    EMAIL_VERIFICATION_PURPOSE,
    PASSWORD_RESET_PURPOSE,
)
from app.services.auth_rate_limit_service import rate_limit_key
from app.services.email_service import (
    EmailDeliveryError,
    clear_captured_emails,
    get_captured_emails,
)

EMAIL = "admin@acme.example.com"
OLD_PASSWORD = "correct-horse-battery"
NEW_PASSWORD = "brand-new-passphrase-123"
SECOND_NEW_PASSWORD = "another-new-passphrase-456"
FORGOT_MESSAGE = (
    "If an account exists for that email address, a password reset code has been sent."
)
RESET_MESSAGE = (
    "Password reset successfully. You can now sign in with your new password."
)
INVALID_RESET_DETAIL = "Invalid or expired reset code."
INVALID_VERIFICATION_DETAIL = "Invalid or expired verification code."


def _wrong_code(code: str) -> str:
    return f"{(int(code) + 1) % 1_000_000:06d}"


def _login(client, email: str, password: str):
    return client.post(
        "/auth/login",
        json={"email": email, "password": password},
    )


def _login_token(client, email: str, password: str) -> str:
    response = _login(client, email, password)
    assert response.status_code == 200, response.text
    return response.json()["access_token"]


def _auth_headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _fresh_user(db_session, user_id: uuid.UUID) -> User:
    db_session.expire_all()
    user = db_session.get(User, user_id)
    assert user is not None
    return user


def _otp_by_id(db_session, otp_id: uuid.UUID) -> AuthOtp:
    db_session.expire_all()
    otp = db_session.get(AuthOtp, otp_id)
    assert otp is not None
    return otp


def _active_reset_otp(db_session, user: User) -> AuthOtp:
    db_session.expire_all()
    otp = db_session.scalar(
        select(AuthOtp)
        .where(
            AuthOtp.user_id == user.id,
            AuthOtp.org_id == user.org_id,
            AuthOtp.purpose == PASSWORD_RESET_PURPOSE,
            AuthOtp.consumed_at.is_(None),
            AuthOtp.invalidated_at.is_(None),
        )
        .order_by(AuthOtp.created_at.desc())
    )
    assert otp is not None
    return otp


def _reset(client, email: str, code: str, new_password: str):
    return client.post(
        "/auth/reset-password",
        json={"email": email, "code": code, "new_password": new_password},
    )


def _seed_otp(
    db_session,
    *,
    user: User,
    purpose: str,
    code: str,
) -> AuthOtp:
    now = datetime.now(timezone.utc)
    otp = AuthOtp(
        org_id=user.org_id,
        user_id=user.id,
        purpose=purpose,
        code_hash=hash_otp_code(code, purpose),
        attempt_count=0,
        expires_at=now + timedelta(minutes=OTP_EXPIRE_MINUTES),
        created_at=now,
    )
    db_session.add(otp)
    db_session.commit()
    db_session.refresh(otp)
    return otp


def _expire_rate_limit(
    db_session, *, scope: str, email: str, window_seconds: int
) -> None:
    row = db_session.get(AuthRateLimit, rate_limit_key(scope, email))
    assert row is not None
    row.window_start = datetime.now(timezone.utc) - timedelta(
        seconds=window_seconds + 1
    )
    db_session.commit()


def test_forgot_password_existing_email_sends_generic_hashed_otp(
    client, db_session
):
    created = register_and_verify(client)
    email = created["email"]
    user_id = uuid.UUID(created["id"])
    original_user = _fresh_user(db_session, user_id)
    original_hash = original_user.password_hash
    original_version = original_user.token_version
    clear_captured_emails()

    response = client.post(
        "/auth/forgot-password",
        json={"email": "  ADMIN@Acme.Example.com "},
    )
    assert response.status_code == 202, response.text
    assert response.json() == {"message": FORGOT_MESSAGE}

    captured = get_captured_emails()
    assert len(captured) == 1
    message = captured[0]
    assert message.to == email
    assert message.kind == "password_reset"
    assert "HireLens" in message.subject
    assert "password reset" in message.subject.lower()
    code = latest_password_reset_code(email)
    assert code not in response.text
    assert code in message.text_body
    assert code in message.html_body
    assert "password reset" in message.text_body.lower()
    assert f"expires in {OTP_EXPIRE_MINUTES} minutes" in message.text_body
    assert "If you did not request a password reset" in message.text_body

    user = _fresh_user(db_session, user_id)
    otp = _active_reset_otp(db_session, user)
    assert otp.purpose == PASSWORD_RESET_PURPOSE
    assert otp.code_hash != code
    assert otp.code_hash == hash_otp_code(code, PASSWORD_RESET_PURPOSE)
    assert otp.code_hash != hash_otp_code(code, EMAIL_VERIFICATION_PURPOSE)
    assert otp.attempt_count == 0
    assert otp.consumed_at is None
    assert otp.invalidated_at is None
    assert otp.expires_at - otp.created_at == timedelta(
        minutes=OTP_EXPIRE_MINUTES
    )
    assert user.password_hash == original_hash
    assert user.token_version == original_version

    cooldown_key = rate_limit_key("password_reset_email_cooldown", email)
    cooldown_row = db_session.get(AuthRateLimit, cooldown_key)
    assert cooldown_row is not None
    assert cooldown_row.count == 1
    assert cooldown_key.startswith("password_reset_email_cooldown:")
    assert email not in cooldown_key


def test_forgot_password_unknown_and_unverified_share_generic_response(
    client, db_session
):
    created = register_and_verify(client)
    email = created["email"]
    unverified_email = "unverified@acme.example.com"
    unverified_response = client.post(
        "/auth/register",
        json={
            "email": unverified_email,
            "password": OLD_PASSWORD,
            "organization_name": "Unverified Co",
        },
    )
    assert unverified_response.status_code == 202, unverified_response.text
    from auth_helpers import fetch_user_dict

    unverified_user_id = uuid.UUID(
        fetch_user_dict(client, unverified_email)["id"]
    )
    clear_captured_emails()

    unknown = client.post(
        "/auth/forgot-password",
        json={"email": "missing@acme.example.com"},
    )
    unverified = client.post(
        "/auth/forgot-password",
        json={"email": unverified_email},
    )
    existing = client.post(
        "/auth/forgot-password",
        json={"email": email},
    )
    assert unknown.status_code == 202
    assert unverified.status_code == 202
    assert existing.status_code == 202
    assert unknown.json() == {"message": FORGOT_MESSAGE}
    assert unverified.json() == unknown.json()
    assert existing.json() == unknown.json()

    captured = get_captured_emails()
    assert len(captured) == 1
    assert captured[0].to == email
    assert captured[0].kind == "password_reset"

    db_session.expire_all()
    reset_otps = db_session.scalars(
        select(AuthOtp).where(AuthOtp.purpose == PASSWORD_RESET_PURPOSE)
    ).all()
    assert len(reset_otps) == 1
    assert reset_otps[0].user_id == uuid.UUID(created["id"])

    verification_otp = db_session.scalar(
        select(AuthOtp).where(
            AuthOtp.user_id == unverified_user_id,
            AuthOtp.purpose == EMAIL_VERIFICATION_PURPOSE,
        )
    )
    assert verification_otp is not None
    assert verification_otp.consumed_at is None
    assert verification_otp.invalidated_at is None

    unverified_user = _fresh_user(db_session, unverified_user_id)
    assert unverified_user.email_verified_at is None
    assert _login(client, unverified_email, OLD_PASSWORD).status_code == 403


def test_reset_password_success_revokes_sessions_and_invalidates_tokens(
    client, db_session
):
    created = register_and_verify(client)
    email = created["email"]
    user_id = uuid.UUID(created["id"])
    token_one = _login_token(client, email, OLD_PASSWORD)
    token_two = _login_token(client, email, OLD_PASSWORD)
    assert (
        client.get("/auth/me", headers=_auth_headers(token_one)).status_code
        == 200
    )
    assert (
        client.get("/auth/me", headers=_auth_headers(token_two)).status_code
        == 200
    )

    user = _fresh_user(db_session, user_id)
    legacy_token = create_access_token(
        user_id=user.id,
        org_id=user.org_id,
        role=user.role,
    )
    assert (
        client.get("/auth/me", headers=_auth_headers(legacy_token)).status_code
        == 200
    )

    verification_otp = _seed_otp(
        db_session,
        user=user,
        purpose=EMAIL_VERIFICATION_PURPOSE,
        code="246810",
    )
    verification_otp_id = verification_otp.id
    original_hash = user.password_hash

    clear_captured_emails()
    code = request_password_reset(client, email)
    reset_otp = _active_reset_otp(db_session, _fresh_user(db_session, user_id))
    reset_otp_id = reset_otp.id

    response = _reset(client, email, code, NEW_PASSWORD)
    assert response.status_code == 200, response.text
    assert response.json() == {"message": RESET_MESSAGE}
    assert code not in response.text
    assert NEW_PASSWORD not in response.text

    updated_user = _fresh_user(db_session, user_id)
    assert updated_user.email_verified_at is not None
    assert updated_user.token_version == 2
    assert updated_user.password_hash != original_hash
    assert verify_password(NEW_PASSWORD, updated_user.password_hash)
    assert not verify_password(OLD_PASSWORD, updated_user.password_hash)

    consumed_otp = _otp_by_id(db_session, reset_otp_id)
    assert consumed_otp.consumed_at is not None
    assert consumed_otp.invalidated_at is None
    outstanding_otp = _otp_by_id(db_session, verification_otp_id)
    assert outstanding_otp.invalidated_at is not None
    assert outstanding_otp.consumed_at is None

    db_session.expire_all()
    sessions = db_session.scalars(
        select(UserSession).where(UserSession.user_id == user_id)
    ).all()
    assert len(sessions) == 2
    assert all(session.revoked_at is not None for session in sessions)

    for token in (token_one, token_two, legacy_token):
        assert (
            client.get("/auth/me", headers=_auth_headers(token)).status_code
            == 401
        )
    assert _login(client, email, OLD_PASSWORD).status_code == 401

    new_login = _login(client, email, NEW_PASSWORD)
    assert new_login.status_code == 200, new_login.text
    new_token = new_login.json()["access_token"]
    me = client.get("/auth/me", headers=_auth_headers(new_token))
    assert me.status_code == 200, me.text
    payload = decode_access_token(new_token)
    assert payload["sub"] == str(user_id)
    assert payload.get("ver") == 2
    assert "sid" in payload


def test_reset_password_unknown_missing_and_wrong_codes_share_generic_error(
    client, db_session
):
    created = register_and_verify(client)
    email = created["email"]
    user_id = uuid.UUID(created["id"])
    original = _fresh_user(db_session, user_id)
    original_hash = original.password_hash
    original_version = original.token_version

    missing_otp = _reset(client, email, "123456", NEW_PASSWORD)
    assert missing_otp.status_code == 400
    assert missing_otp.json() == {"detail": INVALID_RESET_DETAIL}

    unknown_email = _reset(
        client, "missing@acme.example.com", "123456", NEW_PASSWORD
    )
    assert unknown_email.status_code == 400
    assert unknown_email.json() == missing_otp.json()

    clear_captured_emails()
    code = request_password_reset(client, email)
    wrong = _wrong_code(code)
    invalid = _reset(client, email, wrong, NEW_PASSWORD)
    assert invalid.status_code == 400
    assert invalid.json() == missing_otp.json()
    assert code not in invalid.text

    user = _fresh_user(db_session, user_id)
    otp = _active_reset_otp(db_session, user)
    assert otp.attempt_count == 1
    assert otp.consumed_at is None
    assert otp.invalidated_at is None
    assert user.password_hash == original_hash
    assert user.token_version == original_version
    assert _login(client, email, OLD_PASSWORD).status_code == 200


def test_reset_password_rejects_unverified_account_even_with_reset_otp(
    client, db_session
):
    response = client.post(
        "/auth/register",
        json={
            "email": "unverified@acme.example.com",
            "password": OLD_PASSWORD,
            "organization_name": "Unverified Co",
        },
    )
    assert response.status_code == 202, response.text
    from auth_helpers import fetch_user_dict

    fetched = fetch_user_dict(client, "unverified@acme.example.com")
    email = fetched["email"]
    user = _fresh_user(db_session, uuid.UUID(fetched["id"]))
    original_hash = user.password_hash
    seeded_otp = _seed_otp(
        db_session,
        user=user,
        purpose=PASSWORD_RESET_PURPOSE,
        code="135790",
    )

    reset = _reset(client, email, "135790", NEW_PASSWORD)
    assert reset.status_code == 400
    assert reset.json() == {"detail": INVALID_RESET_DETAIL}

    updated_user = _fresh_user(db_session, user.id)
    assert updated_user.email_verified_at is None
    assert updated_user.password_hash == original_hash
    assert updated_user.token_version == 1
    otp = _otp_by_id(db_session, seeded_otp.id)
    assert otp.consumed_at is None
    assert otp.invalidated_at is None
    assert otp.attempt_count == 0


def test_reset_password_expired_otp_is_rejected_and_invalidated(
    client, db_session
):
    created = register_and_verify(client)
    email = created["email"]
    user_id = uuid.UUID(created["id"])
    clear_captured_emails()
    code = request_password_reset(client, email)
    user = _fresh_user(db_session, user_id)
    otp = _active_reset_otp(db_session, user)
    otp_id = otp.id
    otp.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    db_session.commit()

    response = _reset(client, email, code, NEW_PASSWORD)
    assert response.status_code == 400
    assert response.json() == {"detail": INVALID_RESET_DETAIL}

    expired_otp = _otp_by_id(db_session, otp_id)
    assert expired_otp.expires_at <= datetime.now(timezone.utc)
    assert expired_otp.invalidated_at is not None
    assert expired_otp.consumed_at is None
    updated_user = _fresh_user(db_session, user_id)
    assert updated_user.token_version == 1
    assert verify_password(OLD_PASSWORD, updated_user.password_hash)
    assert _login(client, email, OLD_PASSWORD).status_code == 200


def test_reset_password_reused_otp_is_rejected(client, db_session):
    created = register_and_verify(client)
    email = created["email"]
    user_id = uuid.UUID(created["id"])
    clear_captured_emails()
    code = request_password_reset(client, email)
    otp_id = _active_reset_otp(
        db_session, _fresh_user(db_session, user_id)
    ).id

    first = _reset(client, email, code, NEW_PASSWORD)
    assert first.status_code == 200, first.text
    otp = _otp_by_id(db_session, otp_id)
    assert otp.consumed_at is not None

    reused = _reset(client, email, code, SECOND_NEW_PASSWORD)
    assert reused.status_code == 400
    assert reused.json() == {"detail": INVALID_RESET_DETAIL}

    user = _fresh_user(db_session, user_id)
    assert user.token_version == 2
    assert verify_password(NEW_PASSWORD, user.password_hash)
    assert not verify_password(SECOND_NEW_PASSWORD, user.password_hash)
    assert not verify_password(OLD_PASSWORD, user.password_hash)
    assert _login(client, email, NEW_PASSWORD).status_code == 200
    assert _login(client, email, SECOND_NEW_PASSWORD).status_code == 401


def test_reset_password_invalidates_after_five_failed_attempts(
    client, db_session
):
    created = register_and_verify(client)
    email = created["email"]
    user_id = uuid.UUID(created["id"])
    clear_captured_emails()
    code = request_password_reset(client, email)
    user = _fresh_user(db_session, user_id)
    otp_id = _active_reset_otp(db_session, user).id
    wrong = _wrong_code(code)

    for attempt in range(1, 6):
        response = _reset(client, email, wrong, NEW_PASSWORD)
        assert response.status_code == 400
        assert response.json() == {"detail": INVALID_RESET_DETAIL}
        current_otp = _otp_by_id(db_session, otp_id)
        assert current_otp.attempt_count == attempt
        assert current_otp.consumed_at is None
        if attempt < 5:
            assert current_otp.invalidated_at is None

    invalidated = _otp_by_id(db_session, otp_id)
    assert invalidated.attempt_count == 5
    assert invalidated.invalidated_at is not None
    assert invalidated.consumed_at is None

    correct_after_lockout = _reset(client, email, code, NEW_PASSWORD)
    assert correct_after_lockout.status_code == 400
    assert correct_after_lockout.json() == {"detail": INVALID_RESET_DETAIL}

    unchanged_user = _fresh_user(db_session, user_id)
    assert unchanged_user.token_version == 1
    assert verify_password(OLD_PASSWORD, unchanged_user.password_hash)
    assert _login(client, email, OLD_PASSWORD).status_code == 200


def test_reset_password_uses_existing_password_validation(client, db_session):
    created = register_and_verify(client)
    email = created["email"]
    user_id = uuid.UUID(created["id"])
    clear_captured_emails()
    code = request_password_reset(client, email)
    user = _fresh_user(db_session, user_id)
    otp_id = _active_reset_otp(db_session, user).id
    original_hash = user.password_hash

    malformed = _reset(client, email, "abc", NEW_PASSWORD)
    assert malformed.status_code == 422
    too_short = _reset(client, email, code, "short7!")
    assert too_short.status_code == 422
    assert "new_password" in too_short.text

    untouched_otp = _otp_by_id(db_session, otp_id)
    assert untouched_otp.attempt_count == 0
    assert untouched_otp.consumed_at is None
    untouched_user = _fresh_user(db_session, user_id)
    assert untouched_user.token_version == 1
    assert untouched_user.password_hash == original_hash

    minimum_length = _reset(client, email, code, "12345678")
    assert minimum_length.status_code == 200, minimum_length.text
    updated_user = _fresh_user(db_session, user_id)
    assert verify_password("12345678", updated_user.password_hash)
    assert updated_user.token_version == 2


def test_reset_and_verification_otp_purposes_cannot_be_cross_used(
    client, db_session
):
    unverified_response = client.post(
        "/auth/register",
        json={
            "email": "unverified@acme.example.com",
            "password": OLD_PASSWORD,
            "organization_name": "Unverified Co",
        },
    )
    assert unverified_response.status_code == 202, unverified_response.text
    from auth_helpers import fetch_user_dict

    fetched = fetch_user_dict(client, "unverified@acme.example.com")
    unverified_email = fetched["email"]
    unverified_user = _fresh_user(db_session, uuid.UUID(fetched["id"]))
    existing_verification = db_session.scalar(
        select(AuthOtp).where(
            AuthOtp.user_id == unverified_user.id,
            AuthOtp.purpose == EMAIL_VERIFICATION_PURPOSE,
            AuthOtp.consumed_at.is_(None),
            AuthOtp.invalidated_at.is_(None),
        )
    )
    assert existing_verification is not None
    existing_verification.invalidated_at = datetime.now(timezone.utc)
    db_session.commit()
    seeded_reset_otp = _seed_otp(
        db_session,
        user=unverified_user,
        purpose=PASSWORD_RESET_PURPOSE,
        code="222222",
    )

    cross_verify = client.post(
        "/auth/verify-email",
        json={"email": unverified_email, "code": "222222"},
    )
    assert cross_verify.status_code == 400
    assert cross_verify.json() == {"detail": INVALID_VERIFICATION_DETAIL}
    still_unverified = _fresh_user(db_session, unverified_user.id)
    assert still_unverified.email_verified_at is None
    untouched_reset_otp = _otp_by_id(db_session, seeded_reset_otp.id)
    assert untouched_reset_otp.attempt_count == 0
    assert untouched_reset_otp.consumed_at is None
    assert untouched_reset_otp.invalidated_at is None

    created = register_and_verify(
        client,
        email="verified@acme.example.com",
        organization_name="Verified Co",
    )
    verified_email = created["email"]
    verified_user_id = uuid.UUID(created["id"])
    verified_user = _fresh_user(db_session, verified_user_id)
    seeded_verification_otp = _seed_otp(
        db_session,
        user=verified_user,
        purpose=EMAIL_VERIFICATION_PURPOSE,
        code="111111",
    )
    seeded_verification_otp_id = seeded_verification_otp.id
    clear_captured_emails()
    reset_code = request_password_reset(client, verified_email)
    reset_otp = _active_reset_otp(db_session, verified_user)
    reset_otp_id = reset_otp.id

    cross_reset = _reset(client, verified_email, "111111", NEW_PASSWORD)
    assert cross_reset.status_code == 400
    assert cross_reset.json() == {"detail": INVALID_RESET_DETAIL}
    attempted_reset_otp = _otp_by_id(db_session, reset_otp_id)
    assert attempted_reset_otp.attempt_count == 1
    still_active_verification = _otp_by_id(
        db_session, seeded_verification_otp_id
    )
    assert still_active_verification.invalidated_at is None
    assert still_active_verification.consumed_at is None

    successful = _reset(client, verified_email, reset_code, NEW_PASSWORD)
    assert successful.status_code == 200, successful.text
    consumed_reset = _otp_by_id(db_session, reset_otp_id)
    assert consumed_reset.consumed_at is not None
    invalidated_verification = _otp_by_id(
        db_session, seeded_verification_otp_id
    )
    assert invalidated_verification.invalidated_at is not None
    assert invalidated_verification.consumed_at is None


def test_reset_password_only_affects_target_user_and_organization(
    client, db_session
):
    alice = register_and_verify(
        client,
        email="alice@acme.example.com",
        organization_name="Acme",
    )
    bob = register_and_verify(
        client,
        email="bob@globex.example.com",
        organization_name="Globex",
    )
    alice_email = alice["email"]
    bob_email = bob["email"]
    alice_id = uuid.UUID(alice["id"])
    bob_id = uuid.UUID(bob["id"])
    alice_token = _login_token(client, alice_email, OLD_PASSWORD)
    bob_token = _login_token(client, bob_email, OLD_PASSWORD)

    clear_captured_emails()
    alice_code = request_password_reset(client, alice_email)
    bob_code = request_password_reset(client, bob_email)
    bob_otp_id = _active_reset_otp(
        db_session, _fresh_user(db_session, bob_id)
    ).id

    alice_reset = _reset(client, alice_email, alice_code, NEW_PASSWORD)
    assert alice_reset.status_code == 200, alice_reset.text
    assert (
        client.get("/auth/me", headers=_auth_headers(alice_token)).status_code
        == 401
    )
    assert (
        client.get("/auth/me", headers=_auth_headers(bob_token)).status_code
        == 200
    )

    bob_user = _fresh_user(db_session, bob_id)
    assert bob_user.token_version == 1
    assert verify_password(OLD_PASSWORD, bob_user.password_hash)
    bob_otp = _otp_by_id(db_session, bob_otp_id)
    assert bob_otp.invalidated_at is None
    assert bob_otp.consumed_at is None
    db_session.expire_all()
    bob_sessions = db_session.scalars(
        select(UserSession).where(UserSession.user_id == bob_id)
    ).all()
    assert len(bob_sessions) == 1
    assert bob_sessions[0].revoked_at is None

    bob_reset = _reset(client, bob_email, bob_code, SECOND_NEW_PASSWORD)
    assert bob_reset.status_code == 200, bob_reset.text
    assert (
        client.get("/auth/me", headers=_auth_headers(bob_token)).status_code
        == 401
    )
    assert _login(client, bob_email, OLD_PASSWORD).status_code == 401
    assert _login(client, bob_email, SECOND_NEW_PASSWORD).status_code == 200

    alice_user = _fresh_user(db_session, alice_id)
    assert alice_user.token_version == 2
    assert verify_password(NEW_PASSWORD, alice_user.password_hash)
    assert not verify_password(SECOND_NEW_PASSWORD, alice_user.password_hash)
    assert _login(client, alice_email, OLD_PASSWORD).status_code == 401
    assert _login(client, alice_email, NEW_PASSWORD).status_code == 200


def test_forgot_password_delivery_failure_is_generic_and_preserves_previous_otp(
    client, db_session, monkeypatch
):
    created = register_and_verify(client)
    email = created["email"]
    user_id = uuid.UUID(created["id"])
    clear_captured_emails()

    first = client.post("/auth/forgot-password", json={"email": email})
    assert first.status_code == 202, first.text
    first_code = latest_password_reset_code(email)
    user = _fresh_user(db_session, user_id)
    first_otp = _active_reset_otp(db_session, user)
    first_otp_id = first_otp.id

    _expire_rate_limit(
        db_session,
        scope="password_reset_email_cooldown",
        email=email,
        window_seconds=60,
    )
    clear_captured_emails()

    def fail_delivery(*args, **kwargs):
        raise EmailDeliveryError("private delivery failure details")

    monkeypatch.setattr(
        "app.api.routes.auth.send_password_reset_email", fail_delivery
    )
    failed = client.post("/auth/forgot-password", json={"email": email})
    assert failed.status_code == 202
    assert failed.json() == {"message": FORGOT_MESSAGE}
    assert "private delivery failure details" not in failed.text
    assert get_captured_emails() == []

    preserved_otp = _active_reset_otp(
        db_session, _fresh_user(db_session, user_id)
    )
    assert preserved_otp.id == first_otp_id
    assert preserved_otp.invalidated_at is None
    assert preserved_otp.consumed_at is None
    db_session.expire_all()
    active_count = db_session.scalar(
        select(func.count())
        .select_from(AuthOtp)
        .where(
            AuthOtp.user_id == user_id,
            AuthOtp.purpose == PASSWORD_RESET_PURPOSE,
            AuthOtp.consumed_at.is_(None),
            AuthOtp.invalidated_at.is_(None),
        )
    )
    assert active_count == 1

    reset = _reset(client, email, first_code, NEW_PASSWORD)
    assert reset.status_code == 200, reset.text
    updated_user = _fresh_user(db_session, user_id)
    assert verify_password(NEW_PASSWORD, updated_user.password_hash)
    assert updated_user.token_version == 2
