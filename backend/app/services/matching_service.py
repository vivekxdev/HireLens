from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass
from datetime import date, datetime, timezone

from pydantic import ValidationError

from app.ai.schemas.resume_profile import ResumeProfile
from app.matching.engine import (
    JobCriteria,
    JobSkillRequirement,
    match_profile_to_job,
)
from app.matching.skills import DEFAULT_SKILL_NORMALIZER, SkillNormalizer
from app.matching.weights import MatchWeights
from app.models import Candidate, Job, ResumeExtraction, User
from app.repositories.candidate_repository import CandidateRepository
from app.repositories.job_repository import JobRepository
from app.repositories.matching_repository import MatchingRepository
from app.schemas.matching import CandidateMatchRead, MatchJobInfo, MatchStatus
from app.services.job_service import JobNotFoundError

logger = logging.getLogger(__name__)

_NOT_READY_NOTES: dict[str, str] = {
    "no_extraction": (
        "No extraction attempt exists for the candidate's resumes on this job."
    ),
    "extraction_pending": "The candidate's latest extraction attempt is pending.",
    "extraction_processing": (
        "The candidate's latest extraction attempt is processing."
    ),
    "extraction_failed": (
        "The candidate's latest extraction attempt failed; no valid completed "
        "extraction is available."
    ),
    "extraction_invalid": (
        "The candidate's latest extraction attempt is completed, but the stored "
        "profile failed validation."
    ),
}


@dataclass(frozen=True)
class _ResumeAttempt:
    extraction: ResumeExtraction
    profile: ResumeProfile | None


def _attempt_recency(attempt: _ResumeAttempt) -> tuple[datetime, int, str]:
    return (
        attempt.extraction.created_at,
        attempt.extraction.attempt_number,
        str(attempt.extraction.id),
    )


def _build_criteria(job: Job) -> JobCriteria:
    requirements = sorted(
        job.requirements,
        key=lambda requirement: (
            requirement.skill.casefold(),
            requirement.skill,
            str(requirement.id),
        ),
    )
    required_skills: list[JobSkillRequirement] = []
    preferred_skills: list[JobSkillRequirement] = []
    for requirement in requirements:
        name = requirement.skill.strip()
        if not name:
            continue
        item = JobSkillRequirement(name=name, weight=requirement.weight)
        if requirement.requirement_type == "must_have":
            required_skills.append(item)
        elif requirement.requirement_type == "nice_to_have":
            preferred_skills.append(item)
    return JobCriteria(
        required_skills=required_skills,
        preferred_skills=preferred_skills,
        experience_min_years=job.experience_min,
        experience_max_years=job.experience_max,
        education_min_level=job.education_min_level,
        required_certifications=list(job.required_certifications or []),
    )


def _score_tie_break_sort_key(
    item: CandidateMatchRead,
) -> tuple[tuple[bool, float], tuple[bool, float], tuple[bool, float]]:
    signals = item.signals
    experience_score = (
        signals.relevant_experience.score if signals is not None else None
    )
    experience_years = (
        signals.relevant_experience.candidate_experience_years
        if signals is not None
        else None
    )
    return (
        _descending_nullable(item.required_skill_coverage),
        _descending_nullable(experience_score),
        _descending_nullable(experience_years),
    )


def _descending_nullable(value: float | None) -> tuple[bool, float]:
    if value is None:
        return (True, 0.0)
    return (False, -value)


def _sort_scored_entries(
    scored: list[tuple[Candidate, CandidateMatchRead]],
    *,
    descending: bool,
) -> None:
    scored.sort(key=lambda pair: str(pair[0].id))
    scored.sort(
        key=lambda pair: _descending_nullable(pair[1].evidence_completeness)
    )
    scored.sort(key=lambda pair: _score_tie_break_sort_key(pair[1]))
    scored.sort(
        key=lambda pair: pair[1].overall_score,
        reverse=descending,
    )


