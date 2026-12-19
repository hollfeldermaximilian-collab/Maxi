"""Lookahead-Tests: Werte und bestätigte Signale dürfen nie von späteren Kerzen abhängen;
unvollständige oder zukünftige Kerzen sind nie bestätigte Signale."""
from __future__ import annotations

from datetime import datetime, timedelta

import numpy as np
import pandas as pd
import pytest

from mi.analytics import technical as ta
from mi.analytics.technical import timeframes as tfm

from .test_indicators import series


@pytest.mark.parametrize("cut", [60, 150, 299])
def test_indicators_are_causal(cut):
    df = series(300, seed=11)
    p = ta.resolve()
    full = ta.compute_indicators(df, p)
    part = ta.compute_indicators(df.iloc[:cut], p)
    for key in ("rsi", "atr", "momentum", "sma20", "sma50", "ema12", "ema26"):
        a, b = full[key].iloc[:cut], part[key]
        assert np.allclose(a.to_numpy(), b.to_numpy(), equal_nan=True), key
    for key in ("macd", "bb"):
        assert np.allclose(full[key].iloc[:cut].to_numpy(dtype=float), part[key].to_numpy(dtype=float), equal_nan=True)


@pytest.mark.parametrize("cut", [220, 300, 360])
def test_confirmed_signals_identical_on_truncated_history(cut):
    df = series(400, seed=7)
    p = ta.resolve()
    full = ta.detect(df, p, scan=len(df))
    part = ta.detect(df.iloc[:cut], p, scan=cut)
    end = df.index[cut - 1]
    kf = {(s["kind"], s["bar_ts"], s["direction"]) for s in full if s["status"] == "bestaetigt" and s["bar_ts"] < end}
    kp = {(s["kind"], s["bar_ts"], s["direction"]) for s in part if s["status"] == "bestaetigt" and s["bar_ts"] < end}
    assert kf == kp
    assert kf, "Testreihe sollte Signale enthalten"


def test_incomplete_last_bar_is_never_confirmed():
    df = series(300, seed=5)
    # künstlicher Ausbruch auf der letzten (laufenden) Kerze
    df.iloc[-1, df.columns.get_loc("close")] = df["close"].iloc[-2] * 1.25
    df.iloc[-1, df.columns.get_loc("high")] = df["close"].iloc[-1]
    df["complete"] = True
    df.iloc[-1, df.columns.get_loc("complete")] = False
    sigs = ta.detect(df, ta.resolve(), scan=5)
    last = [s for s in sigs if s["bar_ts"] == df.index[-1]]
    assert last, "Ausbruchskerze sollte Kandidaten erzeugen"
    assert all(s["status"] == "provisorisch" for s in last)


def test_warmup_phase_marked():
    df = series(40, seed=2)
    sigs = ta.detect(df, ta.resolve(), scan=40, include_patterns=False)
    for s in sigs:
        if s["kind"].startswith(("macd", "rsi")):
            assert s["status"] == "aufwaermphase"


def test_future_bars_dropped_and_running_intraday_bar_incomplete():
    now = datetime(2025, 3, 4, 10, 2)
    idx = pd.date_range("2025-03-04 09:40", periods=6, freq="5min")  # 09:40 … 10:05
    df = pd.DataFrame({"open": 1.0, "high": 1.0, "low": 1.0, "close": 1.0, "adj_close": 1.0, "volume": 1.0,
                       "complete": True}, index=idx)
    out = tfm.enforce_completeness(df, "5m", "XETR", now)
    assert out.index.max() == pd.Timestamp("2025-03-04 10:00")  # 10:05 liegt in der Zukunft
    assert not out["complete"].iloc[-1]  # 10:00–10:05 läuft noch
    assert out["complete"].iloc[:-1].all()


def test_daily_bar_of_running_session_incomplete():
    idx = pd.to_datetime(["2025-03-03", "2025-03-04"])
    df = pd.DataFrame({"open": 1.0, "high": 1.0, "low": 1.0, "close": 1.0, "adj_close": 1.0, "volume": 1.0,
                       "complete": True}, index=idx)
    during = tfm.enforce_completeness(df, "1d", "XETR", datetime(2025, 3, 4, 12, 0))
    assert during["complete"].tolist() == [True, False]
    after = tfm.enforce_completeness(df, "1d", "XETR", datetime(2025, 3, 4, 17, 0))
    assert after["complete"].tolist() == [True, True]


def test_weekly_aggregation_marks_running_week_incomplete():
    idx = pd.bdate_range("2025-02-24", "2025-03-05")  # Mo 24.2. … Mi 5.3.
    c = np.arange(len(idx), dtype=float) + 100
    df = pd.DataFrame({"open": c, "high": c + 1, "low": c - 1, "close": c, "adj_close": c, "volume": 10.0,
                       "complete": True}, index=idx)
    wk = tfm.aggregate(df, "1w", "XETR", now=datetime(2025, 3, 5, 18, 0))
    assert list(wk.index) == [pd.Timestamp("2025-02-24"), pd.Timestamp("2025-03-03")]
    assert wk["complete"].tolist() == [True, False]
    assert wk["open"].iloc[0] == 100 and wk["close"].iloc[0] == 104 and wk["high"].iloc[0] == 105
    assert wk["volume"].iloc[0] == 50


def test_intraday_4h_buckets_anchored_to_session():
    # Xetra im Winter: 08:00–16:30 UTC -> 4h-Kerzen 08:00 und 12:00 (gekappt auf 16:30)
    idx = pd.date_range("2025-03-04 08:00", "2025-03-04 16:00", freq="1h")
    df = pd.DataFrame({"open": 1.0, "high": 2.0, "low": 0.5, "close": 1.5, "adj_close": 1.5, "volume": 1.0,
                       "complete": True}, index=idx)
    out = tfm.aggregate(df, "4h", "XETR", now=datetime(2025, 3, 4, 15, 0))
    assert list(out.index) == [pd.Timestamp("2025-03-04 08:00"), pd.Timestamp("2025-03-04 12:00"),
                               pd.Timestamp("2025-03-04 16:00")]
    assert out["complete"].tolist() == [True, False, False]
    assert out["volume"].iloc[0] == 4


def test_timeframe_aliases():
    assert tfm.normalize("1D") == "1d" and tfm.normalize("1W") == "1w" and tfm.normalize("1M") == "1mo"
    with pytest.raises(ValueError):
        tfm.normalize("7x")


@pytest.mark.parametrize("seed", [9, 13, 21])
def test_every_signal_is_known_at_its_timestamp(seed):
    """Jedes Signal (auch Divergenzen/Muster) muss aus den Daten bis einschließlich seiner Kerze ableitbar sein."""
    df = series(320, seed=seed)
    p = ta.resolve()
    full = ta.detect(df, p, scan=80)
    assert full
    for s in full:
        i = df.index.get_loc(s["bar_ts"])
        hist = ta.detect(df.iloc[: i + 1], p, scan=1)
        match = [h for h in hist if h["kind"] == s["kind"] and h["bar_ts"] == s["bar_ts"]]
        assert match, f"{s['kind']} @ {s['bar_ts']} erst später erkennbar"
        assert match[0]["direction"] == s["direction"]
        assert match[0]["status"] == s["status"]
