from __future__ import annotations

import re
from dataclasses import dataclass, field

EMAIL_MARKER = "[REDACTED_EMAIL]"
PHONE_MARKER = "[REDACTED_PHONE]"
ADDRESS_MARKER = "[REDACTED_ADDRESS]"
NAME_MARKER = "[REDACTED_NAME]"
URL_MARKER = "[REDACTED_URL]"

_EMAIL_RE = re.compile(
    r"(?<![\w.+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?![\w-]|\.[A-Za-z0-9])"
)
_PHONE_CANDIDATE_RE = re.compile(r"(?<![\d+])(?:\+?\d[\d \t().-]{7,}\d)(?!\d)")
_URL_RE = re.compile(
    r"\b(?:https?://|www\.)[^\s<>\]\)]+|\b(?:linkedin\.com|github\.com)/[^\s<>\]\)]+",
    re.IGNORECASE,
)
_ADDRESS_LABEL_RE = re.compile(
    r"^\s*(?:home\s+|mailing\s+|residential\s+)?address\s*:\s*\S.*$",
    re.IGNORECASE,
)
_STREET_ADDRESS_RE = re.compile(
    r"^\s*\d{1,6}\s+(?:[A-Za-z0-9.'-]+\s+){0,7}"
    r"(?:street|st\.?|avenue|ave\.?|road|rd\.?|boulevard|blvd\.?|lane|ln\.?|"
    r"drive|dr\.?|court|ct\.?|way|place|pl\.?|circle|cir\.?|terrace|ter\.?|"
    r"highway|hwy\.?|parkway|pkwy\.?)\b",
    re.IGNORECASE,
)
_LABELED_NAME_RE = re.compile(
    r"^\s*(?:full\s+name|name)\s*:\s*(?P<name>[^\n]{2,100}?)\s*$",
    re.IGNORECASE | re.MULTILINE,
)
_NAME_TOKEN_RE = re.compile(r"^[A-Z][A-Za-z'’.-]*$|^[A-Z]+$")
_NAME_STOPWORDS = {
    "accountant",
    "address",
    "administrator",
    "analyst",
    "architect",
    "backend",
    "candidate",
    "certifications",
    "consultant",
    "contact",
    "curriculum",
    "cv",
    "data",
    "designer",
    "developer",
    "devops",
    "director",
    "education",
    "email",
    "engineer",
    "experience",
    "frontend",
    "full",
    "github",
    "intern",
    "java",
    "learning",
    "linkedin",
    "machine",
    "manager",
    "marketing",
    "name",
    "nurse",
    "phone",
    "portfolio",
    "product",
    "professional",
    "profile",
    "programmer",
    "project",
    "projects",
    "python",
    "resume",
    "sales",
    "scientist",
    "skills",
    "software",
    "specialist",
    "stack",
    "student",
    "summary",
    "teacher",
    "vitae",
    "work",
}


@dataclass(frozen=True)
class ContactInformation:
    full_name: str | None = None
    email: str | None = None
    phone: str | None = None
    address: str | None = None


@dataclass(frozen=True)
class PIISeparationResult:
    redacted_text: str
    contact: ContactInformation
    redaction_counts: dict[str, int] = field(default_factory=dict)


def _normalize_visible(value: str) -> str:
    return " ".join(value.replace("\u00a0", " ").split())


def _valid_phone_digits(value: str) -> int:
    digits = re.sub(r"\D", "", value)
    return len(digits) if 10 <= len(digits) <= 15 else 0


def _is_address_line(line: str) -> bool:
    stripped = line.strip()
    if not stripped:
        return False
    return bool(
        _ADDRESS_LABEL_RE.match(stripped) or _STREET_ADDRESS_RE.match(stripped)
    )


def _looks_like_name(value: str) -> bool:
    candidate = _normalize_visible(value)
    if not candidate or len(candidate) > 80:
        return False
    tokens = candidate.split()
    if not 2 <= len(tokens) <= 5:
        return False
    if any(token.lower().strip(".") in _NAME_STOPWORDS for token in tokens):
        return False
    if any(not _NAME_TOKEN_RE.fullmatch(token) for token in tokens):
        return False
    return True


