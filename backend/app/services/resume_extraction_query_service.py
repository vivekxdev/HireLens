from __future__ import annotations

import uuid

from app.models import Resume, ResumeExtraction, User
from app.repositories.resume_extraction_repository import ResumeExtractionRepository
from app.services.resume_service import ResumeNotFoundError


class ResumeExtractionQueryService:
    def __init__(self, repository: ResumeExtractionRepository) -> None:
        self._repository = repository

    def get_extraction(
        self, *, current_user: User, resume_id: uuid.UUID
    ) -> tuple[Resume, ResumeExtraction | None]:
        resume = self._repository.get_resume_for_org(resume_id, current_user.org_id)
        if resume is None:
            raise ResumeNotFoundError("Resume not found")
        extraction = self._repository.latest_for_org(resume_id, current_user.org_id)
        return resume, extraction
