from __future__ import annotations

import argparse
import json
import time
from datetime import date
from typing import Any

from app.ai.schemas.resume_profile import ResumeProfile
from app.matching import JobCriteria, JobSkillRequirement, match_profile_to_job

_BENCHMARK_AS_OF = date(2026, 3, 15)
_REQUIRED_SKILLS = (
    "Python",
    "PostgreSQL",
    "FastAPI",
    "Docker",
    "Kubernetes",
    "AWS",
)
_PREFERRED_SKILLS = ("React", "TypeScript", "Go")
_ALL_SKILLS = (*_REQUIRED_SKILLS, *_PREFERRED_SKILLS)
_CRITERIA = JobCriteria(
    required_skills=[
        JobSkillRequirement(name=name, weight=1) for name in _REQUIRED_SKILLS
    ],
    preferred_skills=[
        JobSkillRequirement(name=name, weight=1) for name in _PREFERRED_SKILLS
    ],
    experience_min_years=2,
    experience_max_years=5,
)


def _profile_payload(index: int) -> dict[str, Any]:
    selected = [
        skill
        for slot, skill in enumerate(_ALL_SKILLS)
        if (index + slot) % 4 != 0
    ]
    return {
        "skills": [{"name": name} for name in selected],
        "work_experience": [
            {
                "company_name": f"Company {index % 25}",
                "job_title": "Backend Engineer",
                "start_date": "Jan 2020",
                "end_date": "Jan 2023",
                "responsibilities": [
                    f"Built services with {', '.join(selected[:4])}."
                ],
                "technologies": selected[:4],
            }
        ],
    }


def benchmark_matching(candidate_count: int) -> dict[str, Any]:
    if candidate_count < 1:
        raise ValueError("candidate_count must be at least 1")
    payloads = [_profile_payload(index) for index in range(candidate_count)]
    started = time.perf_counter()
    scored_count = 0
    score_checksum = 0.0
    for payload in payloads:
        profile = ResumeProfile.model_validate(payload)
        result = match_profile_to_job(
            criteria=_CRITERIA,
            profile=profile,
            as_of=_BENCHMARK_AS_OF,
        )
        if result.score_available:
            scored_count += 1
        score_checksum += result.overall_score or 0.0
    elapsed_seconds = time.perf_counter() - started
    return {
        "candidate_count": candidate_count,
        "elapsed_seconds": round(elapsed_seconds, 6),
        "candidates_per_second": (
            round(candidate_count / elapsed_seconds, 2)
            if elapsed_seconds > 0
            else None
        ),
        "milliseconds_per_candidate": round(
            elapsed_seconds * 1000 / candidate_count, 6
        ),
        "scored_candidate_count": scored_count,
        "score_checksum": round(score_checksum, 2),
    }


def main() -> int:
    parser = argparse.ArgumentParser(
        description=(
            "Benchmark in-memory resume profile validation and job matching. "
            "Excludes database queries, HTTP, response serialization, and AI calls."
        )
    )
    parser.add_argument(
        "--candidates",
        type=int,
        nargs="+",
        default=[100, 1000],
        help="Candidate counts to benchmark (default: 100 1000).",
    )
    args = parser.parse_args()
    if any(count < 1 for count in args.candidates):
        parser.error("--candidates values must be positive integers")
    summary = {
        "benchmark": "in_memory_profile_validation_and_matching",
        "included": "ResumeProfile validation and match_profile_to_job scoring",
        "excluded": "database queries, HTTP, response serialization, AI calls",
        "as_of": _BENCHMARK_AS_OF.isoformat(),
        "results": [benchmark_matching(count) for count in args.candidates],
    }
    print(json.dumps(summary, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
