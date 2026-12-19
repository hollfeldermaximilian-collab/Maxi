"""Niveaus, Volumenprofil, Einstiegsstatus, Snapshot, Faktor-Score und Signal-Persistenz."""
from __future__ import annotations

from datetime import datetime, timedelta

import numpy as np
import pandas as pd
import pytest
from sqlalchemy import func, select

from mi.analytics import technical as ta
from mi.models import Signal
from mi.testing import make_bars, make_instrument

from .test_indicators import series

ENTRY = {"attraktiv", "ruecksetzer_abwarten", "bestaetigung_abwarten", "beobachten", "keine_gelegenheit"}


def test_volume_profile_only_for_intraday():
    df = series(200)
    na = ta.volume_profile(df, "1d")
    assert na["available"] is False and "nicht" in na["reason"].lower() or "grob" in na["reason"]
    vp = ta.volume_profile(df, "5m", bins=20)
    assert vp["available"] is True
    assert len(vp["bins"]) == 20
    assert vp["value_area_low"] <= vp["poc"] <= vp["value_area_high"]


def test_fibonacci_and_levels_structure():
    df = series(300, seed=4)
    fib = ta.fibonacci(df)
    assert fib is not None and fib["direction"] in ("aufwaerts", "abwaerts")
    prices = [lv["price"] for lv in fib["levels"]]
    assert prices == sorted(prices) or prices == sorted(prices, reverse=True)
    sr = ta.support_resistance(df)
    last = df["close"].iloc[-1]
    assert all(s["price"] <= last for s in sr["support"])
    assert all(r["price"] >= last for r in sr["resistance"])


def test_swings_unique_extrema():
    c = [1, 2, 3, 4, 5, 4, 3, 2, 1, 2, 3, 4, 5, 6, 7]
    df = pd.DataFrame({"high": c, "low": c, "close": c}, index=pd.date_range("2025-01-01", periods=len(c)), dtype=float)
    sw = ta.swings(df, 3)
    assert {(s["i"], s["kind"]) for s in sw} == {(4, "high"), (8, "low")}


def _trend_df(drift: float, amp: float = 0.01, period: float = 5, n: int = 320):
    t = np.arange(n, dtype=float)
    c = 100 * np.exp(drift * t + amp * np.sin(t / period))
    return pd.DataFrame({"open": c, "high": c * 1.004, "low": c * 0.996, "close": c, "adj_close": c, "volume": 1000.0,
                         "complete": True}, index=pd.date_range("2024-01-01", periods=n, freq="D"))


def _entry(df):
    p = ta.resolve()
    iv = ta.compute_indicators(df, p)
    return ta.entry_status(df, iv, p, ta.support_resistance(df), ta.detect(df, p, iv))


@pytest.mark.parametrize("args,expected", [
    ((0.001, 0.01, 3), "attraktiv"),          # intakter Aufwärtstrend, nicht überdehnt
    ((0.002, 0.01, 5), "ruecksetzer_abwarten"),  # RSI extrem hoch -> überdehnt
    ((-0.0015, 0.03, 4), "keine_gelegenheit"),   # Abwärtstrend ohne Umkehrsignal
])
def test_entry_status_rules(args, expected):
    e = _entry(_trend_df(*args))
    assert e["status"] == expected
    assert e["label"] and len(e["reasons"]) >= 3
    assert e["trend"]["direction"] in ("aufwaerts", "abwaerts", "seitwaerts")


def test_entry_status_ignores_running_bar():
    df = _trend_df(0.001, 0.01, 3)
    base = _entry(df)["status"]
    df.iloc[-1, df.columns.get_loc("complete")] = False
    df.iloc[-1, df.columns.get_loc("close")] = df["close"].iloc[-2] * 0.5  # Crash in laufender Kerze
    e = _entry(df)
    assert e["status"] in ENTRY
    assert any("laufende Kerze" in r for r in e["reasons"])
    # Bewertung basiert auf der vorletzten (abgeschlossenen) Kerze – Crash noch nicht berücksichtigt
    assert e["trend"]["direction"] == "aufwaerts"
    assert base in ENTRY


def test_entry_status_insufficient_history():
    df = _trend_df(0.001, n=30)
    p = ta.resolve()
    e = ta.entry_status(df, ta.compute_indicators(df, p), p, {"support": [], "resistance": []}, [])
    assert e["status"] == "beobachten"


def test_snapshot_and_factor_score(db):
    inst = make_instrument(db, "SNAP.DE")
    make_bars(db, inst, 320, seed=9, end=datetime(2025, 3, 3))
    snap = ta.snapshot(db, inst.id, "1d", now=datetime(2025, 3, 4, 20, 0))
    assert snap["available"] and snap["lib_version"] == ta.LIB_VERSION
    assert snap["entry"]["status"] in ENTRY and snap["entry_status"] == snap["entry"]["status"]
    assert snap["volume_profile"]["available"] is False
    assert snap["warmed_up"]["rsi"] is True
    assert {"rsi", "macd", "atr", "sma50", "sma200"} <= set(snap["latest"])
    assert all(s["status"] in ("provisorisch", "bestaetigt", "aufwaermphase") for s in snap["signals"])
    wk = ta.snapshot(db, inst.id, "1W", now=datetime(2025, 3, 4, 20, 0))
    assert wk["available"] and wk["aggregated"] and wk["timeframe"] == "1w"
    assert wk["last_bar_complete"] is False  # laufende Woche
    fs = ta.factor_score(db, inst.id, now=datetime(2025, 3, 4, 20, 0))
    assert fs is not None and 0 <= fs.score <= 100 and fs.reason
    with pytest.raises(ValueError):
        ta.snapshot(db, inst.id, "1d", params={"rsi_period": 1})


def test_factor_score_none_without_history(db):
    inst = make_instrument(db, "SHORT.DE")
    make_bars(db, inst, 30)
    assert ta.factor_score(db, inst.id) is None
    empty = make_instrument(db, "EMPTY.DE")
    assert ta.factor_score(db, empty.id) is None
    assert ta.snapshot(db, empty.id)["available"] is False


def test_run_for_instrument_is_idempotent(db):
    inst = make_instrument(db, "RUN.DE")
    make_bars(db, inst, 320, seed=21, end=datetime(2025, 3, 3))
    now = datetime(2025, 3, 4, 20, 0)
    ta.run_for_instrument(db, inst.id, ["1d", "1w"], now=now)
    n1 = db.scalar(select(func.count()).select_from(Signal).where(Signal.instrument_id == inst.id))
    ta.run_for_instrument(db, inst.id, ["1d", "1w"], now=now)
    n2 = db.scalar(select(func.count()).select_from(Signal).where(Signal.instrument_id == inst.id))
    assert n1 == n2
    rows = list(db.scalars(select(Signal).where(Signal.instrument_id == inst.id)))
    assert all(r.lib_version == ta.LIB_VERSION for r in rows)
    assert all(r.bar_ts <= now for r in rows)


def test_overlays_series(db):
    inst = make_instrument(db, "OVL.DE")
    make_bars(db, inst, 300, seed=2)
    ov = ta.overlays(db, inst.id, "1d", start=datetime.utcnow() - timedelta(days=90))
    assert ov["available"]
    s = ov["series"]
    assert {"rsi", "sma20", "bollinger", "macd"} <= set(s)
    assert s["rsi"] and isinstance(s["rsi"][0]["time"], int)
    # Vorlauf sorgt dafür, dass die Reihen ab Zeitraumbeginn bereits eingeschwungen vorliegen
    assert len(s["sma50"]) >= 85
