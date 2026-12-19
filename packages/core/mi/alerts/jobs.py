"""Jobs des Bereichs Alerts (vom Worker importiert, siehe mi.jobs.JOB_MODULES)."""
from __future__ import annotations

from ..jobs import Cron, Every, JobContext, OnEvent, enqueue, job
from ..models import utcnow
from . import config as _config  # noqa: F401  (registriert Standardeinstellungen)
from . import delivery, early_warning, engine
from .watchlists import auto_analysis_targets


@job("alerts.evaluate", queue="default", schedule=Every(seconds=60, setting="alerts"), timeout=120, priority=3,
     description="Wertet alle aktiven Alarmregeln aus (Hysterese, Abkühlzeit, nur gültige Daten).")
def evaluate(ctx: JobContext, payload: dict) -> dict:
    return engine.evaluate_all(ctx.db)


@job("alerts.evaluate_instruments", queue="default", schedule=OnEvent("Kursaktualisierung einzelner Instrumente"),
     timeout=60, priority=2, description="Sofortauswertung der Regeln für geänderte Instrumente.")
def evaluate_instruments(ctx: JobContext, payload: dict) -> dict:
    ids = [int(i) for i in (payload or {}).get("instrument_ids", []) if str(i).isdigit()]
    if not ids:
        return {"rules": 0}
    return engine.evaluate_all(ctx.db, instrument_ids=ids)


@job("alerts.deliver", queue="io", schedule=Every(seconds=30), timeout=120, priority=2, max_attempts=3,
     description="Versendet fällige E-Mail- und Push-Zustellungen mit Wiederholung.")
def deliver(ctx: JobContext, payload: dict) -> dict:
    alert_id = (payload or {}).get("alert_id")
    return delivery.send_pending(ctx.db, alert_id=int(alert_id) if alert_id else None)


@job("alerts.early_warning", queue="analysis", schedule=Every(seconds=300), timeout=180, priority=3,
     description="Frühwarnsystem: Indexeinbruch, Volatilität, Breite, Renditen, Positionen, Datenveraltung, System.")
def early_warning_job(ctx: JobContext, payload: dict) -> dict:
    return early_warning.run(ctx.db)


@job("alerts.watchlist_analyses", queue="default", schedule=Cron("40 7 * * 1-5", tz="Europe/Berlin"), timeout=60,
     description="Reiht automatische KI-Analysen für Watchlist-Werte ein (vor Börsenstart).")
def watchlist_analyses(ctx: JobContext, payload: dict) -> dict:
    day = utcnow().strftime("%Y-%m-%d")
    ids = auto_analysis_targets(ctx.db)
    for iid in ids:
        enqueue(ctx.db, "ai.analyze_instrument", {"instrument_id": iid},
                idem_key=f"ai.analyze_instrument:{iid}:{day}:watchlist")
    return {"enqueued": len(ids)}
