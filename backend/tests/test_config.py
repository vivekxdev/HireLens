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
    settings = _settings(app_env="development")
    assert settings.jwt_secret == STRONG_TEST_JWT_SECRET
    assert settings.app_env == "development"
    assert settings.smtp_host is None
    assert settings.smtp_from_email is None


def test_app_env_defaults_to_development(monkeypatch):
    monkeypatch.delenv("APP_ENV", raising=False)
    assert _settings().app_env == "development"


def test_app_env_is_normalized_and_validated():
    assert _settings(app_env=" TEST ").app_env == "test"
    with pytest.raises(ValidationError, match="Unsupported APP_ENV"):
        _settings(app_env="staging")


def _prod_overrides(**overrides):
    values = {
        "app_env": "production",
        "database_url": "postgresql+psycopg://hirelens:strong-prod-secret@db.internal:5432/hirelens",
        "frontend_base_url": "https://app.hirelens.example",
        "trusted_hosts": ["api.hirelens.example"],
        "cors_origins": ["https://app.hirelens.example"],
        "resend_api_key": "re_test_key_123456",
        "email_from_email": "no-reply@hirelens.example",
    }
    values.update(overrides)
    return values


def test_production_requires_complete_email_configuration():
    with pytest.raises(
        ValidationError,
        match="Production requires either RESEND_API_KEY \\+ EMAIL_FROM_EMAIL or SMTP_HOST \\+ SMTP_FROM_EMAIL",
    ):
        _settings(
            **_prod_overrides(resend_api_key=None, email_from_email=None)
        )

    with pytest.raises(
        ValidationError,
        match="Production requires FRONTEND_BASE_URL to use https://",
    ):
        _settings(**_prod_overrides(frontend_base_url="http://app.hirelens.example"))

    with pytest.raises(
        ValidationError,
        match="Production SMTP requires SMTP_USE_TLS or SMTP_USE_SSL",
    ):
        _settings(
            **_prod_overrides(
                resend_api_key=None,
                email_from_email=None,
                smtp_host="smtp.example.com",
                smtp_from_email="no-reply@example.com",
                smtp_use_tls=False,
                smtp_use_ssl=False,
            )
        )

    with pytest.raises(
        ValidationError,
        match="Production EMAIL_PROVIDER=resend requires RESEND_API_KEY and EMAIL_FROM_EMAIL",
    ):
        _settings(
            **_prod_overrides(
                email_provider="resend",
                resend_api_key=None,
                email_from_email=None,
            )
        )

    configured_smtp = _settings(
        **_prod_overrides(
            resend_api_key=None,
            email_from_email=None,
            frontend_base_url="https://app.hirelens.example/",
            smtp_host="smtp.example.com",
            smtp_from_email="No-Reply@Example.com",
            smtp_use_tls=True,
        )
    )
    assert configured_smtp.smtp_from_email == "no-reply@example.com"
    assert configured_smtp.frontend_base_url == "https://app.hirelens.example"
    assert configured_smtp.app_env == "production"

    configured_resend = _settings(
        **_prod_overrides(
            email_provider="resend",
            email_from_email="No-Reply@HireLens.Example",
        )
    )
    assert configured_resend.email_from_email == "no-reply@hirelens.example"
    assert configured_resend.email_provider == "resend"


def test_production_security_requirements_and_headers():
    from fastapi.testclient import TestClient

    from app.main import create_app

    with pytest.raises(ValidationError, match="TRUSTED_HOSTS to be configured"):
        _settings(**_prod_overrides(trusted_hosts=[]))
    with pytest.raises(ValidationError, match="must not contain wildcard"):
        _settings(**_prod_overrides(trusted_hosts=["*.hirelens.example"]))
    with pytest.raises(ValidationError, match="must use https://"):
        _settings(**_prod_overrides(cors_origins=["http://app.hirelens.example"]))
    with pytest.raises(ValidationError, match="must not include localhost"):
        _settings(**_prod_overrides(cors_origins=["https://localhost:3000"]))
    with pytest.raises(ValidationError, match="CORS_ORIGINS to be explicitly configured"):
        _settings(**_prod_overrides(cors_origins=[]))
    with pytest.raises(ValidationError, match="default development password"):
        _settings(
            **_prod_overrides(
                database_url="postgresql+psycopg://hirelens:hirelens_dev_password@db:5432/hirelens"
            )
        )
    with pytest.raises(ValidationError, match="IP addresses or CIDR"):
        _settings(trusted_proxies=["not-an-ip"])
    assert _settings(trusted_proxies="10.0.0.1/24, 127.0.0.1").trusted_proxies == [
        "10.0.0.0/24",
        "127.0.0.1/32",
    ]

    prod_app = create_app(_settings(**_prod_overrides()))
    with TestClient(prod_app, base_url="https://api.hirelens.example") as client:
        health = client.get("/health")
        assert health.status_code == 200
        assert health.headers["x-content-type-options"] == "nosniff"
        assert health.headers["x-frame-options"] == "DENY"
        assert health.headers["referrer-policy"] == "strict-origin-when-cross-origin"
        assert "default-src 'none'" in health.headers["content-security-policy"]
        assert "max-age=31536000" in health.headers["strict-transport-security"]
        assert client.get("/docs").status_code == 404
        assert client.get("/redoc").status_code == 404
        assert client.get("/openapi.json").status_code == 404

    dev_app = create_app(_settings(app_env="development"))
    with TestClient(dev_app) as client:
        assert client.get("/docs").status_code == 200
        auth_resp = client.get("/auth/me")
        assert auth_resp.headers["cache-control"] == "no-store"
        assert "strict-transport-security" not in auth_resp.headers


