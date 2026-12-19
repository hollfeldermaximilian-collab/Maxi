"""Institutionelles Radar (Kap. 12): 13F-Bestände, Insidergeschäfte und Hinweise auf nicht angebundene Daten.

Wichtig: 13F-Meldungen sind quartalsweise Bestandsmeldungen mit Verzögerung (Einreichung bis zu
45 Tage nach Quartalsende) – **keine Live-Orders**. Angezeigt werden Stichtag (Quartalsende) und
Berichts-/Einreichungsdatum getrennt.

Adapter (F-DATA, defensiv): `mi.providers.sec.holdings_13f(cik) -> list[dict]` (cusip, issuer, shares,
value_usd, put_call, report_period, filed_at, accession), `mi.providers.sec.insider_filings(cik)`,
`mi.providers.finnhub.insider_transactions(symbol)`.
"""
from __future__ import annotations

import importlib
import logging
from collections import defaultdict
from datetime import date, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Instrument, utcnow
from ..models_macro import InsiderTransaction, InstitutionalHolding
from ..util import iso, num, sha
from .settings import cfg

log = logging.getLogger(__name__)

DISCLAIMER_13F = ("13F-Meldungen sind quartalsweise Bestandsmeldungen mit bis zu 45 Tagen Verzögerung – "
                  "keine Live-Orders und keine aktuellen Positionen.")
UNAVAILABLE = [
    {"key": "rueckkaeufe", "label": "Aktienrückkäufe", "reason": "Keine strukturierte Quelle für Rückkaufprogramme "
                                                                  "angebunden (nur über Unternehmensmeldungen)."},
    {"key": "leerverkaeufe", "label": "Leerverkaufsquoten", "reason": "Keine lizenzierte Quelle für Short-Interest "
                                                                       "angebunden."},
    {"key": "optionen", "label": "Optionsaktivität", "reason": "Keine lizenzierte Optionsdatenquelle angebunden."},
    {"key": "etf_fluesse", "label": "ETF-Flüsse", "reason": "Keine frei nutzbare Quelle für Fondsflüsse angebunden."},
]
CODE_LABELS = {"P": "Kauf", "S": "Verkauf", "A": "Zuteilung", "M": "Optionsausübung", "F": "Steuereinbehalt",
               "G": "Schenkung", "D": "Rückgabe an Emittent", "X": "Optionsausübung"}


def _adapter(module: str, fn: str):
    try:
        mod = importlib.import_module(f"mi.providers.{module}")
    except ModuleNotFoundError:
        return None
    return getattr(mod, fn, None)


def _d(v) -> date | None:
    if v is None or v == "":
        return None
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    try:
        return date.fromisoformat(str(v)[:10])
    except ValueError:
        return None


def _dt(v) -> datetime | None:
    d = _d(v)
    if isinstance(v, datetime):
        return v.replace(tzinfo=None)
    return datetime(d.year, d.month, d.day) if d else None


def instrument_by_cusip(db: Session, cusip: str | None) -> Instrument | None:
    """US-ISIN enthält die CUSIP (Stellen 3–11)."""
    if not cusip or len(cusip) < 9:
        return None
    return db.scalar(select(Instrument).where(Instrument.isin.like(f"US{cusip[:9]}%")))


def store_holdings(db: Session, cik: str, name: str, items: list[dict], provider: str = "sec") -> int:
    n = 0
    for it in items:
        period = _d(it.get("report_period") or it.get("period_of_report"))
        cusip = (it.get("cusip") or "").upper() or None
        if period is None:
            continue
        ref = it.get("accession") or it.get("source_ref")
        pc = it.get("put_call") or None
        exists = db.scalar(select(InstitutionalHolding.id).where(
            InstitutionalHolding.filer_cik == cik, InstitutionalHolding.report_period == period,
            InstitutionalHolding.cusip == cusip, InstitutionalHolding.put_call.is_(pc) if pc is None
            else InstitutionalHolding.put_call == pc, InstitutionalHolding.source_ref == ref))
        if exists:
            continue
        inst = instrument_by_cusip(db, cusip)
        db.add(InstitutionalHolding(
            filer_cik=cik, filer_name=name, instrument_id=inst.id if inst else None,
            issuer=str(it.get("issuer") or it.get("name_of_issuer") or cusip or "?")[:255], cusip=cusip,
            report_period=period, filed_at=_dt(it.get("filed_at")), shares=num(it.get("shares")),
            value_usd=num(it.get("value_usd") or it.get("value")), put_call=pc, provider=provider, source_ref=ref))
        n += 1
    db.flush()
    return n


