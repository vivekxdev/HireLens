from __future__ import annotations

import math
import uuid
from collections.abc import Callable

from fastapi import APIRouter, Depends, File, Query, UploadFile, status
from sqlalchemy.orm import Session

from app.api.deps import require_job_manager
from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.models import User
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
from app.services.pdf_extraction_service import PDFExtractionService
from app.services.resume_extraction_query_service import (
    ResumeExtractionQueryService,
)
from app.services.resume_service import (
    ResumeService,
    UploadedFileInput,
)
from app.storage.factory import create_storage

router = APIRouter(tags=["resumes"])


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
