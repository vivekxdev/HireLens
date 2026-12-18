"""add resume extraction history table

Revision ID: 0004_resume_extractions
Revises: 0003_resume_uploads
Create Date: 2026-12-17

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "0004_resume_extractions"
down_revision: str | None = "0003_resume_uploads"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "resume_extractions",
        sa.Column(
            "id",
            sa.Uuid(),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("org_id", sa.Uuid(), nullable=False),
        sa.Column("resume_id", sa.Uuid(), nullable=False),
        sa.Column(
            "extraction_status",
            sa.String(length=20),
            server_default=sa.text("'pending'"),
            nullable=False,
        ),
        sa.Column(
            "structured_data",
            postgresql.JSONB(astext_type=sa.Text(), none_as_null=True),
            nullable=True,
        ),
        sa.Column("model_name", sa.String(length=100), nullable=False),
        sa.Column("prompt_version", sa.String(length=50), nullable=False),
        sa.Column("input_tokens", sa.Integer(), nullable=True),
        sa.Column("output_tokens", sa.Integer(), nullable=True),
        sa.Column("total_tokens", sa.Integer(), nullable=True),
        sa.Column("estimated_cost", sa.Numeric(precision=12, scale=6), nullable=True),
        sa.Column("processing_duration_ms", sa.Integer(), nullable=True),
        sa.Column(
            "attempt_number",
            sa.Integer(),
            server_default=sa.text("1"),
            nullable=False,
        ),
        sa.Column("error_category", sa.String(length=50), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "extraction_status IN ('pending', 'processing', 'completed', 'failed')",
            name=op.f("ck_resume_extractions_status_valid"),
        ),
        sa.CheckConstraint(
            "(input_tokens IS NULL OR input_tokens >= 0) AND "
            "(output_tokens IS NULL OR output_tokens >= 0) AND "
            "(total_tokens IS NULL OR total_tokens >= 0)",
            name=op.f("ck_resume_extractions_tokens_nonnegative"),
        ),
        sa.CheckConstraint(
            "estimated_cost IS NULL OR estimated_cost >= 0",
            name=op.f("ck_resume_extractions_estimated_cost_nonnegative"),
        ),
        sa.CheckConstraint(
            "processing_duration_ms IS NULL OR processing_duration_ms >= 0",
            name=op.f("ck_resume_extractions_duration_nonnegative"),
        ),
        sa.CheckConstraint(
            "attempt_number > 0",
            name=op.f("ck_resume_extractions_attempt_number_positive"),
        ),
        sa.CheckConstraint(
            "(extraction_status = 'completed') = (structured_data IS NOT NULL)",
            name=op.f("ck_resume_extractions_structured_data_completed"),
        ),
        sa.CheckConstraint(
            "(extraction_status = 'failed') = (error_category IS NOT NULL)",
            name=op.f("ck_resume_extractions_error_category_failed"),
        ),
        sa.ForeignKeyConstraint(
            ["org_id"],
            ["organizations.id"],
            name=op.f("fk_resume_extractions_org_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["resume_id"],
            ["resumes.id"],
            name=op.f("fk_resume_extractions_resume_id_resumes"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_resume_extractions")),
        sa.UniqueConstraint(
            "resume_id",
            "attempt_number",
            name=op.f("uq_resume_extractions_resume_attempt"),
        ),
    )
    op.create_index(
        op.f("ix_resume_extractions_org_id"),
        "resume_extractions",
        ["org_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_resume_extractions_resume_id"),
        "resume_extractions",
        ["resume_id"],
        unique=False,
    )
    op.create_index(
        "ix_resume_extractions_resume_created",
        "resume_extractions",
        ["resume_id", "created_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        "ix_resume_extractions_resume_created",
        table_name="resume_extractions",
    )
    op.drop_index(
        op.f("ix_resume_extractions_resume_id"),
        table_name="resume_extractions",
    )
    op.drop_index(
        op.f("ix_resume_extractions_org_id"),
        table_name="resume_extractions",
    )
    op.drop_table("resume_extractions")
