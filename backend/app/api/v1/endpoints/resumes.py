from __future__ import annotations

import logging
import math
import uuid
from collections.abc import Callable
from datetime import datetime, timedelta, timezone

from fastapi import (
    APIRouter,
    Depends,
    File,
    HTTPException,
    Query,
    Response,
    UploadFile,
    status,
)
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai.providers import is_ai_provider_configured
from app.api.deps import require_admin, require_job_manager
from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.models import Resume, ResumeExtraction, User
from app.repositories.resume_extraction_repository import (
    ResumeExtractionRepository,
)
from app.repositories.resume_repository import ResumeRepository
from app.schemas.extraction import ResumeExtractionRead
from app.schemas.resume import (
    ProcessingStatus,
    ResumeDetail,
    ResumeListResponse,
    ResumeRead,
)
from app.schemas.upload import (
    ResumeUploadResponse,
    UploadBatchRead,
    UploadResult,
)
from app.services.audit_service import record_audit_log
from app.services.pdf_extraction_service import PDFExtractionService
from app.services.resume_extraction_query_service import (
    ResumeExtractionQueryService,
)
from app.services.resume_service import (
    ResumeService,
    UploadedFileInput,
    sanitize_filename,
)
from app.storage.base import StorageFileNotFoundError, StorageKeyError
from app.storage.factory import create_storage

router = APIRouter(tags=["resumes"])
logger = logging.getLogger(__name__)


def get_task_dispatcher(
    settings: Settings = Depends(get_settings),
) -> Callable[[uuid.UUID], None]:
    def dispatch(resume_id: uuid.UUID) -> None:
        from app.workers.resume_tasks import process_resume_task

        process_resume_task.delay(str(resume_id))

    return dispatch


def get_resume_service(
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
    dispatch: Callable[[uuid.UUID], None] = Depends(get_task_dispatcher),
) -> ResumeService:
    return ResumeService(
        ResumeRepository(db),
        storage=create_storage(settings),
        extractor=PDFExtractionService(
            max_pages=settings.max_resume_pages,
            max_extracted_text_chars=settings.max_extracted_text_chars,
        ),
        settings=settings,
        dispatch=dispatch,
    )


def get_extraction_query_service(
    db: Session = Depends(get_db),
) -> ResumeExtractionQueryService:
    return ResumeExtractionQueryService(ResumeExtractionRepository(db))


@router.post(
    "/jobs/{job_id}/resumes",
    response_model=ResumeUploadResponse,
    status_code=status.HTTP_201_CREATED,
)
def upload_resumes(
    job_id: uuid.UUID,
    files: list[UploadFile] = File(...),
    current_user: User = Depends(require_job_manager),
    service: ResumeService = Depends(get_resume_service),
) -> ResumeUploadResponse:
    inputs = [
        UploadedFileInput(filename=upload.filename, file=upload.file)
        for upload in files
    ]
    batch, outcomes = service.upload_resumes(
        current_user=current_user,
        job_id=job_id,
        files=inputs,
    )
    return ResumeUploadResponse(
        batch=UploadBatchRead.from_batch(batch),
        results=[
            UploadResult(
                filename=outcome.filename,
                status="accepted" if outcome.accepted else "rejected",
                resume_id=outcome.resume_id,
                reason=outcome.reason,
            )
            for outcome in outcomes
        ],
    )


@router.get("/jobs/{job_id}/resumes", response_model=ResumeListResponse)
def list_job_resumes(
    job_id: uuid.UUID,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    status_filter: ProcessingStatus | None = Query(default=None, alias="status"),
    current_user: User = Depends(require_job_manager),
    service: ResumeService = Depends(get_resume_service),
) -> ResumeListResponse:
    resumes, total = service.list_job_resumes(
        current_user=current_user,
        job_id=job_id,
        page=page,
        page_size=page_size,
        status=status_filter,
    )
    total_pages = math.ceil(total / page_size) if total else 0
    return ResumeListResponse(
        items=[ResumeRead.from_resume(resume) for resume in resumes],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
        has_next=page < total_pages,
        has_previous=page > 1,
    )


@router.get("/resumes/{resume_id}", response_model=ResumeDetail)
def get_resume(
    resume_id: uuid.UUID,
    current_user: User = Depends(require_job_manager),
    service: ResumeService = Depends(get_resume_service),
) -> ResumeDetail:
    resume = service.get_resume(current_user=current_user, resume_id=resume_id)
    return ResumeDetail.from_resume(resume)


@router.get("/resumes/{resume_id}/extraction", response_model=ResumeExtractionRead)
def get_resume_extraction(
    resume_id: uuid.UUID,
    current_user: User = Depends(require_job_manager),
    service: ResumeExtractionQueryService = Depends(get_extraction_query_service),
) -> ResumeExtractionRead:
    _, extraction = service.get_extraction(
        current_user=current_user,
        resume_id=resume_id,
    )
    return ResumeExtractionRead.from_extraction(resume_id, extraction)


