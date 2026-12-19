"""Screener-Ausführung: Werte je Instrument ermitteln, Filter in Python auswerten (kein freies SQL),
sortieren, paginieren, CSV exportieren. Fehlende Werte werden nie durch Nullen ersetzt – betroffene
Titel fallen aus dem Ergebnis und werden je Feld gezählt."""
from __future__ import annotations

import csv
import io
import math
from datetime import timedelta
from typing import Any

import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..data import read
from ..data.licensing import viewer_privileged
from ..models import Instrument, Score
from ..strategy import indicators as ind
from ..util import utcnow
from .fields import DEFAULT_COLUMNS, FIELDS, FUNDAMENTAL_FIELDS, TECHNICAL_FIELDS
from .filters import describe, matches, validate_definition

NON_INVESTABLE = {"fx", "index", "rate", "volatility"}
MAX_UNIVERSE = 3000
# Screener-Feld -> Kennzahl in mi.analytics.fundamental.snapshot()["ratios"]
RATIO_KEYS = {"pe": "pe", "pb": "pb", "ps": "ps", "ev_ebitda": "ev_ebitda", "dividend_yield": "dividend_yield",
              "payout_ratio": "payout_ratio", "roe": "roe", "roic": "roic", "gross_margin": "gross_margin",
              "operating_margin": "operating_margin", "net_margin": "net_margin",
              "revenue_growth": "revenue_growth_yoy", "eps_growth": "eps_growth_yoy",
              "debt_to_equity": "debt_to_equity"}
# Fallback: Rohkennzahlen aus mi.data.read.latest_fundamentals (Anbieterkennzahlen, Periode TTM)
RAW_KEYS = {"pe": ("pe_ttm", "pe", "pe_ratio"), "pb": ("pb",), "ps": ("ps",), "ev_ebitda": ("ev_ebitda",),
            "dividend_yield": ("dividend_yield",), "payout_ratio": ("payout_ratio",), "roe": ("roe",),
            "roic": ("roic",), "gross_margin": ("gross_margin",), "operating_margin": ("operating_margin",),
            "net_margin": ("net_margin",), "revenue_growth": ("revenue_growth_yoy", "revenue_growth"),
            "eps_growth": ("eps_growth_yoy", "eps_growth"), "debt_to_equity": ("debt_to_equity",)}


def _num(x: Any) -> float | None:
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(v) or math.isinf(v) else v


def _pct_unit(value: float | None, unit: str | None) -> float | None:
    """Annahme (dokumentiert): Einheit "%"/"pct" = Prozentpunkte; "ratio"/"fraction" oder ohne Einheit
    bei |x| ≤ 1,5 = Anteil → ×100."""
    if value is None:
        return None
    u = (unit or "").strip().lower()
    if u in ("%", "pct", "percent", "prozent"):
        return value
    if u in ("ratio", "fraction", "anteil") or (not u and abs(value) <= 1.5):
        return value * 100.0
    return value


class _Ctx:
    def __init__(self, db: Session):
        self.db = db
        self.fx_cache: dict[str, float | None] = {}

    def fx_eur(self, ccy: str | None) -> float | None:
        c = (ccy or "EUR").upper()
        if c not in self.fx_cache:
            self.fx_cache[c] = read.fx_rate(self.db, c, "EUR")
        return self.fx_cache[c]


def _instrument_values(inst: Instrument) -> dict:
    return {"asset_class": inst.asset_class, "membership": list(inst.memberships or []), "sector": inst.sector,
            "country": inst.country, "currency": (inst.currency or "").upper() or None,
            "name": f"{inst.ticker} {inst.name}"}


