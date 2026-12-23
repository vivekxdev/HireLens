from __future__ import annotations

import logging
import re
import time
import uuid
from collections.abc import Callable
from datetime import datetime, timezone
from typing import Any

from app.ai.errors import AIClientConfigurationError
from app.ai.errors import AIProviderPermanentError as AIExtractionPermanentError
from app.ai.errors import AIProviderRetryableError as AIExtractionRetryableError
from app.ai.prompts.resume_extraction import (
    RESUME_EXTRACTION_PROMPT_VERSION,
    build_resume_extraction_messages,
)
from app.ai.providers import (
    AIProvider,
    ProviderResult,
    build_ai_provider,
    get_active_model_name,
)
from app.ai.providers.base import calculate_estimated_cost
from app.ai.services.pii import separate_pii
from app.core.config import Settings
from app.models import Candidate, Resume, ResumeExtraction
from app.repositories.resume_extraction_repository import ResumeExtractionRepository

logger = logging.getLogger(__name__)

_REDACTION_MARKER_RE = re.compile(r"\[REDACTED_[A-Z_]+\]")


def _has_meaningful_text(redacted_text: str) -> bool:
    remaining = _REDACTION_MARKER_RE.sub("", redacted_text)
    return any(character.isalnum() for character in remaining)


def _aware_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


