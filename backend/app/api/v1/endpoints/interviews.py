from __future__ import annotations

import math
import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.api.deps import require_job_manager
from app.db.session import get_db
from app.models import User
from app.repositories.interview_repository import InterviewRepository
from app.schemas.interview import (
    InterviewCancelRequest,
    InterviewCreate,
    InterviewDetailRead,
    InterviewFeedbackCreate,
    InterviewFeedbackListResponse,
    InterviewFeedbackRead,
    InterviewListResponse,
    InterviewMemberRead,
    InterviewRead,
    InterviewRound,
    InterviewScope,
    InterviewSortBy,
    InterviewStatus,
    InterviewStatusUpdate,
    InterviewType,
    InterviewUpdate,
    SortOrder,
)
from app.services.interview_service import InterviewService

router = APIRouter(tags=["interviews"])


def get_interview_service(db: Session = Depends(get_db)) -> InterviewService:
    return InterviewService(InterviewRepository(db))


@router.get(
    "/interviews/members",
    response_model=list[InterviewMemberRead],
)
def list_interview_members(
    current_user: User = Depends(require_job_manager),
    service: InterviewService = Depends(get_interview_service),
) -> list[InterviewMemberRead]:
    members = service.list_members(current_user)
    return [InterviewMemberRead.from_user(member) for member in members]


@router.post(
    "/interviews",
    response_model=InterviewRead,
    status_code=status.HTTP_201_CREATED,
)
def create_interview(
    payload: InterviewCreate,
    current_user: User = Depends(require_job_manager),
    service: InterviewService = Depends(get_interview_service),
) -> InterviewRead:
    interview = service.create_interview(
        current_user=current_user, payload=payload
    )
    return InterviewRead.from_interview(interview)


