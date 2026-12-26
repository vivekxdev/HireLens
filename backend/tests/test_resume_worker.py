from __future__ import annotations

import hashlib
import uuid
from datetime import datetime, timedelta, timezone
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

import app.workers.resume_tasks as resume_tasks
from app.ai.services.extraction_service import AIExtractionRetryableError
from app.core.config import get_settings
from app.models import (
    Candidate,
    Job,
    Organization,
    Resume,
    ResumeExtraction,
    UploadBatch,
    User,
)
from app.repositories.resume_repository import ResumeRepository
from app.services.pdf_extraction_service import PDFExtractionService
from app.services.resume_service import (
    ENQUEUE_FAILED_ERROR,
    RETRY_EXHAUSTED_ERROR,
    ResumeProcessingRetryableError,
    ResumeService,
)
from app.storage.local_storage import LocalFileStorage


class WorkerEnv:
    def __init__(self, engine, settings, storage: LocalFileStorage) -> None:
        self.engine = engine
        self.settings = settings
        self.storage = storage

    def service(self, session: Session) -> ResumeService:
        return ResumeService(
            ResumeRepository(session),
            storage=self.storage,
            extractor=PDFExtractionService(
                max_pages=self.settings.max_resume_pages,
                max_extracted_text_chars=self.settings.max_extracted_text_chars,
            ),
            settings=self.settings,
        )

    def seed(
        self,
        pdf_bytes: bytes,
        *,
        filename: str = "resume.pdf",
        status: str = "pending",
        token: str | None = None,
        started_at: datetime | None = None,
        attempts: int = 0,
    ) -> SimpleNamespace:
        with Session(self.engine) as session:
            org = Organization(name="Worker Org")
            session.add(org)
            session.flush()
            user = User(
                org_id=org.id,
                email=f"worker-{uuid.uuid4().hex}@example.com",
                password_hash="not-used",
                role="admin",
            )
            job = Job(
                org_id=org.id,
                created_by_user_id=user.id,
                title="Backend Engineer",
                description="Build services.",
            )
            session.add_all([user, job])
            session.flush()
            batch = UploadBatch(
                org_id=org.id,
                job_id=job.id,
                uploaded_by_user_id=user.id,
                total_files=1,
                accepted_files=1,
                rejected_files=0,
                completed_files=0,
                failed_files=0,
            )
            candidate = Candidate(org_id=org.id)
            storage_key = f"resumes/{org.id}/{uuid.uuid4().hex}.pdf"
            resume = Resume(
                org_id=org.id,
                job_id=job.id,
                candidate=candidate,
                upload_batch=batch,
                original_filename=filename,
                storage_key=storage_key,
                file_size=len(pdf_bytes),
                mime_type="application/pdf",
                sha256_hash=hashlib.sha256(pdf_bytes).hexdigest(),
                processing_status=status,
                processing_attempts=attempts,
                processing_token=token,
                processing_started_at=started_at,
            )
            session.add(resume)
            session.flush()
            self.storage.save(BytesIO(pdf_bytes), storage_key)
            session.commit()
            return SimpleNamespace(
                org_id=org.id,
                user_id=user.id,
                job_id=job.id,
                batch_id=batch.id,
                candidate_id=candidate.id,
                resume_id=resume.id,
                storage_key=storage_key,
            )

    def state(self, record: SimpleNamespace) -> SimpleNamespace:
        with Session(self.engine) as session:
            resume = session.get(Resume, record.resume_id)
            batch = session.get(UploadBatch, record.batch_id)
            assert resume is not None
            assert batch is not None
            return SimpleNamespace(
                status=resume.processing_status,
                text=resume.extracted_text,
                error=resume.extraction_error,
                page_count=resume.page_count,
                attempts=resume.processing_attempts,
                token=resume.processing_token,
                started_at=resume.processing_started_at,
                processed_at=resume.processed_at,
                completed_files=batch.completed_files,
                failed_files=batch.failed_files,
                accepted_files=batch.accepted_files,
                rejected_files=batch.rejected_files,
            )


