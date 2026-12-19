"""Handelszeitenübersicht (Kap. 03): Status je MIC, nächste Öffnung/Schließung, kommende Feiertage.

Grundlage: offizielle Börsenkalender (`exchange_calendars`) über `mi.data.calendar`.
Auktionen und Vor-/Nachbörse sind dort nicht modelliert und werden als nicht verfügbar gekennzeichnet.
"""
from __future__ import annotations

from datetime import date, datetime, timedelta

import pandas as pd

from ..data.calendar import CALENDAR_ALIASES, _cal, market_state
from ..models import utcnow
from .config import VENUES

STATE_LABELS = {"open": "Geöffnet", "closed": "Geschlossen", "break": "Mittagspause", "holiday": "Feiertag",
                "weekend": "Wochenende", "unknown": "Unbekannt", "always": "Durchgehend geöffnet"}


def upcoming_holidays(mic: str, today: date, days: int = 45) -> list[dict]:
    name = CALENDAR_ALIASES.get(mic)
    if not name:
        return []
    try:
        cal = _cal(name)
        out = []
        for i in range(0, days + 1):
            d = today + timedelta(days=i)
            if d.weekday() >= 5:
                continue
            ts = pd.Timestamp(d)
            if ts < cal.first_session or ts > cal.last_session:
                continue
            if not cal.is_session(ts):
                out.append({"date": d, "kind": "geschlossen"})
            else:
                o, c = cal.session_open(ts), cal.session_close(ts)
                dur = (c - o).total_seconds() / 3600
                if dur < 6 and mic not in {"XTKS", "XHKG", "XSHG", "XBOM"}:
                    out.append({"date": d, "kind": "verkuerzt", "close_utc": c.tz_convert("UTC").tz_localize(None)})
        return out
    except Exception:
        return []


def hours(now: datetime | None = None, holiday_days: int = 45) -> dict:
    now = now or utcnow()
    rows = []
    for mic, label in VENUES:
        ms = market_state(mic, now)
        d = ms.as_dict()
        d.update({"name": label, "state_label": STATE_LABELS.get(ms.state, ms.state),
                  "holidays": upcoming_holidays(mic, now.date(), holiday_days),
                  "auctions": None, "auctions_note": "Auktionszeiten im Kalender nicht modelliert"})
        rows.append(d)
    return {"as_of": now, "venues": rows}
