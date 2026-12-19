"""Vergleich (normierte Total Returns) und Jobs des Instrument-Bereichs."""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta

import pytest
from sqlalchemy import func, select

from mi.analytics.compare import compare
from mi.jobs import REGISTRY, Cron, Every, OnEvent
from mi.models import Bar, Signal
from mi.models_instrument import FundamentalSnapshot, TechnicalSnapshot
from mi.instruments.testing import make_fundamentals
from mi.testing import make_bars, make_instrument, make_quote


def test_compare_normalizes_to_100_with_adj_close(db):
    a = make_instrument(db, "CA.DE")
    b = make_instrument(db, "CB.DE")
    make_bars(db, a, 300, seed=1)
    bars_b = make_bars(db, b, 300, seed=2)
    for x in bars_b:  # Dividende: bereinigter Kurs weicht vom Schlusskurs ab
        x.adj_close = x.close * 0.95 if x.ts < bars_b[150].ts else x.close
    db.flush()
    r = compare(db, [a.id, b.id], "1Y")
    assert len(r["lines"]) == 2
    for line in r["lines"]:
        assert line["points"][0]["value"] == pytest.approx(100.0)
    lb = next(x for x in r["lines"] if x["instrument_id"] == b.id)
    closes = [x.adj_close for x in bars_b]
    start_idx = len(closes) - len(lb["points"])
    assert lb["points"][-1]["value"] == pytest.approx(closes[-1] / closes[start_idx] * 100)
    row = next(x for x in r["table"] if x["instrument_id"] == a.id)
    assert {"perf_1m", "perf_3m", "perf_1y", "perf_ytd", "volatility_1y", "max_drawdown_1y"} <= set(row)
    assert r["radar"]["axes"][0]["key"] == "technical"
    assert "adj_close" in r["method"]


def test_compare_limits(db):
    with pytest.raises(ValueError):
        compare(db, [], "1Y")
    with pytest.raises(ValueError):
        compare(db, list(range(1, 12)), "1Y")
    a = make_instrument(db, "CX.DE")
    with pytest.raises(ValueError):
        compare(db, [a.id], "7J")
    with pytest.raises(LookupError):
        compare(db, [a.id, 99999], "1Y")


@dataclass
class Ctx:
    db: object
    job_id: int = 1
    attempt: int = 1
    name: str = "test"
    logs: list = field(default_factory=list)

    def heartbeat(self):
        pass

    def log(self, msg, **f):
        self.logs.append((msg, f))


def test_jobs_registered_with_schedules():
    import mi.instruments.jobs  # noqa: F401

    assert isinstance(REGISTRY["instruments.signals_intraday"].schedule, Every)
    assert REGISTRY["instruments.signals_intraday"].schedule.setting == "technical"
    assert REGISTRY["instruments.signals_intraday"].market_hours == "any"
    assert isinstance(REGISTRY["instruments.signals_daily"].schedule, Cron)
    assert isinstance(REGISTRY["instruments.analyze"].schedule, OnEvent)
    assert "instruments.fundamentals" in REGISTRY


def test_daily_job_idempotent_and_snapshots(db):
    from mi.instruments import jobs

    inst = make_instrument(db, "JOB.DE")
    make_bars(db, inst, 320, seed=9)
    make_fundamentals(db, inst)
    make_quote(db, inst, 30.0)
    ctx = Ctx(db)
    r1 = jobs.signals_daily(ctx, {})
    n1 = db.scalar(select(func.count()).select_from(Signal))
    r2 = jobs.signals_daily(ctx, {})
    n2 = db.scalar(select(func.count()).select_from(Signal))
    assert r1["instruments"] == 1 and not r1["errors"] and n1 == n2
    assert db.get(TechnicalSnapshot, (inst.id, "1d")) is not None
    f = jobs.fundamentals(ctx, {})
    assert f["updated"] == 1 and db.get(FundamentalSnapshot, inst.id).data["available"] is True
    a = jobs.analyze(ctx, {"instrument_id": inst.id})
    assert a["instruments"] == 1


def test_intraday_job_uses_recent_intraday_bars(db):
    from mi.instruments import jobs

    inst = make_instrument(db, "INTRA.DE")
    now = datetime.utcnow().replace(second=0, microsecond=0)
    make_bars(db, inst, 200, interval="5m", end=now - timedelta(minutes=5), seed=3)
    other = make_instrument(db, "DAILYONLY.DE")
    make_bars(db, other, 50)
    assert jobs._intraday_ids(db) == [inst.id]
    r = jobs.signals_intraday(Ctx(db), {})
    assert r["instruments"] == 1 and not r["errors"]
    assert db.scalar(select(func.count()).select_from(Bar).where(Bar.instrument_id == inst.id)) == 200
