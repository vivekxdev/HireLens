"""add candidate, resume, and upload batch tables

Revision ID: 0003_resume_uploads
Revises: 0002_job_details
Create Date: 2026-12-16

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0003_resume_uploads"
down_revision: str | None = "0002_job_details"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "candidates",
        sa.Column(
            "id",
            sa.Uuid(),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("org_id", sa.Uuid(), nullable=False),
        sa.Column("full_name", sa.String(length=255), nullable=True),
        sa.Column("email", sa.String(length=320), nullable=True),
        sa.Column("phone", sa.String(length=50), nullable=True),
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
        sa.ForeignKeyConstraint(
            ["org_id"],
            ["organizations.id"],
            name=op.f("fk_candidates_org_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_candidates")),
    )
    op.create_index(op.f("ix_candidates_org_id"), "candidates", ["org_id"], unique=False)

    op.create_table(
        "upload_batches",
        sa.Column(
            "id",
            sa.Uuid(),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("org_id", sa.Uuid(), nullable=False),
        sa.Column("job_id", sa.Uuid(), nullable=False),
        sa.Column("uploaded_by_user_id", sa.Uuid(), nullable=True),
        sa.Column(
            "total_files",
            sa.Integer(),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.Column(
            "accepted_files",
            sa.Integer(),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.Column(
            "rejected_files",
            sa.Integer(),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.Column(
            "completed_files",
            sa.Integer(),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.Column(
            "failed_files",
            sa.Integer(),
            server_default=sa.text("0"),
            nullable=False,
        ),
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
            "total_files >= 0 AND accepted_files >= 0 AND rejected_files >= 0 "
            "AND completed_files >= 0 AND failed_files >= 0",
            name=op.f("ck_upload_batches_counts_nonnegative"),
        ),
        sa.CheckConstraint(
            "total_files = accepted_files + rejected_files",
            name=op.f("ck_upload_batches_totals_consistent"),
        ),
        sa.CheckConstraint(
            "completed_files + failed_files <= accepted_files",
            name=op.f("ck_upload_batches_progress_within_accepted"),
        ),
        sa.ForeignKeyConstraint(
            ["job_id"],
            ["jobs.id"],
            name=op.f("fk_upload_batches_job_id_jobs"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["org_id"],
            ["organizations.id"],
            name=op.f("fk_upload_batches_org_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["uploaded_by_user_id"],
            ["users.id"],
            name=op.f("fk_upload_batches_uploaded_by_user_id_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_upload_batches")),
    )
    op.create_index(
        op.f("ix_upload_batches_org_id"),
        "upload_batches",
        ["org_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_upload_batches_job_id"),
        "upload_batches",
        ["job_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_upload_batches_uploaded_by_user_id"),
        "upload_batches",
        ["uploaded_by_user_id"],
        unique=False,
    )

    op.create_table(
        "resumes",
        sa.Column(
            "id",
            sa.Uuid(),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("org_id", sa.Uuid(), nullable=False),
        sa.Column("job_id", sa.Uuid(), nullable=False),
        sa.Column("candidate_id", sa.Uuid(), nullable=False),
        sa.Column("upload_batch_id", sa.Uuid(), nullable=True),
        sa.Column("original_filename", sa.String(length=255), nullable=False),
        sa.Column("storage_key", sa.String(length=500), nullable=False),
        sa.Column("file_size", sa.BigInteger(), nullable=False),
        sa.Column(
            "mime_type",
            sa.String(length=100),
            server_default=sa.text("'application/pdf'"),
            nullable=False,
        ),
        sa.Column("sha256_hash", sa.String(length=64), nullable=False),
        sa.Column(
            "processing_status",
            sa.String(length=20),
            server_default=sa.text("'pending'"),
            nullable=False,
        ),
        sa.Column("extracted_text", sa.Text(), nullable=True),
        sa.Column("extraction_error", sa.String(length=500), nullable=True),
        sa.Column("page_count", sa.Integer(), nullable=True),
        sa.Column(
            "processing_attempts",
            sa.Integer(),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.Column("processing_token", sa.String(length=64), nullable=True),
        sa.Column("processing_started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("processed_at", sa.DateTime(timezone=True), nullable=True),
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
            "processing_status IN ('pending', 'processing', 'completed', 'failed')",
            name=op.f("ck_resumes_status_valid"),
        ),
        sa.CheckConstraint(
            "file_size > 0",
            name=op.f("ck_resumes_file_size_positive"),
        ),
        sa.CheckConstraint(
            "page_count IS NULL OR page_count > 0",
            name=op.f("ck_resumes_page_count_positive"),
        ),
        sa.CheckConstraint(
            "processing_attempts >= 0",
            name=op.f("ck_resumes_processing_attempts_nonnegative"),
        ),
        sa.CheckConstraint(
            "char_length(sha256_hash) = 64",
            name=op.f("ck_resumes_sha256_length_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["candidate_id"],
            ["candidates.id"],
            name=op.f("fk_resumes_candidate_id_candidates"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["job_id"],
            ["jobs.id"],
            name=op.f("fk_resumes_job_id_jobs"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["org_id"],
            ["organizations.id"],
            name=op.f("fk_resumes_org_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["upload_batch_id"],
            ["upload_batches.id"],
            name=op.f("fk_resumes_upload_batch_id_upload_batches"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_resumes")),
        sa.UniqueConstraint("storage_key", name=op.f("uq_resumes_storage_key")),
        sa.UniqueConstraint(
            "org_id",
            "job_id",
            "sha256_hash",
            name=op.f("uq_resumes_org_job_sha256"),
        ),
    )
    op.create_index(op.f("ix_resumes_org_id"), "resumes", ["org_id"], unique=False)
    op.create_index(op.f("ix_resumes_job_id"), "resumes", ["job_id"], unique=False)
    op.create_index(
        op.f("ix_resumes_candidate_id"),
        "resumes",
        ["candidate_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_resumes_upload_batch_id"),
        "resumes",
        ["upload_batch_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_resumes_job_id_processing_status"),
        "resumes",
        ["job_id", "processing_status"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        op.f("ix_resumes_job_id_processing_status"),
        table_name="resumes",
    )
    op.drop_index(op.f("ix_resumes_upload_batch_id"), table_name="resumes")
    op.drop_index(op.f("ix_resumes_candidate_id"), table_name="resumes")
    op.drop_index(op.f("ix_resumes_job_id"), table_name="resumes")
    op.drop_index(op.f("ix_resumes_org_id"), table_name="resumes")
    op.drop_table("resumes")
    op.drop_index(
        op.f("ix_upload_batches_uploaded_by_user_id"),
        table_name="upload_batches",
    )
    op.drop_index(op.f("ix_upload_batches_job_id"), table_name="upload_batches")
    op.drop_index(op.f("ix_upload_batches_org_id"), table_name="upload_batches")
    op.drop_table("upload_batches")
    op.drop_index(op.f("ix_candidates_org_id"), table_name="candidates")
    op.drop_table("candidates")