def _quote_values(ctx: _Ctx, inst: Instrument, q: dict | None, notes: dict) -> dict:
    out: dict[str, Any] = {}
    if not q:
        return out
    price = _num(q.get("price"))
    out["price"] = price
    out["change_pct"] = _num(q.get("change_pct"))
    fx = ctx.fx_eur(q.get("currency") or inst.currency)
    mcap = _num(q.get("market_cap"))
    if mcap is not None:
        if fx is None:
            notes["market_cap"] = "Devisenkurs für EUR-Umrechnung fehlt"
        else:
            out["market_cap"] = mcap * fx
    vol = _num(q.get("avg_volume_20d"))
    out["avg_volume_20d"] = vol
    if vol is not None and price is not None and fx is not None:
        out["turnover_eur"] = vol * price * fx
    hi = _num(q.get("high_52w"))
    if hi and price is not None and hi > 0:
        out["dist_52w_high_pct"] = (price / hi - 1.0) * 100.0
    return out


def _latest_scores(db: Session, ids: list[int]) -> dict[int, Score]:
    out: dict[int, Score] = {}
    if not viewer_privileged():  # Scores/Rankings nur für Eigentümer/Admin
        return out
    for i in range(0, len(ids), 500):
        chunk = ids[i:i + 500]
        for s in db.scalars(select(Score).where(Score.instrument_id.in_(chunk), Score.is_latest.is_(True))
                            .order_by(Score.as_of)):
            out[s.instrument_id] = s
    return out


def _score_values(s: Score | None) -> dict:
    if s is None:
        return {}
    out: dict[str, Any] = {"score_total": _num(s.total), "score_rating": s.rating, "score_risk": _num(s.risk),
                           "score_coverage": None if s.coverage is None else float(s.coverage) * 100.0}
    for k, c in (s.components or {}).items():
        if k.startswith("_") or not isinstance(c, dict):
            continue
        if f"score_{k}" in FIELDS:
            out[f"score_{k}"] = _num(c.get("score"))
    return out


def _technical_values(db: Session, iid: int, needed: set[str]) -> dict:
    df = read.bars(db, iid, "1d", start=utcnow() - timedelta(days=420), adjusted=True)
    if df is None or df.empty or "close" not in df:
        return {}
    close = df["close"].astype(float).dropna()
    if len(close) < 15:
        return {}
    last = close.iloc[-1]
    out: dict[str, Any] = {}

    def lastv(s: pd.Series) -> float | None:
        return _num(s.iloc[-1]) if len(s) else None

    if "rsi14" in needed:
        out["rsi14"] = lastv(ind.rsi(close, 14))
    for key, n in (("sma50_dist_pct", 50), ("sma200_dist_pct", 200)):
        if key in needed:
            sma = lastv(ind.sma(close, n))
            out[key] = (last / sma - 1.0) * 100.0 if sma else None
    for key, n in (("momentum_1m", 21), ("momentum_3m", 63), ("momentum_6m", 126), ("momentum_12m", 252)):
        if key in needed and len(close) > n:
            out[key] = _num((last / close.iloc[-1 - n] - 1.0) * 100.0)
    if "volatility_1y" in needed:
        out["volatility_1y"] = lastv(ind.volatility(close, 252))
    if "drawdown_52w" in needed:
        hi = close.iloc[-252:].max()
        out["drawdown_52w"] = _num((last / hi - 1.0) * 100.0) if hi > 0 else None
    return out


def _fundamental_values(db: Session, iid: int, needed: set[str], notes: dict, score: Score | None) -> dict:
    out: dict[str, Any] = {}
    snap = None
    try:
        from ..analytics.fundamental import service as fsvc  # F-INSTRUMENT, defensiv
        snap = fsvc.snapshot(db, iid)
    except Exception:
        snap = None
    ratios = (snap or {}).get("ratios") or {}
    for key in needed:
        r = ratios.get(RATIO_KEYS.get(key, key))
        if isinstance(r, dict):
            val = _num(r.get("value"))
            if val is not None:
                out[key] = val
            elif r.get("note"):
                notes[key] = r["note"]
    missing = [k for k in needed if k not in out and k not in notes]
    if missing:
        raw = read.latest_fundamentals(db, iid)
        for key in missing:
            for m in RAW_KEYS.get(key, (key,)):
                row = raw.get(m)
                if row and _num(row.get("value")) is not None:
                    val = _num(row["value"])
                    out[key] = _pct_unit(val, row.get("unit")) if FIELDS[key].unit == "pct" else val
                    break
    if key_missing := [k for k in needed if k not in out and k not in notes]:
        met = (score.metrics if score is not None else None) or {}
        for key in key_missing:
            for m in RAW_KEYS.get(key, (key,)):
                if _num(met.get(m)) is not None:
                    out[key] = _num(met[m])
                    break
    if "pe" in out and out["pe"] is not None and out["pe"] <= 0:
        notes["pe"] = "KGV nicht sinnvoll (negatives Ergebnis)"
        out["pe"] = None
    return out