def test_email_provider_and_disposable_domain_validation():
    with pytest.raises(ValidationError, match="Unsupported EMAIL_PROVIDER"):
        _settings(email_provider="sendgrid")

    with pytest.raises(ValidationError, match="must be a valid https:// URL"):
        _settings(resend_api_base_url="http://api.resend.com")

    with pytest.raises(ValidationError, match="must not include a path"):
        _settings(frontend_base_url="https://app.hirelens.example/login")

    with pytest.raises(ValidationError, match="EMAIL_FROM_EMAIL must be a valid"):
        _settings(email_from_email="invalid-email")

    settings = _settings(
        extra_disposable_email_domains="Bad.Example, @other-temp.org., bad.example"
    )
    assert settings.extra_disposable_email_domains == [
        "bad.example",
        "other-temp.org",
    ]


@pytest.mark.parametrize(
    ("overrides", "message"),
    [
        (
            {"smtp_host": "smtp.example.com"},
            "SMTP_HOST and SMTP_FROM_EMAIL must be configured together",
        ),
        (
            {"smtp_from_email": "no-reply@example.com"},
            "SMTP_HOST and SMTP_FROM_EMAIL must be configured together",
        ),
        (
            {
                "smtp_host": "smtp.example.com",
                "smtp_from_email": "no-reply@example.com",
                "smtp_use_tls": True,
                "smtp_use_ssl": True,
            },
            "SMTP_USE_TLS and SMTP_USE_SSL cannot both be enabled",
        ),
        (
            {
                "smtp_host": "smtp.example.com",
                "smtp_from_email": "no-reply@example.com",
                "smtp_username": "mailer@example.com",
            },
            "SMTP_USERNAME and SMTP_PASSWORD must be provided together",
        ),
        (
            {
                "smtp_host": "smtp.example.com",
                "smtp_from_email": "not-an-email",
            },
            "SMTP_FROM_EMAIL must be a valid email address",
        ),
    ],
)
def test_invalid_smtp_settings_fail_validation(overrides, message):
    with pytest.raises(ValidationError, match=message):
        _settings(**overrides)


def test_smtp_validation_errors_never_echo_credentials():
    password = "never-echo-this-smtp-password"
    with pytest.raises(ValidationError) as exc_info:
        _settings(
            smtp_host="smtp.example.com",
            smtp_from_email="no-reply@example.com",
            smtp_use_tls=True,
            smtp_use_ssl=True,
            smtp_username="mailer@example.com",
            smtp_password=password,
        )
    assert password not in str(exc_info.value)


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


def test_trusted_hosts_parsing_and_validation():
    assert _settings().trusted_hosts == []
    assert _settings(trusted_hosts="API.Example.com, localhost, api.example.com").trusted_hosts == [
        "api.example.com",
        "localhost",
    ]
    assert _settings(trusted_hosts='["api.example.com"]').trusted_hosts == [
        "api.example.com"
    ]
    with pytest.raises(ValidationError, match="without schemes"):
        _settings(trusted_hosts="https://api.example.com")
    with pytest.raises(ValidationError, match="without schemes"):
        _settings(trusted_hosts="api.example.com/path")


def test_readiness_endpoint_and_trusted_host_middleware(monkeypatch):
    from fastapi.testclient import TestClient

    from app.db.session import get_db
    from app.main import create_app

    class HealthySession:
        def execute(self, _stmt):
            return 1

    class FailingSession:
        def execute(self, _stmt):
            raise RuntimeError("sensitive internal db error")

    settings = _settings(trusted_hosts=["api.example.com"])
    app = create_app(settings=settings)

    def override_ok():
        yield HealthySession()

    app.dependency_overrides[get_db] = override_ok

    import redis as redis_mod

    class FakeRedis:
        def __init__(self, should_fail=False):
            self.should_fail = should_fail

        def ping(self):
            if self.should_fail:
                raise ConnectionError("redis unreachable secret-host")
            return True

        def close(self):
            pass

    monkeypatch.setattr(
        redis_mod, "from_url", lambda *args, **kwargs: FakeRedis(False)
    )
    with TestClient(app, base_url="https://api.example.com") as test_client:
        ok = test_client.get("/health/ready")
        assert ok.status_code == 200
        assert ok.json() == {"status": "ok", "database": "ok", "redis": "ok"}

    monkeypatch.setattr(
        redis_mod, "from_url", lambda *args, **kwargs: FakeRedis(True)
    )
    with TestClient(app, base_url="https://api.example.com") as test_client:
        redis_down = test_client.get("/health/ready")
        assert redis_down.status_code == 503
        assert redis_down.json() == {
            "status": "degraded",
            "database": "ok",
            "redis": "unavailable",
        }
        assert "secret-host" not in redis_down.text

    with TestClient(app, base_url="https://evil.example.net") as bad_client:
        blocked = bad_client.get("/health")
        assert blocked.status_code == 400

    def override_fail():
        yield FailingSession()

    monkeypatch.setattr(
        redis_mod, "from_url", lambda *args, **kwargs: FakeRedis(False)
    )
    app.dependency_overrides[get_db] = override_fail
    with TestClient(app, base_url="https://api.example.com") as test_client:
        degraded = test_client.get("/health/ready")
        assert degraded.status_code == 503
        assert degraded.json() == {
            "status": "degraded",
            "database": "unavailable",
            "redis": "ok",
        }
        assert "sensitive" not in degraded.text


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
