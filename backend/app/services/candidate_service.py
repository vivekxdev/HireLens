from __future__ import annotations

import uuid

from app.models import Resume, ResumeExtraction, User
from app.repositories.candidate_repository import CandidateRepository
from app.repositories.job_repository import JobRepository
from app.schemas.candidate import CandidateDetail, CandidateSummary
from app.services.job_service import JobNotFoundError


class CandidateNotFoundError(Exception):
    pass


class CandidateService:
    def __init__(
        self,
        repository: CandidateRepository,
        *,
        job_repository: JobRepository | None = None,
    ) -> None:
        self._repository = repository
        self._jobs = job_repository or JobRepository(repository.session)

    def list_candidates(
        self,
        *,
        current_user: User,
        page: int,
        page_size: int,
        search: str | None,
        job_id: uuid.UUID | None,
        extraction_status: str | None,
        skill: str | None,
        sort_by: str,
        sort_order: str,
    ) -> tuple[list[CandidateSummary], int]:
        org_id = current_user.org_id
        if job_id is not None:
            job = self._jobs.get_active_by_id(job_id, org_id)
            if job is None:
                raise JobNotFoundError("Job not found")

        cleaned_search = search.strip() if search else None
        cleaned_skill = skill.strip() if skill else None
        candidates, total = self._repository.list_for_org(
            org_id=org_id,
            page=page,
            page_size=page_size,
            search=cleaned_search or None,
            job_id=job_id,
            extraction_status=extraction_status,
            skill=cleaned_skill or None,
            sort_by=sort_by,
            sort_order=sort_order,
        )
        if not candidates:
            return [], total

        candidate_ids = [candidate.id for candidate in candidates]
        resumes = self._repository.get_resumes_for_candidates(
            org_id=org_id,
            candidate_ids=candidate_ids,
        )
        latest_by_resume = self._latest_extractions_by_resume(
            org_id=org_id,
            resumes=resumes,
        )
        resumes_by_candidate: dict[uuid.UUID, list[Resume]] = {
            candidate_id: [] for candidate_id in candidate_ids
        }
        for resume in resumes:
            resumes_by_candidate[resume.candidate_id].append(resume)

        summaries = [
            CandidateSummary.from_candidate(
                candidate,
                resumes=resumes_by_candidate[candidate.id],
                latest_by_resume=latest_by_resume,
            )
            for candidate in candidates
        ]
        return summaries, total

    def get_candidate(
        self, *, current_user: User, candidate_id: uuid.UUID
    ) -> CandidateDetail:
        org_id = current_user.org_id
        candidate = self._repository.get_for_org(candidate_id, org_id)
        if candidate is None:
            raise CandidateNotFoundError("Candidate not found")

        resumes = self._repository.get_resumes_for_candidates(
            org_id=org_id,
            candidate_ids=[candidate.id],
        )
        latest_by_resume = self._latest_extractions_by_resume(
            org_id=org_id,
            resumes=resumes,
        )
        return CandidateDetail.from_candidate(
            candidate,
            resumes=resumes,
            latest_by_resume=latest_by_resume,
        )

    def _latest_extractions_by_resume(
        self,
        *,
        org_id: uuid.UUID,
        resumes: list[Resume],
    ) -> dict[uuid.UUID, ResumeExtraction]:
        if not resumes:
            return {}
        extractions = self._repository.get_latest_extractions_for_resumes(
            org_id=org_id,
            resume_ids=[resume.id for resume in resumes],
        )
        return {extraction.resume_id: extraction for extraction in extractions}
