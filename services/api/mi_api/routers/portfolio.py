"""Portfolio-API (F-PORTFOLIO, Kap. 14). Geldbeträge als Dezimal-Strings."""
from __future__ import annotations

import json
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile
from mi import bus
from mi.data import read
from mi.models import ImportBatch, Instrument, JournalEntry, Portfolio, Transaction, User, utcnow
from mi.platform.audit import audit
from mi.portfolio import config as pconfig  # noqa: F401  (Standardwerte)
from mi.portfolio import csv_import, insights, journal, performance, service, tax
from mi.portfolio.csv_import import dedupe_key
from mi.portfolio.ledger import KINDS
from mi.portfolio.serialize import to_json
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..deps import current_user, get_db, require_admin, require_verified_writes
from ..errors import ApiError, not_found
from ..pagination import Page

router = APIRouter(prefix="/portfolio", tags=["Portfolio"], dependencies=[Depends(require_verified_writes)])


# --------------------------------------------------------------------------- Hilfen
def _own(db: Session, user: User, portfolio_id: int) -> Portfolio:
    p = db.get(Portfolio, portfolio_id)
    if p is None or p.user_id != user.id:
        raise not_found("Portfolio")
    return p


def _dec(v, field: str) -> Decimal | None:
    if v is None or v == "":
        return None
    try:
        return Decimal(str(v))
    except InvalidOperation as exc:
        raise ApiError(422, "validierung", f"{field}: keine gültige Zahl") from exc


def _tx_dict(t: Transaction, inst: Instrument | None) -> dict:
    return {"id": t.id, "portfolio_id": t.portfolio_id, "instrument_id": t.instrument_id,
            "ticker": inst.ticker if inst else None, "name": inst.name if inst else None, "kind": t.kind,
            "executed_at": t.executed_at, "quantity": t.quantity, "price": t.price, "amount": t.amount,
            "fees": t.fees, "taxes": t.taxes, "currency": t.currency, "fx_rate": t.fx_rate,
            "split_ratio": t.split_ratio, "note": t.note, "source": t.source, "import_batch_id": t.import_batch_id,
            "created_at": t.created_at}


def _portfolio_dict(p: Portfolio) -> dict:
    return {"id": p.id, "name": p.name, "kind": p.kind, "base_currency": p.base_currency,
            "benchmark_instrument_id": p.benchmark_instrument_id, "note": p.note, "created_at": p.created_at,
            "tax_profile": p.tax_profile or {}}


# --------------------------------------------------------------------------- Modelle
class PortfolioIn(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    kind: Literal["real", "paper"] = "real"
    base_currency: str = Field(default="EUR", min_length=3, max_length=3)
    benchmark_instrument_id: int | None = None
    note: str | None = None


class PortfolioPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=128)
    benchmark_instrument_id: int | None = None
    note: str | None = None
    base_currency: str | None = Field(default=None, min_length=3, max_length=3)


class TxIn(BaseModel):
    portfolio_id: int
    kind: str
    executed_at: datetime
    instrument_id: int | None = None
    quantity: str | float | None = None
    price: str | float | None = None
    amount: str | float | None = None
    fees: str | float | None = None
    taxes: str | float | None = None
    currency: str | None = None
    fx_rate: str | float | None = None
    split_ratio: str | float | None = None
    note: str | None = Field(default=None, max_length=2000)
    allow_duplicate: bool = False

    @field_validator("kind")
    @classmethod
    def _kind(cls, v: str) -> str:
        if v not in KINDS:
            raise ValueError(f"Art muss eine von {sorted(KINDS)} sein")
        return v

    @field_validator("executed_at")
    @classmethod
    def _naive(cls, v: datetime) -> datetime:
        if v.tzinfo is not None:
            from datetime import timezone

            v = v.astimezone(timezone.utc).replace(tzinfo=None)
        return v


