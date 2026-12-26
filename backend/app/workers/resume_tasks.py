from __future__ import annotations

import logging
import uuid

from celery.exceptions import SoftTimeLimitExceeded

from app.ai.providers import is_ai_provider_configured
from app.ai.services.extraction_service import (
    AIExtractionRetryableError,
    AIExtractionService,
)
from app.core.config import get_settings
from app.db.session import SessionLocal
from app.repositories.resume_extraction_repository import (
    ResumeExtractionRepository,
)
from app.repositories.resume_repository import ResumeRepository
from app.services.pdf_extraction_service import PDFExtractionService
from app.services.resume_service import (
    RETRY_EXHAUSTED_ERROR,
    ResumeProcessingRetryableError,
    ResumeService,
)
from app.storage.factory import create_storage
from app.workers.celery_app import celery_app

logger = logging.getLogger(__name__)

TIMEOUT_ERROR = "Resume processing timed out"
_worker_settings = get_settings()


def build_resume_service(session) -> ResumeService:
    settings = get_settings()
    return ResumeService(
        ResumeRepository(session),
        storage=create_storage(settings),
        extractor=PDFExtractionService(
            max_pages=settings.max_resume_pages,
            max_extracted_text_chars=settings.max_extracted_text_chars,
            max_file_size_bytes=settings.max_resume_file_size_bytes,
            max_decompressed_bytes=settings.max_pdf_decompressed_bytes,
            max_extraction_seconds=settings.pdf_extraction_timeout_seconds,
        ),
        settings=settings,
    )


def build_ai_extraction_service(session) -> AIExtractionService:
    settings = get_settings()
    return AIExtractionService(
        ResumeExtractionRepository(session),
        settings=settings,
    )


def extract_resume_attempt(resume_id: str) -> str:
    try:
        parsed_id = uuid.UUID(resume_id)
    except (TypeError, ValueError):
        logger.error("Invalid resume id passed to AI extraction worker")
        return "invalid"
    with SessionLocal() as session:
        service = build_ai_extraction_service(session)
        return service.extract_resume(parsed_id)


def record_ai_enqueue_failure_safely(resume_id: str) -> str:
    try:
        parsed_id = uuid.UUID(resume_id)
    except (TypeError, ValueError):
        logger.error("Invalid resume id passed to AI enqueue failure handler")
        return "invalid"
    try:
        with SessionLocal() as session:
            service = build_ai_extraction_service(session)
            return service.record_enqueue_failure(parsed_id)
    except Exception as exc:
        logger.error(
            "Failed to persist AI extraction enqueue failure resume_id=%s error_type=%s",
            resume_id,
            type(exc).__name__,
        )
        return "error"


def process_resume_attempt(
    resume_id: str,
    *,
    claim_token: str | None = None,
) -> str:
    try:
        parsed_id = uuid.UUID(resume_id)
    except (TypeError, ValueError):
        logger.error("Invalid resume id passed to worker")
        return "invalid"
    with SessionLocal() as session:
        service = build_resume_service(session)
        return service.process_resume(parsed_id, claim_token=claim_token)


def mark_resume_failed_safely(
    resume_id: str,
    *,
    error: str = RETRY_EXHAUSTED_ERROR,
    claim_token: str | None = None,
) -> str:
    try:
        parsed_id = uuid.UUID(resume_id)
    except (TypeError, ValueError):
        logger.error("Invalid resume id passed to worker failure handler")
        return "invalid"
    try:
        with SessionLocal() as session:
            service = build_resume_service(session)
            return service.mark_processing_failed(
                parsed_id, error=error, claim_token=claim_token
            )
    except Exception:
        logger.exception(
            "Failed to persist terminal resume processing failure resume_id=%s",
            resume_id,
        )
        return "error"


def _retry_countdown(retry_number: int) -> int:
    base = _worker_settings.resume_processing_retry_backoff_seconds
    maximum = _worker_settings.resume_processing_retry_backoff_max_seconds
    return min(base * (2 ** (retry_number - 1)), maximum)


def _ai_retry_countdown(retry_number: int) -> int:
    base = _worker_settings.ai_extraction_retry_backoff_seconds
    maximum = _worker_settings.ai_extraction_retry_backoff_max_seconds
    return min(base * (2 ** (retry_number - 1)), maximum)


