"""Demo-Modus: synthetische Jahresabschlüsse für Demo-Aktien (gekennzeichnet, entfernbar)."""
from __future__ import annotations

from mi.analytics.fundamental.service import factor_scores
from mi.data import demo
from mi.models import Fundamental, Instrument
from sqlalchemy import func, select


def test_demo_stocks_get_synthetic_fundamentals_and_full_factor_set(db):
    demo.ensure(db, days=260)
    stock = db.scalar(select(Instrument).where(Instrument.ticker == "DEMO-A"))
    etf = db.scalar(select(Instrument).where(Instrument.ticker == "DEMO-ETF"))
    rows = list(db.scalars(select(Fundamental).where(Fundamental.instrument_id == stock.id)))
    assert rows and {r.provider for r in rows} == {demo.PROVIDER}
    assert len({r.period for r in rows}) == 5
    assert db.scalar(select(func.count()).select_from(Fundamental).where(Fundamental.instrument_id == etf.id)) == 0
    fs = factor_scores(db, stock.id)
    assert all(fs[k] is not None for k in ("fundamental", "growth", "valuation", "stability")), fs
    # idempotent
    n = db.scalar(select(func.count()).select_from(Fundamental))
    demo.ensure(db, days=260)
    assert db.scalar(select(func.count()).select_from(Fundamental)) == n
    # Abschalten + Löschen entfernt auch die Abschlüsse
    demo.purge(db)
    assert db.scalar(select(func.count()).select_from(Fundamental)) == 0
