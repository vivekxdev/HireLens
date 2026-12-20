from __future__ import annotations

from datetime import date

import pytest
from pydantic import ValidationError

from app.ai.schemas.resume_profile import ResumeProfile
from app.core.config import Settings
from app.matching import (
    JobCriteria,
    JobSkillRequirement,
    MatchWeights,
    match_profile_to_job,
    normalize_skill_name,
)
from app.matching.weights import DEFAULT_WEIGHTS, SIGNAL_ORDER

AS_OF = date(2026, 3, 15)


def _only(signal: str) -> MatchWeights:
    values = {name: 0 for name in SIGNAL_ORDER}
    values[signal] = 100
    return MatchWeights(**values)


def _profile(
    *,
    skills: list[str] | None = None,
    work_experience: list[dict] | None = None,
    additional_information: dict | None = None,
    education: list[dict] | None = None,
    certifications: list[dict] | None = None,
) -> ResumeProfile:
    data: dict = {}
    if skills is not None:
        data["skills"] = [{"name": name} for name in skills]
    if work_experience is not None:
        data["work_experience"] = work_experience
    if additional_information is not None:
        data["additional_information"] = additional_information
    if education is not None:
        data["education"] = education
    if certifications is not None:
        data["certifications"] = certifications
    return ResumeProfile.model_validate(data)


def _role(start: str | None, end: str | None) -> dict:
    return {
        "company_name": "Acme",
        "job_title": "Engineer",
        "start_date": start,
        "end_date": end,
    }


def _match(
    criteria: JobCriteria | None = None,
    profile: ResumeProfile | None = None,
    *,
    weights: MatchWeights | None = None,
    as_of: date = AS_OF,
):
    return match_profile_to_job(
        criteria=criteria or JobCriteria(),
        profile=profile or _profile(skills=[]),
        weights=weights,
        as_of=as_of,
    )


def test_default_weights_and_custom_configuration():
    weights = MatchWeights()
    assert weights.as_dict() == {
        "required_skills": 40,
        "relevant_experience": 30,
        "preferred_skills": 15,
        "education": 10,
        "certifications": 5,
    }
    assert weights.as_dict() == DEFAULT_WEIGHTS
    assert sum(weights.as_dict().values()) == 100

    custom = MatchWeights(
        required_skills=50,
        relevant_experience=20,
        preferred_skills=20,
        education=5,
        certifications=5,
    )
    assert custom.as_dict() == {
        "required_skills": 50,
        "relevant_experience": 20,
        "preferred_skills": 20,
        "education": 5,
        "certifications": 5,
    }

    only_required = MatchWeights(
        required_skills=100,
        relevant_experience=0,
        preferred_skills=0,
        education=0,
        certifications=0,
    )
    assert only_required.required_skills == 100
    assert only_required.as_dict()["relevant_experience"] == 0


@pytest.mark.parametrize(
    "overrides",
    [
        {"required_skills": 41},
        {"required_skills": 39},
        {"certifications": 10},
        {
            "required_skills": 0,
            "relevant_experience": 0,
            "preferred_skills": 0,
            "education": 0,
            "certifications": 0,
        },
    ],
)
def test_weights_must_sum_to_100(overrides):
    with pytest.raises(ValidationError, match="sum to 100"):
        MatchWeights(**overrides)


def test_weights_bounds_extra_fields_and_immutability():
    with pytest.raises(ValidationError):
        MatchWeights(required_skills=-1)
    with pytest.raises(ValidationError):
        MatchWeights(required_skills=101)
    with pytest.raises(ValidationError):
        MatchWeights(unexpected_weight=1)
    weights = MatchWeights()
    with pytest.raises(ValidationError):
        weights.required_skills = 10


