from __future__ import annotations

import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.models import Job

SORT_COLUMNS = {
    "created_at": Job.created_at,
    "updated_at": Job.updated_at,
    "title": Job.title,
}


class JobRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    @property
    def session(self) -> Session:
        return self._db

    def get_active_by_id(self, job_id: uuid.UUID, org_id: uuid.UUID) -> Job | None:
        statement = (
            select(Job)
            .options(selectinload(Job.requirements))
            .where(
                Job.id == job_id,
                Job.org_id == org_id,
                Job.archived_at.is_(None),
            )
        )
        return self._db.scalar(statement)

    def list_for_org(
        self,
        *,
        org_id: uuid.UUID,
        page: int,
        page_size: int,
        search: str | None,
        status: str | None,
        department: str | None,
        sort_by: str,
        sort_order: str,
    ) -> tuple[list[Job], int]:
        filters = [Job.org_id == org_id, Job.archived_at.is_(None)]

        if search:
            escaped = (
                search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            )
            filters.append(Job.title.ilike(f"%{escaped}%", escape="\\"))
        if status:
            filters.append(Job.status == status)
        if department:
            filters.append(func.lower(Job.department) == department.lower())

        total = self._db.scalar(select(func.count(Job.id)).where(*filters)) or 0

        sort_column = SORT_COLUMNS[sort_by]
        ordering = sort_column.asc() if sort_order == "asc" else sort_column.desc()
        statement = (
            select(Job)
            .options(selectinload(Job.requirements))
            .where(*filters)
            .order_by(ordering, Job.id.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        jobs = list(self._db.scalars(statement).all())
        return jobs, total

    def add(self, job: Job) -> None:
        self._db.add(job)

    def flush(self) -> None:
        self._db.flush()

    def commit(self) -> None:
        self._db.commit()

    def rollback(self) -> None:
        self._db.rollback()
