import time
import uuid
from datetime import datetime, timezone

import pytest
from alembic import command
from sqlalchemy import func, inspect, select, text
from sqlalchemy.exc import IntegrityError

from app.models import Job, JobRequirement, Organization, User

APP_TABLES = {
    "organizations",
    "users",
    "auth_otps",
    "user_sessions",
    "auth_rate_limits",
    "jobs",
    "job_requirements",
    "candidate_applications",
    "candidate_application_history",
    "interviews",
    "interview_feedback",
    "templates",
    "notifications",
}


def _create_org(session, name: str = "Acme") -> Organization:
    org = Organization(name=name)
    session.add(org)
    session.flush()
    return org


def _create_org_user_job(session) -> tuple[uuid.UUID, uuid.UUID, uuid.UUID]:
    org = _create_org(session)
    user = User(
        org_id=org.id,
        email="admin@acme.example.com",
        password_hash="hash",
        role="admin",
    )
    job = Job(
        org_id=org.id,
        created_by=user,
        title="Backend Engineer",
        description="Build APIs",
    )
    session.add_all([user, job])
    session.flush()
    ids = (org.id, user.id, job.id)
    session.commit()
    return ids


def test_migration_creates_tables_and_vector_extension(test_engine, db_session):
    table_names = set(inspect(test_engine).get_table_names())
    assert {"alembic_version"} | APP_TABLES <= table_names

    extension = db_session.execute(
        text("SELECT extversion FROM pg_extension WHERE extname = 'vector'")
    ).scalar_one()
    assert extension

    value = db_session.execute(text("SELECT '[1,2,3]'::vector")).scalar_one()
    assert value == "[1,2,3]"


def test_organizations_uses_id_and_tenant_tables_have_org_id(test_engine):
    inspector = inspect(test_engine)

    organization_columns = {
        column["name"]: column for column in inspector.get_columns("organizations")
    }
    assert "id" in organization_columns
    assert "org_id" not in organization_columns

    for table_name in ("users", "jobs", "job_requirements"):
        columns = {
            column["name"]: column for column in inspector.get_columns(table_name)
        }
        assert "org_id" in columns
        assert columns["org_id"]["nullable"] is False


def test_inserts_defaults_and_relationships(db_session):
    org = _create_org(db_session)
    user = User(
        org_id=org.id,
        email="admin@acme.example.com",
        password_hash="hash",
        role="admin",
    )
    job = Job(
        org_id=org.id,
        created_by=user,
        title="Backend Engineer",
        description="Build APIs",
    )
    requirement = JobRequirement(
        org_id=org.id,
        job=job,
        skill="python",
        requirement_type="must_have",
        weight=5,
    )
    db_session.add_all([user, job, requirement])
    db_session.commit()

    for instance in (org, user, job, requirement):
        db_session.refresh(instance)

    assert isinstance(org.id, uuid.UUID)
    assert org.created_at.tzinfo is not None
    assert user.created_at.tzinfo is not None
    assert user.updated_at.tzinfo is not None
    assert user.email_verified_at is None
    assert user.token_version == 1
    assert job.status == "open"
    assert job.is_anonymized is False
    assert job.created_at.tzinfo is not None
    assert job.updated_at.tzinfo is not None
    assert job.created_by_user_id == user.id
    assert user.organization.id == org.id
    assert job.organization.id == org.id
    assert requirement.org_id == org.id
    assert job.requirements == [requirement]


def test_updated_at_changes_on_update(db_session):
    _, user_id, job_id = _create_org_user_job(db_session)

    user = db_session.get(User, user_id)
    job = db_session.get(Job, job_id)
    assert user is not None
    assert job is not None

    user_created_at = user.created_at
    user_updated_at = user.updated_at
    job_created_at = job.created_at
    job_updated_at = job.updated_at

    time.sleep(0.05)
    user.email = "renamed@acme.example.com"
    job.title = "Senior Backend Engineer"
    db_session.commit()

    db_session.refresh(user)
    db_session.refresh(job)

    assert user.updated_at > user_updated_at
    assert user.created_at == user_created_at
    assert job.updated_at > job_updated_at
    assert job.created_at == job_created_at


def test_user_role_check_constraint(db_session):
    org = _create_org(db_session)
    db_session.add(
        User(
            org_id=org.id,
            email="owner@acme.example.com",
            password_hash="hash",
            role="owner",
        )
    )
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_job_status_check_constraint(db_session):
    org = _create_org(db_session)
    db_session.add(
        Job(
            org_id=org.id,
            title="Backend Engineer",
            description="Build APIs",
            status="paused",
        )
    )
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("requirement_type", "optional"),
        ("weight", 0),
        ("weight", -1),
    ],
)
def test_job_requirement_checks(db_session, field, value):
    org = _create_org(db_session)
    job = Job(
        org_id=org.id,
        title="Backend Engineer",
        description="Build APIs",
    )
    db_session.add(job)
    db_session.flush()

    payload = {
        "org_id": org.id,
        "job_id": job.id,
        "skill": "python",
        "requirement_type": "must_have",
        "weight": 3,
    }
    payload[field] = value

    db_session.add(JobRequirement(**payload))
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_duplicate_skill_rejected_per_job(db_session):
    org = _create_org(db_session)
    job = Job(
        org_id=org.id,
        title="Backend Engineer",
        description="Build APIs",
    )
    db_session.add(job)
    db_session.flush()

    db_session.add_all(
        [
            JobRequirement(
                org_id=org.id,
                job_id=job.id,
                skill="python",
                requirement_type="must_have",
                weight=3,
            ),
            JobRequirement(
                org_id=org.id,
                job_id=job.id,
                skill="python",
                requirement_type="nice_to_have",
                weight=1,
            ),
        ]
    )
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_email_unique_across_organizations(db_session):
    org_a = _create_org(db_session, "Acme")
    org_b = _create_org(db_session, "Globex")

    db_session.add(
        User(
            org_id=org_a.id,
            email="same@example.com",
            password_hash="hash",
            role="admin",
        )
    )
    db_session.flush()
    db_session.add(
        User(
            org_id=org_b.id,
            email="same@example.com",
            password_hash="hash",
            role="admin",
        )
    )
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_deleting_organization_cascades(db_session):
    org_id, _, job_id = _create_org_user_job(db_session)
    db_session.add(
        JobRequirement(
            org_id=org_id,
            job_id=job_id,
            skill="python",
            requirement_type="must_have",
            weight=3,
        )
    )
    db_session.commit()

    org = db_session.get(Organization, org_id)
    assert org is not None
    db_session.delete(org)
    db_session.commit()

    for model in (Organization, User, Job, JobRequirement):
        assert db_session.scalar(select(func.count()).select_from(model)) == 0