class AIExtractionService:
    def __init__(
        self,
        repository: ResumeExtractionRepository,
        *,
        settings: Settings,
        provider: AIProvider | None = None,
        provider_factory: Callable[[Settings], AIProvider] = build_ai_provider,
    ) -> None:
        self._repository = repository
        self._settings = settings
        self._provider = provider
        self._provider_factory = provider_factory

    def extract_resume(self, resume_id: uuid.UUID) -> str:
        started = time.monotonic()
        resume: Resume | None = None
        extraction: ResumeExtraction | None = None
        redacted_text = ""

        try:
            resume = self._repository.lock_resume(resume_id)
            if resume is None:
                self._repository.rollback()
                return "not_found"
            if resume.processing_status != "completed":
                self._repository.rollback()
                return "not_ready"
            if not resume.extracted_text or not resume.extracted_text.strip():
                self._repository.rollback()
                return "not_ready"

            latest = self._repository.latest_for_resume(resume_id)
            if latest is not None and latest.extraction_status == "completed":
                self._repository.rollback()
                return "already_completed"

            now = datetime.now(timezone.utc)
            if latest is not None and latest.extraction_status == "processing":
                latest_updated = _aware_utc(latest.updated_at or latest.created_at)
                if (
                    now - latest_updated
                ).total_seconds() < self._settings.ai_extraction_stale_seconds:
                    self._repository.rollback()
                    return "already_processing"
                self._repository.mark_failed(
                    latest.id,
                    error_category="interrupted",
                    processing_duration_ms=0,
                )

            attempt_number = self._repository.next_attempt_number(resume_id)
            extraction = self._repository.create_processing_attempt(
                org_id=resume.org_id,
                resume_id=resume.id,
                model_name=get_active_model_name(self._settings),
                prompt_version=RESUME_EXTRACTION_PROMPT_VERSION,
                attempt_number=attempt_number,
            )

            separation = separate_pii(resume.extracted_text)
            redacted_text = separation.redacted_text
            self._store_contact_information(resume, separation.contact)
            self._repository.commit()
        except Exception as exc:
            self._repository.rollback()
            logger.error(
                "AI extraction claim failed resume_id=%s error_type=%s",
                resume_id,
                type(exc).__name__,
            )
            raise AIExtractionRetryableError("claim_failed") from None

        if extraction is None:
            raise AIExtractionRetryableError("claim_failed")

        if len(redacted_text) > self._settings.ai_extraction_max_input_chars:
            self._record_failure(
                extraction,
                error_category="input_too_long",
                processing_duration_ms=self._elapsed_ms(started),
            )
            return "failed"

        if not _has_meaningful_text(redacted_text):
            self._record_failure(
                extraction,
                error_category="empty_input",
                processing_duration_ms=self._elapsed_ms(started),
            )
            return "failed"

        try:
            result = self._call_provider(redacted_text)
        except AIExtractionRetryableError as exc:
            self._record_failure(
                extraction,
                error_category=exc.category,
                processing_duration_ms=self._elapsed_ms(started),
            )
            raise
        except AIExtractionPermanentError as exc:
            self._record_failure(
                extraction,
                error_category=exc.category,
                processing_duration_ms=self._elapsed_ms(started),
            )
            return "failed"
        except AIClientConfigurationError:
            self._record_failure(
                extraction,
                error_category="configuration_error",
                processing_duration_ms=self._elapsed_ms(started),
            )
            return "failed"
        except Exception as exc:
            self._record_failure(
                extraction,
                error_category="internal_error",
                processing_duration_ms=self._elapsed_ms(started),
            )
            logger.error(
                "Unexpected AI extraction error resume_id=%s attempt=%s error_type=%s",
                resume_id,
                extraction.attempt_number,
                type(exc).__name__,
            )
            return "failed"

        duration_ms = self._elapsed_ms(started)
        try:
            completed = self._repository.mark_completed(
                extraction.id,
                structured_data=result.profile.model_dump(mode="json"),
                model_name=result.model_name,
                prompt_version=RESUME_EXTRACTION_PROMPT_VERSION,
                input_tokens=result.input_tokens,
                output_tokens=result.output_tokens,
                total_tokens=result.total_tokens,
                estimated_cost=result.estimated_cost,
                processing_duration_ms=duration_ms,
            )
            if not completed:
                self._repository.rollback()
                logger.warning(
                    "AI extraction completion update skipped resume_id=%s attempt=%s",
                    resume_id,
                    extraction.attempt_number,
                )
                return "skipped"
            self._repository.commit()
        except Exception as exc:
            self._repository.rollback()
            logger.error(
                "Failed to persist AI extraction resume_id=%s attempt=%s error_type=%s",
                resume_id,
                extraction.attempt_number,
                type(exc).__name__,
            )
            self._record_failure(
                extraction,
                error_category="persistence_error",
                processing_duration_ms=duration_ms,
            )
            raise AIExtractionRetryableError("persistence_error") from None

        logger.info(
            "AI extraction completed resume_id=%s attempt=%s model=%s prompt_version=%s "
            "input_tokens=%s output_tokens=%s total_tokens=%s duration_ms=%s",
            resume_id,
            extraction.attempt_number,
            result.model_name,
            RESUME_EXTRACTION_PROMPT_VERSION,
            result.input_tokens,
            result.output_tokens,
            result.total_tokens,
            duration_ms,
        )
        return "completed"

    def record_enqueue_failure(self, resume_id: uuid.UUID) -> str:
        try:
            resume = self._repository.lock_resume(resume_id)
            if resume is None:
                self._repository.rollback()
                return "not_found"
            if resume.processing_status != "completed":
                self._repository.rollback()
                return "not_ready"
            latest = self._repository.latest_for_resume(resume_id)
            if latest is not None and latest.extraction_status == "completed":
                self._repository.rollback()
                return "already_completed"
            if latest is not None and latest.extraction_status == "processing":
                latest_updated = _aware_utc(latest.updated_at or latest.created_at)
                if (
                    datetime.now(timezone.utc) - latest_updated
                ).total_seconds() < self._settings.ai_extraction_stale_seconds:
                    self._repository.rollback()
                    return "already_processing"
            attempt_number = self._repository.next_attempt_number(resume_id)
            extraction = self._repository.create_processing_attempt(
                org_id=resume.org_id,
                resume_id=resume.id,
                model_name=get_active_model_name(self._settings),
                prompt_version=RESUME_EXTRACTION_PROMPT_VERSION,
                attempt_number=attempt_number,
            )
            self._repository.mark_failed(
                extraction.id,
                error_category="enqueue_failed",
                processing_duration_ms=0,
            )
            self._repository.commit()
        except Exception as exc:
            self._repository.rollback()
            logger.error(
                "Failed to record AI extraction enqueue failure resume_id=%s error_type=%s",
                resume_id,
                type(exc).__name__,
            )
            return "error"
        logger.error(
            "AI extraction enqueue failed resume_id=%s attempt=%s",
            resume_id,
            attempt_number,
        )
        return "failed"

    def _get_provider(self) -> AIProvider:
        if self._provider is None:
            self._provider = self._provider_factory(self._settings)
        return self._provider

    def _call_provider(self, redacted_text: str) -> ProviderResult:
        provider = self._get_provider()
        messages = build_resume_extraction_messages(redacted_text)
        return provider.extract_profile(messages)

    def _store_contact_information(self, resume: Resume, contact: Any) -> None:
        candidate = resume.candidate
        if candidate is None or candidate.org_id != resume.org_id:
            return
        if candidate.full_name is None and contact.full_name:
            candidate.full_name = contact.full_name
        if candidate.email is None and contact.email:
            candidate.email = contact.email
        if candidate.phone is None and contact.phone:
            candidate.phone = contact.phone

    def _record_failure(
        self,
        extraction: ResumeExtraction,
        *,
        error_category: str,
        processing_duration_ms: int,
    ) -> None:
        try:
            self._repository.mark_failed(
                extraction.id,
                error_category=error_category,
                processing_duration_ms=max(0, processing_duration_ms),
            )
            self._repository.commit()
        except Exception as exc:
            self._repository.rollback()
            logger.error(
                "Failed to record AI extraction failure extraction_id=%s "
                "error_category=%s error_type=%s",
                extraction.id,
                error_category,
                type(exc).__name__,
            )

    @staticmethod
    def _elapsed_ms(started: float) -> int:
        return max(0, int((time.monotonic() - started) * 1000))
