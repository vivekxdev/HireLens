from __future__ import annotations

import json
from decimal import Decimal
from functools import lru_cache
from pathlib import Path
from typing import Annotated
from urllib.parse import urlsplit

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

ROOT_ENV_FILE = Path(__file__).resolve().parents[3] / ".env"
BACKEND_DIR = Path(__file__).resolve().parents[2]
SUPPORTED_AI_PROVIDERS: tuple[str, ...] = ("openai", "gemini")
DEFAULT_CORS_ORIGINS: tuple[str, ...] = (
    "http://localhost:3000",
    "http://127.0.0.1:3000",
)
MIN_JWT_SECRET_LENGTH = 32
_JWT_SECRET_PLACEHOLDER_MARKERS: tuple[str, ...] = (
    "replace-with",
    "change-me",
    "changeme",
    "placeholder",
    "your-secret",
    "your-jwt",
    "example-secret",
)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ROOT_ENV_FILE,
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,
    )

    database_url: str = (
        "postgresql+psycopg://hirelens:hirelens_dev_password@localhost:5432/hirelens"
    )
    test_database_url: str = (
        "postgresql+psycopg://hirelens:hirelens_dev_password@localhost:5432/hirelens_test"
    )
    jwt_secret: str
    jwt_expire_minutes: int = 30
    cors_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: list(DEFAULT_CORS_ORIGINS)
    )

    redis_url: str = "redis://localhost:6379/0"
    upload_dir: Path = BACKEND_DIR / "uploads"
    storage_backend: str = "local"

    max_resume_file_size_bytes: int = 10 * 1024 * 1024
    max_resume_files_per_upload: int = 20
    max_resume_pages: int = 50
    max_extracted_text_chars: int = 2_000_000

    resume_processing_max_retries: int = 3
    resume_processing_retry_backoff_seconds: int = 2
    resume_processing_retry_backoff_max_seconds: int = 60
    resume_processing_soft_time_limit_seconds: int = 120
    resume_processing_time_limit_seconds: int = 180
    resume_processing_stale_seconds: int = 600

    ai_provider: str = "openai"
    ai_timeout_seconds: float = Field(default=30.0, gt=0)
    ai_max_retries: int = Field(default=2, ge=0)

    gemini_api_key: str | None = None
    gemini_model: str = "gemini-3.5-flash-lite"
    gemini_max_output_tokens: int = Field(default=4096, gt=0)
    gemini_input_cost_per_million_usd: Decimal = Field(
        default=Decimal("0.30"), ge=0
    )
    gemini_output_cost_per_million_usd: Decimal = Field(
        default=Decimal("2.50"), ge=0
    )

    openai_api_key: str | None = None
    openai_model: str = "gpt-4o-mini"
    openai_timeout_seconds: float = Field(default=30.0, gt=0)
    openai_max_retries: int = Field(default=2, ge=0)
    openai_max_completion_tokens: int = Field(default=4096, gt=0)
    openai_input_cost_per_million_usd: Decimal = Field(
        default=Decimal("0.15"), ge=0
    )
    openai_output_cost_per_million_usd: Decimal = Field(
        default=Decimal("0.60"), ge=0
    )

    ai_extraction_max_retries: int = Field(default=3, ge=0)
    ai_extraction_retry_backoff_seconds: int = Field(default=5, ge=1)
    ai_extraction_retry_backoff_max_seconds: int = Field(default=60, ge=1)
    ai_extraction_soft_time_limit_seconds: int = Field(default=120, gt=0)
    ai_extraction_time_limit_seconds: int = Field(default=180, gt=0)
    ai_extraction_stale_seconds: int = Field(default=600, gt=0)
    ai_extraction_max_input_chars: int = Field(default=120_000, gt=0)

    match_weight_required_skills: int = Field(default=40, ge=0, le=100)
    match_weight_relevant_experience: int = Field(default=30, ge=0, le=100)
    match_weight_preferred_skills: int = Field(default=15, ge=0, le=100)
    match_weight_education: int = Field(default=10, ge=0, le=100)
    match_weight_certifications: int = Field(default=5, ge=0, le=100)
    match_skill_aliases: dict[str, str] = Field(default_factory=dict)

    @field_validator("jwt_secret")
    @classmethod
    def _validate_jwt_secret(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < MIN_JWT_SECRET_LENGTH:
            raise ValueError(
                f"JWT_SECRET must be at least {MIN_JWT_SECRET_LENGTH} "
                "characters long"
            )
        normalized = cleaned.casefold()
        if any(
            marker in normalized for marker in _JWT_SECRET_PLACEHOLDER_MARKERS
        ):
            raise ValueError(
                "JWT_SECRET must not be a placeholder or example value; "
                "generate a unique secret with: python -c "
                '"import secrets; print(secrets.token_urlsafe(48))"'
            )
        return value

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _validate_cors_origins(cls, value: object) -> list[str]:
        if value is None:
            return []
        if isinstance(value, str):
            raw = value.strip()
            if not raw:
                return []
            if raw.startswith("["):
                try:
                    value = json.loads(raw)
                except json.JSONDecodeError as exc:
                    raise ValueError(
                        "CORS_ORIGINS must be a JSON array or comma-separated "
                        "list of origins"
                    ) from exc
            else:
                value = [
                    part.strip() for part in raw.split(",") if part.strip()
                ]
        if isinstance(value, tuple):
            value = list(value)
        if not isinstance(value, list):
            raise ValueError(
                "CORS_ORIGINS must be a JSON array or comma-separated list "
                "of origins"
            )
        cleaned: list[str] = []
        for item in value:
            if not isinstance(item, str):
                raise ValueError("CORS origins must be strings")
            origin = item.strip()
            if not origin:
                raise ValueError("CORS origins must not be blank")
            if "*" in origin:
                raise ValueError(
                    "Wildcard CORS origins are not allowed when credentials "
                    "are enabled"
                )
            if origin.endswith("/"):
                origin = origin[:-1]
            try:
                parsed = urlsplit(origin)
                hostname = parsed.hostname
                port = parsed.port
            except ValueError as exc:
                raise ValueError("CORS origins must be valid origins") from exc
            scheme = parsed.scheme.lower()
            if scheme not in ("http", "https"):
                raise ValueError("CORS origins must use http or https")
            if not hostname:
                raise ValueError("CORS origins must include a hostname")
            if parsed.username is not None or parsed.password is not None:
                raise ValueError("CORS origins must not include user info")
            if parsed.path or parsed.query or parsed.fragment:
                raise ValueError(
                    "CORS origins must not include a path, query, or fragment"
                )
            host = hostname.lower()
            if ":" in host:
                host = f"[{host}]"
            normalized = f"{scheme}://{host}"
            if port is not None and not (
                (scheme == "http" and port == 80)
                or (scheme == "https" and port == 443)
            ):
                normalized = f"{normalized}:{port}"
            if normalized not in cleaned:
                cleaned.append(normalized)
        return cleaned

    @field_validator("match_skill_aliases", mode="after")
    @classmethod
    def _validate_match_skill_aliases(
        cls, value: dict[str, str]
    ) -> dict[str, str]:
        from app.matching.skills import SkillNormalizer, normalize_skill_name

        cleaned: dict[str, str] = {}
        normalized_aliases: set[str] = set()
        for alias, canonical in value.items():
            alias_clean = alias.strip() if isinstance(alias, str) else ""
            canonical_clean = (
                canonical.strip() if isinstance(canonical, str) else ""
            )
            if not alias_clean or not canonical_clean:
                raise ValueError(
                    "Skill aliases and canonical names must not be blank"
                )
            normalized_alias = normalize_skill_name(alias_clean)
            if normalized_alias in normalized_aliases:
                raise ValueError(f"Duplicate skill alias key: {normalized_alias!r}")
            normalized_aliases.add(normalized_alias)
            cleaned[alias_clean] = canonical_clean
        SkillNormalizer.with_extra_aliases(cleaned)
        return cleaned

    @model_validator(mode="after")
    def _validate_match_weights(self) -> Settings:
        total = (
            self.match_weight_required_skills
            + self.match_weight_relevant_experience
            + self.match_weight_preferred_skills
            + self.match_weight_education
            + self.match_weight_certifications
        )
        if total != 100:
            raise ValueError(f"Match weights must sum to 100; got {total}")
        return self

    @field_validator("ai_provider")
    @classmethod
    def _validate_ai_provider(cls, value: str) -> str:
        provider = (value or "").strip().lower()
        if provider not in SUPPORTED_AI_PROVIDERS:
            supported = ", ".join(SUPPORTED_AI_PROVIDERS)
            raise ValueError(
                f"Unsupported AI provider: {value!r}. "
                f"Supported providers: {supported}"
            )
        return provider


@lru_cache
def get_settings() -> Settings:
    return Settings()
