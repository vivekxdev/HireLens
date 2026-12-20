from __future__ import annotations

from datetime import date

import pytest
from pydantic import ValidationError

from app.ai.schemas.resume_profile import ResumeProfile
from app.matching import (
    JobCriteria,
    JobSkillRequirement,
    match_profile_to_job,
)
from app.matching.credentials import (
    candidate_education,
    certification_matches,
    detect_education_level,
    normalize_certification_name,
    unique_certifications,
)
from app.matching.weights import SIGNAL_ORDER
from app.schemas.job import MAX_REQUIRED_CERTIFICATIONS, JobCreate, JobUpdate

AS_OF = date(2026, 3, 15)


def _profile(data: dict) -> ResumeProfile:
    return ResumeProfile.model_validate(data)


def _only(signal: str):
    from app.matching import MatchWeights

    values = {name: 0 for name in SIGNAL_ORDER}
    values[signal] = 100
    return MatchWeights(**values)


def _role(start: str | None, end: str | None) -> dict:
    return {
        "company_name": "Acme",
        "job_title": "Engineer",
        "start_date": start,
        "end_date": end,
    }


@pytest.mark.parametrize(
    ("degree", "expected"),
    [
        ("High School Diploma", "high_school"),
        ("Highschool", "high_school"),
        ("12th grade", "high_school"),
        ("GED", "high_school"),
        ("Associate of Science", "associate"),
        ("AAS", "associate"),
        ("AS", "associate"),
        ("as", None),
        ("Bachelor of Science", "bachelor"),
        ("Bachelor's degree", "bachelor"),
        ("BSc", "bachelor"),
        ("B.Sc.", "bachelor"),
        ("B.Tech", "bachelor"),
        ("BS in CS", "bachelor"),
        ("bs in cs", None),
        ("Master of Science", "master"),
        ("Master of Business Administration", "master"),
        ("MSc", "master"),
        ("MBA", "master"),
        ("M.Tech", "master"),
        ("MS in CS", "master"),
        ("ms in cs", None),
        ("Mastering Python", None),
        ("PhD", "doctorate"),
        ("Doctor of Philosophy", "doctorate"),
        ("Doctor of Medicine", "doctorate"),
        ("MD", "doctorate"),
        ("md", None),
        ("Diploma in Computer Science", None),
        ("", None),
        (None, None),
        ("   ", None),
    ],
)
def test_detect_education_level_handles_degrees_and_false_positives(
    degree, expected
):
    assert detect_education_level(degree) == expected


def test_candidate_education_selects_the_highest_detected_level():
    profile = _profile(
        {
            "education": [
                {"degree": "Associate of Science"},
                {"degree": "Master of Science"},
                {"degree": "Bachelor of Science"},
            ]
        }
    )
    assert candidate_education(profile) == ("master", "Master of Science")

    lower_first = _profile(
        {
            "education": [
                {"degree": "PhD"},
                {"degree": "Master of Science"},
            ]
        }
    )
    assert candidate_education(lower_first) == ("doctorate", "PhD")

    unknown = _profile(
        {"education": [{"degree": "Diploma in Design"}, {"degree": None}]}
    )
    assert candidate_education(unknown) == (None, None)


def test_certification_normalization_deduplication_and_phrase_matching():
    assert (
        normalize_certification_name("  AWS   Certified-Solutions/Architect ")
        == "aws certified solutions architect"
    )
    assert unique_certifications(
        ["CKA", "cka", "  CKA  ", "AWS Certified", "", "   ", None]
    ) == ["CKA", "AWS Certified"]

    assert certification_matches(
        "AWS Certified", "AWS-Certified Solutions Architect"
    )
    assert not certification_matches(
        "AWS Certified Solutions Architect", "AWS Certified"
    )
    assert certification_matches("CKA", "CKA-Certified")
    assert not certification_matches("CKA", "CKAD")
    assert not certification_matches("CKAD", "CKA")
    assert not certification_matches("", "CKA")
    assert not certification_matches("CKA", "")


