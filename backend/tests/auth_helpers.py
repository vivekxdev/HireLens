from __future__ import annotations

import re

from app.services.email_service import get_captured_emails

_CODE_PATTERN = re.compile(r"(?<!\d)(\d{6})(?!\d)")


def _latest_code(email: str, *, kind: str, label: str) -> str:
    normalized = email.strip().lower()
    emails = [
        message
        for message in get_captured_emails()
        if message.to == normalized and message.kind == kind
    ]
    assert emails, f"No {label} email captured for {normalized}"
    match = _CODE_PATTERN.search(emails[-1].text_body)
    assert match is not None, f"No {label} code found for {normalized}"
    return match.group(1)


def latest_verification_code(email: str) -> str:
    return _latest_code(email, kind="email_verification", label="verification")


def latest_password_reset_code(email: str) -> str:
    return _latest_code(email, kind="password_reset", label="password reset")


def request_password_reset(client, email: str) -> str:
    normalized = email.strip().lower()
    response = client.post(
        "/auth/forgot-password",
        json={"email": normalized},
    )
    assert response.status_code == 202, response.text
    return latest_password_reset_code(normalized)


def verify_email(client, email: str) -> dict[str, str]:
    normalized = email.strip().lower()
    code = latest_verification_code(normalized)
    response = client.post(
        "/auth/verify-email",
        json={"email": normalized, "code": code},
    )
    assert response.status_code == 200, response.text
    return response.json()


REGISTER_GENERIC_MESSAGE = (
    "Check your email for a verification code if this address is eligible to register."
)


def fetch_user_dict(client, email: str) -> dict:
    from sqlalchemy import select

    from app.db.session import get_db
    from app.models import User

    override = client.app.dependency_overrides[get_db]
    gen = override()
    db = next(gen)
    try:
        user = db.scalar(select(User).where(User.email == email.strip().lower()))
        assert user is not None, f"User not found for {email}"
        return {
            "id": str(user.id),
            "org_id": str(user.org_id),
            "email": user.email,
            "first_name": user.first_name,
            "role": user.role,
            "created_at": user.created_at.isoformat(),
        }
    finally:
        try:
            next(gen)
        except StopIteration:
            pass


def register_and_verify(
    client,
    *,
    email: str = "admin@acme.example.com",
    password: str = "correct-horse-battery",
    organization_name: str = "Acme",
) -> dict:
    response = client.post(
        "/auth/register",
        json={
            "email": email,
            "password": password,
            "organization_name": organization_name,
        },
    )
    assert response.status_code == 202, response.text
    assert response.json() == {"message": REGISTER_GENERIC_MESSAGE}
    verify_email(client, email)
    return fetch_user_dict(client, email)
