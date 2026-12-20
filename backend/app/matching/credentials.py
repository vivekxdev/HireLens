from __future__ import annotations

import re
from collections.abc import Iterable
from typing import Literal

from app.ai.schemas.resume_profile import ResumeProfile

EducationLevel = Literal[
    "high_school",
    "associate",
    "bachelor",
    "master",
    "doctorate",
]

EDUCATION_LEVELS: tuple[EducationLevel, ...] = (
    "high_school",
    "associate",
    "bachelor",
    "master",
    "doctorate",
)

EDUCATION_LEVEL_RANK: dict[EducationLevel, int] = {
    level: rank for rank, level in enumerate(EDUCATION_LEVELS, start=1)
}

_EDUCATION_KEYWORDS: dict[EducationLevel, tuple[str, ...]] = {
    "doctorate": (
        "doctorate",
        "doctoral",
        "doctor of philosophy",
        "doctor of medicine",
    ),
    "master": ("master", "masters"),
    "bachelor": ("bachelor", "bachelors"),
    "associate": ("associate", "associates"),
    "high_school": (
        "high school",
        "highschool",
        "secondary school",
        "secondary education",
        "12th grade",
        "12th",
    ),
}

_EDUCATION_ABBREVIATIONS: dict[EducationLevel, tuple[str, ...]] = {
    "doctorate": ("phd", "dphil", "edd", "dsc", "psyd", "dba"),
    "master": ("msc", "mba", "mtech", "meng", "mph", "mfa", "mpa", "msw", "mphil"),
    "bachelor": ("bsc", "btech", "beng", "bba", "bca", "bcom"),
    "associate": ("aas",),
    "high_school": ("ged", "hsc", "ssc"),
}

_EDUCATION_UPPERCASE_ABBREVIATIONS: dict[EducationLevel, tuple[str, ...]] = {
    "doctorate": ("MD",),
    "master": ("MS", "MA", "ME"),
    "bachelor": ("BS", "BA", "BE"),
    "associate": ("AS", "AA"),
    "high_school": (),
}

_HYPHEN_RE = re.compile(r"[\u2010-\u2015\u2212-]")
_NON_WORD_RE = re.compile(r"[\W_]+", re.UNICODE)


def _word_pattern(keyword: str) -> re.Pattern[str]:
    words = keyword.split()
    body = r"\s+".join(re.escape(word) for word in words)
    return re.compile(rf"(?<![a-z0-9]){body}(?![a-z0-9])")


def _abbreviation_pattern(abbreviation: str) -> re.Pattern[str]:
    body = r"\.?\s*".join(re.escape(char) for char in abbreviation)
    return re.compile(rf"(?<![a-z0-9]){body}\.?(?![a-z0-9])")


def _uppercase_abbreviation_pattern(abbreviation: str) -> re.Pattern[str]:
    body = r"\.?\s*".join(re.escape(char) for char in abbreviation)
    return re.compile(rf"(?<![A-Za-z]){body}\.?(?![A-Za-z])")


def _build_patterns() -> tuple[
    dict[EducationLevel, tuple[re.Pattern[str], ...]],
    dict[EducationLevel, tuple[re.Pattern[str], ...]],
]:
    folded_patterns: dict[EducationLevel, tuple[re.Pattern[str], ...]] = {}
    uppercase_patterns: dict[EducationLevel, tuple[re.Pattern[str], ...]] = {}
    for level in EDUCATION_LEVELS:
        folded_patterns[level] = (
            *(
                _word_pattern(keyword)
                for keyword in _EDUCATION_KEYWORDS.get(level, ())
            ),
            *(
                _abbreviation_pattern(abbreviation)
                for abbreviation in _EDUCATION_ABBREVIATIONS.get(level, ())
            ),
        )
        uppercase_patterns[level] = tuple(
            _uppercase_abbreviation_pattern(abbreviation)
            for abbreviation in _EDUCATION_UPPERCASE_ABBREVIATIONS.get(level, ())
        )
    return folded_patterns, uppercase_patterns


_FOLDED_PATTERNS, _UPPERCASE_PATTERNS = _build_patterns()


def _fold_degree_text(value: str) -> str:
    folded = _HYPHEN_RE.sub(" ", value.casefold())
    return " ".join(folded.split())


def detect_education_level(degree: str | None) -> EducationLevel | None:
    """Return the highest education level named in a degree string.

    Full words and multi-letter abbreviations are matched case-insensitively
    with whole-token boundaries; two-letter abbreviations (``BS``, ``MS``,
    ``AS``, ...) only match when written in uppercase so common lowercase
    words (``as``, ``be``) do not create false positives. Periods and spacing
    inside abbreviations are ignored (``B.Tech``, ``B. Tech``, ``BTech``).
    """
    if degree is None or not degree.strip():
        return None
    folded = _fold_degree_text(degree)
    raw = " ".join(degree.split())
    for level in reversed(EDUCATION_LEVELS):
        if any(pattern.search(folded) for pattern in _FOLDED_PATTERNS[level]):
            return level
        if any(pattern.search(raw) for pattern in _UPPERCASE_PATTERNS[level]):
            return level
    return None


def candidate_education(
    profile: ResumeProfile,
) -> tuple[EducationLevel | None, str | None]:
    best_level: EducationLevel | None = None
    best_degree: str | None = None
    best_rank = 0
    for entry in profile.education:
        degree = entry.degree
        if not degree:
            continue
        level = detect_education_level(degree)
        if level is None:
            continue
        rank = EDUCATION_LEVEL_RANK[level]
        if rank > best_rank:
            best_rank = rank
            best_level = level
            best_degree = degree
    return best_level, best_degree


def normalize_certification_name(value: str) -> str:
    folded = value.casefold()
    return " ".join(_NON_WORD_RE.sub(" ", folded).split())


def unique_certifications(names: Iterable[str]) -> list[str]:
    cleaned_names: list[str] = []
    seen: set[str] = set()
    for name in names:
        if not isinstance(name, str):
            continue
        cleaned = name.strip()
        if not cleaned:
            continue
        key = normalize_certification_name(cleaned)
        if not key or key in seen:
            continue
        seen.add(key)
        cleaned_names.append(cleaned)
    return cleaned_names


def certification_matches(required: str, candidate: str) -> bool:
    required_key = normalize_certification_name(required)
    candidate_key = normalize_certification_name(candidate)
    if not required_key or not candidate_key:
        return False
    return f" {required_key} " in f" {candidate_key} "
