"""Handelszeiten je MIC (Feiertage, Sommerzeit, Auktionen) – Kap. 03.

Grundlage ist `exchange_calendars` (offizielle Handelskalender je MIC). Für
Märkte ohne Börsenkalender gelten Pseudo-MICs:
  CRYPTO – 24/7
  FX     – 24/5 (So 22:00 UTC bis Fr 22:00 UTC)
  OTC    – kein Kalender (Status "unbekannt")

Vertrag: `market_state(mic, at=None) -> MarketState` – Eigentümer F-DATA darf
erweitern (Vor-/Nachbörse, Auktionen), die Signatur bleibt stabil.

Erweiterungen (F-DATA):
* `session_phase(mic, at)` – feinere Phase: vorboerse | eroeffnungsauktion | fortlaufend | mittagspause |
  schlussauktion | nachboerse | geschlossen | feiertag | wochenende | durchgehend | unbekannt.
  Vor-/Nachbörsen- und Auktionszeiten sind Ortszeiten laut Börsenregelwerk (Stand 2026, ohne Gewähr).
* `venue_info(mic, years=2)` – Zeitzone, reguläre Zeiten, Pausen, Vor-/Nachbörse, Feiertage (2 Jahre).
"""
from __future__ import annotations

from dataclasses import asdict, dataclass
from datetime import datetime, timedelta, timezone
from functools import lru_cache

import pandas as pd

# Zuordnung interner Kürzel -> exchange_calendars-Namen
CALENDAR_ALIASES = {
    "XETR": "XETR", "XFRA": "XFRA", "XNYS": "XNYS", "XNAS": "XNYS", "ARCX": "XNYS", "BATS": "XNYS",
    "XLON": "XLON", "XPAR": "XPAR", "XAMS": "XAMS", "XBRU": "XBRU", "XMIL": "XMIL", "XMAD": "XMAD",
    "XSWX": "XSWX", "XHEL": "XHEL", "XDUB": "XDUB", "XLIS": "XLIS", "XCSE": "XCSE", "XSTO": "XSTO",
    "XOSL": "XOSL", "XWBO": "XWBO", "XTKS": "XTKS", "XHKG": "XHKG", "XSHG": "XSHG", "XBOM": "XBOM",
    "XASX": "XASX", "XTSE": "XTSE", "CMES": "CMES", "XCBF": "XNYS", "IEPA": "IEPA",
    "XCBF_RATES": "XCBF_RATES",
}

# Cboe-Zinsindizes (^IRX, ^FVX, ^TNX, ^TYX) werden nur 08:20–15:00 New York berechnet (Yahoo
# currentTradingPeriod 13:20–20:00 UTC, Datenabgleich 19.12.2026) – nicht bis 16:00 wie die NYSE. Mit dem
# NYSE-Kalender galten die letzten Werte nach Handelsschluss fälschlich als „veraltet“.
RATE_INDEX_MIC = "XCBF_RATES"


def calendar_mic_for(asset_class: str | None, mic: str | None) -> str | None:
    """Kalender-MIC eines Instruments (Krypto 24/7, Devisen 24/5, Cboe-Zinsindizes mit eigenen Zeiten)."""
    if asset_class == "crypto":
        return "CRYPTO"
    if asset_class == "fx":
        return "FX"
    if asset_class == "rate" and mic == "XCBF":
        return RATE_INDEX_MIC
    return mic


@dataclass
class MarketState:
    mic: str
    state: str  # open | closed | break | holiday | weekend | unknown | always
    is_open: bool
    session_date: str | None  # Handelstag (lokal) der laufenden oder letzten Sitzung
    last_close_utc: datetime | None  # Ende der letzten abgeschlossenen Sitzung
    next_open_utc: datetime | None
    next_close_utc: datetime | None
    timezone: str | None

    def as_dict(self) -> dict:
        d = asdict(self)
        for k in ("last_close_utc", "next_open_utc", "next_close_utc"):
            if d[k] is not None:
                d[k] = d[k].isoformat() + "Z"
        return d


def _register_custom() -> None:
    import datetime as _dt

    import exchange_calendars as xc
    from exchange_calendars.exchange_calendar_xnys import XNYSExchangeCalendar

    class CboeRateIndexCalendar(XNYSExchangeCalendar):
        """Handelstage wie NYSE; Berechnung 08:20–15:00 ET, an verkürzten Tagen bis 14:00 ET (SIFMA)."""

        name = RATE_INDEX_MIC
        open_times = ((None, _dt.time(8, 20)),)
        close_times = ((None, _dt.time(15, 0)),)
        regular_early_close = _dt.time(14, 0)

    if RATE_INDEX_MIC not in xc.get_calendar_names():
        xc.register_calendar_type(RATE_INDEX_MIC, CboeRateIndexCalendar)


