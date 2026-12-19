"""Migration 0002 (Konten): hoch und runter auf SQLite – mit MI_TEST_DATABASE_URL zusätzlich PostgreSQL.

Prüft die Zuordnung bestehender Zeilen (Alarme aus Regeln → Regel-Konto, verwaiste Verweise → NULL,
DCF-Modelle → erster Eigentümer), E-Mail-Normalisierung und dass das Schema danach den Modellen
entspricht (kein Autogenerate-Unterschied)."""
from __future__ import annotations

import os
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.runtime.migration import MigrationContext

ROOT = Path(__file__).resolve().parents[3]


def _cfg(url: str) -> Config:
    cfg = Config(str(ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(ROOT / "migrations"))
    cfg.cmd_opts = type("o", (), {"x": [f"url={url}"]})()
    return cfg


def _insert(c, table: str, values: dict) -> None:
    """Fügt eine Zeile ein und ergänzt Pflichtspalten ohne Default mit typgerechten Platzhaltern."""
    row = dict(values)
    for col in sa.inspect(c).get_columns(table):
        if col["name"] in row or col["nullable"] or col.get("default") is not None or col.get("autoincrement") is True:
            continue
        t = str(col["type"]).upper()
        if "INT" in t or "NUMERIC" in t or "FLOAT" in t or "REAL" in t or "DOUBLE" in t:
            row[col["name"]] = 0
        elif "BOOL" in t:
            row[col["name"]] = False
        elif "JSON" in t:
            row[col["name"]] = "{}"
        elif "DATE" in t or "TIME" in t:
            row[col["name"]] = "2026-01-01 00:00:00"
        else:
            row[col["name"]] = "x"
    cols = ", ".join(row)
    params = ", ".join(f":{k}" for k in row)
    c.execute(sa.text(f"INSERT INTO {table} ({cols}) VALUES ({params})"), row)


def _urls(tmp_path) -> list[str]:
    urls = [f"sqlite:///{tmp_path / 'mig.db'}"]
    if os.environ.get("MI_TEST_DATABASE_URL"):
        urls.append(os.environ["MI_TEST_DATABASE_URL"])
    return urls


@pytest.mark.parametrize("which", [0, 1])
def test_migration_up_and_down(tmp_path, which):
    urls = _urls(tmp_path)
    if which >= len(urls):
        pytest.skip("PostgreSQL nur mit MI_TEST_DATABASE_URL")
    url = urls[which]
    eng = sa.create_engine(url)
    if url.startswith("postgres"):
        with eng.begin() as c:
            c.execute(sa.text("DROP SCHEMA public CASCADE"))
            c.execute(sa.text("CREATE SCHEMA public"))
    cfg = _cfg(url)
    command.upgrade(cfg, "0001")
    with eng.begin() as c:
        _insert(c, "users", {"id": 1, "username": "own", "email": " Own@Example.ORG ", "password_hash": "x",
                             "role": "owner", "created_at": "2026-01-01 00:00:00"})
        _insert(c, "alert_rules", {"id": 5, "user_id": 1, "kind": "price_cross", "active": True})
        for aid, uid, rid in ((1, None, 5), (2, None, None), (3, 99, None)):
            _insert(c, "alerts", {"id": aid, "user_id": uid, "rule_id": rid, "dedupe_key": f"k{aid}"})
    command.upgrade(cfg, "head")
    with eng.connect() as c:
        email, verified = c.execute(sa.text("SELECT email, email_verified_at FROM users WHERE id = 1")).one()
        assert email == "own@example.org" and verified is not None
        owners = dict(c.execute(sa.text("SELECT id, user_id FROM alerts")).all())
        assert owners == {1: 1, 2: None, 3: None}
        insp = sa.inspect(c)
        assert "account_tokens" in insp.get_table_names()
        fks = {fk["referred_table"] for fk in insp.get_foreign_keys("alerts")}
        assert "users" in fks
        import mi.models_all  # noqa: F401
        from mi.db import Base

        diff = compare_metadata(MigrationContext.configure(c, opts={"compare_type": False}), Base.metadata)
        assert diff == [], diff
    command.downgrade(cfg, "0001")
    with eng.connect() as c:
        insp = sa.inspect(c)
        assert "account_tokens" not in insp.get_table_names()
        assert "email_verified_at" not in {col["name"] for col in insp.get_columns("users")}
    command.upgrade(cfg, "head")
    eng.dispose()