def test_settings_expose_and_validate_match_weights():
    settings = Settings(_env_file=None, jwt_secret="unit-test-secret-value-0123456789abcdef")
    assert (
        settings.match_weight_required_skills,
        settings.match_weight_relevant_experience,
        settings.match_weight_preferred_skills,
        settings.match_weight_education,
        settings.match_weight_certifications,
    ) == (40, 30, 15, 10, 5)

    custom = Settings(
        _env_file=None,
        jwt_secret="unit-test-secret-value-0123456789abcdef",
        match_weight_required_skills=50,
        match_weight_relevant_experience=20,
        match_weight_preferred_skills=20,
        match_weight_education=5,
        match_weight_certifications=5,
    )
    assert custom.match_weight_required_skills == 50

    with pytest.raises(ValidationError, match="Match weights must sum to 100"):
        Settings(
            _env_file=None,
            jwt_secret="unit-test-secret-value-0123456789abcdef",
            match_weight_required_skills=41,
        )


def test_normalize_skill_name_collapses_whitespace_and_case():
    assert normalize_skill_name("  Node.js  ") == "node.js"
    assert normalize_skill_name("Machine   Learning") == "machine learning"
    assert normalize_skill_name("PYTHON") == normalize_skill_name(" python ")


def test_exact_required_matches_missing_required_and_weighted_coverage():
    criteria = JobCriteria(
        required_skills=[
            JobSkillRequirement(name="Python", weight=3),
            JobSkillRequirement(name="SQL", weight=1),
            JobSkillRequirement(name="Docker", weight=1),
        ]
    )
    result = _match(criteria, _profile(skills=["Python", "SQL"]))

    assert result.score_available is True
    assert result.overall_score == 80.0
    assert result.matched_required_skills == ["Python", "SQL"]
    assert result.missing_required_skills == ["Docker"]
    assert result.matched_preferred_skills == []

    required = result.signals.required_skills
    assert required.status == "evaluated"
    assert required.matched_weight == 4
    assert required.total_weight == 5
    assert required.score == 0.8
    assert required.configured_weight == 40
    assert required.applied_weight == 100.0
    assert required.contribution == 80.0
    assert [
        (skill.name, skill.weight, skill.matched_as)
        for skill in required.matched_skills
    ] == [("Python", 3, "Python"), ("SQL", 1, "SQL")]
    assert [(skill.name, skill.weight) for skill in required.missing_skills] == [
        ("Docker", 1)
    ]

    assert result.applied_weights == {
        "required_skills": 100.0,
        "relevant_experience": 0.0,
        "preferred_skills": 0.0,
        "education": 0.0,
        "certifications": 0.0,
    }
    for name in SIGNAL_ORDER[1:]:
        signal = getattr(result.signals, name)
        assert signal.status == "not_evaluated"
        assert signal.score is None
        assert signal.contribution is None
        assert signal.applied_weight == 0.0
    assert result.signals.relevant_experience.reason_code == "no_experience_range"
    assert result.signals.preferred_skills.reason_code == "no_preferred_skills"
    assert (
        result.signals.education.reason_code
        == "education_requirement_unavailable"
    )
    assert (
        result.signals.certifications.reason_code
        == "certification_requirement_unavailable"
    )
    notes = " ".join(result.missing_or_insufficient_evidence)
    assert "no structured education requirement" in notes
    assert "no structured certification requirement" in notes


def test_skill_matching_is_case_insensitive_and_deduplicated():
    criteria = JobCriteria(
        required_skills=[
            JobSkillRequirement(name="  Python  ", weight=1),
            JobSkillRequirement(name="python", weight=5),
            JobSkillRequirement(name="Node.js", weight=1),
        ]
    )
    profile = _profile(skills=["PYTHON", " python ", "node.JS"])
    result = _match(criteria, profile)

    assert result.overall_score == 100.0
    assert result.matched_required_skills == ["Python", "Node.js"]
    assert result.missing_required_skills == []
    required = result.signals.required_skills
    assert required.total_weight == 2
    assert required.matched_weight == 2
    assert [skill.matched_as for skill in required.matched_skills] == [
        "PYTHON",
        "node.JS",
    ]


