"""Wirtschafts- und Unternehmenskalender (Kap. 12).

Quellen (Adapter von F-DATA, defensiv importiert; ohne Schlüssel/Adapter bleibt der jeweilige
Teil leer und wird als „nicht konfiguriert“ ausgewiesen):
  finnhub.earnings_calendar(from, to), finnhub.ipo_calendar(from, to), finnhub.economic_calendar(from, to)
  fmp.earnings_calendar(from, to), fmp.dividend_calendar(from, to), fmp.split_calendar(from, to)
Zusätzlich: Kapitalmaßnahmen aus `corporate_actions` (Dividenden-/Split-Termine), Veröffentlichungen
neuer Makrodaten (siehe ingest.py) und vom Betreiber gepflegte Termine (Notenbanksitzungen, HV) mit
Pflicht-Quellenangabe – es werden keine Termine aus dem Gedächtnis erzeugt.

Regeln: Konsens/Ist/Vorwert nur, wenn von der Quelle geliefert. Zeiten in UTC gespeichert,
Anzeige in wählbarer Zeitzone. Meldungen, die erst nach dem Termin eintreffen, werden als
verspätet (`late`) markiert; vergangene Termine ohne Ist-Wert gelten in der Ansicht als „ausstehend“.
"""
from __future__ import annotations

import importlib
import logging
from datetime import date, datetime, time, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..data import read
from ..models import CorporateAction, Event, Instrument, utcnow
from ..util import iso, num
from .settings import cfg

log = logging.getLogger(__name__)

KINDS = {
    "earnings": "Quartalszahlen", "dividend": "Dividende", "agm": "Hauptversammlung",
    "central_bank": "Notenbank", "inflation": "Inflation", "labor": "Arbeitsmarkt", "macro": "Konjunkturdaten",
    "ipo": "Börsengang", "split": "Aktiensplit",
}
EXPECTS_ACTUAL = {"earnings", "inflation", "labor", "macro"}
EXCHANGE_TZ = {"XNYS": "America/New_York", "XNAS": "America/New_York", "XETR": "Europe/Berlin",
               "XFRA": "Europe/Berlin", "XLON": "Europe/London", "XPAR": "Europe/Paris", "XAMS": "Europe/Amsterdam",
               "XTKS": "Asia/Tokyo", "XHKG": "Asia/Hong_Kong", "XSWX": "Europe/Zurich", "XMIL": "Europe/Rome",
               "XMAD": "Europe/Madrid"}
SESSION_HINT = {"bmo": "vor Börsenbeginn", "amc": "nach Börsenschluss", "dmh": "während der Handelszeit"}
HIGH_MEMBERSHIPS = {"DAX", "S&P 500", "NASDAQ 100", "EURO STOXX 50", "Dow Jones"}


def tzinfo(name: str | None) -> ZoneInfo:
    try:
        return ZoneInfo(name or "Europe/Berlin")
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("Europe/Berlin")


def _g(d: dict, *keys, default=None):
    for k in keys:
        if k in d and d[k] not in (None, ""):
            return d[k]
    return default


def _date(v: Any) -> date | None:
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


def _adapter(module: str, fn: str):
    try:
        mod = importlib.import_module(f"mi.providers.{module}")
    except ModuleNotFoundError:
        return None
    return getattr(mod, fn, None)


def _provider_enabled(name: str) -> bool:
    try:
        from .. import settings_store

        return settings_store.provider_enabled(name)
    except Exception:  # pragma: no cover
        return True


# --------------------------------------------------------------------------- Zuordnung / Relevanz
def _instrument_for(db: Session, provider: str, symbol: str | None) -> Instrument | None:
    if not symbol:
        return None
    inst = read.by_provider_symbol(db, provider, symbol)
    if inst is None:
        inst = read.instrument(db, symbol)
    return inst


def _personal_ids(db: Session) -> set[int]:
    ids: set[int] = set()
    try:
        from ..models import Transaction, WatchlistItem

        ids |= {i for (i,) in db.execute(select(WatchlistItem.instrument_id)).all() if i}
        ids |= {i for (i,) in db.execute(select(Transaction.instrument_id).where(
            Transaction.instrument_id.is_not(None))).all() if i}
    except Exception as exc:  # pragma: no cover
        log.debug("Persönliche Instrumente nicht lesbar: %s", exc)
    return ids


