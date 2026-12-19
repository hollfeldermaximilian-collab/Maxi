"""Kursniveaus: Swings, Fibonacci, Unterstützung/Widerstand, Trendlinien, Volumenprofil (Kap. 07).

Alle Verfahren sind heuristisch und deterministisch. Swings gelten erst als bestätigt,
wenn rechts davon `k` Kerzen vorliegen – sie verwenden also keine Zukunftsdaten
relativ zum Auswertungszeitpunkt.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from ..fmt import de, pc  # noqa: F401

FIB_RATIOS = [0.0, 0.236, 0.382, 0.5, 0.618, 0.786, 1.0]
INTRADAY_INTERVALS = {"1m", "5m", "15m", "30m", "1h"}


def swings(df: pd.DataFrame, k: int = 5) -> list[dict]:
    """Bestätigte lokale Hoch-/Tiefpunkte (Fenster k links und rechts)."""
    if len(df) < 2 * k + 1:
        return []
    hi = df["high"].astype(float).to_numpy()
    lo = df["low"].astype(float).to_numpy()
    idx = df.index
    out: list[dict] = []
    for i in range(k, len(df) - k):
        win_h = hi[i - k:i + k + 1]
        win_l = lo[i - k:i + k + 1]
        if hi[i] == np.nanmax(win_h) and np.sum(win_h == hi[i]) == 1:
            out.append({"i": i, "ts": idx[i], "kind": "high", "price": float(hi[i])})
        if lo[i] == np.nanmin(win_l) and np.sum(win_l == lo[i]) == 1:
            out.append({"i": i, "ts": idx[i], "kind": "low", "price": float(lo[i])})
    return out


def fibonacci(df: pd.DataFrame, lookback: int = 120, k: int = 5) -> dict | None:
    """Fibonacci-Retracements des letzten bedeutenden Swings im Rückblickfenster."""
    if len(df) < 2 * k + 2:
        return None
    sub = df.iloc[-lookback:]
    sw = swings(sub, k)
    highs = [s for s in sw if s["kind"] == "high"]
    lows = [s for s in sw if s["kind"] == "low"]
    if not highs or not lows:
        return None
    h = max(highs, key=lambda s: s["price"])
    lo = min(lows, key=lambda s: s["price"])
    rng = h["price"] - lo["price"]
    if rng <= 0:
        return None
    up = lo["i"] < h["i"]  # Aufwärtsbewegung: Retracement von oben gemessen
    levels = []
    for r in FIB_RATIOS:
        price = h["price"] - rng * r if up else lo["price"] + rng * r
        levels.append({"ratio": r, "label": f"{de(r * 100, 1)} %", "price": float(price)})
    return {
        "direction": "aufwaerts" if up else "abwaerts",
        "swing_high": {"ts": h["ts"], "price": h["price"]},
        "swing_low": {"ts": lo["ts"], "price": lo["price"]},
        "levels": levels,
    }


def support_resistance(df: pd.DataFrame, k: int = 5, tolerance: float | None = None,
                       max_levels: int = 4) -> dict:
    """Clustert bestätigte Swing-Punkte zu Niveaus. Toleranz standardmäßig 1,5 % bzw. 0,5·ATR."""
    sw = swings(df, k)
    if not sw or df.empty:
        return {"support": [], "resistance": []}
    last = float(df["close"].iloc[-1])
    tol = tolerance if tolerance is not None else 0.015 * last
    prices = sorted(sw, key=lambda s: s["price"])
    clusters: list[list[dict]] = []
    for s in prices:
        if clusters and abs(s["price"] - np.mean([c["price"] for c in clusters[-1]])) <= tol:
            clusters[-1].append(s)
        else:
            clusters.append([s])
    n = len(df)
    levels = []
    for c in clusters:
        price = float(np.mean([x["price"] for x in c]))
        last_i = max(x["i"] for x in c)
        recency = 1.0 - (n - 1 - last_i) / max(n, 1)
        strength = len(c) + recency
        levels.append({"price": price, "touches": len(c), "last_touch": df.index[last_i],
                       "strength": round(strength, 3)})
    support = sorted([lv for lv in levels if lv["price"] < last], key=lambda x: -x["price"])[:max_levels]
    resistance = sorted([lv for lv in levels if lv["price"] > last], key=lambda x: x["price"])[:max_levels]
    return {"support": support, "resistance": resistance}


def _fit_line(points: list[dict]) -> tuple[float, float] | None:
    if len(points) < 2:
        return None
    x = np.array([p["i"] for p in points], dtype=float)
    y = np.array([p["price"] for p in points], dtype=float)
    slope, intercept = np.polyfit(x, y, 1)
    return float(slope), float(intercept)


def trendlines(df: pd.DataFrame, k: int = 5, points: int = 3, lookback: int = 250) -> list[dict]:
    """Trendlinien durch die letzten Swing-Tiefs (Unterstützung) bzw. -Hochs (Widerstand)."""
    sub = df.iloc[-lookback:]
    if len(sub) < 2 * k + 2:
        return []
    offset = len(df) - len(sub)
    sw = swings(sub, k)
    out = []
    for kind, label in (("low", "Aufwärts-/Unterstützungslinie"), ("high", "Abwärts-/Widerstandslinie")):
        pts = [s for s in sw if s["kind"] == kind][-points:]
        fit = _fit_line(pts)
        if fit is None:
            continue
        slope, intercept = fit
        n_last = len(sub) - 1
        value_now = slope * n_last + intercept
        tol = 0.01 * float(sub["close"].iloc[-1])
        resid = [abs(p["price"] - (slope * p["i"] + intercept)) for p in pts]
        out.append({
            "kind": "support" if kind == "low" else "resistance",
            "label": label,
            "slope_per_bar": slope,
            "slope_pct_per_bar": slope / value_now * 100 if value_now else None,
            "start": {"ts": sub.index[pts[0]["i"]], "price": slope * pts[0]["i"] + intercept},
            "end": {"ts": sub.index[n_last], "price": value_now},
            "value_now": value_now,
            "touches": int(sum(r <= tol for r in resid)),
            "points": [{"ts": sub.index[p["i"]], "price": p["price"], "i": p["i"] + offset} for p in pts],
        })
    return out


def volume_profile(df: pd.DataFrame, interval: str, bins: int = 24, value_area: float = 0.70) -> dict:
    """Volumenprofil – nur mit Intraday-Auflösung sinnvoll (sonst nicht verfügbar)."""
    if interval not in INTRADAY_INTERVALS:
        return {"available": False,
                "reason": "Auflösung zu grob – das Volumenprofil benötigt Intraday-Kerzen (≤ 1 h)."}
    d = df.dropna(subset=["high", "low", "close", "volume"])
    if len(d) < 20 or float(d["volume"].sum()) <= 0:
        return {"available": False, "reason": "Zu wenige Intraday-Kerzen mit Volumen."}
    lo, hi = float(d["low"].min()), float(d["high"].max())
    if hi <= lo:
        return {"available": False, "reason": "Keine Preisspanne."}
    edges = np.linspace(lo, hi, bins + 1)
    vol = np.zeros(bins)
    for h, low, v in zip(d["high"].astype(float), d["low"].astype(float), d["volume"].astype(float), strict=False):
        # Volumen gleichmäßig über die Spanne der Kerze verteilen
        lo_i = max(0, int(np.searchsorted(edges, low, side="right") - 1))
        hi_i = min(bins - 1, int(np.searchsorted(edges, h, side="right") - 1))
        cnt = hi_i - lo_i + 1
        vol[lo_i:hi_i + 1] += v / cnt
    poc_i = int(np.argmax(vol))
    order = np.argsort(-vol)
    total, acc, area = vol.sum(), 0.0, []
    for i in order:
        area.append(int(i))
        acc += vol[i]
        if acc >= value_area * total:
            break
    return {
        "available": True,
        "bins": [{"low": float(edges[i]), "high": float(edges[i + 1]), "volume": float(vol[i])} for i in range(bins)],
        "poc": float((edges[poc_i] + edges[poc_i + 1]) / 2),
        "value_area_low": float(edges[min(area)]),
        "value_area_high": float(edges[max(area) + 1]),
    }