def test_preferred_skill_matching_and_required_overlap_deduplication():
    criteria = JobCriteria(
        required_skills=[JobSkillRequirement(name="Python", weight=1)],
        preferred_skills=[
            JobSkillRequirement(name="Kubernetes", weight=2),
            JobSkillRequirement(name="Docker", weight=1),
            JobSkillRequirement(name="PYTHON", weight=4),
        ],
    )
    result = _match(criteria, _profile(skills=["Python", "Docker"]))

    assert result.matched_required_skills == ["Python"]
    assert result.matched_preferred_skills == ["Docker"]
    preferred = result.signals.preferred_skills
    assert preferred.status == "evaluated"
    assert preferred.total_weight == 3
    assert preferred.matched_weight == 1
    assert preferred.score == 0.3333
    assert preferred.applied_weight == 27.27
    assert preferred.contribution == 9.09
    assert result.signals.required_skills.applied_weight == 72.73
    assert result.overall_score == 81.82


def test_additional_information_is_used_as_skill_evidence():
    criteria = JobCriteria(
        required_skills=[
            JobSkillRequirement(name="Python"),
            JobSkillRequirement(name="FastAPI"),
            JobSkillRequirement(name="AWS"),
            JobSkillRequirement(name="Kubernetes"),
            JobSkillRequirement(name="Docker"),
        ]
    )
    profile = _profile(
        skills=[],
        additional_information={
            "tools": ["Docker"],
            "frameworks": ["FastAPI"],
            "platforms": ["AWS"],
            "languages": ["Python"],
            "other": ["Kubernetes"],
        },
    )
    result = _match(criteria, profile)

    assert result.overall_score == 100.0
    assert result.missing_required_skills == []
    assert result.matched_required_skills == [
        "Python",
        "FastAPI",
        "AWS",
        "Kubernetes",
        "Docker",
    ]
    assert "lists no skills" not in " ".join(
        result.missing_or_insufficient_evidence
    )


def test_experience_below_minimum_uses_month_based_partial_score():
    criteria = JobCriteria(experience_min_years=4)
    profile = _profile(
        skills=[],
        work_experience=[_role("Jan 2020", "Jan 2022")],
    )
    result = _match(criteria, profile, weights=_only("relevant_experience"))

    experience = result.signals.relevant_experience
    assert experience.status == "evaluated"
    assert experience.comparison == "below_minimum"
    assert experience.candidate_experience_years == 2.0
    assert experience.required_min_years == 4
    assert experience.required_max_years is None
    assert experience.score == 0.5
    assert experience.configured_weight == 100
    assert experience.applied_weight == 100.0
    assert experience.contribution == 50.0
    assert result.overall_score == 50.0
    assert "below the required minimum of 4 years" in experience.explanation


def test_experience_meets_minimum_within_range_and_above_maximum():
    profile_three_half = _profile(
        work_experience=[_role("Jan 2020", "Jul 2023")]
    )
    meets = _match(
        JobCriteria(experience_min_years=3),
        profile_three_half,
        weights=_only("relevant_experience"),
    )
    experience = meets.signals.relevant_experience
    assert experience.comparison == "meets_minimum"
    assert experience.candidate_experience_years == 3.5
    assert experience.score == 1.0
    assert meets.overall_score == 100.0

    profile_four = _profile(work_experience=[_role("2020", "2023")])
    within = _match(
        JobCriteria(experience_min_years=2, experience_max_years=4),
        profile_four,
        weights=_only("relevant_experience"),
    )
    experience = within.signals.relevant_experience
    assert experience.comparison == "within_range"
    assert experience.candidate_experience_years == 4.0
    assert experience.score == 1.0

    profile_seven = _profile(work_experience=[_role("2019", "2025")])
    above = _match(
        JobCriteria(experience_min_years=2, experience_max_years=4),
        profile_seven,
        weights=_only("relevant_experience"),
    )
    experience = above.signals.relevant_experience
    assert experience.comparison == "above_maximum"
    assert experience.candidate_experience_years == 7.0
    assert experience.score == 1.0
    assert above.overall_score == 100.0
    assert "not penalized" in experience.explanation


