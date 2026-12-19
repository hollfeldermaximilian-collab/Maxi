"""Referenztests der Technik-Bibliothek gegen bekannte Reihen und unabhängige naive Implementierungen."""
from __future__ import annotations

import math

import numpy as np
import pandas as pd
import pytest

from mi.analytics import technical as ta

# Wilder-RSI-Beispiel (StockCharts "RSI" ChartSchool, 14 Perioden). Die veröffentlichte Tabelle rundet
# Zwischenwerte (Ø-Gewinn 0,24 / Ø-Verlust 0,10) – daher Toleranz 0,1 gegenüber der Tabelle und exakter
# Vergleich mit der naiven, ungerundeten Implementierung unten.
STOCKCHARTS_CLOSES = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61,
                      46.28, 46.28, 46.00, 46.03, 46.41, 46.22, 45.64, 46.21, 46.25, 45.71, 46.45, 45.78, 45.35,
                      44.03, 44.18, 44.22, 44.57, 43.42, 42.66, 43.13]
STOCKCHARTS_RSI = [70.53, 66.32, 66.55, 69.41, 66.36, 57.97, 62.93, 63.26, 56.06, 62.38, 54.71, 50.42, 39.99,
                   41.46, 41.87, 45.46, 37.30, 33.08, 37.77]


def naive_rsi(closes, n=14):
    out = [None] * len(closes)
    gains = [max(closes[i] - closes[i - 1], 0.0) for i in range(1, len(closes))]
    losses = [max(closes[i - 1] - closes[i], 0.0) for i in range(1, len(closes))]
    ag = sum(gains[:n]) / n
    al = sum(losses[:n]) / n
    out[n] = 100 - 100 / (1 + ag / al) if al else 100.0
    for i in range(n + 1, len(closes)):
        ag = (ag * (n - 1) + gains[i - 1]) / n
        al = (al * (n - 1) + losses[i - 1]) / n
        out[i] = 100 - 100 / (1 + ag / al) if al else 100.0
    return out


def naive_ema(xs, n):
    out = [None] * len(xs)
    k = 2 / (n + 1)
    first = next(i for i, x in enumerate(xs) if x is not None)
    if len(xs) - first < n:
        return out
    prev = sum(xs[first:first + n]) / n
    out[first + n - 1] = prev
    for i in range(first + n, len(xs)):
        prev = xs[i] * k + prev * (1 - k)
        out[i] = prev
    return out


def series(n=300, seed=3):
    rng = np.random.default_rng(seed)
    c = 100 * np.exp(np.cumsum(rng.normal(0.0005, 0.015, n)))
    h = c * (1 + np.abs(rng.normal(0, 0.005, n)))
    lo = c * (1 - np.abs(rng.normal(0, 0.005, n)))
    o = np.r_[c[0], c[:-1]]
    idx = pd.date_range("2024-01-01", periods=n, freq="D")
    return pd.DataFrame({"open": o, "high": h, "low": lo, "close": c, "adj_close": c,
                         "volume": rng.integers(1_000, 10_000, n).astype(float), "complete": True}, index=idx)


def test_rsi_matches_stockcharts_reference_within_rounding():
    r = ta.rsi(pd.Series(STOCKCHARTS_CLOSES), 14)
    assert r.iloc[:14].isna().all()
    got = r.iloc[14:].round(2).tolist()
    assert len(got) == len(STOCKCHARTS_RSI)
    for a, b in zip(got, STOCKCHARTS_RSI):
        assert abs(a - b) < 0.1


def test_rsi_equals_naive_wilder_exactly():
    df = series()
    ours = ta.rsi(df["close"], 14).tolist()
    ref = naive_rsi(df["close"].tolist(), 14)
    for a, b in zip(ours, ref):
        if b is None:
            assert math.isnan(a)
        else:
            assert a == pytest.approx(b, abs=1e-9)
    # erster Wert am StockCharts-Beispiel: Ø-Gewinn 3,34/14, Ø-Verlust 1,40/14
    first = ta.rsi(pd.Series(STOCKCHARTS_CLOSES), 14).iloc[14]
    assert first == pytest.approx(100 - 100 / (1 + 3.34 / 1.40), abs=1e-6)


