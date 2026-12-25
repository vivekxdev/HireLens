"""add nullable first_name to users

Revision ID: 0012_user_first_name
Revises: 0011_notification_types
Create Date: 2026-12-25

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0012_user_first_name"
down_revision: str | None = "0011_notification_types"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("first_name", sa.String(length=100), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("users", "first_name")
