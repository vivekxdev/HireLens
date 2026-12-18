from __future__ import annotations

import json
from collections.abc import Callable
from typing import Any

import httpx2
from google import genai
from google.genai import errors, types

try:
    import httpx
except ImportError:
    httpx = None

from app.ai.errors import (
    AIClientConfigurationError,
    AIProviderPermanentError,
    AIProviderRetryableError,
)
from app.ai.providers.base import (
    ProviderResult,
    calculate_estimated_cost,
    nonnegative_int,
    validate_profile_output,
)
from app.ai.schemas.resume_profile import ResumeProfile
from app.core.config import Settings

_RETRYABLE_HTTP_STATUS_CODES = [408, 429, 500, 502, 503, 504, 529]
_TIMEOUT_ERRORS: tuple[type[BaseException], ...] = (
    httpx2.TimeoutException,
    TimeoutError,
)
_CONNECTION_ERRORS: tuple[type[BaseException], ...] = (
    httpx2.ConnectError,
    ConnectionError,
)
if httpx is not None:
    _TIMEOUT_ERRORS += (httpx.TimeoutException,)
    _CONNECTION_ERRORS += (httpx.ConnectError,)

_LENGTH_FINISH_REASONS = {"MAX_TOKENS", "CONTINUATION"}
_CONTENT_FILTER_FINISH_REASONS = {
    "SAFETY",
    "RECITATION",
    "BLOCKLIST",
    "PROHIBITED_CONTENT",
    "SPII",
    "IMAGE_SAFETY",
    "IMAGE_PROHIBITED_CONTENT",
    "IMAGE_RECITATION",
    "MODEL_ARMOR",
    "PUP_LIMITED_DISABLED",
}
_MALFORMED_FINISH_REASONS = {
    "MALFORMED_FUNCTION_CALL",
    "UNEXPECTED_TOOL_CALL",
    "TOO_MANY_TOOL_CALLS",
    "MALFORMED_RESPONSE",
    "MISSING_THOUGHT_SIGNATURE",
}


def build_gemini_client(settings: Settings) -> Any:
    api_key = (settings.gemini_api_key or "").strip()
    if not api_key:
        raise AIClientConfigurationError("Gemini API key is not configured")
    timeout_ms = max(1, int(round(settings.ai_timeout_seconds * 1000)))
    http_options = types.HttpOptions(
        timeout=timeout_ms,
        retry_options=types.HttpRetryOptions(
            attempts=settings.ai_max_retries + 1,
            http_status_codes=_RETRYABLE_HTTP_STATUS_CODES,
        ),
    )
    return genai.Client(api_key=api_key, http_options=http_options)


def _finish_reason_name(value: object) -> str | None:
    if value is None:
        return None
    raw = getattr(value, "value", value)
    if isinstance(raw, str):
        return raw.rsplit(".", 1)[-1].upper()
    return str(raw).rsplit(".", 1)[-1].upper()


def _classify_exception(exc: BaseException) -> tuple[str, bool] | None:
    if isinstance(exc, _TIMEOUT_ERRORS):
        return ("timeout", True)
    if isinstance(exc, _CONNECTION_ERRORS):
        return ("connection_error", True)
    if isinstance(exc, json.JSONDecodeError):
        return ("api_error", True)
    if isinstance(exc, errors.UnknownApiResponseError):
        return ("api_error", True)
    if not isinstance(exc, errors.APIError):
        return None
    code = getattr(exc, "code", None)
    if code == 400:
        detail = " ".join(
            str(value)
            for value in (
                getattr(exc, "message", None),
                getattr(exc, "status", None),
            )
            if value
        ).casefold()
        if any(
            marker in detail
            for marker in (
                "api_key_invalid",
                "api key not valid",
                "api key is invalid",
                "api key expired",
            )
        ):
            return ("authentication_error", False)
        return ("invalid_request", False)
    if code == 401:
        return ("authentication_error", False)
    if code == 403:
        return ("permission_denied", False)
    if code == 404:
        return ("model_not_found", False)
    if code == 408:
        return ("timeout", True)
    if code == 409:
        return ("api_client_error", False)
    if code == 429:
        return ("rate_limit", True)
    if code == 422:
        return ("invalid_request", False)
    if isinstance(exc, errors.ServerError) or (
        isinstance(code, int) and code >= 500
    ):
        return ("api_server_error", True)
    if isinstance(code, int) and 400 <= code < 500:
        return ("api_client_error", False)
    return ("api_error", True)