def test_rsi_bounds_and_flat_series():
    up = ta.rsi(pd.Series(np.arange(1, 40, dtype=float)), 14)
    assert up.dropna().eq(100.0).all()
    flat = ta.rsi(pd.Series([10.0] * 30), 14)
    assert flat.dropna().eq(50.0).all()
    r = ta.rsi(series()["close"]).dropna()
    assert ((r >= 0) & (r <= 100)).all()


def test_ema_sma_seeded_and_matches_naive():
    c = series()["close"]
    e = ta.ema(c, 12)
    assert e.iloc[:11].isna().all()
    assert e.iloc[11] == pytest.approx(c.iloc[:12].mean())
    ref = naive_ema(c.tolist(), 12)
    assert e.iloc[11:].tolist() == pytest.approx(ref[11:], abs=1e-9)
    s = ta.sma(c, 20)
    assert s.iloc[19] == pytest.approx(c.iloc[:20].mean())


def test_macd_against_naive():
    c = series()["close"]
    m = ta.macd(c, 12, 26, 9)
    e12, e26 = naive_ema(c.tolist(), 12), naive_ema(c.tolist(), 26)
    line = [a - b if a is not None and b is not None else None for a, b in zip(e12, e26)]
    sig = naive_ema(line, 9)
    assert m["macd"].iloc[25] == pytest.approx(line[25])
    assert m["signal"].iloc[33] == pytest.approx(sig[33])
    assert m["signal"].iloc[:33].isna().all()
    assert m["hist"].iloc[-1] == pytest.approx(line[-1] - sig[-1])


def test_bollinger_population_stdev():
    c = series()["close"]
    bb = ta.bollinger(c, 20, 2.0)
    w = c.iloc[-20:].to_numpy()
    mid, sd = w.mean(), w.std(ddof=0)
    assert bb["mid"].iloc[-1] == pytest.approx(mid)
    assert bb["upper"].iloc[-1] == pytest.approx(mid + 2 * sd)
    assert bb["lower"].iloc[-1] == pytest.approx(mid - 2 * sd)


def test_atr_wilder_against_naive():
    df = series()
    h, lo, c = df["high"].tolist(), df["low"].tolist(), df["close"].tolist()
    tr = [h[0] - lo[0]] + [max(h[i] - lo[i], abs(h[i] - c[i - 1]), abs(lo[i] - c[i - 1])) for i in range(1, len(c))]
    a = sum(tr[:14]) / 14
    vals = [a]
    for x in tr[14:]:
        a = (a * 13 + x) / 14
        vals.append(a)
    ours = ta.atr(df, 14)
    assert ours.iloc[13:].tolist() == pytest.approx(vals, abs=1e-9)


def test_momentum_and_vwap_resets_per_session():
    c = pd.Series([100.0, 110.0, 121.0])
    assert ta.momentum(c, 1).iloc[2] == pytest.approx(10.0)
    idx = pd.to_datetime(["2025-03-03 09:00", "2025-03-03 09:05", "2025-03-04 09:00"])
    df = pd.DataFrame({"high": [11, 13, 21], "low": [9, 11, 19], "close": [10, 12, 20], "volume": [100, 300, 50]},
                      index=idx, dtype=float)
    v = ta.vwap(df)
    assert v.iloc[0] == pytest.approx(10.0)
    assert v.iloc[1] == pytest.approx((10 * 100 + 12 * 300) / 400)
    assert v.iloc[2] == pytest.approx(20.0)  # neue Sitzung -> Neustart


def test_params_validation():
    p = ta.resolve({"rsi_period": "21", "sma_periods": "10,30"})
    assert p["rsi_period"] == 21 and p["sma_periods"] == [10, 30]
    with pytest.raises(ValueError):
        ta.resolve({"unbekannt": 1})
    with pytest.raises(ValueError):
        ta.resolve({"macd_fast": 30, "macd_slow": 26})
    with pytest.raises(ValueError):
        ta.resolve({"rsi_oversold": 80, "rsi_overbought": 70})
    assert ta.LIB_VERSION.startswith("ta-")
