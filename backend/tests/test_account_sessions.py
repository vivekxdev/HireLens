from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import jwt as pyjwt
from sqlalchemy import select

from auth_helpers import register_and_verify
from app.core.config import get_settings
from app.core.security import create_access_token, verify_password
from app.models import User, UserSession

PASSWORD = "correct-horse-battery"
NEW_PASSWORD = "new-correct-horse-battery"


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _login(client, email: str = "admin@acme.example.com", password: str = PASSWORD) -> str:
    response = client.post(
        "/auth/login",
        json={"email": email, "password": password},
    )
    assert response.status_code == 200, response.text
    return response.json()["access_token"]


def _decode(token: str) -> dict:
    return pyjwt.decode(
        token,
        get_settings().jwt_secret,
        algorithms=["HS256"],
    )


def _register(
    client,
    *,
    email: str = "admin@acme.example.com",
    organization_name: str = "Acme",
) -> dict:
    return register_and_verify(
        client,
        email=email,
        password=PASSWORD,
        organization_name=organization_name,
    )


def _create_recruiter(
    client,
    admin_token: str,
    *,
    email: str = "recruiter@acme.example.com",
) -> dict:
    response = client.post(
        "/users",
        headers=_headers(admin_token),
        json={"email": email, "password": PASSWORD, "role": "recruiter"},
    )
    assert response.status_code == 201, response.text
    return response.json()


def _active_sessions(db_session, user_id: uuid.UUID) -> list[UserSession]:
    db_session.expire_all()
    return list(
        db_session.scalars(
            select(UserSession)
            .where(UserSession.user_id == user_id)
            .order_by(UserSession.created_at.desc())
        )
    )


def test_account_returns_safe_profile_and_organization_information(client):
    created = _register(client)
    token = _login(client)

    assert client.get("/auth/account").status_code == 401

    response = client.get("/auth/account", headers=_headers(token))
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["id"] == created["id"]
    assert body["org_id"] == created["org_id"]
    assert body["email"] == "admin@acme.example.com"
    assert body["role"] == "admin"
    assert body["organization"] == {
        "id": created["org_id"],
        "name": "Acme",
    }
    assert body["email_verified"] is True
    assert body["email_verified_at"] is not None
    assert body["created_at"]
    assert "password" not in response.text.lower()
    assert "token" not in response.text.lower()


def test_account_supports_legacy_jwt_compatibility(client):
    created = _register(client)
    legacy_token = create_access_token(
        user_id=uuid.UUID(created["id"]),
        org_id=uuid.UUID(created["org_id"]),
        role="admin",
    )

    response = client.get("/auth/account", headers=_headers(legacy_token))
    assert response.status_code == 200, response.text
    assert response.json()["email"] == "admin@acme.example.com"


def test_sessions_lists_only_active_owned_sessions_and_marks_current(
    client, db_session
):
    created = _register(client)
    token_one = _login(client)
    token_two = _login(client)
    sid_one = uuid.UUID(_decode(token_one)["sid"])
    sid_two = uuid.UUID(_decode(token_two)["sid"])
    user_id = uuid.UUID(created["id"])
    org_id = uuid.UUID(created["org_id"])

    _register(client, email="admin@globex.example.com", organization_name="Globex")
    other_org_token = _login(client, "admin@globex.example.com")
    assert client.get("/auth/me", headers=_headers(other_org_token)).status_code == 200

    now = datetime.now(timezone.utc)
    db_session.add_all(
        [
            UserSession(
                org_id=org_id,
                user_id=user_id,
                created_at=now - timedelta(days=2),
                expires_at=now - timedelta(seconds=1),
                last_used_at=now - timedelta(days=2),
            ),
            UserSession(
                org_id=org_id,
                user_id=user_id,
                created_at=now - timedelta(days=1),
                expires_at=now + timedelta(days=1),
                revoked_at=now - timedelta(hours=1),
                last_used_at=now - timedelta(days=1),
            ),
        ]
    )
    db_session.commit()

    assert client.get("/auth/sessions").status_code == 401

    response = client.get("/auth/sessions", headers=_headers(token_two))
    assert response.status_code == 200, response.text
    body = response.json()
    assert {item["id"] for item in body} == {str(sid_one), str(sid_two)}
    assert len(body) == 2
    assert {item["id"]: item["is_current"] for item in body} == {
        str(sid_one): False,
        str(sid_two): True,
    }
    for item in body:
        assert set(item) == {
            "id",
            "created_at",
            "last_used_at",
            "expires_at",
            "is_current",
        }
    serialized = response.text.lower()
    assert "access_token" not in serialized
    assert "refresh_token" not in serialized
    assert "password" not in serialized


