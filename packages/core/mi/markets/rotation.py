"""Sektorrotation (Kap. 03): relative Stärke der Sektoren ggü. einer Benchmark.

Methode (dokumentiert, deterministisch):
* Sektorindex = gleichgewichteter Index der Tagesrenditen der Sektormitglieder
  (bereinigte Schlusskurse), Benchmark = gleichgewichteter Index aller Werte des Universums.
* RS = Sektorindex / Benchmarkindex.
* RS-Ratio = 100 · RS / gleitender Mittelwert(RS, Fenster).
* RS-Momentum = 100 · RS-Ratio(t) / RS-Ratio(t − Verzögerung).
* Quadranten: Führend (≥100/≥100), Abschwächend (≥100/<100), Nachlaufend (<100/<100),
  Verbessernd (<100/≥100). Angelehnt an Relative-Rotation-Graphen, keine proprietäre JdK-Formel.
"""
from __future__ import annotations

from datetime import datetime, timedelta

import pandas as pd
from sqlalchemy.orm import Session

from ..data import read
from ..models import utcnow
from .common import universe_members
from .config import cfg

QUADRANTS = {
    (True, True): "fuehrend", (True, False): "abschwaechend",
    (False, False): "nachlaufend", (False, True): "verbessernd",
}
QUADRANT_LABELS = {"fuehrend": "Führend", "abschwaechend": "Abschwächend", "nachlaufend": "Nachlaufend",
                   "verbessernd": "Verbessernd"}


def _equal_weight_index(closes: pd.DataFrame) -> pd.Series:
    rets = closes.pct_change(fill_method=None).iloc[1:]
    mean = rets.mean(axis=1, skipna=True)
    idx = (1.0 + mean.fillna(0.0)).cumprod()
    return pd.concat([pd.Series([1.0], index=[closes.index[0]]), idx])


def sector_series(db: Session, universe: str | None = None, days: int = 400,
                  now: datetime | None = None) -> tuple[dict[str, pd.Series], pd.Series | None, dict[str, int]]:
    """Gleichgewichtete Sektorindizes und Benchmarkindex aus Tagesschlüssen des Universums."""
    now = now or utcnow()
    c = cfg()
    min_members = int(c.get("rotation_min_members", 3))
    members = [m for m in universe_members(db, universe, "stock") if m.sector]
    if not members:
        return {}, None, {}
    closes = read.daily_closes(db, [m.id for m in members], start=now - timedelta(days=days), adjusted=True)
    if closes.empty or len(closes) < 3:
        return {}, None, {}
    closes.index = pd.DatetimeIndex(closes.index).normalize()
    closes = closes.groupby(level=0).last().sort_index()
    bench = _equal_weight_index(closes)
    by_sector: dict[str, list[int]] = {}
    for m in members:
        if m.id in closes.columns:
            by_sector.setdefault(m.sector, []).append(m.id)
    out, counts = {}, {}
    for sector, ids in by_sector.items():
        counts[sector] = len(ids)
        if len(ids) < min_members:
            continue
        out[sector] = _equal_weight_index(closes[ids])
    return out, bench, counts


def rotation(db: Session, universe: str | None = None, tail: int = 5, now: datetime | None = None) -> dict:
    now = now or utcnow()
    c = cfg()
    window = int(c.get("rotation_window", 50))
    lag = int(c.get("rotation_momentum_lag", 10))
    sectors, bench, counts = sector_series(db, universe, now=now)
    items, insufficient = [], []
    for sector, count in sorted(counts.items()):
        s = sectors.get(sector)
        if s is None or bench is None:
            insufficient.append({"sector": sector, "members": count, "reason": "Zu wenige Werte mit Kursdaten"})
            continue
        rs = (s / bench).dropna()
        if len(rs) < window + lag + 1:
            insufficient.append({"sector": sector, "members": count, "reason": "Historie zu kurz"})
            continue
        ratio = 100.0 * rs / rs.rolling(window).mean()
        mom = 100.0 * ratio / ratio.shift(lag)
        df = pd.DataFrame({"ratio": ratio, "momentum": mom}).dropna()
        if df.empty:
            insufficient.append({"sector": sector, "members": count, "reason": "Historie zu kurz"})
            continue
        # Schweif: wöchentliche Punkte (jeder 5. Handelstag) bis heute
        pts = df.iloc[::-5].head(tail).iloc[::-1]
        last = df.iloc[-1]
        quadrant = QUADRANTS[(bool(last["ratio"] >= 100), bool(last["momentum"] >= 100))]
        perf = {}
        for label, n in (("1m", 21), ("3m", 63)):
            perf[label] = float((s.iloc[-1] / s.iloc[-1 - n] - 1) * 100) if len(s) > n else None
            perf[f"bench_{label}"] = float((bench.iloc[-1] / bench.iloc[-1 - n] - 1) * 100) if len(bench) > n else None
            perf[f"{label}_excess"] = (perf[label] - perf[f"bench_{label}"]
                                       if perf[label] is not None and perf[f"bench_{label}"] is not None else None)
        items.append({
            "sector": sector, "members": count, "rs_ratio": float(last["ratio"]), "rs_momentum": float(last["momentum"]),
            "quadrant": quadrant, "quadrant_label": QUADRANT_LABELS[quadrant],
            "tail": [{"date": ts.date(), "rs_ratio": float(r["ratio"]), "rs_momentum": float(r["momentum"])}
                     for ts, r in pts.iterrows()],
            "performance": perf,
        })
    items.sort(key=lambda x: -x["rs_ratio"])
    return {"universe": universe or "alle", "as_of": now, "benchmark": "Gleichgewichtetes Universum",
            "window": window, "momentum_lag": lag, "items": items, "insufficient": insufficient,
            "method": __doc__.strip().splitlines()[0] if __doc__ else ""}
