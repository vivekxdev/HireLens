from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import case, cast, exists, func, or_, select, true
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Session, selectinload
from sqlalchemy.sql.selectable import ScalarSelect

from app.models import Candidate, Resume, ResumeExtraction

SORT_COLUMNS = {
    "created_at": Candidate.created_at,
}


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


class CandidateRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    @property
    def session(self) -> Session:
        return self._db

    def get_for_org(
        self, candidate_id: uuid.UUID, org_id: uuid.UUID
    ) -> Candidate | None:
        return self._db.scalar(
            select(Candidate).where(
                Candidate.id == candidate_id,
                Candidate.org_id == org_id,
                Candidate.archived_at.is_(None),
            )
        )

    def get_by_email_for_org(
        self,
        org_id: uuid.UUID,
        email: str,
        *,
        exclude_candidate_id: uuid.UUID | None = None,
    ) -> Candidate | None:
        stmt = select(Candidate).where(
            Candidate.org_id == org_id,
            Candidate.archived_at.is_(None),
            func.lower(Candidate.email) == email.strip().lower(),
        )
        if exclude_candidate_id is not None:
            stmt = stmt.where(Candidate.id != exclude_candidate_id)
        return self._db.scalar(stmt)

    def create(self, candidate: Candidate) -> Candidate:
        self._db.add(candidate)
        return candidate

    def list_for_org(
        self,
        *,
        org_id: uuid.UUID,
        page: int,
        page_size: int,
        search: str | None,
        job_id: uuid.UUID | None,
        extraction_status: str | None,
        skill: str | None,
        sort_by: str,
        sort_order: str,
    ) -> tuple[list[Candidate], int]:
        filters = self._build_filters(
            org_id=org_id,
            search=search,
            job_id=job_id,
            extraction_status=extraction_status,
            skill=skill,
        )
        total = (
            self._db.scalar(select(func.count(Candidate.id)).where(*filters)) or 0
        )

        sort_column = SORT_COLUMNS[sort_by]
        ordering = sort_column.asc() if sort_order == "asc" else sort_column.desc()
        statement = (
            select(Candidate)
            .where(*filters)
            .order_by(ordering, Candidate.id.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        candidates = list(self._db.scalars(statement).all())
        return candidates, total

    def get_resumes_for_candidates(
        self, *, org_id: uuid.UUID, candidate_ids: list[uuid.UUID]
    ) -> list[Resume]:
        if not candidate_ids:
            return []
        statement = (
            select(Resume)
            .options(selectinload(Resume.job))
            .where(
                Resume.org_id == org_id,
                Resume.candidate_id.in_(candidate_ids),
            )
            .order_by(Resume.created_at.desc(), Resume.id.desc())
        )
        return list(self._db.scalars(statement).all())

    def get_latest_extractions_for_resumes(
        self, *, org_id: uuid.UUID, resume_ids: list[uuid.UUID]
    ) -> list[ResumeExtraction]:
        if not resume_ids:
            return []
        ranked = (
            select(
                ResumeExtraction.id.label("extraction_id"),
                func.row_number()
                .over(
                    partition_by=ResumeExtraction.resume_id,
                    order_by=(
                        ResumeExtraction.attempt_number.desc(),
                        ResumeExtraction.created_at.desc(),
                        ResumeExtraction.id.desc(),
                    ),
                )
                .label("row_number"),
            )
            .join(Resume, Resume.id == ResumeExtraction.resume_id)
            .where(
                ResumeExtraction.org_id == org_id,
                Resume.org_id == org_id,
                ResumeExtraction.resume_id.in_(resume_ids),
            )
            .subquery()
        )
        statement = (
            select(ResumeExtraction)
            .join(ranked, ranked.c.extraction_id == ResumeExtraction.id)
            .where(ranked.c.row_number == 1)
            .order_by(ResumeExtraction.resume_id)
        )
        return list(self._db.scalars(statement).all())

    def _build_filters(
        self,
        *,
        org_id: uuid.UUID,
        search: str | None,
        job_id: uuid.UUID | None,
        extraction_status: str | None,
        skill: str | None,
    ) -> list[Any]:
        filters: list[Any] = [
            Candidate.org_id == org_id,
            Candidate.archived_at.is_(None),
        ]

        if search:
            pattern = f"%{_escape_like(search)}%"
            filters.append(
                or_(
                    Candidate.full_name.ilike(pattern, escape="\\"),
                    Candidate.email.ilike(pattern, escape="\\"),
                )
            )

        if job_id is not None:
            filters.append(
                exists(
                    select(Resume.id).where(
                        Resume.candidate_id == Candidate.id,
                        Resume.org_id == org_id,
                        Resume.job_id == job_id,
                    )
                )
            )

        latest_extraction_id = self._latest_extraction_id_subquery(org_id)
        if extraction_status is not None:
            if extraction_status == "not_started":
                filters.append(latest_extraction_id.is_(None))
            else:
                filters.append(
                    exists(
                        select(ResumeExtraction.id).where(
                            ResumeExtraction.id == latest_extraction_id,
                            ResumeExtraction.extraction_status == extraction_status,
                        )
                    )
                )

        if skill is not None:
            filters.append(
                self._skill_filter(
                    org_id=org_id,
                    latest_extraction_id=latest_extraction_id,
                    skill=skill,
                )
            )

        return filters

    def _latest_extraction_id_subquery(
        self, org_id: uuid.UUID
    ) -> ScalarSelect[Any]:
        return (
            select(ResumeExtraction.id)
            .join(Resume, Resume.id == ResumeExtraction.resume_id)
            .where(
                Resume.candidate_id == Candidate.id,
                Resume.org_id == org_id,
                ResumeExtraction.org_id == org_id,
            )
            .order_by(
                ResumeExtraction.created_at.desc(),
                ResumeExtraction.attempt_number.desc(),
                ResumeExtraction.id.desc(),
            )
            .limit(1)
            .correlate(Candidate)
            .scalar_subquery()
        )

    def _skill_filter(
        self,
        *,
        org_id: uuid.UUID,
        latest_extraction_id: ScalarSelect[Any],
        skill: str,
    ) -> Any:
        skills_expression = ResumeExtraction.structured_data["skills"]
        safe_skills = case(
            (func.jsonb_typeof(skills_expression) == "array", skills_expression),
            else_=cast("[]", JSONB),
        )
        skill_element = (
            func.jsonb_array_elements(safe_skills)
            .table_valued("value")
            .alias("skill_element")
        )
        return exists(
            select(1)
            .select_from(ResumeExtraction)
            .join(Resume, Resume.id == ResumeExtraction.resume_id)
            .join(skill_element, true())
            .where(
                ResumeExtraction.id == latest_extraction_id,
                ResumeExtraction.extraction_status == "completed",
                ResumeExtraction.org_id == org_id,
                Resume.org_id == org_id,
                Resume.candidate_id == Candidate.id,
                func.lower(skill_element.c.value.op("->>")("name"))
                == skill.casefold(),
            )
        )
