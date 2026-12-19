"""Gemeinsame Test-Fixtures (Vertrag, docs/CONTRACTS.md).

* `db`      – frische SQLite-Datenbank je Test (alle Tabellen aller Fachbereiche)
* `client`  – FastAPI-TestClient, als Eigentümer angemeldet (Cookie + CSRF-Header gesetzt)
* `anon`    – FastAPI-TestClient ohne Anmeldung
Keine Netzwerkzugriffe in Unit-/Integrationstests: echte Quellen nur mit Marker `live`.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
os.environ.setdefault("APP_ENV", "test")
os.environ.setdefault("DATA_DIR", str(ROOT / "data" / "test"))
os.environ.setdefault("SECRET_KEY", "test-secret-key-nur-fuer-tests-0123456789")
os.environ.setdefault("ENABLE_YAHOO_PUBLIC", "false")
os.environ.setdefault("REQUIRE_2FA", "false")
# Bestehende Tests prüfen die öffentliche Seite; die private Seite (Börsenpass) testet tests/integration/platform/test_private_mode.py
os.environ.setdefault("PRIVATE_MODE", "false")
for p in ("packages/core", "services/api", "services/worker"):
    sys.path.insert(0, str(ROOT / p))


def pytest_collection_modifyitems(config, items):
    if os.environ.get("MI_LIVE_TESTS") == "1":
        return
    skip = pytest.mark.skip(reason="Live-Test: MI_LIVE_TESTS=1 setzen")
    for item in items:
        if "live" in item.keywords:
            item.add_marker(skip)


@pytest.fixture(scope="session", autouse=True)
def _all_job_modules_loaded():
    """Alle Jobmodule vor dem ersten Test importieren.

    Einige Tests isolieren die globale Job-Registry (leeren und danach wiederherstellen).
    Würde ein Jobmodul erst *während* eines solchen Tests importiert, gingen seine
    Registrierungen beim Wiederherstellen verloren – Python importiert es kein zweites Mal.
    """
    from mi.ops.registry import load_job_modules

    load_job_modules()


@pytest.fixture()
def engine(tmp_path):
    """Frische Datenbank je Test: SQLite (Standard) oder – mit MI_TEST_DATABASE_URL – PostgreSQL.

    Mit PostgreSQL wird das Schema `public` je Test neu angelegt (nur eine Wegwerf-Datenbank angeben!).
    """
    from mi import db as mdb
    from mi import settings_store

    pg_url = os.environ.get("MI_TEST_DATABASE_URL")
    if pg_url:
        from sqlalchemy import text

        eng = mdb.configure(pg_url)
        with eng.begin() as c:
            c.execute(text("DROP SCHEMA public CASCADE"))
            c.execute(text("CREATE SCHEMA public"))
    else:
        eng = mdb.configure(f"sqlite:///{tmp_path / 'test.db'}")
    mdb.create_all()
    settings_store.clear_cache()
    yield eng
    settings_store.clear_cache()
    eng.dispose()


@pytest.fixture()
def db(engine):
    from mi.db import new_session

    s = new_session()
    try:
        yield s
    finally:
        s.rollback()
        s.close()


def _app():
    from mi_api.main import create_app

    return create_app()


@pytest.fixture()
def anon(engine):
    from fastapi.testclient import TestClient
    from mi_api.deps import limiter

    limiter.reset()
    with TestClient(_app()) as c:
        yield c


@pytest.fixture()
def owner(engine):
    from mi.db import session_scope
    from mi.testing import make_owner

    with session_scope() as s:
        u = make_owner(s)
        uid = u.id
    return uid


@pytest.fixture()
def client(engine, owner):
    from fastapi.testclient import TestClient
    from mi.db import session_scope
    from mi.models import User
    from mi.platform.security import CSRF_COOKIE, CSRF_HEADER, SESSION_COOKIE, create_session
    from mi_api.deps import limiter

    limiter.reset()
    with session_scope() as s:
        token, sess = create_session(s, s.get(User, owner), "127.0.0.1", "pytest", mfa_passed=True)
        csrf = sess.csrf_token
    with TestClient(_app()) as c:
        c.cookies.set(SESSION_COOKIE, token)
        c.cookies.set(CSRF_COOKIE, csrf)
        c.headers[CSRF_HEADER] = csrf
        yield c