def store_insiders(db: Session, items: list[dict], provider: str, instrument: Instrument | None = None) -> int:
    n = 0
    for it in items:
        name = it.get("name") or it.get("insider_name") or it.get("reporting_owner")
        tdate = _d(it.get("transactionDate") or it.get("transaction_date"))
        if not name or tdate is None:
            continue
        shares = num(it.get("change") if it.get("change") is not None else it.get("shares"))
        price = num(it.get("transactionPrice") or it.get("price"))
        code = it.get("transactionCode") or it.get("code")
        symbol = it.get("symbol") or (instrument.ticker if instrument else None)
        ref = it.get("accession") or it.get("source_ref") or it.get("id")
        uid = sha(f"{provider}|{symbol}|{name}|{tdate}|{code}|{shares}|{price}|{ref}")[:64]
        if db.scalar(select(InsiderTransaction.id).where(InsiderTransaction.uid == uid)):
            continue
        db.add(InsiderTransaction(
            uid=uid, instrument_id=instrument.id if instrument else None, symbol=symbol, insider_name=str(name)[:255],
            role=(it.get("role") or it.get("officer_title")), transaction_date=tdate,
            filed_at=_dt(it.get("filingDate") or it.get("filed_at")), code=code, shares=shares, price=price,
            value=(abs(shares) * price) if shares is not None and price is not None else None,
            currency=it.get("currency") or "USD", provider=provider, source_ref=str(ref) if ref else None))
        n += 1
    db.flush()
    return n


def _tracked_instruments(db: Session, limit: int) -> list[Instrument]:
    ids: list[int] = []
    try:
        from ..models import Transaction, WatchlistItem

        ids += [i for (i,) in db.execute(select(WatchlistItem.instrument_id)).all() if i]
        ids += [i for (i,) in db.execute(select(Transaction.instrument_id).where(
            Transaction.instrument_id.is_not(None))).all() if i]
    except Exception as exc:  # pragma: no cover
        log.debug("Watchlist/Transaktionen nicht lesbar: %s", exc)
    seen, out = set(), []
    for i in ids:
        if i in seen:
            continue
        seen.add(i)
        inst = db.get(Instrument, i)
        if inst is not None and inst.asset_class == "stock":
            out.append(inst)
    return out[:limit]


def sync(db: Session) -> dict:
    c = cfg()
    stats: dict = {"holdings": {}, "insiders": {}}
    fn13 = _adapter("sec", "holdings_13f")
    for f in c.get("institutional_filers") or []:
        cik = str(f.get("cik") or "").zfill(10)
        if not cik.strip("0"):
            continue
        if fn13 is None:
            stats["holdings"][cik] = "adapter_fehlt"
            continue
        try:
            items = fn13(cik) or []
        except Exception as exc:
            stats["holdings"][cik] = f"fehler: {str(exc)[:120]}"
            continue
        with db.begin_nested():
            stats["holdings"][cik] = store_holdings(db, cik, f.get("name") or cik, items)
    fn_ins = _adapter("finnhub", "insider_transactions")
    for inst in _tracked_instruments(db, int(c.get("insider_max_instruments", 25))):
        if fn_ins is None:
            stats["insiders"] = "adapter_fehlt"
            break
        try:
            items = fn_ins(inst.ticker) or []
        except Exception as exc:
            msg = str(exc)
            stats["insiders"][inst.ticker] = "nicht_konfiguriert" if "nicht konfiguriert" in msg else msg[:120]
            if "nicht konfiguriert" in msg:
                break
            continue
        with db.begin_nested():
            stats["insiders"][inst.ticker] = store_insiders(db, items, "finnhub", inst)
    return stats


# --------------------------------------------------------------------------- Lesen
def _holding_view(h: InstitutionalHolding) -> dict:
    return {"filer_cik": h.filer_cik, "filer_name": h.filer_name, "issuer": h.issuer, "cusip": h.cusip,
            "instrument_id": h.instrument_id, "report_period": h.report_period.isoformat(),
            "filed_at": iso(h.filed_at), "shares": h.shares, "value_usd": h.value_usd, "put_call": h.put_call,
            "provider": h.provider, "source_ref": h.source_ref}


