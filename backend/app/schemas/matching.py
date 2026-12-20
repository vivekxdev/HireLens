from __future__ import annotations

import uuid
from typing import Literal

from pydantic import BaseModel

from app.matching.engine import SignalBreakdown
from app.matching.weights import MatchWeights

MatchStatus = Literal[
    "matched",
    "insufficient_job_requirements",
    "no_extraction",
    "extraction_pending",
    "extraction_processing",
    "extraction_failed",
    "extraction_invalid",
]


class MatchJobInfo(BaseModel):
    id: uuid.UUID
    title: str
    experience_min: int | None
    experience_max: int | None


class CandidateMatchRead(BaseModel):
    candidate_id: uuid.UUID
    full_name: str | None
    email: str | None
    match_status: MatchStatus
    overall_score: float | None
    matched_required_skills: list[str]
    missing_required_skills: list[str]
    matched_preferred_skills: list[str]
    required_skill_coverage: float | None = None
    evidence_completeness: float | None = None
    applied_weights: dict[str, float] | None
    signals: SignalBreakdown | None
    missing_or_insufficient_evidence: list[str]
    resume_id: uuid.UUID | None
    extraction_id: uuid.UUID | None


class JobMatchListResponse(BaseModel):
    job: MatchJobInfo
    configured_weights: MatchWeights
    items: list[CandidateMatchRead]
    total: int
    page: int
    page_size: int
    total_pages: int
    has_next: bool
    has_previous: bool
