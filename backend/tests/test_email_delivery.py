from __future__ import annotations

import logging
import smtplib
import uuid
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from sqlalchemy import func, select

from auth_helpers import latest_verification_code
from app.core.config import Settings
from app.models import AuthOtp, AuthRateLimit, Organization, User
from app.services import email_service
from app.services.auth_rate_limit_service import rate_limit_key
from app.services.disposable_email import is_disposable_email
from app.services.email_service import (
    EmailDeliveryError,
    clear_captured_emails,
    get_captured_emails,
    resolve_active_email_provider,
    send_password_reset_email,
    send_verification_email,
)

STRONG_TEST_JWT_SECRET = "test-only-config-secret-0123456789abcdef"
PASSWORD = "correct-horse-battery"


def _settings(**overrides) -> Settings:
    values = {"_env_file": None, "jwt_secret": STRONG_TEST_JWT_SECRET}
    values.update(overrides)
    return Settings(**values)


def test_test_environment_captures_email_without_smtp():
    clear_captured_emails()
    send_verification_email(
        "  Admin@Acme.EXAMPLE.COM ",
        "123456",
        expires_minutes=10,
        settings=_settings(app_env="test"),
    )
    captured = get_captured_emails()
    assert len(captured) == 1
    assert captured[0].to == "admin@acme.example.com"
    assert captured[0].kind == "email_verification"
    assert "HireLens" in captured[0].subject
    assert "123456" in captured[0].text_body
    assert "123456" in captured[0].html_body
    assert "10 minutes" in captured[0].text_body
    clear_captured_emails()
    assert get_captured_emails() == []


def test_test_environment_captures_password_reset_email_without_smtp():
    clear_captured_emails()
    send_password_reset_email(
        "  User@Acme.EXAMPLE.COM ",
        "789012",
        expires_minutes=10,
        settings=_settings(app_env="test"),
    )
    captured = get_captured_emails()
    assert len(captured) == 1
    assert captured[0].to == "user@acme.example.com"
    assert captured[0].kind == "password_reset"
    assert "HireLens" in captured[0].subject
    assert "password reset" in captured[0].subject.lower()
    assert "789012" in captured[0].text_body
    assert "789012" in captured[0].html_body
    assert "10 minutes" in captured[0].text_body
    assert "If you did not request a password reset" in captured[0].text_body
    clear_captured_emails()
    assert get_captured_emails() == []


def test_development_without_smtp_does_not_log_password_reset_code(caplog):
    clear_captured_emails()
    settings = _settings(app_env="development")
    with caplog.at_level(logging.DEBUG, logger="app.services.email_service"):
        with pytest.raises(EmailDeliveryError, match="not configured"):
            send_password_reset_email(
                "dev@example.com",
                "987654",
                expires_minutes=10,
                settings=settings,
            )
    assert get_captured_emails() == []
    messages = "\n".join(record.getMessage() for record in caplog.records)
    assert "987654" not in messages
    assert "password reset code" not in messages.lower()


def test_password_reset_smtp_failure_uses_reset_specific_message(monkeypatch):
    class FailingSMTP:
        def __init__(self, host, port, timeout):
            self.host = host
            self.port = port
            self.timeout = timeout

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def starttls(self, *, context):
            return None

        def login(self, username, password):
            return None

        def send_message(self, message):
            raise smtplib.SMTPException("smtp failure")

    monkeypatch.setattr(smtplib, "SMTP", FailingSMTP)
    settings = _settings(
        app_env="development",
        smtp_host="smtp.example.com",
        smtp_username="mailer@example.com",
        smtp_password="never-leak-this-password",
        smtp_from_email="no-reply@example.com",
    )
    with pytest.raises(EmailDeliveryError) as exc_info:
        send_password_reset_email(
            "user@example.com",
            "654321",
            expires_minutes=10,
            settings=settings,
        )
    assert "Unable to send password reset email" in str(exc_info.value)
    assert "never-leak-this-password" not in str(exc_info.value)
    assert "654321" not in str(exc_info.value)


def test_development_without_provider_raises_and_never_logs_verification_otp(caplog):
    clear_captured_emails()
    settings = _settings(app_env="development")
    with caplog.at_level(logging.DEBUG, logger="app.services.email_service"):
        with pytest.raises(EmailDeliveryError, match="not configured"):
            send_verification_email(
                "dev@example.com",
                "654321",
                expires_minutes=10,
                settings=settings,
            )
    assert get_captured_emails() == []
    messages = "\n".join(record.getMessage() for record in caplog.records)
    assert "654321" not in messages
    assert "no email provider configured" in messages.lower()