def _detect_name(text: str) -> str | None:
    labeled = _LABELED_NAME_RE.search(text)
    if labeled:
        value = _normalize_visible(labeled.group("name"))
        if _looks_like_name(value):
            return value

    inspected = 0
    for raw_line in text.splitlines():
        stripped = raw_line.strip()
        if not stripped:
            continue
        inspected += 1
        if inspected > 8:
            break
        if (
            "@" in stripped
            or "http://" in stripped.lower()
            or "https://" in stripped.lower()
            or "www." in stripped.lower()
            or _is_address_line(stripped)
            or _valid_phone_digits(stripped)
        ):
            continue
        if _looks_like_name(stripped):
            return _normalize_visible(stripped)
    return None


def _replace_emails(text: str, contact: dict[str, str | None]) -> tuple[str, int]:
    count = 0

    def replace(match: re.Match[str]) -> str:
        nonlocal count
        value = match.group(0).strip()
        if contact["email"] is None and len(value) <= 320:
            contact["email"] = value
        count += 1
        return EMAIL_MARKER

    return _EMAIL_RE.sub(replace, text), count


def _replace_phones(text: str, contact: dict[str, str | None]) -> tuple[str, int]:
    count = 0

    def replace(match: re.Match[str]) -> str:
        nonlocal count
        value = match.group(0).strip()
        if _valid_phone_digits(value):
            if contact["phone"] is None and len(value) <= 50:
                contact["phone"] = _normalize_visible(value)
            count += 1
            return PHONE_MARKER
        return value

    return _PHONE_CANDIDATE_RE.sub(replace, text), count


def _replace_urls(text: str) -> tuple[str, int]:
    count = 0

    def replace(match: re.Match[str]) -> str:
        nonlocal count
        count += 1
        return URL_MARKER

    return _URL_RE.sub(replace, text), count


def _replace_addresses(
    text: str, contact: dict[str, str | None]
) -> tuple[str, int]:
    lines = text.splitlines(keepends=True)
    if not lines:
        return text, 0
    count = 0
    replaced: list[str] = []
    for line in lines:
        newline = ""
        body = line
        if body.endswith("\r\n"):
            body, newline = body[:-2], "\r\n"
        elif body.endswith("\n"):
            body, newline = body[:-1], "\n"
        elif body.endswith("\r"):
            body, newline = body[:-1], "\r"
        if _is_address_line(body):
            if contact["address"] is None:
                contact["address"] = _normalize_visible(body)
            count += 1
            replaced.append(f"{ADDRESS_MARKER}{newline}")
        else:
            replaced.append(line)
    return "".join(replaced), count


def _replace_name(
    text: str,
    name: str | None,
) -> tuple[str, int]:
    if not name:
        return text, 0
    pattern = re.compile(re.escape(name), re.IGNORECASE)
    return pattern.subn(NAME_MARKER, text)


def separate_pii(text: str) -> PIISeparationResult:
    if not isinstance(text, str):
        raise TypeError("Resume text must be a string")

    detected_name = _detect_name(text)
    contact: dict[str, str | None] = {
        "full_name": detected_name,
        "email": None,
        "phone": None,
        "address": None,
    }
    counts: dict[str, int] = {}

    redacted, counts["email"] = _replace_emails(text, contact)
    redacted, counts["url"] = _replace_urls(redacted)
    redacted, counts["phone"] = _replace_phones(redacted, contact)
    redacted, counts["address"] = _replace_addresses(redacted, contact)
    redacted, counts["name"] = _replace_name(redacted, contact["full_name"])

    return PIISeparationResult(
        redacted_text=redacted,
        contact=ContactInformation(
            full_name=contact["full_name"],
            email=contact["email"],
            phone=contact["phone"],
            address=contact["address"],
        ),
        redaction_counts={key: value for key, value in counts.items() if value},
    )