def test_deleting_job_cascades_requirements(db_session):
    org_id, user_id, job_id = _create_org_user_job(db_session)
    db_session.add(
        JobRequirement(
            org_id=org_id,
            job_id=job_id,
            skill="python",
            requirement_type="must_have",
            weight=3,
        )
    )
    db_session.commit()

    job = db_session.get(Job, job_id)
    assert job is not None
    db_session.delete(job)
    db_session.commit()

    assert db_session.scalar(select(func.count()).select_from(JobRequirement)) == 0
    assert db_session.scalar(select(func.count()).select_from(Job)) == 0
    assert db_session.scalar(
        select(func.count()).select_from(Organization).where(Organization.id == org_id)
    ) == 1
    assert db_session.scalar(
        select(func.count()).select_from(User).where(User.id == user_id)
    ) == 1


def test_deleting_user_sets_job_creator_null(db_session):
    org_id, user_id, job_id = _create_org_user_job(db_session)

    user = db_session.get(User, user_id)
    assert user is not None
    db_session.delete(user)
    db_session.commit()

    assert db_session.scalar(
        select(func.count()).select_from(Job).where(Job.id == job_id)
    ) == 1
    assert db_session.scalar(
        select(Job.created_by_user_id).where(Job.id == job_id)
    ) is None
    assert db_session.scalar(
        select(func.count()).select_from(Organization).where(Organization.id == org_id)
    ) == 1


def test_auth_migration_backfills_existing_users_and_roundtrips(
    alembic_config,
    test_engine,
):
    org_id = uuid.uuid4()
    user_id = uuid.uuid4()
    email = f"legacy-{uuid.uuid4().hex[:8]}@example.com"
    created_at = datetime(2025, 1, 2, 3, 4, 5, tzinfo=timezone.utc)
    new_tables = {"auth_otps", "user_sessions", "auth_rate_limits"}
    try:
        command.downgrade(alembic_config, "0009_notifications")
        inspector = inspect(test_engine)
        assert new_tables.isdisjoint(set(inspector.get_table_names()))
        user_columns = {
            column["name"] for column in inspector.get_columns("users")
        }
        assert "email_verified_at" not in user_columns
        assert "token_version" not in user_columns

        with test_engine.begin() as connection:
            connection.execute(
                text(
                    "INSERT INTO organizations (id, name, created_at) "
                    "VALUES (:id, :name, :created_at)"
                ),
                {"id": org_id, "name": "Legacy Org", "created_at": created_at},
            )
            connection.execute(
                text(
                    "INSERT INTO users "
                    "(id, org_id, email, password_hash, role, created_at, updated_at) "
                    "VALUES (:id, :org_id, :email, :password_hash, :role, "
                    ":created_at, :created_at)"
                ),
                {
                    "id": user_id,
                    "org_id": org_id,
                    "email": email,
                    "password_hash": "legacy-hash",
                    "role": "admin",
                    "created_at": created_at,
                },
            )

        command.upgrade(alembic_config, "head")
        inspector = inspect(test_engine)
        assert new_tables <= set(inspector.get_table_names())
        with test_engine.connect() as connection:
            row = connection.execute(
                text(
                    "SELECT email_verified_at, token_version FROM users "
                    "WHERE id = :id"
                ),
                {"id": user_id},
            ).one()
        assert row.email_verified_at == created_at
        assert row.token_version == 1

        command.downgrade(alembic_config, "0009_notifications")
        inspector = inspect(test_engine)
        assert new_tables.isdisjoint(set(inspector.get_table_names()))
        user_columns = {
            column["name"] for column in inspector.get_columns("users")
        }
        assert "email_verified_at" not in user_columns
        assert "token_version" not in user_columns
    finally:
        command.upgrade(alembic_config, "head")
        with test_engine.begin() as connection:
            connection.execute(
                text("DELETE FROM organizations WHERE id = :id"),
                {"id": org_id},
            )


def test_downgrade_removes_tables_but_keeps_vector_extension(
    alembic_config,
    test_engine,
):
    try:
        command.downgrade(alembic_config, "base")
        table_names = set(inspect(test_engine).get_table_names())
        assert APP_TABLES.isdisjoint(table_names)

        with test_engine.connect() as connection:
            extension = connection.execute(
                text("SELECT 1 FROM pg_extension WHERE extname = 'vector'")
            ).scalar_one()
            assert extension == 1
    finally:
        command.upgrade(alembic_config, "head")

    table_names = set(inspect(test_engine).get_table_names())
    assert APP_TABLES <= table_names
