from __future__ import annotations

from collections.abc import Callable
from typing import Any

import openai
from pydantic import ValidationError

from app.ai.client import build_openai_client
from app.ai.errors import AIProviderPermanentError, AIProviderRetryableError
from app.ai.providers.base import (
    ProviderResult,
    calculate_estimated_cost,
    nonnegative_int,
    validate_profile_output,
)
from app.ai.schemas.resume_profile import ResumeProfile
from app.core.config import Settings


class OpenAIProvider:
    def __init__(
        self,
        settings: Settings,
        *,
        client: Any | None = None,
        client_factory: Callable[[Settings], Any] = build_openai_client,
    ) -> None:
        self._settings = settings
        self._client = client
        self._client_factory = client_factory

    def _get_client(self) -> Any:
        if self._client is None:
            self._client = self._client_factory(self._settings)
        return self._client

    def extract_profile(self, messages: list[dict[str, str]]) -> ProviderResult:
        client = self._get_client()
        try:
            completion = client.chat.completions.parse(
                model=self._settings.openai_model,
                messages=messages,
                response_format=ResumeProfile,
                temperature=0,
                max_completion_tokens=self._settings.openai_max_completion_tokens,
                store=False,
            )
        except openai.APITimeoutError:
            raise AIProviderRetryableError("timeout") from None
        except openai.RateLimitError:
            raise AIProviderRetryableError("rate_limit") from None
        except openai.APIConnectionError:
            raise AIProviderRetryableError("connection_error") from None
        except openai.InternalServerError:
            raise AIProviderRetryableError("api_server_error") from None
        except openai.LengthFinishReasonError:
            raise AIProviderPermanentError("token_limit_exceeded") from None
        except openai.ContentFilterFinishReasonError:
            raise AIProviderPermanentError("content_filtered") from None
        except openai.AuthenticationError:
            raise AIProviderPermanentError("authentication_error") from None
        except openai.PermissionDeniedError:
            raise AIProviderPermanentError("permission_denied") from None
        except openai.NotFoundError:
            raise AIProviderPermanentError("model_not_found") from None
        except openai.BadRequestError:
            raise AIProviderPermanentError("invalid_request") from None
        except openai.UnprocessableEntityError:
            raise AIProviderPermanentError("invalid_request") from None
        except openai.APIStatusError as exc:
            if exc.status_code == 429:
                raise AIProviderRetryableError("rate_limit") from None
            if exc.status_code >= 500:
                raise AIProviderRetryableError("api_server_error") from None
            raise AIProviderPermanentError("api_client_error") from None
        except openai.APIError:
            raise AIProviderRetryableError("api_error") from None
        except ValidationError:
            raise AIProviderPermanentError("validation_error") from None

        return self._parse_completion(completion)

    def _parse_completion(self, completion: Any) -> ProviderResult:
        choices = getattr(completion, "choices", None)
        if not choices:
            raise AIProviderPermanentError("invalid_structured_output")
        choice = choices[0]
        finish_reason = getattr(choice, "finish_reason", None)
        if finish_reason == "length":
            raise AIProviderPermanentError("token_limit_exceeded")
        if finish_reason == "content_filter":
            raise AIProviderPermanentError("content_filtered")

        message = getattr(choice, "message", None)
        if message is None:
            raise AIProviderPermanentError("invalid_structured_output")
        if getattr(message, "refusal", None):
            raise AIProviderPermanentError("refusal")

        profile = validate_profile_output(
            getattr(message, "parsed", None),
            getattr(message, "content", None),
        )
        usage = getattr(completion, "usage", None)
        input_tokens = None
        output_tokens = None
        total_tokens = None
        if usage is not None:
            input_tokens = nonnegative_int(
                getattr(usage, "prompt_tokens", None)
            )
            output_tokens = nonnegative_int(
                getattr(usage, "completion_tokens", None)
            )
            total_tokens = nonnegative_int(
                getattr(usage, "total_tokens", None)
            )
            if (
                total_tokens is None
                and input_tokens is not None
                and output_tokens is not None
            ):
                total_tokens = input_tokens + output_tokens

        returned_model = getattr(completion, "model", None)
        model_name = (
            returned_model
            if isinstance(returned_model, str) and returned_model.strip()
            else self._settings.openai_model
        )[:100]
        estimated_cost = calculate_estimated_cost(
            input_tokens,
            output_tokens,
            self._settings,
            provider_name="openai",
        )
        return ProviderResult(
            profile=profile,
            model_name=model_name,
            input_tokens=input_tokens,
            output_tokens=output_tokens,
            total_tokens=total_tokens,
            estimated_cost=estimated_cost,
        )
