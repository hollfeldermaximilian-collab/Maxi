"""Berichtsjobs (F-MACRO). Zeitpläne in Europe/Berlin; jeder Bericht genau einmal je Periode (idem_key)."""
from __future__ import annotations

from ..jobs import Cron, JobContext, OnEvent, job
from . import builder

SCHEDULES = {
    "morgen": "15 7 * * 1-5",      # vor Börsenöffnung Xetra
    "mittag": "0 13 * * 1-5",
    "schluss": "15 22 * * 1-5",    # nach US-Schluss
    "woche": "0 9 * * 6",
    "monat": "0 9 1 * *",
    "quartal": "0 9 1 1,4,7,10 *",
    "portfolio": "30 22 * * 5",
}


def _run(ctx: JobContext, kind: str, payload: dict) -> dict:
    enabled = (builder._rcfg().get("enabled") or {}).get(kind, True)
    if not enabled and not payload.get("manual"):
        return {"status": "deaktiviert", "kind": kind}
    from datetime import date
    on = date.fromisoformat(payload["date"]) if payload.get("date") else None
    ctx.heartbeat()
    rep, created = builder.generate(ctx.db, kind, on=on, with_narrative=payload.get("narrative"))
    ctx.log("bericht", kind=kind, report_id=rep.id, created=created)
    return {"status": "erstellt" if created else "vorhanden", "report_id": rep.id, "idem_key": rep.idem_key,
            "narrative": (rep.narrative_meta or {}).get("status")}


def _make(kind: str, expr: str):
    @job(f"reports.{kind}", queue="analysis", schedule=Cron(expr, tz="Europe/Berlin"), timeout=600, max_attempts=2,
         description=f"{builder.KINDS[kind]} erzeugen")
    def _fn(ctx: JobContext, payload: dict) -> dict:
        return _run(ctx, kind, payload or {})
    _fn.__name__ = f"report_{kind}"
    return _fn


for _k, _e in SCHEDULES.items():
    globals()[f"report_{_k}"] = _make(_k, _e)


@job("reports.generate", queue="analysis", schedule=OnEvent("Bericht auf Anforderung (API)"), timeout=600,
     max_attempts=2, description="Bericht auf Anforderung erzeugen")
def generate(ctx: JobContext, payload: dict) -> dict:
    kind = (payload or {}).get("kind")
    if kind not in builder.KINDS:
        return {"status": "fehler", "reason": f"unbekannte Berichtsart {kind!r}"}
    return _run(ctx, kind, (payload or {}) | {"manual": True})
