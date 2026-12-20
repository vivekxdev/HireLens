from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.core.config import DEFAULT_CORS_ORIGINS, Settings
from app.main import create_app

STRONG_TEST_JWT_SECRET = "test-only-cors-secret-0123456789abcdef"


def _settings(**overrides) -> Settings:
    values = {"_env_file": None, "jwt_secret": STRONG_TEST_JWT_SECRET}
    values.update(overrides)
    return Settings(**values)


def test_local_frontend_origins_are_allowed_with_credentials():
    app = create_app(_settings())
    with TestClient(app) as client:
        for origin in DEFAULT_CORS_ORIGINS:
            response = client.get("/health", headers={"Origin": origin})
            assert response.status_code == 200
            assert response.headers["access-control-allow-origin"] == origin
            assert response.headers["access-control-allow-credentials"] == "true"


def test_configured_production_origin_is_allowed_with_credentials():
    origin = "https://app.hirelens.example"
    app = create_app(_settings(cors_origins=[origin]))
    with TestClient(app) as client:
        response = client.get("/health", headers={"Origin": origin})
        assert response.status_code == 200
        assert response.headers["access-control-allow-origin"] == origin
        assert response.headers["access-control-allow-credentials"] == "true"


def test_unapproved_origin_does_not_receive_cors_headers():
    app = create_app(_settings(cors_origins=["https://app.hirelens.example"]))
    with TestClient(app) as client:
        response = client.get(
            "/health",
            headers={"Origin": "https://evil.hirelens.example"},
        )
        assert response.status_code == 200
        assert "access-control-allow-origin" not in response.headers
        assert "access-control-allow-credentials" not in response.headers


def test_preflight_from_unapproved_origin_is_rejected():
    app = create_app(_settings(cors_origins=["https://app.hirelens.example"]))
    with TestClient(app) as client:
        response = client.options(
            "/api/v1/jobs",
            headers={
                "Origin": "https://evil.hirelens.example",
                "Access-Control-Request-Method": "POST",
            },
        )
        assert response.status_code == 400
        assert "access-control-allow-origin" not in response.headers
        assert "access-control-allow-credentials" not in response.headers


def test_preflight_from_allowed_origin_is_handled():
    origin = "https://app.hirelens.example"
    app = create_app(_settings(cors_origins=[origin]))
    with TestClient(app) as client:
        response = client.options(
            "/api/v1/jobs",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "Authorization, Content-Type",
            },
        )
        assert response.status_code == 200
        assert response.headers["access-control-allow-origin"] == origin
        assert response.headers["access-control-allow-credentials"] == "true"
        assert "POST" in response.headers["access-control-allow-methods"]
        allowed_headers = response.headers[
            "access-control-allow-headers"
        ].lower()
        assert "authorization" in allowed_headers
        assert "content-type" in allowed_headers


def test_create_app_rejects_wildcard_origins_when_credentials_enabled():
    settings = _settings().model_copy(update={"cors_origins": ["*"]})
    with pytest.raises(ValueError, match="Wildcard CORS origins"):
        create_app(settings)
