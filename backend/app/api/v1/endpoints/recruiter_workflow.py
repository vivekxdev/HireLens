from __future__ import annotations

import math
import uuid

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import require_job_manager
from app.db.session import get_db
from app.models import User
from app.repositories.candidate_application_repository import (
    CandidateApplicationRepository,
)
from app.schemas.recruiter_workflow import (
    CandidateApplicationHistoryRead,
    CandidateApplicationRead,
    CandidateDecisionRead,
    CandidateHistoryListResponse,
    CandidateStatusUpdate,
    DecisionCreate,
    ShortlistCandidateRead,
    ShortlistListResponse,
)
from app.services.recruiter_workflow_service import RecruiterWorkflowService

router = APIRouter(prefix="/jobs", tags=["recruiter-workflow"])


def get_recruiter_workflow_service(
    db: Session = Depends(get_db),
) -> RecruiterWorkflowService:
    return RecruiterWorkflowService(CandidateApplicationRepository(db))


@router.post(
    "/{job_id}/candidates/{candidate_id}/shortlist",
    response_model=CandidateApplicationRead,
    status_code=status.HTTP_201_CREATED,
)
def add_candidate_to_shortlist(
    job_id: uuid.UUID,
    candidate_id: uuid.UUID,
    response: Response,
    current_user: User = Depends(require_job_manager),
    service: RecruiterWorkflowService = Depends(get_recruiter_workflow_service),
) -> CandidateApplicationRead:
    application, changed = service.add_to_shortlist(
        current_user=current_user,
        job_id=job_id,
        candidate_id=candidate_id,
    )
    if not changed:
        response.status_code = status.HTTP_200_OK
    return CandidateApplicationRead.from_application(application)


@router.delete(
    "/{job_id}/candidates/{candidate_id}/shortlist",
    status_code=status.HTTP_204_NO_CONTENT,
)
def remove_candidate_from_shortlist(
    job_id: uuid.UUID,
    candidate_id: uuid.UUID,
    current_user: User = Depends(require_job_manager),
    service: RecruiterWorkflowService = Depends(get_recruiter_workflow_service),
) -> Response:
    service.remove_from_shortlist(
        current_user=current_user,
        job_id=job_id,
        candidate_id=candidate_id,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{job_id}/shortlist", response_model=ShortlistListResponse)
def list_job_shortlist(
    job_id: uuid.UUID,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    current_user: User = Depends(require_job_manager),
    service: RecruiterWorkflowService = Depends(get_recruiter_workflow_service),
) -> ShortlistListResponse:
    applications, total = service.list_shortlist(
        current_user=current_user,
        job_id=job_id,
        page=page,
        page_size=page_size,
    )
    total_pages = math.ceil(total / page_size) if total else 0
    return ShortlistListResponse(
        job_id=job_id,
        items=[
            ShortlistCandidateRead.from_application(
                application,
                application.candidate,
            )
            for application in applications
        ],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
        has_next=page < total_pages,
        has_previous=page > 1,
    )


@router.patch(
    "/{job_id}/candidates/{candidate_id}/status",
    response_model=CandidateApplicationRead | None,
)
def update_candidate_status(
    job_id: uuid.UUID,
    candidate_id: uuid.UUID,
    payload: CandidateStatusUpdate,
    current_user: User = Depends(require_job_manager),
    service: RecruiterWorkflowService = Depends(get_recruiter_workflow_service),
) -> CandidateApplicationRead | None:
    application = service.update_status(
        current_user=current_user,
        job_id=job_id,
        candidate_id=candidate_id,
        payload=payload,
    )
    if application is None:
        return None
    return CandidateApplicationRead.from_application(application)


@router.post(
    "/{job_id}/candidates/{candidate_id}/decisions",
    response_model=CandidateDecisionRead,
    status_code=status.HTTP_201_CREATED,
)
def record_candidate_decision(
    job_id: uuid.UUID,
    candidate_id: uuid.UUID,
    payload: DecisionCreate,
    response: Response,
    current_user: User = Depends(require_job_manager),
    service: RecruiterWorkflowService = Depends(get_recruiter_workflow_service),
) -> CandidateDecisionRead:
    application, history = service.record_decision(
        current_user=current_user,
        job_id=job_id,
        candidate_id=candidate_id,
        payload=payload,
    )
    if history is None:
        response.status_code = status.HTTP_200_OK
    return CandidateDecisionRead(
        application=CandidateApplicationRead.from_application(application),
        history=(
            CandidateApplicationHistoryRead.from_history(history)
            if history is not None
            else None
        ),
    )


@router.get(
    "/{job_id}/candidates/{candidate_id}/history",
    response_model=CandidateHistoryListResponse,
)
def get_candidate_workflow_history(
    job_id: uuid.UUID,
    candidate_id: uuid.UUID,
    current_user: User = Depends(require_job_manager),
    service: RecruiterWorkflowService = Depends(get_recruiter_workflow_service),
) -> CandidateHistoryListResponse:
    history = service.list_history(
        current_user=current_user,
        job_id=job_id,
        candidate_id=candidate_id,
    )
    return CandidateHistoryListResponse(
        job_id=job_id,
        candidate_id=candidate_id,
        items=[
            CandidateApplicationHistoryRead.from_history(item)
            for item in history
        ],
        total=len(history),
    )