@pytest.fixture()
def worker_env(db_session, tmp_path: Path, test_engine) -> WorkerEnv:
    settings = get_settings().model_copy(
        update={
            "upload_dir": tmp_path / "uploads",
            "ai_provider": "openai",
            "openai_api_key": None,
            "max_resume_pages": 4,
            "max_extracted_text_chars": 1000,
            "resume_processing_stale_seconds": 600,
            "resume_processing_max_retries": 3,
            "resume_processing_retry_backoff_seconds": 2,
            "resume_processing_retry_backoff_max_seconds": 60,
        }
    )
    return WorkerEnv(
        test_engine,
        settings,
        LocalFileStorage(settings.upload_dir),
    )


def test_worker_completes_pdf_and_updates_batch_once(worker_env, make_pdf):
    pdf = make_pdf(["Jane Doe\n  Python   Engineer  "])
    record = worker_env.seed(pdf)

    with Session(worker_env.engine) as session:
        result = worker_env.service(session).process_resume(
            record.resume_id, claim_token="task-token-1"
        )

    assert result == "completed"
    state = worker_env.state(record)
    assert state.status == "completed"
    assert state.text == "Jane Doe\nPython Engineer"
    assert state.page_count == 1
    assert state.error is None
    assert state.attempts == 1
    assert state.token is None
    assert state.started_at is not None
    assert state.processed_at is not None
    assert state.accepted_files == 1
    assert state.completed_files == 1
    assert state.failed_files == 0

    with Session(worker_env.engine) as session:
        duplicate_result = worker_env.service(session).process_resume(
            record.resume_id, claim_token="task-token-2"
        )

    assert duplicate_result == "already_completed"
    duplicate_state = worker_env.state(record)
    assert duplicate_state.attempts == 1
    assert duplicate_state.completed_files == 1
    assert duplicate_state.failed_files == 0
    assert duplicate_state.text == "Jane Doe\nPython Engineer"


def test_worker_marks_scanned_pdf_failed_without_retrying(worker_env, make_pdf):
    record = worker_env.seed(make_pdf([None, None]))

    with Session(worker_env.engine) as session:
        result = worker_env.service(session).process_resume(
            record.resume_id, claim_token="task-token-1"
        )

    assert result == "failed"
    state = worker_env.state(record)
    assert state.status == "failed"
    assert state.text is None
    assert state.error == (
        "No extractable text found; the PDF may be scanned or image-only"
    )
    assert state.attempts == 1
    assert state.token is None
    assert state.processed_at is not None
    assert state.completed_files == 0
    assert state.failed_files == 1

    with Session(worker_env.engine) as session:
        duplicate_result = worker_env.service(session).process_resume(
            record.resume_id, claim_token="task-token-1"
        )

    assert duplicate_result == "already_failed"
    duplicate_state = worker_env.state(record)
    assert duplicate_state.attempts == 1
    assert duplicate_state.completed_files == 0
    assert duplicate_state.failed_files == 1
    assert duplicate_state.error == state.error


def test_worker_marks_encrypted_pdf_failed(worker_env, make_pdf):
    record = worker_env.seed(make_pdf(["Encrypted text"], password="secret"))

    with Session(worker_env.engine) as session:
        result = worker_env.service(session).process_resume(
            record.resume_id, claim_token="task-token-1"
        )

    assert result == "failed"
    state = worker_env.state(record)
    assert state.status == "failed"
    assert state.text is None
    assert state.error == "Encrypted PDFs are not supported"
    assert state.page_count is None
    assert state.attempts == 1
    assert state.completed_files == 0
    assert state.failed_files == 1


def test_worker_marks_over_page_pdf_failed(worker_env, make_pdf):
    record = worker_env.seed(make_pdf([f"Page {index}" for index in range(5)]))

    with Session(worker_env.engine) as session:
        result = worker_env.service(session).process_resume(
            record.resume_id, claim_token="task-token-1"
        )

    assert result == "failed"
    state = worker_env.state(record)
    assert state.status == "failed"
    assert state.text is None
    assert state.error == "PDF exceeds the maximum allowed page count of 4"
    assert state.page_count is None
    assert state.attempts == 1
    assert state.completed_files == 0
    assert state.failed_files == 1


def test_worker_marks_corrupted_pdf_failed(worker_env):
    record = worker_env.seed(b"%PDF-1.7\nthis is not a valid pdf body")

    with Session(worker_env.engine) as session:
        result = worker_env.service(session).process_resume(
            record.resume_id, claim_token="task-token-1"
        )

    assert result == "failed"
    state = worker_env.state(record)
    assert state.status == "failed"
    assert state.text is None
    assert state.error == "Invalid or corrupted PDF"
    assert state.page_count is None
    assert state.attempts == 1
    assert state.completed_files == 0
    assert state.failed_files == 1