def test_resend_api_delivers_verification_email_without_leaking_secrets(
    monkeypatch, caplog
):
    captured_request: dict = {}

    class FakeClient:
        def __init__(self, *, timeout):
            captured_request["timeout"] = timeout

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def post(self, url, *, json, headers):
            captured_request["url"] = url
            captured_request["json"] = json
            captured_request["headers"] = headers
            return httpx.Response(200, json={"id": "msg_test_123"})

    monkeypatch.setattr(httpx, "Client", FakeClient)
    api_key = "re_never_leak_this_key_999"
    otp_code = "482910"
    settings = _settings(
        app_env="production",
        database_url="postgresql+psycopg://hirelens:strong-prod-secret@db.internal:5432/hirelens",
        trusted_hosts=["api.hirelens.example"],
        cors_origins=["https://app.hirelens.example"],
        frontend_base_url="https://app.hirelens.example",
        email_provider="resend",
        resend_api_key=api_key,
        email_from_email="no-reply@hirelens.example",
        email_from_name="HireLens",
        email_timeout_seconds=12.0,
    )
    with caplog.at_level(logging.INFO, logger="app.services.email_service"):
        send_verification_email(
            "User@HireLens.Example",
            otp_code,
            expires_minutes=10,
            settings=settings,
        )

    assert captured_request["url"] == "https://api.resend.com/emails"
    assert captured_request["timeout"] == 12.0
    assert captured_request["headers"]["Authorization"] == f"Bearer {api_key}"
    assert captured_request["json"]["to"] == ["user@hirelens.example"]
    assert "no-reply@hirelens.example" in captured_request["json"]["from"]
    assert otp_code in captured_request["json"]["text"]
    assert otp_code in captured_request["json"]["html"]
    logs = "\n".join(record.getMessage() for record in caplog.records)
    assert "msg_test_123" in logs
    assert api_key not in logs
    assert otp_code not in logs


@pytest.mark.parametrize(
    "failure_mode",
    ["timeout", "http_error", "rejected_422"],
)
def test_resend_failures_raise_safe_error_without_leaking_key_or_otp(
    monkeypatch, caplog, failure_mode
):
    class FailingClient:
        def __init__(self, *, timeout):
            self.timeout = timeout

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def post(self, url, *, json, headers):
            if failure_mode == "timeout":
                raise httpx.ReadTimeout("timed out")
            if failure_mode == "http_error":
                raise httpx.ConnectError("connection reset")
            return httpx.Response(422, json={"message": "invalid sender secret"})

    monkeypatch.setattr(httpx, "Client", FailingClient)
    api_key = "re_secret_failure_key_777"
    otp_code = "901234"
    settings = _settings(
        app_env="development",
        email_provider="resend",
        resend_api_key=api_key,
        email_from_email="no-reply@hirelens.example",
    )
    with caplog.at_level(logging.WARNING, logger="app.services.email_service"):
        with pytest.raises(EmailDeliveryError) as exc_info:
            send_password_reset_email(
                "user@example.com",
                otp_code,
                expires_minutes=10,
                settings=settings,
            )

    assert "Unable to send password reset email" in str(exc_info.value)
    assert api_key not in str(exc_info.value)
    assert otp_code not in str(exc_info.value)
    logs = "\n".join(record.getMessage() for record in caplog.records)
    assert api_key not in logs
    assert otp_code not in logs


def test_password_reset_email_includes_safe_link_without_code_in_url():
    clear_captured_emails()
    settings = _settings(
        app_env="test",
        frontend_base_url="https://app.hirelens.example",
    )
    code = "556677"
    send_password_reset_email(
        "user+tag@example.com",
        code,
        expires_minutes=10,
        settings=settings,
    )
    captured = get_captured_emails()
    assert len(captured) == 1
    expected_url = "https://app.hirelens.example/reset-password?email=user%2Btag%40example.com"
    assert expected_url in captured[0].text_body
    assert expected_url in captured[0].html_body
    assert f"code={code}" not in captured[0].text_body
    assert f"code={code}" not in captured[0].html_body
    clear_captured_emails()


def test_provider_resolution_precedence():
    both = _settings(
        email_provider="auto",
        resend_api_key="re_123",
        email_from_email="no-reply@example.com",
        smtp_host="smtp.example.com",
        smtp_from_email="no-reply@example.com",
    )
    assert resolve_active_email_provider(both) == "resend"
    assert resolve_active_email_provider(both.model_copy(update={"email_provider": "smtp"})) == "smtp"
    assert resolve_active_email_provider(_settings(email_provider="resend")) is None


