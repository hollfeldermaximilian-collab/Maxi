"""Paper-Trading (virtuelles Musterdepot, Kap. 16).

* Depot = `Portfolio(kind="paper")` + `PaperAccount` (Startkapital, Kosten, Ideen-Folgen).
* Ausführung nur zu einem gültigen, aktuellen Kurs (Status live/verzögert) mit Spread und Slippage,
  Gebühren in Basiswährung; bei vorhandenem Bid/Ask wird zum Ask gekauft bzw. Bid verkauft.
* Ablehnungen werden als Order mit Status `abgelehnt` und Grund gespeichert (sichtbar).
* Geschlossener Markt → Status `wartend`; Ausführung, sobald ein Kurs nach Ordererteilung vorliegt.
* Jede Ausführung erzeugt eine Transaktion (source="paper") – keine echten Orders, kein Broker.
"""
from __future__ import annotations

import logging
import math
from datetime import timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import settings_store
from ..data import read
from ..models import Idea, IdeaVersion, Instrument, Portfolio, Quote, Transaction, utcnow
from ..models_strategy import PaperAccount, PaperOrder
from ..util import iso

log = logging.getLogger(__name__)

DEFAULTS = {
    "spread_bps": 10.0,  # nur ohne Bid/Ask
    "slippage_bps": 5.0,
    "fee_fixed": 1.0,  # Basiswährung je Order
    "fee_bps": 5.0,
    "order_ttl_days": 5,
    "risk_fraction": 0.01,
    "max_positions": 10,
    "list_kinds": ["top10"],
}

EXECUTABLE = {"live", "verzoegert", "demo"}
D0 = Decimal(0)


class PaperError(ValueError):
    pass


def _d(v) -> Decimal:
    return v if isinstance(v, Decimal) else Decimal(str(v))


def _plain(d: Decimal | None) -> str | None:
    """Dezimalzahl ohne Exponent und ohne überflüssige Nullen (10.00000000 → "10")."""
    if d is None:
        return None
    s = format(_d(d).normalize(), "f")
    return s


def _cfg(acc: PaperAccount | None) -> dict:
    base = dict(DEFAULTS)
    if acc and acc.config:
        base.update({k: v for k, v in acc.config.items() if k in DEFAULTS})
    return base


def lot_size(inst: Instrument) -> Decimal:
    raw = (inst.meta or {}).get("lot_size")
    if raw:
        return _d(raw)
    return Decimal("0.00000001") if inst.asset_class == "crypto" else Decimal(1)


# --------------------------------------------------------------------------- Konten
def create_account(db: Session, user_id: int, name: str, starting_cash: float | Decimal, base_currency: str = "EUR",
                   config: dict | None = None, follow_ideas: bool = False,
                   benchmark_instrument_id: int | None = None) -> Portfolio:
    cash = _d(starting_cash)
    if cash <= 0:
        raise PaperError("Startkapital muss positiv sein")
    pf = Portfolio(user_id=user_id, name=name.strip()[:128] or "Musterdepot", kind="paper",
                   base_currency=base_currency.upper(), benchmark_instrument_id=benchmark_instrument_id)
    db.add(pf)
    db.flush()
    cfg = {k: v for k, v in (config or {}).items() if k in DEFAULTS}
    db.add(PaperAccount(portfolio_id=pf.id, starting_cash=cash, config=cfg, follow_ideas=follow_ideas))
    db.add(Transaction(portfolio_id=pf.id, kind="deposit", executed_at=utcnow(), amount=cash, currency=pf.base_currency,
                       source="paper", note="Startkapital Musterdepot"))
    db.flush()
    return pf


