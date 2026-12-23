from __future__ import annotations

import re
import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

if TYPE_CHECKING:
    from app.models import Template

TemplateCategory = Literal["job_description", "email", "interview"]

ALLOWED_EMAIL_PLACEHOLDERS: tuple[str, ...] = (
    "candidate_name",
    "job_title",
    "interview_date",
    "interview_time",
    "recruiter_name",
    "organization_name",
    "location_or_link",
)

PLACEHOLDER_PATTERN = re.compile(r"\{\{\s*([a-zA-Z0-9_]+)\s*\}\}")


def extract_placeholders(text: str) -> list[str]:
    seen: list[str] = []
    for match in PLACEHOLDER_PATTERN.finditer(text):
        key = match.group(1)
        if key not in seen:
            seen.append(key)
    return seen


def render_safe_template(text: str, values: dict[str, str]) -> str:
    def _replace(match: re.Match[str]) -> str:
        key = match.group(1)
        if key in ALLOWED_EMAIL_PLACEHOLDERS and key in values:
            return str(values[key])
        return match.group(0)

    return PLACEHOLDER_PATTERN.sub(_replace, text)


def _strip_optional(value: object) -> object:
    if value is None:
        return None
    if isinstance(value, str):
        stripped = value.strip()
        return stripped or None
    return value


def _strip_required(value: object) -> object:
    if isinstance(value, str):
        return value.strip()
    return value


class TemplateCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, max_length=200)
    category: TemplateCategory
    description: str | None = Field(default=None, max_length=500)
    subject: str | None = Field(default=None, max_length=255)
    content: str = Field(..., min_length=1, max_length=20000)
    metadata: dict[str, Any] = Field(default_factory=dict)

    @field_validator("name", "content", mode="before")
    @classmethod
    def _clean_required(cls, value: object) -> object:
        return _strip_required(value)

    @field_validator("description", "subject", mode="before")
    @classmethod
    def _clean_optional(cls, value: object) -> object:
        return _strip_optional(value)


class TemplateUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=200)
    category: TemplateCategory | None = None
    description: str | None = Field(default=None, max_length=500)
    subject: str | None = Field(default=None, max_length=255)
    content: str | None = Field(default=None, min_length=1, max_length=20000)
    metadata: dict[str, Any] | None = None

    @field_validator("name", "content", mode="before")
    @classmethod
    def _clean_required(cls, value: object) -> object:
        if value is None:
            return None
        return _strip_required(value)

    @field_validator("description", "subject", mode="before")
    @classmethod
    def _clean_optional(cls, value: object) -> object:
        return _strip_optional(value)


class TemplateRenderRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    values: dict[str, str] = Field(default_factory=dict)


class TemplateRenderResponse(BaseModel):
    template_id: uuid.UUID
    rendered_subject: str | None
    rendered_content: str
    used_placeholders: list[str]
    unknown_placeholders: list[str]


class TemplateRead(BaseModel):
    id: uuid.UUID
    org_id: uuid.UUID
    created_by_user_id: uuid.UUID | None
    created_by_email: str | None
    name: str
    category: TemplateCategory
    description: str | None
    subject: str | None
    content: str
    metadata: dict[str, Any]
    placeholders: list[str]
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_template(cls, template: Template) -> TemplateRead:
        combined = f"{template.subject or ''}\n{template.content}"
        return cls(
            id=template.id,
            org_id=template.org_id,
            created_by_user_id=template.created_by_user_id,
            created_by_email=(
                template.created_by.email
                if template.created_by is not None
                else None
            ),
            name=template.name,
            category=template.category,
            description=template.description,
            subject=template.subject,
            content=template.content,
            metadata=dict(template.template_metadata or {}),
            placeholders=extract_placeholders(combined),
            created_at=template.created_at,
            updated_at=template.updated_at,
        )


class TemplateListResponse(BaseModel):
    items: list[TemplateRead]
    total: int
    page: int
    page_size: int
    total_pages: int
    has_next: bool
    has_previous: bool
    allowed_email_placeholders: list[str] = Field(
        default_factory=lambda: list(ALLOWED_EMAIL_PLACEHOLDERS)
    )