@lru_cache(maxsize=64)
def _cal(name: str):
    import exchange_calendars as xc

    if name == RATE_INDEX_MIC:
        _register_custom()
    return xc.get_calendar(name)


def _naive(ts: pd.Timestamp | datetime | None) -> datetime | None:
    if ts is None:
        return None
    t = pd.Timestamp(ts)
    if t.tzinfo is not None:
        t = t.tz_convert("UTC").tz_localize(None)
    return t.to_pydatetime()


def market_state(mic: str | None, at: datetime | None = None) -> MarketState:
    """Status eines Handelsplatzes zum Zeitpunkt `at` (naive UTC; Standard: jetzt)."""
    now = at or datetime.now(timezone.utc).replace(tzinfo=None)
    mic = (mic or "").upper()
    if mic == "CRYPTO":
        return MarketState(mic, "always", True, now.date().isoformat(), None, None, None, "UTC")
    if mic == "FX":
        wd = now.weekday()
        closed = (wd == 5) or (wd == 4 and now.hour >= 22) or (wd == 6 and now.hour < 22)
        last_close = None
        if closed:
            days_back = (wd - 4) % 7
            last_close = (now - timedelta(days=days_back)).replace(hour=22, minute=0, second=0, microsecond=0)
        return MarketState(mic, "weekend" if closed else "open", not closed, now.date().isoformat(),
                           last_close, None, None, "UTC")
    name = CALENDAR_ALIASES.get(mic)
    if not name:
        return MarketState(mic or "?", "unknown", False, None, None, None, None, None)
    cal = _cal(name)
    ts = pd.Timestamp(now, tz="UTC")
    tz = str(cal.tz)
    try:
        if cal.is_open_on_minute(ts, ignore_breaks=False):
            session = cal.minute_to_session(ts, direction="previous")
            return MarketState(mic, "open", True, session.date().isoformat(),
                               _naive(cal.previous_close(ts)), _naive(cal.next_open(ts)),
                               _naive(cal.next_close(ts)), tz)
        local_day = ts.tz_convert(tz).normalize().tz_localize(None)
        state = "closed"
        if cal.is_session(local_day):
            o, c = cal.session_open(local_day), cal.session_close(local_day)
            if o <= ts <= c:
                state = "break"
        elif local_day.weekday() >= 5:
            state = "weekend"
        else:
            state = "holiday"
        prev_close = cal.previous_close(ts)
        session = cal.minute_to_session(prev_close - pd.Timedelta(minutes=1), direction="previous")
        return MarketState(mic, state, False, session.date().isoformat(), _naive(prev_close),
                           _naive(cal.next_open(ts)), _naive(cal.next_close(ts)), tz)
    except Exception:  # außerhalb des Kalenderbereichs
        return MarketState(mic, "unknown", False, None, None, None, None, tz)


def any_open(mics: list[str], at: datetime | None = None) -> bool:
    return any(market_state(m, at).is_open for m in mics)


# --------------------------------------------------------------------------- Phasen (F-DATA)
# Ortszeiten "HH:MM"; None = keine solche Phase. Auktionen als (Beginn, Ende).
SESSION_EXTRAS: dict[str, dict] = {
    "XETR": {"pre": "08:00", "open_auction": ("08:50", "09:00"), "close_auction": ("17:30", "17:35"), "post": "20:00"},
    "XFRA": {"pre": "08:00", "post": "22:00"},
    "XNYS": {"pre": "04:00", "close_auction": ("15:50", "16:00"), "post": "20:00"},
    "XNAS": {"pre": "04:00", "close_auction": ("15:50", "16:00"), "post": "20:00"},
    "ARCX": {"pre": "04:00", "post": "20:00"},
    "XLON": {"open_auction": ("07:50", "08:00"), "close_auction": ("16:30", "16:35")},
    "XPAR": {"pre": "07:15", "open_auction": ("07:15", "09:00"), "close_auction": ("17:30", "17:35")},
    "XAMS": {"pre": "07:15", "open_auction": ("07:15", "09:00"), "close_auction": ("17:30", "17:35")},
    "XBRU": {"pre": "07:15", "open_auction": ("07:15", "09:00"), "close_auction": ("17:30", "17:35")},
    "XMIL": {"open_auction": ("08:00", "09:00"), "close_auction": ("17:30", "17:35")},
    "XMAD": {"open_auction": ("08:30", "09:00"), "close_auction": ("17:30", "17:35")},
    "XSWX": {"open_auction": ("06:00", "09:00"), "close_auction": ("17:20", "17:30")},
    "XTKS": {"close_auction": ("15:25", "15:30")},
    "XHKG": {"pre": "09:00", "open_auction": ("09:00", "09:30"), "close_auction": ("16:00", "16:10")},
    "XSHG": {"open_auction": ("09:15", "09:25"), "close_auction": ("14:57", "15:00")},
    "XBOM": {"open_auction": ("09:00", "09:15"), "close_auction": ("15:30", "15:40")},
}

