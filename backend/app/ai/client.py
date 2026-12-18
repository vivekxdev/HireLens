from __future__ import annotations

from typing import Any

from openai import OpenAI

from app.ai.errors import AIClientConfigurationError
from app.core.config import Settings


def build_openai_client(settings: Settings) -> OpenAI:
    api_key = (settings.openai_api_key or "").strip()
    if not api_key:
        raise AIClientConfigurationError("OpenAI API key is not configured")
    return OpenAI(
        api_key=api_key,
        timeout=settings.openai_timeout_seconds,
        max_retries=settings.openai_max_retries,
    )
