from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import and_, case, distinct, func, literal, or_, select, union
from sqlalchemy.orm import Session

from app.models import (
    Candidate,
    CandidateApplication,
    CandidateApplicationHistory,
    Interview,
    InterviewFeedback,
    Job,
    Resume,
)
from app.repositories._like import escape_like


def _pct(numerator: int, denominator: int) -> float | None:
    if denominator <= 0:
        return None
    return round((numerator / denominator) * 100, 1)


class AnalyticsRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def get_overview(
        self,
        *,
        org_id: uuid.UUID,
        date_from: datetime | None = None,
        date_to: datetime | None = None,
    ) -> dict[str, object]:
        # Active / closed / total non-archived jobs
        job_filters = [Job.org_id == org_id, Job.archived_at.is_(None)]
        if date_from is not None:
            job_filters.append(Job.created_at >= date_from)
        if date_to is not None:
            job_filters.append(Job.created_at <= date_to)

        job_row = self.db.execute(
            select(
                func.count(Job.id).label("total_jobs"),
                func.coalesce(
                    func.sum(case((Job.status == "open", 1), else_=0)), 0
                ).label("active_jobs"),
                func.coalesce(
                    func.sum(case((Job.status == "closed", 1), else_=0)), 0
                ).label("closed_jobs"),
            ).where(*job_filters)
        ).one()

        # Total candidates
        cand_filters = [Candidate.org_id == org_id]
        if date_from is not None:
            cand_filters.append(Candidate.created_at >= date_from)
        if date_to is not None:
            cand_filters.append(Candidate.created_at <= date_to)
        total_candidates = int(
            self.db.scalar(
                select(func.count(Candidate.id)).where(*cand_filters)
            )
            or 0
        )

        # Total resumes on non-archived jobs
        res_filters = [
            Resume.org_id == org_id,
            Job.archived_at.is_(None),
        ]
        if date_from is not None:
            res_filters.append(Resume.created_at >= date_from)
        if date_to is not None:
            res_filters.append(Resume.created_at <= date_to)
        total_resumes = int(
            self.db.scalar(
                select(func.count(Resume.id))
                .join(Job, Resume.job_id == Job.id)
                .where(*res_filters)
            )
            or 0
        )

        # Interviews on non-archived jobs
        iv_filters = [
            Interview.org_id == org_id,
            Job.archived_at.is_(None),
        ]
        if date_from is not None:
            iv_filters.append(Interview.scheduled_at >= date_from)
        if date_to is not None:
            iv_filters.append(Interview.scheduled_at <= date_to)
        iv_row = self.db.execute(
            select(
                func.count(Interview.id).label("total_interviews"),
                func.coalesce(
                    func.sum(
                        case((Interview.status == "completed", 1), else_=0)
                    ),
                    0,
                ).label("completed_interviews"),
            )
            .join(Job, Interview.job_id == Job.id)
            .where(*iv_filters)
        ).one()

        # Distinct hired candidates (current status = 'hired' on non-archived jobs)
        hired_filters = [
            CandidateApplication.org_id == org_id,
            CandidateApplication.status == "hired",
            Job.archived_at.is_(None),
        ]
        if date_from is not None:
            hired_filters.append(CandidateApplication.updated_at >= date_from)
        if date_to is not None:
            hired_filters.append(CandidateApplication.updated_at <= date_to)
        hired_candidates = int(
            self.db.scalar(
                select(func.count(distinct(CandidateApplication.candidate_id)))
                .join(Job, CandidateApplication.job_id == Job.id)
                .where(*hired_filters)
            )
            or 0
        )

        # Time to hire: earliest hire transition per (job_id, candidate_id) - candidate.created_at
        hire_events_filters = [
            CandidateApplicationHistory.org_id == org_id,
            CandidateApplicationHistory.new_status == "hired",
            Job.archived_at.is_(None),
        ]
        if date_from is not None:
            hire_events_filters.append(
                CandidateApplicationHistory.created_at >= date_from
            )
        if date_to is not None:
            hire_events_filters.append(
                CandidateApplicationHistory.created_at <= date_to
            )

        earliest_hires = (
            select(
                CandidateApplicationHistory.job_id.label("job_id"),
                CandidateApplicationHistory.candidate_id.label("candidate_id"),
                func.min(CandidateApplicationHistory.created_at).label(
                    "hired_at"
                ),
            )
            .join(Job, CandidateApplicationHistory.job_id == Job.id)
            .where(*hire_events_filters)
            .group_by(
                CandidateApplicationHistory.job_id,
                CandidateApplicationHistory.candidate_id,
            )
            .subquery()
        )

        tth_row = self.db.execute(
            select(
                func.count(earliest_hires.c.candidate_id).label("sample_size"),
                func.avg(
                    func.extract(
                        "epoch",
                        earliest_hires.c.hired_at - Candidate.created_at,
                    )
                    / 86400.0
                ).label("avg_days"),
            )
            .join(Candidate, earliest_hires.c.candidate_id == Candidate.id)
            .where(earliest_hires.c.hired_at >= Candidate.created_at)
        ).one()

        sample_size = int(tth_row.sample_size or 0)
        avg_days = (
            round(float(tth_row.avg_days), 1)
            if sample_size > 0 and tth_row.avg_days is not None
            else None
        )

        return {
            "total_jobs": int(job_row.total_jobs or 0),
            "active_jobs": int(job_row.active_jobs or 0),
            "closed_jobs": int(job_row.closed_jobs or 0),
            "total_candidates": total_candidates,
            "total_resumes": total_resumes,
            "total_interviews": int(iv_row.total_interviews or 0),
            "completed_interviews": int(iv_row.completed_interviews or 0),
            "hired_candidates": hired_candidates,
            "avg_time_to_hire_days": avg_days,
            "time_to_hire_sample_size": sample_size,
        }

    def get_hiring_funnel(
        self,
        *,
        org_id: uuid.UUID,
        date_from: datetime | None = None,
        date_to: datetime | None = None,
    ) -> dict[str, object]:
        # Entered workflow: distinct (job_id, candidate_id) with a resume OR application on active jobs
        resume_pair_filters = [
            Resume.org_id == org_id,
            Job.archived_at.is_(None),
        ]
        app_pair_filters = [
            CandidateApplication.org_id == org_id,
            Job.archived_at.is_(None),
        ]
        if date_from is not None:
            resume_pair_filters.append(Resume.created_at >= date_from)
            app_pair_filters.append(CandidateApplication.created_at >= date_from)
        if date_to is not None:
            resume_pair_filters.append(Resume.created_at <= date_to)
            app_pair_filters.append(CandidateApplication.created_at <= date_to)

        entered_union = union(
            select(Resume.job_id, Resume.candidate_id)
            .join(Job, Resume.job_id == Job.id)
            .where(*resume_pair_filters),
            select(
                CandidateApplication.job_id,
                CandidateApplication.candidate_id,
            )
            .join(Job, CandidateApplication.job_id == Job.id)
            .where(*app_pair_filters),
        ).subquery()

        entered_count = int(
            self.db.scalar(select(func.count()).select_from(entered_union)) or 0
        )

        # Historical stage counts (distinct job_id, candidate_id ever reaching stage)
        hist_filters = [
            CandidateApplicationHistory.org_id == org_id,
            Job.archived_at.is_(None),
        ]
        if date_from is not None:
            hist_filters.append(
                CandidateApplicationHistory.created_at >= date_from
            )
        if date_to is not None:
            hist_filters.append(
                CandidateApplicationHistory.created_at <= date_to
            )

        hist_distinct = (
            select(
                CandidateApplicationHistory.new_status.label("stage"),
                CandidateApplicationHistory.job_id.label("job_id"),
                CandidateApplicationHistory.candidate_id.label("candidate_id"),
            )
            .join(Job, CandidateApplicationHistory.job_id == Job.id)
            .where(*hist_filters)
            .distinct()
            .subquery()
        )

        hist_rows = self.db.execute(
            select(
                hist_distinct.c.stage,
                func.count().label("cnt"),
            ).group_by(hist_distinct.c.stage)
        ).all()
        ever_map: dict[str, int] = {
            row.stage: int(row.cnt or 0) for row in hist_rows
        }

        # Current status counts on non-archived jobs
        curr_filters = [
            CandidateApplication.org_id == org_id,
            Job.archived_at.is_(None),
        ]
        if date_from is not None:
            curr_filters.append(CandidateApplication.updated_at >= date_from)
        if date_to is not None:
            curr_filters.append(CandidateApplication.updated_at <= date_to)

        curr_rows = self.db.execute(
            select(
                CandidateApplication.status,
                func.count().label("cnt"),
            )
            .join(Job, CandidateApplication.job_id == Job.id)
            .where(*curr_filters)
            .group_by(CandidateApplication.status)
        ).all()
        curr_map: dict[str, int] = {
            row.status: int(row.cnt or 0) for row in curr_rows
        }

        # Ensure current count never exceeds ever-reached (e.g. if history date filter excludes earlier creation)
        def stage_ever(stage: str) -> int:
            return max(ever_map.get(stage, 0), curr_map.get(stage, 0))

        shortlisted = stage_ever("shortlisted")
        interview = stage_ever("interview")
        selected = stage_ever("selected")
        hired = stage_ever("hired")
        rejected = stage_ever("rejected")
        withdrawn = stage_ever("withdrawn")

        stages = [
            {
                "stage": "entered_workflow",
                "label": "Entered workflow",
                "count": entered_count,
                "current_count": curr_map.get("new", 0),
                "conversion_from_entered_pct": (
                    100.0 if entered_count > 0 else None
                ),
                "conversion_from_previous_pct": None,
            },
            {
                "stage": "shortlisted",
                "label": "Shortlisted",
                "count": shortlisted,
                "current_count": curr_map.get("shortlisted", 0),
                "conversion_from_entered_pct": _pct(shortlisted, entered_count),
                "conversion_from_previous_pct": _pct(
                    shortlisted, entered_count
                ),
            },
            {
                "stage": "interview",
                "label": "Moved to interview",
                "count": interview,
                "current_count": curr_map.get("interview", 0),
                "conversion_from_entered_pct": _pct(interview, entered_count),
                "conversion_from_previous_pct": _pct(interview, shortlisted),
            },
            {
                "stage": "selected",
                "label": "Selected",
                "count": selected,
                "current_count": curr_map.get("selected", 0),
                "conversion_from_entered_pct": _pct(selected, entered_count),
                "conversion_from_previous_pct": _pct(selected, interview),
            },
            {
                "stage": "hired",
                "label": "Hired",
                "count": hired,
                "current_count": curr_map.get("hired", 0),
                "conversion_from_entered_pct": _pct(hired, entered_count),
                "conversion_from_previous_pct": _pct(hired, selected),
            },
            {
                "stage": "rejected",
                "label": "Rejected",
                "count": rejected,
                "current_count": curr_map.get("rejected", 0),
                "conversion_from_entered_pct": _pct(rejected, entered_count),
                "conversion_from_previous_pct": None,
            },
            {
                "stage": "withdrawn",
                "label": "Withdrawn",
                "count": withdrawn,
                "current_count": curr_map.get("withdrawn", 0),
                "conversion_from_entered_pct": _pct(withdrawn, entered_count),
                "conversion_from_previous_pct": None,
            },
        ]

        return {
            "entered_workflow": entered_count,
            "stages": stages,
        }

    def get_job_performance(
        self,
        *,
        org_id: uuid.UUID,
        page: int = 1,
        page_size: int = 20,
        status: str | None = None,
        search: str | None = None,
        date_from: datetime | None = None,
        date_to: datetime | None = None,
    ) -> tuple[list[dict[str, object]], int]:
        job_filters = [Job.org_id == org_id, Job.archived_at.is_(None)]
        if status:
            job_filters.append(Job.status == status)
        if search:
            escaped = escape_like(search)
            if escaped:
                pattern = f"%{escaped}%"
                job_filters.append(
                    or_(
                        Job.title.ilike(pattern, escape="\\"),
                        Job.department.ilike(pattern, escape="\\"),
                    )
                )
        if date_from is not None:
            job_filters.append(Job.created_at >= date_from)
        if date_to is not None:
            job_filters.append(Job.created_at <= date_to)

        total = int(
            self.db.scalar(select(func.count(Job.id)).where(*job_filters)) or 0
        )

        # Subqueries for per-job distinct candidate counts
        cands_sq = (
            select(
                Resume.job_id.label("job_id"),
                func.count(distinct(Resume.candidate_id)).label(
                    "candidates_count"
                ),
            )
            .where(Resume.org_id == org_id)
            .group_by(Resume.job_id)
            .subquery()
        )

        shortlisted_sq = (
            select(
                CandidateApplicationHistory.job_id.label("job_id"),
                func.count(
                    distinct(CandidateApplicationHistory.candidate_id)
                ).label("shortlisted_count"),
            )
            .where(
                CandidateApplicationHistory.org_id == org_id,
                CandidateApplicationHistory.new_status == "shortlisted",
            )
            .group_by(CandidateApplicationHistory.job_id)
            .subquery()
        )

        interview_hist_union = union(
            select(
                CandidateApplicationHistory.job_id,
                CandidateApplicationHistory.candidate_id,
            ).where(
                CandidateApplicationHistory.org_id == org_id,
                CandidateApplicationHistory.new_status == "interview",
            ),
            select(Interview.job_id, Interview.candidate_id).where(
                Interview.org_id == org_id
            ),
        ).subquery()

        interviewed_sq = (
            select(
                interview_hist_union.c.job_id.label("job_id"),
                func.count(distinct(interview_hist_union.c.candidate_id)).label(
                    "interviewed_count"
                ),
            )
            .group_by(interview_hist_union.c.job_id)
            .subquery()
        )

        app_counts_sq = (
            select(
                CandidateApplication.job_id.label("job_id"),
                func.count(
                    distinct(
                        case(
                            (
                                CandidateApplication.status == "hired",
                                CandidateApplication.candidate_id,
                            ),
                            else_=None,
                        )
                    )
                ).label("hired_count"),
                func.count(
                    distinct(
                        case(
                            (
                                CandidateApplication.status == "rejected",
                                CandidateApplication.candidate_id,
                            ),
                            else_=None,
                        )
                    )
                ).label("rejected_count"),
            )
            .where(CandidateApplication.org_id == org_id)
            .group_by(CandidateApplication.job_id)
            .subquery()
        )

        rows = self.db.execute(
            select(
                Job.id,
                Job.title,
                Job.department,
                Job.status,
                Job.created_at,
                func.coalesce(cands_sq.c.candidates_count, 0).label(
                    "candidates_count"
                ),
                func.coalesce(shortlisted_sq.c.shortlisted_count, 0).label(
                    "shortlisted_count"
                ),
                func.coalesce(interviewed_sq.c.interviewed_count, 0).label(
                    "interviewed_count"
                ),
                func.coalesce(app_counts_sq.c.hired_count, 0).label(
                    "hired_count"
                ),
                func.coalesce(app_counts_sq.c.rejected_count, 0).label(
                    "rejected_count"
                ),
            )
            .outerjoin(cands_sq, cands_sq.c.job_id == Job.id)
            .outerjoin(shortlisted_sq, shortlisted_sq.c.job_id == Job.id)
            .outerjoin(interviewed_sq, interviewed_sq.c.job_id == Job.id)
            .outerjoin(app_counts_sq, app_counts_sq.c.job_id == Job.id)
            .where(*job_filters)
            .order_by(Job.created_at.desc(), Job.id.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()

        items: list[dict[str, object]] = []
        for row in rows:
            c_count = int(row.candidates_count or 0)
            s_count = int(row.shortlisted_count or 0)
            i_count = int(row.interviewed_count or 0)
            h_count = int(row.hired_count or 0)
            r_count = int(row.rejected_count or 0)
            items.append(
                {
                    "job_id": row.id,
                    "title": row.title,
                    "department": row.department,
                    "status": row.status,
                    "created_at": row.created_at,
                    "candidates_count": c_count,
                    "shortlisted_count": s_count,
                    "interviewed_count": i_count,
                    "hired_count": h_count,
                    "rejected_count": r_count,
                    "shortlist_rate_pct": _pct(s_count, c_count),
                    "hire_rate_pct": _pct(h_count, c_count),
                    "interview_to_hire_pct": _pct(h_count, i_count),
                }
            )
        return items, total

    def get_interview_analytics(
        self,
        *,
        org_id: uuid.UUID,
        date_from: datetime | None = None,
        date_to: datetime | None = None,
    ) -> dict[str, object]:
        iv_filters = [
            Interview.org_id == org_id,
            Job.archived_at.is_(None),
        ]
        if date_from is not None:
            iv_filters.append(Interview.scheduled_at >= date_from)
        if date_to is not None:
            iv_filters.append(Interview.scheduled_at <= date_to)

        summary = self.db.execute(
            select(
                func.count(Interview.id).label("total"),
                func.coalesce(
                    func.sum(
                        case((Interview.status == "scheduled", 1), else_=0)
                    ),
                    0,
                ).label("scheduled"),
                func.coalesce(
                    func.sum(
                        case((Interview.status == "completed", 1), else_=0)
                    ),
                    0,
                ).label("completed"),
                func.coalesce(
                    func.sum(
                        case((Interview.status == "cancelled", 1), else_=0)
                    ),
                    0,
                ).label("cancelled"),
                func.coalesce(
                    func.sum(
                        case((Interview.status == "no_show", 1), else_=0)
                    ),
                    0,
                ).label("no_show"),
            )
            .join(Job, Interview.job_id == Job.id)
            .where(*iv_filters)
        ).one()

        completed = int(summary.completed or 0)
        cancelled = int(summary.cancelled or 0)
        no_show = int(summary.no_show or 0)
        finalized = completed + cancelled + no_show

        round_rows = self.db.execute(
            select(
                Interview.interview_round,
                func.count(Interview.id).label("cnt"),
            )
            .join(Job, Interview.job_id == Job.id)
            .where(*iv_filters)
            .group_by(Interview.interview_round)
            .order_by(func.count(Interview.id).desc())
        ).all()

        type_rows = self.db.execute(
            select(
                Interview.interview_type,
                func.count(Interview.id).label("cnt"),
            )
            .join(Job, Interview.job_id == Job.id)
            .where(*iv_filters)
            .group_by(Interview.interview_type)
            .order_by(func.count(Interview.id).desc())
        ).all()

        fb_agg = self.db.execute(
            select(
                func.count(InterviewFeedback.id).label("fb_count"),
                func.avg(InterviewFeedback.technical_skills_rating).label(
                    "avg_tech"
                ),
                func.avg(InterviewFeedback.communication_rating).label(
                    "avg_comm"
                ),
                func.avg(InterviewFeedback.problem_solving_rating).label(
                    "avg_prob"
                ),
                func.avg(InterviewFeedback.overall_rating).label("avg_overall"),
            )
            .join(Interview, InterviewFeedback.interview_id == Interview.id)
            .join(Job, Interview.job_id == Job.id)
            .where(and_(InterviewFeedback.org_id == org_id, *iv_filters))
        ).one()

        rec_rows = self.db.execute(
            select(
                InterviewFeedback.recommendation,
                func.count(InterviewFeedback.id).label("cnt"),
            )
            .join(Interview, InterviewFeedback.interview_id == Interview.id)
            .join(Job, Interview.job_id == Job.id)
            .where(and_(InterviewFeedback.org_id == org_id, *iv_filters))
            .group_by(InterviewFeedback.recommendation)
            .order_by(func.count(InterviewFeedback.id).desc())
        ).all()

        fb_count = int(fb_agg.fb_count or 0)

        def _avg(val: object) -> float | None:
            if fb_count == 0 or val is None:
                return None
            return round(float(val), 2)

        return {
            "total_interviews": int(summary.total or 0),
            "scheduled_count": int(summary.scheduled or 0),
            "completed_count": completed,
            "cancelled_count": cancelled,
            "no_show_count": no_show,
            "completion_rate_pct": _pct(completed, finalized),
            "by_round": [
                {"key": r.interview_round, "count": int(r.cnt)}
                for r in round_rows
            ],
            "by_type": [
                {"key": r.interview_type, "count": int(r.cnt)}
                for r in type_rows
            ],
            "feedback_count": fb_count,
            "recommendations": [
                {"key": r.recommendation, "count": int(r.cnt)}
                for r in rec_rows
            ],
            "averages": {
                "technical_skills": _avg(fb_agg.avg_tech),
                "communication": _avg(fb_agg.avg_comm),
                "problem_solving": _avg(fb_agg.avg_prob),
                "overall": _avg(fb_agg.avg_overall),
            },
        }

    def get_trends(
        self,
        *,
        org_id: uuid.UUID,
        granularity: str = "week",
        date_from: datetime | None = None,
        date_to: datetime | None = None,
    ) -> dict[str, object]:
        def _fmt(dt: datetime) -> str:
            return dt.date().isoformat()

        trunc_cand = func.date_trunc(
            literal(granularity), Candidate.created_at
        )
        cand_filters = [Candidate.org_id == org_id]
        if date_from is not None:
            cand_filters.append(Candidate.created_at >= date_from)
        if date_to is not None:
            cand_filters.append(Candidate.created_at <= date_to)
        cand_rows = self.db.execute(
            select(
                trunc_cand.label("bucket"),
                func.count(Candidate.id).label("cnt"),
            )
            .where(*cand_filters)
            .group_by(trunc_cand)
            .order_by(trunc_cand.asc())
        ).all()

        trunc_iv = func.date_trunc(
            literal(granularity), Interview.scheduled_at
        )
        iv_filters = [
            Interview.org_id == org_id,
            Job.archived_at.is_(None),
        ]
        if date_from is not None:
            iv_filters.append(Interview.scheduled_at >= date_from)
        if date_to is not None:
            iv_filters.append(Interview.scheduled_at <= date_to)
        iv_rows = self.db.execute(
            select(
                trunc_iv.label("bucket"),
                func.count(Interview.id).label("cnt"),
            )
            .join(Job, Interview.job_id == Job.id)
            .where(*iv_filters)
            .group_by(trunc_iv)
            .order_by(trunc_iv.asc())
        ).all()

        hire_filters = [
            CandidateApplicationHistory.org_id == org_id,
            CandidateApplicationHistory.new_status == "hired",
            Job.archived_at.is_(None),
        ]
        if date_from is not None:
            hire_filters.append(
                CandidateApplicationHistory.created_at >= date_from
            )
        if date_to is not None:
            hire_filters.append(
                CandidateApplicationHistory.created_at <= date_to
            )
        earliest_hires = (
            select(
                CandidateApplicationHistory.job_id,
                CandidateApplicationHistory.candidate_id,
                func.min(CandidateApplicationHistory.created_at).label(
                    "hired_at"
                ),
            )
            .join(Job, CandidateApplicationHistory.job_id == Job.id)
            .where(*hire_filters)
            .group_by(
                CandidateApplicationHistory.job_id,
                CandidateApplicationHistory.candidate_id,
            )
            .subquery()
        )
        trunc_hire = func.date_trunc(
            literal(granularity), earliest_hires.c.hired_at
        )
        hire_rows = self.db.execute(
            select(
                trunc_hire.label("bucket"),
                func.count().label("cnt"),
            )
            .group_by(trunc_hire)
            .order_by(trunc_hire.asc())
        ).all()

        return {
            "granularity": granularity,
            "candidates": [
                {"period": _fmt(r.bucket), "count": int(r.cnt)}
                for r in cand_rows
                if r.bucket is not None
            ],
            "interviews": [
                {"period": _fmt(r.bucket), "count": int(r.cnt)}
                for r in iv_rows
                if r.bucket is not None
            ],
            "hires": [
                {"period": _fmt(r.bucket), "count": int(r.cnt)}
                for r in hire_rows
                if r.bucket is not None
            ],
        }