def relevance(kind: str, inst: Instrument | None, personal: set[int]) -> tuple[int, str]:
    if inst is not None and inst.id in personal:
        return 3, "In Portfolio oder Watchlist"
    if kind in ("inflation", "labor", "central_bank"):
        return 3, "Marktbewegender Makrotermin"
    if inst is not None and set(inst.memberships or []) & HIGH_MEMBERSHIPS:
        return 2, "Mitglied eines Leitindex"
    if kind in ("macro",):
        return 2, "Konjunkturdaten"
    return 1, "Allgemeiner Termin"


# --------------------------------------------------------------------------- Speichern
def upsert_event(db: Session, *, uid: str, kind: str, day: date, title: str, provider: str,
                 starts_at: datetime | None = None, time_known: bool = False, tz: str | None = None,
                 instrument: Instrument | None = None, country: str | None = None, consensus=None, actual=None,
                 previous=None, unit: str | None = None, data: dict | None = None,
                 personal: set[int] | None = None, now: datetime | None = None) -> Event:
    """Legt einen Termin an oder ergänzt ihn (Konsens/Ist/Vorwert nur, wenn geliefert)."""
    now = now or utcnow()
    ev = db.scalar(select(Event).where(Event.uid == uid))
    rel, reason = relevance(kind, instrument, personal or set())
    late_hours = (cfg().get("late_after_hours") or {}).get(kind, 24)
    deadline = (starts_at or datetime.combine(day, time(23, 59))) + timedelta(hours=late_hours)
    if ev is None:
        ev = Event(uid=uid, kind=kind, date=day, title=title[:255], provider=provider, received_at=now,
                   starts_at=starts_at, time_known=time_known, timezone=tz, data=dict(data or {}),
                   instrument_id=instrument.id if instrument else None, country=country, unit=unit,
                   relevance=rel, relevance_reason=reason, consensus=num(consensus), actual=num(actual),
                   previous=num(previous), late=False)
        # Erst nach dem Termin bekannt geworden: Veröffentlichungszeit des Ist-Werts unbekannt → nicht als
        # verspätet werten, nur kennzeichnen (sonst wäre jede Erstsynchronisation „verspätet“).
        if now > deadline:
            ev.data = {**ev.data, "first_seen_after_event": True}
        db.add(ev)
        db.flush()
        return ev
    ev.title = title[:255]
    ev.relevance, ev.relevance_reason = rel, reason
    if starts_at is not None:
        ev.starts_at, ev.time_known = starts_at, time_known
    if day != ev.date:
        ev.data = {**(ev.data or {}), "date_changed_from": ev.date.isoformat()}
        ev.date = day
    if consensus is not None and num(consensus) is not None:
        ev.consensus = num(consensus)
    if previous is not None and num(previous) is not None:
        ev.previous = num(previous)
    if actual is not None and num(actual) is not None and ev.actual is None:
        ev.actual = num(actual)
        ev.data = {**(ev.data or {}), "actual_received_at": iso(now)}
        if now > deadline and not (ev.data or {}).get("first_seen_after_event"):
            ev.late = True
            ev.data = {**ev.data, "late_reason": f"Ist-Wert mehr als {late_hours} h nach Termin eingetroffen"}
    if data:
        ev.data = {**(ev.data or {}), **data}
    return ev


def _time_from_hint(day: date, hint: str | None, tz_name: str) -> tuple[datetime | None, bool, str | None]:
    h = (hint or "").lower().strip()
    if h in SESSION_HINT:
        return None, False, SESSION_HINT[h]
    if len(h) >= 4 and ":" in h:
        try:
            hh, mm = h.split(":")[:2]
            local = datetime.combine(day, time(int(hh), int(mm[:2])), tzinfo(tz_name))
            return local.astimezone(timezone.utc).replace(tzinfo=None), True, None
        except ValueError:
            return None, False, None
    return None, False, None


