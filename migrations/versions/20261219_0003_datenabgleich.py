"""Datenabgleich mit dem Markt: reconcile_runs und reconcile_findings (mi.models_data, Job data.reconcile).

Revision ID: 0003
Revises: 0001
Erstellt: 2026-12-19
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "reconcile_runs",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("started_at", sa.DateTime(), nullable=False),
        sa.Column("finished_at", sa.DateTime(), nullable=True),
        sa.Column("trigger", sa.String(length=32), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("checks", sa.Integer(), nullable=False),
        sa.Column("ok", sa.Integer(), nullable=False),
        sa.Column("notices", sa.Integer(), nullable=False),
        sa.Column("warnings", sa.Integer(), nullable=False),
        sa.Column("errors", sa.Integer(), nullable=False),
        sa.Column("skipped", sa.Integer(), nullable=False),
        sa.Column("summary", sa.JSON(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_reconcile_runs_started_at"), "reconcile_runs", ["started_at"], unique=False)
    op.create_table(
        "reconcile_findings",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("run_id", sa.Integer(), nullable=False),
        sa.Column("check", sa.String(length=48), nullable=False),
        sa.Column("instrument_id", sa.Integer(), nullable=True),
        sa.Column("ticker", sa.String(length=48), nullable=True),
        sa.Column("severity", sa.String(length=12), nullable=False),
        sa.Column("source_a", sa.String(length=96), nullable=True),
        sa.Column("value_a", sa.Float(), nullable=True),
        sa.Column("source_b", sa.String(length=96), nullable=True),
        sa.Column("value_b", sa.Float(), nullable=True),
        sa.Column("diff_abs", sa.Float(), nullable=True),
        sa.Column("diff_rel", sa.Float(), nullable=True),
        sa.Column("tolerance", sa.Float(), nullable=True),
        sa.Column("as_of", sa.DateTime(), nullable=True),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("details", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(["run_id"], ["reconcile_runs.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_reconcile_findings_run_id"), "reconcile_findings", ["run_id"], unique=False)
    op.create_index(op.f("ix_reconcile_findings_check"), "reconcile_findings", ["check"], unique=False)
    op.create_index(op.f("ix_reconcile_findings_instrument_id"), "reconcile_findings", ["instrument_id"], unique=False)
    op.create_index(op.f("ix_reconcile_findings_severity"), "reconcile_findings", ["severity"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_reconcile_findings_severity"), table_name="reconcile_findings")
    op.drop_index(op.f("ix_reconcile_findings_instrument_id"), table_name="reconcile_findings")
    op.drop_index(op.f("ix_reconcile_findings_check"), table_name="reconcile_findings")
    op.drop_index(op.f("ix_reconcile_findings_run_id"), table_name="reconcile_findings")
    op.drop_table("reconcile_findings")
    op.drop_index(op.f("ix_reconcile_runs_started_at"), table_name="reconcile_runs")
    op.drop_table("reconcile_runs")
