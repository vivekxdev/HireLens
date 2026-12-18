from __future__ import annotations

import os

import pytest

from app.ai.evaluation import SYNTHETIC_RESUME_CASES, run_live_evaluation
from app.core.config import get_settings


def _live_tests_enabled() -> bool:
    flag = os.getenv("RUN_LIVE_AI_TESTS", "").strip().lower() in {
        "1",
        "true",
        "yes",
    }
    settings = get_settings()
    return flag and bool((settings.openai_api_key or "").strip())


pytestmark = pytest.mark.skipif(
    not _live_tests_enabled(),
    reason=(
        "Live OpenAI tests are opt-in: set RUN_LIVE_AI_TESTS=1 and configure "
        "OPENAI_API_KEY"
    ),
)


def test_live_openai_synthetic_extraction_smoke():
    settings = get_settings()
    summary = run_live_evaluation(
        settings,
        cases=(SYNTHETIC_RESUME_CASES[0],),
    )

    assert summary["total_cases"] == 1
    assert summary["failed_cases"] == 0, summary
    result = summary["cases"][0]
    assert result["passed"] is True
    assert result["redaction_passed"] is True
    assert result["profile_contains_pii"] is False
