from __future__ import annotations

import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime

from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.orm import Session

from app.models import Resume, UploadBatch


class ResumeRepository:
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

    @contextmanager
    def nested_transaction(self) -> Iterator[None]:
        with self._db.begin_nested():
            yield

    def get_resume_for_org(
        self, resume_id: uuid.UUID, org_id: uuid.UUID
    ) -> Resume | None:
        return self._db.scalar(
            select(Resume).where(
                Resume.id == resume_id,
                Resume.org_id == org_id,
            )
        )

    def get_resume_by_id(self, resume_id: uuid.UUID) -> Resume | None:
        return self._db.scalar(select(Resume).where(Resume.id == resume_id))

    def get_batch_for_org(
        self, batch_id: uuid.UUID, org_id: uuid.UUID
    ) -> UploadBatch | None:
        return self._db.scalar(
            select(UploadBatch).where(
                UploadBatch.id == batch_id,
                UploadBatch.org_id == org_id,
            )
        )

    def find_by_hash(
        self,
        *,
        org_id: uuid.UUID,
        job_id: uuid.UUID,
        sha256_hash: str,
    ) -> uuid.UUID | None:
        return self._db.scalar(
            select(Resume.id)
            .where(
                Resume.org_id == org_id,
                Resume.job_id == job_id,
                Resume.sha256_hash == sha256_hash,
            )
            .limit(1)
        )

    def list_for_job(
        self,
        *,
        org_id: uuid.UUID,
        job_id: uuid.UUID,
        page: int,
        page_size: int,
        status: str | None = None,
    ) -> tuple[list[Resume], int]:
        filters = [Resume.org_id == org_id, Resume.job_id == job_id]
        if status:
            filters.append(Resume.processing_status == status)

        total = self._db.scalar(select(func.count(Resume.id)).where(*filters)) or 0
        statement = (
            select(Resume)
            .where(*filters)
            .order_by(Resume.created_at.desc(), Resume.id.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        resumes = list(self._db.scalars(statement).all())
        return resumes, total

    def try_claim(
        self,
        resume_id: uuid.UUID,
        *,
        stale_before: datetime,
        claim_token: str | None = None,
    ) -> uuid.UUID | None:
        now = func.now()
        processing_conditions = [
            Resume.processing_started_at.is_(None),
            Resume.processing_started_at < stale_before,
        ]
        if claim_token:
            processing_conditions.append(Resume.processing_token == claim_token)
        statement = (
            update(Resume)
            .where(
                Resume.id == resume_id,
                or_(
                    Resume.processing_status == "pending",
                    and_(
                        Resume.processing_status == "processing",
                        or_(*processing_conditions),
                    ),
                ),
            )
            .values(
                processing_status="processing",
                processing_started_at=now,
                processed_at=None,
                extraction_error=None,
                processing_token=claim_token,
                processing_attempts=Resume.processing_attempts + 1,
                updated_at=now,
            )
            .returning(Resume.id)
        )
        return self._db.execute(statement).scalar_one_or_none()

    def release_claim(
        self,
        resume_id: uuid.UUID,
        *,
        claim_token: str | None = None,
    ) -> bool:
        now = func.now()
        statement = update(Resume).where(
            Resume.id == resume_id,
            Resume.processing_status == "processing",
            Resume.processed_at.is_(None),
        )
        if claim_token is not None:
            statement = statement.where(Resume.processing_token == claim_token)
        result = self._db.execute(
            statement.values(
                processing_status="pending",
                processing_started_at=None,
                processing_token=None,
                updated_at=now,
            )
        )
        return result.rowcount == 1

    def mark_completed(
        self,
        resume_id: uuid.UUID,
        *,
        extracted_text: str,
        page_count: int,
        claim_token: str | None,
    ) -> bool:
        if claim_token is None:
            return False
        now = func.now()
        row = self._db.execute(
            update(Resume)
            .where(
                Resume.id == resume_id,
                Resume.processing_status == "processing",
                Resume.processed_at.is_(None),
                Resume.processing_token == claim_token,
            )
            .values(
                processing_status="completed",
                extracted_text=extracted_text,
                page_count=page_count,
                extraction_error=None,
                processing_token=None,
                processed_at=now,
                updated_at=now,
            )
            .returning(Resume.upload_batch_id)
        ).first()
        if row is None:
            return False
        self._increment_batch(row[0], completed=True, now=now)
        return True

    def mark_failed(
        self,
        resume_id: uuid.UUID,
        *,
        error: str,
        claim_token: str | None = None,
    ) -> bool:
        now = func.now()
        target_conditions = [Resume.processing_status == "pending"]
        if claim_token is not None:
            target_conditions.append(
                and_(
                    Resume.processing_status == "processing",
                    Resume.processing_token == claim_token,
                )
            )
        row = self._db.execute(
            update(Resume)
            .where(
                Resume.id == resume_id,
                Resume.processed_at.is_(None),
                or_(*target_conditions),
            )
            .values(
                processing_status="failed",
                extraction_error=error,
                processing_token=None,
                processed_at=now,
                updated_at=now,
            )
            .returning(Resume.upload_batch_id)
        ).first()
        if row is None:
            return False
        self._increment_batch(row[0], completed=False, now=now)
        return True

    def _increment_batch(
        self,
        batch_id: uuid.UUID | None,
        *,
        completed: bool,
        now: object,
    ) -> None:
        if batch_id is None:
            return
        values: dict[str, object] = {
            "updated_at": now,
        }
        if completed:
            values["completed_files"] = UploadBatch.completed_files + 1
        else:
            values["failed_files"] = UploadBatch.failed_files + 1
        self._db.execute(
            update(UploadBatch).where(UploadBatch.id == batch_id).values(**values)
        )
