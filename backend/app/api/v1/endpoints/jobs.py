from __future__ import annotations

import math
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import require_job_manager
from app.db.session import get_db
from app.models import User
from app.repositories.job_repository import JobRepository
from app.schemas.job import (
    JobCreate,
    JobListResponse,
    JobRead,
    JobStatus,
    JobUpdate,
)
from app.services.job_service import JobService

router = APIRouter(prefix="/jobs", tags=["jobs"])


def get_job_service(db: Session = Depends(get_db)) -> JobService:
    return JobService(JobRepository(db))


@router.post("", response_model=JobRead, status_code=status.HTTP_201_CREATED)
def create_job(
    payload: JobCreate,
    current_user: User = Depends(require_job_manager),
    service: JobService = Depends(get_job_service),
) -> JobRead:
    job = service.create_job(current_user=current_user, payload=payload)
    return JobRead.from_job(job)


@router.get("", response_model=JobListResponse)
def list_jobs(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    search: str | None = Query(default=None, max_length=200),
    status_filter: JobStatus | None = Query(default=None, alias="status"),
    department: str | None = Query(default=None, min_length=1, max_length=100),
    sort_by: Literal["created_at", "updated_at", "title"] = Query(
        default="created_at"
    ),
    sort_order: Literal["asc", "desc"] = Query(default="desc"),
    current_user: User = Depends(require_job_manager),
    service: JobService = Depends(get_job_service),
) -> JobListResponse:
    jobs, total = service.list_jobs(
        current_user=current_user,
        page=page,
        page_size=page_size,
        search=search,
        status=status_filter,
        department=department,
        sort_by=sort_by,
        sort_order=sort_order,
    )
    total_pages = math.ceil(total / page_size) if total else 0
    return JobListResponse(
        items=[JobRead.from_job(job) for job in jobs],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
        has_next=page < total_pages,
        has_previous=page > 1,
    )


@router.get("/{job_id}", response_model=JobRead)
def get_job(
    job_id: uuid.UUID,
    current_user: User = Depends(require_job_manager),
    service: JobService = Depends(get_job_service),
) -> JobRead:
    job = service.get_job(current_user=current_user, job_id=job_id)
    return JobRead.from_job(job)


@router.patch("/{job_id}", response_model=JobRead)
def update_job(
    job_id: uuid.UUID,
    payload: JobUpdate,
    current_user: User = Depends(require_job_manager),
    service: JobService = Depends(get_job_service),
) -> JobRead:
    job = service.update_job(
        current_user=current_user,
        job_id=job_id,
        payload=payload,
    )
    return JobRead.from_job(job)


@router.delete("/{job_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_job(
    job_id: uuid.UUID,
    current_user: User = Depends(require_job_manager),
    service: JobService = Depends(get_job_service),
) -> Response:
    service.archive_job(current_user=current_user, job_id=job_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