def test_engine_scores_education_against_structured_job_requirement():
    criteria = JobCriteria(education_min_level="master")
    weights = _only("education")

    master = match_profile_to_job(
        criteria=criteria,
        profile=_profile({"education": [{"degree": "Master of Science"}]}),
        weights=weights,
        as_of=AS_OF,
    )
    signal = master.signals.education
    assert signal.status == "evaluated"
    assert signal.reason_code is None
    assert signal.score == 1.0
    assert signal.comparison == "meets_requirement"
    assert signal.required_level == "master"
    assert signal.candidate_level == "master"
    assert signal.candidate_degree == "Master of Science"
    assert signal.configured_weight == 100
    assert signal.applied_weight == 100.0
    assert signal.contribution == 100.0
    assert master.overall_score == 100.0

    bachelor = match_profile_to_job(
        criteria=criteria,
        profile=_profile({"education": [{"degree": "Bachelor of Science"}]}),
        weights=weights,
        as_of=AS_OF,
    )
    assert bachelor.signals.education.score == 0.75
    assert bachelor.signals.education.comparison == "below_requirement"
    assert bachelor.signals.education.candidate_degree == "Bachelor of Science"
    assert "3 of 4 levels" in bachelor.signals.education.explanation
    assert bachelor.overall_score == 75.0

    high_school = match_profile_to_job(
        criteria=criteria,
        profile=_profile({"education": [{"degree": "High School Diploma"}]}),
        weights=weights,
        as_of=AS_OF,
    )
    assert high_school.signals.education.score == 0.25
    assert high_school.overall_score == 25.0

    doctorate = match_profile_to_job(
        criteria=criteria,
        profile=_profile({"education": [{"degree": "Doctor of Philosophy"}]}),
        weights=weights,
        as_of=AS_OF,
    )
    assert doctorate.signals.education.score == 1.0
    assert doctorate.signals.education.comparison == "exceeds_requirement"
    assert doctorate.overall_score == 100.0

    missing = match_profile_to_job(
        criteria=criteria,
        profile=_profile({}),
        weights=weights,
        as_of=AS_OF,
    )
    assert missing.signals.education.score == 0.0
    assert missing.signals.education.comparison == "no_education_evidence"
    assert missing.signals.education.candidate_level is None
    assert missing.overall_score == 0.0
    assert any(
        "No education level could be determined" in note
        for note in missing.missing_or_insufficient_evidence
    )


def test_engine_scores_certification_requirements_and_reports_missing():
    criteria = JobCriteria(
        required_certifications=["AWS Certified", "CKA", "aws certified"]
    )
    weights = _only("certifications")

    full = match_profile_to_job(
        criteria=criteria,
        profile=_profile(
            {
                "certifications": [
                    {"name": "AWS Certified Solutions Architect"},
                    {"name": "CKA"},
                ]
            }
        ),
        weights=weights,
        as_of=AS_OF,
    )
    signal = full.signals.certifications
    assert signal.status == "evaluated"
    assert signal.reason_code is None
    assert signal.score == 1.0
    assert signal.matched_certifications == ["AWS Certified", "CKA"]
    assert signal.missing_certifications == []
    assert signal.configured_weight == 100
    assert signal.applied_weight == 100.0
    assert signal.contribution == 100.0
    assert full.overall_score == 100.0

    partial = match_profile_to_job(
        criteria=criteria,
        profile=_profile({"certifications": [{"name": "CKA-Certified"}]}),
        weights=weights,
        as_of=AS_OF,
    )
    partial_signal = partial.signals.certifications
    assert partial_signal.score == 0.5
    assert partial_signal.matched_certifications == ["CKA"]
    assert partial_signal.missing_certifications == ["AWS Certified"]
    assert partial.overall_score == 50.0
    assert any(
        "No evidence found for required certifications: AWS Certified."
        in note
        for note in partial.missing_or_insufficient_evidence
    )

    none = match_profile_to_job(
        criteria=criteria,
        profile=_profile({}),
        weights=weights,
        as_of=AS_OF,
    )
    assert none.signals.certifications.score == 0.0
    assert none.signals.certifications.matched_certifications == []
    assert none.signals.certifications.missing_certifications == [
        "AWS Certified",
        "CKA",
    ]
    assert none.overall_score == 0.0
    assert any(
        "lists no certification names" in note
        for note in none.missing_or_insufficient_evidence
    )