def test_sessions_with_legacy_jwt_are_compatible_but_have_no_current_marker(
    client,
):
    created = _register(client)
    normal_token = _login(client)
    legacy_token = create_access_token(
        user_id=uuid.UUID(created["id"]),
        org_id=uuid.UUID(created["org_id"]),
        role="admin",
    )

    response = client.get("/auth/sessions", headers=_headers(legacy_token))
    assert response.status_code == 200, response.text
    body = response.json()
    assert len(body) == 1
    assert body[0]["id"] == _decode(normal_token)["sid"]
    assert body[0]["is_current"] is False


def test_revoke_session_revokes_only_requested_owned_session(client, db_session):
    created = _register(client)
    token_one = _login(client)
    token_two = _login(client)
    sid_one = _decode(token_one)["sid"]
    sid_two = _decode(token_two)["sid"]
    user_id = uuid.UUID(created["id"])

    assert client.delete(f"/auth/sessions/{sid_one}").status_code == 401

    response = client.delete(
        f"/auth/sessions/{sid_one}",
        headers=_headers(token_two),
    )
    assert response.status_code == 204, response.text
    assert response.content == b""

    assert client.get("/auth/me", headers=_headers(token_one)).status_code == 401
    assert client.get("/auth/me", headers=_headers(token_two)).status_code == 200

    listing = client.get("/auth/sessions", headers=_headers(token_two))
    assert listing.status_code == 200
    assert [item["id"] for item in listing.json()] == [sid_two]

    db_session.expire_all()
    session_one = db_session.get(UserSession, uuid.UUID(sid_one))
    session_two = db_session.get(UserSession, uuid.UUID(sid_two))
    assert session_one is not None and session_one.revoked_at is not None
    assert session_two is not None and session_two.revoked_at is None
    assert session_one.user_id == user_id

    assert (
        client.delete(
            f"/auth/sessions/{sid_one}",
            headers=_headers(token_two),
        ).status_code
        == 404
    )
    assert (
        client.delete(
            f"/auth/sessions/{uuid.uuid4()}",
            headers=_headers(token_two),
        ).status_code
        == 404
    )


def test_revoke_session_rejects_cross_user_and_cross_organization_access(
    client, db_session
):
    _register(client)
    admin_token = _login(client)
    recruiter = _create_recruiter(client, admin_token)
    recruiter_token = _login(client, recruiter["email"])
    recruiter_sid = _decode(recruiter_token)["sid"]

    _register(client, email="admin@globex.example.com", organization_name="Globex")
    other_org_token = _login(client, "admin@globex.example.com")
    other_org_sid = _decode(other_org_token)["sid"]

    assert (
        client.delete(
            f"/auth/sessions/{recruiter_sid}",
            headers=_headers(admin_token),
        ).status_code
        == 404
    )
    assert (
        client.delete(
            f"/auth/sessions/{other_org_sid}",
            headers=_headers(admin_token),
        ).status_code
        == 404
    )
    assert (
        client.delete(
            f"/auth/sessions/{recruiter_sid}",
            headers=_headers(other_org_token),
        ).status_code
        == 404
    )

    assert (
        client.get("/auth/me", headers=_headers(recruiter_token)).status_code
        == 200
    )
    assert (
        client.get("/auth/me", headers=_headers(other_org_token)).status_code
        == 200
    )

    db_session.expire_all()
    recruiter_session = db_session.get(
        UserSession, uuid.UUID(recruiter_sid)
    )
    assert recruiter_session is not None
    assert recruiter_session.revoked_at is None


