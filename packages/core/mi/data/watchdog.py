"""Veraltet-Wächter: erkennt, wenn Kurse während der Handelszeit nicht mehr nachkommen (malinpaulainvestieren online).

Ziel: Die Seite zeigt nie stundenlang (oder tagelang) alte Kurse als aktuell. Der Job
`data.staleness_watch` läuft jede Minute im Worker und prüft je Handelsplatz-Gruppe:

* Markt offen (und seit mindestens der Schwelle geöffnet): Ist der frischeste Kurs der Gruppe
  jünger als `Verzögerung lt. Entitlement + Schwelle` (Standard 10 min)? Sonst „veraltet“.
* Markt geschlossen: Liegt der Schlusskurs der letzten Sitzung vor? (Kurszeit nicht vor
  Sitzungsende − 30 min − Verzögerung). 3 h nach Börsenschluss ohne Schlusskurs → „schluss_fehlt“.
  Ebenso Tageskerzen: 6 h nach Schluss muss die Kerze der letzten Sitzung vorhanden sein.

Ergebnis wird in `app_settings["data_health"]` gespeichert. Bei einer Änderung geht ein
System-Ereignis `{"type": "daten_status", "audience": "public"}` an alle Browser (Hinweisbanner),
und für neu gestörte Gruppen ein Datenalarm an Eigentümer/Admin (Dedupe je Gruppe).

Läuft der Wächter selbst nicht (Worker aus), meldet `public_status` nach 5 min „waechter_aus“ –
die Oberfläche altert Zeitstempel zusätzlich selbst (siehe Frontend `effectiveFreshness`).
Es werden nie Werte erzeugt oder korrigiert – nur festgestellt und angezeigt.
"""
from __future__ import annotations

import logging
from collections import defaultdict
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import bus
from ..models import AppSetting, Bar, Instrument, Quote
from ..util import utcnow
from .calendar import CALENDAR_ALIASES, _cal, market_state

log = logging.getLogger(__name__)

KEY = "data_health"
STALE_AFTER = timedelta(minutes=10)  # zusätzlich zur Verzögerung lt. Entitlement
CLOSE_GRACE = timedelta(hours=3)  # so lange nach Börsenschluss darf der Schlusskurs fehlen
DAILY_BAR_GRACE = timedelta(hours=6)
WATCHER_MAX_AGE = timedelta(minutes=5)  # älterer Zustand = Wächter läuft nicht
DEMO_GROUP = "DEMO"

GROUP_LABELS = {
    "XETR": "Xetra", "XFRA": "Frankfurt", "XNYS": "NYSE", "XNAS": "Nasdaq", "ARCX": "NYSE Arca", "BATS": "Cboe",
    "XLON": "London", "XPAR": "Paris", "XAMS": "Amsterdam", "XBRU": "Brüssel", "XMIL": "Mailand", "XMAD": "Madrid",
    "XSWX": "SIX Zürich", "XTKS": "Tokio", "XHKG": "Hongkong", "XSHG": "Shanghai", "XBOM": "Mumbai",
    "XASX": "Sydney", "XTSE": "Toronto", "FX": "Devisen", "CRYPTO": "Krypto", DEMO_GROUP: "Demo-Daten",
}

STATUS_TEXT = {
    "ok": "Alle Kurse kommen planmäßig.",
    "gestoert": "Bei einigen Märkten kommen derzeit keine aktuellen Kurse an – betroffene Werte sind als veraltet markiert.",
    "keine_daten": "Es ist noch keine Datenquelle angebunden – es werden keine Kurse angezeigt.",
    "waechter_aus": "Die Datenprüfung läuft gerade nicht – Kurse können veraltet sein. Zeitstempel beachten.",
    "unbekannt": "Datenstatus wird ermittelt …",
}


def _iso(dt: datetime | None) -> str | None:
    return dt.isoformat() + "Z" if dt else None


def group_of(inst: Instrument, q: Quote) -> str | None:
    if q.license == "demo":
        return DEMO_GROUP
    if inst.asset_class == "crypto":
        return "CRYPTO"
    if inst.asset_class == "fx":
        return "FX"
    mic = (inst.mic or "").upper()
    return mic if mic in CALENDAR_ALIASES else None  # ohne Börsenkalender keine sichere Aussage


