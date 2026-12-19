"""Demo-Modus (Kap. 17): ausschließlich synthetische, klar gekennzeichnete Daten.

* Nur eigene, erkennbar fiktive Instrumente (Ticker "DEMO-…", Name "Demo …", `meta.demo = True`,
  Mitgliedschaft "Demo"). Echte Instrumente erhalten NIE synthetische Werte und Demo-Instrumente nie echte
  (Sperre in `mi.data.store`).
* Anbieter "synthetic", Lizenz "demo" → Aktualitätsstatus immer "demo".
* Im Demo-Modus pausieren alle Abrufjobs echter Quellen. Beim Abschalten werden Demo-Instrumente deaktiviert
  bzw. mit `purge(db)` gelöscht.
"""
from __future__ import annotations

import hashlib
from datetime import date, datetime, timedelta

import numpy as np
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..models import Bar, Fundamental, Instrument, Quote
from ..util import utcnow
from . import store
from .settings import demo_mode
from .universe import ensure_instrument, ensure_venues

PROVIDER = "synthetic"
LICENSE = "demo"
MEMBERSHIP = "Demo"

DEMO_INSTRUMENTS = [
    # Ticker, Name, Anlageklasse, MIC, Währung, Sektor, Startkurs
    ("DEMO-IDX", "Demo-Index (synthetisch)", "index", "XETR", "EUR", None, 10_000.0),
    ("DEMO-A", "Demo AG Alpha (synthetisch)", "stock", "XETR", "EUR", "Technologie", 120.0),
    ("DEMO-B", "Demo AG Beta (synthetisch)", "stock", "XETR", "EUR", "Finanzen", 45.0),
    ("DEMO-C", "Demo AG Gamma (synthetisch)", "stock", "XETR", "EUR", "Gesundheit", 80.0),
    ("DEMO-D", "Demo AG Delta (synthetisch)", "stock", "XETR", "EUR", "Industrie", 60.0),
    ("DEMO-E", "Demo AG Epsilon (synthetisch)", "stock", "XETR", "EUR", "Versorger", 25.0),
    ("DEMO-F", "Demo Inc. Phi (synthetisch)", "stock", "XNYS", "USD", "Zyklischer Konsum", 150.0),
    ("DEMO-G", "Demo Inc. Gamma Tech (synthetisch)", "stock", "XNAS", "USD", "Technologie", 300.0),
    ("DEMO-H", "Demo Inc. Energy (synthetisch)", "stock", "XNYS", "USD", "Energie", 70.0),
    ("DEMO-ETF", "Demo Welt-ETF (synthetisch)", "etf", "XETR", "EUR", None, 95.0),
    ("DEMO-FX", "Demo-Devisenpaar DMX/EUR (synthetisch)", "fx", "FX", "EUR", None, 1.10),
    ("DEMO-COIN", "Demo-Coin (synthetisch)", "crypto", "CRYPTO", "EUR", None, 30_000.0),
]
VOL = {"index": 0.010, "stock": 0.018, "etf": 0.009, "fx": 0.004, "crypto": 0.035}


def _seed(ticker: str) -> int:
    return int(hashlib.sha256(ticker.encode()).hexdigest()[:8], 16)


def ensure(db: Session, days: int = 500) -> dict:
    """Legt Demo-Instrumente samt synthetischer Historie an (idempotent)."""
    ensure_venues(db)
    created = 0
    for ticker, name, ac, mic, ccy, sector, start in DEMO_INSTRUMENTS:
        inst, c = ensure_instrument(db, {"ticker": ticker, "name": name, "asset_class": ac, "mic": mic,
                                         "currency": ccy, "sector": sector, "country": "Demo", "region": None,
                                         "memberships": [MEMBERSHIP],
                                         "meta": {"demo": True, "unit": "Punkte" if ac == "index" else None,
                                                  "note": "Synthetische Testdaten – keine echten Kurse"},
                                         "symbols": {}})
        inst.active = True
        created += int(c)
        has = db.scalar(select(Bar.ts).where(Bar.instrument_id == inst.id, Bar.interval == "1d").limit(1))
        if has is None:
            _history(db, inst, start, days)
            tick(db, [inst])
        if ac == "stock" and db.scalar(select(Fundamental.id).where(Fundamental.instrument_id == inst.id)
                                       .limit(1)) is None:
            _fundamentals(db, inst, start)
    db.flush()
    return {"created": created, "instruments": len(DEMO_INSTRUMENTS)}


def _history(db: Session, inst: Instrument, start: float, days: int) -> None:
    rng = np.random.default_rng(_seed(inst.ticker))
    vol = VOL.get(inst.asset_class, 0.015)
    end = utcnow().replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=1)
    dates = [end - timedelta(days=i) for i in range(days)][::-1]
    if inst.asset_class not in ("crypto",):
        dates = [d for d in dates if d.weekday() < 5]
    price = start
    now = utcnow()
    for d in dates:
        o = price
        price = max(0.01, price * float(np.exp(rng.normal(0.0002, vol))))
        hi = max(o, price) * (1 + abs(float(rng.normal(0, vol / 3))))
        lo = min(o, price) * (1 - abs(float(rng.normal(0, vol / 3))))
        db.add(Bar(instrument_id=inst.id, interval="1d", ts=d, open=o, high=hi, low=lo, close=price, adj_close=price,
                   volume=float(rng.integers(50_000, 2_000_000)) if inst.asset_class in ("stock", "etf") else None,
                   complete=True, provider=PROVIDER, received_at=now, license=LICENSE, quality_flags=["demo"]))
    db.flush()


