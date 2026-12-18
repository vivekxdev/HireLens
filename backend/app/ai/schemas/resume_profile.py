from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field


def _strip_optional(value: object) -> object:
    if isinstance(value, str):
        cleaned = value.strip()
        return cleaned or None
    return value


def _strip_required(value: object) -> object:
    if isinstance(value, str):
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Required text fields must not be blank")
        return cleaned
    return value


def _clean_string_list(value: object) -> object:
    if isinstance(value, list):
        cleaned: list[object] = []
        for item in value:
            if isinstance(item, str):
                normalized = item.strip()
                if normalized:
                    cleaned.append(normalized)
            else:
                cleaned.append(item)
        return cleaned
    return value


OptionalText = Annotated[str | None, BeforeValidator(_strip_optional)]
RequiredText = Annotated[str, BeforeValidator(_strip_required)]
StringList = Annotated[list[str], BeforeValidator(_clean_string_list)]


class _AIModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ProfessionalSummary(_AIModel):
    summary: OptionalText = Field(
        default=None,
        description=(
            "Factual professional summary supported by the resume. Null when the "
            "resume does not contain enough information. Never invent or embellish."
        ),
    )
    primary_technical_domain: OptionalText = Field(
        default=None,
        description=(
            "Primary technical domain only when clearly supported by stated roles, "
            "skills, or experience; otherwise null."
        ),
    )
    career_highlights: StringList = Field(
        default_factory=list,
        description="Concise highlights explicitly supported by the resume.",
    )
    evidence: StringList = Field(
        default_factory=list,
        description="Short exact snippets from the resume supporting the summary.",
    )


class Skill(_AIModel):
    name: RequiredText = Field(
        description="Skill name exactly as stated or minimally normalized from the resume."
    )
    category: OptionalText = Field(
        default=None,
        description="e.g. programming language, framework, database, cloud, tool, soft skill.",
    )
    evidence: OptionalText = Field(
        default=None,
        description="Short exact snippet from the resume that mentions this skill.",
    )
    proficiency: OptionalText = Field(
        default=None,
        description=(
            "Only when proficiency is explicitly stated in the resume (for example "
            "'expert' or 'advanced'); otherwise null."
        ),
    )


class WorkExperience(_AIModel):
    company_name: OptionalText = Field(default=None)
    job_title: OptionalText = Field(default=None)
    employment_type: OptionalText = Field(
        default=None,
        description="Only when explicitly mentioned in the resume; otherwise null.",
    )
    start_date: OptionalText = Field(
        default=None,
        description="Date exactly as written in the resume; do not normalize or infer.",
    )
    end_date: OptionalText = Field(
        default=None,
        description="Date or 'Present' exactly as written; do not normalize or infer.",
    )
    responsibilities: StringList = Field(default_factory=list)
    achievements: StringList = Field(default_factory=list)
    technologies: StringList = Field(default_factory=list)
    evidence: StringList = Field(
        default_factory=list,
        description="Short exact snippets supporting this role.",
    )


class Education(_AIModel):
    institution: OptionalText = Field(default=None)
    degree: OptionalText = Field(default=None)
    field_of_study: OptionalText = Field(default=None)
    graduation_year: OptionalText = Field(
        default=None,
        description="Graduation year exactly as written; do not infer.",
    )
    relevant_information: StringList = Field(default_factory=list)
    evidence: StringList = Field(default_factory=list)


class Project(_AIModel):
    name: OptionalText = Field(default=None)
    description: OptionalText = Field(default=None)
    technologies: StringList = Field(default_factory=list)
    contributions: StringList = Field(default_factory=list)
    achievements: StringList = Field(default_factory=list)
    evidence: StringList = Field(default_factory=list)


class Certification(_AIModel):
    name: OptionalText = Field(default=None)
    issuer: OptionalText = Field(default=None)
    issue_date: OptionalText = Field(
        default=None,
        description="Issue date exactly as written when available; otherwise null.",
    )
    evidence: StringList = Field(default_factory=list)


class Achievement(_AIModel):
    description: RequiredText = Field(
        description="Professional achievement, award, or measurable result explicitly stated."
    )
    achievement_type: Literal[
        "professional_achievement",
        "award",
        "measurable_result",
        "other",
    ] | None = Field(
        default=None,
        description="Classification based only on what the resume states.",
    )
    evidence: StringList = Field(default_factory=list)


class AdditionalProfessionalInformation(_AIModel):
    tools: StringList = Field(default_factory=list)
    frameworks: StringList = Field(default_factory=list)
    platforms: StringList = Field(default_factory=list)
    languages: StringList = Field(
        default_factory=list,
        description=(
            "Programming or spoken languages used professionally only when explicitly "
            "relevant in the resume; never infer native language."
        ),
    )
    other: StringList = Field(default_factory=list)


class ResumeProfile(_AIModel):
    professional_summary: ProfessionalSummary = Field(
        default_factory=ProfessionalSummary
    )
    skills: list[Skill] = Field(default_factory=list)
    work_experience: list[WorkExperience] = Field(default_factory=list)
    education: list[Education] = Field(default_factory=list)
    projects: list[Project] = Field(default_factory=list)
    certifications: list[Certification] = Field(default_factory=list)
    achievements: list[Achievement] = Field(default_factory=list)
    additional_information: AdditionalProfessionalInformation = Field(
        default_factory=AdditionalProfessionalInformation
    )