def filer_overview(db: Session, cik: str, top: int = 15) -> dict | None:
    periods = [p for (p,) in db.execute(select(InstitutionalHolding.report_period).where(
        InstitutionalHolding.filer_cik == cik).distinct().order_by(InstitutionalHolding.report_period.desc())
        .limit(2)).all()]
    if not periods:
        return None
    cur_rows = list(db.scalars(select(InstitutionalHolding).where(InstitutionalHolding.filer_cik == cik,
                                                                  InstitutionalHolding.report_period == periods[0])))
    prev_rows = list(db.scalars(select(InstitutionalHolding).where(
        InstitutionalHolding.filer_cik == cik, InstitutionalHolding.report_period == periods[1]))) if len(
        periods) > 1 else []

    def agg(rows):
        d: dict[str, dict] = defaultdict(lambda: {"shares": 0.0, "value_usd": 0.0})
        for r in rows:
            if r.put_call:
                continue
            k = r.cusip or r.issuer
            d[k]["shares"] += r.shares or 0
            d[k]["value_usd"] += r.value_usd or 0
            d[k].update({"issuer": r.issuer, "instrument_id": r.instrument_id, "cusip": r.cusip})
        return d

    cur, prev = agg(cur_rows), agg(prev_rows)
    total = sum(v["value_usd"] for v in cur.values()) or None
    items = []
    for k, v in cur.items():
        p = prev.get(k)
        change = None if not prev_rows else (v["shares"] - (p["shares"] if p else 0.0))
        items.append({**v, "weight": (v["value_usd"] / total * 100) if total else None, "change_shares": change,
                      "status": None if not prev_rows else ("neu" if p is None else
                                                            "erhöht" if change and change > 0 else
                                                            "reduziert" if change and change < 0 else "unverändert")})
    sold = [{"issuer": p["issuer"], "cusip": p["cusip"], "instrument_id": p["instrument_id"],
             "change_shares": -p["shares"], "status": "verkauft"} for k, p in prev.items() if k not in cur]
    items.sort(key=lambda x: x["value_usd"], reverse=True)
    filed = max((r.filed_at for r in cur_rows if r.filed_at), default=None)
    return {"filer_cik": cik, "filer_name": cur_rows[0].filer_name, "report_period": periods[0].isoformat(),
            "previous_period": periods[1].isoformat() if len(periods) > 1 else None, "filed_at": iso(filed),
            "total_value_usd": total, "positions": len(cur), "top": items[:top],
            "largest_changes": sorted([i for i in items if i["change_shares"]] + sold,
                                      key=lambda x: abs(x["change_shares"] or 0), reverse=True)[:top],
            "provider": cur_rows[0].provider}


def overview(db: Session, instrument_id: int | None = None) -> dict:
    out: dict = {"disclaimer_13f": DISCLAIMER_13F, "unavailable": UNAVAILABLE, "as_of": iso(utcnow())}
    if instrument_id:
        rows = list(db.scalars(select(InstitutionalHolding).where(InstitutionalHolding.instrument_id == instrument_id)
                               .order_by(InstitutionalHolding.report_period.desc())))
        latest_by_filer: dict[str, list] = defaultdict(list)
        for r in rows:
            latest_by_filer[r.filer_cik].append(r)
        holders = []
        for cik, rs in latest_by_filer.items():
            periods = sorted({r.report_period for r in rs}, reverse=True)
            cur = sum(r.shares or 0 for r in rs if r.report_period == periods[0] and not r.put_call)
            prev = sum(r.shares or 0 for r in rs if len(periods) > 1 and r.report_period == periods[1]
                       and not r.put_call) if len(periods) > 1 else None
            holders.append({"filer_cik": cik, "filer_name": rs[0].filer_name, "report_period": periods[0].isoformat(),
                            "filed_at": iso(max((r.filed_at for r in rs if r.report_period == periods[0]
                                                 and r.filed_at), default=None)),
                            "shares": cur, "change_shares": None if prev is None else cur - prev,
                            "value_usd": sum(r.value_usd or 0 for r in rs if r.report_period == periods[0])})
        out["holders"] = holders
        since = utcnow().date() - timedelta(days=180)
        ins = list(db.scalars(select(InsiderTransaction).where(InsiderTransaction.instrument_id == instrument_id,
                                                               InsiderTransaction.transaction_date >= since)
                              .order_by(InsiderTransaction.transaction_date.desc()).limit(100)))
        out["insiders"] = [_insider_view(i) for i in ins]
        buys = sum(i.value or 0 for i in ins if i.code == "P")
        sells = sum(i.value or 0 for i in ins if i.code == "S")
        out["insider_summary"] = {"buy_value": buys, "sell_value": sells, "net_value": buys - sells,
                                  "count": len(ins), "window_days": 180,
                                  "note": "Nur offene Marktkäufe (P) und -verkäufe (S) zählen; Zuteilungen/Ausübungen "
                                          "sind ausgewiesen, aber nicht als Signal gewertet."}
    filers = []
    for f in cfg().get("institutional_filers") or []:
        cik = str(f.get("cik") or "").zfill(10)
        ov = filer_overview(db, cik)
        filers.append(ov or {"filer_cik": cik, "filer_name": f.get("name"), "status": "keine_daten"})
    out["filers"] = filers
    recent = list(db.scalars(select(InsiderTransaction).where(InsiderTransaction.code.in_(["P", "S"]))
                             .order_by(InsiderTransaction.transaction_date.desc()).limit(25)))
    out["recent_insiders"] = [_insider_view(i) for i in recent]
    out["counts"] = {"holdings": int(db.scalar(select(func.count()).select_from(InstitutionalHolding)) or 0),
                     "insiders": int(db.scalar(select(func.count()).select_from(InsiderTransaction)) or 0)}
    return out


def _insider_view(i: InsiderTransaction) -> dict:
    return {"id": i.id, "instrument_id": i.instrument_id, "symbol": i.symbol, "insider_name": i.insider_name,
            "role": i.role, "transaction_date": i.transaction_date.isoformat() if i.transaction_date else None,
            "filed_at": iso(i.filed_at), "code": i.code, "code_label": CODE_LABELS.get(i.code or "", i.code),
            "shares": i.shares, "price": i.price, "value": i.value, "currency": i.currency, "provider": i.provider,
            "source_ref": i.source_ref}
