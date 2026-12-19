"""Normalisierung von Anbieterdaten auf das interne Modell (Kap. 04).

* Zeitstempel: naive UTC. Tageskerzen: Handelstag (Ortszeit des Handelsplatzes) 00:00.
* Untereinheiten (GBp/GBX Pence, ILA Agorot, ZAc Cent, USX US-Cent) → Haupteinheit.
* Kerzen sortiert, Duplikate entfernt (letzter Wert gewinnt), Befunde protokolliert.
"""
from __future__ import annotations

from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

PRICE_FIELDS_QUOTE = ("price", "reference_close", "change", "open", "day_high", "day_low", "high_52w", "low_52w",
                      "bid", "ask")
PRICE_FIELDS_BAR = ("open", "high", "low", "close", "adj_close")
MINOR_UNITS = {"GBp": ("GBP", 100.0), "GBX": ("GBP", 100.0), "GBx": ("GBP", 100.0), "ILA": ("ILS", 100.0),
               "ILa": ("ILS", 100.0), "ZAc": ("ZAR", 100.0), "ZAC": ("ZAR", 100.0), "USX": ("USD", 100.0), "USd": ("USD", 100.0)}


def currency_factor(currency: str | None) -> tuple[str | None, float]:
    if currency in MINOR_UNITS:
        return MINOR_UNITS[currency]
    return (currency.upper() if currency else None), 1.0


def normalize_quote(raw: dict) -> dict:
    q = dict(raw)
    ccy, f = currency_factor(q.get("currency"))
    if f != 1.0:
        for k in PRICE_FIELDS_QUOTE:
            if q.get(k) is not None:
                q[k] = q[k] / f
        q["currency"] = ccy
        q.setdefault("quality_flags", []).append("untereinheit_umgerechnet")
    elif ccy:
        q["currency"] = ccy
    return q


def to_naive_utc(ts: datetime | None) -> datetime | None:
    if ts is None:
        return None
    if ts.tzinfo is not None:
        return ts.astimezone(timezone.utc).replace(tzinfo=None)
    return ts


def session_date(ts: datetime, tz: str | None) -> date:
    """Handelstag einer Tageskerze: Datum in der Zeitzone des Handelsplatzes.

    Anbieter liefern Tageskerzen als 00:00 (Datum) oder als Eröffnungszeit in UTC;
    00:00 UTC ohne Uhrzeitanteil wird als Datum interpretiert.
    """
    ts = to_naive_utc(ts)
    if ts.hour == 0 and ts.minute == 0 and ts.second == 0:
        return ts.date()
    if tz:
        return ts.replace(tzinfo=timezone.utc).astimezone(ZoneInfo(tz)).date()
    return ts.date()


def daily_ts(ts: datetime, tz: str | None) -> datetime:
    d = session_date(ts, tz)
    return datetime(d.year, d.month, d.day)


def normalize_bars(raw: list[dict], interval: str, tz: str | None = None,
                   currency: str | None = None) -> tuple[list[dict], list[str]]:
    """→ (sortierte, deduplizierte Kerzen, Befunde)."""
    _ccy, f = currency_factor(currency)
    notes: list[str] = []
    by_ts: dict[datetime, dict] = {}
    for b in raw or []:
        if b.get("ts") is None:
            notes.append("schema: Kerze ohne Zeitstempel verworfen")
            continue
        x = dict(b)
        x["ts"] = daily_ts(x["ts"], tz) if interval == "1d" else to_naive_utc(x["ts"])
        if f != 1.0:
            for k in PRICE_FIELDS_BAR:
                if x.get(k) is not None:
                    x[k] = x[k] / f
        if x["ts"] in by_ts:
            notes.append(f"duplikat: {x['ts'].isoformat()} (letzter Wert übernommen)")
        by_ts[x["ts"]] = x
    out = [by_ts[k] for k in sorted(by_ts)]
    return out, notes
