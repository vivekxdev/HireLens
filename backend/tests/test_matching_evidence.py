from __future__ import annotations

from datetime import date

from app.ai.schemas.resume_profile import ResumeProfile
from app.matching import (
    JobCriteria,
    JobSkillRequirement,
    match_profile_to_job,
)
from app.matching.engine import MISSING_EVIDENCE_MESSAGE
from app.matching.evidence import MAX_EVIDENCE_PER_SKILL

AS_OF = date(2026, 3, 15)


def _profile(data: dict) -> ResumeProfile:
    return ResumeProfile.model_validate(data)


def _match(criteria: JobCriteria, profile: ResumeProfile):
    return match_profile_to_job(
        criteria=criteria,
        profile=profile,
        as_of=AS_OF,
    )


def _required(*names: str) -> JobCriteria:
    return JobCriteria(
        required_skills=[JobSkillRequirement(name=name) for name in names]
    )


def _matched_by_name(result) -> dict:
    return {
        skill.name: skill for skill in result.signals.required_skills.matched_skills
    }


def test_evidence_is_collected_from_all_supported_resume_sources():
    criteria = _required(
        "Python",
        "Docker",
        "FastAPI",
        "Kubernetes",
        "PostgreSQL",
        "React",
        "Redis",
        "Go",
    )
    profile = _profile(
        {
            "skills": [{"name": "Python"}],
            "additional_information": {
                "tools": ["Docker"],
                "frameworks": ["FastAPI"],
            },
            "work_experience": [
                {
                    "company_name": "Acme",
                    "job_title": "Backend Engineer",
                    "technologies": ["Kubernetes"],
                    "responsibilities": ["Migrated Postgres clusters"],
                }
            ],
            "projects": [
                {
                    "name": "Dashboard",
                    "description": "Built ReactJS interfaces",
                    "technologies": ["Redis"],
                    "contributions": ["Added Golang services"],
                }
            ],
        }
    )
    result = _match(criteria, profile)

    assert result.overall_score == 100.0
    assert result.missing_required_skills == []
    matched = _matched_by_name(result)

    expected_primary = {
        "Python": (
            "direct",
            "skills",
            "skills[0]",
            "Python",
            None,
        ),
        "Docker": (
            "direct",
            "additional_information",
            "additional_information.tools[0]",
            "Docker",
            None,
        ),
        "FastAPI": (
            "direct",
            "additional_information",
            "additional_information.frameworks[0]",
            "FastAPI",
            None,
        ),
        "Kubernetes": (
            "inferred",
            "work_experience",
            "work_experience[0].technologies[0]",
            "Kubernetes",
            "Backend Engineer at Acme",
        ),
        "PostgreSQL": (
            "inferred",
            "work_experience",
            "work_experience[0].responsibilities[0]",
            "Postgres",
            "Backend Engineer at Acme",
        ),
        "React": (
            "inferred",
            "projects",
            "projects[0].description",
            "ReactJS",
            "Dashboard",
        ),
        "Redis": (
            "inferred",
            "projects",
            "projects[0].technologies[0]",
            "Redis",
            "Dashboard",
        ),
        "Go": (
            "inferred",
            "projects",
            "projects[0].contributions[0]",
            "Golang",
            "Dashboard",
        ),
    }
    for name, expected in expected_primary.items():
        primary = matched[name].evidence[0]
        actual = (
            primary.evidence_type,
            primary.source,
            primary.location,
            primary.matched_text,
            primary.context,
        )
        assert actual == expected, name
        assert matched[name].matched_as == expected[3]
        assert matched[name].evidence_type == expected[0]

    assert result.required_skill_coverage == 1.0
    assert result.evidence_completeness == 0.6875


def test_direct_evidence_outranks_inferred_and_inferred_matches_are_flagged():
    criteria = _required("PostgreSQL", "TypeScript")
    profile = _profile(
        {
            "skills": [{"name": "PostgreSQL"}],
            "work_experience": [
                {
                    "company_name": "Acme",
                    "job_title": "Engineer",
                    "responsibilities": ["Used Postgres and TypeScript"],
                }
            ],
        }
    )
    result = _match(criteria, profile)
    matched = _matched_by_name(result)

    postgres = matched["PostgreSQL"]
    assert postgres.evidence_type == "direct"
    assert postgres.matched_as == "PostgreSQL"
    assert [item.evidence_type for item in postgres.evidence] == [
        "direct",
        "inferred",
    ]
    assert [item.matched_text for item in postgres.evidence] == [
        "PostgreSQL",
        "Postgres",
    ]

    typescript = matched["TypeScript"]
    assert typescript.evidence_type == "inferred"
    assert typescript.matched_as == "TypeScript"
    assert [item.source for item in typescript.evidence] == ["work_experience"]

    assert result.evidence_completeness == 0.75
    notes = " ".join(result.missing_or_insufficient_evidence)
    assert (
        "Matched using inferred evidence from work experience or project text "
        "rather than a direct skills listing: TypeScript."
    ) in notes
    assert "PostgreSQL." not in notes
    assert any(
        "Matched using inferred evidence" in note for note in result.missing_or_insufficient_evidence
    )


