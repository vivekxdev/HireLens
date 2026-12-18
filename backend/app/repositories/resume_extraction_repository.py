from __future__ import annotations

import uuid
from decimal import Decimal

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.models import Resume, ResumeExtraction


class ResumeExtractionRepository:
    def __init__(self, db: Session) -> None:
        self._db = db

    @property
    def session(self) -> Session:
        return self._db

    def add(self, instance: object) -> None:
        self._db.add(instance)

    def flush(self) -> None:
        self._db.flush()

    def commit(self) -> None:
        self._db.commit()

    def rollback(self) -> None:
        self._db.rollback()

    def refresh(self, instance: object) -> None:
        self._db.refresh(instance)

    def get_resume_for_org(
        self, resume_id: uuid.UUID, org_id: uuid.UUID
    ) -> Resume | None:
        return self._db.scalar(
            select(Resume).where(Resume.id == resume_id, Resume.org_id == org_id)
        )

    def lock_resume(self, resume_id: uuid.UUID) -> Resume | None:
        return self._db.scalar(
            select(Resume).where(Resume.id == resume_id).with_for_update()
        )

    def latest_for_resume(self, resume_id: uuid.UUID) -> ResumeExtraction | None:
        return self._db.scalar(
            select(ResumeExtraction)
            .where(ResumeExtraction.resume_id == resume_id)
            .order_by(
                ResumeExtraction.attempt_number.desc(),
                ResumeExtraction.created_at.desc(),
            )
            .limit(1)
        )

    def latest_for_org(
        self, resume_id: uuid.UUID, org_id: uuid.UUID
    ) -> ResumeExtraction | None:
        return self._db.scalar(
            select(ResumeExtraction)
            .join(Resume, Resume.id == ResumeExtraction.resume_id)
            .where(
                ResumeExtraction.resume_id == resume_id,
                ResumeExtraction.org_id == org_id,
                Resume.org_id == org_id,
            )
            .order_by(
                ResumeExtraction.attempt_number.desc(),
                ResumeExtraction.created_at.desc(),
            )
            .limit(1)
        )

    def next_attempt_number(self, resume_id: uuid.UUID) -> int:
        current = self._db.scalar(
            select(func.max(ResumeExtraction.attempt_number)).where(
                ResumeExtraction.resume_id == resume_id
            )
        )
        return (current or 0) + 1

    def create_processing_attempt(
        self,
        *,
        org_id: uuid.UUID,
        resume_id: uuid.UUID,
        model_name: str,
        prompt_version: str,
        attempt_number: int,
    ) -> ResumeExtraction:
        extraction = ResumeExtraction(
            org_id=org_id,
            resume_id=resume_id,
            extraction_status="processing",
            structured_data=None,
            model_name=model_name,
            prompt_version=prompt_version,
            attempt_number=attempt_number,
        )
        self.add(extraction)
        self.flush()
        return extraction

    def mark_completed(
        self,
        extraction_id: uuid.UUID,
        *,
        structured_data: dict,
        model_name: str,
        prompt_version: str,
        input_tokens: int | None,
        output_tokens: int | None,
        total_tokens: int | None,
        estimated_cost: Decimal | None,
        processing_duration_ms: int,
    ) -> bool:
        result = self._db.execute(
            update(ResumeExtraction)
            .where(
                ResumeExtraction.id == extraction_id,
                ResumeExtraction.extraction_status == "processing",
            )
            .values(
                extraction_status="completed",
                structured_data=structured_data,
                model_name=model_name,
                prompt_version=prompt_version,
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                total_tokens=total_tokens,
                estimated_cost=estimated_cost,
                processing_duration_ms=processing_duration_ms,
                error_category=None,
                updated_at=func.now(),
            )
        )
        return result.rowcount == 1

    def mark_failed(
        self,
        extraction_id: uuid.UUID,
        *,
        error_category: str,
        processing_duration_ms: int,
        model_name: str | None = None,
        input_tokens: int | None = None,
        output_tokens: int | None = None,
        total_tokens: int | None = None,
        estimated_cost: Decimal | None = None,
    ) -> bool:
        values: dict[str, object] = {
            "extraction_status": "failed",
            "structured_data": None,
            "error_category": error_category,
            "processing_duration_ms": processing_duration_ms,
            "input_tokens": input_tokens,
            "output_tokens": output_tokens,
            "total_tokens": total_tokens,
            "estimated_cost": estimated_cost,
            "updated_at": func.now(),
        }
        if model_name is not None:
            values["model_name"] = model_name
        result = self._db.execute(
            update(ResumeExtraction)
            .where(
                ResumeExtraction.id == extraction_id,
                ResumeExtraction.extraction_status.in_(("pending", "processing")),
            )
            .values(**values)
        )
        return result.rowcount == 1