def test_engine_evaluates_all_five_signals_when_job_supplies_requirements():
    criteria = JobCriteria(
        required_skills=[JobSkillRequirement(name="Python")],
        preferred_skills=[JobSkillRequirement(name="Docker")],
        experience_min_years=2,
        experience_max_years=4,
        education_min_level="bachelor",
        required_certifications=["AWS Certified"],
    )
    profile = _profile(
        {
            "skills": [{"name": "Python"}, {"name": "Docker"}],
            "work_experience": [_role("Jan 2020", "Jan 2024")],
            "education": [{"degree": "BSc"}],
            "certifications": [{"name": "AWS Certified"}],
        }
    )
    result = match_profile_to_job(
        criteria=criteria,
        profile=profile,
        as_of=AS_OF,
    )

    assert result.overall_score == 100.0
    assert result.applied_weights == {
        "required_skills": 40.0,
        "relevant_experience": 30.0,
        "preferred_skills": 15.0,
        "education": 10.0,
        "certifications": 5.0,
    }
    for name in SIGNAL_ORDER:
        assert getattr(result.signals, name).status == "evaluated"
        assert getattr(result.signals, name).score == 1.0
        assert getattr(result.signals, name).reason_code is None
    notes = " ".join(result.missing_or_insufficient_evidence)
    assert "not evaluated" not in notes
    assert "no structured education requirement" not in notes
    assert "no structured certification requirement" not in notes

    missing_certs = match_profile_to_job(
        criteria=criteria,
        profile=_profile(
            {
                "skills": [{"name": "Python"}, {"name": "Docker"}],
                "work_experience": [_role("Jan 2020", "Jan 2024")],
                "education": [{"degree": "BSc"}],
            }
        ),
        as_of=AS_OF,
    )
    assert missing_certs.signals.certifications.score == 0.0
    assert missing_certs.overall_score == 95.0
    assert missing_certs.applied_weights == result.applied_weights


def test_job_create_and_update_schemas_validate_credential_fields():
    created = JobCreate.model_validate(
        {
            "title": "Backend Engineer",
            "description": "Build APIs.",
            "education_min_level": "master",
            "required_certifications": ["  AWS Certified  ", "CKA"],
        }
    )
    assert created.education_min_level == "master"
    assert created.required_certifications == ["AWS Certified", "CKA"]

    defaults = JobCreate.model_validate(
        {"title": "Backend Engineer", "description": "Build APIs."}
    )
    assert defaults.education_min_level is None
    assert defaults.required_certifications == []

    invalid_create = [
        {"education_min_level": "phd"},
        {"required_certifications": None},
        {"required_certifications": "AWS Certified"},
        {"required_certifications": ["   "]},
        {"required_certifications": ["CKA", " cka "]},
        {"required_certifications": [f"Cert {index}" for index in range(MAX_REQUIRED_CERTIFICATIONS + 1)]},
        {"required_certifications": [1]},
    ]
    for overrides in invalid_create:
        with pytest.raises(ValidationError):
            JobCreate.model_validate(
                {
                    "title": "Backend Engineer",
                    "description": "Build APIs.",
                    **overrides,
                }
            )

    update = JobUpdate.model_validate(
        {
            "education_min_level": None,
            "required_certifications": [],
        }
    )
    assert update.model_fields_set == {
        "education_min_level",
        "required_certifications",
    }
    assert update.education_min_level is None
    assert update.required_certifications == []

    with pytest.raises(ValidationError, match="cannot be null"):
        JobUpdate.model_validate({"required_certifications": None})
    with pytest.raises(ValidationError, match="At least one field"):
        JobUpdate.model_validate({})
    with pytest.raises(ValidationError):
        JobUpdate.model_validate(
            {"required_certifications": ["CKA", "cka"]}
        )


def test_job_criteria_validates_certification_list_input():
    criteria = JobCriteria(required_certifications=["  AWS Certified  "])
    assert criteria.required_certifications == ["AWS Certified"]

    for invalid in ("AWS Certified", [""], ["   "]):
        with pytest.raises(ValidationError):
            JobCriteria(required_certifications=invalid)  # type: ignore[arg-type]
