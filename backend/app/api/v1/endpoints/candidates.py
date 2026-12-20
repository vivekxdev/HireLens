from __future__ import annotations

import math
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from pydantic import StringConstraints
from sqlalchemy.orm import Session

from app.api.deps import require_job_manager
from app.db.session import get_db
from app.models import User
from app.repositories.candidate_repository import CandidateRepository
from app.repositories.job_repository import JobRepository
from app.schemas.candidate import CandidateDetail, CandidateListResponse
from app.schemas.extraction import ExtractionStatus
from app.services.candidate_service import CandidateService

router = APIRouter(prefix="/candidates", tags=["candidates"])

SkillFilter = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=100),
]


def get_candidate_service(db: Session = Depends(get_db)) -> CandidateService:
    return CandidateService(
        CandidateRepository(db),
        job_repository=JobRepository(db),
    )


@router.get("", response_model=CandidateListResponse)
def list_candidates(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    search: str | None = Query(default=None, max_length=320),
    job_id: uuid.UUID | None = Query(default=None),
    extraction_status: ExtractionStatus | None = Query(default=None),
    skill: SkillFilter | None = Query(default=None),
    sort_by: Literal["created_at"] = Query(default="created_at"),
    sort_order: Literal["asc", "desc"] = Query(default="desc"),
    current_user: User = Depends(require_job_manager),
    service: CandidateService = Depends(get_candidate_service),
) -> CandidateListResponse:
    items, total = service.list_candidates(
        current_user=current_user,
        page=page,
        page_size=page_size,
        search=search,
        job_id=job_id,
        extraction_status=extraction_status,
        skill=skill,
        sort_by=sort_by,
        sort_order=sort_order,
    )
    total_pages = math.ceil(total / page_size) if total else 0
    return CandidateListResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
        has_next=page < total_pages,
        has_previous=page > 1,
    )


@router.get("/{candidate_id}", response_model=CandidateDetail)
def get_candidate(
    candidate_id: uuid.UUID,
    current_user: User = Depends(require_job_manager),
    service: CandidateService = Depends(get_candidate_service),
) -> CandidateDetail:
    return service.get_candidate(
        current_user=current_user,
        candidate_id=candidate_id,
    )
