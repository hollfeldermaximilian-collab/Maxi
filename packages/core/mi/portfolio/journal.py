"""Investmenttagebuch (Kap. 14): These, Kauf-/Verkaufsgrund, damalige Analyse, Ergebnis.

Beim Anlegen mit Instrument wird ein Snapshot der damaligen Lage gespeichert (Kurs mit
Aktualität, Score und Technik-Status, sofern die Bereiche verfügbar sind) – unveränderlich.
"""
from __future__ import annotations

import csv
import io
import json
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..data import read
from ..models import Instrument, JournalEntry, Portfolio, Transaction, utcnow
from ..util import clean
from . import service
from .serialize import to_json

KINDS = {"kauf", "verkauf", "notiz", "review"}


def snapshot(db: Session, instrument_id: int) -> dict:
    inst = db.get(Instrument, instrument_id)
    if inst is None:
        return {}
    q = read.quotes(db, [instrument_id]).get(instrument_id)
    snap: dict = {"captured_at": utcnow(), "quote": q}
    try:  # F-RANKING
        from ..scoring.read import latest_score

        snap["score"] = latest_score(db, instrument_id)
    except Exception:  # noqa: BLE001 – Bereich optional
        snap["score"] = None
    try:  # F-INSTRUMENT
        from ..analytics.technical import snapshot as tech_snapshot

        t = tech_snapshot(db, instrument_id)
        snap["technical"] = {k: t.get(k) for k in ("entry_status", "trend", "signals", "as_of") if isinstance(t, dict)}
    except Exception:  # noqa: BLE001
        snap["technical"] = None
    return clean(snap)


def entry_dict(e: JournalEntry, inst: Instrument | None = None) -> dict:
    return {"id": e.id, "portfolio_id": e.portfolio_id, "transaction_id": e.transaction_id,
            "instrument_id": e.instrument_id, "ticker": inst.ticker if inst else None,
            "name": inst.name if inst else None, "created_at": e.created_at, "kind": e.kind,
            "thesis": e.thesis, "reason": e.reason, "analysis_snapshot": e.analysis_snapshot or {},
            "outcome": e.outcome}


def list_entries(db: Session, user_id: int, portfolio_id: int | None = None,
                 instrument_id: int | None = None) -> list[dict]:
    q = select(JournalEntry).where(JournalEntry.user_id == user_id)
    if portfolio_id is not None:
        q = q.where(JournalEntry.portfolio_id == portfolio_id)
    if instrument_id is not None:
        q = q.where(JournalEntry.instrument_id == instrument_id)
    rows = list(db.scalars(q.order_by(JournalEntry.created_at.desc())))
    insts = {i.id: i for i in db.scalars(select(Instrument).where(
        Instrument.id.in_({r.instrument_id for r in rows if r.instrument_id})))} if rows else {}
    return [entry_dict(r, insts.get(r.instrument_id)) for r in rows]


def _dec(v: Decimal) -> str:
    s = format(v.normalize(), "f")
    return "0" if s in ("-0", "") else s


def _cell(v) -> str:
    if v is None:
        return ""
    if isinstance(v, Decimal):
        return _dec(v)
    return v.isoformat() if hasattr(v, "isoformat") else str(v)


def export_portfolio(db: Session, portfolio: Portfolio, fmt: str = "json") -> tuple[str, str]:
    """Export aller Daten eines Depots (Transaktionen, Bestände, Tagebuch). Rückgabe (Inhalt, MIME-Typ).
    Der CSV-Export ist mit dem eigenen Import wieder einlesbar (Spaltennamen sind Synonyme)."""
    txs = list(db.scalars(select(Transaction).where(Transaction.portfolio_id == portfolio.id)
                          .order_by(Transaction.executed_at, Transaction.id)))
    insts = {i.id: i for i in db.scalars(select(Instrument).where(
        Instrument.id.in_({t.instrument_id for t in txs if t.instrument_id})))} if txs else {}
    tx_rows = [{
        "id": t.id, "datum": t.executed_at, "art": t.kind, "instrument_id": t.instrument_id,
        "ticker": insts[t.instrument_id].ticker if t.instrument_id in insts else None,
        "isin": insts[t.instrument_id].isin if t.instrument_id in insts else None,
        "stueck": t.quantity, "kurs": t.price, "betrag": t.amount, "gebuehren": t.fees, "steuern": t.taxes,
        "waehrung": t.currency, "devisenkurs": t.fx_rate, "split_verhaeltnis": t.split_ratio, "notiz": t.note,
        "quelle": t.source,
    } for t in txs]
    if fmt == "csv":
        buf = io.StringIO()
        fields = list(tx_rows[0].keys()) if tx_rows else ["id", "datum", "art"]
        w = csv.DictWriter(buf, fieldnames=fields, delimiter=";")
        w.writeheader()
        for r in tx_rows:
            w.writerow({k: _cell(v) for k, v in r.items()})
        return buf.getvalue(), "text/csv; charset=utf-8"
    payload = {
        "exportiert_am": utcnow(),
        "portfolio": {"id": portfolio.id, "name": portfolio.name, "art": portfolio.kind,
                      "basiswaehrung": portfolio.base_currency, "steuerprofil": portfolio.tax_profile,
                      "notiz": portfolio.note},
        "transaktionen": [{k: (_dec(v) if isinstance(v, Decimal) else v) for k, v in r.items()} for r in tx_rows],
        "bestaende": to_json([{k: v for k, v in h.items() if k not in ("quote", "lots")}
                              for h in service.holdings(db, portfolio)]),
        "tagebuch": list_entries(db, portfolio.user_id, portfolio_id=portfolio.id),
    }
    return json.dumps(clean(payload), ensure_ascii=False, indent=2), "application/json"
