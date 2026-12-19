"""Lesende Zugriffe auf Marktdaten – gemeinsamer Vertrag für alle Fachbereiche.

Alle Analysen lesen Marktdaten AUSSCHLIESSLICH über diese Funktionen (oder
erweiterte Funktionen in diesem Modul, Eigentümer F-DATA). Signaturen sind stabil.

* Zeitstempel: naive UTC.
* `bars()` liefert ein pandas.DataFrame mit Index `ts` (aufsteigend) und Spalten
  open, high, low, close, adj_close, volume, complete. Quarantänierte Daten sind
  nie enthalten (sie werden gar nicht erst in `bars` geschrieben).
* `adjusted=True` ersetzt close/open/high/low proportional anhand adj_close
  (für historische Renditen); `adjusted=False` für Ausführung/Positionsrechner.
* Lizenz-Schranke: In API-Anfragen von Besuchern/Nutzern (siehe `licensing.viewer_role`)
  liefern Kurse, Kerzen und Kennzahlen nur Werte aus Quellen, die öffentliche Anzeige
  erlauben. Gesperrte Kurse tragen den Status "nicht_lizenziert"; es wird nichts ersetzt.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta

import pandas as pd
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from ..models import Bar, Fundamental, Instrument, InstrumentSymbol, Quote, Venue
from . import freshness, licensing
from .calendar import calendar_mic_for

BAR_COLUMNS = ["open", "high", "low", "close", "adj_close", "volume", "complete"]


# --------------------------------------------------------------------------- Instrumente
def instrument(db: Session, ref: int | str) -> Instrument | None:
    """Instrument per interner ID, Ticker oder ISIN."""
    if isinstance(ref, int) or (isinstance(ref, str) and ref.isdigit()):
        return db.get(Instrument, int(ref))
    ref = str(ref).strip()
    row = db.scalar(select(Instrument).where(func.upper(Instrument.ticker) == ref.upper()))
    if row is None and len(ref) == 12:
        row = db.scalar(select(Instrument).where(Instrument.isin == ref.upper()))
    return row


def by_provider_symbol(db: Session, provider: str, symbol: str, on: date | None = None) -> Instrument | None:
    on = on or date.today()
    q = select(InstrumentSymbol).where(
        InstrumentSymbol.provider == provider,
        InstrumentSymbol.symbol == symbol,
        or_(InstrumentSymbol.valid_from.is_(None), InstrumentSymbol.valid_from <= on),
        or_(InstrumentSymbol.valid_to.is_(None), InstrumentSymbol.valid_to >= on),
    )
    sym = db.scalar(q)
    return db.get(Instrument, sym.instrument_id) if sym else None


def provider_symbol(db: Session, instrument_id: int, provider: str, on: date | None = None) -> str | None:
    on = on or date.today()
    q = select(InstrumentSymbol.symbol).where(
        InstrumentSymbol.instrument_id == instrument_id,
        InstrumentSymbol.provider == provider,
        or_(InstrumentSymbol.valid_from.is_(None), InstrumentSymbol.valid_from <= on),
        or_(InstrumentSymbol.valid_to.is_(None), InstrumentSymbol.valid_to >= on),
    )
    return db.scalar(q)


def instruments(db: Session, *, asset_class: str | None = None, membership: str | None = None,
                active: bool = True) -> list[Instrument]:
    q = select(Instrument)
    if active:
        q = q.where(Instrument.active.is_(True))
    if asset_class:
        q = q.where(Instrument.asset_class == asset_class)
    rows = list(db.scalars(q.order_by(Instrument.ticker)))
    if membership:
        rows = [r for r in rows if membership in (r.memberships or [])]
    return rows


# --------------------------------------------------------------------------- Kurse
# Tageswerte amtlicher Quellen (keine handelbaren Kurse): Aktualität nach Veröffentlichungsrhythmus statt
# Börsenzeiten – sonst stünden sie während der Handelszeit dauerhaft auf „veraltet“.
DAILY_FLAGS = {"referenzkurs": (timedelta(days=5), "Referenzkurs"), "tageswert": (timedelta(days=6), "Tageswert")}


def quote_freshness(q: Quote | None, inst: Instrument | None = None, *, mic: str | None = None,
                    now: datetime | None = None) -> dict:
    """Aktualität eines Kurses (Vertrag Freshness); Referenz-/Tageswerte nach Alter statt Handelszeit."""
    flags = set(q.quality_flags or []) if q is not None else set()
    daily = next((DAILY_FLAGS[f] for f in DAILY_FLAGS if f in flags), None)
    if mic is None and inst is not None:
        mic = calendar_mic_for(inst.asset_class, inst.mic)
    fr = freshness.assess(
        event_time=q.event_time if q else None,
        received_at=q.received_at if q else None,
        provider=q.provider if q else None,
        license=q.license if q else None,
        delay_minutes=q.delay_minutes if q else None,
        mic=None if daily else mic,
        now=now,
        max_age=daily[0] if daily else None,
    )
    if daily and fr.get("status") == "schluss":
        fr["label"] = daily[1]
    return fr


def quote_view(q: Quote | None, inst: Instrument | None = None) -> dict:
    """JSON-sichere Kursdarstellung inkl. Aktualität (Vertrag für API/Frontend)."""
    if q is not None and (licensing.is_locked(q) or not licensing.viewer_can(q.provider, q.license)):
        return _locked_view(q, inst)
    fr = quote_freshness(q, inst)
    out = {
        "instrument_id": inst.id if inst else (q.instrument_id if q else None),
        "ticker": inst.ticker if inst else None,
        "name": inst.name if inst else None,
        "asset_class": inst.asset_class if inst else None,
        "mic": inst.mic if inst else None,
        "currency": (q.currency if q and q.currency else (inst.currency if inst else None)),
        "freshness": fr,
    }
    fields = ["price", "reference_close", "change", "change_pct", "open", "day_high", "day_low", "volume",
              "avg_volume_20d", "market_cap", "high_52w", "low_52w", "bid", "ask", "market_state", "seq"]
    for f in fields:
        out[f] = getattr(q, f) if q is not None else None
    out["reference_date"] = q.reference_date.isoformat() if q and q.reference_date else None
    out["quality_flags"] = list(q.quality_flags or []) if q else []
    out["attribution"] = licensing.attribution(q.provider) if q else None
    return out


QUOTE_FIELDS = ["price", "reference_close", "change", "change_pct", "open", "day_high", "day_low", "volume",
                "avg_volume_20d", "market_cap", "high_52w", "low_52w", "bid", "ask", "market_state", "seq"]


def _locked_view(q: Quote, inst: Instrument | None) -> dict:
    """Kurs aus einer Quelle ohne Anzeigerecht für den Betrachter: Instrument ja, Werte nein."""
    out = {
        "instrument_id": inst.id if inst else q.instrument_id,
        "ticker": inst.ticker if inst else None,
        "name": inst.name if inst else None,
        "asset_class": inst.asset_class if inst else None,
        "mic": inst.mic if inst else None,
        "currency": q.currency or (inst.currency if inst else None),
        "freshness": licensing.locked_freshness(q.provider, q.license),
    }
    out.update({f: None for f in QUOTE_FIELDS})
    out["reference_date"] = None
    out["quality_flags"] = []
    out["attribution"] = None
    return out


def quotes(db: Session, instrument_ids: list[int]) -> dict[int, dict]:
    if not instrument_ids:
        return {}
    insts = {i.id: i for i in db.scalars(select(Instrument).where(Instrument.id.in_(instrument_ids)))}
    qs = {q.instrument_id: q for q in db.scalars(select(Quote).where(Quote.instrument_id.in_(instrument_ids)))}
    return {iid: quote_view(qs.get(iid), insts.get(iid)) for iid in instrument_ids if iid in insts}


def last_price(db: Session, instrument_id: int) -> float | None:
    q = licensing.redact_quote(db.get(Quote, instrument_id))
    return q.price if q and q.price is not None else None


def bar_license_condition():
    """SQL-Bedingung für Kerzen, die der Betrachter sehen darf (None = keine Einschränkung)."""
    allowed = licensing.allowed_providers_filter()
    if allowed is None:
        return None
    return or_(Bar.license.in_(["demo", licensing.PUBLIC_DOMAIN]),
               and_(Bar.provider.in_(sorted(allowed)), or_(Bar.license.is_(None), Bar.license != "unofficial")))


def bars_locked(db: Session, instrument_id: int, interval: str = "1d") -> bool:
    """True, wenn Kerzen existieren, der Betrachter aber keine davon sehen darf."""
    cond = bar_license_condition()
    if cond is None:
        return False
    base = select(Bar.ts).where(Bar.instrument_id == instrument_id, Bar.interval == interval)
    if db.scalar(base.limit(1)) is None:
        return False
    return db.scalar(base.where(cond).limit(1)) is None


# --------------------------------------------------------------------------- Kerzen
def bars(
    db: Session,
    instrument_id: int,
    interval: str = "1d",
    start: datetime | None = None,
    end: datetime | None = None,
    *,
    adjusted: bool = True,
    complete_only: bool = False,
    limit: int | None = None,
) -> pd.DataFrame:
    conds = [Bar.instrument_id == instrument_id, Bar.interval == interval]
    if start:
        conds.append(Bar.ts >= start)
    if end:
        conds.append(Bar.ts <= end)
    if complete_only:
        conds.append(Bar.complete.is_(True))
    lic = bar_license_condition()
    if lic is not None:
        conds.append(lic)
    q = select(Bar.ts, Bar.open, Bar.high, Bar.low, Bar.close, Bar.adj_close, Bar.volume, Bar.complete).where(and_(*conds))
    if limit:
        q = q.order_by(Bar.ts.desc()).limit(limit)
    else:
        q = q.order_by(Bar.ts)
    rows = db.execute(q).all()
    df = pd.DataFrame(rows, columns=["ts", *BAR_COLUMNS])
    if df.empty:
        return pd.DataFrame(columns=BAR_COLUMNS, index=pd.DatetimeIndex([], name="ts"))
    df = df.sort_values("ts").set_index("ts")
    df.index = pd.DatetimeIndex(df.index, name="ts")
    for c in ["open", "high", "low", "close", "adj_close", "volume"]:
        df[c] = pd.to_numeric(df[c], errors="coerce")
    if adjusted:
        factor = (df["adj_close"] / df["close"]).where(df["adj_close"].notna(), 1.0)
        for c in ["open", "high", "low", "close"]:
            df[c] = df[c] * factor
    return df


def daily_closes(db: Session, instrument_ids: list[int], start: datetime | None = None,
                 adjusted: bool = True) -> pd.DataFrame:
    """Breites DataFrame (Spalten = instrument_id) mit Tagesschlusskursen."""
    frames = {}
    for iid in instrument_ids:
        df = bars(db, iid, "1d", start=start, adjusted=adjusted)
        if not df.empty:
            frames[iid] = df["close"]
    return pd.DataFrame(frames).sort_index() if frames else pd.DataFrame()


# --------------------------------------------------------------------------- Fundamentaldaten
def fundamentals(db: Session, instrument_id: int, metrics: list[str] | None = None,
                 as_of: datetime | None = None) -> pd.DataFrame:
    """Langformat, point-in-time: nur Werte mit filed_at <= as_of (falls angegeben); je
    (metric, period) die höchste Revision."""
    q = select(Fundamental).where(Fundamental.instrument_id == instrument_id)
    if metrics:
        q = q.where(Fundamental.metric.in_(metrics))
    if as_of is not None:
        q = q.where(or_(Fundamental.filed_at.is_(None), Fundamental.filed_at <= as_of))
    allowed = licensing.allowed_providers_filter()
    if allowed is not None:
        q = q.where(Fundamental.provider.in_(sorted(allowed)))
    rows = list(db.scalars(q))
    best: dict[tuple, Fundamental] = {}
    for r in rows:
        k = (r.metric, r.period)
        if k not in best or r.revision > best[k].revision:
            best[k] = r
    data = [{
        "metric": r.metric, "period": r.period, "period_end": r.period_end, "value": r.value, "unit": r.unit,
        "filed_at": r.filed_at, "provider": r.provider, "source_ref": r.source_ref, "revision": r.revision,
    } for r in best.values()]
    cols = ["metric", "period", "period_end", "value", "unit", "filed_at", "provider", "source_ref", "revision"]
    return pd.DataFrame(data, columns=cols).sort_values(["metric", "period_end"]) if data else pd.DataFrame(columns=cols)


def latest_fundamentals(db: Session, instrument_id: int, as_of: datetime | None = None) -> dict[str, dict]:
    """Neuester Wert je Kennzahl (bevorzugt TTM/LATEST, sonst jüngstes period_end)."""
    df = fundamentals(db, instrument_id, as_of=as_of)
    out: dict[str, dict] = {}
    if df.empty:
        return out
    for metric, g in df.groupby("metric"):
        pref = g[g["period"].isin(["TTM", "LATEST"])]
        row = (pref if not pref.empty else g).sort_values("period_end", na_position="first").iloc[-1]
        out[str(metric)] = {k: (None if pd.isna(v) else v) for k, v in row.to_dict().items() if k != "metric"}
    return out


# --------------------------------------------------------------------------- Devisen
def fx_rate(db: Session, from_ccy: str, to_ccy: str, at: datetime | None = None) -> float | None:
    """Kurs 1 from_ccy = x to_ccy. FX-Instrumente heißen z. B. "EURUSD" (asset_class fx).
    Ohne `at`: aktueller Kurs; mit `at`: Tagesschluss am/vor dem Datum. Ohne direktes Paar wird über
    EUR bzw. USD gekreuzt. None, falls unbekannt."""
    from_ccy, to_ccy = from_ccy.upper(), to_ccy.upper()
    if from_ccy == to_ccy:
        return 1.0
    direct = _fx_direct(db, from_ccy, to_ccy, at)
    if direct is not None:
        return direct
    # Kreuzkurs über EUR bzw. USD (z. B. HKD→JPY über EURHKD und EURJPY)
    for via in ("EUR", "USD"):
        if via in (from_ccy, to_ccy):
            continue
        a = _fx_direct(db, from_ccy, via, at)
        b = _fx_direct(db, via, to_ccy, at) if a is not None else None
        if a is not None and b is not None:
            return a * b
    return None


def _fx_direct(db: Session, from_ccy: str, to_ccy: str, at: datetime | None) -> float | None:
    for ticker, invert in ((f"{from_ccy}{to_ccy}", False), (f"{to_ccy}{from_ccy}", True)):
        inst = db.scalar(select(Instrument).where(Instrument.ticker == ticker, Instrument.asset_class == "fx"))
        if inst is None:
            continue
        val: float | None = None
        if at is None:
            val = last_price(db, inst.id)
        if val is None:
            q = select(Bar.close).where(Bar.instrument_id == inst.id, Bar.interval == "1d")
            lic = bar_license_condition()
            if lic is not None:
                q = q.where(lic)
            if at is not None:
                q = q.where(Bar.ts <= at)
            val = db.scalar(q.order_by(Bar.ts.desc()).limit(1))
        if val:
            return 1.0 / val if invert else float(val)
    return None


# --------------------------------------------------------------------------- Krypto-Gesamtmarkt
def crypto_global(db: Session, currency: str = "eur") -> dict | None:
    """Globale Krypto-Kennzahlen (CoinGecko /global, gespeichert unter AppSetting "data:crypto_global").

    Rückgabe normalisiert (Beträge in `currency`) inkl. Provenienz, oder None ohne Daten."""
    from ..models import AppSetting

    row = db.get(AppSetting, "data:crypto_global")
    if row is None or not isinstance(row.value, dict) or not row.value.get("data"):
        return None
    v = row.value
    if not licensing.viewer_can(v.get("provider"), v.get("license")):
        return {"currency": currency.upper(), "total_market_cap": None, "total_volume": None,
                "market_cap_change_pct_24h": None, "dominance": [], "provider": v.get("provider"),
                "license": v.get("license"), "attribution": None, "status": licensing.STATUS,
                "label": licensing.LABEL}
    raw = v["data"]
    ccy = currency.lower()
    caps, vols, pct = raw.get("total_market_cap") or {}, raw.get("total_volume") or {}, raw.get("market_cap_percentage") or {}

    def _num(x):
        try:
            return float(x) if x is not None else None
        except (TypeError, ValueError):
            return None

    return {
        "total_market_cap": _num(caps.get(ccy)), "total_volume": _num(vols.get(ccy)), "currency": ccy.upper(),
        "market_cap_change_pct_24h": _num(raw.get("market_cap_change_percentage_24h_usd")),
        "active_cryptocurrencies": raw.get("active_cryptocurrencies"), "markets": raw.get("markets"),
        "dominance": [{"ticker": k.upper(), "name": k.upper(), "share_pct": _num(x)}
                      for k, x in sorted(pct.items(), key=lambda kv: -(_num(kv[1]) or 0)) if _num(x) is not None],
        "total_market_cap_eur": v.get("total_market_cap_eur"), "total_volume_eur": v.get("total_volume_eur"),
        "btc_dominance": v.get("btc_dominance"), "eth_dominance": v.get("eth_dominance"),
        "as_of": v.get("event_time"), "event_time": v.get("event_time"), "received_at": v.get("received_at"),
        "provider": v.get("provider"), "license": v.get("license"), "attribution": v.get("attribution"),
        "status": "ok",
    }


def venue(db: Session, mic: str | None) -> Venue | None:
    return db.get(Venue, mic) if mic else None
