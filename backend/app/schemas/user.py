import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, EmailStr, Field


def _normalize_email(value: object) -> object:
    if isinstance(value, str):
        return value.strip().lower()
    return value


def _normalize_optional_name(value: object) -> object:
    if isinstance(value, str):
        stripped = value.strip()
        return stripped or None
    return value


NormalizedEmail = Annotated[EmailStr, BeforeValidator(_normalize_email)]
OptionalFirstName = Annotated[
    str | None,
    BeforeValidator(_normalize_optional_name),
]

UserRole = Literal["admin", "recruiter"]


class UserRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    org_id: uuid.UUID
    email: EmailStr
    first_name: str | None = None
    role: UserRole
    created_at: datetime


class UserCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: NormalizedEmail
    first_name: OptionalFirstName = Field(default=None, max_length=100)
    password: str = Field(min_length=8)
    role: UserRole