# --------------------------------------------------------------------------- Abruf
def sync(db: Session, start: date | None = None, end: date | None = None, *, now: datetime | None = None) -> dict:
    now = now or utcnow()
    start = start or (now.date() - timedelta(days=7))
    end = end or (now.date() + timedelta(days=int(cfg().get("calendar_days_ahead", 30))))
    personal = _personal_ids(db)
    stats: dict[str, Any] = {}

    def run(name: str, provider: str, module: str, fn_name: str, handler):
        if not _provider_enabled(provider):
            stats[name] = "deaktiviert"
            return
        fn = _adapter(module, fn_name)
        if fn is None:
            stats[name] = "adapter_fehlt"
            return
        try:
            items = fn(start, end) or []
        except Exception as exc:  # NotConfigured, ProviderError …
            msg = str(exc)
            stats[name] = "nicht_konfiguriert" if "nicht konfiguriert" in msg else f"fehler: {msg[:120]}"
            return
        n = 0
        for it in items:
            if isinstance(it, dict):
                with db.begin_nested():
                    if handler(it):
                        n += 1
        stats[name] = n

    def h_earn(provider):
        def h(it: dict) -> bool:
            sym = _g(it, "symbol", "ticker")
            day = _date(_g(it, "date", "report_date"))
            if not sym or not day:
                return False
            inst = _instrument_for(db, provider, sym)
            tz_name = EXCHANGE_TZ.get(inst.mic if inst and inst.mic else "", "America/New_York")
            starts, known, hint = _time_from_hint(day, _g(it, "hour", "time"), tz_name)
            q = _g(it, "quarter")
            y = _g(it, "year")
            period = f" Q{q}/{y}" if q and y else ""
            data = {"session": hint, "eps_estimate": num(_g(it, "epsEstimate", "eps_estimate", "epsEstimated")),
                    "eps_actual": num(_g(it, "epsActual", "eps_actual", "eps")),
                    "revenue_estimate": num(_g(it, "revenueEstimate", "revenue_estimate", "revenueEstimated")),
                    "revenue_actual": num(_g(it, "revenueActual", "revenue_actual", "revenue")),
                    "symbol": sym, "source": provider}
            upsert_event(db, uid=f"{provider}:earnings:{sym}:{day.isoformat()}", kind="earnings", day=day,
                         title=f"Quartalszahlen {inst.name if inst else sym}{period}", provider=provider,
                         starts_at=starts, time_known=known, tz=tz_name, instrument=inst,
                         country=inst.country if inst else None, consensus=data["eps_estimate"],
                         actual=data["eps_actual"], unit="EPS", data=data, personal=personal, now=now)
            return True
        return h

    def h_ipo(it: dict) -> bool:
        day = _date(_g(it, "date"))
        name = _g(it, "name", "company")
        if not day or not name:
            return False
        sym = _g(it, "symbol")
        upsert_event(db, uid=f"finnhub:ipo:{sym or name}:{day.isoformat()}", kind="ipo", day=day,
                     title=f"Börsengang {name}" + (f" ({sym})" if sym else ""), provider="finnhub",
                     tz="America/New_York",
                     data={"exchange": _g(it, "exchange"), "price_range": _g(it, "price"),
                           "shares": num(_g(it, "numberOfShares")), "status": _g(it, "status"), "source": "finnhub"},
                     personal=personal, now=now)
        return True

    def h_econ(it: dict) -> bool:
        ts = _g(it, "time", "datetime")
        name = _g(it, "event", "title")
        if not ts or not name:
            return False
        try:
            when = datetime.fromisoformat(str(ts).replace("Z", "+00:00").replace(" ", "T"))
        except ValueError:
            return False
        if when.tzinfo is not None:
            when = when.astimezone(timezone.utc).replace(tzinfo=None)
        country = _g(it, "country")
        lname = str(name).lower()
        kind = ("inflation" if any(k in lname for k in ("cpi", "inflation", "pce", "hicp", "verbraucherpreis"))
                else "labor" if any(k in lname for k in ("unemploy", "payroll", "jobless", "arbeitslos", "employment"))
                else "central_bank" if any(k in lname for k in ("rate decision", "interest rate", "fomc", "ecb",
                                                                 "zinsentscheid"))
                else "macro")
        upsert_event(db, uid=f"finnhub:econ:{country}:{name}:{when.isoformat()}", kind=kind, day=when.date(),
                     title=str(name), provider="finnhub", starts_at=when, time_known=True, tz="UTC",
                     country=country, consensus=_g(it, "estimate"), actual=_g(it, "actual"),
                     previous=_g(it, "prev", "previous"), unit=_g(it, "unit"),
                     data={"impact": _g(it, "impact"), "source": "finnhub"}, personal=personal, now=now)
        return True

    def h_div(it: dict) -> bool:
        sym = _g(it, "symbol")
        day = _date(_g(it, "date", "exDate", "ex_date"))
        if not sym or not day:
            return False
        inst = _instrument_for(db, "fmp", sym)
        amount = num(_g(it, "dividend", "adjDividend", "amount"))
        upsert_event(db, uid=f"fmp:dividend:{sym}:{day.isoformat()}", kind="dividend", day=day,
                     title=f"Dividende {inst.name if inst else sym} (Ex-Tag)", provider="fmp", instrument=inst,
                     tz=EXCHANGE_TZ.get(inst.mic if inst and inst.mic else "", "America/New_York"),
                     actual=amount, unit="je Aktie",
                     data={"payment_date": _g(it, "paymentDate", "pay_date"),
                           "record_date": _g(it, "recordDate", "record_date"), "symbol": sym, "source": "fmp"},
                     personal=personal, now=now)
        return True

    def h_split(it: dict) -> bool:
        sym = _g(it, "symbol")
        day = _date(_g(it, "date"))
        if not sym or not day:
            return False
        inst = _instrument_for(db, "fmp", sym)
        num_, den = _g(it, "numerator"), _g(it, "denominator")
        ratio = f"{num_}:{den}" if num_ and den else None
        upsert_event(db, uid=f"fmp:split:{sym}:{day.isoformat()}", kind="split", day=day,
                     title=f"Aktiensplit {inst.name if inst else sym}" + (f" {ratio}" if ratio else ""),
                     provider="fmp", instrument=inst, data={"ratio": ratio, "symbol": sym, "source": "fmp"},
                     personal=personal, now=now)
        return True

    run("finnhub_earnings", "finnhub", "finnhub", "earnings_calendar", h_earn("finnhub"))
    run("fmp_earnings", "fmp", "fmp", "earnings_calendar", h_earn("fmp"))
    run("finnhub_ipo", "finnhub", "finnhub", "ipo_calendar", h_ipo)
    run("finnhub_economic", "finnhub", "finnhub", "economic_calendar", h_econ)
    run("fmp_dividends", "fmp", "fmp", "dividend_calendar", h_div)
    run("fmp_splits", "fmp", "fmp", "split_calendar", h_split)
    stats["corporate_actions"] = sync_corporate_actions(db, start, end, personal=personal, now=now)
    return stats


