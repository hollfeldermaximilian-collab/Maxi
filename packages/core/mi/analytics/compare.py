"""Vergleich von bis zu 10 Instrumenten: normierte Total Returns (adj_close), Kennzahlentabelle, Radar."""
from __future__ import annotations

import math
from datetime import datetime, timedelta

import numpy as np
import pandas as pd
from sqlalchemy.orm import Session

from ..data import read
from ..util import clean, utcnow

MAX_IDS = 10
RANGE_DAYS = {"1M": 31, "3M": 92, "6M": 183, "YTD": None, "1Y": 366, "3Y": 3 * 366, "5Y": 5 * 366, "MAX": None}
RADAR_AXES = [("technical", "Technik"), ("fundamental", "Qualität"), ("growth", "Wachstum"), ("valuation", "Bewertung"),
              ("stability", "Stabilität")]


def _start(rng: str, now: datetime) -> datetime | None:
    if rng == "YTD":
        return datetime(now.year, 1, 1)
    d = RANGE_DAYS.get(rng)
    return now - timedelta(days=d) if d else None


def _perf(s: pd.Series, days: int | None, now: datetime, ytd: bool = False) -> float | None:
    s = s.dropna()
    if len(s) < 2:
        return None
    ref_date = datetime(now.year, 1, 1) if ytd else now - timedelta(days=days)
    before = s[s.index <= ref_date]
    if before.empty:
        return None
    base = float(before.iloc[-1])
    return (float(s.iloc[-1]) / base - 1.0) * 100.0 if base else None


def _f(x):
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(v) or math.isinf(v) else v


def _radar(db: Session, iid: int) -> tuple[dict, str]:
    """Faktor-Scores aus dem Ranking-Bereich, sonst eigene Faktoren."""
    try:
        from ..scoring.read import latest_score  # Vertrag §5 (F-RANKING)

        sc = latest_score(db, iid)
    except Exception:  # noqa: BLE001 – Bereich optional
        sc = None
    if sc and sc.get("components"):
        vals = {}
        for k, _ in RADAR_AXES:
            c = sc["components"].get(k)
            vals[k] = _f(c.get("score")) if isinstance(c, dict) else _f(c)
        return vals, "ranking"
    from . import fundamental, technical

    vals = {}
    t = technical.factor_score(db, iid)
    vals["technical"] = t.score if t else None
    try:
        fs = fundamental.factor_scores(db, iid)
    except Exception:  # noqa: BLE001
        fs = {}
    for k in ("fundamental", "growth", "valuation", "stability"):
        vals[k] = fs[k].score if fs.get(k) else None
    return vals, "eigene_faktoren"


def compare(db: Session, ids: list[int], rng: str = "1Y", now: datetime | None = None) -> dict:
    ids = list(dict.fromkeys(int(i) for i in ids))
    if not ids:
        raise ValueError("Mindestens ein Instrument angeben")
    if len(ids) > MAX_IDS:
        raise ValueError(f"Höchstens {MAX_IDS} Instrumente vergleichbar")
    rng = rng.upper()
    if rng not in RANGE_DAYS:
        raise ValueError(f"Unbekannter Zeitraum {rng}")
    now = now or utcnow()
    insts = []
    for i in ids:
        inst = read.instrument(db, i)
        if inst is None:
            raise LookupError(f"Instrument {i} unbekannt")
        insts.append(inst)
    hist_start = now - timedelta(days=5 * 366 + 10) if rng != "MAX" else None
    series: dict[int, pd.Series] = {}
    for inst in insts:
        df = read.bars(db, inst.id, "1d", start=hist_start, adjusted=False)
        if df.empty:
            continue
        s = df["adj_close"].where(df["adj_close"].notna(), df["close"]).astype(float)
        s.index = s.index.normalize()
        series[inst.id] = s[~s.index.duplicated(keep="last")]
    start = _start(rng, now)
    lines, notes = [], []
    if series:
        wide = pd.DataFrame(series).sort_index()
        if start is not None:
            wide = wide[wide.index >= start]
        firsts = [wide[c].first_valid_index() for c in wide.columns if wide[c].notna().any()]
        common = max(firsts) if firsts else None
        if common is not None:
            w = wide[wide.index >= common].ffill()
            late = [c for c in wide.columns if wide[c].first_valid_index() is not None and wide[c].first_valid_index() > wide.index[0]]
            if late and start is not None:
                notes.append("Gemeinsamer Startpunkt später als gewählt, weil nicht für alle Werte Kurse ab Zeitraumbeginn vorliegen.")
            for inst in insts:
                if inst.id not in w:
                    continue
                col = w[inst.id].dropna()
                if col.empty:
                    continue
                base = float(col.iloc[0])
                pts = [{"time": int(pd.Timestamp(ts).timestamp()), "value": float(v / base * 100.0)} for ts, v in col.items()]
                lines.append({"instrument_id": inst.id, "ticker": inst.ticker, "name": inst.name, "points": pts})
    quotes = read.quotes(db, ids)
    rows = []
    radar = []
    for inst in insts:
        s = series.get(inst.id, pd.Series(dtype=float))
        rets = s.pct_change().dropna() if len(s) > 1 else pd.Series(dtype=float)
        last_year = rets[rets.index >= now - timedelta(days=366)]
        vol = float(last_year.std() * np.sqrt(252) * 100) if len(last_year) > 20 else None
        dd = None
        if len(s) > 1:
            s1 = s[s.index >= now - timedelta(days=366)]
            if len(s1) > 1:
                dd = float(((s1 / s1.cummax()) - 1).min() * 100)
        fund = {}
        if inst.asset_class == "stock":
            try:
                from .fundamental import snapshot as fsnap

                fsn = fsnap(db, inst.id)
                r = fsn.get("ratios") or {}
                fund = {k: (r.get(k) or {}).get("value") for k in ("pe", "market_cap", "dividend_yield", "ev_ebitda")}
            except Exception:  # noqa: BLE001
                fund = {}
        q = quotes.get(inst.id) or {}
        rows.append({
            "instrument_id": inst.id, "ticker": inst.ticker, "name": inst.name, "asset_class": inst.asset_class,
            "currency": inst.currency, "sector": inst.sector,
            "price": q.get("price"), "change_pct": q.get("change_pct"), "freshness": q.get("freshness"),
            "perf_1m": _perf(s, 31, now), "perf_3m": _perf(s, 92, now), "perf_1y": _perf(s, 366, now),
            "perf_ytd": _perf(s, None, now, ytd=True), "volatility_1y": vol, "max_drawdown_1y": dd, **fund,
        })
        vals, src = _radar(db, inst.id)
        radar.append({"instrument_id": inst.id, "ticker": inst.ticker, "source": src, "values": vals})
    if any(r["currency"] != rows[0]["currency"] for r in rows):
        notes.append("Renditen in jeweiliger Handelswährung (ohne Währungseffekt für den Anleger).")
    return clean({
        "range": rng, "as_of": now, "lines": lines, "table": rows,
        "radar": {"axes": [{"key": k, "label": lab} for k, lab in RADAR_AXES], "series": radar},
        "notes": notes,
        "method": "Total Return aus dividenden- und splitbereinigten Schlusskursen (adj_close), auf 100 am gemeinsamen Startpunkt normiert.",
    })
