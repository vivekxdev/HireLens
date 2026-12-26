from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.orm import Session

from app.models import AuditLog

_SENSITIVE_KEY_MARKERS: tuple[str, ...] = (
    "password",
    "token",
    "secret",
    "otp",
    "code",
    "hash",
    "extracted_text",
    "authorization",
    "cookie",
    "api_key",
)


def _sanitize_metadata(metadata: dict[str, Any] | None) -> dict[str, Any]:
    if not metadata:
        return {}
    cleaned: dict[str, Any] = {}
    for key, value in metadata.items():
        lowered = str(key).lower()
        if any(marker in lowered for marker in _SENSITIVE_KEY_MARKERS):
            continue
        if isinstance(value, (str, int, float, bool)) or value is None:
            cleaned[str(key)] = value
        elif isinstance(value, uuid.UUID):
            cleaned[str(key)] = str(value)
        elif isinstance(value, list):
            cleaned[str(key)] = [
                str(item) if isinstance(item, uuid.UUID) else item
                for item in value
                if isinstance(item, (str, int, float, bool, uuid.UUID))
            ][:50]
    return cleaned


def record_audit_log(
    db: Session,
    *,
    org_id: uuid.UUID,
    actor_user_id: uuid.UUID | None,
    action: str,
    entity_type: str,
    entity_id: uuid.UUID | None = None,
    metadata: dict[str, Any] | None = None,
) -> AuditLog:
    """Append an immutable audit log entry within the caller's transaction."""
    entry = AuditLog(
        org_id=org_id,
        actor_user_id=actor_user_id,
        action=action[:80],
        entity_type=entity_type[:50],
        entity_id=entity_id,
        metadata_json=_sanitize_metadata(metadata),
    )
    db.add(entry)
    return entry
