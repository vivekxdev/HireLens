from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Candidate, Resume


class MatchingRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    @property
    def session(self) -> Session:
        return self._db

    def get_candidates_for_job(
        self, *, org_id: uuid.UUID, job_id: uuid.UUID
    ) -> list[Candidate]:
        statement = (
            select(Candidate)
            .join(Resume, Resume.candidate_id == Candidate.id)
            .where(
                Candidate.org_id == org_id,
                Resume.org_id == org_id,
                Resume.job_id == job_id,
            )
            .distinct()
            .order_by(Candidate.created_at.desc(), Candidate.id.asc())
        )
        return list(self._db.scalars(statement).all())

    def get_resumes_for_job(
        self, *, org_id: uuid.UUID, job_id: uuid.UUID
    ) -> list[Resume]:
        statement = (
            select(Resume)
            .where(Resume.org_id == org_id, Resume.job_id == job_id)
            .order_by(Resume.created_at.desc(), Resume.id.desc())
        )
        return list(self._db.scalars(statement).all())