def update_account(db: Session, portfolio_id: int, *, name: str | None = None, follow_ideas: bool | None = None,
                   config: dict | None = None) -> Portfolio:
    pf, acc = get_account(db, portfolio_id)
    if name is not None and name.strip():
        pf.name = name.strip()[:128]
    if follow_ideas is not None:
        acc.follow_ideas = bool(follow_ideas)
    if config is not None:
        unknown = set(config) - set(DEFAULTS)
        if unknown:
            raise PaperError(f"Unbekannte Einstellungen: {sorted(unknown)}")
        merged = {**(acc.config or {}), **config}
        for k in ("spread_bps", "slippage_bps", "fee_bps"):
            if k in merged and not (0 <= float(merged[k]) <= 1000):
                raise PaperError(f"{k} muss zwischen 0 und 1000 liegen")
        if "fee_fixed" in merged and not (0 <= float(merged["fee_fixed"]) <= 1000):
            raise PaperError("fee_fixed muss zwischen 0 und 1000 liegen")
        if "risk_fraction" in merged and not (0 < float(merged["risk_fraction"]) <= 0.1):
            raise PaperError("risk_fraction muss zwischen 0 und 0,1 liegen")
        if "max_positions" in merged and not (1 <= int(merged["max_positions"]) <= 100):
            raise PaperError("max_positions muss zwischen 1 und 100 liegen")
        if "order_ttl_days" in merged and not (1 <= int(merged["order_ttl_days"]) <= 90):
            raise PaperError("order_ttl_days muss zwischen 1 und 90 liegen")
        if "list_kinds" in merged and not (isinstance(merged["list_kinds"], list)
                                           and all(isinstance(x, str) for x in merged["list_kinds"])):
            raise PaperError("list_kinds muss eine Liste von Ranglisten sein")
        acc.config = merged
    db.flush()
    return pf


def get_account(db: Session, portfolio_id: int) -> tuple[Portfolio, PaperAccount]:
    pf = db.get(Portfolio, portfolio_id)
    if pf is None or pf.kind != "paper":
        raise LookupError("Paper-Depot nicht gefunden")
    acc = db.get(PaperAccount, portfolio_id)
    if acc is None:  # z. B. von anderem Bereich angelegt
        acc = PaperAccount(portfolio_id=portfolio_id, starting_cash=D0, config={}, follow_ideas=False)
        db.add(acc)
        db.flush()
    return pf, acc


def state(db: Session, portfolio_id: int) -> dict:
    """Cash und Bestände aus dem Transaktionsjournal (Decimal, Basiswährung)."""
    cash = D0
    pos: dict[int, dict] = {}
    txs = db.scalars(select(Transaction).where(Transaction.portfolio_id == portfolio_id)
                     .order_by(Transaction.executed_at, Transaction.id))
    for t in txs:
        q, p, fx = _d(t.quantity or 0), _d(t.price or 0), _d(t.fx_rate or 1)
        fees, taxes = _d(t.fees or 0), _d(t.taxes or 0)
        if t.kind in ("deposit", "dividend", "interest"):
            cash += _d(t.amount or 0) - fees - taxes
        elif t.kind in ("withdrawal", "fee", "tax"):
            cash -= abs(_d(t.amount or 0)) + (fees if t.kind != "fee" else D0)
        elif t.kind == "buy" and t.instrument_id is not None:
            cost = q * p * fx + fees
            cash -= cost
            e = pos.setdefault(t.instrument_id, {"quantity": D0, "cost": D0})
            e["quantity"] += q
            e["cost"] += cost
        elif t.kind == "sell" and t.instrument_id is not None:
            cash += q * p * fx - fees - taxes
            e = pos.setdefault(t.instrument_id, {"quantity": D0, "cost": D0})
            if e["quantity"] > 0:
                e["cost"] -= e["cost"] * (q / e["quantity"])
            e["quantity"] -= q
        elif t.kind == "split" and t.instrument_id is not None and t.split_ratio:
            e = pos.get(t.instrument_id)
            if e:
                e["quantity"] *= _d(t.split_ratio)
    pos = {k: v for k, v in pos.items() if v["quantity"] > 0}
    return {"cash": cash, "positions": pos}


# --------------------------------------------------------------------------- Orders
def _quote(db: Session, inst: Instrument) -> dict | None:
    q = read.quotes(db, [inst.id]).get(inst.id)
    if not q or q.get("price") is None:
        return None
    return q


def order_view(o: PaperOrder, inst: Instrument | None = None) -> dict:
    return {"id": o.id, "portfolio_id": o.portfolio_id, "instrument_id": o.instrument_id,
            "ticker": inst.ticker if inst else None, "name": inst.name if inst else None,
            "side": o.side, "quantity": _plain(o.quantity), "order_type": o.order_type,
            "limit_price": str(o.limit_price) if o.limit_price is not None else None, "status": o.status,
            "reason": o.reason, "source": o.source, "idea_id": o.idea_id, "created_at": iso(o.created_at),
            "filled_at": iso(o.filled_at), "fill_price": str(o.fill_price) if o.fill_price is not None else None,
            "quote_price": str(o.quote_price) if o.quote_price is not None else None,
            "fees": str(o.fees) if o.fees is not None else None, "transaction_id": o.transaction_id,
            "data": o.data or {}}