def test_worker_releases_claim_on_transient_failure_and_retries(
    worker_env, make_pdf
):
    pdf = make_pdf(["Retry Candidate"])
    record = worker_env.seed(pdf)
    worker_env.storage.delete(record.storage_key)

    with Session(worker_env.engine) as session:
        with pytest.raises(ResumeProcessingRetryableError):
            worker_env.service(session).process_resume(
                record.resume_id, claim_token="task-token-1"
            )

    failed_state = worker_env.state(record)
    assert failed_state.status == "pending"
    assert failed_state.attempts == 1
    assert failed_state.token is None
    assert failed_state.started_at is None
    assert failed_state.processed_at is None
    assert failed_state.error is None
    assert failed_state.completed_files == 0
    assert failed_state.failed_files == 0

    worker_env.storage.save(BytesIO(pdf), record.storage_key)
    with Session(worker_env.engine) as session:
        result = worker_env.service(session).process_resume(
            record.resume_id, claim_token="task-token-2"
        )

    assert result == "completed"
    completed_state = worker_env.state(record)
    assert completed_state.status == "completed"
    assert completed_state.attempts == 2
    assert completed_state.text == "Retry Candidate"
    assert completed_state.completed_files == 1
    assert completed_state.failed_files == 0


def test_worker_skips_fresh_claim_and_stale_claims_are_reclaimed(
    worker_env, make_pdf
):
    pdf = make_pdf(["Claim Candidate"])
    now = datetime.now(timezone.utc)
    active = worker_env.seed(
        pdf,
        status="processing",
        token="active-token",
        started_at=now,
        attempts=1,
    )

    with Session(worker_env.engine) as session:
        result = worker_env.service(session).process_resume(
            active.resume_id, claim_token="other-token"
        )

    assert result == "already_processing"
    active_state = worker_env.state(active)
    assert active_state.status == "processing"
    assert active_state.token == "active-token"
    assert active_state.attempts == 1
    assert active_state.completed_files == 0

    with Session(worker_env.engine) as session:
        same_claim_result = worker_env.service(session).process_resume(
            active.resume_id, claim_token="active-token"
        )

    assert same_claim_result == "completed"
    assert worker_env.state(active).attempts == 2
    assert worker_env.state(active).completed_files == 1

    stale = worker_env.seed(
        make_pdf(["Stale Candidate"]),
        status="processing",
        token="dead-worker-token",
        started_at=now - timedelta(seconds=601),
        attempts=1,
    )
    with Session(worker_env.engine) as session:
        stale_result = worker_env.service(session).process_resume(
            stale.resume_id, claim_token="recovery-token"
        )

    assert stale_result == "completed"
    stale_state = worker_env.state(stale)
    assert stale_state.status == "completed"
    assert stale_state.attempts == 2
    assert stale_state.token is None
    assert stale_state.text == "Stale Candidate"
    assert stale_state.completed_files == 1


def test_stale_claim_token_cannot_complete_or_fail_active_processing(
    worker_env, make_pdf
):
    now = datetime.now(timezone.utc)
    record = worker_env.seed(
        make_pdf(["Active Claim"]),
        status="processing",
        token="active-token",
        started_at=now,
        attempts=1,
    )

    with Session(worker_env.engine) as session:
        service = worker_env.service(session)
        assert service.mark_processing_failed(
            record.resume_id, error="stale failure", claim_token="stale-token"
        ) == "skipped"
        assert service.mark_processing_failed(
            record.resume_id, error="missing token failure", claim_token=None
        ) == "skipped"

    with Session(worker_env.engine) as session:
        repository = ResumeRepository(session)
        assert repository.mark_completed(
            record.resume_id,
            extracted_text="stale text",
            page_count=1,
            claim_token="stale-token",
        ) is False
        assert repository.mark_completed(
            record.resume_id,
            extracted_text="missing token text",
            page_count=1,
            claim_token=None,
        ) is False

    state = worker_env.state(record)
    assert state.status == "processing"
    assert state.text is None
    assert state.error is None
    assert state.token == "active-token"
    assert state.attempts == 1
    assert state.processed_at is None
    assert state.completed_files == 0
    assert state.failed_files == 0

    with Session(worker_env.engine) as session:
        service = worker_env.service(session)
        assert service.mark_processing_failed(
            record.resume_id, error="active failure", claim_token="active-token"
        ) == "failed"
        assert service.mark_processing_failed(
            record.resume_id, error="duplicate failure", claim_token="active-token"
        ) == "skipped"

    failed_state = worker_env.state(record)
    assert failed_state.status == "failed"
    assert failed_state.error == "active failure"
    assert failed_state.token is None
    assert failed_state.processed_at is not None
    assert failed_state.failed_files == 1
    assert failed_state.completed_files == 0