def test_prose_matching_avoids_dotted_suffix_and_ambiguous_word_false_positives():
    criteria = _required("JavaScript", "TypeScript", "Go", "React")
    profile = _profile(
        {
            "work_experience": [
                {
                    "company_name": "Acme",
                    "job_title": "Engineer",
                    "responsibilities": [
                        "Wrote app.ts scripts for reactive systems",
                        "Good communication",
                    ],
                }
            ],
            "projects": [
                {
                    "name": "Node.js and React.js dashboards",
                    "description": "Built Node.js apps with app.ts",
                    "technologies": ["Node.js", "React.js"],
                }
            ],
        }
    )
    result = _match(criteria, profile)

    assert result.matched_required_skills == ["React"]
    assert result.missing_required_skills == [
        "JavaScript",
        "TypeScript",
        "Go",
    ]
    matched_react = _matched_by_name(result)["React"]
    assert matched_react.evidence_type == "inferred"
    assert matched_react.matched_as in {"React.js", "ReactJS"}

    nodejs = _match(_required("Node.js"), profile)
    assert nodejs.matched_required_skills == ["Node.js"]
    assert nodejs.missing_required_skills == []
    assert nodejs.overall_score == 100.0

    dotted = _profile({"skills": [{"name": "Node.js"}, {"name": "React.js"}]})
    javascript_from_dotted = _match(_required("JavaScript"), dotted)
    assert javascript_from_dotted.matched_required_skills == []
    assert javascript_from_dotted.missing_required_skills == ["JavaScript"]


def test_evidence_is_deduplicated_capped_and_deterministic():
    criteria = _required("Python")
    profile = _profile(
        {
            "skills": [{"name": "Python"}],
            "additional_information": {"tools": ["Python"]},
            "work_experience": [
                {
                    "company_name": f"Company {index}",
                    "job_title": "Engineer",
                    "technologies": ["Python"],
                    "responsibilities": ["Built Python services"],
                    "achievements": ["Automated Python workflows"],
                }
                for index in range(4)
            ],
            "projects": [
                {
                    "name": f"Project {index}",
                    "description": "Uses Python",
                    "technologies": ["Python"],
                }
                for index in range(3)
            ],
        }
    )
    first = _match(criteria, profile)
    second = _match(criteria, profile)

    assert first.model_dump_json() == second.model_dump_json()
    evidence = first.signals.required_skills.matched_skills[0].evidence
    assert len(evidence) == MAX_EVIDENCE_PER_SKILL == 5
    assert [item.evidence_type for item in evidence] == [
        "direct",
        "direct",
        "inferred",
        "inferred",
        "inferred",
    ]
    assert evidence[0].source == "skills"
    assert evidence[1].source == "additional_information"
    locations = [item.location for item in evidence]
    assert len(set(locations)) == len(locations)
    assert all(item.matched_text == "Python" for item in evidence)


def test_evidence_completeness_and_required_skill_coverage_are_weighted():
    criteria = JobCriteria(
        required_skills=[
            JobSkillRequirement(name="Python", weight=3),
            JobSkillRequirement(name="SQL", weight=1),
        ],
        preferred_skills=[
            JobSkillRequirement(name="Docker", weight=2),
            JobSkillRequirement(name="Redis", weight=3),
        ],
    )
    profile = _profile(
        {
            "skills": [{"name": "Python"}, {"name": "Docker"}],
            "projects": [
                {
                    "name": "Cache",
                    "description": "Caches data with Redis",
                }
            ],
        }
    )
    result = _match(criteria, profile)

    assert result.matched_required_skills == ["Python"]
    assert result.missing_required_skills == ["SQL"]
    assert result.matched_preferred_skills == ["Docker", "Redis"]
    assert result.required_skill_coverage == 0.75
    assert result.signals.required_skills.matched_weight == 3
    assert result.signals.required_skills.total_weight == 4
    preferred = result.signals.preferred_skills
    assert preferred.status == "evaluated"
    assert preferred.score == 1.0
    assert preferred.matched_weight == 5
    assert preferred.total_weight == 5
    assert result.evidence_completeness == 0.7222
    assert result.overall_score == 81.82
    notes = " ".join(result.missing_or_insufficient_evidence)
    assert "No evidence found for required skills: SQL." in notes
    assert "inferred evidence" in notes
    assert "Redis" in notes


def test_missing_skill_reports_traceable_missing_evidence_message():
    result = _match(_required("Python"), _profile({}))

    required = result.signals.required_skills
    assert result.missing_required_skills == ["Python"]
    assert required.missing_skills[0].missing_evidence == MISSING_EVIDENCE_MESSAGE
    assert any(
        "No evidence found for required skills: Python."
        in note
        for note in result.missing_or_insufficient_evidence
    )
    assert any(
        "lists no skills" in note
        for note in result.missing_or_insufficient_evidence
    )