PHASE_LABELS = {
    "vorboerse": "Vorbörse", "eroeffnungsauktion": "Eröffnungsauktion", "fortlaufend": "Fortlaufender Handel",
    "mittagspause": "Mittagspause", "schlussauktion": "Schlussauktion", "nachboerse": "Nachbörse",
    "geschlossen": "Geschlossen", "feiertag": "Feiertag", "wochenende": "Wochenende",
    "durchgehend": "Durchgehend geöffnet", "unbekannt": "Unbekannt",
}
# Abbildung auf das Feld quotes.market_state (open closed pre post auction)
QUOTE_STATE = {"vorboerse": "pre", "eroeffnungsauktion": "auction", "fortlaufend": "open", "mittagspause": "closed",
               "schlussauktion": "auction", "nachboerse": "post", "geschlossen": "closed", "feiertag": "closed",
               "wochenende": "closed", "durchgehend": "open", "unbekannt": None}


def _hm(v: str) -> tuple[int, int]:
    h, m = v.split(":")
    return int(h), int(m)


def session_phase(mic: str | None, at: datetime | None = None) -> dict:
    """Feine Handelsphase. Rückgabe {mic, phase, label, quote_state, is_open, local_time, timezone}."""
    now = at or datetime.now(timezone.utc).replace(tzinfo=None)
    ms = market_state(mic, now)
    code = (mic or "").upper()
    if ms.state == "always":
        phase = "durchgehend"
    elif code == "FX":
        phase = "fortlaufend" if ms.is_open else "wochenende"
    elif ms.state == "unknown":
        phase = "unbekannt"
    elif ms.state == "holiday":
        phase = "feiertag"
    elif ms.state == "weekend":
        phase = "wochenende"
    elif ms.state == "break":
        phase = "mittagspause"
    else:
        from zoneinfo import ZoneInfo

        local = now.replace(tzinfo=timezone.utc).astimezone(ZoneInfo(ms.timezone or "UTC"))
        hm = (local.hour, local.minute)
        ex = SESSION_EXTRAS.get(code, {})
        phase = "fortlaufend" if ms.is_open else "geschlossen"
        oa, ca = ex.get("open_auction"), ex.get("close_auction")
        if ms.is_open:
            if ca and _hm(ca[0]) <= hm < _hm(ca[1]):
                phase = "schlussauktion"
        else:
            # nur an Handelstagen: vor der Eröffnung bzw. nach Schluss
            cal = _cal(CALENDAR_ALIASES[code]) if code in CALENDAR_ALIASES else None
            today = pd.Timestamp(local.date())
            is_session = bool(cal is not None and cal.is_session(today))
            if is_session:
                o = _naive(cal.session_open(today))
                if now < o:
                    if oa and _hm(oa[0]) <= hm < _hm(oa[1]):
                        phase = "eroeffnungsauktion"
                    elif ex.get("pre") and _hm(ex["pre"]) <= hm:
                        phase = "vorboerse"
                else:
                    if ca and _hm(ca[0]) <= hm < _hm(ca[1]):
                        phase = "schlussauktion"
                    elif ex.get("post") and hm < _hm(ex["post"]):
                        phase = "nachboerse"
    tzname = ms.timezone
    local_time = None
    if tzname:
        from zoneinfo import ZoneInfo

        local_time = now.replace(tzinfo=timezone.utc).astimezone(ZoneInfo(tzname)).strftime("%H:%M")
    return {"mic": code or None, "phase": phase, "label": PHASE_LABELS[phase], "quote_state": QUOTE_STATE[phase],
            "is_open": ms.is_open, "local_time": local_time, "timezone": tzname}


@lru_cache(maxsize=64)
def _cal_range(name: str, start: str, end: str):
    import exchange_calendars as xc

    return xc.get_calendar(name, start=start, end=end)


