from __future__ import annotations

import math
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import require_job_manager
from app.db.session import get_db
from app.models import User
from app.repositories.analytics_repository import AnalyticsRepository
from app.schemas.analytics import (
    AnalyticsDateRange,
    AnalyticsGranularity,
    AnalyticsOverviewRead,
    AnalyticsTrendsRead,
    HiringFunnelRead,
    InterviewAnalyticsRead,
    JobPerformanceListResponse,
)
from app.services.analytics_service import AnalyticsService

router = APIRouter(prefix="/analytics", tags=["analytics"])


def get_analytics_service(db: Session = Depends(get_db)) -> AnalyticsService:
    return AnalyticsService(AnalyticsRepository(db))


@router.get("/overview", response_model=AnalyticsOverviewRead)
def get_analytics_overview(
    date_from: datetime | None = Query(default=None),
    date_to: datetime | None = Query(default=None),
    current_user: User = Depends(require_job_manager),
    service: AnalyticsService = Depends(get_analytics_service),
) -> AnalyticsOverviewRead:
    data = service.get_overview(
        current_user=current_user, date_from=date_from, date_to=date_to
    )
    return AnalyticsOverviewRead(**data)


@router.get("/hiring-funnel", response_model=HiringFunnelRead)
def get_hiring_funnel(
    date_from: datetime | None = Query(default=None),
    date_to: datetime | None = Query(default=None),
    current_user: User = Depends(require_job_manager),
    service: AnalyticsService = Depends(get_analytics_service),
) -> HiringFunnelRead:
    data = service.get_hiring_funnel(
        current_user=current_user, date_from=date_from, date_to=date_to
    )
    return HiringFunnelRead(**data)


@router.get("/jobs", response_model=JobPerformanceListResponse)
def get_job_performance(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    status: Literal["open", "closed"] | None = Query(default=None),
    search: str | None = Query(default=None, max_length=200),
    date_from: datetime | None = Query(default=None),
    date_to: datetime | None = Query(default=None),
    current_user: User = Depends(require_job_manager),
    service: AnalyticsService = Depends(get_analytics_service),
) -> JobPerformanceListResponse:
    items, total, norm_from, norm_to = service.get_job_performance(
        current_user=current_user,
        page=page,
        page_size=page_size,
        status=status,
        search=search,
        date_from=date_from,
        date_to=date_to,
    )
    total_pages = math.ceil(total / page_size) if total else 0
    return JobPerformanceListResponse(
        date_range=AnalyticsDateRange(date_from=norm_from, date_to=norm_to),
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
        has_next=page < total_pages,
        has_previous=page > 1,
    )


@router.get("/interviews", response_model=InterviewAnalyticsRead)
def get_interview_analytics(
    date_from: datetime | None = Query(default=None),
    date_to: datetime | None = Query(default=None),
    current_user: User = Depends(require_job_manager),
    service: AnalyticsService = Depends(get_analytics_service),
) -> InterviewAnalyticsRead:
    data = service.get_interview_analytics(
        current_user=current_user, date_from=date_from, date_to=date_to
    )
    return InterviewAnalyticsRead(**data)


@router.get("/trends", response_model=AnalyticsTrendsRead)
def get_analytics_trends(
    granularity: AnalyticsGranularity = Query(default="week"),
    date_from: datetime | None = Query(default=None),
    date_to: datetime | None = Query(default=None),
    current_user: User = Depends(require_job_manager),
    service: AnalyticsService = Depends(get_analytics_service),
) -> AnalyticsTrendsRead:
    data = service.get_trends(
        current_user=current_user,
        granularity=granularity,
        date_from=date_from,
        date_to=date_to,
    )
    return AnalyticsTrendsRead(**data)