def _ai_stale_recheck_countdown() -> int:
    return max(1, _worker_settings.ai_extraction_stale_seconds + 1)


def _enqueue_ai_extraction_safely(resume_id: str) -> None:
    settings = get_settings()
    if not is_ai_provider_configured(settings):
        logger.info(
            "AI extraction dispatch skipped because provider is not configured "
            "provider=%s resume_id=%s",
            (settings.ai_provider or "").strip().lower() or "unknown",
            resume_id,
        )
        return
    try:
        extract_resume_task.delay(resume_id)
    except Exception as exc:
        logger.error(
            "Failed to queue AI extraction resume_id=%s error_type=%s",
            resume_id,
            type(exc).__name__,
        )
        record_ai_enqueue_failure_safely(resume_id)


@celery_app.task(
    bind=True,
    name="resumes.process",
    max_retries=_worker_settings.resume_processing_max_retries,
    soft_time_limit=_worker_settings.resume_processing_soft_time_limit_seconds,
    time_limit=_worker_settings.resume_processing_time_limit_seconds,
)
def process_resume_task(self, resume_id: str) -> str:
    claim_token = self.request.id or str(uuid.uuid4())
    try:
        result = process_resume_attempt(resume_id, claim_token=claim_token)
        if result in {"completed", "already_completed"}:
            _enqueue_ai_extraction_safely(resume_id)
        return result
    except SoftTimeLimitExceeded:
        logger.warning(
            "Resume processing soft time limit exceeded resume_id=%s",
            resume_id,
        )
        return mark_resume_failed_safely(
            resume_id, error=TIMEOUT_ERROR, claim_token=claim_token
        )
    except ResumeProcessingRetryableError as exc:
        if self.request.retries >= self.max_retries:
            return mark_resume_failed_safely(
                resume_id, error=RETRY_EXHAUSTED_ERROR, claim_token=claim_token
            )
        retry_number = self.request.retries + 1
        raise self.retry(exc=exc, countdown=_retry_countdown(retry_number))
    except Exception as exc:
        logger.exception(
            "Unexpected Celery task error resume_id=%s error_type=%s",
            resume_id,
            type(exc).__name__,
        )
        if self.request.retries >= self.max_retries:
            return mark_resume_failed_safely(
                resume_id, error=RETRY_EXHAUSTED_ERROR, claim_token=claim_token
            )
        retry_number = self.request.retries + 1
        raise self.retry(exc=exc, countdown=_retry_countdown(retry_number))


@celery_app.task(
    bind=True,
    name="resumes.extract",
    max_retries=_worker_settings.ai_extraction_max_retries,
    soft_time_limit=_worker_settings.ai_extraction_soft_time_limit_seconds,
    time_limit=_worker_settings.ai_extraction_time_limit_seconds,
)
def extract_resume_task(self, resume_id: str) -> str:
    try:
        result = extract_resume_attempt(resume_id)
    except AIExtractionRetryableError as exc:
        if self.request.retries >= self.max_retries:
            logger.warning(
                "AI extraction retries exhausted resume_id=%s error_category=%s",
                resume_id,
                exc.category,
            )
            return "failed"
        retry_number = self.request.retries + 1
        raise self.retry(exc=exc, countdown=_ai_retry_countdown(retry_number))
    except Exception as exc:
        logger.error(
            "Unexpected AI extraction task error resume_id=%s error_type=%s",
            resume_id,
            type(exc).__name__,
        )
        if self.request.retries >= self.max_retries:
            return "failed"
        retry_number = self.request.retries + 1
        raise self.retry(
            exc=RuntimeError("AI extraction task failed"),
            countdown=_ai_retry_countdown(retry_number),
        )
    if result == "already_processing":
        if self.request.retries >= self.max_retries:
            logger.warning(
                "AI extraction remained in processing after rechecks resume_id=%s",
                resume_id,
            )
            return result
        raise self.retry(
            exc=AIExtractionRetryableError("already_processing"),
            countdown=_ai_stale_recheck_countdown(),
        )
    return result
