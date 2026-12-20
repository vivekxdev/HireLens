from __future__ import annotations

import math
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import require_job_manager
from app.core.config import get_settings
from app.db.session import get_db
from app.matching.skills import SkillNormalizer
from app.matching.weights import MatchWeights
from app.models import User
from app.repositories.job_repository import JobRepository
from app.repositories.matching_repository import MatchingRepository
from app.schemas.matching import JobMatchListResponse
from app.services.matching_service import MatchingService

router = APIRouter(prefix="/jobs", tags=["matches"])


def get_matching_service(db: Session = Depends(get_db)) -> MatchingService:
    settings = get_settings()
    weights = MatchWeights(
        required_skills=settings.match_weight_required_skills,
        relevant_experience=settings.match_weight_relevant_experience,
        preferred_skills=settings.match_weight_preferred_skills,
        education=settings.match_weight_education,
        certifications=settings.match_weight_certifications,
    )
    normalizer = SkillNormalizer.with_extra_aliases(
        settings.match_skill_aliases
    )
    return MatchingService(
        JobRepository(db),
        MatchingRepository(db),
        weights=weights,
        skill_normalizer=normalizer,
    )


@router.get("/{job_id}/matches", response_model=JobMatchListResponse)
def get_job_matches(
    job_id: uuid.UUID,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    min_score: float | None = Query(default=None, ge=0, le=100),
    sort_by: Literal["score", "created_at"] = Query(default="score"),
    sort_order: Literal["asc", "desc"] = Query(default="desc"),
    current_user: User = Depends(require_job_manager),
    service: MatchingService = Depends(get_matching_service),
) -> JobMatchListResponse:
    job_info, items, total = service.list_matches(
        current_user=current_user,
        job_id=job_id,
        page=page,
        page_size=page_size,
        min_score=min_score,
        sort_by=sort_by,
        sort_order=sort_order,
    )
    total_pages = math.ceil(total / page_size) if total else 0
    return JobMatchListResponse(
        job=job_info,
        configured_weights=service.weights,
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
        has_next=page < total_pages,
        has_previous=page > 1,
    )