def test_overlapping_roles_are_merged_not_double_counted():
    profile = _profile(
        work_experience=[
            _role("Jan 2020", "Jan 2022"),
            _role("Jan 2021", "Jan 2023"),
        ]
    )
    result = _match(
        JobCriteria(experience_min_years=3),
        profile,
        weights=_only("relevant_experience"),
    )
    experience = result.signals.relevant_experience
    assert experience.status == "evaluated"
    assert experience.candidate_experience_years == 3.0
    assert experience.dated_roles_used == 2
    assert experience.score == 1.0
    assert result.overall_score == 100.0


def test_present_role_uses_explicit_as_of_date_deterministically():
    profile = _profile(work_experience=[_role("Mar 2020", "Present")])
    criteria = JobCriteria(experience_min_years=6)

    first = _match(
        criteria,
        profile,
        weights=_only("relevant_experience"),
        as_of=date(2026, 3, 15),
    )
    second = _match(
        criteria,
        profile,
        weights=_only("relevant_experience"),
        as_of=date(2026, 3, 15),
    )
    experience = first.signals.relevant_experience
    assert first.model_dump_json() == second.model_dump_json()
    assert experience.candidate_experience_years == 6.0
    assert experience.comparison == "meets_minimum"
    assert experience.score == 1.0

    earlier = _match(
        criteria,
        profile,
        weights=_only("relevant_experience"),
        as_of=date(2025, 3, 15),
    )
    earlier_experience = earlier.signals.relevant_experience
    assert earlier_experience.candidate_experience_years == 5.0
    assert earlier_experience.comparison == "below_minimum"
    assert earlier_experience.score == 0.8333
    assert earlier.overall_score == 83.33

    same_month = _match(
        JobCriteria(experience_min_years=1),
        _profile(work_experience=[_role("Mar 2026", "Present")]),
        weights=_only("relevant_experience"),
        as_of=date(2026, 3, 15),
    )
    assert same_month.signals.relevant_experience.candidate_experience_years == 0.08
    assert same_month.signals.relevant_experience.dated_roles_used == 1


@pytest.mark.parametrize(
    ("start", "end", "expected_years"),
    [
        ("2020-01", "2022-01", 2.0),
        ("01/2020", "January 2022", 2.0),
        ("Jan 2020", "Jan 2022", 2.0),
        ("Jan, 2020", "Sept. 2021", 1.67),
        ("2020", "2022", 3.0),
    ],
)
def test_experience_date_format_parsing(start, end, expected_years):
    result = _match(
        JobCriteria(experience_min_years=1),
        _profile(work_experience=[_role(start, end)]),
        weights=_only("relevant_experience"),
    )
    experience = result.signals.relevant_experience
    assert experience.status == "evaluated"
    assert experience.candidate_experience_years == expected_years
    assert experience.dated_roles_used == 1
    assert experience.roles_total == 1
    assert experience.roles_without_usable_dates == 0


