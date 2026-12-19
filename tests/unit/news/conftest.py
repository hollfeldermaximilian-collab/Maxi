"""Hilfen für die News-Tests (F-NEWS). Keine Netzzugriffe: Adapter werden durch Attrappen ersetzt."""
from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest

FIXTURES = Path(__file__).resolve().parents[2] / "fixtures" / "news"


def load(name: str = "articles.json") -> dict:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


@pytest.fixture()
def fx() -> dict:
    return copy.deepcopy(load())


@pytest.fixture()
def no_llm(monkeypatch):
    """KI ist in Tests aus, solange ein Test sie nicht ausdrücklich ersetzt."""
    from mi.ai import llm

    monkeypatch.setattr(llm, "available", lambda db, expensive=False: (False, "test"))
    return llm


@pytest.fixture()
def insts(db, no_llm):
    from mi.news import entities
    from mi.testing import make_instrument

    out = {
        "testwerk": make_instrument(db, "TWK.DE", name="Testwerk AG", sector="Industrie"),
        "beispiel": make_instrument(db, "BSP.DE", name="Beispielwerke SE", sector="Technologie"),
        "chipco": make_instrument(db, "CHPX", name="Chipfabrik Holding", sector="Halbleiter", mic="XNAS",
                                  currency="USD"),
        "autoco": make_instrument(db, "AUTX.DE", name="Autobauer Nord AG", sector="Automobil"),
    }
    db.flush()
    entities.invalidate()
    yield out
    entities.invalidate()


@pytest.fixture()
def watch(db, owner, insts):
    """Testwerk auf der Watchlist des Eigentümers."""
    from mi.models import Watchlist, WatchlistItem

    wl = Watchlist(user_id=owner, name="Test")
    db.add(wl)
    db.flush()
    db.add(WatchlistItem(watchlist_id=wl.id, instrument_id=insts["testwerk"].id))
    db.flush()
    return wl