def test_revoking_current_session_invalidates_that_token(client):
    _register(client)
    token_one = _login(client)
    token_two = _login(client)
    sid_two = _decode(token_two)["sid"]

    response = client.delete(
        f"/auth/sessions/{sid_two}",
        headers=_headers(token_two),
    )
    assert response.status_code == 204

    assert client.get("/auth/me", headers=_headers(token_two)).status_code == 401
    assert client.get("/auth/me", headers=_headers(token_one)).status_code == 200


def test_logout_revokes_only_current_session(client, db_session):
    created = _register(client)
    token_one = _login(client)
    token_two = _login(client)
    sid_one = _decode(token_one)["sid"]
    sid_two = uuid.UUID(_decode(token_two)["sid"])

    assert client.post("/auth/logout").status_code == 401

    response = client.post("/auth/logout", headers=_headers(token_two))
    assert response.status_code == 200, response.text
    assert response.json()["message"] == "Signed out successfully."

    assert client.get("/auth/me", headers=_headers(token_two)).status_code == 401
    assert client.get("/auth/me", headers=_headers(token_one)).status_code == 200

    db_session.expire_all()
    revoked = db_session.get(UserSession, sid_two)
    assert revoked is not None
    assert revoked.revoked_at is not None
    sessions = _active_sessions(db_session, uuid.UUID(created["id"]))
    assert len(sessions) == 2
    assert {str(session.id): session.revoked_at is None for session in sessions} == {
        sid_one: True,
        str(sid_two): False,
    }


def test_logout_supports_legacy_jwt_without_revoking_other_sessions(
    client, db_session
):
    created = _register(client)
    normal_token = _login(client)
    legacy_token = create_access_token(
        user_id=uuid.UUID(created["id"]),
        org_id=uuid.UUID(created["org_id"]),
        role="admin",
    )

    response = client.post("/auth/logout", headers=_headers(legacy_token))
    assert response.status_code == 200, response.text
    assert response.json()["message"] == "Signed out successfully."

    assert client.get("/auth/me", headers=_headers(normal_token)).status_code == 200
    db_session.expire_all()
    sessions = _active_sessions(db_session, uuid.UUID(created["id"]))
    assert len(sessions) == 1
    assert sessions[0].revoked_at is None


def test_logout_all_revokes_all_user_sessions_and_increments_token_version(
    client, db_session
):
    created = _register(client)
    admin_token_one = _login(client)
    admin_token_two = _login(client)
    legacy_admin_token = create_access_token(
        user_id=uuid.UUID(created["id"]),
        org_id=uuid.UUID(created["org_id"]),
        role="admin",
    )
    recruiter = _create_recruiter(client, admin_token_one)
    recruiter_token = _login(client, recruiter["email"])

    _register(client, email="admin@globex.example.com", organization_name="Globex")
    other_org_token = _login(client, "admin@globex.example.com")

    assert client.post("/auth/logout-all").status_code == 401

    response = client.post(
        "/auth/logout-all",
        headers=_headers(admin_token_one),
    )
    assert response.status_code == 200, response.text
    assert response.json()["message"] == "Signed out of all sessions."

    assert (
        client.get("/auth/me", headers=_headers(admin_token_one)).status_code
        == 401
    )
    assert (
        client.get("/auth/me", headers=_headers(admin_token_two)).status_code
        == 401
    )
    assert (
        client.get("/auth/me", headers=_headers(legacy_admin_token)).status_code
        == 401
    )
    assert (
        client.get("/auth/me", headers=_headers(recruiter_token)).status_code
        == 200
    )
    assert (
        client.get("/auth/me", headers=_headers(other_org_token)).status_code
        == 200
    )

    db_session.expire_all()
    admin = db_session.get(User, uuid.UUID(created["id"]))
    assert admin is not None
    assert admin.token_version == 2
    admin_sessions = _active_sessions(db_session, admin.id)
    assert len(admin_sessions) == 2
    assert all(session.revoked_at is not None for session in admin_sessions)

    new_admin_token = _login(client)
    payload = _decode(new_admin_token)
    assert payload["ver"] == 2
    assert client.get("/auth/me", headers=_headers(new_admin_token)).status_code == 200


