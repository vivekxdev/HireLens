from __future__ import annotations

import hashlib
import logging
import tempfile
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import BinaryIO

from sqlalchemy.exc import IntegrityError

from app.core.config import Settings, get_settings
from app.models import Candidate, Job, Resume, UploadBatch, User
from app.repositories.job_repository import JobRepository
from app.repositories.resume_repository import ResumeRepository
from app.services.audit_service import record_audit_log
from app.services.job_service import JobNotFoundError
from app.services.notification_service import (
    emit_notifications_in_tx,
    get_org_admin_ids,
)
from app.services.pdf_extraction_service import (
    PDFExtractionError,
    PDFExtractionService,
)
from app.storage.base import StorageBackend, generate_storage_key

logger = logging.getLogger(__name__)

_READ_CHUNK_SIZE = 1024 * 1024
CANONICAL_MIME_TYPE = "application/pdf"
ENQUEUE_FAILED_ERROR = "Processing could not be queued"
RETRY_EXHAUSTED_ERROR = "Resume processing failed after multiple attempts"


class ResumeNotFoundError(Exception):
    pass


class UploadBatchNotFoundError(Exception):
    pass


class ResumeUploadError(Exception):
    pass


class ResumeProcessingRetryableError(Exception):
    pass


@dataclass(frozen=True)
class UploadedFileInput:
    filename: str | None
    file: BinaryIO


@dataclass(frozen=True)
class UploadOutcome:
    filename: str
    accepted: bool
    resume_id: uuid.UUID | None
    reason: str | None


@dataclass(frozen=True)
class _StagedFile:
    index: int
    filename: str
    storage_key: str
    file_size: int
    sha256_hash: str


def sanitize_filename(filename: str | None) -> str:
    raw = (filename or "").replace("\\", "/").split("/")[-1]
    cleaned = "".join(
        character
        for character in raw
        if character.isprintable() and character != "\x00"
    ).strip()
    if not cleaned:
        return "resume.pdf"
    if len(cleaned) <= 255:
        return cleaned
    stem, dot, extension = cleaned.rpartition(".")
    if dot and extension.lower() == "pdf":
        max_stem_length = max(1, 255 - len(extension) - 1)
        return f"{stem[:max_stem_length]}.{extension}"
    return cleaned[:255]