def test_stale_claim_token_cannot_complete_after_claim_is_reclaimed(
    worker_env, make_pdf
):
    now = datetime.now(timezone.utc)
    record = worker_env.seed(
        make_pdf(["Reclaimed Claim"]),
        status="processing",
        token="dead-token",
        started_at=now - timedelta(seconds=601),
        attempts=1,
    )

    with Session(worker_env.engine) as session:
        repository = ResumeRepository(session)
        reclaimed = repository.try_claim(
            record.resume_id,
            stale_before=now,
            claim_token="new-token",
        )
        assert reclaimed == record.resume_id
        session.commit()

    with Session(worker_env.engine) as session:
        repository = ResumeRepository(session)
        assert repository.mark_completed(
            record.resume_id,
            extracted_text="dead worker text",
            page_count=1,
            claim_token="dead-token",
        ) is False
        assert repository.mark_failed(
            record.resume_id, error="dead worker failure", claim_token="dead-token"
        ) is False
        session.rollback()

    state = worker_env.state(record)
    assert state.status == "processing"
    assert state.text is None
    assert state.error is None
    assert state.token == "new-token"
    assert state.attempts == 2
    assert state.completed_files == 0
    assert state.failed_files == 0

    with Session(worker_env.engine) as session:
        repository = ResumeRepository(session)
        assert repository.mark_completed(
            record.resume_id,
            extracted_text="new worker text",
            page_count=1,
            claim_token="new-token",
        ) is True
        session.commit()

    completed_state = worker_env.state(record)
    assert completed_state.status == "completed"
    assert completed_state.text == "new worker text"
    assert completed_state.token is None
    assert completed_state.completed_files == 1
    assert completed_state.failed_files == 0


def test_worker_failure_helper_requires_matching_claim_token(
    worker_env, make_pdf, monkeypatch
):
    monkeypatch.setattr(resume_tasks, "SessionLocal", lambda: Session(worker_env.engine))
    monkeypatch.setattr(resume_tasks, "get_settings", lambda: worker_env.settings)
    record = worker_env.seed(
        make_pdf(["Helper Claim"]),
        status="processing",
        token="active-token",
        started_at=datetime.now(timezone.utc),
        attempts=1,
    )

    assert resume_tasks.mark_resume_failed_safely(
        str(record.resume_id), error="stale", claim_token="stale-token"
    ) == "skipped"
    state = worker_env.state(record)
    assert state.status == "processing"
    assert state.token == "active-token"
    assert state.failed_files == 0

    assert resume_tasks.mark_resume_failed_safely(
        str(record.resume_id),
        error=RETRY_EXHAUSTED_ERROR,
        claim_token="active-token",
    ) == "failed"
    failed_state = worker_env.state(record)
    assert failed_state.status == "failed"
    assert failed_state.error == RETRY_EXHAUSTED_ERROR
    assert failed_state.token is None
    assert failed_state.failed_files == 1


def test_mark_processing_failed_is_conditional_and_idempotent(worker_env, make_pdf):
    record = worker_env.seed(make_pdf(["Terminal Failure"]))
    with Session(worker_env.engine) as session:
        service = worker_env.service(session)
        assert service.mark_processing_failed(
            record.resume_id, error=RETRY_EXHAUSTED_ERROR
        ) == "failed"
        assert service.mark_processing_failed(
            record.resume_id, error=RETRY_EXHAUSTED_ERROR
        ) == "skipped"

    state = worker_env.state(record)
    assert state.status == "failed"
    assert state.error == RETRY_EXHAUSTED_ERROR
    assert state.token is None
    assert state.attempts == 0
    assert state.processed_at is not None
    assert state.failed_files == 1
    assert state.completed_files == 0


