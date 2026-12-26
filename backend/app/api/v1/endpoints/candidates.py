from __future__ import annotations

import math
import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import StringConstraints
from sqlalchemy.orm import Session

from app.api.deps import require_admin, require_job_manager
from app.db.session import get_db
from app.models import Candidate, User
from app.repositories.candidate_repository import CandidateRepository
from app.repositories.job_repository import JobRepository
from app.schemas.candidate import (
    CandidateCreate,
    CandidateDetail,
    CandidateListResponse,
    CandidateUpdate,
)
from app.schemas.extraction import ExtractionStatus
from app.services.audit_service import record_audit_log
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


@router.post("", response_model=CandidateDetail, status_code=status.HTTP_201_CREATED)
def create_candidate(
    payload: CandidateCreate,
    current_user: User = Depends(require_job_manager),
    db: Session = Depends(get_db),
    service: CandidateService = Depends(get_candidate_service),
) -> CandidateDetail:
    if not (payload.full_name or payload.email or payload.phone):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Provide at least one of full_name, email, or phone.",
        )
    repo = CandidateRepository(db)
    if payload.email is not None:
        duplicate = repo.get_by_email_for_org(current_user.org_id, payload.email)
        if duplicate is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A candidate with this email already exists in your organization.",
            )
    candidate = Candidate(
        org_id=current_user.org_id,
        full_name=payload.full_name,
        email=payload.email,
        phone=payload.phone,
    )
    repo.create(candidate)
    try:
        db.flush()
        record_audit_log(
            db,
            org_id=current_user.org_id,
            actor_user_id=current_user.id,
            action="candidate.created",
            entity_type="candidate",
            entity_id=candidate.id,
        )
        db.commit()
    except Exception:
        db.rollback()
        raise
    return service.get_candidate(
        current_user=current_user, candidate_id=candidate.id
    )


@router.patch("/{candidate_id}", response_model=CandidateDetail)
def update_candidate(
    candidate_id: uuid.UUID,
    payload: CandidateUpdate,
    current_user: User = Depends(require_job_manager),
    db: Session = Depends(get_db),
    service: CandidateService = Depends(get_candidate_service),
) -> CandidateDetail:
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="At least one field must be provided for update.",
        )
    repo = CandidateRepository(db)
    candidate = repo.get_for_org(candidate_id, current_user.org_id)
    if candidate is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Candidate not found",
        )
    if "email" in updates and updates["email"] is not None:
        duplicate = repo.get_by_email_for_org(
            current_user.org_id,
            updates["email"],
            exclude_candidate_id=candidate.id,
        )
        if duplicate is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A candidate with this email already exists in your organization.",
            )
    for field, value in updates.items():
        setattr(candidate, field, value)
    record_audit_log(
        db,
        org_id=current_user.org_id,
        actor_user_id=current_user.id,
        action="candidate.updated",
        entity_type="candidate",
        entity_id=candidate.id,
        metadata={"fields": sorted(updates.keys())},
    )
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    return service.get_candidate(
        current_user=current_user, candidate_id=candidate.id
    )


@router.delete("/{candidate_id}", status_code=status.HTTP_204_NO_CONTENT)
def archive_candidate(
    candidate_id: uuid.UUID,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> Response:
    from datetime import datetime, timezone

    repo = CandidateRepository(db)
    candidate = repo.get_for_org(candidate_id, admin.org_id)
    if candidate is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Candidate not found",
        )
    candidate.archived_at = datetime.now(timezone.utc)
    record_audit_log(
        db,
        org_id=admin.org_id,
        actor_user_id=admin.id,
        action="candidate.archived",
        entity_type="candidate",
        entity_id=candidate.id,
    )
    try:
        db.commit()
    except Exception:
        db.rollback()
        raise
    return Response(status_code=status.HTTP_204_NO_CONTENT)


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
