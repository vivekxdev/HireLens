"""add user is_active, candidate archived_at, team_invitations, and audit_logs

Revision ID: 0014_phase_d_ats_rbac_audit
Revises: 0013_phase_c_indexes
Create Date: 2026-12-26

"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0014_phase_d_ats_rbac_audit"
down_revision: str | None = "0013_phase_c_indexes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
    )
    op.add_column(
        "candidates",
        sa.Column(
            "archived_at",
            sa.DateTime(timezone=True),
            nullable=True,
        ),
    )
    op.create_index(
        "ix_candidates_org_archived_created",
        "candidates",
        ["org_id", "archived_at", "created_at"],
        if_not_exists=True,
    )

    op.create_table(
        "team_invitations",
        sa.Column(
            "id",
            sa.Uuid(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("org_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("email", sa.String(length=320), nullable=False),
        sa.Column("first_name", sa.String(length=100), nullable=True),
        sa.Column("role", sa.String(length=20), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("invited_by_user_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("rejected_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "role IN ('admin', 'recruiter')",
            name=op.f("ck_team_invitations_role_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["invited_by_user_id"],
            ["users.id"],
            name=op.f("fk_team_invitations_invited_by_user_id_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["org_id"],
            ["organizations.id"],
            name=op.f("fk_team_invitations_org_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_team_invitations")),
        sa.UniqueConstraint("token_hash", name="uq_team_invitations_token_hash"),
    )
    op.create_index(
        op.f("ix_team_invitations_org_id"),
        "team_invitations",
        ["org_id"],
    )
    op.create_index(
        "uq_team_invitations_active_org_email",
        "team_invitations",
        ["org_id", "email"],
        unique=True,
        postgresql_where=sa.text(
            "accepted_at IS NULL AND rejected_at IS NULL AND revoked_at IS NULL"
        ),
    )

    op.create_table(
        "audit_logs",
        sa.Column(
            "id",
            sa.Uuid(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("org_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("actor_user_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("action", sa.String(length=80), nullable=False),
        sa.Column("entity_type", sa.String(length=50), nullable=False),
        sa.Column("entity_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column(
            "metadata_json",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["actor_user_id"],
            ["users.id"],
            name=op.f("fk_audit_logs_actor_user_id_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["org_id"],
            ["organizations.id"],
            name=op.f("fk_audit_logs_org_id_organizations"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_audit_logs")),
    )
    op.create_index(op.f("ix_audit_logs_org_id"), "audit_logs", ["org_id"])
    op.create_index(
        op.f("ix_audit_logs_actor_user_id"),
        "audit_logs",
        ["actor_user_id"],
    )
    op.create_index(
        "ix_audit_logs_org_created",
        "audit_logs",
        ["org_id", "created_at"],
    )
    op.create_index(
        "ix_audit_logs_org_entity",
        "audit_logs",
        ["org_id", "entity_type", "entity_id"],
    )


def downgrade() -> None:
    op.drop_index("ix_audit_logs_org_entity", table_name="audit_logs", if_exists=True)
    op.drop_index("ix_audit_logs_org_created", table_name="audit_logs", if_exists=True)
    op.drop_index(op.f("ix_audit_logs_actor_user_id"), table_name="audit_logs", if_exists=True)
    op.drop_index(op.f("ix_audit_logs_org_id"), table_name="audit_logs", if_exists=True)
    op.drop_table("audit_logs")

    op.drop_index(
        "uq_team_invitations_active_org_email",
        table_name="team_invitations",
        if_exists=True,
    )
    op.drop_index(
        op.f("ix_team_invitations_org_id"),
        table_name="team_invitations",
        if_exists=True,
    )
    op.drop_table("team_invitations")

    op.drop_index(
        "ix_candidates_org_archived_created",
        table_name="candidates",
        if_exists=True,
    )
    op.drop_column("candidates", "archived_at")
    op.drop_column("users", "is_active")