def holidays(mic: str, years: int = 2, today: datetime | None = None) -> list[str]:
    """Börsenfeiertage (Werktage ohne Sitzung) von heute bis `years` Jahre voraus (ISO-Daten)."""
    name = CALENDAR_ALIASES.get((mic or "").upper())
    if not name:
        return []
    t = (today or datetime.now(timezone.utc).replace(tzinfo=None)).date()
    start = pd.Timestamp(t.replace(month=1, day=1))
    end = pd.Timestamp(t.replace(year=t.year + years, month=12, day=31))
    try:
        cal = _cal_range(name, str((start - pd.Timedelta(days=30)).date()), str(end.date()))
    except Exception:  # Kalender reicht nicht so weit
        cal = _cal(name)
        end = min(end, cal.last_session)
    end = min(end, cal.last_session)
    start = max(start, cal.first_session)
    sessions = set(cal.sessions_in_range(start, end).date)
    days = pd.bdate_range(start, end)
    return [d.date().isoformat() for d in days if d.date() not in sessions]


def venue_info(mic: str, years: int = 2) -> dict | None:
    """Stammdaten eines Handelsplatzes aus dem Börsenkalender (für `venues`)."""
    code = (mic or "").upper()
    if code == "CRYPTO":
        return {"mic": code, "timezone": "UTC", "open_time": "00:00", "close_time": "24:00", "lunch": None,
                "pre_open": None, "post_close": None, "holidays": [], "meta": {"schedule": "24/7"}}
    if code == "FX":
        return {"mic": code, "timezone": "UTC", "open_time": "22:00", "close_time": "22:00", "lunch": None,
                "pre_open": None, "post_close": None, "holidays": [],
                "meta": {"schedule": "24/5 (So 22:00 – Fr 22:00 UTC)"}}
    name = CALENDAR_ALIASES.get(code)
    if not name:
        return None
    cal = _cal(name)

    def t(times):
        if not times:
            return None
        v = times[-1][1]
        return v.strftime("%H:%M") if v is not None else None

    lunch = None
    if getattr(cal, "break_start_times", None):
        lunch = [t(cal.break_start_times), t(cal.break_end_times)]
    ex = SESSION_EXTRAS.get(code, {})
    return {"mic": code, "timezone": str(cal.tz), "open_time": t(cal.open_times), "close_time": t(cal.close_times),
            "lunch": lunch, "pre_open": ex.get("pre") or (ex.get("open_auction") or (None,))[0],
            "post_close": ex.get("post") or (ex.get("close_auction") or (None, None))[1],
            "holidays": holidays(code, years),
            "meta": {"calendar": name, "auctions": {k: v for k, v in ex.items() if "auction" in k},
                     "source": "exchange_calendars"}}


def session_close_utc(mic: str | None, day) -> datetime | None:
    """Schlusszeit (naive UTC) der Sitzung am Datum `day` (date/ISO); None, wenn keine Sitzung/kein Kalender.

    Krypto: Tagesende UTC; Devisen: 22:00 UTC (New-York-Schluss-Konvention)."""
    from datetime import date as _date

    d = _date.fromisoformat(day) if isinstance(day, str) else day
    code = (mic or "").upper()
    if code == "CRYPTO":
        return datetime(d.year, d.month, d.day, 23, 59, 59)
    if code == "FX":
        return datetime(d.year, d.month, d.day, 22, 0) if d.weekday() < 5 else None
    name = CALENDAR_ALIASES.get(code)
    if not name:
        return None
    cal = _cal(name)
    ts = pd.Timestamp(d)
    try:
        if not cal.is_session(ts):
            return None
        return _naive(cal.session_close(ts))
    except Exception:
        return None


def expected_sessions(mic: str | None, start, end) -> list:
    """Handelstage (date) laut Kalender im Bereich [start, end]; leer ohne Kalender. Krypto: alle Tage, FX: Mo–Fr."""
    from datetime import date as _date
    from datetime import timedelta as _td

    code = (mic or "").upper()
    s = start if isinstance(start, _date) else _date.fromisoformat(str(start)[:10])
    e = end if isinstance(end, _date) else _date.fromisoformat(str(end)[:10])
    if code in ("CRYPTO", "FX"):
        out, d = [], s
        while d <= e:
            if code == "CRYPTO" or d.weekday() < 5:
                out.append(d)
            d += _td(days=1)
        return out
    name = CALENDAR_ALIASES.get(code)
    if not name:
        return []
    cal = _cal(name)
    s2 = max(pd.Timestamp(s), cal.first_session)
    e2 = min(pd.Timestamp(e), cal.last_session)
    if s2 > e2:
        return []
    return list(cal.sessions_in_range(s2, e2).date)
