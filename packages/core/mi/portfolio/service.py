"""Portfolio-Dienste mit Datenbankzugriff: Bewertung, Bestände, Zusammenfassung, Allokation.

Fehlende Kurse werden NIE als 0 bewertet: Positionen ohne Kurs (oder ohne Devisenkurs)
erscheinen mit `market_value=None`, die Summe wird als unvollständig markiert.
"""
from __future__ import annotations

from datetime import datetime
from decimal import Decimal

import numpy as np
import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..data import read
from ..models import Instrument, Portfolio, Quote, Transaction, utcnow
from .ledger import ZERO, D, LedgerResult, Tx, money, run

CASH_LABEL = "Liquidität"


def load_transactions(db: Session, portfolio_id: int, until: datetime | None = None) -> list[Tx]:
    q = select(Transaction).where(Transaction.portfolio_id == portfolio_id)
    if until is not None:
        q = q.where(Transaction.executed_at <= until)
    return [Tx.from_row(r) for r in db.scalars(q.order_by(Transaction.executed_at, Transaction.id))]


def ledger(db: Session, portfolio_id: int, until: datetime | None = None) -> LedgerResult:
    return run(load_transactions(db, portfolio_id, until))


def fx_now(db: Session, ccy: str | None, base: str, cache: dict | None = None) -> Decimal | None:
    ccy = (ccy or base).upper()
    if ccy == base.upper():
        return Decimal(1)
    key = (ccy, base)
    if cache is not None and key in cache:
        return cache[key]
    r = read.fx_rate(db, ccy, base)
    val = D(r) if r else None
    if cache is not None:
        cache[key] = val
    return val


def holdings(db: Session, portfolio: Portfolio, led: LedgerResult | None = None) -> list[dict]:
    """Offene Positionen mit Bewertung (Basiswährung) und Kurs-Aktualität."""
    led = led or ledger(db, portfolio.id)
    base = portfolio.base_currency or "EUR"
    open_pos = led.open_positions()
    if not open_pos:
        return []
    ids = list(open_pos)
    insts = {i.id: i for i in db.scalars(select(Instrument).where(Instrument.id.in_(ids)))}
    from ..data.licensing import redact_quote

    quotes = {q.instrument_id: redact_quote(q)
              for q in db.scalars(select(Quote).where(Quote.instrument_id.in_(ids)))}
    fx_cache: dict = {}
    rows = []
    for iid, pos in open_pos.items():
        inst = insts.get(iid)
        q = quotes.get(iid)
        qty = pos.quantity
        price = D(q.price) if q is not None and q.price is not None else None
        ccy = (q.currency if q is not None and q.currency else (inst.currency if inst else pos.currency)) or base
        fx = fx_now(db, ccy, base, fx_cache)
        warnings = []
        mv = day_change = None
        if price is None:
            warnings.append("Kein Kurs verfügbar – Position nicht bewertet")
        elif fx is None:
            warnings.append(f"Kein Devisenkurs {ccy}/{base} – Position nicht bewertet")
        else:
            mv = qty * price * fx
            if q is not None and q.reference_close is not None:
                day_change = qty * (price - D(q.reference_close)) * fx
        cost = pos.cost_base
        unreal = mv - cost if mv is not None else None
        rows.append({
            "instrument_id": iid,
            "ticker": inst.ticker if inst else None,
            "name": inst.name if inst else None,
            "asset_class": inst.asset_class if inst else None,
            "sector": inst.sector if inst else None,
            "region": inst.region if inst else None,
            "country": inst.country if inst else None,
            "currency": ccy,
            "quantity": qty,
            "price": price,
            "fx_rate": fx,
            "market_value": mv,
            "cost_basis": cost,
            "avg_cost": pos.avg_cost_base,
            "unrealized": unreal,
            "unrealized_pct": (unreal / cost * 100) if unreal is not None and cost else None,
            "realized": pos.realized,
            "dividends": pos.dividends,
            "day_change": day_change,
            "first_buy": pos.first_buy,
            "lots": [{"quantity": lot.quantity, "cost_basis": lot.cost_base, "acquired_at": lot.acquired_at,
                      "price": lot.price, "fx_rate": lot.fx_rate} for lot in pos.lots],
            "quote": read.quote_view(q, inst) if inst is not None else None,
            "warnings": warnings,
        })
    total = sum((r["market_value"] for r in rows if r["market_value"] is not None), ZERO)
    for r in rows:
        r["weight"] = (r["market_value"] / total * 100) if r["market_value"] is not None and total else None
    rows.sort(key=lambda r: (r["market_value"] is None, -(r["market_value"] or 0)))
    return rows