def submit_order(db: Session, portfolio_id: int, instrument_id: int, side: str, quantity, order_type: str = "market",
                 limit_price=None, *, source: str = "manuell", idea_id: int | None = None,
                 idem_key: str | None = None, data: dict | None = None) -> dict:
    """Vertrag §5: legt eine virtuelle Order an und führt sie aus, sofern möglich. Gibt die Order zurück."""
    if side not in ("buy", "sell"):
        raise PaperError("side muss buy oder sell sein")
    if order_type not in ("market", "limit"):
        raise PaperError("order_type muss market oder limit sein")
    try:
        qty = _d(quantity)
    except Exception as exc:
        raise PaperError("Stückzahl ungültig") from exc
    if not qty.is_finite() or qty <= 0:
        raise PaperError("Stückzahl muss positiv sein")
    lim = None
    if order_type == "limit":
        if limit_price is None:
            raise PaperError("Limit-Order braucht einen Limitkurs")
        lim = _d(limit_price)
        if lim <= 0:
            raise PaperError("Limitkurs muss positiv sein")
    pf, acc = get_account(db, portfolio_id)
    if idem_key:
        existing = db.scalar(select(PaperOrder).where(PaperOrder.idem_key == idem_key))
        if existing is not None:
            return order_view(existing, db.get(Instrument, existing.instrument_id))
    inst = db.get(Instrument, instrument_id)
    if inst is None:
        raise LookupError("Instrument nicht gefunden")
    o = PaperOrder(portfolio_id=pf.id, instrument_id=inst.id, side=side, quantity=qty, order_type=order_type,
                   limit_price=lim, status="offen", source=source, idea_id=idea_id, idem_key=idem_key,
                   data=data or {}, created_at=utcnow())
    db.add(o)
    db.flush()
    if inst.asset_class in ("index", "rate", "volatility"):
        _reject(o, "Index/Kennzahl ist nicht handelbar")
    elif (qty % lot_size(inst)) != 0:
        _reject(o, f"Stückzahl ist kein Vielfaches der Lotgröße {_plain(lot_size(inst))}")
    else:
        _try_fill(db, pf, acc, o, inst, initial=True)
    db.flush()
    return order_view(o, inst)


def _reject(o: PaperOrder, reason: str) -> None:
    o.status = "abgelehnt"
    o.reason = reason
    o.updated_at = utcnow()


def _try_fill(db: Session, pf: Portfolio, acc: PaperAccount, o: PaperOrder, inst: Instrument,
              initial: bool = False) -> None:
    cfg = _cfg(acc)
    q = _quote(db, inst)
    if q is None:
        _reject(o, "Kein Kurs verfügbar – Ausführung nicht möglich")
        return
    fr = q.get("freshness") or {}
    status = fr.get("status")
    if status == "keine_quelle":
        _reject(o, "Keine Kursquelle konfiguriert")
        return
    if status == "veraltet":
        if initial:
            _reject(o, f"Kurs veraltet ({fr.get('label')}) – keine Ausführung auf alten Daten")
        return
    if status == "schluss" or (status not in EXECUTABLE):
        o.status = "wartend"
        o.reason = "Markt geschlossen – Ausführung zur nächsten Eröffnung mit frischem Kurs"
        return
    if not initial:
        qrow = db.get(Quote, inst.id)
        if qrow is None or qrow.event_time is None or qrow.event_time <= o.created_at:
            return  # nur Kurse NACH Ordererteilung
    fx = read.fx_rate(db, inst.currency or pf.base_currency, pf.base_currency)
    if fx is None:
        _reject(o, f"Kein Devisenkurs {inst.currency}→{pf.base_currency}")
        return
    fx_d = _d(fx)
    price = _d(q["price"])
    slip = _d(cfg["slippage_bps"]) / Decimal(10_000)
    half_spread = _d(cfg["spread_bps"]) / Decimal(20_000)
    if o.side == "buy":
        base_px = _d(q["ask"]) if q.get("ask") else price * (1 + half_spread)
        fill = base_px * (1 + slip)
    else:
        base_px = _d(q["bid"]) if q.get("bid") else price * (1 - half_spread)
        fill = base_px * (1 - slip)
    fill = fill.quantize(Decimal("0.00000001"))
    if o.order_type == "limit":
        if (o.side == "buy" and fill > o.limit_price) or (o.side == "sell" and fill < o.limit_price):
            o.status = "offen"
            o.reason = "Limit noch nicht erreicht"
            return
    notional = o.quantity * fill * fx_d
    fees = (_d(cfg["fee_fixed"]) + _d(cfg["fee_bps"]) / Decimal(10_000) * notional).quantize(Decimal("0.01"))
    st = state(db, pf.id)
    if o.side == "buy" and notional + fees > st["cash"]:
        _reject(o, f"Nicht genug Cash (benötigt {(notional + fees).quantize(Decimal('0.01'))}, "
                   f"verfügbar {st['cash'].quantize(Decimal('0.01'))} {pf.base_currency})")
        return
    if o.side == "sell":
        held = st["positions"].get(inst.id, {}).get("quantity", D0)
        if o.quantity > held:
            _reject(o, f"Bestand nicht ausreichend (vorhanden {_plain(held)})")
            return
    now = utcnow()
    tx = Transaction(portfolio_id=pf.id, instrument_id=inst.id, kind=o.side, executed_at=now, quantity=o.quantity,
                     price=fill, fees=fees, currency=(inst.currency or pf.base_currency).upper(), fx_rate=fx_d,
                     source="paper", note=f"Paper-Order #{o.id}", dedupe_key=f"paper-order:{o.id}")
    db.add(tx)
    db.flush()
    o.status = "ausgefuehrt"
    o.reason = None
    o.filled_at = now
    o.fill_price = fill
    o.quote_price = price
    o.fees = fees
    o.transaction_id = tx.id
    o.updated_at = now
    o.data = {**(o.data or {}), "quote": {"provider": fr.get("provider"), "status": status,
                                           "event_time": fr.get("event_time"), "license": fr.get("license")},
              "fx_rate": str(fx_d)}


