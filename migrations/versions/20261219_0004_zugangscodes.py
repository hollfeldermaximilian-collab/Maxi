"""Börsenpass: Einmal-Zugangscodes für die private Seite (mi.models_platform.AccessCode).

Revision ID: 0004
Revises: 0003
Erstellt: 2026-12-19
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "access_codes",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("code_hash", sa.String(length=64), nullable=False),
        sa.Column("code_enc", sa.String(length=255), nullable=True),
        sa.Column("hint", sa.String(length=8), nullable=False),
        sa.Column("label", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("created_by", sa.Integer(), nullable=True),
        sa.Column("redeemed_at", sa.DateTime(), nullable=True),
        sa.Column("user_id", sa.Integer(), nullable=True),
        sa.Column("revoked_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_access_codes_code_hash"), "access_codes", ["code_hash"], unique=True)
    op.create_index(op.f("ix_access_codes_user_id"), "access_codes", ["user_id"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_access_codes_user_id"), table_name="access_codes")
    op.drop_index(op.f("ix_access_codes_code_hash"), table_name="access_codes")
    op.drop_table("access_codes")