def summary(db: Session, portfolio: Portfolio) -> tuple[dict, list[dict], LedgerResult]:
    led = ledger(db, portfolio.id)
    rows = holdings(db, portfolio, led)
    complete = all(r["market_value"] is not None for r in rows)
    securities = sum((r["market_value"] for r in rows if r["market_value"] is not None), ZERO)
    cost_open = sum((r["cost_basis"] for r in rows), ZERO)
    unreal = sum((r["unrealized"] for r in rows if r["unrealized"] is not None), ZERO)
    day = sum((r["day_change"] for r in rows if r["day_change"] is not None), ZERO)
    value = securities + led.cash
    invested = led.invested
    total_gain = value - invested
    day_base = value - day
    return {
        "value": value,
        "securities_value": securities,
        "cash": led.cash,
        "invested": invested,
        "implicit_deposits": led.implicit_deposits,
        "cost_basis_open": cost_open,
        "unrealized": unreal,
        "realized": led.realized_total,
        "dividends": led.dividends_total,
        "interest": led.interest_total,
        "fees": led.fees_total,
        "taxes": led.taxes_total,
        "total_gain": total_gain,
        "total_gain_pct": (total_gain / invested * 100) if invested > 0 else None,
        "day_change": day,
        "day_change_pct": (day / day_base * 100) if day_base > 0 else None,
        "complete": complete,
        "positions": len(rows),
        "warnings": led.warnings + [w for r in rows for w in r["warnings"]],
        "as_of": utcnow(),
    }, rows, led


def allocations(db: Session, portfolio: Portfolio) -> dict:
    summ, rows, led = summary(db, portfolio)
    valued = [r for r in rows if r["market_value"] is not None]
    total = sum((r["market_value"] for r in valued), ZERO) + max(led.cash, ZERO)

    def group(key: str, labels: dict | None = None, cash_key: str = CASH_LABEL) -> list[dict]:
        acc: dict[str, Decimal] = {}
        for r in valued:
            k = r.get(key) or "unbekannt"
            if labels:
                k = labels.get(k, k)
            acc[k] = acc.get(k, ZERO) + r["market_value"]
        if led.cash > 0:
            acc[cash_key] = acc.get(cash_key, ZERO) + led.cash
        items = [{"label": k, "value": v, "pct": (v / total * 100) if total else None} for k, v in acc.items()]
        return sorted(items, key=lambda x: -x["value"])

    asset_labels = {"stock": "Aktien", "etf": "ETFs", "fund": "Fonds", "crypto": "Krypto", "commodity": "Rohstoffe",
                    "bond": "Anleihen", "fx": "Devisen", "index": "Indizes"}
    return {
        "total": total,
        "asset_class": group("asset_class", asset_labels),
        "sector": group("sector"),
        "region": group("region"),
        "currency": group("currency", cash_key=(portfolio.base_currency or "EUR").upper()),  # Kasse in Basiswährung
        "positions": [{"label": r["ticker"] or str(r["instrument_id"]), "instrument_id": r["instrument_id"],
                       "value": r["market_value"], "pct": (r["market_value"] / total * 100) if total else None}
                      for r in valued],
        "unvalued": [r["ticker"] for r in rows if r["market_value"] is None],
        "correlation": correlation(db, [r["instrument_id"] for r in valued], labels={r["instrument_id"]: r["ticker"] for r in valued}),
    }


def correlation(db: Session, instrument_ids: list[int], *, days: int = 365, min_obs: int = 60,
                labels: dict | None = None) -> dict:
    """Korrelationsmatrix täglicher (bereinigter) Renditen; None bei zu wenig Überlappung."""
    if len(instrument_ids) < 2:
        return {"labels": [], "matrix": [], "observations": 0, "note": "Mindestens zwei bewertete Positionen nötig"}
    start = utcnow() - pd.Timedelta(days=days)
    closes = read.daily_closes(db, instrument_ids, start=start.to_pydatetime() if hasattr(start, "to_pydatetime") else start)
    if closes.empty:
        return {"labels": [], "matrix": [], "observations": 0, "note": "Keine Kurshistorie verfügbar"}
    rets = closes.ffill(limit=3).pct_change(fill_method=None)
    ids = [i for i in instrument_ids if i in rets.columns]
    lab = [str((labels or {}).get(i, i)) for i in ids]
    mat: list[list[float | None]] = []
    nobs = 0
    for a in ids:
        row = []
        for b in ids:
            pair = rets[[a, b]].dropna() if a != b else rets[[a]].dropna()
            n = len(pair)
            nobs = max(nobs, n)
            if a == b:
                row.append(1.0 if n >= min_obs else None)
            elif n >= min_obs:
                c = float(np.corrcoef(pair[a], pair[b])[0, 1])
                row.append(None if np.isnan(c) else round(c, 4))
            else:
                row.append(None)
        mat.append(row)
    return {"labels": lab, "ids": ids, "matrix": mat, "observations": nobs,
            "note": None if nobs >= min_obs else f"Weniger als {min_obs} gemeinsame Handelstage"}


def serialize_money(obj):
    """Wandelt Decimal rekursiv in Dezimal-Strings (Geld) um; Quoten bleiben Zahlen."""
    if isinstance(obj, Decimal):
        return money(obj)
    if isinstance(obj, dict):
        return {k: serialize_money(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [serialize_money(v) for v in obj]
    return obj
