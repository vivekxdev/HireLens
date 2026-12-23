from __future__ import annotations

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel

AnalyticsGranularity = Literal["day", "week", "month"]


class AnalyticsDateRange(BaseModel):
    date_from: datetime | None = None
    date_to: datetime | None = None


class AnalyticsOverviewRead(BaseModel):
    date_range: AnalyticsDateRange
    total_jobs: int
    active_jobs: int
    closed_jobs: int
    total_candidates: int
    total_resumes: int
    total_interviews: int
    completed_interviews: int
    hired_candidates: int
    avg_time_to_hire_days: float | None
    time_to_hire_sample_size: int
    methodology_note: str


class FunnelStageRead(BaseModel):
    stage: Literal[
        "entered_workflow",
        "shortlisted",
        "interview",
        "selected",
        "hired",
        "rejected",
        "withdrawn",
    ]
    label: string_or_str
    count: int
    current_count: int
    conversion_from_entered_pct: float | None
    conversion_from_previous_pct: float | None


string_or_str = str


class HiringFunnelRead(BaseModel):
    date_range: AnalyticsDateRange
    entered_workflow: int
    stages: list[FunnelStageRead]
    methodology_note: str


class JobPerformanceItemRead(BaseModel):
    job_id: uuid.UUID
    title: str
    department: str | None
    status: Literal["open", "closed"]
    created_at: datetime
    candidates_count: int
    shortlisted_count: int
    interviewed_count: int
    hired_count: int
    rejected_count: int
    shortlist_rate_pct: float | None
    hire_rate_pct: float | None
    interview_to_hire_pct: float | None


class JobPerformanceListResponse(BaseModel):
    date_range: AnalyticsDateRange
    items: list[JobPerformanceItemRead]
    total: int
    page: int
    page_size: int
    total_pages: int
    has_next: bool
    has_previous: bool


class DistributionBucketRead(BaseModel):
    key: str
    count: int


class FeedbackAveragesRead(BaseModel):
    technical_skills: float | None
    communication: float | None
    problem_solving: float | None
    overall: float | None


class InterviewAnalyticsRead(BaseModel):
    date_range: AnalyticsDateRange
    total_interviews: int
    scheduled_count: int
    completed_count: int
    cancelled_count: int
    no_show_count: int
    completion_rate_pct: float | None
    by_round: list[DistributionBucketRead]
    by_type: list[DistributionBucketRead]
    feedback_count: int
    recommendations: list[DistributionBucketRead]
    averages: FeedbackAveragesRead


class TrendPointRead(BaseModel):
    period: str
    count: int


class AnalyticsTrendsRead(BaseModel):
    date_range: AnalyticsDateRange
    granularity: AnalyticsGranularity
    candidates: list[TrendPointRead]
    interviews: list[TrendPointRead]
    hires: list[TrendPointRead]