def _session_open(mic: str, session_date: str | None) -> datetime | None:
    """Öffnungszeit (naive UTC) der Sitzung `session_date` – None bei FX/Krypto/unbekannt."""
    name = CALENDAR_ALIASES.get(mic)
    if not name or not session_date:
        return None
    try:
        import pandas as pd

        o = _cal(name).session_open(pd.Timestamp(session_date))
        return o.tz_convert("UTC").tz_localize(None).to_pydatetime() if o.tzinfo else o.to_pydatetime()
    except Exception:  # noqa: BLE001 – außerhalb des Kalenderbereichs
        return None


def evaluate(db: Session, now: datetime | None = None) -> dict:
    """Bewertet alle Gruppen (reine Lesung, ohne Speichern). Zeit `now` naive UTC (für Tests einfrierbar)."""
    now = now or utcnow()
    rows = db.execute(select(Instrument, Quote).join(Quote, Quote.instrument_id == Instrument.id)
                      .where(Instrument.active.is_(True), Quote.provider.is_not(None),
                             Quote.event_time.is_not(None))).all()
    groups: dict[str, list[tuple[Instrument, Quote]]] = defaultdict(list)
    for inst, q in rows:
        g = group_of(inst, q)
        if g:
            groups[g].append((inst, q))
    out: list[dict] = []
    for g, items in sorted(groups.items()):
        out.append(_evaluate_group(db, g, items, now))
    if not out:
        overall = "keine_daten"
    elif any(r["status"] in ("veraltet", "schluss_fehlt", "kerzen_fehlen") for r in out):
        overall = "gestoert"
    else:
        overall = "ok"
    return {"status": overall, "checked_at": _iso(now), "groups": out}


def _evaluate_group(db: Session, g: str, items: list[tuple[Instrument, Quote]], now: datetime) -> dict:
    delays = [q.delay_minutes for _, q in items if q.delay_minutes is not None]
    delay = timedelta(minutes=min(delays) if delays else 0)
    threshold = delay + STALE_AFTER
    freshest = max(q.event_time for _, q in items)
    age = now - freshest
    res = {"group": g, "label": GROUP_LABELS.get(g, g), "instruments": len(items), "freshest": _iso(freshest),
           "age_seconds": int(age.total_seconds()), "threshold_seconds": int(threshold.total_seconds()),
           "market": None, "status": "ok", "stale": [], "stale_count": 0}
    if g == DEMO_GROUP:
        res["market"] = "always"
        stale = [(i, q) for i, q in items if now - q.event_time > threshold]
        if age > threshold:
            res["status"] = "veraltet"
        res["stale_count"] = len(stale)
        res["stale"] = sorted(i.ticker for i, _ in stale)[:25]
        return res
    ms = market_state(g, now)
    res["market"] = ms.state
    if ms.is_open:
        opened = _session_open(g, ms.session_date) if g not in ("FX", "CRYPTO") else None
        if g == "FX" and ms.session_date:  # 24/5: Wochenstart So 22:00 UTC
            wd = now.weekday()
            if wd == 6:
                opened = now.replace(hour=22, minute=0, second=0, microsecond=0)
        warmup = opened is not None and now - opened < threshold
        stale = [(i, q) for i, q in items if now - q.event_time > threshold]
        res["stale_count"] = len(stale)
        res["stale"] = sorted(i.ticker for i, _ in stale)[:25]
        if not warmup and age > threshold:
            res["status"] = "veraltet"
        return res
    # geschlossen: Schlusskurs und Tageskerze der letzten Sitzung vorhanden?
    last_close = ms.last_close_utc
    if last_close is None:
        return res
    since_close = now - last_close
    need_from = last_close - timedelta(minutes=30) - delay
    missing = [(i, q) for i, q in items if q.event_time < need_from]
    res["stale_count"] = len(missing)
    res["stale"] = sorted(i.ticker for i, _ in missing)[:25]
    if since_close > CLOSE_GRACE and freshest < need_from:
        res["status"] = "schluss_fehlt"
        return res
    if since_close > DAILY_BAR_GRACE and ms.session_date:
        ids = [i.id for i, _ in items]
        latest_bar = db.scalar(select(func.max(Bar.ts)).where(Bar.instrument_id.in_(ids), Bar.interval == "1d"))
        if latest_bar is not None and latest_bar.date().isoformat() < ms.session_date:
            res["status"] = "kerzen_fehlen"
            res["latest_daily_bar"] = latest_bar.date().isoformat()
    return res


