"""Performance: Tageswerte, zeitgewichtete Rendite (TWR), XIRR, Benchmarkvergleich (Kap. 14).

Methode (dokumentiert, siehe docs/bereiche/F-PORTFOLIO.md):
* Tageswert V_t = Kasse_t + Σ Stück_i,t · Schlusskurs_i,t (unbereinigt, da Splits als
  Transaktionen gebucht werden) · Devisenkurs_t.
* Externe Zahlungen F_t (Ein-/Auszahlungen inkl. impliziter Einzahlungen) gelten zum
  Tagesende: r_t = (V_t − F_t) / V_{t−1} − 1; ist V_{t−1} = 0, gilt r_t = V_t / F_t − 1.
  Damit verzerren Zahlungsströme die Rendite nicht – ein Depot, das nur den Benchmark
  enthält, hat exakt dessen Rendite, unabhängig vom Zeitpunkt der Einzahlungen.
* Benchmark: reine Kursrendite (bereinigt um Dividenden/Splits, adj_close) ab demselben Starttag.
* XIRR: interner Zinsfuß der externen Zahlungen plus Endwert (Anlegersicht).
* Fehlende Kurse: letzter bekannter Schluss (max. 5 Handelstage), davor der Transaktionskurs.
  Fehlt beides, wird die Position mit dem letzten Transaktionskurs bewertet und gemeldet.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta
from decimal import Decimal

import numpy as np
import pandas as pd
from scipy.optimize import brentq
from sqlalchemy.orm import Session

from ..data import read
from ..models import Instrument, Portfolio, utcnow
from .ledger import D, ZERO, Ledger, Tx, sort_key
from .service import load_transactions


def _fx_series(db: Session, ccy: str, base: str, index: pd.DatetimeIndex) -> pd.Series | None:
    ccy, base = ccy.upper(), base.upper()
    if ccy == base:
        return pd.Series(1.0, index=index)
    for ticker, invert in ((f"{ccy}{base}", False), (f"{base}{ccy}", True)):
        inst = read.instrument(db, ticker)
        if inst is None or inst.asset_class != "fx":
            continue
        df = read.bars(db, inst.id, "1d", adjusted=False)
        if df.empty:
            continue
        s = df["close"].astype(float)
        s.index = s.index.normalize()
        s = s[~s.index.duplicated(keep="last")]
        if invert:
            s = 1.0 / s
        return s.reindex(s.index.union(index)).sort_index().ffill().reindex(index)
    return None


def daily_values(db: Session, portfolio: Portfolio, start: date | None = None, end: date | None = None) -> dict:
    """Tagesreihe: Wert, externe Zahlungen, investiertes Kapital, Tagesrendite, TWR kumuliert."""
    base = portfolio.base_currency or "EUR"
    txs = sorted(load_transactions(db, portfolio.id), key=sort_key)
    warnings: list[str] = []
    if not txs:
        return {"series": [], "warnings": ["Keine Transaktionen erfasst"], "twr": None, "xirr": None}
    first = txs[0].executed_at.date()
    end_d = end or utcnow().date()
    inst_ids = sorted({t.instrument_id for t in txs if t.instrument_id is not None})
    # Handelstage: Werktage zwischen erstem Umsatz und Ende
    index = pd.bdate_range(first, end_d)
    if len(index) == 0:
        index = pd.DatetimeIndex([pd.Timestamp(first)])
    prices: dict[int, pd.Series] = {}
    fx: dict[int, pd.Series] = {}
    currencies: dict[int, str] = {}
    for iid in inst_ids:
        inst = db.get(Instrument, iid)
        ccy = (inst.currency if inst and inst.currency else None) or next(
            (t.currency for t in txs if t.instrument_id == iid), base)
        currencies[iid] = ccy
        df = read.bars(db, iid, "1d", adjusted=False)
        s = df["close"].astype(float) if not df.empty else pd.Series(dtype=float)
        if not s.empty:
            s.index = s.index.normalize()
            s = s[~s.index.duplicated(keep="last")]
        # Transaktionskurse als Stützstellen vor dem ersten Kursbalken
        tx_pts = {pd.Timestamp(t.executed_at.date()): float(t.price) for t in txs
                  if t.instrument_id == iid and t.kind in ("buy", "sell") and t.price > 0}
        if s.empty:
            if tx_pts:
                warnings.append(f"Keine Kurshistorie für {inst.ticker if inst else iid} – Bewertung mit Transaktionskursen")
            s = pd.Series(tx_pts, dtype=float).sort_index()
        else:
            extra = {k: v for k, v in tx_pts.items() if k < s.index[0]}
            if extra:
                s = pd.concat([pd.Series(extra, dtype=float), s]).sort_index()
        prices[iid] = s.reindex(s.index.union(index)).sort_index().ffill().reindex(index)
        fxs = _fx_series(db, ccy, base, index)
        if fxs is None or fxs.isna().all():
            # letzter Transaktions-Devisenkurs fortgeschrieben (gemeldet)
            last_fx = {pd.Timestamp(t.executed_at.date()): float(t.fx_rate) for t in txs
                       if t.instrument_id == iid and t.kind in ("buy", "sell")}
            if ccy.upper() != base.upper():
                warnings.append(f"Kein Devisenverlauf {ccy}/{base} – Transaktions-Devisenkurs fortgeschrieben")
            fxs = pd.Series(last_fx, dtype=float).sort_index()
            fxs = fxs.reindex(fxs.index.union(index)).sort_index().ffill().reindex(index).fillna(1.0)
        fx[iid] = fxs.bfill()

    led = Ledger()
    i_tx = 0
    rows = []
    prev_v = 0.0
    twr = 1.0
    flows_all: list[tuple[datetime, Decimal]] = []
    for ts in index:
        day_end = datetime.combine(ts.date(), datetime.max.time())
        n_flows_before = len(led.flows)
        while i_tx < len(txs) and txs[i_tx].executed_at <= day_end:
            led.apply(txs[i_tx])
            i_tx += 1
        f = float(sum((fl for _, fl in led.flows[n_flows_before:]), ZERO))
        sec = 0.0
        missing = False
        for iid, pos in led.positions.items():
            q = float(pos.quantity)
            if q == 0:
                continue
            p = prices[iid].get(ts)
            fxv = fx[iid].get(ts)
            if p is None or np.isnan(p) or fxv is None or np.isnan(fxv):
                missing = True
                continue
            sec += q * float(p) * float(fxv)
        v = float(led.cash) + sec
        if prev_v > 0:
            r = (v - f) / prev_v - 1.0
        elif f > 0:
            r = v / f - 1.0
        else:
            r = 0.0
        twr *= 1.0 + r
        invested = float(sum((fl for _, fl in led.flows), ZERO))
        rows.append({"date": ts.date(), "value": v, "flow": f, "invested": invested, "return": r,
                     "twr": twr - 1.0, "incomplete": missing})
        prev_v = v
    flows_all = list(led.flows)
    if any(r["incomplete"] for r in rows):
        warnings.append("An einigen Tagen fehlten Kurse – diese Positionen wurden an diesen Tagen nicht bewertet")
    if start:
        rows = _rebase(rows, start)
    final_v = rows[-1]["value"] if rows else 0.0
    return {
        "series": rows,
        "twr": rows[-1]["twr"] if rows else None,
        "xirr": xirr(flows_all, final_v, datetime.combine(end_d, datetime.min.time())),
        "warnings": sorted(set(warnings + led.warnings)),
        "implicit_deposits": float(led.implicit),
    }


def _rebase(rows: list[dict], start: date) -> list[dict]:
    sub = [r for r in rows if r["date"] >= start]
    if not sub:
        return sub
    acc = 1.0
    out = []
    for i, r in enumerate(sub):
        acc *= 1.0 + (r["return"] if i > 0 else 0.0)
        out.append({**r, "twr": acc - 1.0})
    return out


def xirr(flows: list[tuple[datetime, Decimal]], final_value: float, final_date: datetime) -> float | None:
    """Annualisierter interner Zinsfuß (Anlegersicht: Einzahlung negativ, Endwert positiv)."""
    cfs = [(d, -float(a)) for d, a in flows if a != 0]
    if not cfs or final_value <= 0:
        return None
    cfs.append((final_date, float(final_value)))
    t0 = min(d for d, _ in cfs)
    years = np.array([(d - t0).total_seconds() / (365.25 * 86400) for d, _ in cfs])
    amts = np.array([a for _, a in cfs])
    if years.max() < 1 / 365:
        return None

    def npv(rate: float) -> float:
        return float(np.sum(amts / (1.0 + rate) ** years))

    try:
        return float(brentq(npv, -0.9999, 100.0, maxiter=500))
    except (ValueError, RuntimeError):
        return None


def benchmark_series(db: Session, benchmark_id: int, dates: list[date]) -> dict:
    inst = db.get(Instrument, benchmark_id)
    if inst is None or not dates:
        return {"instrument_id": benchmark_id, "series": [], "note": "Benchmark nicht gefunden"}
    df = read.bars(db, benchmark_id, "1d", adjusted=True)
    if df.empty:
        return {"instrument_id": benchmark_id, "ticker": inst.ticker, "series": [],
                "note": "Keine Kurshistorie für den Benchmark"}
    s = df["close"].astype(float)
    s.index = s.index.normalize()
    s = s[~s.index.duplicated(keep="last")]
    idx = pd.DatetimeIndex([pd.Timestamp(d) for d in dates])
    aligned = s.reindex(s.index.union(idx)).sort_index().ffill().reindex(idx)
    first_valid = aligned.first_valid_index()
    if first_valid is None:
        return {"instrument_id": benchmark_id, "ticker": inst.ticker, "series": [],
                "note": "Benchmark-Historie beginnt nach dem Betrachtungszeitraum"}
    basev = aligned.loc[first_valid]
    series = [{"date": d.date(), "return": (float(v) / basev - 1.0) if not np.isnan(v) else None}
              for d, v in aligned.items()]
    return {"instrument_id": benchmark_id, "ticker": inst.ticker, "name": inst.name, "series": series,
            "note": None if first_valid == idx[0] else "Benchmark-Historie beginnt später als das Depot"}


RANGES = {"1m": 31, "3m": 92, "6m": 183, "1y": 365, "3y": 1096, "5y": 1827}


def performance(db: Session, portfolio: Portfolio, range_: str = "max", benchmark_id: int | None = None) -> dict:
    start = None
    if range_ in RANGES:
        start = utcnow().date() - timedelta(days=RANGES[range_])
    elif range_ == "ytd":
        start = date(utcnow().year, 1, 1)
    res = daily_values(db, portfolio, start=start)
    bid = benchmark_id or portfolio.benchmark_instrument_id
    rows = res["series"]
    bench = benchmark_series(db, bid, [r["date"] for r in rows]) if bid else None
    twr = res["twr"]
    days = (rows[-1]["date"] - rows[0]["date"]).days if len(rows) > 1 else 0
    ann = ((1 + twr) ** (365.25 / days) - 1) if twr is not None and days >= 365 else None
    bench_total = None
    if bench and bench["series"]:
        vals = [p["return"] for p in bench["series"] if p["return"] is not None]
        bench_total = vals[-1] if vals else None
    return {
        "range": range_,
        "series": [{"date": r["date"], "value": r["value"], "invested": r["invested"], "twr": r["twr"],
                    "flow": r["flow"]} for r in rows],
        "twr_total": twr,
        "twr_annualized": ann,
        "xirr": res["xirr"],
        "benchmark": bench,
        "benchmark_total": bench_total,
        "excess": (twr - bench_total) if twr is not None and bench_total is not None else None,
        "warnings": res["warnings"],
        "method": "Zeitgewichtete Rendite (Zahlungen zum Tagesende), Benchmark als Kursrendite inkl. Dividenden",
    }
