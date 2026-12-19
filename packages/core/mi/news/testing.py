"""Testhilfen für den Nachrichtenbereich (nur in Tests verwendet, keine Netzzugriffe)."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy.orm import Session

FIXED_NOW = datetime(2026, 12, 18, 13, 0, 0)


def ingest_analyze(db: Session, items: list[dict], *, provider: str = "rss", media_type: str | None = None,
                   now: datetime = FIXED_NOW) -> list:
    """Speichert und analysiert Meldungen; gibt die neuen News-Zeilen in Eingangsreihenfolge zurück."""
    from ..models import News
    from .pipeline import analyze, ingest_items, make_context

    stats = ingest_items(db, items, provider=provider, media_type=media_type, now=now)
    ctx = make_context(db, now)
    rows = [db.get(News, i) for i in stats.new_ids]
    for n in rows:
        analyze(db, n, ctx)
        db.flush()
    return rows