def sync_corporate_actions(db: Session, start: date, end: date, *, personal: set[int] | None = None,
                           now: datetime | None = None) -> int:
    """Dividenden-/Split-Termine aus der Tabelle corporate_actions übernehmen."""
    n = 0
    rows = db.scalars(select(CorporateAction).where(CorporateAction.ex_date >= start, CorporateAction.ex_date <= end,
                                                    CorporateAction.kind.in_(["dividend", "split"])))
    for ca in rows:
        inst = db.get(Instrument, ca.instrument_id)
        name = inst.name if inst else str(ca.instrument_id)
        title = (f"Dividende {name} (Ex-Tag)" if ca.kind == "dividend"
                 else f"Aktiensplit {name}" + (f" (Faktor {ca.value:g})" if ca.value else ""))
        upsert_event(db, uid=f"ca:{ca.kind}:{ca.instrument_id}:{ca.ex_date.isoformat()}", kind=ca.kind,
                     day=ca.ex_date, title=title, provider=ca.provider or "corporate_actions", instrument=inst,
                     actual=ca.value if ca.kind == "dividend" else None,
                     unit=f"{ca.currency or ''} je Aktie".strip() if ca.kind == "dividend" else None,
                     data={"pay_date": ca.pay_date.isoformat() if ca.pay_date else None, "source": ca.provider},
                     personal=personal, now=now)
        n += 1
    return n


def add_manual(db: Session, *, kind: str, title: str, day: date, local_time: str | None, tz: str,
               source_url: str, country: str | None = None, instrument_id: int | None = None,
               consensus: float | None = None, previous: float | None = None, unit: str | None = None,
               note: str | None = None) -> Event:
    """Vom Betreiber gepflegter Termin (z. B. Notenbanksitzung) – nur mit Quellenangabe."""
    if kind not in KINDS:
        raise ValueError("unbekannte Terminart")
    if not source_url or not source_url.startswith(("https://", "http://")):
        raise ValueError("Quelle (URL) ist Pflicht")
    starts, known = None, False
    if local_time:
        hh, mm = local_time.split(":")[:2]
        starts = datetime.combine(day, time(int(hh), int(mm)), tzinfo(tz)).astimezone(timezone.utc).replace(
            tzinfo=None)
        known = True
    inst = db.get(Instrument, instrument_id) if instrument_id else None
    uid = f"manuell:{kind}:{day.isoformat()}:{(title or '')[:60]}"
    return upsert_event(db, uid=uid, kind=kind, day=day, title=title, provider="manuell", starts_at=starts,
                        time_known=known, tz=tz, instrument=inst, country=country, consensus=consensus,
                        previous=previous, unit=unit, personal=_personal_ids(db),
                        data={"source_url": source_url, "note": note, "entered_at": iso(utcnow()),
                              "source": "manuell gepflegt"})