def public_view(state: dict | None, now: datetime | None = None) -> dict:
    """Öffentliche Sicht (ohne Instrumentlisten). Erkennt einen stehengebliebenen Wächter."""
    now = now or utcnow()
    if not state or not state.get("checked_at"):
        status = "unbekannt"
        return {"status": status, "message": STATUS_TEXT[status], "checked_at": None, "groups": []}
    try:
        checked = datetime.fromisoformat(str(state["checked_at"]).rstrip("Z"))
    except ValueError:
        checked = None
    status = state.get("status") or "unbekannt"
    if checked is None or now - checked > WATCHER_MAX_AGE:
        status = "waechter_aus"
    groups = [{k: g.get(k) for k in ("group", "label", "status", "market", "freshest", "age_seconds")}
              for g in state.get("groups") or []]
    return {"status": status, "message": STATUS_TEXT.get(status, ""), "checked_at": state.get("checked_at"),
            "affected": [g["label"] for g in groups if g["status"] != "ok"], "groups": groups}


def load(db: Session) -> dict | None:
    row = db.get(AppSetting, KEY)
    return row.value if row is not None and isinstance(row.value, dict) else None


def public_status(db: Session, now: datetime | None = None) -> dict:
    return public_view(load(db), now)


def _signature(state: dict) -> tuple:
    return (state.get("status"), tuple(sorted((g["group"], g["status"]) for g in state.get("groups") or [])))


def run(db: Session, now: datetime | None = None) -> dict:
    """Bewerten, speichern, bei Änderung verteilen und alarmieren. Gibt den neuen Zustand zurück."""
    now = now or utcnow()
    prev = load(db)
    state = evaluate(db, now)
    row = db.get(AppSetting, KEY)
    if row is None:
        db.add(AppSetting(key=KEY, value=state))
    else:
        row.value = state
    changed = prev is None or _signature(prev) != _signature(state)
    state["changed"] = changed
    if changed:
        bus.publish(db, "system", {"type": "daten_status", "audience": "public", **public_view(state, now)})
        prev_bad = {g["group"] for g in (prev or {}).get("groups") or [] if g.get("status") != "ok"}
        for g in state["groups"]:
            if g["status"] != "ok" and g["group"] not in prev_bad:
                _alert(db, g)
    db.flush()
    return state


def _alert(db: Session, g: dict) -> None:
    try:
        from ..alerts.notify import raise_alert
    except ImportError:  # pragma: no cover
        return
    what = {"veraltet": "keine aktuellen Kurse während der Handelszeit",
            "schluss_fehlt": "Schlusskurs der letzten Sitzung fehlt",
            "kerzen_fehlen": "Tageskerze der letzten Sitzung fehlt"}.get(g["status"], g["status"])
    mins = (g.get("age_seconds") or 0) // 60
    try:
        raise_alert(db, category="daten", kind="veraltet", priority="hoch",
                    title=f"Daten veraltet: {g['label']}",
                    message=(f"{g['label']}: {what}. Frischester Kurs vor {mins} min "
                             f"({g['stale_count']} von {g['instruments']} Instrumenten betroffen)."),
                    dedupe_key=f"stale:{g['group']}:{g['status']}", cooldown_minutes=120,
                    data={"group": g["group"], "status": g["status"], "stale": g.get("stale", [])[:25]})
    except Exception:  # noqa: BLE001 – Alarm ist optional, der Status selbst ist gespeichert
        log.exception("Datenalarm konnte nicht erzeugt werden")
