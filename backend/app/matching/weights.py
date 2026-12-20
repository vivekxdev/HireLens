from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

SignalName = Literal[
    "required_skills",
    "relevant_experience",
    "preferred_skills",
    "education",
    "certifications",
]

SIGNAL_ORDER: tuple[SignalName, ...] = (
    "required_skills",
    "relevant_experience",
    "preferred_skills",
    "education",
    "certifications",
)

DEFAULT_WEIGHTS: dict[SignalName, int] = {
    "required_skills": 40,
    "relevant_experience": 30,
    "preferred_skills": 15,
    "education": 10,
    "certifications": 5,
}


class MatchWeights(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    required_skills: int = Field(
        default=DEFAULT_WEIGHTS["required_skills"], ge=0, le=100
    )
    relevant_experience: int = Field(
        default=DEFAULT_WEIGHTS["relevant_experience"], ge=0, le=100
    )
    preferred_skills: int = Field(
        default=DEFAULT_WEIGHTS["preferred_skills"], ge=0, le=100
    )
    education: int = Field(default=DEFAULT_WEIGHTS["education"], ge=0, le=100)
    certifications: int = Field(
        default=DEFAULT_WEIGHTS["certifications"], ge=0, le=100
    )

    @model_validator(mode="after")
    def _validate_total(self) -> MatchWeights:
        total = sum(self.as_dict().values())
        if total != 100:
            raise ValueError(f"Match weights must sum to 100; got {total}")
        return self

    def as_dict(self) -> dict[str, int]:
        return {name: getattr(self, name) for name in SIGNAL_ORDER}
