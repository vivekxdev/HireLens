from __future__ import annotations

import logging
import smtplib
import ssl
from dataclasses import dataclass
from datetime import datetime, timezone
from email.message import EmailMessage
from email.utils import formataddr

from app.core.config import Settings, get_settings

logger = logging.getLogger(__name__)


class EmailDeliveryError(RuntimeError):
    """Raised when an email cannot be delivered safely."""


@dataclass(frozen=True)
class CapturedEmail:
    to: str
    subject: str
    text_body: str
    html_body: str
    kind: str
    captured_at: datetime


_CAPTURED_EMAILS: list[CapturedEmail] = []


def clear_captured_emails() -> None:
    _CAPTURED_EMAILS.clear()


def get_captured_emails() -> list[CapturedEmail]:
    return list(_CAPTURED_EMAILS)


def _build_verification_email(
    *,
    to_email: str,
    code: str,
    expires_minutes: int,
    settings: Settings,
) -> tuple[EmailMessage, str, str]:
    from_email = settings.smtp_from_email or "no-reply@hirelens.local"
    subject = f"{settings.smtp_from_name}: Your HireLens verification code"
    text_body = (
        "Hello,\n\n"
        "Use this code to verify your email address for HireLens:\n\n"
        f"{code}\n\n"
        f"This code expires in {expires_minutes} minutes. "
        "If you did not create a HireLens account, you can ignore this email.\n"
    )
    html_body = (
        "<html><body>"
        "<p>Hello,</p>"
        "<p>Use this code to verify your email address for HireLens:</p>"
        f'<p style="font-size:24px;font-weight:700;letter-spacing:4px">{code}</p>'
        f"<p>This code expires in {expires_minutes} minutes. "
        "If you did not create a HireLens account, you can ignore this email.</p>"
        "</body></html>"
    )

    message = EmailMessage()
    message["From"] = formataddr((settings.smtp_from_name, from_email))
    message["To"] = to_email
    message["Subject"] = subject
    message.set_content(text_body)
    message.add_alternative(html_body, subtype="html")
    return message, text_body, html_body


def _build_password_reset_email(
    *,
    to_email: str,
    code: str,
    expires_minutes: int,
    settings: Settings,
) -> tuple[EmailMessage, str, str]:
    from_email = settings.smtp_from_email or "no-reply@hirelens.local"
    subject = f"{settings.smtp_from_name}: Your HireLens password reset code"
    text_body = (
        "Hello,\n\n"
        "Use this code to reset your HireLens password:\n\n"
        f"{code}\n\n"
        f"This code expires in {expires_minutes} minutes. "
        "If you did not request a password reset, you can ignore this email.\n"
    )
    html_body = (
        "<html><body>"
        "<p>Hello,</p>"
        "<p>Use this code to reset your HireLens password:</p>"
        f'<p style="font-size:24px;font-weight:700;letter-spacing:4px">{code}</p>'
        f"<p>This code expires in {expires_minutes} minutes. "
        "If you did not request a password reset, you can ignore this email.</p>"
        "</body></html>"
    )

    message = EmailMessage()
    message["From"] = formataddr((settings.smtp_from_name, from_email))
    message["To"] = to_email
    message["Subject"] = subject
    message.set_content(text_body)
    message.add_alternative(html_body, subtype="html")
    return message, text_body, html_body


def _send_via_smtp(
    settings: Settings,
    message: EmailMessage,
    *,
    failure_detail: str,
) -> None:
    host = settings.smtp_host
    from_email = settings.smtp_from_email
    if not host or not from_email:
        raise EmailDeliveryError("Email delivery is not configured")

    context = ssl.create_default_context()
    try:
        if settings.smtp_use_ssl:
            with smtplib.SMTP_SSL(
                host,
                settings.smtp_port,
                timeout=settings.smtp_timeout_seconds,
                context=context,
            ) as smtp:
                if settings.smtp_username and settings.smtp_password:
                    smtp.login(settings.smtp_username, settings.smtp_password)
                smtp.send_message(message)
        else:
            with smtplib.SMTP(
                host,
                settings.smtp_port,
                timeout=settings.smtp_timeout_seconds,
            ) as smtp:
                if settings.smtp_use_tls:
                    smtp.starttls(context=context)
                if settings.smtp_username and settings.smtp_password:
                    smtp.login(settings.smtp_username, settings.smtp_password)
                smtp.send_message(message)
    except (smtplib.SMTPException, OSError) as exc:
        logger.warning("SMTP delivery failed for %s", message["To"])
        raise EmailDeliveryError(failure_detail) from exc


def _deliver_email(
    *,
    settings: Settings,
    to_email: str,
    message: EmailMessage,
    text_body: str,
    html_body: str,
    kind: str,
    failure_detail: str,
    development_console_log: tuple[str, tuple[object, ...]] | None = None,
) -> None:
    if settings.app_env == "test":
        _CAPTURED_EMAILS.append(
            CapturedEmail(
                to=to_email,
                subject=str(message["Subject"]),
                text_body=text_body,
                html_body=html_body,
                kind=kind,
                captured_at=datetime.now(timezone.utc),
            )
        )
        return

    if settings.app_env == "production":
        if (
            not settings.smtp_host
            or not settings.smtp_from_email
            or not (settings.smtp_use_tls or settings.smtp_use_ssl)
        ):
            raise EmailDeliveryError("Email delivery is not configured")
        _send_via_smtp(settings, message, failure_detail=failure_detail)
        return

    if settings.smtp_host and settings.smtp_from_email:
        _send_via_smtp(settings, message, failure_detail=failure_detail)
        return

    if development_console_log is not None:
        log_format, log_args = development_console_log
        logger.info(log_format, *log_args)
        return

    raise EmailDeliveryError("Email delivery is not configured")


def send_verification_email(
    to_email: str,
    code: str,
    *,
    expires_minutes: int,
    settings: Settings | None = None,
) -> None:
    resolved_settings = settings if settings is not None else get_settings()
    normalized_recipient = to_email.strip().lower()
    message, text_body, html_body = _build_verification_email(
        to_email=normalized_recipient,
        code=code,
        expires_minutes=expires_minutes,
        settings=resolved_settings,
    )
    _deliver_email(
        settings=resolved_settings,
        to_email=normalized_recipient,
        message=message,
        text_body=text_body,
        html_body=html_body,
        kind="email_verification",
        failure_detail=(
            "Unable to send verification email right now. Please try again later."
        ),
        development_console_log=(
            "Development email delivery to %s: verification code %s "
            "(expires in %s minutes)",
            (normalized_recipient, code, expires_minutes),
        ),
    )


def send_password_reset_email(
    to_email: str,
    code: str,
    *,
    expires_minutes: int,
    settings: Settings | None = None,
) -> None:
    resolved_settings = settings if settings is not None else get_settings()
    normalized_recipient = to_email.strip().lower()
    message, text_body, html_body = _build_password_reset_email(
        to_email=normalized_recipient,
        code=code,
        expires_minutes=expires_minutes,
        settings=resolved_settings,
    )
    _deliver_email(
        settings=resolved_settings,
        to_email=normalized_recipient,
        message=message,
        text_body=text_body,
        html_body=html_body,
        kind="password_reset",
        failure_detail=(
            "Unable to send password reset email right now. Please try again later."
        ),
        development_console_log=None,
    )