@pytest.mark.parametrize(
    "email",
    [
        "fake@mailinator.com",
        "temp@sub.yopmail.com",
        "USER@TEMPMAIL.COM",
        "throwaway@10minutemail.com",
        "bot@guerrillamail.com",
    ],
)
def test_register_rejects_disposable_email_domains(client, db_session, email):
    response = client.post(
        "/auth/register",
        json={
            "email": email,
            "password": PASSWORD,
            "organization_name": "Disposable Co",
        },
    )
    assert response.status_code == 422
    assert "disposable" in response.json()["detail"].lower()
    assert db_session.scalar(select(func.count()).select_from(User)) == 0
    assert db_session.scalar(select(func.count()).select_from(Organization)) == 0
    assert db_session.scalar(select(func.count()).select_from(AuthOtp)) == 0


def test_disposable_email_helper_allows_legitimate_and_supports_extra_domains():
    for legit in (
        "person@gmail.com",
        "user@outlook.com",
        "name@yahoo.com",
        "founder@acme-company.io",
        "team@proton.me",
    ):
        assert is_disposable_email(legit) is False

    assert is_disposable_email("x@custom-burn.test", extra_domains=["custom-burn.test"]) is True
    assert is_disposable_email("x@sub.custom-burn.test", extra_domains=["custom-burn.test"]) is True


def test_register_fails_fast_when_email_provider_unconfigured(
    client, db_session, monkeypatch
):
    monkeypatch.setattr(
        "app.api.routes.auth.is_email_delivery_configured",
        lambda _settings=None: False,
    )
    response = client.post(
        "/auth/register",
        json={
            "email": "real@acme.example.com",
            "password": PASSWORD,
            "organization_name": "Acme",
        },
    )
    assert response.status_code == 503
    assert "not configured" in response.json()["detail"].lower()
    assert db_session.scalar(select(func.count()).select_from(User)) == 0
    assert db_session.scalar(select(func.count()).select_from(Organization)) == 0
    assert db_session.scalar(select(func.count()).select_from(AuthOtp)) == 0
    assert db_session.scalar(select(func.count()).select_from(AuthRateLimit)) == 0


def test_development_smtp_starttls_delivers_message(monkeypatch):
    instances = []

    class FakeSMTP:
        def __init__(self, host, port, timeout):
            self.host = host
            self.port = port
            self.timeout = timeout
            self.starttls_context = None
            self.login_args = None
            self.sent_message = None
            self.closed = False
            instances.append(self)

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            self.closed = True
            return False

        def starttls(self, *, context):
            self.starttls_context = context

        def login(self, username, password):
            self.login_args = (username, password)

        def send_message(self, message):
            self.sent_message = message

    monkeypatch.setattr(smtplib, "SMTP", FakeSMTP)
    settings = _settings(
        app_env="development",
        smtp_host="smtp.example.com",
        smtp_port=587,
        smtp_username="mailer@example.com",
        smtp_password="super-secret-smtp-password",
        smtp_use_tls=True,
        smtp_use_ssl=False,
        smtp_from_email="no-reply@example.com",
        smtp_from_name="HireLens",
    )
    send_verification_email(
        "candidate@example.com",
        "112233",
        expires_minutes=10,
        settings=settings,
    )
    assert len(instances) == 1
    smtp = instances[0]
    assert smtp.host == "smtp.example.com"
    assert smtp.port == 587
    assert smtp.timeout == 10.0
    assert smtp.starttls_context is not None
    assert smtp.login_args == ("mailer@example.com", "super-secret-smtp-password")
    assert smtp.sent_message is not None
    assert smtp.closed is True
    assert smtp.sent_message["To"] == "candidate@example.com"
    assert "no-reply@example.com" in smtp.sent_message["From"]
    assert "112233" in smtp.sent_message.as_string()
    assert "super-secret-smtp-password" not in smtp.sent_message.as_string()
    assert get_captured_emails() == []


def test_development_smtp_ssl_delivers_message(monkeypatch):
    instances = []

    class FakeSMTPSSL:
        def __init__(self, host, port, timeout, context):
            self.host = host
            self.port = port
            self.timeout = timeout
            self.tls_context = context
            self.login_args = None
            self.sent_message = None
            instances.append(self)

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def login(self, username, password):
            self.login_args = (username, password)

        def send_message(self, message):
            self.sent_message = message

    monkeypatch.setattr(smtplib, "SMTP_SSL", FakeSMTPSSL)
    settings = _settings(
        app_env="development",
        smtp_host="smtp.example.com",
        smtp_port=465,
        smtp_use_tls=False,
        smtp_use_ssl=True,
        smtp_from_email="no-reply@example.com",
    )
    send_verification_email(
        "ssl@example.com",
        "445566",
        expires_minutes=10,
        settings=settings,
    )
    assert len(instances) == 1
    smtp = instances[0]
    assert smtp.host == "smtp.example.com"
    assert smtp.port == 465
    assert smtp.tls_context is not None
    assert smtp.login_args is None
    assert smtp.sent_message is not None
    assert "445566" in smtp.sent_message.as_string()


