"""add interviews and interview feedback tables

Revision ID: 0007_interviews_and_feedback
Revises: 0006_recruiter_workflow
Create Date: 2026-12-22

"""
from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0007_interviews_and_feedback"
down_revision: str | None = "0006_recruiter_workflow"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

INTERVIEW_ROUNDS = (
    "'screening', 'technical', 'system_design', "
    "'behavioral', 'managerial', 'final', 'other'"
)
INTERVIEW_TYPES = "'video', 'phone', 'in_person', 'panel', 'technical_test'"
INTERVIEW_STATUSES = "'scheduled', 'completed', 'cancelled', 'no_show'"
RECOMMENDATIONS = (
    "'strong_hire', 'hire', 'neutral', 'no_hire', 'strong_no_hire'"
)


def upgrade() -> None:
    op.create_table(
        "interviews",
        sa.Column(
            "id",
            sa.Uuid(),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("org_id", sa.Uuid(), nullable=False),
        sa.Column("candidate_id", sa.Uuid(), nullable=False),
        sa.Column("job_id", sa.Uuid(), nullable=False),
        sa.Column("interviewer_user_id", sa.Uuid(), nullable=True),
        sa.Column("created_by_user_id", sa.Uuid(), nullable=True),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column(
            "interview_round",
            sa.String(length=30),
            server_default=sa.text("'screening'"),
            nullable=False,
        ),
        sa.Column(
            "interview_type",
            sa.String(length=20),
            server_default=sa.text("'video'"),
            nullable=False,
        ),
        sa.Column("scheduled_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "duration_minutes",
            sa.Integer(),
            server_default=sa.text("60"),
            nullable=False,
        ),
        sa.Column(
            "status",
            sa.String(length=20),
            server_default=sa.text("'scheduled'"),
            nullable=False,
        ),
        sa.Column("location_or_link", sa.String(length=500), nullable=True),
        sa.Column("notes", sa.String(length=2000), nullable=True),
        sa.Column("cancellation_reason", sa.String(length=500), nullable=True),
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
            f"interview_round IN ({INTERVIEW_ROUNDS})",
            name=op.f("ck_interviews_interview_round_valid"),
        ),
        sa.CheckConstraint(
            f"interview_type IN ({INTERVIEW_TYPES})",
            name=op.f("ck_interviews_interview_type_valid"),
        ),
        sa.CheckConstraint(
            f"status IN ({INTERVIEW_STATUSES})",
            name=op.f("ck_interviews_status_valid"),
        ),
        sa.CheckConstraint(
            "duration_minutes >= 15 AND duration_minutes <= 480",
            name=op.f("ck_interviews_duration_minutes_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["candidate_id"],
            ["candidates.id"],
            name=op.f("fk_interviews_candidate_id_candidates"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"],
            ["users.id"],
            name=op.f("fk_interviews_created_by_user_id_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["interviewer_user_id"],
            ["users.id"],
            name=op.f("fk_interviews_interviewer_user_id_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["job_id"],
            ["jobs.id"],
            name=op.f("fk_interviews_job_id_jobs"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["org_id"],
            ["organizations.id"],
            name=op.f("fk_interviews_org_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_interviews")),
    )
    op.create_index(
        op.f("ix_interviews_org_id"), "interviews", ["org_id"], unique=False
    )
    op.create_index(
        op.f("ix_interviews_candidate_id"),
        "interviews",
        ["candidate_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_interviews_job_id"), "interviews", ["job_id"], unique=False
    )
    op.create_index(
        op.f("ix_interviews_interviewer_user_id"),
        "interviews",
        ["interviewer_user_id"],
        unique=False,
    )
    op.create_index(
        "ix_interviews_org_scheduled",
        "interviews",
        ["org_id", "scheduled_at"],
        unique=False,
    )
    op.create_index(
        "ix_interviews_org_status",
        "interviews",
        ["org_id", "status"],
        unique=False,
    )
    op.create_index(
        "ix_interviews_job_candidate",
        "interviews",
        ["job_id", "candidate_id"],
        unique=False,
    )

    op.create_table(
        "interview_feedback",
        sa.Column(
            "id",
            sa.Uuid(),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("org_id", sa.Uuid(), nullable=False),
        sa.Column("interview_id", sa.Uuid(), nullable=False),
        sa.Column("reviewer_user_id", sa.Uuid(), nullable=True),
        sa.Column("technical_skills_rating", sa.Integer(), nullable=False),
        sa.Column("communication_rating", sa.Integer(), nullable=False),
        sa.Column("problem_solving_rating", sa.Integer(), nullable=False),
        sa.Column("overall_rating", sa.Integer(), nullable=False),
        sa.Column("strengths", sa.Text(), nullable=True),
        sa.Column("weaknesses", sa.Text(), nullable=True),
        sa.Column("comments", sa.Text(), nullable=True),
        sa.Column("recommendation", sa.String(length=20), nullable=False),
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
            "technical_skills_rating >= 1 AND technical_skills_rating <= 5",
            name=op.f("ck_interview_feedback_technical_rating_valid"),
        ),
        sa.CheckConstraint(
            "communication_rating >= 1 AND communication_rating <= 5",
            name=op.f("ck_interview_feedback_communication_rating_valid"),
        ),
        sa.CheckConstraint(
            "problem_solving_rating >= 1 AND problem_solving_rating <= 5",
            name=op.f("ck_interview_feedback_problem_solving_rating_valid"),
        ),
        sa.CheckConstraint(
            "overall_rating >= 1 AND overall_rating <= 5",
            name=op.f("ck_interview_feedback_overall_rating_valid"),
        ),
        sa.CheckConstraint(
            f"recommendation IN ({RECOMMENDATIONS})",
            name=op.f("ck_interview_feedback_recommendation_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["interview_id"],
            ["interviews.id"],
            name=op.f("fk_interview_feedback_interview_id_interviews"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["org_id"],
            ["organizations.id"],
            name=op.f("fk_interview_feedback_org_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["reviewer_user_id"],
            ["users.id"],
            name=op.f("fk_interview_feedback_reviewer_user_id_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_interview_feedback")),
        sa.UniqueConstraint(
            "interview_id",
            "reviewer_user_id",
            name=op.f("uq_interview_feedback_interview_reviewer"),
        ),
    )
    op.create_index(
        op.f("ix_interview_feedback_org_id"),
        "interview_feedback",
        ["org_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_interview_feedback_interview_id"),
        "interview_feedback",
        ["interview_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_interview_feedback_reviewer_user_id"),
        "interview_feedback",
        ["reviewer_user_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        op.f("ix_interview_feedback_reviewer_user_id"),
        table_name="interview_feedback",
    )
    op.drop_index(
        op.f("ix_interview_feedback_interview_id"),
        table_name="interview_feedback",
    )
    op.drop_index(
        op.f("ix_interview_feedback_org_id"),
        table_name="interview_feedback",
    )
    op.drop_table("interview_feedback")
    op.drop_index("ix_interviews_job_candidate", table_name="interviews")
    op.drop_index("ix_interviews_org_status", table_name="interviews")
    op.drop_index("ix_interviews_org_scheduled", table_name="interviews")
    op.drop_index(
        op.f("ix_interviews_interviewer_user_id"), table_name="interviews"
    )
    op.drop_index(op.f("ix_interviews_job_id"), table_name="interviews")
    op.drop_index(op.f("ix_interviews_candidate_id"), table_name="interviews")
    op.drop_index(op.f("ix_interviews_org_id"), table_name="interviews")
    op.drop_table("interviews")
