from __future__ import annotations

from datetime import datetime, timezone

from app.models import User
from app.repositories.analytics_repository import AnalyticsRepository


class AnalyticsValidationError(Exception):
    """Raised when analytics query parameters (e.g. date range) are invalid."""


def normalize_date_range(
    date_from: datetime | None, date_to: datetime | None
) -> tuple[datetime | None, datetime | None]:
    norm_from = (
        date_from.replace(tzinfo=timezone.utc)
        if date_from is not None and date_from.tzinfo is None
        else date_from
    )
    norm_to = (
        date_to.replace(tzinfo=timezone.utc)
        if date_to is not None and date_to.tzinfo is None
        else date_to
    )
    if norm_from is not None and norm_to is not None and norm_from > norm_to:
        raise AnalyticsValidationError("date_from must be on or before date_to")
    return norm_from, norm_to


class AnalyticsService:
    def __init__(self, repository: AnalyticsRepository) -> None:
        self.repository = repository

    def get_overview(
        self,
        *,
        current_user: User,
        date_from: datetime | None = None,
        date_to: datetime | None = None,
    ) -> dict[str, object]:
        norm_from, norm_to = normalize_date_range(date_from, date_to)
        data = self.repository.get_overview(
            org_id=current_user.org_id,
            date_from=norm_from,
            date_to=norm_to,
        )
        return {
            **data,
            "date_range": {"date_from": norm_from, "date_to": norm_to},
            "methodology_note": (
                "Soft-archived jobs are excluded from job, resume, interview, "
                "and hire counts. Time to hire averages days from candidate "
                "creation to the earliest 'hired' transition per job and "
                "candidate; records missing valid ordering are excluded."
            ),
        }

    def get_hiring_funnel(
        self,
        *,
        current_user: User,
        date_from: datetime | None = None,
        date_to: datetime | None = None,
    ) -> dict[str, object]:
        norm_from, norm_to = normalize_date_range(date_from, date_to)
        data = self.repository.get_hiring_funnel(
            org_id=current_user.org_id,
            date_from=norm_from,
            date_to=norm_to,
        )
        return {
            **data,
            "date_range": {"date_from": norm_from, "date_to": norm_to},
            "methodology_note": (
                "Stage counts deduplicate by distinct (job_id, candidate_id) "
                "pair across non-archived jobs. 'count' reflects pairs that "
                "ever reached the stage; 'current_count' reflects current "
                "application status."
            ),
        }

    def get_job_performance(
        self,
        *,
        current_user: User,
        page: int = 1,
        page_size: int = 20,
        status: str | None = None,
        search: str | None = None,
        date_from: datetime | None = None,
        date_to: datetime | None = None,
    ) -> tuple[list[dict[str, object]], int, datetime | None, datetime | None]:
        norm_from, norm_to = normalize_date_range(date_from, date_to)
        items, total = self.repository.get_job_performance(
            org_id=current_user.org_id,
            page=page,
            page_size=page_size,
            status=status,
            search=search,
            date_from=norm_from,
            date_to=norm_to,
        )
        return items, total, norm_from, norm_to

    def get_interview_analytics(
        self,
        *,
        current_user: User,
        date_from: datetime | None = None,
        date_to: datetime | None = None,
    ) -> dict[str, object]:
        norm_from, norm_to = normalize_date_range(date_from, date_to)
        data = self.repository.get_interview_analytics(
            org_id=current_user.org_id,
            date_from=norm_from,
            date_to=norm_to,
        )
        return {
            **data,
            "date_range": {"date_from": norm_from, "date_to": norm_to},
        }

    def get_trends(
        self,
        *,
        current_user: User,
        granularity: str = "week",
        date_from: datetime | None = None,
        date_to: datetime | None = None,
    ) -> dict[str, object]:
        norm_from, norm_to = normalize_date_range(date_from, date_to)
        data = self.repository.get_trends(
            org_id=current_user.org_id,
            granularity=granularity,
            date_from=norm_from,
            date_to=norm_to,
        )
        return {
            **data,
            "date_range": {"date_from": norm_from, "date_to": norm_to},
        }