# --------------------------------------------------------------------------- Lesen
def view(ev: Event, tz_name: str = "Europe/Berlin", now: datetime | None = None) -> dict:
    now = now or utcnow()
    z = tzinfo(tz_name)
    local_dt = None
    if ev.starts_at is not None and ev.time_known:
        local_dt = ev.starts_at.replace(tzinfo=timezone.utc).astimezone(z)
    late_hours = (cfg().get("late_after_hours") or {}).get(ev.kind, 24)
    due = (ev.starts_at or datetime.combine(ev.date, time(23, 59))) + timedelta(hours=late_hours)
    pending = ev.kind in EXPECTS_ACTUAL and ev.actual is None and now > due and not (ev.data or {}).get("first_seen")
    surprise = None
    if ev.actual is not None and ev.consensus is not None:
        surprise = ev.actual - ev.consensus
    return {
        "id": ev.id, "uid": ev.uid, "kind": ev.kind, "kind_label": KINDS.get(ev.kind, ev.kind), "title": ev.title,
        "date": ev.date.isoformat(), "time_known": ev.time_known,
        "starts_at": iso(ev.starts_at),
        "local_date": local_dt.date().isoformat() if local_dt else ev.date.isoformat(),
        "local_time": local_dt.strftime("%H:%M") if local_dt else None,
        "display_timezone": str(z.key), "source_timezone": ev.timezone,
        "session": (ev.data or {}).get("session"),
        "instrument_id": ev.instrument_id, "country": ev.country,
        "consensus": ev.consensus, "actual": ev.actual, "previous": ev.previous, "unit": ev.unit,
        "surprise": surprise,
        "relevance": ev.relevance, "relevance_reason": ev.relevance_reason,
        "provider": ev.provider, "received_at": iso(ev.received_at), "late": ev.late,
        "late_reason": (ev.data or {}).get("late_reason"), "pending": pending,
        "source_url": (ev.data or {}).get("source_url"),
        "data": ev.data or {},
    }


def query(db: Session, *, start: date, end: date, kinds: list[str] | None = None, country: str | None = None,
          instrument_id: int | None = None, min_relevance: int = 1, tz_name: str = "Europe/Berlin",
          limit: int = 1000) -> list[dict]:
    q = select(Event).where(Event.date >= start - timedelta(days=1), Event.date <= end + timedelta(days=1),
                            Event.relevance >= min_relevance)
    if kinds:
        q = q.where(Event.kind.in_(kinds))
    if country:
        q = q.where(Event.country == country)
    if instrument_id:
        q = q.where(Event.instrument_id == instrument_id)
    rows = list(db.scalars(q.order_by(Event.date, Event.starts_at).limit(limit * 2)))
    out = [view(e, tz_name) for e in rows]
    out = [e for e in out if start.isoformat() <= e["local_date"] <= end.isoformat()]
    out.sort(key=lambda e: (e["local_date"], e["local_time"] or "99:99", -e["relevance"], e["title"]))
    insts = {i.id: i for i in db.scalars(select(Instrument).where(
        Instrument.id.in_({e["instrument_id"] for e in out if e["instrument_id"]})))} if out else {}
    for e in out:
        i = insts.get(e["instrument_id"])
        e["instrument"] = {"id": i.id, "ticker": i.ticker, "name": i.name} if i else None
    return out[:limit]


def upcoming(db: Session, instrument_id: int | None = None, days: int = 14, tz_name: str | None = None) -> list[dict]:
    """Vertrag (CONTRACTS §5): kommende Termine (heute bis +days)."""
    today = utcnow().date()
    return query(db, start=today, end=today + timedelta(days=days), instrument_id=instrument_id,
                 tz_name=tz_name or cfg().get("timezone", "Europe/Berlin"))