def test_unusable_experience_dates_are_not_evaluated_or_penalized():
    criteria = JobCriteria(
        required_skills=[JobSkillRequirement(name="Python")],
        experience_min_years=3,
    )
    profile = _profile(
        skills=["Python"],
        work_experience=[
            _role("not a date", "Present"),
            _role(None, "Present"),
            _role("2030-01", "Present"),
            _role("2023", "2020"),
            _role("2020-13", "2021-01"),
            _role("Jan 2020", None),
        ],
    )
    result = _match(criteria, profile)

    experience = result.signals.relevant_experience
    assert experience.status == "not_evaluated"
    assert experience.reason_code == "experience_dates_unavailable"
    assert experience.score is None
    assert experience.candidate_experience_years is None
    assert experience.roles_total == 6
    assert experience.roles_without_usable_dates == 6
    assert experience.applied_weight == 0.0
    assert experience.contribution is None

    required = result.signals.required_skills
    assert required.status == "evaluated"
    assert required.applied_weight == 100.0
    assert result.overall_score == 100.0
    assert result.applied_weights["relevant_experience"] == 0.0
    notes = " ".join(result.missing_or_insufficient_evidence)
    assert "lacked usable start and end dates" in notes
    assert "not evaluated and its weight was redistributed" in notes


def test_partially_dated_roles_use_available_dates_and_note_exclusions():
    criteria = JobCriteria(
        required_skills=[JobSkillRequirement(name="Python")],
        experience_min_years=3,
    )
    profile = _profile(
        skills=["Python"],
        work_experience=[
            _role("Jan 2020", "Jan 2022"),
            _role(None, "Present"),
        ],
    )
    result = _match(criteria, profile)

    experience = result.signals.relevant_experience
    assert experience.status == "evaluated"
    assert experience.candidate_experience_years == 2.0
    assert experience.dated_roles_used == 1
    assert experience.roles_total == 2
    assert experience.roles_without_usable_dates == 1
    assert experience.comparison == "below_minimum"
    assert experience.score == 0.6667
    assert experience.applied_weight == 42.86
    assert experience.contribution == 28.57
    assert result.signals.required_skills.contribution == 57.14
    assert result.overall_score == 85.71
    assert any(
        "1 of 2 work experience entries" in note
        for note in result.missing_or_insufficient_evidence
    )


def test_no_work_entries_are_scored_as_zero_years_when_minimum_is_set():
    result = _match(
        JobCriteria(experience_min_years=2),
        _profile(skills=[]),
        weights=_only("relevant_experience"),
    )
    experience = result.signals.relevant_experience
    assert experience.status == "evaluated"
    assert experience.candidate_experience_years == 0.0
    assert experience.comparison == "below_minimum"
    assert experience.score == 0.0
    assert experience.contribution == 0.0
    assert result.overall_score == 0.0
    assert result.score_available is True
    assert any(
        "No work experience entries are present" in note
        for note in result.missing_or_insufficient_evidence
    )


def test_experience_without_job_range_is_not_evaluated_and_redistributes():
    criteria = JobCriteria(required_skills=[JobSkillRequirement(name="Python")])
    profile = _profile(
        skills=["Python"],
        work_experience=[_role("Jan 2020", "Jan 2025")],
    )
    result = _match(criteria, profile)

    experience = result.signals.relevant_experience
    assert experience.status == "not_evaluated"
    assert experience.reason_code == "no_experience_range"
    assert experience.candidate_experience_years is None
    assert experience.score is None
    assert experience.configured_weight == 30
    assert experience.applied_weight == 0.0
    assert result.signals.required_skills.applied_weight == 100.0
    assert result.overall_score == 100.0


def test_job_without_any_requirements_cannot_produce_a_score():
    profile = _profile(
        skills=["Python"],
        work_experience=[_role("Jan 2020", "Jan 2025")],
        education=[{"institution": "Example University", "degree": "BSc"}],
        certifications=[{"name": "AWS Certified"}],
    )
    result = _match(JobCriteria(), profile)

    assert result.score_available is False
    assert result.overall_score is None
    assert result.matched_required_skills == []
    assert result.missing_required_skills == []
    assert result.matched_preferred_skills == []
    assert all(value == 0.0 for value in result.applied_weights.values())
    assert result.signals.required_skills.reason_code == "no_required_skills"
    assert result.signals.relevant_experience.reason_code == "no_experience_range"
    assert result.signals.preferred_skills.reason_code == "no_preferred_skills"
    assert (
        result.signals.education.reason_code
        == "education_requirement_unavailable"
    )
    assert (
        result.signals.certifications.reason_code
        == "certification_requirement_unavailable"
    )
    for name in SIGNAL_ORDER:
        signal = getattr(result.signals, name)
        assert signal.status == "not_evaluated"
        assert signal.score is None
        assert signal.contribution is None
        assert signal.applied_weight == 0.0
    notes = " ".join(result.missing_or_insufficient_evidence)
    assert "has no required skills" in notes
    assert "has no preferred skills" in notes
    assert "has no experience range" in notes
    assert "No positive-weight job signal" in notes


