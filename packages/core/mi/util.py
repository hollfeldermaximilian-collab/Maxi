"""Kleine Hilfsfunktionen (Serialisierung, Zeit, Zahlen)."""
from __future__ import annotations

import hashlib
import math
from datetime import date, datetime, timezone
from typing import Any
from zoneinfo import ZoneInfo

BERLIN = ZoneInfo("Europe/Berlin")


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def iso(dt: datetime | date | None) -> str | None:
    """Naive UTC-Zeitstempel als ISO-8601 mit 'Z'."""
    if dt is None:
        return None
    if isinstance(dt, datetime):
        if dt.tzinfo is not None:
            dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
        return dt.isoformat(timespec="seconds") + "Z"
    return dt.isoformat()


def from_ts(ts: int | float | None) -> datetime | None:
    if ts is None:
        return None
    try:
        return datetime.fromtimestamp(float(ts), tz=timezone.utc).replace(tzinfo=None)
    except (OverflowError, OSError, ValueError):
        return None


def num(x: Any) -> float | None:
    """Robuste Zahl: None für NaN/Inf/ungültig."""
    if x is None:
        return None
    try:
        f = float(x)
    except (TypeError, ValueError):
        return None
    if math.isnan(f) or math.isinf(f):
        return None
    return f


def clean(obj: Any) -> Any:
    """Rekursiv JSON-tauglich machen (NaN -> None, numpy -> Python, Datum -> ISO)."""
    if obj is None or isinstance(obj, (str, bool)):
        return obj
    if isinstance(obj, (int,)) and not isinstance(obj, bool):
        return obj
    if isinstance(obj, float):
        return num(obj)
    if isinstance(obj, (datetime, date)):
        return iso(obj)
    if isinstance(obj, dict):
        return {str(k): clean(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple, set)):
        return [clean(v) for v in obj]
    # numpy / pandas Skalare
    item = getattr(obj, "item", None)
    if callable(item):
        try:
            return clean(item())
        except Exception:  # noqa: S110  # pragma: no cover – Rückfall auf str(obj)
            pass
    return str(obj)


def sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8", "ignore")).hexdigest()


def pct(a: float | None, b: float | None) -> float | None:
    """Prozentuale Veränderung von b nach a."""
    if a is None or b is None or b == 0:
        return None
    return (a / b - 1.0) * 100.0