def cancel_order(db: Session, order_id: int) -> dict:
    o = db.get(PaperOrder, order_id)
    if o is None:
        raise LookupError("Order nicht gefunden")
    if o.status not in ("offen", "wartend"):
        raise PaperError("Nur offene oder wartende Orders können storniert werden")
    o.status = "storniert"
    o.reason = "Vom Nutzer storniert"
    o.updated_at = utcnow()
    db.flush()
    return order_view(o, db.get(Instrument, o.instrument_id))


def process_open_orders(db: Session) -> dict:
    """Prüft offene/wartende Orders erneut (Job, minütlich)."""
    stats = {"filled": 0, "expired": 0, "still_open": 0}
    rows = list(db.scalars(select(PaperOrder).where(PaperOrder.status.in_(("offen", "wartend")))
                           .order_by(PaperOrder.created_at, PaperOrder.id)))
    for o in rows:
        pf, acc = get_account(db, o.portfolio_id)
        if utcnow() - o.created_at > timedelta(days=int(_cfg(acc)["order_ttl_days"])):
            o.status = "storniert"
            o.reason = "Abgelaufen (Gültigkeit überschritten)"
            stats["expired"] += 1
            continue
        inst = db.get(Instrument, o.instrument_id)
        _try_fill(db, pf, acc, o, inst, initial=False)
        if o.status == "ausgefuehrt":
            stats["filled"] += 1
        elif o.status in ("offen", "wartend"):
            stats["still_open"] += 1
    db.flush()
    return stats


