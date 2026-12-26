import os
import sys
from decimal import Decimal
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("JWT_SECRET", "test-only-jwt-secret-0123456789abcdef")
os.environ.setdefault("APP_ENV", "test")

from app.core.config import get_settings
from app.services.email_service import clear_captured_emails


@pytest.fixture()
def make_pdf():
    def _make_pdf(
        pages: list[str | None] | tuple[str | None, ...] | None = None,
        *,
        password: str | None = None,
    ) -> bytes:
        from io import BytesIO

        from pypdf import PdfWriter
        from pypdf.generic import (
            DecodedStreamObject,
            DictionaryObject,
            NameObject,
        )

        if pages is None:
            pages = ["Candidate Name\nPython Engineer"]
        writer = PdfWriter()
        for text in pages:
            page = writer.add_blank_page(width=612, height=792)
            if text is None:
                continue

            font = DictionaryObject(
                {
                    NameObject("/Type"): NameObject("/Font"),
                    NameObject("/Subtype"): NameObject("/Type1"),
                    NameObject("/BaseFont"): NameObject("/Helvetica"),
                    NameObject("/Encoding"): NameObject("/WinAnsiEncoding"),
                }
            )
            font_ref = writer._add_object(font)
            page[NameObject("/Resources")] = DictionaryObject(
                {
                    NameObject("/Font"): DictionaryObject(
                        {NameObject("/F1"): font_ref}
                    )
                }
            )
            lines = text.split("\n")
            commands = ["BT", "/F1 12 Tf", "14 TL", "72 720 Td"]
            for index, line in enumerate(lines):
                escaped = (
                    line.replace("\\", "\\\\")
                    .replace("(", "\\(")
                    .replace(")", "\\)")
                )
                if index == 0:
                    commands.append(f"({escaped}) Tj")
                else:
                    commands.append("T*")
                    commands.append(f"({escaped}) Tj")
            commands.append("ET")
            stream = DecodedStreamObject()
            stream.set_data("\n".join(commands).encode("latin-1"))
            content_ref = writer._add_object(stream)
            page[NameObject("/Contents")] = content_ref

        if password is not None:
            writer.encrypt(password)
        buffer = BytesIO()
        writer.write(buffer)
        return buffer.getvalue()

    return _make_pdf


def _ensure_database(database_url: str) -> None:
    url = make_url(database_url)
    database = url.database
    if not database:
        raise RuntimeError("TEST_DATABASE_URL must include a database name")

    admin_engine = create_engine(
        url.set(database="postgres"),
        isolation_level="AUTOCOMMIT",
    )
    try:
        with admin_engine.connect() as connection:
            exists = connection.execute(
                text("SELECT 1 FROM pg_database WHERE datname = :name"),
                {"name": database},
            ).scalar()
            if not exists:
                quoted_database = database.replace('"', '""')
                connection.execute(
                    text(f'CREATE DATABASE "{quoted_database}"')
                )
    finally:
        admin_engine.dispose()


def _make_alembic_config(database_url: str) -> Config:
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    config.set_main_option("sqlalchemy.url", database_url.replace("%", "%%"))
    return config


@pytest.fixture(scope="session")
def prepared_database() -> str:
    database_url = get_settings().test_database_url
    _ensure_database(database_url)

    engine = create_engine(database_url)
    try:
        with engine.begin() as connection:
            connection.execute(text("DROP EXTENSION IF EXISTS vector CASCADE"))
            connection.execute(text("DROP SCHEMA IF EXISTS public CASCADE"))
            connection.execute(text("CREATE SCHEMA public"))
    finally:
        engine.dispose()

    command.upgrade(_make_alembic_config(database_url), "head")
    return database_url


@pytest.fixture(scope="session")
def test_engine(prepared_database: str):
    engine = create_engine(prepared_database, pool_pre_ping=True)
    yield engine
    engine.dispose()


@pytest.fixture(scope="session")
def alembic_config(prepared_database: str) -> Config:
    return _make_alembic_config(prepared_database)


@pytest.fixture()
def ai_settings(tmp_path: Path):
    return get_settings().model_copy(
        update={
            "upload_dir": tmp_path / "uploads",
            "ai_provider": "openai",
            "openai_api_key": "test-only-openai-key",
            "openai_model": "gpt-4o-mini",
            "openai_timeout_seconds": 5.0,
            "openai_max_retries": 0,
            "openai_max_completion_tokens": 4096,
            "openai_input_cost_per_million_usd": Decimal("0.15"),
            "openai_output_cost_per_million_usd": Decimal("0.60"),
            "ai_extraction_max_retries": 3,
            "ai_extraction_retry_backoff_seconds": 2,
            "ai_extraction_retry_backoff_max_seconds": 10,
            "ai_extraction_soft_time_limit_seconds": 30,
            "ai_extraction_time_limit_seconds": 40,
            "ai_extraction_stale_seconds": 600,
            "ai_extraction_max_input_chars": 100_000,
        }
    )


@pytest.fixture(autouse=True)
def reset_captured_emails():
    clear_captured_emails()
    yield
    clear_captured_emails()


@pytest.fixture()
def db_session(test_engine):
    with Session(test_engine) as session:
        yield session

    with test_engine.begin() as connection:
        connection.execute(
            text(
                "TRUNCATE TABLE audit_logs, team_invitations,"
                " auth_rate_limits, auth_otps, user_sessions,"
                " notifications, templates, interview_feedback, interviews,"
                " candidate_application_history,"
                " candidate_applications, resumes, upload_batches, candidates,"
                " job_requirements, jobs, users, organizations"
                " RESTART IDENTITY CASCADE"
            )
        )


@pytest.fixture()
def client(db_session, test_engine):
    from fastapi.testclient import TestClient

    from app.db.session import get_db
    from app.main import app

    def override_get_db():
        with Session(test_engine) as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as test_client:
            yield test_client
    finally:
        app.dependency_overrides.clear()