def test_worker_failure_helper_marks_pending_resume_failed(worker_env, make_pdf):
    record = worker_env.seed(make_pdf(["Failure Helper"]))
    with Session(worker_env.engine) as session:
        assert worker_env.service(session).mark_processing_failed(
            record.resume_id, error=ENQUEUE_FAILED_ERROR
        ) == "failed"
    state = worker_env.state(record)
    assert state.status == "failed"
    assert state.error == ENQUEUE_FAILED_ERROR
    assert state.failed_files == 1


def test_process_resume_attempt_uses_worker_session(
    worker_env, make_pdf, monkeypatch
):
    monkeypatch.setattr(resume_tasks, "SessionLocal", lambda: Session(worker_env.engine))
    monkeypatch.setattr(resume_tasks, "get_settings", lambda: worker_env.settings)
    record = worker_env.seed(make_pdf(["Runtime Candidate"]))

    assert resume_tasks.process_resume_attempt("not-a-uuid") == "invalid"
    assert (
        resume_tasks.process_resume_attempt(
            str(uuid.uuid4()), claim_token="missing"
        )
        == "not_found"
    )
    assert (
        resume_tasks.process_resume_attempt(
            str(record.resume_id), claim_token="attempt-token"
        )
        == "completed"
    )
    state = worker_env.state(record)
    assert state.status == "completed"
    assert state.text == "Runtime Candidate"
    assert state.attempts == 1
    assert state.completed_files == 1
    assert (
        resume_tasks.mark_resume_failed_safely("not-a-uuid") == "invalid"
    )


def test_celery_task_completes_with_request_claim_token(
    worker_env, make_pdf, monkeypatch
):
    monkeypatch.setattr(resume_tasks, "SessionLocal", lambda: Session(worker_env.engine))
    monkeypatch.setattr(resume_tasks, "get_settings", lambda: worker_env.settings)
    record = worker_env.seed(make_pdf(["Celery Candidate"]))

    result = resume_tasks.process_resume_task.apply(
        args=[str(record.resume_id)]
    )

    assert result.status == "SUCCESS"
    assert result.result == "completed"
    state = worker_env.state(record)
    assert state.status == "completed"
    assert state.attempts == 1
    assert state.completed_files == 1
    assert state.token is None


def test_celery_task_retries_then_succeeds(monkeypatch):
    calls = []
    countdowns = []
    settings = get_settings().model_copy(
        update={"ai_provider": "openai", "openai_api_key": None}
    )

    def flaky_attempt(resume_id: str, *, claim_token: str | None = None) -> str:
        calls.append(claim_token)
        if len(calls) < 3:
            raise ResumeProcessingRetryableError("transient")
        return "completed"

    def fake_countdown(retry_number: int) -> int:
        countdowns.append(retry_number)
        return 0

    failed_calls = []
    monkeypatch.setattr(resume_tasks, "process_resume_attempt", flaky_attempt)
    monkeypatch.setattr(resume_tasks, "_retry_countdown", fake_countdown)
    monkeypatch.setattr(resume_tasks, "get_settings", lambda: settings)
    monkeypatch.setattr(
        resume_tasks,
        "mark_resume_failed_safely",
        lambda resume_id, *, error, claim_token=None: (
            failed_calls.append(error) or "failed"
        ),
    )

    result = resume_tasks.process_resume_task.apply(args=[str(uuid.uuid4())])

    assert result.status == "SUCCESS"
    assert result.result == "completed"
    assert len(calls) == 3
    assert len(set(calls)) == 1
    assert calls[0] is not None
    assert countdowns == [1, 2]
    assert failed_calls == []


def test_celery_task_marks_failed_after_exhausting_retries(monkeypatch):
    calls = []
    countdowns = []
    failed_calls = []
    task = resume_tasks.process_resume_task
    max_retries = task.max_retries

    def always_retryable(resume_id: str, *, claim_token: str | None = None) -> str:
        calls.append(claim_token)
        raise ResumeProcessingRetryableError("transient")

    def fake_countdown(retry_number: int) -> int:
        countdowns.append(retry_number)
        return 0

    def fake_mark_failed(
        resume_id: str, *, error: str, claim_token: str | None = None
    ) -> str:
        failed_calls.append((error, claim_token))
        return "failed"

    monkeypatch.setattr(resume_tasks, "process_resume_attempt", always_retryable)
    monkeypatch.setattr(resume_tasks, "_retry_countdown", fake_countdown)
    monkeypatch.setattr(
        resume_tasks, "mark_resume_failed_safely", fake_mark_failed
    )

    result = task.apply(args=[str(uuid.uuid4())])

    assert result.status == "SUCCESS"
    assert result.result == "failed"
    assert len(calls) == max_retries + 1
    assert len(set(calls)) == 1
    assert countdowns == list(range(1, max_retries + 1))
    assert calls[0] is not None
    assert failed_calls == [(RETRY_EXHAUSTED_ERROR, calls[0])]


