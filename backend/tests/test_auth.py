import uuid
from datetime import datetime, timedelta, timezone

import jwt as pyjwt
from sqlalchemy import func, select

from auth_helpers import register_and_verify
from app.core.config import get_settings
from app.core.security import (
    OTP_EXPIRE_MINUTES,
    OTP_MAX_ATTEMPTS,
    create_access_token,
    hash_otp_code,
    verify_password,
)
from app.models import AuthOtp, Organization, User, UserSession
from app.services.email_service import get_captured_emails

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


def _register(
    client,
    *,
    email: str = "admin@acme.example.com",
    password: str = PASSWORD,
    organization_name: str = "Acme",
):
    return register_and_verify(
        client,
        email=email,
        password=password,
        organization_name=organization_name,
    )


def _login(client, email: str, password: str):
    return client.post(
        "/auth/login",
        json={"email": email, "password": password},
    )


def _token(client, email: str = "admin@acme.example.com", password: str = PASSWORD) -> str:
    response = _login(client, email, password)
    assert response.status_code == 200, response.text
    return response.json()["access_token"]


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _assert_no_password_fields(payload) -> None:
    if isinstance(payload, dict):
        for key, value in payload.items():
            assert "password" not in key.lower()
            _assert_no_password_fields(value)
    elif isinstance(payload, list):
        for item in payload:
            _assert_no_password_fields(item)


def test_health(client):
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_register_creates_org_and_admin_user(client, db_session):
    response = client.post(
        "/auth/register",
        json={
            "email": "  Admin@Acme.EXAMPLE.COM  ",
            "password": PASSWORD,
            "organization_name": "  Acme Corp  ",
        },
    )
    assert response.status_code == 202, response.text
    body = response.json()
    assert body == {
        "message": "Check your email for a verification code if this address is eligible to register."
    }
    assert "access_token" not in body
    _assert_no_password_fields(body)

    user = db_session.scalar(
        select(User).where(User.email == "admin@acme.example.com")
    )
    assert user is not None
    organization = db_session.get(Organization, user.org_id)
    assert organization is not None
    assert organization.name == "Acme Corp"
    assert user.org_id == organization.id
    assert user.email == "admin@acme.example.com"
    assert user.role == "admin"
    assert user.email_verified_at is None
    assert user.token_version == 1
    assert user.password_hash != PASSWORD
    assert user.password_hash.startswith("$argon2id$")
    assert verify_password(PASSWORD, user.password_hash)

    captured = get_captured_emails()
    assert len(captured) == 1
    assert captured[0].to == "admin@acme.example.com"
    assert captured[0].kind == "email_verification"
    code = next(
        token
        for token in captured[0].text_body.replace(".", " ").split()
        if len(token) == 6 and token.isdigit()
    )
    assert code in captured[0].html_body

    otp = db_session.scalar(
        select(AuthOtp).where(AuthOtp.user_id == user.id)
    )
    assert otp is not None
    assert otp.org_id == organization.id
    assert otp.purpose == "email_verification"
    assert otp.code_hash != code
    assert otp.code_hash == hash_otp_code(code, "email_verification")
    assert otp.attempt_count == 0
    assert otp.consumed_at is None
    assert otp.invalidated_at is None
    assert otp.expires_at - otp.created_at == timedelta(
        minutes=OTP_EXPIRE_MINUTES
    )


