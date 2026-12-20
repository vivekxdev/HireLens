from __future__ import annotations

import re
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.ai.schemas.resume_profile import ResumeProfile
from app.matching.credentials import (
    EDUCATION_LEVEL_RANK,
    EducationLevel,
    candidate_education,
    certification_matches,
    unique_certifications,
)
from app.matching.evidence import SkillEvidence, SkillEvidenceIndex
from app.matching.skills import (
    DEFAULT_SKILL_NORMALIZER,
    SkillNormalizer,
    normalize_skill_name as normalize_skill_name,
)
from app.matching.weights import SIGNAL_ORDER, MatchWeights

_CENT = Decimal("0.01")
_SCORE_QUANTUM = Decimal("0.0001")
_MIN_YEAR = 1900
_MAX_YEAR = 2100

MISSING_EVIDENCE_MESSAGE = (
    "No direct or inferred evidence found in skills, additional information, "
    "work experience, or projects."
)

_MONTHS: dict[str, int] = {
    "jan": 1,
    "january": 1,
    "feb": 2,
    "february": 2,
    "mar": 3,
    "march": 3,
    "apr": 4,
    "april": 4,
    "may": 5,
    "jun": 6,
    "june": 6,
    "jul": 7,
    "july": 7,
    "aug": 8,
    "august": 8,
    "sep": 9,
    "sept": 9,
    "september": 9,
    "oct": 10,
    "october": 10,
    "nov": 11,
    "november": 11,
    "dec": 12,
    "december": 12,
}

_MONTH_NAME_RE = re.compile(r"^([A-Za-z]+)\.?\s*,?\s*(\d{4})$")
_YEAR_MONTH_RE = re.compile(r"^(\d{4})[-/](\d{1,2})(?:[-/]\d{1,2})?$")
_MONTH_YEAR_RE = re.compile(r"^(\d{1,2})[-/](\d{4})$")
_YEAR_RE = re.compile(r"^(\d{4})$")

_PRESENT_TOKENS = frozenset({"present", "current", "now", "ongoing"})

_SIGNAL_LABELS: dict[str, str] = {
    "required_skills": "required-skills",
    "relevant_experience": "relevant-experience",
    "preferred_skills": "preferred-skills",
    "education": "education",
    "certifications": "certifications",
}


def _round(value: Decimal, quantum: Decimal) -> float:
    return float(value.quantize(quantum, rounding=ROUND_HALF_UP))


def _format_number(value: float) -> str:
    return f"{value:g}"


