from __future__ import annotations


def escape_like(value: str) -> str:
    """Escape SQL LIKE/ILIKE wildcard characters so searches match literally."""
    return (
        value.strip()
        .replace("\\", "\\\\")
        .replace("%", "\\%")
        .replace("_", "\\_")
    )
