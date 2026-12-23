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
SUPPORTED_APP_ENVS: tuple[str, ...] = ("development", "test", "production")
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
    app_env: str = "development"
    jwt_secret: str
    jwt_expire_minutes: int = 30
    session_expire_days: int = Field(default=7, ge=1, le=90)
    cors_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: list(DEFAULT_CORS_ORIGINS)
    )
    trusted_hosts: Annotated[list[str], NoDecode] = Field(default_factory=list)

    smtp_host: str | None = None
    smtp_port: int = Field(default=587, ge=1, le=65535)
    smtp_username: str | None = None
    smtp_password: str | None = None
    smtp_use_tls: bool = True
    smtp_use_ssl: bool = False
    smtp_from_email: str | None = None
    smtp_from_name: str = "HireLens"
    smtp_timeout_seconds: float = Field(default=10.0, gt=0, le=60)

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

    @field_validator("app_env")
    @classmethod
    def _validate_app_env(cls, value: str) -> str:
        env = (value or "").strip().lower()
        if env not in SUPPORTED_APP_ENVS:
            supported = ", ".join(SUPPORTED_APP_ENVS)
            raise ValueError(
                f"Unsupported APP_ENV: {value!r}. Supported environments: {supported}"
            )
        return env

    @field_validator("smtp_host", "smtp_username", "smtp_from_email", mode="before")
    @classmethod
    def _strip_optional_smtp_strings(cls, value: object) -> object:
        if value is None:
            return None
        if isinstance(value, str):
            cleaned = value.strip()
            return cleaned or None
        return value

    @field_validator("smtp_from_email")
    @classmethod
    def _normalize_smtp_from_email(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.lower()

    @field_validator("smtp_from_name")
    @classmethod
    def _validate_smtp_from_name(cls, value: str) -> str:
        cleaned = (value or "").strip()
        if not cleaned:
            raise ValueError("SMTP_FROM_NAME must not be blank")
        return cleaned

    @model_validator(mode="after")
    def _validate_smtp_settings(self) -> Settings:
        if self.smtp_use_tls and self.smtp_use_ssl:
            raise ValueError("SMTP_USE_TLS and SMTP_USE_SSL cannot both be enabled")
        has_username = bool(self.smtp_username)
        has_password = bool(self.smtp_password)
        if has_username != has_password:
            raise ValueError(
                "SMTP_USERNAME and SMTP_PASSWORD must be provided together"
            )
        if self.smtp_from_email is not None:
            local_part, separator, domain = self.smtp_from_email.partition("@")
            if (
                not separator
                or not local_part
                or not domain
                or "." not in domain
                or any(char.isspace() for char in self.smtp_from_email)
            ):
                raise ValueError("SMTP_FROM_EMAIL must be a valid email address")
        if bool(self.smtp_host) != bool(self.smtp_from_email):
            raise ValueError(
                "SMTP_HOST and SMTP_FROM_EMAIL must be configured together"
            )
        if self.app_env == "production":
            if not self.smtp_host or not self.smtp_from_email:
                raise ValueError(
                    "Production requires SMTP_HOST and SMTP_FROM_EMAIL to be configured"
                )
            if not (self.smtp_use_tls or self.smtp_use_ssl):
                raise ValueError(
                    "Production SMTP requires SMTP_USE_TLS or SMTP_USE_SSL"
                )
        return self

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

    @field_validator("trusted_hosts", mode="before")
    @classmethod
    def _validate_trusted_hosts(cls, value: object) -> list[str]:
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
                        "TRUSTED_HOSTS must be a JSON array or comma-separated list of hosts"
                    ) from exc
            else:
                value = [part.strip() for part in raw.split(",") if part.strip()]
        if isinstance(value, tuple):
            value = list(value)
        if not isinstance(value, list):
            raise ValueError(
                "TRUSTED_HOSTS must be a JSON array or comma-separated list of hosts"
            )
        cleaned: list[str] = []
        for item in value:
            if not isinstance(item, str):
                raise ValueError("TRUSTED_HOSTS entries must be strings")
            host = item.strip().lower()
            if not host:
                raise ValueError("TRUSTED_HOSTS entries must not be blank")
            if "://" in host or "/" in host or "@" in host or any(c.isspace() for c in host):
                raise ValueError(
                    "TRUSTED_HOSTS entries must be hostnames without schemes, paths, or user info"
                )
            if host not in cleaned:
                cleaned.append(host)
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
