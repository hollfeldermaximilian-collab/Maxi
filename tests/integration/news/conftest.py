"""Fixtures für die News-API-Tests (F-NEWS). Daten werden über die Pipeline erzeugt, nicht erfunden zurückgegeben."""
from __future__ import annotations

import copy
import json
from datetime import timedelta
from pathlib import Path

import pytest

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "news"


@pytest.fixture()
def fx() -> dict:
    return copy.deepcopy(json.loads((FIXTURES / "articles.json").read_text(encoding="utf-8")))


@pytest.fixture()
def seeded(db, client, fx, monkeypatch):
    """Instrumente + analysierte Meldungen (Agentur, Video, Injection, anderes Ereignis); committet."""
    from mi.ai import llm
    from mi.models import utcnow
    from mi.news import entities
    from mi.news.testing import ingest_analyze
    from mi.testing import make_instrument

    monkeypatch.setattr(llm, "available", lambda db, expensive=False: (False, "test"))
    insts = {
        "testwerk": make_instrument(db, "TWK.DE", name="Testwerk AG", sector="Industrie"),
        "beispiel": make_instrument(db, "BSP.DE", name="Beispielwerke SE", sector="Technologie"),
    }
    # Füller, damit Instrument-IDs mit gleicher Ziffernfolge existieren (z. B. 1 und 11)
    for i in range(10):
        make_instrument(db, f"FILL{i}.DE", name=f"Fuellwert {i} Holding")
    db.flush()
    entities.invalidate()
    # Zeiten relativ zu „jetzt“, damit Zeitfenster der API unabhängig vom Testdatum greifen
    now = utcnow().replace(microsecond=0)
    groups = [("agency", fx["same_event"], "rss"), ("video", [fx["clickbait_video"]], "youtube"),
              ("injection", [fx["injection"]], "rss"), ("other", [fx["other_event"]], "rss")]
    rows, k = {}, 0
    for name, items, provider in groups:
        for it in items:
            k += 1
            it["published_at"] = (now - timedelta(hours=6) + timedelta(minutes=10 * k)).isoformat() + "Z"
        rows[name] = ingest_analyze(db, items, provider=provider, now=now)
    db.commit()
    entities.invalidate()
    return {"insts": {k: v.id for k, v in insts.items()},
            "ids": {k: [n.id for n in v] for k, v in rows.items()}}