@router.get("/interviews", response_model=InterviewListResponse)
def list_interviews(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    search: str | None = Query(default=None, max_length=200),
    interview_status: InterviewStatus | None = Query(
        default=None, alias="status"
    ),
    interview_round: InterviewRound | None = Query(default=None),
    interview_type: InterviewType | None = Query(default=None),
    job_id: uuid.UUID | None = Query(default=None),
    candidate_id: uuid.UUID | None = Query(default=None),
    interviewer_user_id: uuid.UUID | None = Query(default=None),
    scope: InterviewScope = Query(default="all"),
    date_from: datetime | None = Query(default=None),
    date_to: datetime | None = Query(default=None),
    sort_by: InterviewSortBy = Query(default="scheduled_at"),
    sort_order: SortOrder = Query(default="asc"),
    current_user: User = Depends(require_job_manager),
    service: InterviewService = Depends(get_interview_service),
) -> InterviewListResponse:
    items, total = service.list_interviews(
        current_user=current_user,
        page=page,
        page_size=page_size,
        search=search,
        status=interview_status,
        interview_round=interview_round,
        interview_type=interview_type,
        job_id=job_id,
        candidate_id=candidate_id,
        interviewer_user_id=interviewer_user_id,
        scope=scope,
        date_from=date_from,
        date_to=date_to,
        sort_by=sort_by,
        sort_order=sort_order,
    )
    total_pages = math.ceil(total / page_size) if total else 0
    return InterviewListResponse(
        items=[InterviewRead.from_interview(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
        has_next=page < total_pages,
        has_previous=page > 1,
    )


@router.get(
    "/interviews/{interview_id}",
    response_model=InterviewDetailRead,
)
def get_interview(
    interview_id: uuid.UUID,
    current_user: User = Depends(require_job_manager),
    service: InterviewService = Depends(get_interview_service),
) -> InterviewDetailRead:
    interview, feedback = service.get_interview(
        current_user=current_user, interview_id=interview_id
    )
    return InterviewDetailRead.from_interview_detail(interview, feedback)


@router.patch(
    "/interviews/{interview_id}",
    response_model=InterviewRead,
)
def update_interview(
    interview_id: uuid.UUID,
    payload: InterviewUpdate,
    current_user: User = Depends(require_job_manager),
    service: InterviewService = Depends(get_interview_service),
) -> InterviewRead:
    interview = service.update_interview(
        current_user=current_user,
        interview_id=interview_id,
        payload=payload,
    )
    return InterviewRead.from_interview(interview)


@router.post(
    "/interviews/{interview_id}/cancel",
    response_model=InterviewRead,
)
def cancel_interview(
    interview_id: uuid.UUID,
    payload: InterviewCancelRequest | None = None,
    current_user: User = Depends(require_job_manager),
    service: InterviewService = Depends(get_interview_service),
) -> InterviewRead:
    interview = service.cancel_interview(
        current_user=current_user,
        interview_id=interview_id,
        reason=payload.reason if payload is not None else None,
    )
    return InterviewRead.from_interview(interview)


@router.patch(
    "/interviews/{interview_id}/status",
    response_model=InterviewRead,
)
def update_interview_status(
    interview_id: uuid.UUID,
    payload: InterviewStatusUpdate,
    current_user: User = Depends(require_job_manager),
    service: InterviewService = Depends(get_interview_service),
) -> InterviewRead:
    interview = service.update_status(
        current_user=current_user,
        interview_id=interview_id,
        payload=payload,
    )
    return InterviewRead.from_interview(interview)


@router.get(
    "/candidates/{candidate_id}/interviews",
    response_model=InterviewListResponse,
)
def list_candidate_interviews(
    candidate_id: uuid.UUID,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(require_job_manager),
    service: InterviewService = Depends(get_interview_service),
) -> InterviewListResponse:
    items, total = service.list_candidate_interviews(
        current_user=current_user,
        candidate_id=candidate_id,
        page=page,
        page_size=page_size,
    )
    total_pages = math.ceil(total / page_size) if total else 0
    return InterviewListResponse(
        items=[InterviewRead.from_interview(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
        has_next=page < total_pages,
        has_previous=page > 1,
    )


@router.get(
    "/jobs/{job_id}/interviews",
    response_model=InterviewListResponse,
)
def list_job_interviews(
    job_id: uuid.UUID,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(require_job_manager),
    service: InterviewService = Depends(get_interview_service),
) -> InterviewListResponse:
    items, total = service.list_job_interviews(
        current_user=current_user,
        job_id=job_id,
        page=page,
        page_size=page_size,
    )
    total_pages = math.ceil(total / page_size) if total else 0
    return InterviewListResponse(
        items=[InterviewRead.from_interview(item) for item in items],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
        has_next=page < total_pages,
        has_previous=page > 1,
    )


@router.post(
    "/interviews/{interview_id}/feedback",
    response_model=InterviewFeedbackRead,
    status_code=status.HTTP_201_CREATED,
)
def submit_interview_feedback(
    interview_id: uuid.UUID,
    payload: InterviewFeedbackCreate,
    current_user: User = Depends(require_job_manager),
    service: InterviewService = Depends(get_interview_service),
) -> InterviewFeedbackRead:
    feedback = service.submit_feedback(
        current_user=current_user,
        interview_id=interview_id,
        payload=payload,
    )
    return InterviewFeedbackRead.from_feedback(feedback)


@router.get(
    "/interviews/{interview_id}/feedback",
    response_model=InterviewFeedbackListResponse,
)
def list_interview_feedback(
    interview_id: uuid.UUID,
    current_user: User = Depends(require_job_manager),
    service: InterviewService = Depends(get_interview_service),
) -> InterviewFeedbackListResponse:
    items = service.list_feedback(
        current_user=current_user, interview_id=interview_id
    )
    return InterviewFeedbackListResponse(
        interview_id=interview_id,
        items=[InterviewFeedbackRead.from_feedback(item) for item in items],
        total=len(items),
    )


@router.get(
    "/interviews/{interview_id}/feedback/{feedback_id}",
    response_model=InterviewFeedbackRead,
)
def get_interview_feedback(
    interview_id: uuid.UUID,
    feedback_id: uuid.UUID,
    current_user: User = Depends(require_job_manager),
    service: InterviewService = Depends(get_interview_service),
) -> InterviewFeedbackRead:
    feedback = service.get_feedback(
        current_user=current_user,
        interview_id=interview_id,
        feedback_id=feedback_id,
    )
    return InterviewFeedbackRead.from_feedback(feedback)