class TaxProfileIn(BaseModel):
    joint: bool = False
    church_tax_rate: Literal["0", "0.08", "0.09"] = "0"
    allowance_used_elsewhere: str | float | None = None
    loss_carryforward_stocks: str | float | None = None
    loss_carryforward_general: str | float | None = None
    fund_types: dict[str, Literal["aktienfonds", "mischfonds", "immobilienfonds", "immobilienfonds_ausland",
                                  "sonstige"]] = Field(default_factory=dict)


class TaxRuleIn(BaseModel):
    key: str
    valid_from: date
    valid_to: date | None = None
    value: str | float
    source: str | None = None
    note: str | None = None


class JournalIn(BaseModel):
    portfolio_id: int | None = None
    instrument_id: int | None = None
    transaction_id: int | None = None
    kind: Literal["kauf", "verkauf", "notiz", "review"] = "notiz"
    thesis: str | None = Field(default=None, max_length=8000)
    reason: str | None = Field(default=None, max_length=8000)
    outcome: str | None = Field(default=None, max_length=8000)


class JournalPatch(BaseModel):
    thesis: str | None = Field(default=None, max_length=8000)
    reason: str | None = Field(default=None, max_length=8000)
    outcome: str | None = Field(default=None, max_length=8000)
    kind: Literal["kauf", "verkauf", "notiz", "review"] | None = None


class CommitIn(BaseModel):
    mapping: dict[str, str] | None = None


# --------------------------------------------------------------------------- Validierung Transaktion
def _build_tx(db: Session, p: Portfolio, body: TxIn, existing: Transaction | None = None) -> Transaction:
    base = (p.base_currency or "EUR").upper()
    inst = None
    if body.instrument_id is not None:
        inst = db.get(Instrument, body.instrument_id)
        if inst is None:
            raise ApiError(422, "validierung", "Instrument unbekannt")
    needs_inst = body.kind in ("buy", "sell", "dividend", "split")
    if needs_inst and inst is None:
        raise ApiError(422, "validierung", "Für diese Art ist ein Instrument erforderlich")
    qty = _dec(body.quantity, "Stück") or Decimal(0)
    price = _dec(body.price, "Kurs") or Decimal(0)
    amount = _dec(body.amount, "Betrag")
    fees = _dec(body.fees, "Gebühren") or Decimal(0)
    taxes = _dec(body.taxes, "Steuern") or Decimal(0)
    split = _dec(body.split_ratio, "Split-Verhältnis")
    if fees < 0:
        raise ApiError(422, "validierung", "Gebühren dürfen nicht negativ sein")
    if body.kind in ("buy", "sell") and (qty <= 0 or price <= 0):
        raise ApiError(422, "validierung", "Kauf/Verkauf benötigt Stück > 0 und Kurs > 0")
    if body.kind == "dividend" and amount is None and (qty <= 0 or price <= 0):
        raise ApiError(422, "validierung", "Dividende: Betrag (brutto) oder Stück × Dividende je Stück angeben")
    if body.kind in ("deposit", "withdrawal", "interest") and (amount is None or amount <= 0):
        raise ApiError(422, "validierung", "Betrag > 0 erforderlich")
    if body.kind == "fee" and (amount is None or amount <= 0) and fees <= 0:
        raise ApiError(422, "validierung", "Gebührenbetrag > 0 erforderlich")
    if body.kind in ("tax", "fx") and amount is None:
        raise ApiError(422, "validierung", "Betrag erforderlich")
    if body.kind == "split" and (split is None or split <= 0):
        raise ApiError(422, "validierung", "Split-Verhältnis (neu/alt) > 0 erforderlich, z. B. 4 für 4:1")
    if body.executed_at > utcnow().replace(hour=23, minute=59, second=59):
        raise ApiError(422, "validierung", "Ausführungszeit liegt in der Zukunft")
    ccy = (body.currency or (inst.currency if inst and body.kind in ("buy", "sell", "dividend") else None)
           or base).upper()
    fx = _dec(body.fx_rate, "Devisenkurs")
    if ccy == base:
        fx = Decimal(1)
    elif fx is None:
        r = read.fx_rate(db, ccy, base, at=body.executed_at)
        if not r:
            raise ApiError(422, "devisenkurs_fehlt",
                           f"Kein Devisenkurs {ccy}/{base} zum {body.executed_at:%d.%m.%Y} gespeichert – bitte angeben")
        fx = Decimal(str(r))
    elif fx <= 0:
        raise ApiError(422, "validierung", "Devisenkurs muss > 0 sein")
    t = existing or Transaction(portfolio_id=p.id, source="manuell")
    t.instrument_id = inst.id if inst else None
    t.kind, t.executed_at = body.kind, body.executed_at
    t.quantity, t.price, t.amount, t.fees, t.taxes = qty, price, amount, fees, taxes
    t.currency, t.fx_rate, t.split_ratio, t.note = ccy, fx, split, body.note
    key = dedupe_key(p.id, body.executed_at, body.kind, t.instrument_id, qty, price, amount)
    if not body.allow_duplicate:
        q = select(Transaction.id).where(Transaction.portfolio_id == p.id, Transaction.dedupe_key == key)
        if existing is not None:
            q = q.where(Transaction.id != existing.id)
        if db.scalar(q.limit(1)) is not None:
            raise ApiError(409, "duplikat", "Eine identische Transaktion existiert bereits",
                           {"hint": "allow_duplicate=true setzen, falls beabsichtigt"})
    t.dedupe_key = key
    return t