def test_change_password_rejects_wrong_current_password_and_validation(
    client, db_session, caplog
):
    created = _register(client)
    token_one = _login(client)
    token_two = _login(client)
    user_id = uuid.UUID(created["id"])

    assert (
        client.post(
            "/auth/change-password",
            json={
                "current_password": PASSWORD,
                "new_password": NEW_PASSWORD,
            },
        ).status_code
        == 401
    )

    wrong = client.post(
        "/auth/change-password",
        headers=_headers(token_two),
        json={
            "current_password": "wrong-current-password",
            "new_password": NEW_PASSWORD,
        },
    )
    assert wrong.status_code == 400
    assert wrong.json()["detail"] == "Current password is incorrect."
    assert "wrong-current-password" not in caplog.text
    assert NEW_PASSWORD not in caplog.text

    short = client.post(
        "/auth/change-password",
        headers=_headers(token_two),
        json={"current_password": PASSWORD, "new_password": "short7!"},
    )
    assert short.status_code == 422

    extra = client.post(
        "/auth/change-password",
        headers=_headers(token_two),
        json={
            "current_password": PASSWORD,
            "new_password": NEW_PASSWORD,
            "email": "attacker@example.com",
        },
    )
    assert extra.status_code == 422

    assert client.get("/auth/me", headers=_headers(token_one)).status_code == 200
    assert client.get("/auth/me", headers=_headers(token_two)).status_code == 200

    db_session.expire_all()
    user = db_session.get(User, user_id)
    assert user is not None
    assert user.token_version == 1
    assert verify_password(PASSWORD, user.password_hash)
    assert not verify_password(NEW_PASSWORD, user.password_hash)


