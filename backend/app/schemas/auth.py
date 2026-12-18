from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.user import NormalizedEmail


class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: NormalizedEmail
    password: str = Field(min_length=8)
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
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
