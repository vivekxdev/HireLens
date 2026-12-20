from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.matching.credentials import EducationLevel

if TYPE_CHECKING:
    from app.models import Job

JobStatus = Literal["open", "closed"]
EmploymentType = Literal[
    "full_time",
    "part_time",
    "contract",
    "internship",
    "temporary",
]

CertificationName = Annotated[str, Field(min_length=1, max_length=150)]
MAX_REQUIRED_CERTIFICATIONS = 50


def _clean_required_text(value: object, label: str) -> object:
    if value is None:
        raise ValueError(f"{label} cannot be null")
    if isinstance(value, str):
        stripped = value.strip()
        if not stripped:
            raise ValueError(f"{label} must not be blank")
        return stripped
    return value


def _clean_optional_text(value: object) -> object:
    if value is None:
        return None
    if isinstance(value, str):
        stripped = value.strip()
        return stripped or None
    return value


def _clean_certification_list(value: object) -> object:
    if value is None:
        raise ValueError(
            "Certification list cannot be null; use [] to clear the list"
        )
    if not isinstance(value, list):
        return value
    cleaned: list[object] = []
    seen: set[str] = set()
    for item in value:
        if not isinstance(item, str):
            cleaned.append(item)
            continue
        stripped = item.strip()
        if not stripped:
            raise ValueError("Certification names must not be blank")
        key = " ".join(stripped.split()).casefold()
        if key in seen:
            raise ValueError(f"Duplicate certification name: {stripped}")
        seen.add(key)
        cleaned.append(stripped)
    return cleaned


def _validate_experience_range(
    experience_min: int | None,
    experience_max: int | None,
) -> None:
    if (
        experience_min is not None
        and experience_max is not None
        and experience_max < experience_min
    ):
        raise ValueError(
            "experience_max must be greater than or equal to experience_min"
        )


class JobSkillInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=100)
    category: str | None = Field(default=None, max_length=100)
    weight: int = Field(default=1, ge=1)

    @field_validator("name", mode="before")
    @classmethod
    def _clean_name(cls, value: object) -> object:
        return _clean_required_text(value, "Skill name")

    @field_validator("category", mode="before")
    @classmethod
    def _clean_category(cls, value: object) -> object:
        return _clean_optional_text(value)


def _validate_unique_skills(skills: list[JobSkillInput]) -> None:
    seen: set[str] = set()
    for skill in skills:
        key = skill.name.casefold()
        if key in seen:
            raise ValueError(f"Duplicate skill name: {skill.name}")
        seen.add(key)


class JobCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=200)
    description: str = Field(min_length=1)
    department: str | None = Field(default=None, max_length=100)
    location: str | None = Field(default=None, max_length=150)
    employment_type: EmploymentType | None = None
    experience_min: int | None = Field(default=None, ge=0)
    experience_max: int | None = Field(default=None, ge=0)
    education_min_level: EducationLevel | None = None
    required_certifications: list[CertificationName] = Field(
        default_factory=list, max_length=MAX_REQUIRED_CERTIFICATIONS
    )
    status: JobStatus = "open"
    required_skills: list[JobSkillInput] = Field(default_factory=list)
    preferred_skills: list[JobSkillInput] = Field(default_factory=list)

    @field_validator("title", mode="before")
    @classmethod
    def _clean_title(cls, value: object) -> object:
        return _clean_required_text(value, "Job title")

    @field_validator("required_certifications", mode="before")
    @classmethod
    def _clean_required_certifications(cls, value: object) -> object:
        return _clean_certification_list(value)

    @field_validator("description", mode="before")
    @classmethod
    def _clean_description(cls, value: object) -> object:
        return _clean_required_text(value, "Job description")

    @field_validator("department", mode="before")
    @classmethod
    def _clean_department(cls, value: object) -> object:
        return _clean_optional_text(value)

    @field_validator("location", mode="before")
    @classmethod
    def _clean_location(cls, value: object) -> object:
        return _clean_optional_text(value)

    @model_validator(mode="after")
    def _validate_job(self) -> JobCreate:
        _validate_experience_range(self.experience_min, self.experience_max)
        _validate_unique_skills([*self.required_skills, *self.preferred_skills])
        return self


class JobUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, max_length=200)
    description: str | None = Field(default=None)
    department: str | None = Field(default=None, max_length=100)
    location: str | None = Field(default=None, max_length=150)
    employment_type: EmploymentType | None = None
    experience_min: int | None = Field(default=None, ge=0)
    experience_max: int | None = Field(default=None, ge=0)
    education_min_level: EducationLevel | None = None
    required_certifications: list[CertificationName] | None = Field(
        default=None, max_length=MAX_REQUIRED_CERTIFICATIONS
    )
    status: JobStatus | None = None
    required_skills: list[JobSkillInput] | None = None
    preferred_skills: list[JobSkillInput] | None = None

    @field_validator("required_certifications", mode="before")
    @classmethod
    def _clean_required_certifications(cls, value: object) -> object:
        return _clean_certification_list(value)

    @field_validator("title", mode="before")
    @classmethod
    def _clean_title(cls, value: object) -> object:
        return _clean_required_text(value, "Job title")

    @field_validator("description", mode="before")
    @classmethod
    def _clean_description(cls, value: object) -> object:
        return _clean_required_text(value, "Job description")

    @field_validator("department", mode="before")
    @classmethod
    def _clean_department(cls, value: object) -> object:
        return _clean_optional_text(value)

    @field_validator("location", mode="before")
    @classmethod
    def _clean_location(cls, value: object) -> object:
        return _clean_optional_text(value)

    @field_validator("status", mode="before")
    @classmethod
    def _clean_status(cls, value: object) -> object:
        if value is None:
            raise ValueError("Job status cannot be null")
        if isinstance(value, str):
            return value.strip()
        return value

    @field_validator("required_skills", "preferred_skills", mode="before")
    @classmethod
    def _reject_null_skill_lists(cls, value: object) -> object:
        if value is None:
            raise ValueError(
                "Skill lists cannot be null; use [] to clear the list"
            )
        return value

    @model_validator(mode="after")
    def _validate_update(self) -> JobUpdate:
        if not self.model_fields_set:
            raise ValueError("At least one field must be provided for update")
        _validate_experience_range(self.experience_min, self.experience_max)
        _validate_unique_skills(
            [*(self.required_skills or []), *(self.preferred_skills or [])]
        )
        return self


class JobSkillRead(BaseModel):
    name: str
    category: str | None = None
    weight: int


class JobRead(BaseModel):
    id: uuid.UUID
    org_id: uuid.UUID
    created_by_user_id: uuid.UUID | None
    title: str
    description: str
    department: str | None
    location: str | None
    employment_type: EmploymentType | None
    experience_min: int | None
    experience_max: int | None
    education_min_level: EducationLevel | None
    required_certifications: list[str]
    status: JobStatus
    is_anonymized: bool
    required_skills: list[JobSkillRead]
    preferred_skills: list[JobSkillRead]
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_job(cls, job: Job) -> JobRead:
        requirements = sorted(
            job.requirements,
            key=lambda requirement: (
                requirement.skill.casefold(),
                requirement.skill,
                str(requirement.id),
            ),
        )
        return cls(
            id=job.id,
            org_id=job.org_id,
            created_by_user_id=job.created_by_user_id,
            title=job.title,
            description=job.description,
            department=job.department,
            location=job.location,
            employment_type=job.employment_type,
            experience_min=job.experience_min,
            experience_max=job.experience_max,
            education_min_level=job.education_min_level,
            required_certifications=list(job.required_certifications or []),
            status=job.status,
            is_anonymized=job.is_anonymized,
            required_skills=[
                JobSkillRead(
                    name=requirement.skill,
                    category=requirement.category,
                    weight=requirement.weight,
                )
                for requirement in requirements
                if requirement.requirement_type == "must_have"
            ],
            preferred_skills=[
                JobSkillRead(
                    name=requirement.skill,
                    category=requirement.category,
                    weight=requirement.weight,
                )
                for requirement in requirements
                if requirement.requirement_type == "nice_to_have"
            ],
            created_at=job.created_at,
            updated_at=job.updated_at,
        )


class JobListResponse(BaseModel):
    items: list[JobRead]
    total: int
    page: int
    page_size: int
    total_pages: int
    has_next: bool
    has_previous: bool
