from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.core.config import DEFAULT_CORS_ORIGINS, Settings

STRONG_TEST_JWT_SECRET = "test-only-config-secret-0123456789abcdef"


def _settings(**overrides) -> Settings:
    values = {"_env_file": None, "jwt_secret": STRONG_TEST_JWT_SECRET}
    values.update(overrides)
    return Settings(**values)


def test_jwt_secret_accepts_strong_secret():
    assert _settings().jwt_secret == STRONG_TEST_JWT_SECRET


@pytest.mark.parametrize("secret", ["", "short", "a" * 31, "   "])
def test_jwt_secret_rejects_weak_or_short_secrets(secret):
    with pytest.raises(
        ValidationError,
        match="JWT_SECRET must be at least 32 characters",
    ):
        _settings(jwt_secret=secret)


@pytest.mark.parametrize(
    "secret",
    [
        "replace-with-a-generated-secret-of-at-least-32-characters",
        "replace-with-a-unique-production-secret-value",
        "change-me-this-is-a-long-placeholder-value",
        "changeme-this-is-a-long-placeholder-value",
        "placeholder-this-is-a-long-secret-value",
        "this-is-your-secret-key-for-production-use",
        "your-jwt-secret-that-is-long-enough-here",
        "this-is-an-example-secret-for-production",
    ],
)
def test_jwt_secret_rejects_placeholder_values(secret):
    with pytest.raises(ValidationError, match="must not be a placeholder"):
        _settings(jwt_secret=secret)


@pytest.mark.parametrize(
    "secret",
    [
        "short-private-secret-value",
        "replace-with-a-generated-secret-of-at-least-32-characters",
    ],
)
def test_jwt_secret_validation_errors_never_echo_secret(secret):
    with pytest.raises(ValidationError) as exc_info:
        _settings(jwt_secret=secret)

    message = str(exc_info.value)
    assert "JWT_SECRET" in message
    assert secret not in message


def test_cors_origins_default_to_local_frontend_origins(monkeypatch):
    monkeypatch.delenv("CORS_ORIGINS", raising=False)

    assert _settings().cors_origins == list(DEFAULT_CORS_ORIGINS)


def test_cors_origins_reads_json_array_from_environment(monkeypatch):
    monkeypatch.setenv(
        "CORS_ORIGINS",
        '["http://localhost:3000", "https://app.hirelens.example"]',
    )

    assert _settings().cors_origins == [
        "http://localhost:3000",
        "https://app.hirelens.example",
    ]


def test_cors_origins_reads_comma_separated_list_from_environment(monkeypatch):
    monkeypatch.setenv(
        "CORS_ORIGINS",
        "http://localhost:3000, https://app.hirelens.example",
    )

    assert _settings().cors_origins == [
        "http://localhost:3000",
        "https://app.hirelens.example",
    ]


def test_cors_origins_blank_environment_value_denies_all(monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", "")

    assert _settings().cors_origins == []


def test_cors_origins_are_normalized_and_deduplicated():
    settings = _settings(
        cors_origins=[
            " HTTPS://App.HireLens.Example/ ",
            "https://app.hirelens.example:443",
            "http://localhost:3000",
            "http://localhost:3000",
        ]
    )

    assert settings.cors_origins == [
        "https://app.hirelens.example",
        "http://localhost:3000",
    ]


@pytest.mark.parametrize(
    ("value", "message"),
    [
        (["*"], "Wildcard CORS origins"),
        (["https://*.hirelens.example"], "Wildcard CORS origins"),
        (["ftp://localhost:3000"], "must use http or https"),
        (["https://app.hirelens.example/app"], "must not include a path"),
        (
            ["https://user:pass@app.hirelens.example"],
            "must not include user info",
        ),
        (["not-an-origin"], "must use http or https"),
        ([""], "must not be blank"),
        ([123], "must be strings"),
        ("[not-json", "JSON array or comma-separated"),
    ],
)
def test_invalid_cors_origins_fail_settings_validation(value, message):
    with pytest.raises(ValidationError, match=message):
        _settings(cors_origins=value)