class MatchingService:
    def __init__(
        self,
        job_repository: JobRepository,
        repository: MatchingRepository,
        *,
        weights: MatchWeights | None = None,
        skill_normalizer: SkillNormalizer | None = None,
    ) -> None:
        self._jobs = job_repository
        self._repository = repository
        self._candidates = CandidateRepository(repository.session)
        self._weights = weights or MatchWeights()
        self._skill_normalizer = skill_normalizer or DEFAULT_SKILL_NORMALIZER

    @property
    def weights(self) -> MatchWeights:
        return self._weights

    def list_matches(
        self,
        *,
        current_user: User,
        job_id: uuid.UUID,
        page: int,
        page_size: int,
        min_score: float | None = None,
        sort_by: str = "score",
        sort_order: str = "desc",
        as_of: date | None = None,
    ) -> tuple[MatchJobInfo, list[CandidateMatchRead], int]:
        org_id = current_user.org_id
        job = self._jobs.get_active_by_id(job_id, org_id)
        if job is None:
            raise JobNotFoundError("Job not found")
        criteria = _build_criteria(job)
        job_info = MatchJobInfo(
            id=job.id,
            title=job.title,
            experience_min=job.experience_min,
            experience_max=job.experience_max,
        )
        evaluation_date = as_of or datetime.now(timezone.utc).date()

        candidates = self._repository.get_candidates_for_job(
            org_id=org_id,
            job_id=job_id,
        )
        if not candidates:
            return job_info, [], 0

        resumes = self._repository.get_resumes_for_job(
            org_id=org_id,
            job_id=job_id,
        )
        resumes_by_candidate: dict[uuid.UUID, list[uuid.UUID]] = {
            candidate.id: [] for candidate in candidates
        }
        for resume in resumes:
            resumes_by_candidate.setdefault(resume.candidate_id, []).append(
                resume.id
            )

        extraction_by_resume: dict[uuid.UUID, ResumeExtraction] = {}
        if resumes:
            latest_extractions = self._candidates.get_latest_extractions_for_resumes(
                org_id=org_id,
                resume_ids=[resume.id for resume in resumes],
            )
            extraction_by_resume = {
                extraction.resume_id: extraction
                for extraction in latest_extractions
            }

        entries: list[tuple[Candidate, CandidateMatchRead]] = []
        for candidate in candidates:
            attempts: list[_ResumeAttempt] = []
            for resume_id in resumes_by_candidate.get(candidate.id, []):
                extraction = extraction_by_resume.get(resume_id)
                if extraction is None:
                    continue
                profile: ResumeProfile | None = None
                if (
                    extraction.extraction_status == "completed"
                    and extraction.structured_data is not None
                ):
                    try:
                        profile = ResumeProfile.model_validate(
                            extraction.structured_data
                        )
                    except ValidationError:
                        logger.error(
                            "Stored resume extraction data failed schema validation "
                            "extraction_id=%s",
                            extraction.id,
                        )
                attempts.append(
                    _ResumeAttempt(extraction=extraction, profile=profile)
                )

            valid_attempts = [
                attempt for attempt in attempts if attempt.profile is not None
            ]
            if valid_attempts:
                chosen = max(valid_attempts, key=_attempt_recency)
                result = match_profile_to_job(
                    criteria=criteria,
                    profile=chosen.profile,
                    weights=self._weights,
                    as_of=evaluation_date,
                    skill_normalizer=self._skill_normalizer,
                )
                match_status: MatchStatus = (
                    "matched"
                    if result.score_available
                    else "insufficient_job_requirements"
                )
                item = CandidateMatchRead(
                    candidate_id=candidate.id,
                    full_name=candidate.full_name,
                    email=candidate.email,
                    match_status=match_status,
                    overall_score=result.overall_score,
                    matched_required_skills=result.matched_required_skills,
                    missing_required_skills=result.missing_required_skills,
                    matched_preferred_skills=result.matched_preferred_skills,
                    required_skill_coverage=result.required_skill_coverage,
                    evidence_completeness=result.evidence_completeness,
                    applied_weights=result.applied_weights,
                    signals=result.signals,
                    missing_or_insufficient_evidence=(
                        result.missing_or_insufficient_evidence
                    ),
                    resume_id=chosen.extraction.resume_id,
                    extraction_id=chosen.extraction.id,
                )
            else:
                match_status = self._not_ready_status(attempts)
                item = CandidateMatchRead(
                    candidate_id=candidate.id,
                    full_name=candidate.full_name,
                    email=candidate.email,
                    match_status=match_status,
                    overall_score=None,
                    matched_required_skills=[],
                    missing_required_skills=[],
                    matched_preferred_skills=[],
                    required_skill_coverage=None,
                    evidence_completeness=None,
                    applied_weights=None,
                    signals=None,
                    missing_or_insufficient_evidence=[
                        _NOT_READY_NOTES[match_status]
                    ],
                    resume_id=None,
                    extraction_id=None,
                )
            entries.append((candidate, item))

        if min_score is not None:
            entries = [
                (candidate, item)
                for candidate, item in entries
                if item.overall_score is not None
                and item.overall_score >= min_score
            ]

        if sort_by == "created_at":
            entries.sort(key=lambda pair: str(pair[0].id))
            entries.sort(
                key=lambda pair: pair[0].created_at,
                reverse=(sort_order == "desc"),
            )
        else:
            scored = [
                pair for pair in entries if pair[1].overall_score is not None
            ]
            unscored = [
                pair for pair in entries if pair[1].overall_score is None
            ]
            _sort_scored_entries(scored, descending=(sort_order == "desc"))
            unscored.sort(key=lambda pair: str(pair[0].id))
            entries = [*scored, *unscored]

        total = len(entries)
        offset = (page - 1) * page_size
        items = [item for _, item in entries[offset : offset + page_size]]
        return job_info, items, total

    @staticmethod
    def _not_ready_status(attempts: list[_ResumeAttempt]) -> MatchStatus:
        if not attempts:
            return "no_extraction"
        latest = max(attempts, key=_attempt_recency)
        status = latest.extraction.extraction_status
        if status == "pending":
            return "extraction_pending"
        if status == "processing":
            return "extraction_processing"
        if status == "failed":
            return "extraction_failed"
        return "extraction_invalid"