def test_register_accepts_optional_first_name_and_exposes_it_in_me_and_account(
    client, db_session
):
    response = client.post(
        "/auth/register",
        json={
            "email": "vivek.test@acme.example.com",
            "first_name": "  Vivek  ",
            "password": PASSWORD,
            "organization_name": "Acme",
        },
    )
    assert response.status_code == 202, response.text
    assert response.json() == {
        "message": "Check your email for a verification code if this address is eligible to register."
    }

    from auth_helpers import latest_verification_code

    code = latest_verification_code("vivek.test@acme.example.com")
    verified = client.post(
        "/auth/verify-email",
        json={"email": "vivek.test@acme.example.com", "code": code},
    )
    assert verified.status_code == 200
    token = _token(client, "vivek.test@acme.example.com")

    me = client.get("/auth/me", headers=_headers(token))
    assert me.status_code == 200
    assert me.json()["first_name"] == "Vivek"

    account = client.get("/auth/account", headers=_headers(token))
    assert account.status_code == 200
    assert account.json()["first_name"] == "Vivek"

    updated = client.patch(
        "/auth/profile",
        headers=_headers(token),
        json={"first_name": "  Aarav  "},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["first_name"] == "Aarav"
    assert (
        client.get("/auth/me", headers=_headers(token)).json()["first_name"]
        == "Aarav"
    )
    assert (
        client.patch(
            "/auth/profile",
            headers=_headers(token),
            json={"first_name": "   "},
        ).status_code
        == 422
    )
    assert (
        client.patch("/auth/profile", json={"first_name": "NoAuth"}).status_code
        == 401
    )


def test_register_rejects_short_password(client):
    response = client.post(
        "/auth/register",
        json={
            "email": "admin@acme.example.com",
            "password": "short7!",
            "organization_name": "Acme",
        },
    )
    assert response.status_code == 422


def test_register_duplicate_email(client, db_session):
    from datetime import datetime, timedelta, timezone

    from app.models import AuthRateLimit
    from app.services.auth_rate_limit_service import rate_limit_key

    created = _register(client)
    cooldown_row = db_session.get(
        AuthRateLimit,
        rate_limit_key("verification_email_cooldown", created["email"]),
    )
    assert cooldown_row is not None
    cooldown_row.window_start = datetime.now(timezone.utc) - timedelta(seconds=61)
    db_session.commit()

    response = client.post(
        "/auth/register",
        json={
            "email": "ADMIN@ACME.EXAMPLE.COM",
            "password": PASSWORD,
            "organization_name": "Other Org",
        },
    )
    assert response.status_code == 202
    assert response.json() == {
        "message": "Check your email for a verification code if this address is eligible to register."
    }
    assert db_session.scalar(select(func.count()).select_from(Organization)) == 1
    assert db_session.scalar(select(func.count()).select_from(User)) == 1
    existing = db_session.scalar(
        select(User).where(User.email == created["email"])
    )
    assert existing is not None
    existing_org = db_session.get(Organization, existing.org_id)
    assert existing_org is not None
    assert existing_org.name == "Acme"


def test_oversized_passwords_rejected_before_hashing(client):
    oversized = "a" * 129
    created = _register(client)
    token = _login(client, created["email"], PASSWORD).json()["access_token"]

    assert (
        client.post(
            "/auth/register",
            json={
                "email": "big@acme.example.com",
                "password": oversized,
                "organization_name": "Acme",
            },
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/auth/login",
            json={"email": created["email"], "password": oversized},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/auth/reset-password",
            json={
                "email": created["email"],
                "code": "123456",
                "new_password": oversized,
            },
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/auth/change-password",
            headers={"Authorization": f"Bearer {token}"},
            json={"current_password": oversized, "new_password": PASSWORD + "-2"},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/auth/change-password",
            headers={"Authorization": f"Bearer {token}"},
            json={"current_password": PASSWORD, "new_password": oversized},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/users",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "email": "recruiter@acme.example.com",
                "password": oversized,
                "role": "recruiter",
            },
        ).status_code
        == 422
    )


def test_unverified_login_is_rejected_generic_and_creates_no_session(
    client, db_session
):
    _register_unverified(client)

    response = _login(client, "admin@acme.example.com", PASSWORD)
    assert response.status_code == 403
    assert response.json()["detail"] == (
        "Email address is not verified. Please verify your email before signing in."
    )
    assert "access_token" not in response.json()
    assert db_session.scalar(select(func.count()).select_from(UserSession)) == 0


def test_login_returns_short_lived_jwt_with_claims(client, db_session):
    created = _register(client)
    response = _login(client, "  ADMIN@acme.example.com ", PASSWORD)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["token_type"] == "bearer"
    _assert_no_password_fields(body)

    settings = get_settings()
    payload = pyjwt.decode(
        body["access_token"],
        settings.jwt_secret,
        algorithms=["HS256"],
    )
    assert payload["sub"] == created["id"]
    assert payload["org_id"] == created["org_id"]
    assert payload["role"] == "admin"
    assert payload["ver"] == 1
    assert isinstance(payload["sid"], str)
    assert payload["exp"] - payload["iat"] == settings.jwt_expire_minutes * 60

    session = db_session.get(UserSession, uuid.UUID(payload["sid"]))
    assert session is not None
    assert str(session.user_id) == created["id"]
    assert str(session.org_id) == created["org_id"]
    assert session.revoked_at is None
    assert session.expires_at - session.created_at == timedelta(
        days=settings.session_expire_days
    )