class ResumeService:
    def __init__(
        self,
        repository: ResumeRepository,
        *,
        storage: StorageBackend,
        extractor: PDFExtractionService,
        settings: Settings | None = None,
        dispatch: Callable[[uuid.UUID], None] | None = None,
        job_repository: JobRepository | None = None,
    ) -> None:
        self._repository = repository
        self._storage = storage
        self._extractor = extractor
        self._settings = settings or get_settings()
        self._dispatch = dispatch
        self._jobs = job_repository or JobRepository(repository.session)

    def upload_resumes(
        self,
        *,
        current_user: User,
        job_id: uuid.UUID,
        files: list[UploadedFileInput],
    ) -> tuple[UploadBatch, list[UploadOutcome]]:
        job = self._jobs.get_active_by_id(job_id, current_user.org_id)
        if job is None:
            raise JobNotFoundError("Job not found")

        if not files:
            raise ResumeUploadError("At least one file is required")
        max_files = self._settings.max_resume_files_per_upload
        if len(files) > max_files:
            raise ResumeUploadError(
                f"Too many files: maximum is {max_files} files per upload"
            )

        total_files = len(files)
        outcomes: list[UploadOutcome | None] = [None] * total_files
        staged: list[_StagedFile] = []
        seen_hashes: set[str] = set()
        stored_keys: set[str] = set()

        try:
            for index, upload in enumerate(files):
                staged_file, reason, filename = self._stage_file(
                    upload=upload,
                    index=index,
                    job=job,
                    current_user=current_user,
                    seen_hashes=seen_hashes,
                )
                if staged_file is None:
                    outcomes[index] = UploadOutcome(
                        filename=filename,
                        accepted=False,
                        resume_id=None,
                        reason=reason,
                    )
                else:
                    staged.append(staged_file)
                    stored_keys.add(staged_file.storage_key)

            batch = UploadBatch(
                org_id=current_user.org_id,
                job_id=job.id,
                uploaded_by_user_id=current_user.id,
                total_files=0,
                accepted_files=0,
                rejected_files=0,
                completed_files=0,
                failed_files=0,
            )
            self._repository.add(batch)
            self._repository.flush()

            accepted_ids: list[uuid.UUID] = []
            for item in staged:
                try:
                    with self._repository.nested_transaction():
                        candidate = Candidate(org_id=current_user.org_id)
                        resume = Resume(
                            org_id=current_user.org_id,
                            job_id=job.id,
                            candidate=candidate,
                            upload_batch_id=batch.id,
                            original_filename=item.filename,
                            storage_key=item.storage_key,
                            file_size=item.file_size,
                            mime_type=CANONICAL_MIME_TYPE,
                            sha256_hash=item.sha256_hash,
                            processing_status="pending",
                            processing_attempts=0,
                        )
                        self._repository.add(resume)
                        self._repository.flush()
                        emit_notifications_in_tx(
                            self._repository.session,
                            org_id=current_user.org_id,
                            actor_user_id=current_user.id,
                            recipient_user_ids=[
                                job.created_by_user_id,
                                *get_org_admin_ids(
                                    self._repository.session,
                                    current_user.org_id,
                                    exclude_user_id=current_user.id,
                                ),
                            ],
                            notification_type="candidate_added",
                            title="Candidate added",
                            message=(
                                f'"{item.filename}" was added as a candidate '
                                f'for "{job.title}".'
                            ),
                            related_entity_type="candidate",
                            related_entity_id=candidate.id,
                            action_url=f"/candidates/{candidate.id}",
                            dedupe_key=f"candidate_added:{resume.id}",
                        )
                        accepted_ids.append(resume.id)
                        record_audit_log(
                            self._repository.session,
                            org_id=current_user.org_id,
                            actor_user_id=current_user.id,
                            action="resume.uploaded",
                            entity_type="resume",
                            entity_id=resume.id,
                            metadata={
                                "job_id": job.id,
                                "candidate_id": candidate.id,
                                "file_size": item.file_size,
                            },
                        )
                        outcomes[item.index] = UploadOutcome(
                            filename=item.filename,
                            accepted=True,
                            resume_id=resume.id,
                            reason=None,
                        )
                except IntegrityError:
                    self._delete_storage_key_safely(item.storage_key)
                    stored_keys.discard(item.storage_key)
                    outcomes[item.index] = UploadOutcome(
                        filename=item.filename,
                        accepted=False,
                        resume_id=None,
                        reason="Duplicate resume already exists for this job",
                    )

            accepted_count = len(accepted_ids)
            batch.total_files = total_files
            batch.accepted_files = accepted_count
            batch.rejected_files = total_files - accepted_count
            self._repository.commit()
        except Exception:
            self._repository.rollback()
            for key in list(stored_keys):
                self._delete_storage_key_safely(key)
            raise

        if self._dispatch is not None:
            for resume_id in accepted_ids:
                try:
                    self._dispatch(resume_id)
                except Exception:
                    logger.exception(
                        "Failed to queue resume processing task resume_id=%s",
                        resume_id,
                    )
                    try:
                        marked = self._repository.mark_failed(
                            resume_id,
                            error=ENQUEUE_FAILED_ERROR,
                            claim_token=None,
                        )
                        if marked:
                            self._emit_processing_notification(
                                resume_id, completed=False
                            )
                            self._repository.commit()
                        else:
                            self._repository.rollback()
                    except Exception:
                        self._repository.rollback()
                        logger.exception(
                            "Failed to mark resume failed after queue failure "
                            "resume_id=%s",
                            resume_id,
                        )

        self._repository.refresh(batch)
        final_outcomes = [
            outcome
            if outcome is not None
            else UploadOutcome(
                filename="resume.pdf",
                accepted=False,
                resume_id=None,
                reason="Upload failed",
            )
            for outcome in outcomes
        ]
        return batch, final_outcomes

    def list_job_resumes(
        self,
        *,
        current_user: User,
        job_id: uuid.UUID,
        page: int,
        page_size: int,
        status: str | None = None,
    ) -> tuple[list[Resume], int]:
        job = self._jobs.get_active_by_id(job_id, current_user.org_id)
        if job is None:
            raise JobNotFoundError("Job not found")
        return self._repository.list_for_job(
            org_id=current_user.org_id,
            job_id=job_id,
            page=page,
            page_size=page_size,
            status=status,
        )

    def get_resume(self, *, current_user: User, resume_id: uuid.UUID) -> Resume:
        resume = self._repository.get_resume_for_org(resume_id, current_user.org_id)
        if resume is None:
            raise ResumeNotFoundError("Resume not found")
        return resume

    def get_upload_batch(
        self, *, current_user: User, batch_id: uuid.UUID
    ) -> UploadBatch:
        batch = self._repository.get_batch_for_org(batch_id, current_user.org_id)
        if batch is None:
            raise UploadBatchNotFoundError("Upload batch not found")
        return batch

    def process_resume(
        self,
        resume_id: uuid.UUID,
        *,
        claim_token: str | None = None,
    ) -> str:
        claim_token = claim_token or str(uuid.uuid4())
        stale_before = datetime.now(timezone.utc) - timedelta(
            seconds=self._settings.resume_processing_stale_seconds
        )
        try:
            claimed_id = self._repository.try_claim(
                resume_id,
                stale_before=stale_before,
                claim_token=claim_token,
            )
            self._repository.commit()
        except Exception as exc:
            self._repository.rollback()
            logger.exception("Failed to claim resume for processing resume_id=%s", resume_id)
            raise ResumeProcessingRetryableError(
                "Could not claim resume for processing"
            ) from exc

        if claimed_id is None:
            resume = self._repository.get_resume_by_id(resume_id)
            if resume is None:
                logger.warning("Resume not found for processing resume_id=%s", resume_id)
                return "not_found"
            if resume.processing_status == "completed":
                return "already_completed"
            if resume.processing_status == "failed":
                return "already_failed"
            if resume.processing_status == "processing":
                return "already_processing"
            return "skipped"

        resume = self._repository.get_resume_by_id(resume_id)
        if resume is None:
            return "not_found"

        # Guard runs after atomic try_claim so a poison-pill redelivery transitions
        # directly to terminal 'failed' instead of remaining stuck in 'processing'.
        max_attempts = max(1, self._settings.resume_processing_max_retries + 1)
        if resume.processing_attempts > max_attempts:
            logger.warning(
                "Resume processing exceeded max attempts after worker redelivery "
                "resume_id=%s attempts=%s max_attempts=%s",
                resume.id,
                resume.processing_attempts,
                max_attempts,
            )
            return self._finish_failed(
                resume.id, RETRY_EXHAUSTED_ERROR, claim_token=claim_token
            )

        try:
            with self._storage.open(resume.storage_key) as stored_file:
                result = self._extractor.extract(stored_file)
        except PDFExtractionError as exc:
            return self._finish_failed(
                resume.id, str(exc), claim_token=claim_token
            )
        except Exception as exc:
            logger.exception(
                "Resume processing attempt failed resume_id=%s error_type=%s",
                resume.id,
                type(exc).__name__,
            )
            self._release_claim_safely(resume.id, claim_token=claim_token)
            raise ResumeProcessingRetryableError(
                "Resume processing attempt failed"
            ) from exc

        try:
            marked = self._repository.mark_completed(
                resume.id,
                extracted_text=result.text,
                page_count=result.page_count,
                claim_token=claim_token,
            )
            if not marked:
                self._repository.rollback()
                return "skipped"
            self._emit_processing_notification(resume.id, completed=True)
            self._repository.commit()
            return "completed"
        except Exception as exc:
            self._repository.rollback()
            logger.exception(
                "Failed to persist completed resume processing resume_id=%s",
                resume.id,
            )
            self._release_claim_safely(resume.id, claim_token=claim_token)
            raise ResumeProcessingRetryableError(
                "Could not save processing result"
            ) from exc

    def mark_processing_failed(
        self,
        resume_id: uuid.UUID,
        *,
        error: str = RETRY_EXHAUSTED_ERROR,
        claim_token: str | None = None,
    ) -> str:
        try:
            marked = self._repository.mark_failed(
                resume_id, error=error, claim_token=claim_token
            )
            if not marked:
                self._repository.rollback()
                return "skipped"
            self._emit_processing_notification(resume_id, completed=False)
            self._repository.commit()
            return "failed"
        except Exception as exc:
            self._repository.rollback()
            logger.exception(
                "Failed to persist terminal resume processing failure resume_id=%s",
                resume_id,
            )
            raise ResumeProcessingRetryableError(
                "Could not persist processing failure"
            ) from exc

    def _finish_failed(
        self,
        resume_id: uuid.UUID,
        error: str,
        *,
        claim_token: str,
    ) -> str:
        try:
            marked = self._repository.mark_failed(
                resume_id, error=error, claim_token=claim_token
            )
            if not marked:
                self._repository.rollback()
                return "skipped"
            self._emit_processing_notification(resume_id, completed=False)
            self._repository.commit()
            return "failed"
        except Exception as exc:
            self._repository.rollback()
            logger.exception(
                "Failed to persist resume extraction failure resume_id=%s",
                resume_id,
            )
            raise ResumeProcessingRetryableError(
                "Could not save processing failure"
            ) from exc

    def _release_claim_safely(
        self,
        resume_id: uuid.UUID,
        *,
        claim_token: str | None,
    ) -> None:
        try:
            self._repository.release_claim(resume_id, claim_token=claim_token)
            self._repository.commit()
        except Exception:
            self._repository.rollback()
            logger.exception(
                "Failed to release resume processing claim resume_id=%s",
                resume_id,
            )

    def _stage_file(
        self,
        *,
        upload: UploadedFileInput,
        index: int,
        job: Job,
        current_user: User,
        seen_hashes: set[str],
    ) -> tuple[_StagedFile | None, str | None, str]:
        filename = sanitize_filename(upload.filename)
        if not filename.lower().endswith(".pdf"):
            return None, "Only PDF files are allowed", filename

        max_file_size = self._settings.max_resume_file_size_bytes
        hasher = hashlib.sha256()
        total_size = 0

        with tempfile.TemporaryFile() as temp_file:
            try:
                upload.file.seek(0)
            except (AttributeError, OSError):
                pass
            while True:
                chunk = upload.file.read(_READ_CHUNK_SIZE)
                if not chunk:
                    break
                total_size += len(chunk)
                if total_size > max_file_size:
                    return (
                        None,
                        f"File exceeds the maximum allowed size of "
                        f"{max_file_size} bytes",
                        filename,
                    )
                temp_file.write(chunk)
                hasher.update(chunk)

            if total_size == 0:
                return None, "File is empty", filename

            sha256_hash = hasher.hexdigest()
            if (
                sha256_hash in seen_hashes
                or self._repository.find_by_hash(
                    org_id=current_user.org_id,
                    job_id=job.id,
                    sha256_hash=sha256_hash,
                )
                is not None
            ):
                return None, "Duplicate resume already exists for this job", filename

            temp_file.seek(0)
            try:
                self._extractor.check_signature(temp_file)
            except PDFExtractionError as exc:
                return None, str(exc), filename

            storage_key = generate_storage_key(current_user.org_id)
            temp_file.seek(0)
            try:
                self._storage.save(temp_file, storage_key)
            except Exception:
                self._delete_storage_key_safely(storage_key)
                logger.exception(
                    "Failed to store uploaded resume file org_id=%s job_id=%s",
                    current_user.org_id,
                    job.id,
                )
                return None, "Could not store uploaded file", filename

            seen_hashes.add(sha256_hash)
            return (
                _StagedFile(
                    index=index,
                    filename=filename,
                    storage_key=storage_key,
                    file_size=total_size,
                    sha256_hash=sha256_hash,
                ),
                None,
                filename,
            )

    def _emit_processing_notification(
        self, resume_id: uuid.UUID, *, completed: bool
    ) -> None:
        resume = self._repository.get_resume_by_id(resume_id)
        if resume is None:
            return
        batch = resume.upload_batch
        job = resume.job
        recipients: list[uuid.UUID | None] = []
        if batch is not None:
            recipients.append(batch.uploaded_by_user_id)
        if job is not None:
            recipients.append(job.created_by_user_id)
        job_title = job.title if job is not None else "the job"
        if completed:
            notification_type = "resume_processing_completed"
            title = "Resume processing completed"
            message = (
                f'"{resume.original_filename}" for "{job_title}" '
                "was processed successfully."
            )
            dedupe_suffix = "completed"
        else:
            notification_type = "resume_processing_failed"
            title = "Resume processing failed"
            message = (
                f'"{resume.original_filename}" for "{job_title}" '
                "could not be processed."
            )
            dedupe_suffix = "failed"
        emit_notifications_in_tx(
            self._repository.session,
            org_id=resume.org_id,
            actor_user_id=None,
            recipient_user_ids=recipients,
            notification_type=notification_type,
            title=title,
            message=message,
            related_entity_type="candidate",
            related_entity_id=resume.candidate_id,
            action_url=f"/resumes/{resume.id}",
            dedupe_key=f"resume_processing:{dedupe_suffix}:{resume.id}",
        )

    def _delete_storage_key_safely(self, key: str) -> None:
        try:
            self._storage.delete(key)
        except Exception:
            logger.warning("Failed to delete stored resume object")
