from __future__ import annotations

import html
import logging
import smtplib
import ssl
from dataclasses import dataclass
from datetime import datetime, timezone
from email.message import EmailMessage
from email.utils import formataddr
from urllib.parse import quote

import httpx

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


def _recipient_domain(email: str) -> str:
    _, sep, domain = email.rpartition("@")
    return domain if sep else "unknown"


def resolve_active_email_provider(settings: Settings) -> str | None:
    """Return the active provider ('resend', 'smtp') or None if unconfigured."""
    resend_ready = bool(settings.resend_api_key and settings.email_from_email)
    smtp_ready = bool(settings.smtp_host and settings.smtp_from_email)

    if settings.email_provider == "resend":
        return "resend" if resend_ready else None
    if settings.email_provider == "smtp":
        return "smtp" if smtp_ready else None
    # "auto": prefer Resend HTTPS API when configured, then SMTP fallback.
    if resend_ready:
        return "resend"
    if smtp_ready:
        return "smtp"
    return None


def is_email_delivery_configured(settings: Settings | None = None) -> bool:
    """Return True when real delivery or test capture is ready."""
    resolved = settings if settings is not None else get_settings()
    if resolved.app_env == "test":
        return True
    return resolve_active_email_provider(resolved) is not None


def _build_reset_url(settings: Settings, to_email: str) -> str:
    # Include only the normalized email for UX prefill; never put OTP/tokens in URLs.
    return f"{settings.frontend_base_url}/reset-password?email={quote(to_email, safe='')}"


def _build_sender(settings: Settings, provider: str | None) -> tuple[str, str]:
    if provider == "resend":
        return (
            settings.email_from_name or settings.smtp_from_name,
            settings.email_from_email or "no-reply@hirelens.local",
        )
    if provider == "smtp":
        return (
            settings.smtp_from_name or settings.email_from_name,
            settings.smtp_from_email or settings.email_from_email or "no-reply@hirelens.local",
        )
    return (
        settings.email_from_name or settings.smtp_from_name,
        settings.email_from_email or settings.smtp_from_email or "no-reply@hirelens.local",
    )


def _render_html_shell(title: str, inner_html: str) -> str:
    escaped_title = html.escape(title)
    return (
        "<!doctype html>"
        '<html><body style="margin:0;padding:24px;background:#f8fafc;'
        "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;"
        'color:#0f172a;">'
        '<div style="max-width:480px;margin:0 auto;background:#ffffff;'
        'border:1px solid #e2e8f0;border-radius:12px;padding:32px;">'
        f'<h1 style="margin:0 0 16px;font-size:20px;font-weight:600;color:#0f172a;">{escaped_title}</h1>'
        f"{inner_html}"
        '<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #e2e8f0;'
        'font-size:12px;color:#64748b;">Sent by HireLens · AI-assisted, recruiter-led hiring.</p>'
        "</div></body></html>"
    )


def _build_verification_email(
    *,
    to_email: str,
    code: str,
    expires_minutes: int,
    settings: Settings,
    provider: str | None,
) -> tuple[EmailMessage, str, str, str, str]:
    from_name, from_email = _build_sender(settings, provider)
    subject = f"{from_name}: Your HireLens verification code"
    text_body = (
        "Hello,\n\n"
        "Use this 6-digit code to verify your email address for HireLens:\n\n"
        f"{code}\n\n"
        f"This code expires in {expires_minutes} minutes. "
        "If you did not create a HireLens account, you can ignore this email.\n"
    )
    inner_html = (
        '<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">'
        "Use this 6-digit code to verify your email address for HireLens:</p>"
        '<div style="margin:20px 0;padding:16px;background:#eef2ff;border:1px solid #c7d2fe;'
        'border-radius:10px;text-align:center;">'
        f'<span style="font-size:28px;font-weight:700;letter-spacing:8px;color:#4f46e5;">{html.escape(code)}</span>'
        "</div>"
        f'<p style="margin:0;font-size:13px;line-height:1.6;color:#475569;">'
        f"This code expires in {expires_minutes} minutes. "
        "If you did not create a HireLens account, you can safely ignore this email.</p>"
    )
    html_body = _render_html_shell("Verify your email address", inner_html)

    message = EmailMessage()
    message["From"] = formataddr((from_name, from_email))
    message["To"] = to_email
    message["Subject"] = subject
    message.set_content(text_body)
    message.add_alternative(html_body, subtype="html")
    return message, from_name, from_email, text_body, html_body


