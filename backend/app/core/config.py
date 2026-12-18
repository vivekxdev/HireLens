from decimal import Decimal
from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_ENV_FILE = Path(__file__).resolve().parents[3] / ".env"
BACKEND_DIR = Path(__file__).resolve().parents[2]
SUPPORTED_AI_PROVIDERS: tuple[str, ...] = ("openai", "gemini")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ROOT_ENV_FILE,
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = (
        "postgresql+psycopg://hirelens:hirelens_dev_password@localhost:5432/hirelens"
    )
    test_database_url: str = (
        "postgresql+psycopg://hirelens:hirelens_dev_password@localhost:5432/hirelens_test"
    )
    jwt_secret: str
    jwt_expire_minutes: int = 30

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