def _fundamentals(db: Session, inst: Instrument, price: float, years: int = 5) -> dict:
    """Synthetische Jahresabschlüsse (GuV, Bilanz, Cashflow) für eine Demo-Aktie – deterministisch je Ticker.
    Größenordnung passend zum Startkurs, damit Bewertungskennzahlen (KGV, KUV …) plausibel ausfallen."""
    rng = np.random.default_rng(_seed(inst.ticker) ^ 0x5EED)
    shares = 100e6
    ps = float(rng.uniform(1.2, 5.0))                 # Kurs-Umsatz-Verhältnis
    growth = float(rng.uniform(-0.03, 0.16))          # Umsatzwachstum p. a.
    gross_m = float(rng.uniform(0.30, 0.65))
    op_m = float(rng.uniform(0.06, 0.28))
    lev = float(rng.uniform(0.2, 1.6))                # Finanzschulden / Eigenkapital
    payout = float(rng.uniform(0.0, 0.55))
    rev0 = price * shares / ps / (1 + growth) ** (years - 1)
    this_year = utcnow().year
    rows: list[dict] = []
    for k in range(years):
        fy = this_year - years + k
        end = date(fy, 12, 31)
        filed = datetime(fy + 1, 3, 1)
        rev = rev0 * (1 + growth) ** k * float(np.exp(rng.normal(0, 0.03)))
        om = max(0.01, op_m + float(rng.normal(0, 0.015)))
        ebit = rev * om
        dep = rev * 0.04
        equity = rev * float(rng.uniform(0.55, 0.75))
        debt = equity * lev
        interest = debt * 0.035
        pretax = ebit - interest
        tax = max(0.0, pretax * 0.28)
        net = pretax - tax
        cfo = net + dep + rev * float(rng.normal(0.01, 0.01))
        capex = rev * float(rng.uniform(0.03, 0.06))
        cash = rev * float(rng.uniform(0.05, 0.15))
        sh = shares * (1 + 0.004 * k)
        vals = {
            "revenue": rev, "gross_profit": rev * gross_m, "operating_income": ebit, "ebitda": ebit + dep,
            "depreciation": dep, "interest_expense": interest, "pretax_income": pretax, "income_tax": tax,
            "net_income": net, "eps_diluted": net / sh, "eps_basic": net / shares, "operating_cash_flow": cfo,
            "capex": capex, "fcf": cfo - capex, "dividends_paid": max(0.0, net) * payout,
            "dividends_per_share": max(0.0, net) * payout / sh, "total_equity": equity, "total_debt": debt,
            "cash": cash, "net_debt": debt - cash, "total_liabilities": debt * 1.6, "total_assets": equity + debt * 1.6,
            "shares_diluted": sh, "shares_outstanding": sh,
        }
        for m, v in vals.items():
            rows.append({"metric": m, "period": f"FY{fy}", "period_end": end, "value": round(v, 4),
                         "unit": "shares" if m.startswith("shares") else inst.currency, "filed_at": filed,
                         "source_ref": "Demo – synthetisch"})
    return store.upsert_fundamentals(db, inst, rows, PROVIDER)


def tick(db: Session, insts: list[Instrument] | None = None) -> int:
    """Neuer synthetischer Kurs je Demo-Instrument (Zufallsschritt ab letztem Wert)."""
    insts = insts if insts is not None else demo_instruments(db)
    now = utcnow()
    n = 0
    for inst in insts:
        q = db.get(Quote, inst.id)
        last_close = db.scalar(select(Bar.close).where(Bar.instrument_id == inst.id, Bar.interval == "1d")
                               .order_by(Bar.ts.desc()).limit(1))
        if last_close is None:
            continue
        base = q.price if q is not None and q.price else last_close
        rng = np.random.default_rng((_seed(inst.ticker) + int(now.timestamp())) % (2**32))
        price = max(0.01, base * float(np.exp(rng.normal(0, VOL.get(inst.asset_class, 0.015) / 20))))
        store.upsert_quote(db, inst, {"price": price, "reference_close": last_close, "currency": inst.currency,
                                      "event_time": now, "quality_flags": ["demo"]}, PROVIDER, now=now,
                           license=LICENSE, delay_minutes=0)
        n += 1
    return n


def demo_instruments(db: Session) -> list[Instrument]:
    return [i for i in db.scalars(select(Instrument).where(Instrument.ticker.like("DEMO-%")))
            if (i.meta or {}).get("demo")]


def deactivate(db: Session) -> int:
    n = 0
    for i in demo_instruments(db):
        if i.active:
            i.active = False
            n += 1
    db.flush()
    return n


def purge(db: Session) -> int:
    """Löscht alle Demo-Instrumente samt synthetischer Daten."""
    ids = [i.id for i in demo_instruments(db)]
    if not ids:
        return 0
    db.execute(delete(Bar).where(Bar.instrument_id.in_(ids)))
    db.execute(delete(Fundamental).where(Fundamental.instrument_id.in_(ids)))
    db.execute(delete(Quote).where(Quote.instrument_id.in_(ids)))
    for i in demo_instruments(db):
        db.delete(i)
    db.flush()
    return len(ids)


def active() -> bool:
    return demo_mode()


def last_tick_age(db: Session) -> timedelta | None:
    ids = [i.id for i in demo_instruments(db)]
    if not ids:
        return None
    t = db.scalar(select(Quote.received_at).where(Quote.instrument_id.in_(ids)).order_by(Quote.received_at.desc()).limit(1))
    return (utcnow() - t) if t else None