def test_job_with_only_experience_requirement_redistributes_all_weight():
    criteria = JobCriteria(experience_min_years=2)
    profile = _profile(work_experience=[_role("2020", "2023")])
    result = _match(criteria, profile)

    assert result.overall_score == 100.0
    assert result.signals.relevant_experience.applied_weight == 100.0
    assert result.signals.required_skills.applied_weight == 0.0
    assert result.signals.required_skills.reason_code == "no_required_skills"
    assert result.signals.preferred_skills.reason_code == "no_preferred_skills"


def test_education_and_certifications_do_not_boost_or_penalize_scores():
    criteria = JobCriteria(required_skills=[JobSkillRequirement(name="Python")])
    work = [_role("2020", "2024")]
    credentials_profile = _profile(
        skills=["Python"],
        work_experience=work,
        education=[
            {
                "institution": "Example University",
                "degree": "Master of Science",
                "field_of_study": "Computer Science",
            }
        ],
        certifications=[{"name": "AWS Certified Solutions Architect"}],
    )
    plain_profile = _profile(skills=["Python"], work_experience=work)

    with_credentials = _match(criteria, credentials_profile)
    without_credentials = _match(criteria, plain_profile)

    assert with_credentials.overall_score == 100.0
    assert without_credentials.overall_score == 100.0
    assert with_credentials.model_dump_json() == without_credentials.model_dump_json()
    for result in (with_credentials, without_credentials):
        assert result.signals.education.status == "not_evaluated"
        assert result.signals.education.configured_weight == 10
        assert result.signals.education.applied_weight == 0.0
        assert result.signals.education.score is None
        assert result.signals.education.contribution is None
        assert result.signals.certifications.status == "not_evaluated"
        assert result.signals.certifications.configured_weight == 5
        assert result.signals.certifications.applied_weight == 0.0
        assert result.signals.certifications.score is None
        assert result.signals.certifications.contribution is None


def test_score_boundaries_zero_and_one_hundred_with_custom_weights():
    criteria = JobCriteria(required_skills=[JobSkillRequirement(name="Python")])
    missing = _match(
        criteria,
        _profile(skills=["Java"]),
        weights=_only("required_skills"),
    )
    assert missing.score_available is True
    assert missing.overall_score == 0.0
    assert missing.matched_required_skills == []
    assert missing.missing_required_skills == ["Python"]
    assert missing.signals.required_skills.score == 0.0
    assert missing.signals.required_skills.applied_weight == 100.0
    assert missing.signals.required_skills.contribution == 0.0

    perfect = _match(
        criteria,
        _profile(skills=["Python"]),
        weights=_only("required_skills"),
    )
    assert perfect.overall_score == 100.0
    assert perfect.signals.required_skills.contribution == 100.0

    custom_weights = MatchWeights(
        required_skills=20,
        relevant_experience=50,
        preferred_skills=30,
        education=0,
        certifications=0,
    )
    custom_criteria = JobCriteria(
        required_skills=[JobSkillRequirement(name="Python")],
        preferred_skills=[JobSkillRequirement(name="Docker")],
        experience_min_years=2,
    )
    custom_profile = _profile(
        skills=["Python", "Docker"],
        work_experience=[_role("Jan 2024", "Jan 2025")],
    )
    custom = _match(custom_criteria, custom_profile, weights=custom_weights)
    assert custom.overall_score == 75.0
    assert custom.applied_weights == {
        "required_skills": 20.0,
        "relevant_experience": 50.0,
        "preferred_skills": 30.0,
        "education": 0.0,
        "certifications": 0.0,
    }
    assert custom.signals.required_skills.contribution == 20.0
    assert custom.signals.relevant_experience.contribution == 25.0
    assert custom.signals.preferred_skills.contribution == 30.0


