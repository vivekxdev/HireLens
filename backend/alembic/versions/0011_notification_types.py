"""extend notification types

Revision ID: 0011_notification_types
Revises: 0010_auth_verification
Create Date: 2026-12-22

"""
from collections.abc import Sequence

from alembic import op

revision: str = "0011_notification_types"
down_revision: str | None = "0010_auth_verification"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OLD_TYPES = (
    "'interview_scheduled', 'interview_rescheduled', 'interview_cancelled', "
    "'interview_completed', 'interview_no_show', "
    "'candidate_shortlisted', 'candidate_removed_from_shortlist', "
    "'candidate_status_changed', 'hiring_decision_recorded', "
    "'job_created', 'job_status_changed', 'job_archived'"
)

NEW_TYPES = (
    "'interview_scheduled', 'interview_rescheduled', 'interview_cancelled', "
    "'interview_completed', 'interview_no_show', "
    "'candidate_added', 'candidate_shortlisted', "
    "'candidate_removed_from_shortlist', 'candidate_status_changed', "
    "'hiring_decision_recorded', "
    "'resume_processing_completed', 'resume_processing_failed', "
    "'job_created', 'job_status_changed', 'job_archived', "
    "'team_member_added'"
)


def upgrade() -> None:
    op.drop_constraint(
        op.f("ck_notifications_type_valid"),
        "notifications",
        type_="check",
    )
    op.create_check_constraint(
        op.f("ck_notifications_type_valid"),
        "notifications",
        f"notification_type IN ({NEW_TYPES})",
    )


def downgrade() -> None:
    op.drop_constraint(
        op.f("ck_notifications_type_valid"),
        "notifications",
        type_="check",
    )
    op.create_check_constraint(
        op.f("ck_notifications_type_valid"),
        "notifications",
        f"notification_type IN ({OLD_TYPES})",
    )
