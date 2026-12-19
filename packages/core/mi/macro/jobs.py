"""Jobs des Bereichs Makro/Kalender/Institutionelle (F-MACRO).

* `macro.ingest`         – Makroserien (FRED, EZB, optional Bundesbank) inkl. Vintages
* `macro.ingest_pending` – neue oder gescheiterte Serien alle 30 Minuten nachholen
* `macro.release_watch`  – nach fälligen Makroterminen zusätzliche Abrufe anstoßen
* `macro.regime`         – Marktregime-Momentaufnahme
* `macro.sentiment`      – Stimmungsradar-Momentaufnahme (Eigenbau-Index)
* `macro.calendar`       – Termine (Finnhub/FMP) und Kapitalmaßnahmen synchronisieren
* `macro.institutional`  – 13F-Bestände (SEC) und Insidergeschäfte
"""
from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select

from ..jobs import Cron, Every, JobContext, enqueue, job
from ..models import Event, utcnow
from . import events, ingest, institutional, regime, sentiment
from .settings import cfg


@job("macro.ingest", queue="io", schedule=Every(seconds=21600, setting="macro"), timeout=900, max_attempts=3,
     cost_category="daten", description="Makroserien abrufen (Vintages, Revisionen bleiben erhalten)")
def macro_ingest(ctx: JobContext, payload: dict) -> dict:
    res = ingest.ingest(ctx.db, (payload or {}).get("series_ids"), heartbeat=ctx.heartbeat)
    if res.get("new_observations"):
        enqueue(ctx.db, "macro.regime", {"reason": "ingest"},
                idem_key=f"macro.regime@ingest:{utcnow().strftime('%Y-%m-%dT%H')}")
    return res


@job("macro.ingest_pending", queue="io", schedule=Every(seconds=1800), timeout=600, max_attempts=1,
     cost_category="daten", description="Neue oder zuletzt gescheiterte Makroserien nachholen")
def macro_ingest_pending(ctx: JobContext, payload: dict) -> dict:
    res = ingest.ingest_pending(ctx.db, limit=int((payload or {}).get("limit") or 15), heartbeat=ctx.heartbeat)
    if res.get("new_observations"):
        enqueue(ctx.db, "macro.regime", {"reason": "nachgeholt"},
                idem_key=f"macro.regime@ingest:{utcnow().strftime('%Y-%m-%dT%H')}")
    return res


@job("macro.release_watch", queue="io", schedule=Every(seconds=900), timeout=120, max_attempts=2,
     description="Fällige Makroveröffentlichungen nachladen")
def release_watch(ctx: JobContext, payload: dict) -> dict:
    now = utcnow()
    due = list(ctx.db.scalars(select(Event).where(
        Event.kind.in_(["inflation", "labor", "central_bank", "macro"]), Event.actual.is_(None),
        Event.starts_at.is_not(None), Event.starts_at <= now, Event.starts_at >= now - timedelta(hours=6))))
    if not due:
        return {"due": 0}
    job_row = enqueue(ctx.db, "macro.ingest", {"reason": "release"},
                      idem_key=f"macro.ingest@release:{now.strftime('%Y-%m-%dT%H')}")
    return {"due": len(due), "job_id": getattr(job_row, "id", None)}


@job("macro.regime", queue="analysis", schedule=Every(seconds=3600), timeout=300, max_attempts=2,
     description="Marktregime (regelbasiert) berechnen und speichern")
def macro_regime(ctx: JobContext, payload: dict) -> dict:
    snap = regime.snapshot(ctx.db, max_age=timedelta(minutes=50))
    return {"snapshot_id": snap.id, "regime": snap.label, "coverage": snap.coverage}


@job("macro.sentiment", queue="analysis", schedule=Every(seconds=900, setting="market_analysis"), timeout=300,
     max_attempts=2, description="Stimmungsradar (Eigenbau-Angst-Gier-Index) berechnen")
def macro_sentiment(ctx: JobContext, payload: dict) -> dict:
    snap = sentiment.snapshot(ctx.db)
    return {"snapshot_id": snap.id, "value": snap.value, "label": snap.label}


@job("macro.calendar", queue="io", schedule=Every(seconds=21600, setting="calendar"), timeout=600, max_attempts=3,
     cost_category="daten", description="Termine (Quartalszahlen, Dividenden, Splits, IPOs, Makro) synchronisieren")
def macro_calendar(ctx: JobContext, payload: dict) -> dict:
    days = int(cfg().get("calendar_days_ahead") or 30)
    today = utcnow().date()
    return events.sync(ctx.db, today - timedelta(days=3), today + timedelta(days=days))


@job("macro.institutional", queue="io", schedule=Cron("0 6 * * *", tz="Europe/Berlin"), timeout=900,
     max_attempts=2, cost_category="daten", description="13F-Bestände und Insidergeschäfte abrufen")
def macro_institutional(ctx: JobContext, payload: dict) -> dict:
    return institutional.sync(ctx.db)
