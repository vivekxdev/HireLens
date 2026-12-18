from __future__ import annotations

from typing import TYPE_CHECKING, Any

from app.ai.errors import (
    AIClientConfigurationError,
    AIProviderPermanentError,
    AIProviderRetryableError,
)
from app.ai.providers.base import (
    AIProvider,
    ProviderResult,
    normalize_provider_name,
)
from app.core.config import Settings

if TYPE_CHECKING:
    from app.ai.providers.gemini_provider import GeminiProvider, build_gemini_client
    from app.ai.providers.openai_provider import OpenAIProvider


def build_ai_provider(settings: Settings) -> AIProvider:
    provider = normalize_provider_name(settings.ai_provider)
    if provider == "openai":
        from app.ai.providers.openai_provider import OpenAIProvider

        return OpenAIProvider(settings)
    if provider == "gemini":
        try:
            from app.ai.providers.gemini_provider import GeminiProvider
        except ImportError as exc:
            raise AIClientConfigurationError(
                "Gemini provider requires the optional 'google-genai' package, "
                "which is not installed"
            ) from exc
        return GeminiProvider(settings)
    raise AIClientConfigurationError(f"Unsupported AI provider: {provider[:40]}")


def is_ai_provider_configured(settings: Settings) -> bool:
    provider = (settings.ai_provider or "").strip().lower()
    if provider == "gemini":
        return bool((settings.gemini_api_key or "").strip())
    if provider == "openai":
        return bool((settings.openai_api_key or "").strip())
    return False


def get_active_model_name(settings: Settings) -> str:
    provider = (settings.ai_provider or "").strip().lower()
    if provider == "gemini":
        model = settings.gemini_model
    elif provider == "openai":
        model = settings.openai_model
    else:
        model = provider
    normalized = (model or "").strip() or provider or "unknown"
    return normalized[:100]


def active_provider_key_name(settings: Settings) -> str:
    provider = normalize_provider_name(settings.ai_provider)
    return "GEMINI_API_KEY" if provider == "gemini" else "OPENAI_API_KEY"


def __getattr__(name: str) -> Any:
    if name == "OpenAIProvider":
        from app.ai.providers.openai_provider import OpenAIProvider

        return OpenAIProvider
    if name == "GeminiProvider":
        from app.ai.providers.gemini_provider import GeminiProvider

        return GeminiProvider
    if name == "build_gemini_client":
        from app.ai.providers.gemini_provider import build_gemini_client

        return build_gemini_client
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")


__all__ = [
    "AIClientConfigurationError",
    "AIProvider",
    "AIProviderPermanentError",
    "AIProviderRetryableError",
    "GeminiProvider",
    "OpenAIProvider",
    "ProviderResult",
    "active_provider_key_name",
    "build_ai_provider",
    "build_gemini_client",
    "get_active_model_name",
    "is_ai_provider_configured",
    "normalize_provider_name",
]
