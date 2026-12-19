"""Gemeinsame Berechnungen: Referenzschluss, Periodenrenditen, Liquidität, Datenqualität.

Alle Marktdaten werden über `mi.data.read` gelesen. Fehlende Daten ergeben `None`
(niemals 0 oder Ersatzwerte).
"""
from __future__ import annotations

from datetime import date, datetime, timedelta

import pandas as pd
from sqlalchemy.orm import Session

from ..data import freshness, licensing, read
from ..data.calendar import market_state
from ..models import Instrument, Quote, utcnow
from ..util import num

# Qualitätsmarken, bei denen ein Wert nicht in Auswertungen einfließt
BAD_FLAGS = {"conflict", "quarantined", "quarantine", "outlier", "invalid", "konflikt", "ausreisser"}
# Aktualitätsstatus, die für Rankings/Bewegungen nicht verwendet werden
UNUSABLE_STATUS = {"keine_quelle"}


def mic_for(inst: Instrument) -> str | None:
    from ..data.calendar import calendar_mic_for

    return calendar_mic_for(inst.asset_class, inst.mic)


def has_bad_flags(flags: list | None) -> bool:
    return any(str(f).lower().split(":")[0] in BAD_FLAGS for f in (flags or []))


def reference_close(db: Session, inst: Instrument, q: Quote | None, now: datetime | None = None) -> dict:
    """Definierter Referenzschluss (Kap. 03).

    1. Vom Anbieter gelieferter Vortagesschluss (`quotes.reference_close`), falls vorhanden.
    2. Sonst: Schluss der letzten vollständigen Tageskerze VOR der Handelssitzung des Kurses
       (Sitzung laut Börsenkalender des Handelsplatzes; Krypto: UTC-Tag; Devisen: Kalendertag).
    """
    now = now or utcnow()
    mic = mic_for(inst)
    if inst.asset_class == "crypto":
        definition = "Schluss des Vortags (00:00 UTC)"
    elif inst.asset_class == "fx":
        definition = "Schluss des vorherigen Handelstags"
    else:
        definition = f"Schlusskurs der vorherigen Handelssitzung ({mic or 'Handelsplatz unbekannt'})"
    if q is not None and num(q.reference_close) is not None:
        return {"value": float(q.reference_close), "date": q.reference_date, "source": "anbieter",
                "definition": definition}
    ms = market_state(mic, q.event_time if (q is not None and q.event_time) else now) if mic else None
    session: date | None = None
    if ms is not None and ms.session_date:
        session = date.fromisoformat(ms.session_date)
    elif q is not None and q.event_time:
        session = q.event_time.date()
    if session is None:
        return {"value": None, "date": None, "source": None, "definition": definition}
    df = read.bars(db, inst.id, "1d", start=datetime.combine(session - timedelta(days=20), datetime.min.time()),
                   end=datetime.combine(session, datetime.min.time()) - timedelta(seconds=1),
                   adjusted=False, complete_only=True)
    if df.empty:
        return {"value": None, "date": None, "source": None, "definition": definition}
    last = df.iloc[-1]
    return {"value": num(last["close"]), "date": df.index[-1].date(), "source": "tageskerze", "definition": definition}


def change_vs_reference(price: float | None, ref: float | None) -> tuple[float | None, float | None]:
    price, ref = num(price), num(ref)
    if price is None or ref is None or ref == 0:
        return None, None
    return price - ref, (price / ref - 1.0) * 100.0


def period_start(period: str, now: datetime) -> datetime | None:
    return {
        "1w": now - timedelta(days=7),
        "1m": now - timedelta(days=30),
        "3m": now - timedelta(days=91),
        "1y": now - timedelta(days=365),
        "ytd": datetime(now.year, 1, 1),
    }.get(period)


def history_start(periods: list[str], now: datetime) -> datetime:
    starts = [period_start(p, now) for p in periods if p != "1d"]
    starts = [s for s in starts if s is not None]
    return (min(starts) if starts else now) - timedelta(days=12)