def test_retry_backoff_is_capped(monkeypatch):
    settings = get_settings().model_copy(
        update={
            "resume_processing_retry_backoff_seconds": 2,
            "resume_processing_retry_backoff_max_seconds": 60,
        }
    )
    monkeypatch.setattr(resume_tasks, "_worker_settings", settings)

    assert [
        resume_tasks._retry_countdown(retry_number)
        for retry_number in range(1,8)
    ] == [2, 4, 8, 16, 32, 60, 60]


def test_process_task_enqueues_ai_extraction_after_pdf_completion(
    worker_env, make_pdf, monkeypatch
):
    queued = []
    settings = worker_env.settings.model_copy(
        update={"ai_provider": "openai", "openai_api_key": "test-only-key"}
    )
    monkeypatch.setattr(
        resume_tasks, "SessionLocal", lambda: Session(worker_env.engine)
    )
    monkeypatch.setattr(resume_tasks, "get_settings", lambda: settings)
    monkeypatch.setattr(
        resume_tasks,
        "extract_resume_task",
        SimpleNamespace(delay=lambda resume_id: queued.append(resume_id)),
    )
    record = worker_env.seed(make_pdf(["AI Dispatch Candidate"]))

    result = resume_tasks.process_resume_task.apply(
        args=[str(record.resume_id)]
    )

    assert result.status == "SUCCESS"
    assert result.result == "completed"
    assert queued == [str(record.resume_id)]
    state = worker_env.state(record)
    assert state.status == "completed"
    assert state.text == "AI Dispatch Candidate"


def test_process_task_skips_ai_enqueue_when_openai_not_configured(
    worker_env, make_pdf, monkeypatch
):
    settings = worker_env.settings.model_copy(
        update={"ai_provider": "openai", "openai_api_key": None}
    )

    def fail_enqueue(_resume_id: str) -> None:
        raise AssertionError("AI extraction must not be queued without a key")

    monkeypatch.setattr(
        resume_tasks, "SessionLocal", lambda: Session(worker_env.engine)
    )
    monkeypatch.setattr(resume_tasks, "get_settings", lambda: settings)
    monkeypatch.setattr(
        resume_tasks,
        "extract_resume_task",
        SimpleNamespace(delay=fail_enqueue),
    )
    record = worker_env.seed(make_pdf(["No Key Candidate"]))

    result = resume_tasks.process_resume_task.apply(
        args=[str(record.resume_id)]
    )

    assert result.status == "SUCCESS"
    assert result.result == "completed"
    assert worker_env.state(record).status == "completed"


def test_process_task_records_ai_enqueue_failure_without_reverting_pdf_result(
    worker_env, make_pdf, monkeypatch
):
    settings = worker_env.settings.model_copy(
        update={"ai_provider": "openai", "openai_api_key": "test-only-key"}
    )

    def fail_enqueue(_resume_id: str) -> None:
        raise RuntimeError("broker unavailable")

    monkeypatch.setattr(
        resume_tasks, "SessionLocal", lambda: Session(worker_env.engine)
    )
    monkeypatch.setattr(resume_tasks, "get_settings", lambda: settings)
    monkeypatch.setattr(
        resume_tasks,
        "extract_resume_task",
        SimpleNamespace(delay=fail_enqueue),
    )
    record = worker_env.seed(make_pdf(["Queue Failure Candidate"]))

    result = resume_tasks.process_resume_task.apply(
        args=[str(record.resume_id)]
    )

    assert result.status == "SUCCESS"
    assert result.result == "completed"
    state = worker_env.state(record)
    assert state.status == "completed"
    assert state.text == "Queue Failure Candidate"
    with Session(worker_env.engine) as session:
        attempts = list(
            session.scalars(
                select(ResumeExtraction).where(
                    ResumeExtraction.resume_id == record.resume_id
                )
            ).all()
        )
    assert len(attempts) == 1
    assert attempts[0].extraction_status == "failed"
    assert attempts[0].error_category == "enqueue_failed"
    assert attempts[0].attempt_number == 1
    assert attempts[0].structured_data is None
    assert attempts[0].processing_duration_ms == 0


