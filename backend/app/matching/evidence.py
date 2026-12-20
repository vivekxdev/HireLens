from __future__ import annotations

import re
from collections.abc import Iterable
from typing import Literal

from pydantic import BaseModel

from app.ai.schemas.resume_profile import ResumeProfile
from app.matching.skills import SkillNormalizer

EvidenceType = Literal["direct", "inferred"]
EvidenceSource = Literal[
    "skills",
    "additional_information",
    "work_experience",
    "projects",
]

MAX_EVIDENCE_PER_SKILL = 5

_ADDITIONAL_INFO_GROUPS: tuple[str, ...] = (
    "tools",
    "frameworks",
    "platforms",
    "languages",
    "other",
)


class SkillEvidence(BaseModel):
    evidence_type: EvidenceType
    source: EvidenceSource
    location: str
    matched_text: str
    context: str | None = None


def _term_pattern(term: str) -> str:
    body = r"\s+".join(re.escape(part) for part in term.split())
    prefix = r"(?<![A-Za-z0-9_.])"
    last = term[-1]
    if last.isalnum() or last == "_":
        suffix = r"(?![A-Za-z0-9_])"
    else:
        suffix = r"(?![+#])"
    return f"{prefix}{body}{suffix}"


def _role_context(job_title: str | None, company_name: str | None) -> str | None:
    parts = [
        part.strip()
        for part in (job_title, company_name)
        if part is not None and part.strip()
    ]
    if not parts:
        return None
    return " at ".join(parts)


class SkillEvidenceIndex:
    """Collects direct and inferred evidence for skill keys of interest.

    Direct evidence comes from explicitly listed candidate skills and from the
    ``additional_information`` groups. Inferred evidence comes from work
    experience and project entries: structured ``technologies`` lists are
    matched by canonical key, while free text (titles, responsibilities,
    descriptions, contributions, achievements, project names) is searched with
    word-boundary patterns built from prose-safe alias terms. At most
    ``MAX_EVIDENCE_PER_SKILL`` entries are kept per key, direct evidence first.
    """

    def __init__(
        self,
        profile: ResumeProfile,
        *,
        normalizer: SkillNormalizer,
        keys_of_interest: Iterable[str],
    ) -> None:
        self._normalizer = normalizer
        self._keys: tuple[str, ...] = tuple(
            dict.fromkeys(key for key in keys_of_interest if key)
        )
        self._evidence: dict[str, list[SkillEvidence]] = {
            key: [] for key in self._keys
        }
        self._seen: dict[str, set[tuple[str, str]]] = {
            key: set() for key in self._keys
        }
        self._patterns: dict[str, re.Pattern[str] | None] = {}
        self._scan(profile)

    @property
    def has_inferred_evidence(self) -> bool:
        return any(
            item.evidence_type == "inferred"
            for bucket in self._evidence.values()
            for item in bucket
        )

    def evidence_for(self, key: str) -> list[SkillEvidence]:
        return list(self._evidence.get(key, ()))

    def _remaining(self, key: str) -> bool:
        return len(self._evidence[key]) < MAX_EVIDENCE_PER_SKILL

    def _add(self, key: str, evidence: SkillEvidence) -> None:
        bucket = self._evidence.get(key)
        if bucket is None or len(bucket) >= MAX_EVIDENCE_PER_SKILL:
            return
        marker = (evidence.source, evidence.location)
        seen = self._seen[key]
        if marker in seen:
            return
        seen.add(marker)
        bucket.append(evidence)

    def _prose_pattern(self, key: str) -> re.Pattern[str] | None:
        if key not in self._patterns:
            terms = self._normalizer.prose_safe_terms_for_key(key)
            if not terms:
                self._patterns[key] = None
            else:
                self._patterns[key] = re.compile(
                    "|".join(_term_pattern(term) for term in terms),
                    re.IGNORECASE,
                )
        return self._patterns[key]

    def _scan_structured_entry(
        self,
        text: str | None,
        *,
        evidence_type: EvidenceType,
        source: EvidenceSource,
        location: str,
        context: str | None = None,
    ) -> None:
        if not text:
            return
        matched_text = text.strip()
        if not matched_text:
            return
        key = self._normalizer.canonical_key(matched_text)
        if key not in self._evidence:
            return
        self._add(
            key,
            SkillEvidence(
                evidence_type=evidence_type,
                source=source,
                location=location,
                matched_text=matched_text,
                context=context,
            ),
        )

    def _scan_prose(
        self,
        text: str | None,
        *,
        source: EvidenceSource,
        location: str,
        context: str | None = None,
    ) -> None:
        if not text or not text.strip():
            return
        marker = (source, location)
        for key in self._keys:
            if not self._remaining(key) or marker in self._seen[key]:
                continue
            pattern = self._prose_pattern(key)
            if pattern is None:
                continue
            match = pattern.search(text)
            if match is None:
                continue
            self._add(
                key,
                SkillEvidence(
                    evidence_type="inferred",
                    source=source,
                    location=location,
                    matched_text=match.group(0),
                    context=context,
                ),
            )

    def _scan(self, profile: ResumeProfile) -> None:
        for index, skill in enumerate(profile.skills):
            self._scan_structured_entry(
                skill.name,
                evidence_type="direct",
                source="skills",
                location=f"skills[{index}]",
            )

        info = profile.additional_information
        for group in _ADDITIONAL_INFO_GROUPS:
            for index, entry in enumerate(getattr(info, group)):
                self._scan_structured_entry(
                    entry,
                    evidence_type="direct",
                    source="additional_information",
                    location=f"additional_information.{group}[{index}]",
                )

        for index, role in enumerate(profile.work_experience):
            context = _role_context(role.job_title, role.company_name)
            for tech_index, technology in enumerate(role.technologies):
                self._scan_structured_entry(
                    technology,
                    evidence_type="inferred",
                    source="work_experience",
                    location=(
                        f"work_experience[{index}].technologies[{tech_index}]"
                    ),
                    context=context,
                )
            self._scan_prose(
                role.job_title,
                source="work_experience",
                location=f"work_experience[{index}].job_title",
                context=context,
            )
            for item_index, item in enumerate(role.responsibilities):
                self._scan_prose(
                    item,
                    source="work_experience",
                    location=(
                        f"work_experience[{index}].responsibilities[{item_index}]"
                    ),
                    context=context,
                )
            for item_index, item in enumerate(role.achievements):
                self._scan_prose(
                    item,
                    source="work_experience",
                    location=(
                        f"work_experience[{index}].achievements[{item_index}]"
                    ),
                    context=context,
                )

        for index, project in enumerate(profile.projects):
            context = project.name
            for tech_index, technology in enumerate(project.technologies):
                self._scan_structured_entry(
                    technology,
                    evidence_type="inferred",
                    source="projects",
                    location=f"projects[{index}].technologies[{tech_index}]",
                    context=context,
                )
            self._scan_prose(
                project.name,
                source="projects",
                location=f"projects[{index}].name",
                context=context,
            )
            self._scan_prose(
                project.description,
                source="projects",
                location=f"projects[{index}].description",
                context=context,
            )
            for item_index, item in enumerate(project.contributions):
                self._scan_prose(
                    item,
                    source="projects",
                    location=(
                        f"projects[{index}].contributions[{item_index}]"
                    ),
                    context=context,
                )
            for item_index, item in enumerate(project.achievements):
                self._scan_prose(
                    item,
                    source="projects",
                    location=f"projects[{index}].achievements[{item_index}]",
                    context=context,
                )
