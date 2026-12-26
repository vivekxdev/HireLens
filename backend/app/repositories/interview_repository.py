from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.models import Candidate, Interview, InterviewFeedback, Job, User
from app.repositories._like import escape_like


class InterviewRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def get_active_job(self, org_id: uuid.UUID, job_id: uuid.UUID) -> Job | None:
        return self.db.scalar(
            select(Job).where(
                Job.id == job_id,
                Job.org_id == org_id,
                Job.archived_at.is_(None),
            )
        )

    def get_job(self, org_id: uuid.UUID, job_id: uuid.UUID) -> Job | None:
        return self.db.scalar(
            select(Job).where(Job.id == job_id, Job.org_id == org_id)
        )

    def get_candidate(
        self, org_id: uuid.UUID, candidate_id: uuid.UUID
    ) -> Candidate | None:
        return self.db.scalar(
            select(Candidate).where(
                Candidate.id == candidate_id,
                Candidate.org_id == org_id,
            )
        )

    def get_org_user(
        self, org_id: uuid.UUID, user_id: uuid.UUID
    ) -> User | None:
        return self.db.scalar(
            select(User).where(User.id == user_id, User.org_id == org_id)
        )

    def list_org_members(self, org_id: uuid.UUID) -> list[User]:
        return list(
            self.db.scalars(
                select(User)
                .where(User.org_id == org_id)
                .order_by(User.email.asc())
            )
        )

    def create(self, interview: Interview) -> Interview:
        self.db.add(interview)
        try:
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise
        return self.get_by_id(interview.org_id, interview.id) or interview

    def get_by_id(
        self, org_id: uuid.UUID, interview_id: uuid.UUID
    ) -> Interview | None:
        return self.db.scalar(
            select(Interview)
            .where(Interview.id == interview_id, Interview.org_id == org_id)
            .options(
                selectinload(Interview.candidate),
                selectinload(Interview.job),
                selectinload(Interview.interviewer),
                selectinload(Interview.feedback_entries).selectinload(
                    InterviewFeedback.reviewer
                ),
            )
        )

    def list_interviews(
        self,
        *,
        org_id: uuid.UUID,
        page: int = 1,
        page_size: int = 20,
        search: str | None = None,
        status: str | None = None,
        interview_round: str | None = None,
        interview_type: str | None = None,
        job_id: uuid.UUID | None = None,
        candidate_id: uuid.UUID | None = None,
        interviewer_user_id: uuid.UUID | None = None,
        scope: str = "all",
        date_from: datetime | None = None,
        date_to: datetime | None = None,
        sort_by: str = "scheduled_at",
        sort_order: str = "asc",
    ) -> tuple[list[Interview], int]:
        filters = [Interview.org_id == org_id]

        if status:
            filters.append(Interview.status == status)
        if interview_round:
            filters.append(Interview.interview_round == interview_round)
        if interview_type:
            filters.append(Interview.interview_type == interview_type)
        if job_id:
            filters.append(Interview.job_id == job_id)
        if candidate_id:
            filters.append(Interview.candidate_id == candidate_id)
        if interviewer_user_id:
            filters.append(
                Interview.interviewer_user_id == interviewer_user_id
            )

        now = datetime.now(timezone.utc)
        if scope == "upcoming":
            filters.append(Interview.scheduled_at >= now)
        elif scope == "past":
            filters.append(Interview.scheduled_at < now)

        if date_from is not None:
            filters.append(Interview.scheduled_at >= date_from)
        if date_to is not None:
            filters.append(Interview.scheduled_at <= date_to)

        stmt = select(Interview).where(*filters)
        count_stmt = select(func.count(Interview.id)).where(*filters)

        if search:
            escaped = escape_like(search)
            if escaped:
                pattern = f"%{escaped}%"
                stmt = stmt.join(Candidate, Interview.candidate_id == Candidate.id).join(
                    Job, Interview.job_id == Job.id
                )
                count_stmt = count_stmt.join(
                    Candidate, Interview.candidate_id == Candidate.id
                ).join(Job, Interview.job_id == Job.id)
                search_clause = or_(
                    Interview.title.ilike(pattern, escape="\\"),
                    Candidate.full_name.ilike(pattern, escape="\\"),
                    Candidate.email.ilike(pattern, escape="\\"),
                    Job.title.ilike(pattern, escape="\\"),
                )
                stmt = stmt.where(search_clause)
                count_stmt = count_stmt.where(search_clause)

        total = self.db.scalar(count_stmt) or 0

        sort_column = (
            Interview.created_at
            if sort_by == "created_at"
            else Interview.scheduled_at
        )
        order_expr = (
            sort_column.desc() if sort_order == "desc" else sort_column.asc()
        )

        items = list(
            self.db.scalars(
                stmt.options(
                    selectinload(Interview.candidate),
                    selectinload(Interview.job),
                    selectinload(Interview.interviewer),
                    selectinload(Interview.feedback_entries),
                )
                .order_by(order_expr, Interview.id.asc())
                .offset((page - 1) * page_size)
                .limit(page_size)
            )
        )
        return items, total

    def save(self, interview: Interview) -> Interview:
        self.db.add(interview)
        try:
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise
        return self.get_by_id(interview.org_id, interview.id) or interview

    def list_feedback(
        self, org_id: uuid.UUID, interview_id: uuid.UUID
    ) -> list[InterviewFeedback]:
        return list(
            self.db.scalars(
                select(InterviewFeedback)
                .where(
                    InterviewFeedback.org_id == org_id,
                    InterviewFeedback.interview_id == interview_id,
                )
                .options(selectinload(InterviewFeedback.reviewer))
                .order_by(InterviewFeedback.created_at.desc())
            )
        )

    def get_feedback_by_reviewer(
        self,
        org_id: uuid.UUID,
        interview_id: uuid.UUID,
        reviewer_user_id: uuid.UUID,
    ) -> InterviewFeedback | None:
        return self.db.scalar(
            select(InterviewFeedback).where(
                InterviewFeedback.org_id == org_id,
                InterviewFeedback.interview_id == interview_id,
                InterviewFeedback.reviewer_user_id == reviewer_user_id,
            )
        )

    def get_feedback_by_id(
        self,
        org_id: uuid.UUID,
        interview_id: uuid.UUID,
        feedback_id: uuid.UUID,
    ) -> InterviewFeedback | None:
        return self.db.scalar(
            select(InterviewFeedback)
            .where(
                InterviewFeedback.id == feedback_id,
                InterviewFeedback.org_id == org_id,
                InterviewFeedback.interview_id == interview_id,
            )
            .options(selectinload(InterviewFeedback.reviewer))
        )

    def create_feedback(
        self, feedback: InterviewFeedback
    ) -> InterviewFeedback:
        self.db.add(feedback)
        try:
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise
        return (
            self.get_feedback_by_id(
                feedback.org_id, feedback.interview_id, feedback.id
            )
            or feedback
        )
