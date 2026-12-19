"""Datenbankanbindung (SQLite für Entwicklung/Tests, PostgreSQL + optional TimescaleDB im Betrieb).

Vertrag (docs/CONTRACTS.md):
* Nie `engine`/`SessionLocal` direkt importieren – immer `get_engine()`,
  `session_scope()` oder die FastAPI-Abhängigkeit `get_db()` verwenden.
  Tests rufen `configure(url)` mit einer temporären Datenbank auf.
* Schema-Änderungen im Betrieb ausschließlich über Alembic (migrations/).
  `create_all()` dient nur Tests und dem Demo-Modus.
"""
from __future__ import annotations

import logging
from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy import Engine, create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import get_settings

log = logging.getLogger(__name__)


class Base(DeclarativeBase):
    pass


_engine: Engine | None = None
_Session: sessionmaker | None = None


def _make_engine(url: str) -> Engine:
    if url.startswith("sqlite"):
        eng = create_engine(url, connect_args={"check_same_thread": False, "timeout": 30}, pool_pre_ping=True)

        @event.listens_for(eng, "connect")
        def _sqlite_pragmas(dbapi_conn, _):  # pragma: no cover - trivial
            cur = dbapi_conn.cursor()
            cur.execute("PRAGMA journal_mode=WAL")
            cur.execute("PRAGMA synchronous=NORMAL")
            cur.execute("PRAGMA foreign_keys=ON")
            cur.execute("PRAGMA busy_timeout=30000")
            cur.close()

        return eng
    return create_engine(url, pool_pre_ping=True, pool_size=10, max_overflow=20)


def configure(url: str | None = None) -> Engine:
    """(Re-)Initialisiert Engine und Session-Fabrik. Ohne URL: aus den Einstellungen."""
    global _engine, _Session
    if _engine is not None:
        _engine.dispose()
    _engine = _make_engine(url or get_settings().database_url)
    _Session = sessionmaker(bind=_engine, autoflush=False, expire_on_commit=False)
    return _engine


def get_engine() -> Engine:
    if _engine is None:
        configure()
    assert _engine is not None
    return _engine


def is_sqlite() -> bool:
    return get_engine().dialect.name == "sqlite"


def new_session() -> Session:
    if _Session is None:
        configure()
    assert _Session is not None
    return _Session()


@contextmanager
def session_scope() -> Iterator[Session]:
    s = new_session()
    try:
        yield s
        s.commit()
    except Exception:
        s.rollback()
        raise
    finally:
        s.close()


def get_db() -> Iterator[Session]:
    s = new_session()
    try:
        yield s
    finally:
        s.close()


def create_all() -> None:
    """Nur für Tests/Demo: legt alle Tabellen aller Fachbereiche an."""
    from . import models_all  # noqa: F401  (registriert alle Tabellen)

    Base.metadata.create_all(get_engine())


def enable_timescale() -> None:  # pragma: no cover - abhängig von DB
    """Optional: Hypertable für `bars`, wenn TimescaleDB verfügbar ist (von Migration aufgerufen)."""
    if is_sqlite():
        return
    try:
        with get_engine().begin() as conn:
            conn.execute(text("CREATE EXTENSION IF NOT EXISTS timescaledb"))
            conn.execute(text("SELECT create_hypertable('bars', 'ts', if_not_exists => TRUE, migrate_data => TRUE)"))
        log.info("TimescaleDB-Hypertable für bars aktiv")
    except Exception as exc:
        log.info("TimescaleDB nicht verfügbar, nutze normale Tabelle (%s)", exc.__class__.__name__)