# --------------------------------------------------------------------------- Portfolios
@router.get("")
def list_portfolios(kind: str | None = None, user: User = Depends(current_user), db: Session = Depends(get_db)):
    q = select(Portfolio).where(Portfolio.user_id == user.id)
    if kind:
        q = q.where(Portfolio.kind == kind)
    items = []
    for p in db.scalars(q.order_by(Portfolio.created_at)):
        summ, rows, _ = service.summary(db, p)
        items.append({**_portfolio_dict(p), "summary": {k: summ[k] for k in (
            "value", "cash", "invested", "total_gain", "total_gain_pct", "day_change", "day_change_pct",
            "complete", "positions")}})
    return to_json({"items": items, "next_cursor": None, "total": len(items)})


@router.post("", status_code=201)
def create_portfolio(body: PortfolioIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if body.benchmark_instrument_id is not None and db.get(Instrument, body.benchmark_instrument_id) is None:
        raise ApiError(422, "validierung", "Benchmark-Instrument unbekannt")
    p = Portfolio(user_id=user.id, name=body.name.strip(), kind=body.kind, base_currency=body.base_currency.upper(),
                  benchmark_instrument_id=body.benchmark_instrument_id, note=body.note, tax_profile={})
    db.add(p)
    db.flush()
    audit(db, "portfolio.create", user_id=user.id, target=f"portfolio:{p.id}")
    db.commit()
    return to_json(_portfolio_dict(p))


# Statische Pfade vor /{portfolio_id}
@router.get("/transactions")
def list_transactions(portfolio_id: int | None = None, instrument_id: int | None = None, kind: str | None = None,
                      date_from: date | None = Query(None, alias="from"), date_to: date | None = Query(None, alias="to"),
                      page: Page = Depends(), user: User = Depends(current_user), db: Session = Depends(get_db)):
    own_ids = [pid for pid in db.scalars(select(Portfolio.id).where(Portfolio.user_id == user.id))]
    if portfolio_id is not None:
        if portfolio_id not in own_ids:
            raise not_found("Portfolio")
        own_ids = [portfolio_id]
    q = select(Transaction).where(Transaction.portfolio_id.in_(own_ids))
    if instrument_id is not None:
        q = q.where(Transaction.instrument_id == instrument_id)
    if kind:
        q = q.where(Transaction.kind == kind)
    if date_from:
        q = q.where(Transaction.executed_at >= datetime.combine(date_from, datetime.min.time()))
    if date_to:
        q = q.where(Transaction.executed_at <= datetime.combine(date_to, datetime.max.time()))
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    rows = list(db.scalars(q.order_by(Transaction.executed_at.desc(), Transaction.id.desc())
                           .offset(page.offset).limit(page.limit + 1)))
    insts = {i.id: i for i in db.scalars(select(Instrument).where(
        Instrument.id.in_({r.instrument_id for r in rows if r.instrument_id})))} if rows else {}
    return to_json(page.result([_tx_dict(r, insts.get(r.instrument_id)) for r in rows], total))


@router.post("/transactions", status_code=201)
def create_transaction(body: TxIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = _own(db, user, body.portfolio_id)
    t = _build_tx(db, p, body)
    db.add(t)
    db.flush()
    led = service.ledger(db, p.id)
    audit(db, "portfolio.transaction.create", user_id=user.id, target=f"transaction:{t.id}", kind=t.kind)
    bus.publish(db, "portfolio", {"user_id": p.user_id, "portfolio_id": p.id, "event": "transaction", "transaction_id": t.id})
    db.commit()
    inst = db.get(Instrument, t.instrument_id) if t.instrument_id else None
    return to_json({**_tx_dict(t, inst), "warnings": led.warnings})


@router.put("/transactions/{transaction_id}")
def update_transaction(transaction_id: int, body: TxIn, user: User = Depends(current_user),
                       db: Session = Depends(get_db)):
    t = db.get(Transaction, transaction_id)
    if t is None:
        raise not_found("Transaktion")
    p = _own(db, user, t.portfolio_id)
    if body.portfolio_id != p.id:
        raise ApiError(422, "validierung", "Portfolio einer Transaktion kann nicht geändert werden")
    _build_tx(db, p, body, existing=t)
    audit(db, "portfolio.transaction.update", user_id=user.id, target=f"transaction:{t.id}")
    bus.publish(db, "portfolio", {"user_id": p.user_id, "portfolio_id": p.id, "event": "transaction", "transaction_id": t.id})
    db.commit()
    inst = db.get(Instrument, t.instrument_id) if t.instrument_id else None
    return to_json(_tx_dict(t, inst))


@router.delete("/transactions/{transaction_id}", status_code=204)
def delete_transaction(transaction_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t = db.get(Transaction, transaction_id)
    if t is None:
        raise not_found("Transaktion")
    p = _own(db, user, t.portfolio_id)
    db.delete(t)
    audit(db, "portfolio.transaction.delete", user_id=user.id, target=f"transaction:{transaction_id}")
    bus.publish(db, "portfolio", {"user_id": p.user_id, "portfolio_id": p.id, "event": "transaction", "transaction_id": transaction_id})
    db.commit()
    return Response(status_code=204)


# --------------------------------------------------------------------------- Steuerregeln (global)
@router.get("/tax/rules")
def get_tax_rules(db: Session = Depends(get_db)):
    rules = tax.list_rules(db)
    db.commit()
    return to_json({"items": rules, "fund_types": tax.FUND_TYPES,
                    "note": "Datierte Regeln; fehlende Basiszinsen bitte nach BMF-Veröffentlichung eintragen."})


@router.put("/tax/rules")
def put_tax_rules(body: list[TaxRuleIn], user: User = Depends(require_admin), db: Session = Depends(get_db)):
    tax.seed_rules(db)
    for r in body:
        try:
            tax.upsert_rule(db, r.key, r.valid_from, Decimal(str(r.value)), r.valid_to, r.source, r.note)
        except (ValueError, InvalidOperation) as exc:
            raise ApiError(422, "validierung", str(exc)) from exc
    audit(db, "portfolio.tax_rules.update", user_id=user.id, count=len(body))
    db.commit()
    return to_json({"items": tax.list_rules(db)})


# --------------------------------------------------------------------------- Import (Batch-Aktionen)
@router.post("/import/{batch_id}/commit")
def import_commit(batch_id: int, body: CommitIn | None = None, user: User = Depends(current_user),
                  db: Session = Depends(get_db)):
    batch = db.get(ImportBatch, batch_id)
    if batch is None:
        raise not_found("Import")
    p = _own(db, user, batch.portfolio_id)
    try:
        res = csv_import.commit(db, batch, (body.mapping if body else None))
    except csv_import.ImportError_ as exc:
        raise ApiError(422, "import", str(exc)) from exc
    audit(db, "portfolio.import.commit", user_id=user.id, target=f"import:{batch.id}", imported=res.get("imported"))
    bus.publish(db, "portfolio", {"user_id": p.user_id, "portfolio_id": p.id, "event": "import", "batch_id": batch.id})
    db.commit()
    return to_json(res)


@router.post("/import/{batch_id}/rollback")
def import_rollback(batch_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    batch = db.get(ImportBatch, batch_id)
    if batch is None:
        raise not_found("Import")
    p = _own(db, user, batch.portfolio_id)
    try:
        res = csv_import.rollback(db, batch)
    except csv_import.ImportError_ as exc:
        raise ApiError(409, "import", str(exc)) from exc
    audit(db, "portfolio.import.rollback", user_id=user.id, target=f"import:{batch.id}", removed=res["removed"])
    bus.publish(db, "portfolio", {"user_id": p.user_id, "portfolio_id": p.id, "event": "import", "batch_id": batch.id})
    db.commit()
    return to_json(res)


# --------------------------------------------------------------------------- Tagebuch
@router.get("/journal")
def get_journal(portfolio_id: int | None = None, instrument_id: int | None = None,
                user: User = Depends(current_user), db: Session = Depends(get_db)):
    items = journal.list_entries(db, user.id, portfolio_id, instrument_id)
    return to_json({"items": items, "next_cursor": None, "total": len(items)})


@router.post("/journal", status_code=201)
def create_journal(body: JournalIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if body.portfolio_id is not None:
        _own(db, user, body.portfolio_id)
    if body.instrument_id is not None and db.get(Instrument, body.instrument_id) is None:
        raise ApiError(422, "validierung", "Instrument unbekannt")
    if not (body.thesis or body.reason or body.outcome):
        raise ApiError(422, "validierung", "These, Grund oder Ergebnis angeben")
    e = JournalEntry(user_id=user.id, portfolio_id=body.portfolio_id, instrument_id=body.instrument_id,
                     transaction_id=body.transaction_id, kind=body.kind, thesis=body.thesis, reason=body.reason,
                     outcome=body.outcome,
                     analysis_snapshot=journal.snapshot(db, body.instrument_id) if body.instrument_id else {})
    db.add(e)
    db.commit()
    return to_json(journal.entry_dict(e, db.get(Instrument, e.instrument_id) if e.instrument_id else None))


@router.put("/journal/{entry_id}")
def update_journal(entry_id: int, body: JournalPatch, user: User = Depends(current_user),
                   db: Session = Depends(get_db)):
    e = db.get(JournalEntry, entry_id)
    if e is None or e.user_id != user.id:
        raise not_found("Tagebucheintrag")
    for f in ("thesis", "reason", "outcome", "kind"):
        v = getattr(body, f)
        if v is not None:
            setattr(e, f, v)
    db.commit()  # Snapshot bleibt unverändert
    return to_json(journal.entry_dict(e, db.get(Instrument, e.instrument_id) if e.instrument_id else None))


@router.delete("/journal/{entry_id}", status_code=204)
def delete_journal(entry_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    e = db.get(JournalEntry, entry_id)
    if e is None or e.user_id != user.id:
        raise not_found("Tagebucheintrag")
    db.delete(e)
    db.commit()
    return Response(status_code=204)


# --------------------------------------------------------------------------- Position eines Instruments (Slot)
@router.get("/instrument/{instrument_id}")
def instrument_position(instrument_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    items = []
    for p in db.scalars(select(Portfolio).where(Portfolio.user_id == user.id).order_by(Portfolio.created_at)):
        led = service.ledger(db, p.id)
        pos = led.positions.get(instrument_id)
        if pos is None:
            continue
        rows = [r for r in service.holdings(db, p, led) if r["instrument_id"] == instrument_id]
        items.append({"portfolio": _portfolio_dict(p), "holding": ({k: v for k, v in rows[0].items() if k != "quote"}
                                                                    if rows else None),
                      "realized": pos.realized, "dividends": pos.dividends,
                      "transactions": sum(1 for _ in db.scalars(select(Transaction.id).where(
                          Transaction.portfolio_id == p.id, Transaction.instrument_id == instrument_id)))})
    return to_json({"instrument_id": instrument_id, "items": items})


# --------------------------------------------------------------------------- Einzelnes Portfolio
@router.get("/{portfolio_id}")
def get_portfolio(portfolio_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = _own(db, user, portfolio_id)
    summ, rows, led = service.summary(db, p)
    return to_json({**_portfolio_dict(p), "summary": summ, "holdings": rows,
                    "insights": insights.cluster_risks(db, p, summ, rows),
                    "benchmark": (read.quotes(db, [p.benchmark_instrument_id]).get(p.benchmark_instrument_id)
                                  if p.benchmark_instrument_id else None)})


@router.put("/{portfolio_id}")
def update_portfolio(portfolio_id: int, body: PortfolioPatch, user: User = Depends(current_user),
                     db: Session = Depends(get_db)):
    p = _own(db, user, portfolio_id)
    if body.name is not None:
        p.name = body.name.strip()
    if "benchmark_instrument_id" in body.model_fields_set:
        if body.benchmark_instrument_id is not None and db.get(Instrument, body.benchmark_instrument_id) is None:
            raise ApiError(422, "validierung", "Benchmark-Instrument unbekannt")
        p.benchmark_instrument_id = body.benchmark_instrument_id
    if body.note is not None:
        p.note = body.note
    if body.base_currency and body.base_currency.upper() != p.base_currency:
        has_tx = db.scalar(select(Transaction.id).where(Transaction.portfolio_id == p.id).limit(1))
        if has_tx:
            raise ApiError(409, "konflikt", "Basiswährung kann nach erfassten Transaktionen nicht geändert werden")
        p.base_currency = body.base_currency.upper()
    audit(db, "portfolio.update", user_id=user.id, target=f"portfolio:{p.id}")
    db.commit()
    return to_json(_portfolio_dict(p))


@router.delete("/{portfolio_id}", status_code=204)
def delete_portfolio(portfolio_id: int, confirm: str = Query(..., description="Name des Portfolios zur Bestätigung"),
                     user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = _own(db, user, portfolio_id)
    if confirm.strip() != p.name:
        raise ApiError(422, "bestaetigung", "Zur Bestätigung den exakten Portfolionamen angeben")
    for e in db.scalars(select(JournalEntry).where(JournalEntry.portfolio_id == p.id)):
        db.delete(e)
    db.delete(p)
    audit(db, "portfolio.delete", user_id=user.id, target=f"portfolio:{portfolio_id}")
    db.commit()
    return Response(status_code=204)


@router.get("/{portfolio_id}/performance")
def get_performance(portfolio_id: int, range: str = Query("max", pattern="^(1m|3m|6m|ytd|1y|3y|5y|max)$"),
                    benchmark_id: int | None = None, user: User = Depends(current_user),
                    db: Session = Depends(get_db)):
    p = _own(db, user, portfolio_id)
    return to_json(performance.performance(db, p, range, benchmark_id))


@router.get("/{portfolio_id}/allocations")
def get_allocations(portfolio_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = _own(db, user, portfolio_id)
    return to_json(service.allocations(db, p))


@router.get("/{portfolio_id}/insights")
def get_insights(portfolio_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = _own(db, user, portfolio_id)
    return to_json({"items": insights.cluster_risks(db, p),
                    "note": "Regelbasierte Hinweise auf Konzentrationen – keine Bewertung der Person."})


@router.get("/{portfolio_id}/tax")
def get_tax(portfolio_id: int, year: int | None = None, user: User = Depends(current_user),
            db: Session = Depends(get_db)):
    p = _own(db, user, portfolio_id)
    y = year or utcnow().year
    if y < 2009 or y > utcnow().year + 1:
        raise ApiError(422, "validierung", "Jahr außerhalb des unterstützten Bereichs")
    res = tax.estimate(db, p, y)
    db.commit()  # Regel-Seeding
    return to_json({**res, "tax_profile": p.tax_profile or {}})


@router.put("/{portfolio_id}/tax-profile")
def put_tax_profile(portfolio_id: int, body: TaxProfileIn, user: User = Depends(current_user),
                    db: Session = Depends(get_db)):
    p = _own(db, user, portfolio_id)
    prof = body.model_dump()
    for k in ("allowance_used_elsewhere", "loss_carryforward_stocks", "loss_carryforward_general"):
        v = _dec(prof.get(k), k)
        if v is not None and v < 0:
            raise ApiError(422, "validierung", f"{k} darf nicht negativ sein")
        prof[k] = str(v) if v is not None else None
    p.tax_profile = prof
    audit(db, "portfolio.tax_profile.update", user_id=user.id, target=f"portfolio:{p.id}")
    db.commit()
    return to_json(_portfolio_dict(p))


@router.post("/{portfolio_id}/import/preview")
async def import_preview(portfolio_id: int, file: UploadFile = File(...), mapping: str | None = Form(None),
                         user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = _own(db, user, portfolio_id)
    raw = await file.read(csv_import.MAX_BYTES + 1)
    try:
        mp = json.loads(mapping) if mapping else None
        if mp is not None and not isinstance(mp, dict):
            raise ValueError
    except ValueError as exc:
        raise ApiError(422, "validierung", "Mapping muss ein JSON-Objekt sein") from exc
    try:
        res = csv_import.preview(db, p, file.filename, raw, mp)
    except csv_import.ImportError_ as exc:
        raise ApiError(422, "import", str(exc)) from exc
    db.commit()
    return to_json(res)


@router.get("/{portfolio_id}/imports")
def list_imports(portfolio_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = _own(db, user, portfolio_id)
    rows = db.scalars(select(ImportBatch).where(ImportBatch.portfolio_id == p.id).order_by(ImportBatch.created_at.desc()))
    items = [{"id": b.id, "created_at": b.created_at, "filename": b.filename, "status": b.status,
              "rows_total": b.rows_total, "rows_imported": b.rows_imported, "rows_duplicate": b.rows_duplicate}
             for b in rows]
    return to_json({"items": items, "next_cursor": None, "total": len(items)})


@router.get("/{portfolio_id}/export")
def export(portfolio_id: int, format: Literal["json", "csv"] = "json", user: User = Depends(current_user),
           db: Session = Depends(get_db)):
    p = _own(db, user, portfolio_id)
    content, mime = journal.export_portfolio(db, p, format)
    audit(db, "portfolio.export", user_id=user.id, target=f"portfolio:{p.id}", format=format)
    db.commit()
    fname = f"portfolio-{p.id}-{utcnow():%Y%m%d}.{format}"
    return Response(content=content, media_type=mime,
                    headers={"Content-Disposition": f'attachment; filename="{fname}"'})