# --------------------------------------------------------------------------- Ansicht
def account_view(db: Session, portfolio_id: int) -> dict:
    pf, acc = get_account(db, portfolio_id)
    st = state(db, pf.id)
    ids = list(st["positions"])
    quotes = read.quotes(db, ids) if ids else {}
    positions = []
    invested = D0
    complete = True
    for iid, p in sorted(st["positions"].items()):
        inst = db.get(Instrument, iid)
        q = quotes.get(iid) or {}
        price = q.get("price")
        fx = read.fx_rate(db, inst.currency or pf.base_currency, pf.base_currency) if inst else None
        value = None
        if price is not None and fx is not None:
            value = p["quantity"] * _d(price) * _d(fx)
            invested += value
        else:
            complete = False
        positions.append({
            "instrument_id": iid, "ticker": inst.ticker if inst else None, "name": inst.name if inst else None,
            "quantity": _plain(p["quantity"]), "cost_base": str(p["cost"].quantize(Decimal("0.01"))),
            "price": price, "currency": inst.currency if inst else None,
            "value_base": str(value.quantize(Decimal("0.01"))) if value is not None else None,
            "pnl_base": str((value - p["cost"]).quantize(Decimal("0.01"))) if value is not None else None,
            "freshness": q.get("freshness"),
        })
    equity = st["cash"] + invested
    start = _d(acc.starting_cash or 0)
    orders = db.scalars(select(PaperOrder).where(PaperOrder.portfolio_id == pf.id)
                        .order_by(PaperOrder.created_at.desc(), PaperOrder.id.desc()).limit(200))
    return {
        "id": pf.id, "name": pf.name, "base_currency": pf.base_currency, "created_at": iso(pf.created_at),
        "follow_ideas": acc.follow_ideas, "config": _cfg(acc), "starting_cash": str(start),
        "cash": str(st["cash"].quantize(Decimal("0.01"))), "invested": str(invested.quantize(Decimal("0.01"))),
        "equity": str(equity.quantize(Decimal("0.01"))),
        "return_pct": float((equity / start - 1) * 100) if start > 0 and complete else None,
        "valuation_complete": complete, "positions": positions,
        "orders": [order_view(o, db.get(Instrument, o.instrument_id)) for o in orders],
        "disclaimer": "Virtuelles Depot – keine echten Orders, keine Anlageberatung.",
    }


def list_accounts(db: Session, user_id: int) -> list[dict]:
    rows = db.scalars(select(Portfolio).where(Portfolio.user_id == user_id, Portfolio.kind == "paper")
                      .order_by(Portfolio.id))
    out = []
    for pf in rows:
        v = account_view(db, pf.id)
        out.append({k: v[k] for k in ("id", "name", "base_currency", "follow_ideas", "cash", "invested", "equity",
                                      "return_pct", "valuation_complete", "starting_cash", "created_at")})
    return out


# --------------------------------------------------------------------------- Musterdepot folgt Tagesideen
def _bounds(v) -> tuple[float | None, float | None]:
    if v is None:
        return None, None
    if isinstance(v, (int, float)):
        return float(v), float(v)
    if isinstance(v, (list, tuple)) and len(v) >= 2:
        a, b = v[0], v[1]
        return (float(a) if a is not None else None), (float(b) if b is not None else None)
    if isinstance(v, dict):
        for lo, hi in (("low", "high"), ("min", "max"), ("from", "to"), ("lower", "upper"), ("unten", "oben")):
            if lo in v or hi in v:
                a, b = v.get(lo), v.get(hi)
                return (float(a) if a is not None else None), (float(b) if b is not None else None)
    return None, None


def _mid(v) -> float | None:
    lo, hi = _bounds(v)
    vals = [x for x in (lo, hi) if x is not None]
    return sum(vals) / len(vals) if vals else None


def position_size_local(capital: float, risk_fraction: float, entry: float, stop: float, lot: float = 1.0) -> float:
    """Pflichtenheft Kap. 10: floor(min(capital/entry, risk_budget/(entry−stop))) – long, ohne Hebel."""
    if entry <= 0 or stop >= entry or capital <= 0:
        return 0.0
    budget = capital * risk_fraction
    raw = min(capital / entry, budget / (entry - stop))
    return math.floor(raw / lot) * lot


def _size(capital: float, risk_fraction: float, entry: float, stop: float, target: float | None, lot: float) -> float:
    try:
        from ..scoring.calculator import position_size  # type: ignore[attr-defined]
    except Exception:
        position_size = None
    if position_size is not None:
        try:
            res = position_size(capital=capital, risk_fraction=risk_fraction, entry=entry, stop=stop, target=target,
                                lot_size=lot)
            for key in ("shares", "quantity", "stueck", "units"):
                if isinstance(res, dict) and res.get(key) is not None:
                    return float(res[key])
        except Exception as exc:  # z. B. Lotgröße < 1 (Krypto) → lokale Formel
            log.debug("position_size nicht anwendbar: %s", exc)
    return position_size_local(capital, risk_fraction, entry, stop, lot)


def _positions_value(db: Session, pf: Portfolio, positions: dict) -> float:
    total = 0.0
    for iid, p in positions.items():
        inst = db.get(Instrument, iid)
        px = read.last_price(db, iid)
        fx = read.fx_rate(db, (inst.currency if inst else None) or pf.base_currency, pf.base_currency)
        if px is not None and fx is not None:
            total += float(p["quantity"]) * px * fx
    return total