def _needed(defn: dict) -> set[str]:
    keys = {f["field"] for f in defn["filters"]} | set(defn.get("columns") or DEFAULT_COLUMNS)
    if defn.get("sort"):
        keys.add(defn["sort"]["field"])
    return keys


def universe(db: Session, defn: dict) -> list[Instrument]:
    uni = defn.get("universe") or {}
    rows = read.instruments(db, asset_class=uni.get("asset_class"), membership=uni.get("membership"))
    if not uni.get("asset_class"):
        rows = [r for r in rows if r.asset_class not in NON_INVESTABLE]
    return rows[:MAX_UNIVERSE]


def evaluate(db: Session, definition: dict | None) -> dict:
    """Wertet die (validierte) Definition vollständig aus und liefert sortierte Treffer."""
    defn = validate_definition(definition)
    insts = universe(db, defn)
    needed = _needed(defn)
    ctx = _Ctx(db)
    ids = [i.id for i in insts]
    quotes = read.quotes(db, ids)
    scores = _latest_scores(db, ids)  # auch für Marktkapitalisierungs-Fallback
    tech_needed = needed & TECHNICAL_FIELDS
    fund_needed = needed & FUNDAMENTAL_FIELDS

    # Günstige Filter zuerst: Instrument-/Kurs-/Score-Felder, teure (Technik/Fundamental) nur für Restmenge
    cheap = [f for f in defn["filters"] if FIELDS[f["field"]].source in ("instrument", "quote", "score")]
    costly = [f for f in defn["filters"] if f not in cheap]
    missing: dict[str, int] = {}
    failed: dict[str, int] = {}
    rows: list[dict] = []
    for inst in insts:
        notes: dict[str, str] = {}
        vals: dict[str, Any] = _instrument_values(inst)
        q = quotes.get(inst.id)
        vals.update(_quote_values(ctx, inst, q, notes))
        sc = scores.get(inst.id)
        vals.update(_score_values(sc))
        ok = True
        for f in cheap:
            v = vals.get(f["field"])
            if v is None:
                missing[f["field"]] = missing.get(f["field"], 0) + 1
                ok = False
                break
            if not matches(f, v):
                failed[f["field"]] = failed.get(f["field"], 0) + 1
                ok = False
                break
        if not ok:
            continue
        if tech_needed:
            vals.update(_technical_values(db, inst.id, tech_needed))
        if fund_needed and inst.asset_class == "stock":
            vals.update(_fundamental_values(db, inst.id, fund_needed, notes, sc))
        if "market_cap" in needed and vals.get("market_cap") is None and sc is not None:
            mc = _num((sc.metrics or {}).get("market_cap"))
            fx = ctx.fx_eur((sc.metrics or {}).get("currency") or inst.currency)
            if mc is not None and fx is not None:
                vals["market_cap"] = mc * fx
        for f in costly:
            v = vals.get(f["field"])
            if v is None:
                missing[f["field"]] = missing.get(f["field"], 0) + 1
                ok = False
                break
            if not matches(f, v):
                failed[f["field"]] = failed.get(f["field"], 0) + 1
                ok = False
                break
        if not ok:
            continue
        fr = (q or {}).get("freshness") or {}
        rows.append({
            "instrument_id": inst.id, "ticker": inst.ticker, "name": inst.name, "asset_class": inst.asset_class,
            "currency": (q or {}).get("currency") or inst.currency, "active": inst.active,
            "freshness": {"status": fr.get("status", "keine_quelle"), "label": fr.get("label"),
                          "provider": fr.get("provider")},
            "score_as_of": sc.as_of if sc is not None else None,
            "values": {k: vals.get(k) for k in needed if k in FIELDS and k != "name"},
            "notes": {k: v for k, v in notes.items() if k in needed},
        })

    sort = defn.get("sort") or ({"field": "score_total", "dir": "desc"})
    sk, rev = sort["field"], sort["dir"] == "desc"

    present = [r for r in rows if r["values"].get(sk) is not None]
    absent = sorted((r for r in rows if r["values"].get(sk) is None), key=lambda r: r["ticker"])
    present.sort(key=lambda r: r["ticker"])
    present.sort(key=lambda r: (r["values"][sk] if isinstance(r["values"][sk], (int, float))
                                else str(r["values"][sk]).lower()), reverse=rev)
    rows = present + absent  # fehlende Werte immer am Ende

    warnings = []
    if missing:
        warnings.append("Titel ohne Wert für ein Filterfeld wurden ausgeschlossen (nicht als 0 gewertet): "
                        + ", ".join(f"{FIELDS[k].label} {n}×" for k, n in sorted(missing.items())))
    stale = sum(1 for r in rows if r["freshness"]["status"] in ("veraltet", "keine_quelle"))
    if stale:
        warnings.append(f"{stale} Treffer ohne aktuellen Kurs (veraltet oder keine Quelle).")
    if not insts:
        warnings.append("Universum ist leer – keine passenden Instrumente in der Stammdatenbank.")
    return {
        "definition": defn,
        "description": describe(defn),
        "columns": defn.get("columns") or DEFAULT_COLUMNS,
        "sort": sort,
        "universe_size": len(insts),
        "matched": len(rows),
        "excluded_missing": missing,
        "excluded_by_filter": failed,
        "warnings": warnings,
        "as_of": utcnow(),
        "rows": rows,
    }


