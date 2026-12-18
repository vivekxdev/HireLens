from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Protocol

from pydantic import ValidationError

from app.ai.errors import (
    AIClientConfigurationError,
    AIProviderPermanentError,
    AIProviderRetryableError,
)
from app.ai.schemas.resume_profile import ResumeProfile
from app.core.config import SUPPORTED_AI_PROVIDERS, Settings

_COST_QUANTUM = Decimal("0.000001")
_TOKENS_PER_PRICE_UNIT = Decimal("1_000_000")


@dataclass(frozen=True)
class ProviderResult:
    profile: ResumeProfile
    model_name: str
    input_tokens: int | None
    output_tokens: int | None
    total_tokens: int | None
    estimated_cost: Decimal | None


class AIProvider(Protocol):
    def extract_profile(self, messages: list[dict[str, str]]) -> ProviderResult: ...


def normalize_provider_name(value: str | None) -> str:
    provider = (value or "").strip().lower()
    if not provider:
        raise AIClientConfigurationError("AI provider is not configured")
    if provider not in SUPPORTED_AI_PROVIDERS:
        raise AIClientConfigurationError(
            f"Unsupported AI provider: {provider[:40]}"
        )
    return provider


def nonnegative_int(value: object) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int) and value >= 0:
        return value
    return None


def calculate_estimated_cost(
    input_tokens: int | None,
    output_tokens: int | None,
    settings: Settings,
    *,
    provider_name: str | None = None,
) -> Decimal | None:
    if input_tokens is None or output_tokens is None:
        return None
    provider = normalize_provider_name(
        provider_name if provider_name is not None else settings.ai_provider
    )
    if provider == "gemini":
        input_rate = settings.gemini_input_cost_per_million_usd
        output_rate = settings.gemini_output_cost_per_million_usd
    else:
        input_rate = settings.openai_input_cost_per_million_usd
        output_rate = settings.openai_output_cost_per_million_usd
    input_cost = Decimal(input_tokens) * input_rate
    output_cost = Decimal(output_tokens) * output_rate
    return ((input_cost + output_cost) / _TOKENS_PER_PRICE_UNIT).quantize(
        _COST_QUANTUM,
        rounding=ROUND_HALF_UP,
    )


def validate_profile_output(
    parsed: object,
    text: str | None,
) -> ResumeProfile:
    if isinstance(parsed, ResumeProfile):
        return parsed
    if isinstance(parsed, dict):
        try:
            return ResumeProfile.model_validate(parsed)
        except ValidationError:
            raise AIProviderPermanentError("validation_error") from None
    if parsed is not None:
        raise AIProviderPermanentError("invalid_structured_output")
    if not text:
        raise AIProviderPermanentError("invalid_structured_output")
    try:
        return ResumeProfile.model_validate_json(text)
    except ValidationError as exc:
        if any(
            error.get("type") == "json_invalid"
            for error in exc.errors()
        ):
            raise AIProviderPermanentError(
                "invalid_structured_output"
            ) from None
        raise AIProviderPermanentError("validation_error") from None
    except ValueError:
        raise AIProviderPermanentError("invalid_structured_output") from None


__all__ = [
    "AIClientConfigurationError",
    "AIProvider",
    "AIProviderPermanentError",
    "AIProviderRetryableError",
    "ProviderResult",
    "calculate_estimated_cost",
    "nonnegative_int",
    "normalize_provider_name",
    "validate_profile_output",
]