def _build_password_reset_email(
    *,
    to_email: str,
    code: str,
    expires_minutes: int,
    settings: Settings,
    provider: str | None,
) -> tuple[EmailMessage, str, str, str, str]:
    from_name, from_email = _build_sender(settings, provider)
    reset_url = _build_reset_url(settings, to_email)
    subject = f"{from_name}: Your HireLens password reset code"
    text_body = (
        "Hello,\n\n"
        "Use this 6-digit code to reset your HireLens password:\n\n"
        f"{code}\n\n"
        f"Enter the code at: {reset_url}\n\n"
        f"This code expires in {expires_minutes} minutes. "
        "If you did not request a password reset, you can ignore this email.\n"
    )
    escaped_url = html.escape(reset_url, quote=True)
    inner_html = (
        '<p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">'
        "Use this 6-digit code to reset your HireLens password:</p>"
        '<div style="margin:20px 0;padding:16px;background:#eef2ff;border:1px solid #c7d2fe;'
        'border-radius:10px;text-align:center;">'
        f'<span style="font-size:28px;font-weight:700;letter-spacing:8px;color:#4f46e5;">{html.escape(code)}</span>'
        "</div>"
        '<p style="margin:0 0 16px;text-align:center;">'
        f'<a href="{escaped_url}" style="display:inline-block;padding:10px 20px;'
        'background:#4f46e5;color:#ffffff;text-decoration:none;font-size:14px;'
        'font-weight:600;border-radius:8px;">Open password reset page</a></p>'
        f'<p style="margin:0;font-size:13px;line-height:1.6;color:#475569;">'
        f"This code expires in {expires_minutes} minutes. "
        "If you did not request a password reset, you can safely ignore this email.</p>"
    )
    html_body = _render_html_shell("Reset your password", inner_html)

    message = EmailMessage()
    message["From"] = formataddr((from_name, from_email))
    message["To"] = to_email
    message["Subject"] = subject
    message.set_content(text_body)
    message.add_alternative(html_body, subtype="html")
    return message, from_name, from_email, text_body, html_body


def _send_via_resend(
    *,
    settings: Settings,
    from_name: str,
    from_email: str,
    to_email: str,
    subject: str,
    text_body: str,
    html_body: str,
    kind: str,
    failure_detail: str,
) -> None:
    api_key = settings.resend_api_key
    if not api_key or not from_email:
        raise EmailDeliveryError("Email delivery is not configured.")

    endpoint = f"{settings.resend_api_base_url}/emails"
    payload = {
        "from": formataddr((from_name, from_email)),
        "to": [to_email],
        "subject": subject,
        "text": text_body,
        "html": html_body,
    }
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    domain = _recipient_domain(to_email)

    try:
        with httpx.Client(timeout=settings.email_timeout_seconds) as client:
            response = client.post(endpoint, json=payload, headers=headers)
    except httpx.TimeoutException as exc:
        logger.warning(
            "Email delivery timed out (provider=resend, kind=%s, domain=%s)",
            kind,
            domain,
        )
        raise EmailDeliveryError(failure_detail) from exc
    except httpx.HTTPError as exc:
        logger.warning(
            "Email delivery network error (provider=resend, kind=%s, domain=%s)",
            kind,
            domain,
        )
        raise EmailDeliveryError(failure_detail) from exc

    if response.status_code < 200 or response.status_code >= 300:
        logger.warning(
            "Email delivery rejected (provider=resend, kind=%s, domain=%s, status=%s)",
            kind,
            domain,
            response.status_code,
        )
        raise EmailDeliveryError(failure_detail)

    message_id = None
    try:
        body = response.json()
        if isinstance(body, dict) and isinstance(body.get("id"), str):
            message_id = body["id"]
    except ValueError:
        message_id = None

    logger.info(
        "Email delivered (provider=resend, kind=%s, domain=%s, message_id=%s)",
        kind,
        domain,
        message_id or "unknown",
    )


def _send_via_smtp(
    settings: Settings,
    message: EmailMessage,
    *,
    kind: str,
    to_email: str,
    failure_detail: str,
) -> None:
    host = settings.smtp_host
    from_email = settings.smtp_from_email
    if not host or not from_email:
        raise EmailDeliveryError("Email delivery is not configured.")

    domain = _recipient_domain(to_email)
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
        logger.warning(
            "Email delivery failed (provider=smtp, kind=%s, domain=%s)",
            kind,
            domain,
        )
        raise EmailDeliveryError(failure_detail) from exc

    logger.info(
        "Email delivered (provider=smtp, kind=%s, domain=%s)",
        kind,
        domain,
    )