def test_extract_resume_attempt_parses_uuid_and_uses_service(
    worker_env, monkeypatch
):
    captured = []

    class FakeExtractionService:
        def extract_resume(self, resume_id):
            captured.append(resume_id)
            return "completed"

    monkeypatch.setattr(
        resume_tasks, "SessionLocal", lambda: Session(worker_env.engine)
    )
    monkeypatch.setattr(
        resume_tasks,
        "build_ai_extraction_service",
        lambda _session: FakeExtractionService(),
    )

    assert resume_tasks.extract_resume_attempt("not-a-uuid") == "invalid"
    assert resume_tasks.record_ai_enqueue_failure_safely("not-a-uuid") == "invalid"
    resume_id = uuid.uuid4()
    assert resume_tasks.extract_resume_attempt(str(resume_id)) == "completed"
    assert captured == [resume_id]


def test_ai_extraction_celery_task_retries_retryable_errors_then_succeeds(
    monkeypatch,
):
    resume_id = str(uuid.uuid4())
    calls = []
    countdowns = []

    def flaky_attempt(passed_resume_id: str) -> str:
        calls.append(passed_resume_id)
        if len(calls) < 3:
            raise AIExtractionRetryableError("timeout")
        return "completed"

    def fake_countdown(retry_number: int) -> int:
        countdowns.append(retry_number)
        return 0

    monkeypatch.setattr(resume_tasks, "extract_resume_attempt", flaky_attempt)
    monkeypatch.setattr(resume_tasks, "_ai_retry_countdown", fake_countdown)

    result = resume_tasks.extract_resume_task.apply(args=[resume_id])

    assert result.status == "SUCCESS"
    assert result.result == "completed"
    assert calls == [resume_id, resume_id, resume_id]
    assert countdowns == [1, 2]


def test_ai_extraction_celery_task_returns_failed_when_retries_exhausted(
    monkeypatch,
):
    resume_id = str(uuid.uuid4())
    calls = []
    countdowns = []
    task = resume_tasks.extract_resume_task
    max_retries = task.max_retries

    def always_retryable(passed_resume_id: str) -> str:
        calls.append(passed_resume_id)
        raise AIExtractionRetryableError("rate_limit")

    def fake_countdown(retry_number: int) -> int:
        countdowns.append(retry_number)
        return 0

    monkeypatch.setattr(
        resume_tasks, "extract_resume_attempt", always_retryable
    )
    monkeypatch.setattr(resume_tasks, "_ai_retry_countdown", fake_countdown)

    result = task.apply(args=[resume_id])

    assert result.status == "SUCCESS"
    assert result.result == "failed"
    assert len(calls) == max_retries + 1
    assert countdowns == list(range(1, max_retries + 1))


def test_ai_extraction_celery_task_rechecks_processing_attempt_after_stale_timeout(
    monkeypatch,
):
    resume_id = str(uuid.uuid4())
    calls = []
    countdowns = []

    def eventually_completed(passed_resume_id: str) -> str:
        calls.append(passed_resume_id)
        if len(calls) == 1:
            return "already_processing"
        return "completed"

    def fake_recheck_countdown() -> int:
        countdowns.append(True)
        return 0

    monkeypatch.setattr(
        resume_tasks, "extract_resume_attempt", eventually_completed
    )
    monkeypatch.setattr(
        resume_tasks, "_ai_stale_recheck_countdown", fake_recheck_countdown
    )

    result = resume_tasks.extract_resume_task.apply(args=[resume_id])

    assert result.status == "SUCCESS"
    assert result.result == "completed"
    assert calls == [resume_id, resume_id]
    assert countdowns == [True]