class GeminiProvider:
    def __init__(
        self,
        settings: Settings,
        *,
        client: Any | None = None,
        client_factory: Callable[[Settings], Any] = build_gemini_client,
    ) -> None:
        self._settings = settings
        self._client = client
        self._client_factory = client_factory

    def _get_client(self) -> Any:
        if self._client is None:
            self._client = self._client_factory(self._settings)
        return self._client

    def _get_model(self) -> str:
        model = (self._settings.gemini_model or "").strip()
        if not model:
            raise AIClientConfigurationError("Gemini model is not configured")
        return model

    @staticmethod
    def _build_request(
        messages: list[dict[str, str]],
    ) -> tuple[str | None, str | list[str]]:
        system_parts: list[str] = []
        user_parts: list[str] = []
        for message in messages:
            content = message.get("content")
            if not isinstance(content, str):
                continue
            role = message.get("role")
            if role == "system":
                system_parts.append(content)
            elif role == "user":
                user_parts.append(content)
        if not user_parts:
            raise AIProviderPermanentError("invalid_request")
        system_instruction = "\n\n".join(system_parts) if system_parts else None
        contents: str | list[str] = (
            user_parts[0] if len(user_parts) == 1 else user_parts
        )
        return system_instruction, contents

    def extract_profile(self, messages: list[dict[str, str]]) -> ProviderResult:
        client = self._get_client()
        model = self._get_model()
        system_instruction, contents = self._build_request(messages)
        config = types.GenerateContentConfig(
            system_instruction=system_instruction,
            temperature=0,
            max_output_tokens=self._settings.gemini_max_output_tokens,
            response_mime_type="application/json",
            response_schema=ResumeProfile,
            tools=None,
            automatic_function_calling=types.AutomaticFunctionCallingConfig(
                disable=True
            ),
            automatic_continuation=False,
        )
        try:
            response = client.models.generate_content(
                model=model,
                contents=contents,
                config=config,
            )
        except Exception as exc:
            classified = _classify_exception(exc)
            if classified is None:
                raise
            category, retryable = classified
            if retryable:
                raise AIProviderRetryableError(category) from None
            raise AIProviderPermanentError(category) from None
        return self._parse_response(response, model)

    def _parse_response(
        self,
        response: Any,
        configured_model: str,
    ) -> ProviderResult:
        candidates = getattr(response, "candidates", None)
        if not candidates:
            prompt_feedback = getattr(response, "prompt_feedback", None)
            if getattr(prompt_feedback, "block_reason", None):
                raise AIProviderPermanentError("content_filtered")
            raise AIProviderPermanentError("invalid_structured_output")
        candidate = candidates[0]
        finish_reason = _finish_reason_name(
            getattr(candidate, "finish_reason", None)
        )
        if finish_reason in _LENGTH_FINISH_REASONS:
            raise AIProviderPermanentError("token_limit_exceeded")
        if finish_reason in _CONTENT_FILTER_FINISH_REASONS:
            raise AIProviderPermanentError("content_filtered")
        if finish_reason in _MALFORMED_FINISH_REASONS:
            raise AIProviderPermanentError("invalid_structured_output")

        parsed = getattr(response, "parsed", None)
        text = getattr(response, "text", None)
        profile = validate_profile_output(parsed, text)

        usage = getattr(response, "usage_metadata", None)
        input_tokens = None
        output_tokens = None
        total_tokens = None
        if usage is not None:
            input_tokens = nonnegative_int(
                getattr(usage, "prompt_token_count", None)
            )
            candidate_tokens = nonnegative_int(
                getattr(usage, "candidates_token_count", None)
            )
            thought_tokens = nonnegative_int(
                getattr(usage, "thoughts_token_count", None)
            )
            if candidate_tokens is not None or thought_tokens is not None:
                output_tokens = (candidate_tokens or 0) + (thought_tokens or 0)
            total_tokens = nonnegative_int(
                getattr(usage, "total_token_count", None)
            )

        returned_model = getattr(response, "model_version", None)
        model_name = (
            returned_model
            if isinstance(returned_model, str) and returned_model.strip()
            else configured_model
        )[:100]
        estimated_cost = calculate_estimated_cost(
            input_tokens,
            output_tokens,
            self._settings,
            provider_name="gemini",
        )
        return ProviderResult(
            profile=profile,
            model_name=model_name,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            total_tokens=total_tokens,
            estimated_cost=estimated_cost,
        )