def test_login_wrong_password_and_unknown_email_share_generic_error(client):
    _register(client)

    wrong_password = _login(client, "admin@acme.example.com", "not-the-password")
    unknown_email = _login(client, "nobody@acme.example.com", PASSWORD)

    assert wrong_password.status_code == 401
    assert unknown_email.status_code == 401
    assert wrong_password.json()["detail"] == "Invalid email or password"
    assert unknown_email.json()["detail"] == wrong_password.json()["detail"]


def test_me_requires_token_and_returns_current_user(client):
    created = _register(client)
    token = _token(client)

    assert client.get("/auth/me").status_code == 401

    response = client.get("/auth/me", headers=_headers(token))
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["id"] == created["id"]
    assert body["org_id"] == created["org_id"]
    assert body["email"] == "admin@acme.example.com"
    _assert_no_password_fields(body)


def test_me_rejects_expired_and_tampered_tokens(client):
    created = _register(client)
    user_id = uuid.UUID(created["id"])
    org_id = uuid.UUID(created["org_id"])

    expired = create_access_token(
        user_id=user_id,
        org_id=org_id,
        role="admin",
        expires_delta=timedelta(minutes=-1),
    )
    assert client.get("/auth/me", headers=_headers(expired)).status_code == 401

    valid = _token(client)
    header, payload, signature = valid.split(".")
    tampered = f"{header}.{payload}.{'A' * len(signature)}"
    assert client.get("/auth/me", headers=_headers(tampered)).status_code == 401


def test_unverified_user_token_is_rejected(client):
    created = _register_unverified(client)
    token = create_access_token(
        user_id=uuid.UUID(created["id"]),
        org_id=uuid.UUID(created["org_id"]),
        role="admin",
    )
    assert client.get("/auth/me", headers=_headers(token)).status_code == 401


def test_legacy_verified_token_is_compatible_until_token_version_changes(
    client, db_session
):
    created = _register(client)
    user_id = uuid.UUID(created["id"])
    org_id = uuid.UUID(created["org_id"])
    legacy_token = create_access_token(
        user_id=user_id,
        org_id=org_id,
        role="admin",
    )
    assert client.get("/auth/me", headers=_headers(legacy_token)).status_code == 200

    user = db_session.get(User, user_id)
    assert user is not None
    user.token_version = 2
    db_session.commit()
    assert client.get("/auth/me", headers=_headers(legacy_token)).status_code == 401

    new_token = _token(client)
    payload = pyjwt.decode(
        new_token,
        get_settings().jwt_secret,
        algorithms=["HS256"],
    )
    assert payload["ver"] == 2
    assert "sid" in payload
    assert client.get("/auth/me", headers=_headers(new_token)).status_code == 200


def test_revoked_or_mismatched_version_session_tokens_are_rejected(
    client, db_session
):
    created = _register(client)
    user_id = uuid.UUID(created["id"])
    org_id = uuid.UUID(created["org_id"])
    token = _token(client)
    payload = pyjwt.decode(token, get_settings().jwt_secret, algorithms=["HS256"])

    mismatched = create_access_token(
        user_id=user_id,
        org_id=org_id,
        role="admin",
        token_version=2,
        session_id=uuid.UUID(payload["sid"]),
    )
    assert (
        client.get("/auth/me", headers=_headers(mismatched)).status_code == 401
    )

    session = db_session.get(UserSession, uuid.UUID(payload["sid"]))
    assert session is not None
    session.revoked_at = datetime.now(timezone.utc)
    session.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    db_session.commit()
    assert client.get("/auth/me", headers=_headers(token)).status_code == 401


