from __future__ import annotations

from collections.abc import Iterable

# Conservative blocklist of widely abused disposable / temporary email domains.
# Legitimate consumer providers (Gmail, Outlook, Yahoo, iCloud, Proton, Fastmail)
# and business domains are intentionally NOT included.
DEFAULT_DISPOSABLE_EMAIL_DOMAINS: frozenset[str] = frozenset(
    {
        "10minutemail.com",
        "10minutemail.net",
        "20minutemail.com",
        "anonbox.net",
        "burnermail.io",
        "dispostable.com",
        "dropmail.me",
        "emailondeck.com",
        "fakeinbox.com",
        "fakemailgenerator.com",
        "getairmail.com",
        "getnada.com",
        "grr.la",
        "guerrillamail.biz",
        "guerrillamail.com",
        "guerrillamail.de",
        "guerrillamail.info",
        "guerrillamail.net",
        "guerrillamail.org",
        "guerrillamailblock.com",
        "harakirimail.com",
        "inboxkitten.com",
        "jetable.org",
        "mailcatch.com",
        "maildrop.cc",
        "mailinator.com",
        "mailinator.net",
        "mailinator2.com",
        "mailnesia.com",
        "mailsac.com",
        "mintemail.com",
        "mohmal.com",
        "mytemp.email",
        "nada.email",
        "pokemail.net",
        "sharklasers.com",
        "spam4.me",
        "spamgourmet.com",
        "temp-mail.io",
        "temp-mail.org",
        "tempail.com",
        "tempinbox.com",
        "tempmail.com",
        "tempmail.net",
        "tempmailo.com",
        "throwaway.email",
        "throwawaymail.com",
        "trashmail.com",
        "trashmail.me",
        "trashmail.net",
        "trashmail.org",
        "yopmail.com",
        "yopmail.fr",
        "yopmail.net",
    }
)


def extract_email_domain(email: str) -> str:
    """Return the normalized lowercase domain part of an email address."""
    _, separator, domain = email.strip().lower().rpartition("@")
    if not separator or not domain:
        return ""
    return domain.rstrip(".")


def is_disposable_email(
    email: str,
    *,
    extra_domains: Iterable[str] = (),
) -> bool:
    """Return True if the email domain (or any parent domain) is disposable."""
    domain = extract_email_domain(email)
    if not domain:
        return False

    blocked = DEFAULT_DISPOSABLE_EMAIL_DOMAINS
    extras = {
        item.strip().lower().lstrip("@").rstrip(".")
        for item in extra_domains
        if isinstance(item, str) and item.strip()
    }
    if extras:
        blocked = blocked | extras

    parts = domain.split(".")
    for index in range(len(parts) - 1):
        candidate = ".".join(parts[index:])
        if candidate in blocked:
            return True
    return False