def test_change_password_updates_hash_rotates_token_and_revokes_other_sessions(
    client, db_session
):
    created = _register(client)
    token_one = _login(client)
    token_two = _login(client)
    old_sid_one = uuid.UUID(_decode(token_one)["sid"])
    old_sid_two = uuid.UUID(_decode(token_two)["sid"])
    user_id = uuid.UUID(created["id"])

    response = client.post(
        "/auth/change-password",
        headers=_headers(token_two),
        json={
            "current_password": PASSWORD,
            "new_password": NEW_PASSWORD,
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["message"] == "Password changed successfully."
    assert body["token_type"] == "bearer"
    new_token = body["access_token"]
    assert isinstance(new_token, str) and new_token
    payload = _decode(new_token)
    assert payload["ver"] == 2
    assert payload["sid"] == str(old_sid_two)
    assert payload["sub"] == created["id"]
    assert payload["org_id"] == created["org_id"]
    assert payload["role"] == "admin"

    assert client.get("/auth/me", headers=_headers(token_one)).status_code == 401
    assert client.get("/auth/me", headers=_headers(token_two)).status_code == 401
    assert client.get("/auth/me", headers=_headers(new_token)).status_code == 200

    listing = client.get("/auth/sessions", headers=_headers(new_token))
    assert listing.status_code == 200
    listed_sessions = listing.json()
    assert len(listed_sessions) == 1
    assert listed_sessions[0]["id"] == str(old_sid_two)
    assert listed_sessions[0]["is_current"] is True
    assert listed_sessions[0]["created_at"]
    assert listed_sessions[0]["last_used_at"] is not None
    assert listed_sessions[0]["expires_at"]

    db_session.expire_all()
    user = db_session.get(User, user_id)
    assert user is not None
    assert user.token_version == 2
    assert verify_password(NEW_PASSWORD, user.password_hash)
    assert not verify_password(PASSWORD, user.password_hash)
    session_one = db_session.get(UserSession, old_sid_one)
    session_two = db_session.get(UserSession, old_sid_two)
    assert session_one is not None and session_one.revoked_at is not None
    assert session_two is not None and session_two.revoked_at is None

    old_login = client.post(
        "/auth/login",
        json={"email": "admin@acme.example.com", "password": PASSWORD},
    )
    assert old_login.status_code == 401
    new_login = client.post(
        "/auth/login",
        json={"email": "admin@acme.example.com", "password": NEW_PASSWORD},
    )
    assert new_login.status_code == 200
    assert _decode(new_login.json()["access_token"])["ver"] == 2


def test_change_password_with_legacy_jwt_creates_fresh_current_session(
    client, db_session
):
    created = _register(client)
    other_token = _login(client)
    legacy_token = create_access_token(
        user_id=uuid.UUID(created["id"]),
        org_id=uuid.UUID(created["org_id"]),
        role="admin",
    )

    response = client.post(
        "/auth/change-password",
        headers=_headers(legacy_token),
        json={
            "current_password": PASSWORD,
            "new_password": NEW_PASSWORD,
        },
    )
    assert response.status_code == 200, response.text
    new_token = response.json()["access_token"]
    payload = _decode(new_token)
    assert payload["ver"] == 2
    assert isinstance(payload["sid"], str)
    assert payload["sid"] != _decode(other_token)["sid"]

    assert client.get("/auth/me", headers=_headers(legacy_token)).status_code == 401
    assert client.get("/auth/me", headers=_headers(other_token)).status_code == 401
    assert client.get("/auth/me", headers=_headers(new_token)).status_code == 200

    db_session.expire_all()
    sessions = _active_sessions(db_session, uuid.UUID(created["id"]))
    active = [session for session in sessions if session.revoked_at is None]
    assert len(active) == 1
    assert str(active[0].id) == payload["sid"]


def test_multiple_password_changes_keep_enforcing_latest_token_version(client):
    _register(client)
    token = _login(client)

    first = client.post(
        "/auth/change-password",
        headers=_headers(token),
        json={"current_password": PASSWORD, "new_password": NEW_PASSWORD},
    )
    assert first.status_code == 200
    second_password = "third-correct-horse-battery"
    second = client.post(
        "/auth/change-password",
        headers=_headers(first.json()["access_token"]),
        json={
            "current_password": NEW_PASSWORD,
            "new_password": second_password,
        },
    )
    assert second.status_code == 200
    second_token = second.json()["access_token"]
    assert _decode(second_token)["ver"] == 3
    assert client.get("/auth/me", headers=_headers(token)).status_code == 401
    assert (
        client.get(
            "/auth/me",
            headers=_headers(first.json()["access_token"]),
        ).status_code
        == 401
    )
    assert client.get("/auth/me", headers=_headers(second_token)).status_code == 200


def test_change_password_invalidates_otps_only_on_success(client, db_session):
    from auth_helpers import request_password_reset
    from app.models import AuthOtp

    created = _register(client)
    email = created["email"]
    token = _login(client, email)
    reset_code = request_password_reset(client, email)

    failed = client.post(
        "/auth/change-password",
        headers=_headers(token),
        json={"current_password": "wrong-password", "new_password": NEW_PASSWORD},
    )
    assert failed.status_code == 400
    db_session.expire_all()
    active_after_fail = db_session.scalar(
        select(AuthOtp).where(
            AuthOtp.user_id == uuid.UUID(created["id"]),
            AuthOtp.invalidated_at.is_(None),
            AuthOtp.consumed_at.is_(None),
        )
    )
    assert active_after_fail is not None

    ok = client.post(
        "/auth/change-password",
        headers=_headers(token),
        json={"current_password": PASSWORD, "new_password": NEW_PASSWORD},
    )
    assert ok.status_code == 200, ok.text
    db_session.expire_all()
    active_after_ok = db_session.scalar(
        select(AuthOtp).where(
            AuthOtp.user_id == uuid.UUID(created["id"]),
            AuthOtp.invalidated_at.is_(None),
            AuthOtp.consumed_at.is_(None),
        )
    )
    assert active_after_ok is None

    reused_reset = client.post(
        "/auth/reset-password",
        json={"email": email, "code": reset_code, "new_password": "another-strong-password"},
    )
    assert reused_reset.status_code == 400