@router.get("/upload-batches/{batch_id}", response_model=UploadBatchRead)
def get_upload_batch(
    batch_id: uuid.UUID,
    current_user: User = Depends(require_job_manager),
    service: ResumeService = Depends(get_resume_service),
) -> UploadBatchRead:
    batch = service.get_upload_batch(current_user=current_user, batch_id=batch_id)
    return UploadBatchRead.from_batch(batch)


@router.get("/resumes/{resume_id}/download")
def download_resume(
    resume_id: uuid.UUID,
    current_user: User = Depends(require_job_manager),
    service: ResumeService = Depends(get_resume_service),
    settings: Settings = Depends(get_settings),
) -> StreamingResponse:
    resume = service.get_resume(current_user=current_user, resume_id=resume_id)
    storage = create_storage(settings)
    cm = storage.open(resume.storage_key)
    try:
        file_obj = cm.__enter__()
    except (StorageFileNotFoundError, StorageKeyError, FileNotFoundError) as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Resume file not found in storage",
        ) from exc

    safe_name = sanitize_filename(resume.original_filename) or "resume.pdf"
    safe_name = safe_name.replace('"', "").replace("\r", "").replace("\n", "")

    def iter_chunks():
        try:
            while True:
                chunk = file_obj.read(64 * 1024)
                if not chunk:
                    break
                yield chunk
        finally:
            cm.__exit__(None, None, None)

    return StreamingResponse(
        iter_chunks(),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{safe_name}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
        },
    )


@router.delete("/resumes/{resume_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_resume(
    resume_id: uuid.UUID,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    resume = db.scalar(
        select(Resume)
        .where(Resume.id == resume_id, Resume.org_id == admin.org_id)
        .with_for_update()
    )
    if resume is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Resume not found",
        )

    storage_key = resume.storage_key
    file_size = resume.file_size
    job_id = resume.job_id
    candidate_id = resume.candidate_id
    record_audit_log(
        db,
        org_id=admin.org_id,
        actor_user_id=admin.id,
        action="resume.deleted",
        entity_type="resume",
        entity_id=resume.id,
        metadata={
            "job_id": job_id,
            "candidate_id": candidate_id,
            "file_size": file_size,
        },
    )
    try:
        db.delete(resume)
        db.commit()
    except Exception:
        db.rollback()
        raise

    storage = create_storage(settings)
    try:
        storage.delete(storage_key)
    except Exception:
        logger.warning(
            "Deleted resume DB row but failed to remove stored file resume_id=%s",
            resume_id,
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/resumes/{resume_id}/retry-extraction")
def retry_resume_extraction(
    resume_id: uuid.UUID,
    current_user: User = Depends(require_job_manager),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    resume = db.scalar(
        select(Resume)
        .where(Resume.id == resume_id, Resume.org_id == current_user.org_id)
        .with_for_update()
    )
    if resume is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Resume not found",
        )
    if resume.processing_status != "completed" or not (resume.extracted_text or "").strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="PDF processing must complete before retrying AI extraction.",
        )
    if not is_ai_provider_configured(settings):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI extraction provider is not configured.",
        )

    latest = db.scalar(
        select(ResumeExtraction)
        .where(
            ResumeExtraction.resume_id == resume.id,
            ResumeExtraction.org_id == current_user.org_id,
        )
        .order_by(
            ResumeExtraction.attempt_number.desc(),
            ResumeExtraction.created_at.desc(),
            ResumeExtraction.id.desc(),
        )
    )
    if latest is not None and latest.extraction_status == "completed":
        import json

        return Response(
            content=json.dumps({"status": "already_completed"}),
            status_code=status.HTTP_200_OK,
            media_type="application/json",
        )
    if latest is not None and latest.extraction_status == "processing":
        stale_before = datetime.now(timezone.utc) - timedelta(
            seconds=settings.ai_extraction_stale_seconds
        )
        if latest.updated_at >= stale_before:
            import json

            return Response(
                content=json.dumps({"status": "already_processing"}),
                status_code=status.HTTP_200_OK,
                media_type="application/json",
            )

    from app.workers.resume_tasks import extract_resume_task

    try:
        extract_resume_task.delay(str(resume.id))
    except Exception as exc:
        logger.warning(
            "Manual AI extraction retry failed to enqueue resume_id=%s error_type=%s",
            resume.id,
            type(exc).__name__,
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to queue AI extraction right now. Please try again later.",
        ) from exc

    record_audit_log(
        db,
        org_id=current_user.org_id,
        actor_user_id=current_user.id,
        action="resume.extraction_retried",
        entity_type="resume",
        entity_id=resume.id,
    )
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise

    import json

    return Response(
        content=json.dumps({"status": "queued"}),
        status_code=status.HTTP_202_ACCEPTED,
        media_type="application/json",
    )
