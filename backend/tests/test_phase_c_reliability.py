from __future__ import annotations

import uuid
from unittest.mock import MagicMock

import pytest

from app.models import Organization, Template, User
from app.repositories._like import escape_like
from app.repositories.analytics_repository import AnalyticsRepository
from app.repositories.interview_repository import InterviewRepository
from app.repositories.notification_repository import NotificationRepository
from app.repositories.template_repository import TemplateRepository


def test_escape_like_escapes_wildcards_and_backslashes():
    assert escape_like("  100%_match\\x  ") == r"100\%\_match\\x"
    assert escape_like("   ") == ""


def test_template_search_treats_like_wildcards_literally(db_session):
    org = Organization(name="Search Co")
    db_session.add(org)
    db_session.flush()
    user = User(
        org_id=org.id,
        email="owner@search.example.com",
        password_hash="hashed",
        role="admin",
    )
    db_session.add(user)
    db_session.flush()
    db_session.add_all(
        [
            Template(
                org_id=org.id,
                created_by_user_id=user.id,
                name="100% Python_Guide",
                category="interview",
                content="Literal wildcard test",
            ),
            Template(
                org_id=org.id,
                created_by_user_id=user.id,
                name="1000 PythonXGuide",
                category="interview",
                content="Should not match literal wildcard search",
            ),
        ]
    )
    db_session.commit()

    repo = TemplateRepository(db_session)
    items, total = repo.list_templates(org_id=org.id, search="100% Python_")
    assert total == 1
    assert [item.name for item in items] == ["100% Python_Guide"]


def test_analytics_job_search_treats_like_wildcards_literally(db_session):
    from app.models import Job

    org = Organization(name="Analytics Search Co")
    db_session.add(org)
    db_session.flush()
    db_session.add_all(
        [
            Job(org_id=org.id, title="QA 50%_Lead", description="d", status="open"),
            Job(org_id=org.id, title="QA 500XLead", description="d", status="open"),
        ]
    )
    db_session.commit()

    repo = AnalyticsRepository(db_session)
    rows, total = repo.get_job_performance(org_id=org.id, search="50%_")
    assert total == 1
    assert rows[0]["title"] == "QA 50%_Lead"


def test_interview_search_treats_like_wildcards_literally(db_session):
    from datetime import datetime, timedelta, timezone

    from app.models import Candidate, Interview, Job

    org = Organization(name="Interview Search Co")
    db_session.add(org)
    db_session.flush()
    job = Job(org_id=org.id, title="Backend", description="d", status="open")
    cand = Candidate(org_id=org.id, full_name="Ada", email="ada@example.com")
    db_session.add_all([job, cand])
    db_session.flush()
    now = datetime.now(timezone.utc) + timedelta(days=1)
    db_session.add_all(
        [
            Interview(
                org_id=org.id,
                job_id=job.id,
                candidate_id=cand.id,
                title="C++ 100%_Round",
                interview_round="technical",
                interview_type="video",
                scheduled_at=now,
                duration_minutes=45,
                status="scheduled",
            ),
            Interview(
                org_id=org.id,
                job_id=job.id,
                candidate_id=cand.id,
                title="C++ 1000XRound",
                interview_round="technical",
                interview_type="video",
                scheduled_at=now + timedelta(hours=1),
                duration_minutes=45,
                status="scheduled",
            ),
        ]
    )
    db_session.commit()

    repo = InterviewRepository(db_session)
    items, total = repo.list_interviews(org_id=org.id, search="100%_")
    assert total == 1
    assert [item.title for item in items] == ["C++ 100%_Round"]


def test_repository_commits_rollback_on_failure():
    fake_db = MagicMock()
    fake_db.commit.side_effect = RuntimeError("db commit failed")

    template_repo = TemplateRepository(fake_db)
    with pytest.raises(RuntimeError, match="db commit failed"):
        template_repo.create(MagicMock())
    assert fake_db.rollback.call_count == 1

    fake_db.rollback.reset_mock()
    interview_repo = InterviewRepository(fake_db)
    with pytest.raises(RuntimeError, match="db commit failed"):
        interview_repo.save(MagicMock())
    assert fake_db.rollback.call_count == 1

    fake_db.rollback.reset_mock()
    notif_repo = NotificationRepository(fake_db)
    with pytest.raises(RuntimeError, match="db commit failed"):
        notif_repo.delete_all(org_id=uuid.uuid4(), recipient_user_id=uuid.uuid4())
    assert fake_db.rollback.call_count == 1
