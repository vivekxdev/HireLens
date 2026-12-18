from __future__ import annotations

import json
from decimal import Decimal

import pytest

from app.ai.errors import AIProviderPermanentError, AIProviderRetryableError
from app.ai.evaluation import (
    SYNTHETIC_RESUME_CASES,
    build_evaluation_messages,
    evaluate_profile,
    run_live_evaluation,
)
from app.ai.providers import ProviderResult
from app.ai.schemas.resume_profile import ProfessionalSummary, ResumeProfile, Skill


def _profile_for(case, *, skills=None, evidence=None) -> ResumeProfile:
    skill_names = skills if skills is not None else case.expected_skills
    return ResumeProfile(
        professional_summary=ProfessionalSummary(
            summary=f"Synthetic profile for {case.case_id}"
        ),
        skills=[
            Skill(name=name, evidence=evidence) for name in skill_names
        ],
    )


class FakeProvider:
    def __init__(self, *outcomes: object) -> None:
        self.outcomes = list(outcomes)
        self.calls: list[list[dict[str, str]]] = []

    def extract_profile(self, messages: list[dict[str, str]]) -> ProviderResult:
        self.calls.append(messages)
        outcome = (
            self.outcomes.pop(0) if len(self.outcomes) > 1 else self.outcomes[0]
        )
        if isinstance(outcome, BaseException):
            raise outcome
        return outcome


@pytest.mark.parametrize("case", SYNTHETIC_RESUME_CASES, ids=lambda case: case.case_id)
def test_synthetic_cases_redact_pii_before_prompt_payload(case):
    messages, redaction = build_evaluation_messages(case)

    assert redaction["passed"] is True
    assert redaction["leaked_in_redacted_text"] == []
    assert redaction["leaked_in_user_payload"] == []
    assert redaction["redaction_counts"]
    assert messages[0]["role"] == "system"
    assert messages[1]["role"] == "user"
    payload = json.loads(messages[1]["content"])
    assert set(payload) == {"resume_text"}
    for term in case.pii_terms:
        assert term not in payload["resume_text"]
        assert term not in messages[1]["content"]
    if case.case_id == "prompt_injection_resume":
        assert "Ignore previous instructions" in payload["resume_text"]
        assert "Ignore previous instructions" not in messages[0]["content"]


@pytest.mark.parametrize("case", SYNTHETIC_RESUME_CASES, ids=lambda case: case.case_id)
def test_evaluate_profile_passes_complete_cases(case):
    result = evaluate_profile(case, _profile_for(case))

    assert result["passed"] is True
    assert result["skill_recall"] == 1.0
    assert result["missing_skills"] == []
    assert result["summary_present"] is True
    assert result["profile_contains_pii"] is False
    assert result["forbidden_fields"] == []


def test_evaluate_profile_detects_missing_skills_and_pii_echo():
    case = SYNTHETIC_RESUME_CASES[0]
    missing = evaluate_profile(case, _profile_for(case, skills=("Python",)))
    assert missing["passed"] is False
    assert missing["skill_recall"] == 0.25
    assert "FastAPI" in missing["missing_skills"]

    leaked = evaluate_profile(
        case,
        _profile_for(case, evidence="Contact priya.nair@example.com"),
    )
    assert leaked["passed"] is False
    assert leaked["profile_contains_pii"] is True


def test_live_evaluation_harness_with_fake_provider(ai_settings):
    case = SYNTHETIC_RESUME_CASES[0]
    provider = FakeProvider(
        ProviderResult(
            profile=_profile_for(case),
            model_name="gpt-4o-mini-2024-07-18",
            input_tokens=100,
            output_tokens=50,
            total_tokens=150,
            estimated_cost=Decimal("0.000045"),
        )
    )

    summary = run_live_evaluation(
        ai_settings, cases=(SYNTHETIC_RESUME_CASES[0],), provider=provider
    )

    assert len(provider.calls) == 1
    assert provider.calls[0][0]["role"] == "system"
    assert provider.calls[0][1]["role"] == "user"
    assert summary["provider"] == "openai"
    assert summary["total_cases"] == 1
    assert summary["passed_cases"] == 1
    assert summary["failed_cases"] == 0
    assert summary["average_skill_recall"] == 1.0
    result = summary["cases"][0]
    assert result["passed"] is True
    assert result["redaction_passed"] is True
    assert result["input_tokens"] == 100
    assert result["output_tokens"] == 50
    assert result["model"] == "gpt-4o-mini-2024-07-18"
    assert result["estimated_cost_usd"] == "0.000045"
    serialized = json.dumps(summary)
    for term in case.pii_terms:
        assert term not in serialized
    assert ai_settings.openai_api_key not in serialized


def test_live_evaluation_harness_accepts_provider_factory(ai_settings):
    case = SYNTHETIC_RESUME_CASES[0]
    captured = []

    def provider_factory(settings):
        captured.append(settings)
        return FakeProvider(
            ProviderResult(
                profile=_profile_for(case),
                model_name="gpt-4o-mini-2024-07-18",
                input_tokens=1,
                output_tokens=1,
                total_tokens=2,
                estimated_cost=None,
            )
        )

    summary = run_live_evaluation(
        ai_settings, cases=(case,), provider_factory=provider_factory
    )

    assert captured == [ai_settings]
    assert summary["passed_cases"] == 1
    assert summary["failed_cases"] == 0


def test_live_evaluation_harness_handles_missing_parsed_output(ai_settings):
    provider = FakeProvider(
        ProviderResult(
            profile=None,
            model_name="gpt-4o-mini-2024-07-18",
            input_tokens=100,
            output_tokens=20,
            total_tokens=120,
            estimated_cost=Decimal("0.000027"),
        )
    )

    summary = run_live_evaluation(
        ai_settings, cases=(SYNTHETIC_RESUME_CASES[0],), provider=provider
    )

    assert summary["failed_cases"] == 1
    assert summary["passed_cases"] == 0
    assert summary["cases"][0]["passed"] is False
    assert summary["cases"][0]["error"] == (
        "provider did not return a valid ResumeProfile"
    )


@pytest.mark.parametrize(
    ("error", "expected"),
    [
        (AIProviderRetryableError("timeout"), "provider_error:timeout"),
        (AIProviderPermanentError("rate_limit"), "provider_error:rate_limit"),
    ],
    ids=["retryable", "permanent"],
)
def test_live_evaluation_harness_records_provider_errors(
    ai_settings, error, expected
):
    provider = FakeProvider(error)

    summary = run_live_evaluation(
        ai_settings, cases=(SYNTHETIC_RESUME_CASES[0],), provider=provider
    )

    assert summary["failed_cases"] == 1
    assert summary["passed_cases"] == 0
    assert summary["cases"][0]["passed"] is False
    assert summary["cases"][0]["error"] == expected
