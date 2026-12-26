"""add justified composite and gin indexes for Phase C

Revision ID: 0013_phase_c_indexes
Revises: 0012_user_first_name
Create Date: 2026-12-26

"""
from collections.abc import Sequence

from alembic import op

revision: str = "0013_phase_c_indexes"
down_revision: str | None = "0012_user_first_name"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index(
        "ix_jobs_org_archived_status_created",
        "jobs",
        ["org_id", "archived_at", "status", "created_at"],
        if_not_exists=True,
    )
    op.create_index(
        "ix_candidates_org_created",
        "candidates",
        ["org_id", "created_at"],
        if_not_exists=True,
    )
    op.create_index(
        "ix_resumes_org_candidate",
        "resumes",
        ["org_id", "candidate_id"],
        if_not_exists=True,
    )
    op.create_index(
        "ix_resume_extractions_structured_data_gin",
        "resume_extractions",
        ["structured_data"],
        postgresql_using="gin",
        if_not_exists=True,
    )
    op.create_index(
        "ix_user_sessions_expires_at",
        "user_sessions",
        ["expires_at"],
        if_not_exists=True,
    )


def downgrade() -> None:
    op.drop_index("ix_user_sessions_expires_at", table_name="user_sessions", if_exists=True)
    op.drop_index(
        "ix_resume_extractions_structured_data_gin",
        table_name="resume_extractions",
        if_exists=True,
    )
    op.drop_index("ix_resumes_org_candidate", table_name="resumes", if_exists=True)
    op.drop_index("ix_candidates_org_created", table_name="candidates", if_exists=True)
    op.drop_index("ix_jobs_org_archived_status_created", table_name="jobs", if_exists=True)