def period_return(closes: pd.Series, period: str, now: datetime, price_now: float | None = None) -> float | None:
    """Rendite in Prozent über den Zeitraum aus bereinigten Tagesschlüssen.

    Basis = letzter Schluss am/vor dem Periodenbeginn (YTD: letzter Schluss des Vorjahres).
    Reicht die Historie nicht bis zum Periodenbeginn, ist das Ergebnis None.
    """
    start = period_start(period, now)
    if start is None or closes is None or closes.dropna().empty:
        return None
    s = closes.dropna()
    if period == "ytd":
        base_s = s[s.index < start]
    else:
        base_s = s[s.index <= start]
    if base_s.empty:
        return None
    base = num(base_s.iloc[-1])
    cur = num(price_now) if price_now is not None else num(s.iloc[-1])
    if base is None or cur is None or base == 0:
        return None
    return (cur / base - 1.0) * 100.0


def turnover_eur(db: Session, inst: Instrument, q: Quote | None, volumes: pd.Series | None = None) -> float | None:
    """Ø-Tagesumsatz (20 Tage) in EUR = Ø-Volumen × Kurs × Devisenkurs; None, falls nicht bestimmbar."""
    if q is None or num(q.price) is None:
        return None
    avg_vol = num(q.avg_volume_20d)
    if avg_vol is None and volumes is not None:
        v = volumes.dropna().tail(20)
        avg_vol = num(v.mean()) if len(v) >= 5 else None
    if avg_vol is None:
        return None
    ccy = (q.currency or inst.currency or "").upper()
    if not ccy or len(ccy) != 3:
        return None
    rate = 1.0 if ccy == "EUR" else read.fx_rate(db, ccy, "EUR")
    if rate is None:
        return None
    return avg_vol * float(q.price) * rate


def load_quotes(db: Session, insts: list[Instrument]) -> dict[int, Quote]:
    from sqlalchemy import select

    ids = [i.id for i in insts]
    if not ids:
        return {}
    from ..data.licensing import redact_quote

    # Lizenz-Schranke: gesperrte Kurse werden zu leeren Platzhaltern (Status "nicht_lizenziert")
    return {q.instrument_id: redact_quote(q) for q in db.scalars(select(Quote).where(Quote.instrument_id.in_(ids)))}


def universe_members(db: Session, universe: str | None, asset_class: str | None = "stock") -> list[Instrument]:
    """Instrumente eines Universums: Index-Mitgliedschaft (z. B. "DAX"), "alle" oder None (= alle)."""
    if universe and universe.lower() not in {"alle", "all", "*"}:
        return read.instruments(db, asset_class=asset_class, membership=universe)
    return read.instruments(db, asset_class=asset_class)


def row_view(db: Session, inst: Instrument, q: Quote | None, now: datetime | None = None) -> dict:
    """Kurszeile mit Referenzschluss und Aktualität (Vertrag QuoteView + Referenzangaben)."""
    view = read.quote_view(q, inst)
    locked = view.get("freshness", {}).get("status") == licensing.STATUS
    if now is not None and not locked:  # Aktualität konsistent zum Auswertungszeitpunkt bewerten
        view["freshness"] = freshness.assess(
            event_time=q.event_time if q else None, received_at=q.received_at if q else None,
            provider=q.provider if q else None, license=q.license if q else None,
            delay_minutes=q.delay_minutes if q else None, mic=mic_for(inst), now=now)
    ref = reference_close(db, inst, q, now)
    price = view.get("price")
    chg, chg_pct = change_vs_reference(price, ref["value"])
    if chg is None and q is not None:
        chg, chg_pct = num(q.change), num(q.change_pct)
    view.update({
        "reference_close": ref["value"],
        "reference_date": ref["date"],
        "reference_source": ref["source"],
        "reference_definition": ref["definition"],
        "change": chg,
        "change_pct": chg_pct,
        "venue": venue_label(db, inst),
        "unit": (inst.meta or {}).get("unit"),
        "meta": {k: v for k, v in (inst.meta or {}).items() if k in {"category", "unit", "contract", "proxy_for",
                                                                       "headline", "index_code", "rank"}},
    })
    return view


def venue_label(db: Session, inst: Instrument) -> str | None:
    from .config import VENUE_NAMES

    mic = mic_for(inst)
    if not mic:
        return None
    v = read.venue(db, inst.mic) if inst.mic else None
    if v is not None and v.name and v.name != v.mic:
        return v.name
    return VENUE_NAMES.get(mic, mic)