def test_ai_extraction_celery_task_bounds_processing_rechecks(monkeypatch):
    resume_id = str(uuid.uuid4())
    calls = []
    countdowns = []
    task = resume_tasks.extract_resume_task
    max_retries = task.max_retries

    def always_processing(passed_resume_id: str) -> str:
        calls.append(passed_resume_id)
        return "already_processing"

    def fake_recheck_countdown() -> int:
        countdowns.append(True)
        return 0

    monkeypatch.setattr(resume_tasks, "extract_resume_attempt", always_processing)
    monkeypatch.setattr(
        resume_tasks, "_ai_stale_recheck_countdown", fake_recheck_countdown
    )

    result = task.apply(args=[resume_id])

    assert result.status == "SUCCESS"
    assert result.result == "already_processing"
    assert len(calls) == max_retries + 1
    assert len(countdowns) == max_retries


def test_ai_stale_recheck_countdown_exceeds_stale_window(monkeypatch):
    settings = get_settings().model_copy(
        update={"ai_extraction_stale_seconds": 37}
    )
    monkeypatch.setattr(resume_tasks, "_worker_settings", settings)

    assert resume_tasks._ai_stale_recheck_countdown() == 38


def test_ai_retry_backoff_is_capped(monkeypatch):
    settings = get_settings().model_copy(
        update={
            "ai_extraction_retry_backoff_seconds": 2,
            "ai_extraction_retry_backoff_max_seconds": 10,
        }
    )
    monkeypatch.setattr(resume_tasks, "_worker_settings", settings)

    assert [
        resume_tasks._ai_retry_countdown(retry_number)
        for retry_number in range(1, 8)
    ] == [2, 4, 8, 10, 10, 10, 10]


def test_process_resume_soft_time_limit_fails_without_retrying(monkeypatch):
    from celery.exceptions import SoftTimeLimitExceeded

    recorded = {}

    def fake_attempt(_resume_id, *, claim_token=None):
        raise SoftTimeLimitExceeded()

    def fake_mark_failed(resume_id, *, error, claim_token=None):
        recorded["resume_id"] = resume_id
        recorded["error"] = error
        recorded["claim_token"] = claim_token
        return "failed"

    monkeypatch.setattr(resume_tasks, "process_resume_attempt", fake_attempt)
    monkeypatch.setattr(resume_tasks, "mark_resume_failed_safely", fake_mark_failed)

    result = resume_tasks.process_resume_task.apply(args=["00000000-0000-0000-0000-000000000001"])

    assert result.status == "SUCCESS"
    assert result.result == "failed"
    assert recorded["error"] == resume_tasks.TIMEOUT_ERROR
    assert recorded["claim_token"] is not None


def test_worker_redelivery_stops_after_max_attempts_without_extracting(
    worker_env, make_pdf, monkeypatch
):
    # Simulate repeated hard kills (SIGKILL / OOM) where task_acks_late +
    # task_reject_on_worker_lost redeliver the same claim_token after 4 attempts.
    record = worker_env.seed(
        make_pdf(["Poison pill PDF"]),
        status="processing",
        attempts=4,
        token="same-task-id",
    )

    extract_called = False

    def fail_if_called(_stream):
        nonlocal extract_called
        extract_called = True
        raise AssertionError("Extractor must not run once max attempts are exceeded")

    with Session(worker_env.engine) as session:
        service = worker_env.service(session)
        monkeypatch.setattr(service._extractor, "extract", fail_if_called)
        result = service.process_resume(
            record.resume_id, claim_token="same-task-id"
        )

    assert result == "failed"
    assert extract_called is False
    state = worker_env.state(record)
    assert state.status == "failed"
    assert state.error == RETRY_EXHAUSTED_ERROR
    assert state.token is None
    assert state.failed_files == 1
    assert state.completed_files == 0


def test_stale_claim_reclaim_exceeding_max_attempts_fails_cleanly(
    worker_env, make_pdf, monkeypatch
):
    record = worker_env.seed(
        make_pdf(["Slow poison PDF"]),
        status="processing",
        attempts=4,
        token="crashed-worker-token",
        started_at=datetime.now(timezone.utc) - timedelta(seconds=3600),
    )

    def fail_if_called(_stream):
        raise AssertionError("Extractor must not run once max attempts are exceeded")

    with Session(worker_env.engine) as session:
        service = worker_env.service(session)
        monkeypatch.setattr(service._extractor, "extract", fail_if_called)
        result = service.process_resume(
            record.resume_id, claim_token="replacement-worker-token"
        )

    assert result == "failed"
    state = worker_env.state(record)
    assert state.status == "failed"
    assert state.error == RETRY_EXHAUSTED_ERROR
    assert state.token is None
    assert state.failed_files == 1
    assert state.completed_files == 0
