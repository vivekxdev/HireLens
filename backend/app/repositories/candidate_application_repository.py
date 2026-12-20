from __future__ import annotations

import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.models import (
    Candidate,
    CandidateApplication,
    CandidateApplicationHistory,
    Resume,
)


class CandidateApplicationRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    @property
    def session(self) -> Session:
        return self._db

    def add(self, instance: object) -> None:
        self._db.add(instance)

    def refresh(self, instance: object) -> None:
        self._db.refresh(instance)

    def commit(self) -> None:
        self._db.commit()

    def rollback(self) -> None:
        self._db.rollback()

    def is_candidate_associated_with_job(
        self,
        *,
        org_id: uuid.UUID,
        job_id: uuid.UUID,
        candidate_id: uuid.UUID,
    ) -> bool:
        statement = (
            select(Resume.id)
            .where(
                Resume.org_id == org_id,
                Resume.job_id == job_id,
                Resume.candidate_id == candidate_id,
            )
            .limit(1)
        )
        return self._db.scalar(statement) is not None

    def get_for_update(
        self,
        *,
        org_id: uuid.UUID,
        job_id: uuid.UUID,
        candidate_id: uuid.UUID,
    ) -> CandidateApplication | None:
        statement = (
            select(CandidateApplication)
            .where(
                CandidateApplication.org_id == org_id,
                CandidateApplication.job_id == job_id,
                CandidateApplication.candidate_id == candidate_id,
            )
            .with_for_update()
        )
        return self._db.scalar(statement)

    def list_shortlisted_for_job(
        self,
        *,
        org_id: uuid.UUID,
        job_id: uuid.UUID,
        page: int,
        page_size: int,
    ) -> tuple[list[CandidateApplication], int]:
        filters = [
            CandidateApplication.org_id == org_id,
            CandidateApplication.job_id == job_id,
            CandidateApplication.status == "shortlisted",
            Candidate.org_id == org_id,
        ]
        total = (
            self._db.scalar(
                select(func.count(CandidateApplication.id))
                .join(
                    Candidate,
                    Candidate.id == CandidateApplication.candidate_id,
                )
                .where(*filters)
            )
            or 0
        )
        statement = (
            select(CandidateApplication)
            .join(
                Candidate,
                Candidate.id == CandidateApplication.candidate_id,
            )
            .options(selectinload(CandidateApplication.candidate))
            .where(*filters)
            .order_by(
                CandidateApplication.created_at.desc(),
                CandidateApplication.id.asc(),
            )
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        applications = list(self._db.scalars(statement).all())
        return applications, total

    def list_history(
        self,
        *,
        org_id: uuid.UUID,
        job_id: uuid.UUID,
        candidate_id: uuid.UUID,
    ) -> list[CandidateApplicationHistory]:
        statement = (
            select(CandidateApplicationHistory)
            .where(
                CandidateApplicationHistory.org_id == org_id,
                CandidateApplicationHistory.job_id == job_id,
                CandidateApplicationHistory.candidate_id == candidate_id,
            )
            .order_by(
                CandidateApplicationHistory.created_at.asc(),
                CandidateApplicationHistory.id.asc(),
            )
        )
        return list(self._db.scalars(statement).all())
