"""add recruiter workflow applications and decision history

Revision ID: 0006_recruiter_workflow
Revises: 0005_job_credentials
Create Date: 2026-12-19

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0006_recruiter_workflow"
down_revision: str | None = "0005_job_credentials"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

APPLICATION_STATUSES = (
    "'new', 'shortlisted', 'interview', 'selected', "
    "'hired', 'rejected', 'withdrawn'"
)
HISTORY_ACTIONS = (
    "'shortlist_added', 'shortlist_removed', 'status_updated', "
    "'move_to_interview', 'select', 'reject', 'hire', 'withdraw'"
)


def upgrade() -> None:
    op.create_table(
        "candidate_applications",
        sa.Column(
            "id",
            sa.Uuid(),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("org_id", sa.Uuid(), nullable=False),
        sa.Column("job_id", sa.Uuid(), nullable=False),
        sa.Column("candidate_id", sa.Uuid(), nullable=False),
        sa.Column(
            "status",
            sa.String(length=20),
            server_default=sa.text("'new'"),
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
            f"status IN ({APPLICATION_STATUSES})",
            name=op.f("ck_candidate_applications_status_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["candidate_id"],
            ["candidates.id"],
            name=op.f(
                "fk_candidate_applications_candidate_id_candidates"
            ),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["job_id"],
            ["jobs.id"],
            name=op.f("fk_candidate_applications_job_id_jobs"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["org_id"],
            ["organizations.id"],
            name=op.f("fk_candidate_applications_org_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_candidate_applications")),
        sa.UniqueConstraint(
            "job_id",
            "candidate_id",
            name=op.f("uq_candidate_applications_job_candidate"),
        ),
    )
    op.create_index(
        op.f("ix_candidate_applications_org_id"),
        "candidate_applications",
        ["org_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_candidate_applications_job_id"),
        "candidate_applications",
        ["job_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_candidate_applications_candidate_id"),
        "candidate_applications",
        ["candidate_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_candidate_applications_job_status"),
        "candidate_applications",
        ["job_id", "status"],
        unique=False,
    )

    op.create_table(
        "candidate_application_history",
        sa.Column(
            "id",
            sa.Uuid(),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("org_id", sa.Uuid(), nullable=False),
        sa.Column("job_id", sa.Uuid(), nullable=False),
        sa.Column("candidate_id", sa.Uuid(), nullable=False),
        sa.Column("previous_status", sa.String(length=20), nullable=False),
        sa.Column("new_status", sa.String(length=20), nullable=False),
        sa.Column("action", sa.String(length=30), nullable=False),
        sa.Column("reason", sa.String(length=1000), nullable=True),
        sa.Column("recruiter_user_id", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            f"previous_status IN ({APPLICATION_STATUSES})",
            name=op.f(
                "ck_candidate_application_history_previous_status_valid"
            ),
        ),
        sa.CheckConstraint(
            f"new_status IN ({APPLICATION_STATUSES})",
            name=op.f("ck_candidate_application_history_new_status_valid"),
        ),
        sa.CheckConstraint(
            f"action IN ({HISTORY_ACTIONS})",
            name=op.f("ck_candidate_application_history_action_valid"),
        ),
        sa.CheckConstraint(
            "previous_status <> new_status",
            name=op.f("ck_candidate_application_history_status_changed"),
        ),
        sa.ForeignKeyConstraint(
            ["candidate_id"],
            ["candidates.id"],
            name=op.f(
                "fk_candidate_application_history_candidate_id_candidates"
            ),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["job_id"],
            ["jobs.id"],
            name=op.f("fk_candidate_application_history_job_id_jobs"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["org_id"],
            ["organizations.id"],
            name=op.f("fk_candidate_application_history_org_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint(
            "id", name=op.f("pk_candidate_application_history")
        ),
    )
    op.create_index(
        op.f("ix_candidate_application_history_org_id"),
        "candidate_application_history",
        ["org_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_candidate_application_history_job_id"),
        "candidate_application_history",
        ["job_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_candidate_application_history_candidate_id"),
        "candidate_application_history",
        ["candidate_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_candidate_application_history_recruiter_user_id"),
        "candidate_application_history",
        ["recruiter_user_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_candidate_application_history_job_candidate_created"),
        "candidate_application_history",
        ["job_id", "candidate_id", "created_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        op.f("ix_candidate_application_history_job_candidate_created"),
        table_name="candidate_application_history",
    )
    op.drop_index(
        op.f("ix_candidate_application_history_recruiter_user_id"),
        table_name="candidate_application_history",
    )
    op.drop_index(
        op.f("ix_candidate_application_history_candidate_id"),
        table_name="candidate_application_history",
    )
    op.drop_index(
        op.f("ix_candidate_application_history_job_id"),
        table_name="candidate_application_history",
    )
    op.drop_index(
        op.f("ix_candidate_application_history_org_id"),
        table_name="candidate_application_history",
    )
    op.drop_table("candidate_application_history")
    op.drop_index(
        op.f("ix_candidate_applications_job_status"),
        table_name="candidate_applications",
    )
    op.drop_index(
        op.f("ix_candidate_applications_candidate_id"),
        table_name="candidate_applications",
    )
    op.drop_index(
        op.f("ix_candidate_applications_job_id"),
        table_name="candidate_applications",
    )
    op.drop_index(
        op.f("ix_candidate_applications_org_id"),
        table_name="candidate_applications",
    )
    op.drop_table("candidate_applications")