def test_admin_created_users_are_verified_and_need_no_otp(client, db_session):
    _register(client)
    admin_token = _token(client)
    from app.services.email_service import clear_captured_emails

    clear_captured_emails()
    response = client.post(
        "/users",
        headers=_headers(admin_token),
        json={
            "email": "verified.recruiter@acme.example.com",
            "password": PASSWORD,
            "role": "recruiter",
        },
    )
    assert response.status_code == 201, response.text
    created = db_session.scalar(
        select(User).where(User.email == "verified.recruiter@acme.example.com")
    )
    assert created is not None
    assert created.email_verified_at is not None
    assert get_captured_emails() == []
    assert db_session.scalar(select(func.count()).select_from(AuthOtp)) >= 1

    recruiter_token = _token(client, "verified.recruiter@acme.example.com")
    me = client.get("/auth/me", headers=_headers(recruiter_token))
    assert me.status_code == 200
    assert me.json()["email"] == "verified.recruiter@acme.example.com"


def test_recruiter_cannot_create_users(client):
    _register(client)
    admin_token = _token(client)

    response = client.post(
        "/users",
        headers=_headers(admin_token),
        json={
            "email": "recruiter@acme.example.com",
            "password": PASSWORD,
            "role": "recruiter",
        },
    )
    assert response.status_code == 201, response.text
    _assert_no_password_fields(response.json())

    recruiter_token = _token(client, "recruiter@acme.example.com")
    blocked = client.post(
        "/users",
        headers=_headers(recruiter_token),
        json={
            "email": "other@acme.example.com",
            "password": PASSWORD,
            "role": "recruiter",
        },
    )
    assert blocked.status_code == 403


def test_admin_creates_users_only_in_own_org(client, db_session):
    admin_a = _register(client, email="admin@org-a.example.com", organization_name="Org A")
    admin_b = _register(client, email="admin@org-b.example.com", organization_name="Org B")
    token_a = _token(client, "admin@org-a.example.com")

    smuggled = client.post(
        "/users",
        headers=_headers(token_a),
        json={
            "email": "new@org-a.example.com",
            "password": PASSWORD,
            "role": "recruiter",
            "org_id": admin_b["org_id"],
        },
    )
    assert smuggled.status_code == 422

    response = client.post(
        "/users",
        headers=_headers(token_a),
        json={
            "email": " New@Org-A.EXAMPLE.COM ",
            "password": PASSWORD,
            "role": "recruiter",
        },
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["org_id"] == admin_a["org_id"]
    assert body["email"] == "new@org-a.example.com"
    assert body["role"] == "recruiter"
    _assert_no_password_fields(body)

    created = db_session.scalar(select(User).where(User.id == uuid.UUID(body["id"])))
    assert created is not None
    assert created.org_id == uuid.UUID(admin_a["org_id"])
    assert created.email_verified_at is not None

    assert (
        db_session.scalar(
            select(func.count())
            .select_from(User)
            .where(User.org_id == uuid.UUID(admin_b["org_id"]))
        )
        == 1
    )

    new_token = _token(client, "new@org-a.example.com")
    me = client.get("/auth/me", headers=_headers(new_token))
    assert me.status_code == 200
    assert me.json()["org_id"] == admin_a["org_id"]


def test_create_user_duplicate_email_conflict(client):
    _register(client)
    admin_token = _token(client)

    first = client.post(
        "/users",
        headers=_headers(admin_token),
        json={"email": "dup@acme.example.com", "password": PASSWORD, "role": "recruiter"},
    )
    assert first.status_code == 201

    duplicate = client.post(
        "/users",
        headers=_headers(admin_token),
        json={"email": "DUP@ACME.EXAMPLE.COM", "password": PASSWORD, "role": "admin"},
    )
    assert duplicate.status_code == 409

    _register(client, email="admin@globex.example.com", organization_name="Globex")
    globex_token = _token(client, "admin@globex.example.com")
    cross_org = client.post(
        "/users",
        headers=_headers(globex_token),
        json={"email": "dup@acme.example.com", "password": PASSWORD, "role": "recruiter"},
    )
    assert cross_org.status_code == 409


def test_create_user_validates_role_and_password(client):
    _register(client)
    admin_token = _token(client)

    bad_role = client.post(
        "/users",
        headers=_headers(admin_token),
        json={"email": "owner@acme.example.com", "password": PASSWORD, "role": "owner"},
    )
    assert bad_role.status_code == 422

    short_password = client.post(
        "/users",
        headers=_headers(admin_token),
        json={"email": "short@acme.example.com", "password": "short7!", "role": "recruiter"},
    )
    assert short_password.status_code == 422
