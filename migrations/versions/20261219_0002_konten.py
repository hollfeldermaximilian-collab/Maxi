"""Öffentliche Konten: E-Mail-Bestätigung, Einwilligungen, Einmal-Token, Fremdschlüssel je Nutzer.

* users: email_verified_at, terms_version, privacy_version, consented_at; E-Mail kleingeschrieben
  und eindeutig (ix_users_email). Bestehende Konten (per CLI angelegt) gelten als bestätigt.
* account_tokens: Hashes der Bestätigungs-/Zurücksetzen-Links.
* alerts.user_id, dcf_models.user_id, backtest_runs.user_id: Fremdschlüssel auf users.id mit
  ON DELETE CASCADE. Bestehende Zeilen ohne Konto werden dem ersten Eigentümer zugeordnet
  (Alarme aus Regeln dem Regel-Konto; reine System-/Datenalarme bleiben ohne Konto =
  nur Eigentümer/Admin sichtbar). Verwaiste Verweise werden bereinigt.

Läuft auf SQLite (Batch-Modus, Tabellen werden neu aufgebaut) und PostgreSQL.

Revision ID: 0002
Revises: 0001
Erstellt: 2026-12-19
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

FK_TABLES = ("alerts", "dcf_models", "backtest_runs")


def _fk_name(table: str) -> str:
    return f"fk_{table}_user_id_users"


def _first_owner(conn) -> int | None:
    row = conn.execute(sa.text("SELECT id FROM users WHERE role = 'owner' ORDER BY id LIMIT 1")).first()
    if row is None:
        row = conn.execute(sa.text("SELECT id FROM users ORDER BY id LIMIT 1")).first()
    return int(row[0]) if row else None


def upgrade() -> None:
    conn = op.get_bind()

    # ---------------------------------------------------------------- users
    with op.batch_alter_table("users") as b:
        b.add_column(sa.Column("email_verified_at", sa.DateTime(), nullable=True))
        b.add_column(sa.Column("terms_version", sa.String(length=16), nullable=True))
        b.add_column(sa.Column("privacy_version", sa.String(length=16), nullable=True))
        b.add_column(sa.Column("consented_at", sa.DateTime(), nullable=True))
    # E-Mail normalisieren; Dubletten (nur theoretisch möglich) behalten die Adresse beim ältesten Konto
    conn.execute(sa.text("UPDATE users SET email = NULL WHERE email IS NOT NULL AND TRIM(email) = ''"))
    conn.execute(sa.text("UPDATE users SET email = LOWER(TRIM(email)) WHERE email IS NOT NULL"))
    seen: set[str] = set()
    for uid, email in conn.execute(sa.text("SELECT id, email FROM users WHERE email IS NOT NULL ORDER BY id")).all():
        if email in seen:
            conn.execute(sa.text("UPDATE users SET email = NULL WHERE id = :i"), {"i": uid})
        seen.add(email)
    # Bisherige Konten wurden vom Betreiber per CLI angelegt → gelten als bestätigt
    conn.execute(sa.text("UPDATE users SET email_verified_at = created_at WHERE email_verified_at IS NULL"))
    op.create_index(op.f("ix_users_email"), "users", ["email"], unique=True)

    # ---------------------------------------------------------------- account_tokens
    op.create_table(
        "account_tokens",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("used_at", sa.DateTime(), nullable=True),
        sa.Column("meta", sa.JSON(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_account_tokens_user_id"), "account_tokens", ["user_id"], unique=False)
    op.create_index(op.f("ix_account_tokens_token_hash"), "account_tokens", ["token_hash"], unique=True)

    # ---------------------------------------------------------------- Zuordnung bestehender Zeilen
    owner = _first_owner(conn)
    for t in FK_TABLES:  # verwaiste Verweise (Konto existiert nicht mehr)
        conn.execute(sa.text(f"UPDATE {t} SET user_id = NULL WHERE user_id IS NOT NULL "
                             f"AND user_id NOT IN (SELECT id FROM users)"))
    # Alarme aus Regeln gehören dem Konto der Regel
    conn.execute(sa.text("UPDATE alerts SET user_id = (SELECT r.user_id FROM alert_rules r WHERE r.id = alerts.rule_id) "
                         "WHERE user_id IS NULL AND rule_id IS NOT NULL "
                         "AND rule_id IN (SELECT id FROM alert_rules)"))
    if owner is not None:
        for t in ("dcf_models", "backtest_runs"):
            conn.execute(sa.text(f"UPDATE {t} SET user_id = :o WHERE user_id IS NULL"), {"o": owner})

    # ---------------------------------------------------------------- Fremdschlüssel
    for t in FK_TABLES:
        with op.batch_alter_table(t) as b:
            b.create_foreign_key(_fk_name(t), "users", ["user_id"], ["id"], ondelete="CASCADE")


def downgrade() -> None:
    for t in FK_TABLES:
        with op.batch_alter_table(t) as b:
            b.drop_constraint(_fk_name(t), type_="foreignkey")
    op.drop_index(op.f("ix_account_tokens_token_hash"), table_name="account_tokens")
    op.drop_index(op.f("ix_account_tokens_user_id"), table_name="account_tokens")
    op.drop_table("account_tokens")
    op.drop_index(op.f("ix_users_email"), table_name="users")
    with op.batch_alter_table("users") as b:
        b.drop_column("consented_at")
        b.drop_column("privacy_version")
        b.drop_column("terms_version")
        b.drop_column("email_verified_at")