def test_zero_weight_signal_is_evaluated_but_does_not_affect_overall():
    weights = MatchWeights(
        required_skills=0,
        relevant_experience=0,
        preferred_skills=100,
        education=0,
        certifications=0,
    )
    criteria = JobCriteria(
        required_skills=[JobSkillRequirement(name="Python")],
        preferred_skills=[JobSkillRequirement(name="Docker")],
    )
    both = _match(criteria, _profile(skills=["Python", "Docker"]), weights=weights)
    assert both.signals.required_skills.status == "evaluated"
    assert both.signals.required_skills.score == 1.0
    assert both.signals.required_skills.applied_weight == 0.0
    assert both.signals.required_skills.contribution == 0.0
    assert both.signals.preferred_skills.applied_weight == 100.0
    assert both.overall_score == 100.0
    assert any(
        "required-skills signal has configured weight 0" in note
        for note in both.missing_or_insufficient_evidence
    )

    required_only = _match(
        criteria,
        _profile(skills=["Python"]),
        weights=weights,
    )
    assert required_only.signals.required_skills.score == 1.0
    assert required_only.signals.preferred_skills.score == 0.0
    assert required_only.overall_score == 0.0


def test_non_job_related_profile_content_does_not_change_score():
    criteria = JobCriteria(required_skills=[JobSkillRequirement(name="Python")])
    work = [_role("2020", "2023")]
    rich = ResumeProfile.model_validate(
        {
            "professional_summary": {
                "summary": "Engineer",
                "primary_technical_domain": "Backend",
                "career_highlights": ["Built a platform"],
            },
            "skills": [{"name": "Python"}],
            "work_experience": work,
            "projects": [
                {
                    "name": "Side Project",
                    "description": "A project",
                    "technologies": ["Rust"],
                }
            ],
            "achievements": [{"description": "Won an award"}],
            "additional_information": {"other": ["Public speaking"]},
        }
    )
    minimal = _profile(skills=["Python"], work_experience=work)
    rich_result = _match(criteria, rich)
    minimal_result = _match(criteria, minimal)
    assert rich_result.overall_score == minimal_result.overall_score == 100.0
    assert rich_result.matched_required_skills == ["Python"]
    assert minimal_result.matched_required_skills == ["Python"]
    assert rich_result.signals.required_skills.matched_skills == (
        minimal_result.signals.required_skills.matched_skills
    )


def test_matching_output_is_deterministic_for_identical_inputs():
    criteria = JobCriteria(
        required_skills=[
            JobSkillRequirement(name="SQL", weight=2),
            JobSkillRequirement(name="Python", weight=3),
        ],
        preferred_skills=[
            JobSkillRequirement(name="Docker", weight=2),
            JobSkillRequirement(name="Kubernetes", weight=1),
        ],
        experience_min_years=2,
        experience_max_years=6,
    )
    profile = _profile(
        skills=["python", "SQL", "Docker"],
        work_experience=[
            _role("Jan 2020", "Jan 2022"),
            _role("2022", "Present"),
        ],
        education=[{"institution": "Example University", "degree": "BSc"}],
        certifications=[{"name": "AWS Certified"}],
    )
    first = _match(criteria, profile, as_of=AS_OF)
    second = _match(criteria, profile, as_of=AS_OF)
    assert first.model_dump_json() == second.model_dump_json()
    assert first.overall_score is not None
    assert 0.0 <= first.overall_score <= 100.0