def follow_ideas(db: Session) -> dict:
    """Kauft aktive Tagesideen für Depots mit follow_ideas und verkauft bei Stop/Ziel/Rückzug."""
    stats = {"accounts": 0, "orders": 0, "exits": 0, "skipped": 0}
    accounts = list(db.scalars(select(PaperAccount).where(PaperAccount.follow_ideas.is_(True))))
    for acc in accounts:
        pf = db.get(Portfolio, acc.portfolio_id)
        if pf is None:
            continue
        stats["accounts"] += 1
        cfg = _cfg(acc)
        st = state(db, pf.id)
        # Ausstiege: Idee zurückgezogen/abgelaufen, Stop oder Ziel erreicht
        entry_orders = db.scalars(select(PaperOrder).where(PaperOrder.portfolio_id == pf.id,
                                                           PaperOrder.source == "ideen",
                                                           PaperOrder.side == "buy",
                                                           PaperOrder.status == "ausgefuehrt"))
        for eo in entry_orders:
            held = st["positions"].get(eo.instrument_id, {}).get("quantity", D0)
            if held <= 0:
                continue
            idea = db.get(Idea, eo.idea_id) if eo.idea_id else None
            price = read.last_price(db, eo.instrument_id)
            reason = None
            if idea is not None and idea.status in ("zurueckgezogen", "abgelaufen"):
                reason = f"Idee {idea.status.replace('ue', 'ü')}"
            elif price is not None and eo.data.get("stop") is not None and price <= eo.data["stop"]:
                reason = "Stop erreicht"
            elif price is not None and eo.data.get("target") is not None and price >= eo.data["target"]:
                reason = "Kursziel erreicht"
            if reason:
                o = submit_order(db, pf.id, eo.instrument_id, "sell", held, source="ideen", idea_id=eo.idea_id,
                                 idem_key=f"paper:{pf.id}:idea:{eo.idea_id}:exit:{eo.id}", data={"reason": reason})
                if o["status"] != "abgelehnt":
                    stats["exits"] += 1
        # Einstiege
        st = state(db, pf.id)
        n_pos = len(st["positions"])
        ideas = db.scalars(select(Idea).where(Idea.status == "aktiv", Idea.list_kind.in_(cfg["list_kinds"]))
                           .order_by(Idea.created_at, Idea.id))
        for idea in ideas:
            if n_pos >= int(cfg["max_positions"]):
                break
            if idea.instrument_id in st["positions"]:
                continue
            key = f"paper:{pf.id}:idea:{idea.id}"
            if db.scalar(select(PaperOrder.id).where(PaperOrder.idem_key == key)) is not None:
                continue
            ver = db.scalar(select(IdeaVersion).where(IdeaVersion.idea_id == idea.id,
                                                      IdeaVersion.version == idea.current_version))
            inst = db.get(Instrument, idea.instrument_id)
            price = read.last_price(db, idea.instrument_id)
            data = (ver.data if ver else {}) or {}
            stop = _mid(data.get("stop_range") or data.get("stop"))
            target = _mid(data.get("target_range") or data.get("target"))
            if inst is None or price is None or stop is None or stop >= price:
                stats["skipped"] += 1
                continue
            fx = read.fx_rate(db, inst.currency or pf.base_currency, pf.base_currency) or None
            if fx is None:
                stats["skipped"] += 1
                continue
            equity = float(st["cash"]) + _positions_value(db, pf, st["positions"])
            cap_ccy = min(equity, float(st["cash"])) / fx  # Kapital in Instrumentwährung
            qty = _size(cap_ccy, float(cfg["risk_fraction"]), price, stop, target, float(lot_size(inst)))
            if qty <= 0:
                stats["skipped"] += 1
                continue
            o = submit_order(db, pf.id, inst.id, "buy", qty, source="ideen", idea_id=idea.id, idem_key=key,
                             data={"stop": stop, "target": target, "idea_version": idea.current_version,
                                   "sizing": f"Risiko {cfg['risk_fraction'] * 100:g} % je Idee"})
            stats["orders"] += 1
            if o["status"] in ("ausgefuehrt", "wartend"):
                n_pos += 1
    db.flush()
    return stats


def ensure_defaults() -> None:
    try:
        settings_store.register_defaults("paper", dict(DEFAULTS))
    except ValueError:
        pass


ensure_defaults()
