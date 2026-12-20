"""add job education and certification requirements

Revision ID: 0005_job_credentials
Revises: 0004_resume_extractions
Create Date: 2026-12-18

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0005_job_credentials"
down_revision: str | None = "0004_resume_extractions"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "jobs",
        sa.Column("education_min_level", sa.String(length=20), nullable=True),
    )
    op.add_column(
        "jobs",
        sa.Column(
            "required_certifications",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
    )
    op.create_check_constraint(
        op.f("ck_jobs_education_min_level_valid"),
        "jobs",
        "education_min_level IS NULL OR education_min_level IN "
        "('high_school', 'associate', 'bachelor', 'master', 'doctorate')",
    )
    op.create_check_constraint(
        op.f("ck_jobs_required_certifications_is_array"),
        "jobs",
        "jsonb_typeof(required_certifications) = 'array'",
    )


def downgrade() -> None:
    op.drop_constraint(
        op.f("ck_jobs_required_certifications_is_array"), "jobs", type_="check"
    )
    op.drop_constraint(
        op.f("ck_jobs_education_min_level_valid"), "jobs", type_="check"
    )
    op.drop_column("jobs", "required_certifications")
    op.drop_column("jobs", "education_min_level")