def _deliver_email(
    *,
    settings: Settings,
    provider: str | None,
    from_name: str,
    from_email: str,
    to_email: str,
    message: EmailMessage,
    text_body: str,
    html_body: str,
    kind: str,
    failure_detail: str,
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

    if provider == "resend":
        _send_via_resend(
            settings=settings,
            from_name=from_name,
            from_email=from_email,
            to_email=to_email,
            subject=str(message["Subject"]),
            text_body=text_body,
            html_body=html_body,
            kind=kind,
            failure_detail=failure_detail,
        )
        return

    if provider == "smtp":
        if settings.app_env == "production" and not (
            settings.smtp_use_tls or settings.smtp_use_ssl
        ):
            raise EmailDeliveryError("Email delivery is not configured.")
        _send_via_smtp(
            settings,
            message,
            kind=kind,
            to_email=to_email,
            failure_detail=failure_detail,
        )
        return

    logger.warning(
        "Email delivery rejected: no email provider configured (env=%s, kind=%s, domain=%s)",
        settings.app_env,
        kind,
        _recipient_domain(to_email),
    )
    raise EmailDeliveryError(
        "Email delivery is not configured. Configure RESEND_API_KEY and EMAIL_FROM_EMAIL (or SMTP settings)."
    )


def send_verification_email(
    to_email: str,
    code: str,
    *,
    expires_minutes: int,
    settings: Settings | None = None,
) -> None:
    resolved_settings = settings if settings is not None else get_settings()
    provider = resolve_active_email_provider(resolved_settings)
    normalized_recipient = to_email.strip().lower()
    message, from_name, from_email, text_body, html_body = _build_verification_email(
        to_email=normalized_recipient,
        code=code,
        expires_minutes=expires_minutes,
        settings=resolved_settings,
        provider=provider,
    )
    _deliver_email(
        settings=resolved_settings,
        provider=provider,
        from_name=from_name,
        from_email=from_email,
        to_email=normalized_recipient,
        message=message,
        text_body=text_body,
        html_body=html_body,
        kind="email_verification",
        failure_detail=(
            "Unable to send verification email right now. Please try again later."
        ),
    )


def send_team_invitation_email(
    to_email: str,
    token: str,
    *,
    organization_name: str,
    role: str,
    expires_days: int = 7,
    settings: Settings | None = None,
) -> None:
    resolved_settings = settings if settings is not None else get_settings()
    provider = resolve_active_email_provider(resolved_settings)
    normalized_recipient = to_email.strip().lower()
    from_name, from_email = _build_sender(resolved_settings, provider)
    subject = f"You're invited to join {organization_name} on HireLens"
    invite_url = (
        f"{resolved_settings.frontend_base_url}/register"
        f"?invite={quote(token, safe='')}"
    )
    text_body = (
        f"You have been invited to join {organization_name} on HireLens as a {role}.\n\n"
        f"Accept your invitation using this link (valid for {expires_days} days):\n"
        f"{invite_url}\n\n"
        "If you did not expect this invitation, you can safely ignore this email."
    )
    safe_org = html.escape(organization_name)
    safe_role = html.escape(role)
    safe_url = html.escape(invite_url, quote=True)
    html_body = (
        f"<p>You have been invited to join <strong>{safe_org}</strong> on "
        f"HireLens as a <strong>{safe_role}</strong>.</p>"
        f'<p><a href="{safe_url}">Accept invitation</a> (valid for {expires_days} days).</p>'
        "<p>If you did not expect this invitation, you can safely ignore this email.</p>"
    )
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = formataddr((from_name, from_email))
    message["To"] = normalized_recipient
    message.set_content(text_body)
    message.add_alternative(html_body, subtype="html")
    _deliver_email(
        settings=resolved_settings,
        provider=provider,
        from_name=from_name,
        from_email=from_email,
        to_email=normalized_recipient,
        message=message,
        text_body=text_body,
        html_body=html_body,
        kind="team_invitation",
        failure_detail=(
            "Unable to send invitation email right now. Please try again later."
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
    provider = resolve_active_email_provider(resolved_settings)
    normalized_recipient = to_email.strip().lower()
    message, from_name, from_email, text_body, html_body = _build_password_reset_email(
        to_email=normalized_recipient,
        code=code,
        expires_minutes=expires_minutes,
        settings=resolved_settings,
        provider=provider,
    )
    _deliver_email(
        settings=resolved_settings,
        provider=provider,
        from_name=from_name,
        from_email=from_email,
        to_email=normalized_recipient,
        message=message,
        text_body=text_body,
        html_body=html_body,
        kind="password_reset",
        failure_detail=(
            "Unable to send password reset email right now. Please try again later."
        ),
    )