def run(db: Session, definition: dict | None, offset: int = 0, limit: int = 50) -> dict:
    res = evaluate(db, definition)
    rows = res.pop("rows")
    res["items"] = rows[offset:offset + limit]
    res["total"] = len(rows)
    res["offset"], res["limit"] = offset, limit
    return res


def _csv_num(v: Any) -> str:
    if v is None:
        return ""
    if isinstance(v, float):
        return f"{v:.6g}".replace(".", ",") if abs(v) < 1e6 else f"{v:.0f}"
    if isinstance(v, list):
        return ", ".join(map(str, v))
    return str(v)


def to_csv(db: Session, definition: dict | None) -> str:
    """CSV (Semikolon, Dezimalkomma, UTF-8 mit BOM) – für Excel in deutscher Ländereinstellung."""
    res = evaluate(db, definition)
    cols = [c for c in (res["columns"] or DEFAULT_COLUMNS)]
    for f in res["definition"]["filters"]:
        if f["field"] not in cols and f["field"] != "name":
            cols.append(f["field"])
    buf = io.StringIO()
    w = csv.writer(buf, delimiter=";", lineterminator="\n")
    w.writerow(["# Screener-Export", "Stand " + res["as_of"].strftime("%Y-%m-%d %H:%M UTC"),
                "Filter: " + " | ".join(res["description"]) if res["description"] else "Filter: keine"])
    w.writerow(["Ticker", "Name", "Anlageklasse", "Währung", "Kursstatus"]
               + [f"{FIELDS[c].label}" + (f" ({FIELDS[c].unit})" if FIELDS[c].unit else "") for c in cols])
    for r in res["rows"]:
        w.writerow([r["ticker"], r["name"], r["asset_class"], r["currency"] or "", r["freshness"]["status"]]
                   + [_csv_num(r["values"].get(c)) for c in cols])
    return "\ufeff" + buf.getvalue()
