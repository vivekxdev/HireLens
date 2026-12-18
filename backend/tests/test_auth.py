import uuid
from datetime import timedelta

import jwt as pyjwt
from sqlalchemy import func, select

from app.core.config import get_settings
from app.core.security import create_access_token, verify_password
from app.models import Organization, User

PASSWORD = "correct-horse-battery"


def _register(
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
    assert response.status_code == 201, response.text
    return response.json()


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
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["email"] == "admin@acme.example.com"
    assert body["role"] == "admin"
    assert set(body) == {"id", "org_id", "email", "role", "created_at"}
    _assert_no_password_fields(body)

    user = db_session.scalar(select(User).where(User.id == uuid.UUID(body["id"])))
    organization = db_session.get(Organization, uuid.UUID(body["org_id"]))
    assert user is not None
    assert organization is not None
    assert organization.name == "Acme Corp"
    assert user.org_id == organization.id
    assert user.email == "admin@acme.example.com"
    assert user.role == "admin"
    assert user.password_hash != PASSWORD
    assert user.password_hash.startswith("$argon2id$")
    assert verify_password(PASSWORD, user.password_hash)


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
    _register(client)
    response = client.post(
        "/auth/register",
        json={
            "email": "ADMIN@ACME.EXAMPLE.COM",
            "password": PASSWORD,
            "organization_name": "Other Org",
        },
    )
    assert response.status_code == 409
    assert response.json()["detail"] == "Email already registered"
    assert db_session.scalar(select(func.count()).select_from(Organization)) == 1
    assert db_session.scalar(select(func.count()).select_from(User)) == 1


def test_login_returns_short_lived_jwt_with_claims(client):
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
    assert payload["exp"] - payload["iat"] == settings.jwt_expire_minutes * 60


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
