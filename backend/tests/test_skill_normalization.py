from __future__ import annotations

from datetime import date

import pytest
from pydantic import ValidationError

from app.ai.schemas.resume_profile import ResumeProfile
from app.core.config import Settings
from app.matching import (
    JobCriteria,
    JobSkillRequirement,
    match_profile_to_job,
)
from app.matching.engine import MISSING_EVIDENCE_MESSAGE
from app.matching.skills import (
    DEFAULT_SKILL_NORMALIZER,
    PROSE_AMBIGUOUS_TERMS,
    SkillNormalizer,
    normalize_skill_name,
)

AS_OF = date(2026, 3, 15)


def _profile(skills: list[str]) -> ResumeProfile:
    return ResumeProfile.model_validate(
        {"skills": [{"name": name} for name in skills]}
    )


def test_normalize_skill_name_collapses_whitespace_and_casefolds():
    assert normalize_skill_name("  Node.js\t ") == "node.js"
    assert normalize_skill_name("Machine\n  Learning") == "machine learning"
    assert normalize_skill_name("PYTHON") == normalize_skill_name(" python ")
    assert normalize_skill_name("") == ""


@pytest.mark.parametrize(
    ("alias", "canonical"),
    [
        ("Postgres", "PostgreSQL"),
        ("postgres", "PostgreSQL"),
        ("JS", "JavaScript"),
        ("js", "JavaScript"),
        ("TS", "TypeScript"),
        ("ts", "TypeScript"),
        ("Node", "Node.js"),
        ("NodeJS", "Node.js"),
        ("nodejs", "Node.js"),
        ("ReactJS", "React"),
        ("React.js", "React"),
        ("K8s", "Kubernetes"),
    ],
)
def test_default_aliases_resolve_to_the_same_canonical_key(alias, canonical):
    normalizer = DEFAULT_SKILL_NORMALIZER
    assert normalizer.canonical_key(alias) == normalizer.canonical_key(canonical)
    assert normalizer.canonical_name(alias) == canonical


def test_aliases_match_in_engine_and_preserve_original_names():
    criteria = JobCriteria(
        required_skills=[
            JobSkillRequirement(name="PostgreSQL", weight=2),
            JobSkillRequirement(name="JavaScript", weight=2),
            JobSkillRequirement(name="TypeScript", weight=1),
            JobSkillRequirement(name="Node.js", weight=1),
            JobSkillRequirement(name="React", weight=1),
        ]
    )
    profile = _profile(["postgres", "JS", "ts", "Node", "ReactJS"])
    result = match_profile_to_job(
        criteria=criteria,
        profile=profile,
        as_of=AS_OF,
    )

    assert result.overall_score == 100.0
    assert result.matched_required_skills == [
        "PostgreSQL",
        "JavaScript",
        "TypeScript",
        "Node.js",
        "React",
    ]
    assert result.missing_required_skills == []
    matched = result.signals.required_skills.matched_skills
    assert [(skill.name, skill.matched_as) for skill in matched] == [
        ("PostgreSQL", "postgres"),
        ("JavaScript", "JS"),
        ("TypeScript", "ts"),
        ("Node.js", "Node"),
        ("React", "ReactJS"),
    ]
    assert all(skill.evidence_type == "direct" for skill in matched)
    assert all(skill.evidence[0].matched_text == skill.matched_as for skill in matched)


def test_skill_matching_uses_aliases_without_unsafe_substring_matching():
    criteria = JobCriteria(
        required_skills=[
            JobSkillRequirement(name="Python"),
            JobSkillRequirement(name="Go"),
            JobSkillRequirement(name="React"),
            JobSkillRequirement(name="PostgreSQL"),
        ]
    )
    profile = _profile(["Pythonic", "Py", "MongoDB", "ReactiveX", "Postgre SQL"])
    result = match_profile_to_job(
        criteria=criteria,
        profile=profile,
        as_of=AS_OF,
    )

    assert result.overall_score == 0.0
    assert result.matched_required_skills == []
    assert result.missing_required_skills == [
        "Python",
        "Go",
        "React",
        "PostgreSQL",
    ]
    required = result.signals.required_skills
    assert required.score == 0.0
    assert [skill.missing_evidence for skill in required.missing_skills] == [
        MISSING_EVIDENCE_MESSAGE
    ] * 4
    assert [skill.missing_evidence for skill in required.missing_skills] == [
        required.missing_skills[0].missing_evidence
    ] * 4


def test_skill_normalizer_validates_canonical_names_and_aliases():
    with pytest.raises(ValueError, match="Duplicate canonical skill key"):
        SkillNormalizer({"Python": ("py",), "python": ()})
    with pytest.raises(ValueError, match="Skill alias conflict"):
        SkillNormalizer({"Alpha": ("shared",), "Beta": ("shared",)})
    with pytest.raises(ValueError, match="must not be blank"):
        SkillNormalizer({"   ": ()})
    with pytest.raises(ValueError, match="must not be blank"):
        SkillNormalizer({"Alpha": ("  ",)})


