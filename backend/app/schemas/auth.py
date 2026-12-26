import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.core.security import (
    OTP_LENGTH,
    PASSWORD_MAX_LENGTH,
    PASSWORD_MIN_LENGTH,
)
from app.schemas.user import NormalizedEmail, OptionalFirstName, UserRole


class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: NormalizedEmail
    first_name: OptionalFirstName = Field(default=None, max_length=100)
    password: str = Field(
        min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH
    )
    organization_name: str = Field(min_length=1, max_length=255)

    @field_validator("organization_name")
    @classmethod
    def _strip_organization_name(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Organization name must not be blank")
        return stripped


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: NormalizedEmail
    password: str = Field(max_length=PASSWORD_MAX_LENGTH)


class VerifyEmailRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: NormalizedEmail
    code: str = Field(min_length=OTP_LENGTH, max_length=OTP_LENGTH, pattern=r"^\d{6}$")


class ResendVerificationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: NormalizedEmail


class ForgotPasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: NormalizedEmail


class ResetPasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: NormalizedEmail
    code: str = Field(min_length=OTP_LENGTH, max_length=OTP_LENGTH, pattern=r"^\d{6}$")
    new_password: str = Field(
        min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH
    )


class MessageResponse(BaseModel):
    message: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


class OrganizationSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str


class AccountRead(BaseModel):
    id: uuid.UUID
    email: EmailStr
    first_name: str | None = None
    role: UserRole
    org_id: uuid.UUID
    organization: OrganizationSummary
    email_verified: bool
    email_verified_at: datetime | None
    created_at: datetime


class UpdateProfileRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    first_name: str = Field(min_length=1, max_length=100)

    @field_validator("first_name")
    @classmethod
    def _strip_first_name(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("First name must not be blank")
        return stripped


class UserSessionRead(BaseModel):
    id: uuid.UUID
    created_at: datetime
    last_used_at: datetime | None
    expires_at: datetime
    is_current: bool


class ChangePasswordRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current_password: str = Field(max_length=PASSWORD_MAX_LENGTH)
    new_password: str = Field(
        min_length=PASSWORD_MIN_LENGTH, max_length=PASSWORD_MAX_LENGTH
    )


class ChangePasswordResponse(BaseModel):
    message: str
    access_token: str
    token_type: str = "bearer"
