"""add job detail fields and archive flag

Revision ID: 0002_job_details
Revises: 0001_initial_schema
Create Date: 2026-12-16

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0002_job_details"
down_revision: str | None = "0001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "jobs",
        sa.Column("department", sa.String(length=100), nullable=True),
    )
    op.add_column(
        "jobs",
        sa.Column("location", sa.String(length=150), nullable=True),
    )
    op.add_column(
        "jobs",
        sa.Column("employment_type", sa.String(length=20), nullable=True),
    )
    op.add_column(
        "jobs",
        sa.Column("experience_min", sa.Integer(), nullable=True),
    )
    op.add_column(
        "jobs",
        sa.Column("experience_max", sa.Integer(), nullable=True),
    )
    op.add_column(
        "jobs",
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_check_constraint(
        op.f("ck_jobs_employment_type_valid"),
        "jobs",
        "employment_type IS NULL OR employment_type IN "
        "('full_time', 'part_time', 'contract', 'internship', 'temporary')",
    )
    op.create_check_constraint(
        op.f("ck_jobs_experience_min_nonnegative"),
        "jobs",
        "experience_min IS NULL OR experience_min >= 0",
    )
    op.create_check_constraint(
        op.f("ck_jobs_experience_max_nonnegative"),
        "jobs",
        "experience_max IS NULL OR experience_max >= 0",
    )
    op.create_check_constraint(
        op.f("ck_jobs_experience_range_valid"),
        "jobs",
        "experience_min IS NULL OR experience_max IS NULL "
        "OR experience_max >= experience_min",
    )
    op.add_column(
        "job_requirements",
        sa.Column("category", sa.String(length=100), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("job_requirements", "category")
    op.drop_constraint(
        op.f("ck_jobs_experience_range_valid"), "jobs", type_="check"
    )
    op.drop_constraint(
        op.f("ck_jobs_experience_max_nonnegative"), "jobs", type_="check"
    )
    op.drop_constraint(
        op.f("ck_jobs_experience_min_nonnegative"), "jobs", type_="check"
    )
    op.drop_constraint(
        op.f("ck_jobs_employment_type_valid"), "jobs", type_="check"
    )
    op.drop_column("jobs", "archived_at")
    op.drop_column("jobs", "experience_max")
    op.drop_column("jobs", "experience_min")
    op.drop_column("jobs", "employment_type")
    op.drop_column("jobs", "location")
    op.drop_column("jobs", "department")
