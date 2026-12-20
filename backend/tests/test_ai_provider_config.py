from __future__ import annotations

import importlib.util
import subprocess
import sys
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.ai.errors import AIClientConfigurationError
from app.ai.providers import (
    build_ai_provider,
    get_active_model_name,
    is_ai_provider_configured,
)
from app.ai.providers.base import normalize_provider_name
from app.ai.providers.openai_provider import OpenAIProvider
from app.core.config import BACKEND_DIR, Settings, get_settings


def _gemini_sdk_installed() -> bool:
    try:
        return importlib.util.find_spec("google.genai") is not None
    except ModuleNotFoundError:
        return False


def test_openai_is_the_default_ai_provider():
    assert Settings.model_fields["ai_provider"].default == "openai"


def test_settings_validate_and_normalize_ai_provider():
    settings = Settings(ai_provider="  OpenAI  ")
    assert settings.ai_provider == "openai"


@pytest.mark.parametrize(
    "value",
    ["bogus", "", "   ", "openai2", "gemini-pro"],
)
def test_unknown_ai_provider_fails_settings_validation(value):
    with pytest.raises(ValidationError, match="Unsupported AI provider"):
        Settings(ai_provider=value)


def test_invalid_provider_fails_clearly_in_normalizer_and_factory():
    settings = get_settings().model_copy(update={"ai_provider": "bogus"})

    with pytest.raises(AIClientConfigurationError, match="Unsupported AI provider"):
        normalize_provider_name("bogus")
    with pytest.raises(AIClientConfigurationError, match="Unsupported AI provider"):
        build_ai_provider(settings)


def test_openai_provider_builds_without_api_key_and_fails_only_when_used():
    settings = get_settings().model_copy(
        update={"ai_provider": "openai", "openai_api_key": None}
    )

    provider = build_ai_provider(settings)

    assert isinstance(provider, OpenAIProvider)
    assert is_ai_provider_configured(settings) is False
    with pytest.raises(AIClientConfigurationError, match="not configured"):
        provider.extract_profile([{"role": "user", "content": "{}"}])


@pytest.mark.parametrize(
    ("provider", "openai_key", "gemini_key", "expected"),
    [
        ("openai", "test-only-key", None, True),
        ("openai", None, None, False),
        ("openai", "   ", "test-only-gemini-key", False),
        ("gemini", None, "test-only-gemini-key", True),
        ("gemini", "test-only-key", None, False),
        ("gemini", None, None, False),
        ("bogus", "test-only-key", "test-only-gemini-key", False),
    ],
    ids=[
        "openai-with-key",
        "openai-without-key",
        "openai-blank-key",
        "gemini-with-key",
        "gemini-without-key",
        "gemini-blank-key",
        "unknown-provider",
    ],
)
def test_is_ai_provider_configured_checks_only_the_active_provider_key(
    provider, openai_key, gemini_key, expected
):
    settings = get_settings().model_copy(
        update={
            "ai_provider": provider,
            "openai_api_key": openai_key,
            "gemini_api_key": gemini_key,
        }
    )
    assert is_ai_provider_configured(settings) is expected


def test_active_model_name_follows_the_selected_provider():
    settings = get_settings().model_copy(
        update={"ai_provider": "openai", "openai_model": "gpt-4o-mini"}
    )
    assert get_active_model_name(settings) == "gpt-4o-mini"


def test_gemini_without_optional_sdk_fails_with_clear_configuration_error():
    if _gemini_sdk_installed():
        pytest.skip("google-genai is installed; optional Gemini provider can load")
    settings = get_settings().model_copy(
        update={"ai_provider": "gemini", "gemini_api_key": "test-only-gemini-key"}
    )

    with pytest.raises(AIClientConfigurationError, match="google-genai"):
        build_ai_provider(settings)


def test_provider_package_exposes_openai_provider_without_eager_gemini_import():
    import app.ai.providers as providers

    assert providers.OpenAIProvider is OpenAIProvider
    assert "app.ai.providers.gemini_provider" not in sys.modules


def test_dependency_manifests_declare_httpx2_directly_and_isolate_gemini():
    backend_dir = Path(__file__).resolve().parents[1]
    runtime_requirements = (
        backend_dir / "requirements.txt"
    ).read_text(encoding="utf-8").splitlines()
    dev_requirements = (
        backend_dir / "requirements-dev.txt"
    ).read_text(encoding="utf-8").splitlines()
    gemini_requirements = (
        backend_dir / "requirements-gemini.txt"
    ).read_text(encoding="utf-8").splitlines()

    assert any(
        line.strip().lower().startswith("httpx2")
        for line in runtime_requirements
    )
    assert "-r requirements.txt" in dev_requirements
    assert not any(
        line.strip().lower().startswith("google-genai")
        for line in (*runtime_requirements, *dev_requirements)
    )
    assert "-r requirements.txt" in gemini_requirements
    assert any(
        line.strip().lower().startswith("google-genai")
        for line in gemini_requirements
    )


def test_app_imports_do_not_load_gemini_or_google_sdk():
    script = (
        "import sys\n"
        "import app.main\n"
        "import app.workers.resume_tasks\n"
        "import app.ai.providers\n"
        "assert 'app.ai.providers.gemini_provider' not in sys.modules\n"
        "assert 'google' not in sys.modules\n"
        "assert 'google.genai' not in sys.modules\n"
        "print('lazy provider imports OK')\n"
    )

    completed = subprocess.run(
        [sys.executable, "-c", script],
        cwd=str(BACKEND_DIR),
        capture_output=True,
        text=True,
        check=False,
    )

    assert completed.returncode == 0, completed.stderr
    assert "lazy provider imports OK" in completed.stdout
