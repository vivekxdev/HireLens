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
    assert response.status_code == 201, response.text
    verify_email(client, email)
    return response.json()
