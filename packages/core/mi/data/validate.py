"""Plausibilitätsprüfungen für Marktdaten (Kap. 04/17) – reine Funktionen ohne DB.

Jede Prüfung liefert eine Liste deutschsprachiger Befunde; leere Liste = in Ordnung.
Befundcodes (vor dem Doppelpunkt) sind stabil: schema, preis, spanne, zeit, waehrung, duplikat,
reihenfolge, ausreisser, konflikt.
"""
from __future__ import annotations

import math
from collections.abc import Iterable
from datetime import date, datetime, timedelta
from typing import Any

from ..util import utcnow
from .settings import outlier_threshold, tolerance

# Anlageklassen, deren Werte null oder negativ sein dürfen (Renditen, Spreads)
SIGNED_CLASSES = {"rate"}
FUTURE_GRACE = timedelta(minutes=5)
RANGE_EPS = 1e-6


def _finite(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def check_price(value: Any, asset_class: str | None, field: str = "Kurs") -> list[str]:
    if value is None:
        return []
    if not _finite(value):
        return [f"schema: {field} ist keine endliche Zahl"]
    if asset_class not in SIGNED_CLASSES and value <= 0:
        return [f"preis: {field} ≤ 0 ({value})"]
    return []


def check_timestamp(ts: datetime | None, now: datetime | None = None, field: str = "Zeitstempel") -> list[str]:
    if ts is None:
        return []
    now = now or utcnow()
    if ts > now + FUTURE_GRACE:
        return [f"zeit: {field} liegt in der Zukunft ({ts.isoformat()}Z)"]
    if ts.year < 1900:
        return [f"zeit: {field} unplausibel ({ts.isoformat()})"]
    return []


def check_bar(bar: dict, asset_class: str | None, now: datetime | None = None, daily: bool = False) -> list[str]:
    """Schema, Preisbereiche (>0, high ≥ low, open/close innerhalb), Zeit."""
    out: list[str] = []
    if bar.get("ts") is None:
        out.append("schema: Zeitstempel fehlt")
    c = bar.get("close")
    if c is None:
        out.append("schema: Schlusskurs fehlt")
    for f in ("open", "high", "low", "close", "adj_close"):
        out += check_price(bar.get(f), asset_class, f)
    v = bar.get("volume")
    if v is not None and (not _finite(v) or v < 0):
        out.append(f"schema: Volumen ungültig ({v})")
    hi, lo = bar.get("high"), bar.get("low")
    if _finite(hi) and _finite(lo):
        if hi + RANGE_EPS * abs(hi) < lo:
            out.append(f"spanne: Hoch {hi} < Tief {lo}")
        else:
            for f in ("open", "close"):
                x = bar.get(f)
                if _finite(x) and not (lo - RANGE_EPS * max(1.0, abs(lo)) <= x <= hi + RANGE_EPS * max(1.0, abs(hi))):
                    out.append(f"spanne: {f} {x} außerhalb Tief/Hoch [{lo}; {hi}]")
    ts = bar.get("ts")
    if isinstance(ts, datetime):
        if daily:
            # Tageskerze: Datum darf nicht nach dem heutigen UTC-Tag (+1 für Asien) liegen
            if ts.date() > (now or utcnow()).date() + timedelta(days=1):
                out.append(f"zeit: Tageskerze in der Zukunft ({ts.date()})")
        else:
            out += check_timestamp(ts, now)
    return out


def check_quote(q: dict, asset_class: str | None, now: datetime | None = None) -> list[str]:
    out: list[str] = []
    if q.get("price") is None:
        out.append("schema: Kurs fehlt")
    for f in ("price", "reference_close", "open", "day_high", "day_low", "bid", "ask"):
        out += check_price(q.get(f), asset_class, f)
    hi, lo, p = q.get("day_high"), q.get("day_low"), q.get("price")
    if _finite(hi) and _finite(lo) and hi < lo:
        out.append(f"spanne: Tageshoch {hi} < Tagestief {lo}")
    elif _finite(hi) and _finite(lo) and _finite(p):
        # Kurs außerhalb der Tagesspanne um mehr als 0,5 % → Anbieter-Inkonsistenz
        if p > hi * 1.005 or p < lo * 0.995:
            out.append(f"spanne: Kurs {p} außerhalb Tagesspanne [{lo}; {hi}]")
    b, a = q.get("bid"), q.get("ask")
    if _finite(b) and _finite(a) and b > a * 1.0001:
        out.append(f"spanne: Geld {b} > Brief {a}")
    out += check_timestamp(q.get("event_time"), now, "Kurszeit")
    return out


def check_currency(delivered: str | None, expected: str | None) -> list[str]:
    if not delivered or not expected or expected in ("%", "Punkte"):
        return []
    if delivered.upper() != expected.upper():
        return [f"waehrung: geliefert {delivered}, erwartet {expected}"]
    return []


def duplicates_and_order(timestamps: Iterable[datetime]) -> list[str]:
    seen: set = set()
    prev = None
    out: list[str] = []
    for ts in timestamps:
        if ts in seen:
            out.append(f"duplikat: {ts.isoformat()}")
        seen.add(ts)
        if prev is not None and ts < prev:
            out.append(f"reihenfolge: {ts.isoformat()} nach {prev.isoformat()}")
        prev = ts
    return out


def relative_diff(a: float, b: float) -> float:
    if a == b:
        return 0.0
    base = max(abs(a), abs(b))
    return abs(a - b) / base if base else 0.0


def is_conflict(a: float | None, b: float | None, asset_class: str | None) -> bool:
    """Zwei zeitgleiche Werte verschiedener Quellen widersprechen sich (über der Toleranz)."""
    if not _finite(a) or not _finite(b):
        return False
    return relative_diff(float(a), float(b)) > tolerance(asset_class)


def is_outlier_jump(prev: float | None, new: float | None, asset_class: str | None,
                    explained_factor: float | None = None) -> bool:
    """Sprung über der Schwelle der Anlageklasse. `explained_factor` (z. B. Split-Verhältnis neu/alt)
    erklärt einen Sprung: dann wird gegen prev/factor geprüft."""
    if not _finite(prev) or not _finite(new) or prev == 0:
        return False
    if asset_class in SIGNED_CLASSES:
        # Renditen: absolute Bewegung (in Prozentpunkten) statt relativ
        return abs(new - prev) > max(1.5, outlier_threshold(asset_class) * abs(prev))
    base = prev / explained_factor if explained_factor else prev
    return relative_diff(base, new) > outlier_threshold(asset_class)


ISIN_LETTERS = {chr(i): str(i - 55) for i in range(65, 91)}


def valid_isin(isin: str | None) -> bool:
    """ISO 6166 inkl. Prüfziffer (Luhn über die in Ziffern umgewandelte Zeichenkette)."""
    if not isin or len(isin) != 12 or not isin[:2].isalpha() or not isin[-1].isdigit() or not isin.isalnum():
        return False
    s = "".join(ISIN_LETTERS.get(ch, ch) for ch in isin.upper()[:-1])
    total = 0
    for i, ch in enumerate(reversed(s)):
        d = int(ch)
        if i % 2 == 0:
            d *= 2
            if d > 9:
                d -= 9
        total += d
    return (10 - total % 10) % 10 == int(isin[-1])


def session_gap_days(dates: list[date], expected: list[date]) -> list[date]:
    """Fehlende Handelstage (erwartet laut Börsenkalender, aber nicht vorhanden)."""
    have = set(dates)
    return [d for d in expected if d not in have]