def test_smtp_failure_is_wrapped_without_leaking_credentials(monkeypatch):
    class FailingSMTP:
        def __init__(self, host, port, timeout):
            self.host = host
            self.port = port
            self.timeout = timeout

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def starttls(self, *, context):
            return None

        def login(self, username, password):
            raise smtplib.SMTPAuthenticationError(535, b"authentication failed")

        def send_message(self, message):
            raise AssertionError("send_message should not run")

    monkeypatch.setattr(smtplib, "SMTP", FailingSMTP)
    settings = _settings(
        app_env="development",
        smtp_host="smtp.example.com",
        smtp_username="mailer@example.com",
        smtp_password="never-leak-this-password",
        smtp_from_email="no-reply@example.com",
    )
    with pytest.raises(EmailDeliveryError) as exc_info:
        send_verification_email(
            "user@example.com",
            "123456",
            expires_minutes=10,
            settings=settings,
        )
    assert "never-leak-this-password" not in str(exc_info.value)
    assert "Unable to send verification email" in str(exc_info.value)


def test_production_runtime_guard_rejects_missing_smtp_configuration():
    settings = _settings(app_env="development").model_copy(
        update={
            "app_env": "production",
            "smtp_host": None,
            "smtp_from_email": None,
        }
    )
    with pytest.raises(EmailDeliveryError, match="not configured"):
        send_verification_email(
            "user@example.com",
            "123456",
            expires_minutes=10,
            settings=settings,
        )


def test_register_returns_503_and_rolls_back_when_delivery_fails(
    client, db_session, monkeypatch
):
    def fail_delivery(*args, **kwargs):
        raise EmailDeliveryError(
            "Unable to send verification email right now. Please try again later."
        )

    monkeypatch.setattr("app.api.routes.auth.send_verification_email", fail_delivery)
    response = client.post(
        "/auth/register",
        json={
            "email": "admin@acme.example.com",
            "password": PASSWORD,
            "organization_name": "Acme",
        },
    )
    assert response.status_code == 202
    assert response.json() == {
        "message": "Check your email for a verification code if this address is eligible to register."
    }
    assert db_session.scalar(select(func.count()).select_from(User)) == 0
    assert db_session.scalar(select(func.count()).select_from(Organization)) == 0
    assert db_session.scalar(select(func.count()).select_from(AuthOtp)) == 0


def test_resend_failure_keeps_previous_otp_active(client, db_session, monkeypatch):
    created_response = client.post(
        "/auth/register",
        json={
            "email": "admin@acme.example.com",
            "password": PASSWORD,
            "organization_name": "Acme",
        },
    )
    assert created_response.status_code == 202
    from auth_helpers import fetch_user_dict

    created_user = fetch_user_dict(client, "admin@acme.example.com")
    email = created_user["email"]
    code = latest_verification_code(email)
    otp = db_session.scalar(
        select(AuthOtp).where(AuthOtp.user_id == uuid.UUID(created_user["id"]))
    )
    assert otp is not None
    otp_id = otp.id

    cooldown_key = rate_limit_key("verification_email_cooldown", email)
    cooldown_row = db_session.get(AuthRateLimit, cooldown_key)
    assert cooldown_row is not None
    cooldown_row.window_start = datetime.now(timezone.utc) - timedelta(seconds=61)
    db_session.commit()

    def fail_delivery(*args, **kwargs):
        raise EmailDeliveryError("Unable to send verification email right now.")

    monkeypatch.setattr("app.api.routes.auth.send_verification_email", fail_delivery)
    failed = client.post("/auth/resend-verification", json={"email": email})
    assert failed.status_code == 202
    assert failed.json() == {
        "message": "If that email address requires verification, a new code has been sent."
    }
    db_session.expire_all()
    preserved = db_session.get(AuthOtp, otp_id)
    assert preserved is not None
    assert preserved.invalidated_at is None
    active_count = db_session.scalar(
        select(func.count())
        .select_from(AuthOtp)
        .where(
            AuthOtp.user_id == uuid.UUID(created_user["id"]),
            AuthOtp.consumed_at.is_(None),
            AuthOtp.invalidated_at.is_(None),
        )
    )
    assert active_count == 1

    verified = client.post(
        "/auth/verify-email",
        json={"email": email, "code": code},
    )
    assert verified.status_code == 200, verified.text
