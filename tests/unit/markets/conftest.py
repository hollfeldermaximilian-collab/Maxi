"""Hilfen für Markt-Tests: synthetische Tageskerzen an Handelstagen (nur Tests)."""
from __future__ import annotations

from datetime import date, datetime, timedelta

import pytest
from mi.markets import scoring
from mi.models import Bar, Quote


def business_days(end: date, n: int) -> list[date]:
    out, d = [], end
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d)
        d -= timedelta(days=1)
    return list(reversed(out))


def add_daily(db, inst, closes, end: date, volume: float = 500_000.0, provider: str = "synthetic",
              license: str = "demo"):
    days = business_days(end, len(closes))
    for d, c in zip(days, closes, strict=True):
        db.add(Bar(instrument_id=inst.id, interval="1d", ts=datetime.combine(d, datetime.min.time()), open=c, high=c * 1.01,
                   low=c * 0.99, close=c, adj_close=c, volume=volume, complete=True, provider=provider,
                   received_at=datetime.combine(d, datetime.min.time()), license=license, quality_flags=[]))
    db.flush()
    return days


def set_quote(db, inst, price, *, ref=None, event_time=None, provider="synthetic", license="demo", delay=0,
              market_cap=None, avg_volume=None, currency=None, flags=None):
    q = db.get(Quote, inst.id) or Quote(instrument_id=inst.id)
    q.price = price
    q.reference_close = ref
    q.change = (price - ref) if ref else None
    q.change_pct = ((price / ref - 1) * 100) if ref else None
    q.currency = currency or inst.currency
    q.provider, q.license, q.delay_minutes = provider, license, delay
    q.event_time = event_time or datetime.utcnow()
    q.received_at = q.event_time
    q.market_cap, q.avg_volume_20d = market_cap, avg_volume
    q.quality_flags = flags or []
    db.add(q)
    db.flush()
    return q


@pytest.fixture()
def daily():
    return add_daily


@pytest.fixture()
def quote():
    return set_quote


@pytest.fixture(autouse=True)
def _clear_sector_cache():
    scoring.clear_cache()
    yield
    scoring.clear_cache()