class JobSkillRequirement(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    name: str = Field(min_length=1, max_length=100)
    weight: int = Field(default=1, ge=1)

    @field_validator("name", mode="before")
    @classmethod
    def _strip_name(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip()
        return value


class JobCriteria(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    required_skills: list[JobSkillRequirement] = Field(default_factory=list)
    preferred_skills: list[JobSkillRequirement] = Field(default_factory=list)
    experience_min_years: int | None = Field(default=None, ge=0)
    experience_max_years: int | None = Field(default=None, ge=0)
    education_min_level: EducationLevel | None = None
    required_certifications: list[str] = Field(default_factory=list)

    @field_validator("required_certifications", mode="before")
    @classmethod
    def _clean_required_certifications(cls, value: object) -> object:
        if isinstance(value, str):
            raise ValueError(
                "required_certifications must be a list of certification names"
            )
        if isinstance(value, (list, tuple)):
            cleaned: list[object] = []
            for item in value:
                if isinstance(item, str):
                    stripped = item.strip()
                    if not stripped:
                        raise ValueError("Certification names must not be blank")
                    cleaned.append(stripped)
                else:
                    cleaned.append(item)
            return cleaned
        return value

    @model_validator(mode="after")
    def _validate_experience_range(self) -> JobCriteria:
        if (
            self.experience_min_years is not None
            and self.experience_max_years is not None
            and self.experience_max_years < self.experience_min_years
        ):
            raise ValueError(
                "experience_max_years must be greater than or equal to "
                "experience_min_years"
            )
        return self


class MatchedSkill(BaseModel):
    name: str
    weight: int
    matched_as: str
    evidence_type: Literal["direct", "inferred"] = "direct"
    evidence: list[SkillEvidence] = Field(default_factory=list)


class MissingSkill(BaseModel):
    name: str
    weight: int
    missing_evidence: str = MISSING_EVIDENCE_MESSAGE


class SignalScore(BaseModel):
    status: Literal["evaluated", "not_evaluated"]
    reason_code: str | None = None
    explanation: str
    configured_weight: int
    applied_weight: float
    score: float | None = None
    contribution: float | None = None


class RequiredSkillsSignal(SignalScore):
    matched_skills: list[MatchedSkill] = Field(default_factory=list)
    missing_skills: list[MissingSkill] = Field(default_factory=list)
    matched_weight: int = 0
    total_weight: int = 0


class PreferredSkillsSignal(SignalScore):
    matched_skills: list[MatchedSkill] = Field(default_factory=list)
    missing_skills: list[MissingSkill] = Field(default_factory=list)
    matched_weight: int = 0
    total_weight: int = 0


class ExperienceSignal(SignalScore):
    required_min_years: int | None = None
    required_max_years: int | None = None
    candidate_experience_years: float | None = None
    dated_roles_used: int = 0
    roles_total: int = 0
    roles_without_usable_dates: int = 0
    comparison: Literal[
        "below_minimum",
        "meets_minimum",
        "within_range",
        "above_maximum",
    ] | None = None


class EducationSignal(SignalScore):
    required_level: EducationLevel | None = None
    candidate_level: EducationLevel | None = None
    candidate_degree: str | None = None
    comparison: Literal[
        "below_requirement",
        "meets_requirement",
        "exceeds_requirement",
        "no_education_evidence",
    ] | None = None


class CertificationSignal(SignalScore):
    matched_certifications: list[str] = Field(default_factory=list)
    missing_certifications: list[str] = Field(default_factory=list)


class SignalBreakdown(BaseModel):
    required_skills: RequiredSkillsSignal
    relevant_experience: ExperienceSignal
    preferred_skills: PreferredSkillsSignal
    education: EducationSignal
    certifications: CertificationSignal


class MatchResult(BaseModel):
    score_available: bool
    overall_score: float | None
    matched_required_skills: list[str]
    missing_required_skills: list[str]
    matched_preferred_skills: list[str]
    required_skill_coverage: float | None = None
    evidence_completeness: float | None = None
    applied_weights: dict[str, float]
    signals: SignalBreakdown
    missing_or_insufficient_evidence: list[str]


def _unique_requirements(
    requirements: list[JobSkillRequirement],
    *,
    normalizer: SkillNormalizer,
    exclude_keys: set[str],
) -> list[tuple[str, JobSkillRequirement]]:
    seen = set(exclude_keys)
    unique: list[tuple[str, JobSkillRequirement]] = []
    for requirement in requirements:
        key = normalizer.canonical_key(requirement.name)
        if not key or key in seen:
            continue
        seen.add(key)
        unique.append((key, requirement))
    return unique


def _skill_signal_fields(
    unique_requirements: list[tuple[str, JobSkillRequirement]],
    evidence_index: SkillEvidenceIndex,
) -> dict[str, Any]:
    matched: list[MatchedSkill] = []
    missing: list[MissingSkill] = []
    matched_weight = 0
    total_weight = sum(requirement.weight for _, requirement in unique_requirements)
    for key, requirement in unique_requirements:
        evidence = evidence_index.evidence_for(key)
        if not evidence:
            missing.append(
                MissingSkill(name=requirement.name, weight=requirement.weight)
            )
            continue
        matched_weight += requirement.weight
        primary = evidence[0]
        matched.append(
            MatchedSkill(
                name=requirement.name,
                weight=requirement.weight,
                matched_as=primary.matched_text,
                evidence_type=primary.evidence_type,
                evidence=evidence,
            )
        )
    return {
        "matched_skills": matched,
        "missing_skills": missing,
        "matched_weight": matched_weight,
        "total_weight": total_weight,
    }


def _evaluate_required_skills(
    unique: list[tuple[str, JobSkillRequirement]],
    evidence_index: SkillEvidenceIndex,
) -> dict[str, Any]:
    if not unique:
        return {
            "status": "not_evaluated",
            "reason_code": "no_required_skills",
            "explanation": (
                "The job posting has no required skills; this signal was not "
                "evaluated and its weight was redistributed."
            ),
            "score": None,
            "matched_skills": [],
            "missing_skills": [],
            "matched_weight": 0,
            "total_weight": 0,
        }
    fields = _skill_signal_fields(unique, evidence_index)
    raw = Decimal(fields["matched_weight"]) / Decimal(fields["total_weight"])
    matched_count = len(fields["matched_skills"])
    explanation = (
        f"Matched {matched_count} of {len(unique)} required skills "
        f"({fields['matched_weight']} of {fields['total_weight']} requirement weight)."
    )
    return {
        "status": "evaluated",
        "reason_code": None,
        "explanation": explanation,
        "score": raw,
        **fields,
    }


def _evaluate_preferred_skills(
    unique: list[tuple[str, JobSkillRequirement]],
    evidence_index: SkillEvidenceIndex,
) -> dict[str, Any]:
    if not unique:
        return {
            "status": "not_evaluated",
            "reason_code": "no_preferred_skills",
            "explanation": (
                "The job posting has no preferred skills; this signal was not "
                "evaluated and its weight was redistributed."
            ),
            "score": None,
            "matched_skills": [],
            "missing_skills": [],
            "matched_weight": 0,
            "total_weight": 0,
        }
    fields = _skill_signal_fields(unique, evidence_index)
    raw = Decimal(fields["matched_weight"]) / Decimal(fields["total_weight"])
    explanation = (
        f"Matched {len(fields['matched_skills'])} of {len(unique)} preferred skills "
        f"({fields['matched_weight']} of {fields['total_weight']} requirement weight)."
    )
    return {
        "status": "evaluated",
        "reason_code": None,
        "explanation": explanation,
        "score": raw,
        **fields,
    }


def _evidence_completeness(
    required_unique: list[tuple[str, JobSkillRequirement]],
    preferred_unique: list[tuple[str, JobSkillRequirement]],
    evidence_index: SkillEvidenceIndex,
) -> float | None:
    total_weight = 0
    weighted_total = Decimal(0)
    for key, requirement in (*required_unique, *preferred_unique):
        evidence = evidence_index.evidence_for(key)
        if not evidence:
            value = Decimal(0)
        elif any(item.evidence_type == "direct" for item in evidence):
            value = Decimal(1)
        else:
            value = Decimal("0.5")
        total_weight += requirement.weight
        weighted_total += Decimal(requirement.weight) * value
    if total_weight == 0:
        return None
    return _round(weighted_total / Decimal(total_weight), _SCORE_QUANTUM)


def _parse_date_point(raw: str | None) -> tuple[int, str] | None:
    if raw is None:
        return None
    text = raw.strip()
    if not text:
        return None

    match = _YEAR_RE.fullmatch(text)
    if match is not None:
        year = int(match.group(1))
        if _MIN_YEAR <= year <= _MAX_YEAR:
            return year * 12, "year"
        return None

    match = _YEAR_MONTH_RE.fullmatch(text)
    if match is not None:
        year = int(match.group(1))
        month = int(match.group(2))
        if _MIN_YEAR <= year <= _MAX_YEAR and 1 <= month <= 12:
            return year * 12 + (month - 1), "month"
        return None

    match = _MONTH_YEAR_RE.fullmatch(text)
    if match is not None:
        month = int(match.group(1))
        year = int(match.group(2))
        if _MIN_YEAR <= year <= _MAX_YEAR and 1 <= month <= 12:
            return year * 12 + (month - 1), "month"
        return None

    match = _MONTH_NAME_RE.fullmatch(text)
    if match is not None:
        month = _MONTHS.get(match.group(1).casefold())
        year = int(match.group(2))
        if month is not None and _MIN_YEAR <= year <= _MAX_YEAR:
            return year * 12 + (month - 1), "month"
        return None

    return None


def _is_present(raw: str | None) -> bool:
    if raw is None:
        return False
    cleaned = raw.strip().strip(".").casefold()
    return cleaned in _PRESENT_TOKENS


def _experience_months(
    profile: ResumeProfile,
    as_of: date,
) -> tuple[int, int, int]:
    total_roles = len(profile.work_experience)
    if total_roles == 0:
        return 0, 0, 0

    as_of_boundary = as_of.year * 12 + (as_of.month - 1)
    intervals: list[tuple[int, int]] = []
    for role in profile.work_experience:
        start = _parse_date_point(role.start_date)
        if start is None:
            continue
        start_index, _ = start

        if _is_present(role.end_date):
            end_exclusive = as_of_boundary
        else:
            end = _parse_date_point(role.end_date)
            if end is None:
                continue
            end_index, end_precision = end
            if end_precision == "year":
                end_exclusive = end_index + 12
            elif end_index == start_index:
                end_exclusive = end_index + 1
            else:
                end_exclusive = end_index

        if end_exclusive > as_of_boundary:
            end_exclusive = as_of_boundary
        if end_exclusive <= start_index:
            if start_index == as_of_boundary:
                end_exclusive = start_index + 1
            else:
                continue
        intervals.append((start_index, end_exclusive))

    if not intervals:
        return 0, 0, total_roles

    intervals.sort()
    merged: list[tuple[int, int]] = []
    for start_index, end_exclusive in intervals:
        if merged and start_index <= merged[-1][1]:
            if end_exclusive > merged[-1][1]:
                merged[-1] = (merged[-1][0], end_exclusive)
        else:
            merged.append((start_index, end_exclusive))
    months = sum(end - start for start, end in merged)
    return months, len(intervals), total_roles


def _evaluate_experience(
    criteria: JobCriteria,
    profile: ResumeProfile,
    as_of: date,
) -> tuple[dict[str, Any], list[str]]:
    min_years = criteria.experience_min_years
    max_years = criteria.experience_max_years
    total_roles = len(profile.work_experience)
    base: dict[str, Any] = {
        "required_min_years": min_years,
        "required_max_years": max_years,
        "candidate_experience_years": None,
        "dated_roles_used": 0,
        "roles_total": total_roles,
        "roles_without_usable_dates": 0,
        "comparison": None,
    }
    if min_years is None and max_years is None:
        return (
            {
                **base,
                "status": "not_evaluated",
                "reason_code": "no_experience_range",
                "explanation": (
                    "The job posting does not specify an experience range; this "
                    "signal was not evaluated and its weight was redistributed."
                ),
                "score": None,
            },
            [],
        )

    months, dated_roles, roles_total = _experience_months(profile, as_of)
    notes: list[str] = []
    if roles_total > 0 and dated_roles == 0:
        notes.append(
            "Work experience entries lacked usable start and end dates; relevant "
            "experience was not evaluated and its weight was redistributed."
        )
        return (
            {
                **base,
                "roles_without_usable_dates": roles_total,
                "status": "not_evaluated",
                "reason_code": "experience_dates_unavailable",
                "explanation": (
                    f"None of the {roles_total} work experience entries had a usable "
                    "start and end date; relevant experience was not evaluated and "
                    "its weight was redistributed."
                ),
                "score": None,
            },
            notes,
        )

    years = _round(Decimal(months) / Decimal(12), _CENT)
    min_months = (min_years or 0) * 12
    max_months = max_years * 12 if max_years is not None else None
    year_unit = "year" if years == 1 else "years"
    role_phrase = (
        f"across {dated_roles} dated "
        f"{'role' if dated_roles == 1 else 'roles'}"
        if dated_roles > 0
        else "with no work experience entries in the extracted profile"
    )
    if months < min_months:
        raw = Decimal(months) / Decimal(min_months)
        comparison = "below_minimum"
        explanation = (
            f"Documented experience is {_format_number(years)} {year_unit} "
            f"{role_phrase}, below the required minimum of {min_years} "
            f"{'year' if min_years == 1 else 'years'}."
        )
    elif max_months is not None and months > max_months:
        raw = Decimal(1)
        comparison = "above_maximum"
        explanation = (
            f"Documented experience is {_format_number(years)} {year_unit} "
            f"{role_phrase}, above the posted maximum of {max_years} "
            f"{'year' if max_years == 1 else 'years'}; the candidate is not "
            "penalized for exceeding the maximum."
        )
    elif max_years is not None:
        raw = Decimal(1)
        comparison = "within_range"
        lower_phrase = (
            f"{min_years}-{max_years}"
            if min_years is not None
            else f"up to {max_years}"
        )
        explanation = (
            f"Documented experience is {_format_number(years)} {year_unit} "
            f"{role_phrase}, within the posted range ({lower_phrase} "
            f"{'year' if max_years == 1 else 'years'})."
        )
    else:
        raw = Decimal(1)
        comparison = "meets_minimum"
        explanation = (
            f"Documented experience is {_format_number(years)} {year_unit} "
            f"{role_phrase}, meeting the required minimum of {min_years or 0} "
            f"{'year' if min_years == 1 else 'years'}."
        )

    if roles_total == 0:
        notes.append(
            "No work experience entries are present in the extracted resume "
            "profile; documented experience is treated as 0 years."
        )
    elif roles_total - dated_roles > 0:
        notes.append(
            f"{roles_total - dated_roles} of {roles_total} work experience entries "
            "had missing or unparseable dates and were excluded from the documented "
            "experience estimate."
        )

    return (
        {
            **base,
            "candidate_experience_years": years,
            "dated_roles_used": dated_roles,
            "roles_without_usable_dates": roles_total - dated_roles,
            "comparison": comparison,
            "status": "evaluated",
            "reason_code": None,
            "explanation": explanation,
            "score": raw,
        },
        notes,
    )


def _missing_job_requirement_signal(
    *,
    reason_code: str,
    label: str,
) -> dict[str, Any]:
    return {
        "status": "not_evaluated",
        "reason_code": reason_code,
        "explanation": (
            f"The job posting has no structured {label} requirement; this signal "
            "was not evaluated and its weight was redistributed."
        ),
        "score": None,
    }


def _evaluate_education(
    criteria: JobCriteria,
    profile: ResumeProfile,
) -> tuple[dict[str, Any], list[str]]:
    required_level = criteria.education_min_level
    if required_level is None:
        return (
            _missing_job_requirement_signal(
                reason_code="education_requirement_unavailable",
                label="education",
            ),
            [],
        )

    notes: list[str] = []
    candidate_level, candidate_degree = candidate_education(profile)
    required_rank = EDUCATION_LEVEL_RANK[required_level]
    if candidate_level is None:
        raw = Decimal(0)
        comparison = "no_education_evidence"
        explanation = (
            "No education level could be determined from the candidate's "
            f"extracted education entries; the required {required_level} level "
            "is not evidenced."
        )
        notes.append(
            "No education level could be determined from the candidate's "
            "education entries; education is treated as below the required "
            f"{required_level} level."
        )
    else:
        candidate_rank = EDUCATION_LEVEL_RANK[candidate_level]
        if candidate_rank > required_rank:
            raw = Decimal(1)
            comparison = "exceeds_requirement"
            explanation = (
                f"Detected highest education level is {candidate_level}, which "
                f"exceeds the required {required_level} level."
            )
        elif candidate_rank == required_rank:
            raw = Decimal(1)
            comparison = "meets_requirement"
            explanation = (
                f"Detected highest education level is {candidate_level}, which "
                f"meets the required {required_level} level."
            )
        else:
            raw = Decimal(candidate_rank) / Decimal(required_rank)
            comparison = "below_requirement"
            explanation = (
                f"Detected highest education level is {candidate_level}, below "
                f"the required {required_level} level ({candidate_rank} of "
                f"{required_rank} levels)."
            )
    return (
        {
            "status": "evaluated",
            "reason_code": None,
            "explanation": explanation,
            "score": raw,
            "required_level": required_level,
            "candidate_level": candidate_level,
            "candidate_degree": candidate_degree,
            "comparison": comparison,
        },
        notes,
    )


def _evaluate_certifications(
    criteria: JobCriteria,
    profile: ResumeProfile,
) -> tuple[dict[str, Any], list[str]]:
    required = unique_certifications(criteria.required_certifications)
    if not required:
        return (
            _missing_job_requirement_signal(
                reason_code="certification_requirement_unavailable",
                label="certification",
            ),
            [],
        )

    notes: list[str] = []
    candidate = unique_certifications(
        entry.name
        for entry in profile.certifications
        if entry.name is not None
    )
    matched: list[str] = []
    missing: list[str] = []
    for requirement in required:
        if any(certification_matches(requirement, name) for name in candidate):
            matched.append(requirement)
        else:
            missing.append(requirement)

    raw = Decimal(len(matched)) / Decimal(len(required))
    explanation = (
        f"Matched {len(matched)} of {len(required)} required certifications."
    )
    if missing:
        notes.append(
            "No evidence found for required certifications: "
            + ", ".join(missing)
            + "."
        )
    if not candidate:
        notes.append(
            "The extracted resume profile lists no certification names; "
            "certification matches are based on an empty certification list."
        )
    return (
        {
            "status": "evaluated",
            "reason_code": None,
            "explanation": explanation,
            "score": raw,
            "matched_certifications": matched,
            "missing_certifications": missing,
        },
        notes,
    )


def _apply_weights(
    *,
    raw_results: dict[str, dict[str, Any]],
    weights: MatchWeights,
) -> tuple[
    float | None,
    dict[str, float],
    dict[str, dict[str, Any]],
]:
    weight_map = weights.as_dict()
    raw_scores: dict[str, Decimal | None] = {
        name: raw_results[name]["score"] for name in SIGNAL_ORDER
    }
    positive = [
        name
        for name in SIGNAL_ORDER
        if raw_scores[name] is not None and weight_map[name] > 0
    ]
    total_weight = sum(weight_map[name] for name in positive) if positive else 0

    finalized: dict[str, dict[str, Any]] = {}
    applied_weights: dict[str, float] = {}
    for name in SIGNAL_ORDER:
        raw = raw_scores[name]
        configured = weight_map[name]
        if raw is not None and total_weight > 0 and configured > 0:
            applied = _round(
                Decimal(100) * Decimal(configured) / Decimal(total_weight),
                _CENT,
            )
            contribution: float | None = _round(
                Decimal(100) * Decimal(configured) * raw / Decimal(total_weight),
                _CENT,
            )
        elif raw is not None:
            applied = 0.0
            contribution = 0.0
        else:
            applied = 0.0
            contribution = None
        applied_weights[name] = applied
        finalized[name] = {
            **raw_results[name],
            "configured_weight": configured,
            "applied_weight": applied,
            "contribution": contribution,
            "score": (
                _round(raw, _SCORE_QUANTUM) if raw is not None else None
            ),
        }

    if total_weight == 0:
        return None, applied_weights, finalized

    total = sum(
        Decimal(weight_map[name]) * raw_scores[name]
        for name in positive
        if raw_scores[name] is not None
    )
    overall = _round(
        Decimal(100) * total / Decimal(total_weight),
        _CENT,
    )
    return overall, applied_weights, finalized


def match_profile_to_job(
    *,
    criteria: JobCriteria,
    profile: ResumeProfile,
    as_of: date,
    weights: MatchWeights | None = None,
    skill_normalizer: SkillNormalizer | None = None,
) -> MatchResult:
    active_weights = weights or MatchWeights()
    normalizer = skill_normalizer or DEFAULT_SKILL_NORMALIZER

    required_unique = _unique_requirements(
        criteria.required_skills,
        normalizer=normalizer,
        exclude_keys=set(),
    )
    required_keys = {key for key, _ in required_unique}
    preferred_unique = _unique_requirements(
        criteria.preferred_skills,
        normalizer=normalizer,
        exclude_keys=required_keys,
    )
    evidence_index = SkillEvidenceIndex(
        profile,
        normalizer=normalizer,
        keys_of_interest=[
            *(key for key, _ in required_unique),
            *(key for key, _ in preferred_unique),
        ],
    )

    evidence_notes: list[str] = []

    required_result = _evaluate_required_skills(required_unique, evidence_index)
    if required_result["reason_code"] == "no_required_skills":
        evidence_notes.append(
            "The job posting has no required skills; the required-skills signal "
            "was not evaluated and its weight was redistributed."
        )

    preferred_result = _evaluate_preferred_skills(
        preferred_unique, evidence_index
    )
    if preferred_result["reason_code"] == "no_preferred_skills":
        evidence_notes.append(
            "The job posting has no preferred skills; the preferred-skills signal "
            "was not evaluated and its weight was redistributed."
        )

    experience_result, experience_notes = _evaluate_experience(
        criteria, profile, as_of
    )
    if experience_result["reason_code"] == "no_experience_range":
        evidence_notes.append(
            "The job posting has no experience range; the relevant-experience "
            "signal was not evaluated and its weight was redistributed."
        )
    evidence_notes.extend(experience_notes)

    education_result, education_notes = _evaluate_education(criteria, profile)
    if education_result["reason_code"] == "education_requirement_unavailable":
        evidence_notes.append(
            "The job posting has no structured education requirement; education "
            "was not evaluated and its weight was redistributed."
        )
    evidence_notes.extend(education_notes)
    certifications_result, certification_notes = _evaluate_certifications(
        criteria, profile
    )
    if (
        certifications_result["reason_code"]
        == "certification_requirement_unavailable"
    ):
        evidence_notes.append(
            "The job posting has no structured certification requirement; "
            "certifications were not evaluated and its weight was redistributed."
        )
    evidence_notes.extend(certification_notes)

    missing_required_names = [
        skill.name for skill in required_result["missing_skills"]
    ]
    if missing_required_names:
        evidence_notes.append(
            "No evidence found for required skills: "
            + ", ".join(missing_required_names)
            + "."
        )
    missing_preferred_names = [
        skill.name for skill in preferred_result["missing_skills"]
    ]
    if missing_preferred_names:
        evidence_notes.append(
            "No evidence found for preferred skills: "
            + ", ".join(missing_preferred_names)
            + "."
        )
    inferred_only_names = [
        skill.name
        for skill in (
            *required_result["matched_skills"],
            *preferred_result["matched_skills"],
        )
        if all(item.evidence_type == "inferred" for item in skill.evidence)
    ]
    if inferred_only_names:
        evidence_notes.append(
            "Matched using inferred evidence from work experience or project "
            "text rather than a direct skills listing: "
            + ", ".join(inferred_only_names)
            + "."
        )

    has_listed_skills = bool(profile.skills) or any(
        (
            profile.additional_information.tools,
            profile.additional_information.frameworks,
            profile.additional_information.platforms,
            profile.additional_information.languages,
            profile.additional_information.other,
        )
    )
    if not has_listed_skills:
        if evidence_index.has_inferred_evidence:
            evidence_notes.append(
                "The extracted resume profile lists no skills; skill matches "
                "are inferred from work experience or project text."
            )
        else:
            evidence_notes.append(
                "The extracted resume profile lists no skills; skill matches are "
                "based on an empty skill list."
            )

    raw_results: dict[str, dict[str, Any]] = {
        "required_skills": required_result,
        "relevant_experience": experience_result,
        "preferred_skills": preferred_result,
        "education": education_result,
        "certifications": certifications_result,
    }
    overall, applied_weights, finalized = _apply_weights(
        raw_results=raw_results,
        weights=active_weights,
    )

    for name in SIGNAL_ORDER:
        if (
            finalized[name]["score"] is not None
            and active_weights.as_dict()[name] == 0
        ):
            evidence_notes.append(
                f"The {_SIGNAL_LABELS[name]} signal has configured weight 0 and "
                "does not affect the overall score."
            )
    if overall is None:
        evidence_notes.append(
            "No positive-weight job signal could be evaluated for this candidate; "
            "no overall score was produced."
        )

    required_fields = finalized["required_skills"]
    preferred_fields = finalized["preferred_skills"]
    experience_fields = finalized["relevant_experience"]

    required_signal = RequiredSkillsSignal(**required_fields)
    preferred_signal = PreferredSkillsSignal(**preferred_fields)
    experience_signal = ExperienceSignal(**experience_fields)
    education_signal = EducationSignal(**finalized["education"])
    certifications_signal = CertificationSignal(**finalized["certifications"])

    matched_required = [skill.name for skill in required_signal.matched_skills]
    missing_required = [skill.name for skill in required_signal.missing_skills]
    matched_preferred = [skill.name for skill in preferred_signal.matched_skills]

    return MatchResult(
        score_available=overall is not None,
        overall_score=overall,
        matched_required_skills=matched_required,
        missing_required_skills=missing_required,
        matched_preferred_skills=matched_preferred,
        required_skill_coverage=required_signal.score,
        evidence_completeness=_evidence_completeness(
            required_unique, preferred_unique, evidence_index
        ),
        applied_weights=applied_weights,
        signals=SignalBreakdown(
            required_skills=required_signal,
            relevant_experience=experience_signal,
            preferred_skills=preferred_signal,
            education=education_signal,
            certifications=certifications_signal,
        ),
        missing_or_insufficient_evidence=evidence_notes,
    )