def test_with_extra_aliases_extends_normalizer_without_mutating_defaults():
    extended = SkillNormalizer.with_extra_aliases(
        {"pg": "PostgreSQL", "tf": "Terraform"}
    )
    assert extended.canonical_key("pg") == extended.canonical_key("PostgreSQL")
    assert extended.canonical_name("pg") == "PostgreSQL"
    assert extended.canonical_key("tf") == "terraform"
    assert extended.canonical_name("tf") == "Terraform"
    assert set(extended.terms_for_key("postgresql")) == {
        "postgresql",
        "postgres",
        "pg",
    }
    assert extended.canonical_key("JS") == "javascript"
    assert extended.canonical_key("Terraform") == "terraform"
    assert extended.canonical_name("Terraform") == "Terraform"
    assert extended.terms_for_key("terraform") == ("terraform", "tf")
    assert extended.prose_safe_terms_for_key("terraform") == ("terraform", "tf")
    assert DEFAULT_SKILL_NORMALIZER.canonical_key("pg") == "pg"
    assert DEFAULT_SKILL_NORMALIZER.canonical_key("tf") == "tf"
    untouched = SkillNormalizer.with_extra_aliases()
    assert untouched.canonical_key("Postgres") == "postgresql"

    with pytest.raises(ValueError, match="must not be blank"):
        SkillNormalizer.with_extra_aliases({"pg": "  "})
    with pytest.raises(ValueError, match="must be strings"):
        SkillNormalizer.with_extra_aliases({"pg": 1})  # type: ignore[dict-item]


def test_extra_aliases_reject_conflicts_and_duplicate_normalized_keys():
    same_mapping = SkillNormalizer.with_extra_aliases({"JS": "JavaScript"})
    assert same_mapping.canonical_key("js") == "javascript"

    for aliases, message in (
        ({"js": "TypeScript"}, "Skill alias conflict"),
        ({"JavaScript": "TypeScript"}, "Skill alias conflict"),
        ({"postgres": "MySQL"}, "Skill alias conflict"),
        (
            {"pg": "PostgreSQL", " PG ": "PostgreSQL"},
            "Duplicate skill alias key",
        ),
        (
            {"pg": "PostgreSQL", " pg ": "MySQL"},
            "Duplicate skill alias key",
        ),
        (
            {"tf": "Terraform", "iac": "tf"},
            "must be a canonical skill name, not another alias",
        ),
    ):
        with pytest.raises(ValueError, match=message):
            SkillNormalizer.with_extra_aliases(aliases)

    extended = SkillNormalizer.with_extra_aliases(
        {"tf": "Terraform", "iac": "Terraform"}
    )
    assert extended.terms_for_key("terraform") == ("terraform", "iac", "tf")
    with pytest.raises(ValueError, match="Skill alias conflict"):
        extended._extended_with_aliases({"tf": "OtherSkill"})


def test_custom_canonical_self_term_enables_prose_evidence_matching():
    normalizer = SkillNormalizer.with_extra_aliases({"tf": "Terraform"})
    criteria = JobCriteria(
        required_skills=[JobSkillRequirement(name="Terraform", weight=1)]
    )
    profile = ResumeProfile.model_validate(
        {
            "work_experience": [
                {
                    "company_name": "Acme",
                    "job_title": "Platform Engineer",
                    "responsibilities": [
                        "Operated Terraform modules in production."
                    ],
                }
            ]
        }
    )

    result = match_profile_to_job(
        criteria=criteria,
        profile=profile,
        as_of=AS_OF,
        skill_normalizer=normalizer,
    )

    assert result.overall_score == 100.0
    assert result.missing_required_skills == []
    matched = result.signals.required_skills.matched_skills
    assert len(matched) == 1
    assert matched[0].name == "Terraform"
    assert matched[0].matched_as == "Terraform"
    assert matched[0].evidence_type == "inferred"
    assert matched[0].evidence[0].source == "work_experience"


def test_prose_safe_terms_exclude_ambiguous_short_words():
    assert {"go", "node", "react"} <= PROSE_AMBIGUOUS_TERMS
    assert DEFAULT_SKILL_NORMALIZER.prose_safe_terms_for_key("go") == ("golang",)
    assert DEFAULT_SKILL_NORMALIZER.prose_safe_terms_for_key("node.js") == (
        "node.js",
        "nodejs",
    )
    assert DEFAULT_SKILL_NORMALIZER.prose_safe_terms_for_key("react") == (
        "react.js",
        "reactjs",
    )
    assert DEFAULT_SKILL_NORMALIZER.prose_safe_terms_for_key("javascript") == (
        "javascript",
        "js",
    )


def test_settings_validate_and_strip_match_skill_aliases():
    settings = Settings(
        _env_file=None,
        jwt_secret="unit-test-secret-value-0123456789abcdef",
        match_skill_aliases={" pg ": " PostgreSQL "},
    )
    assert settings.match_skill_aliases == {"pg": "PostgreSQL"}

    for invalid in (
        {"": "PostgreSQL"},
        {"pg": "   "},
        {"pg": 1},
        {"js": "TypeScript"},
        {"JavaScript": "TypeScript"},
        {"pg": "PostgreSQL", " PG ": "PostgreSQL"},
        {"pg": "PostgreSQL", " pg ": "MySQL"},
        {"tf": "Terraform", "iac": "tf"},
    ):
        with pytest.raises(ValidationError):
            Settings(
                _env_file=None,
                jwt_secret="unit-test-secret-value-0123456789abcdef",
                match_skill_aliases=invalid,
            )
