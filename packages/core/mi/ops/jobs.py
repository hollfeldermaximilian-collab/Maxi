"""Wartungsjobs (F-OPS): Stream-Bereinigung, Job-Aufräumen, Aufbewahrungsfristen."""
from __future__ import annotations

from datetime import timedelta

from sqlalchemy import delete

from .. import bus
from ..jobs import Cron, Every, JobContext, job
from ..models import ApiUsage, AuditEvent, ErrorLog, Job, utcnow
from . import config


@job("ops.prune_stream", queue="default", schedule=Every(seconds=300), timeout=120, max_attempts=3,
     description="Löscht Stream-Ereignisse außerhalb der Aufbewahrung (6 h)")
def prune_stream(ctx: JobContext, payload: dict) -> dict:
    return {"deleted": bus.prune(ctx.db)}


@job("ops.cleanup_jobs", queue="default", schedule=Every(seconds=3600), timeout=300, max_attempts=3,
     description="Entfernt alte erledigte/fehlgeschlagene Jobs gemäß Aufbewahrung")
def cleanup_jobs(ctx: JobContext, payload: dict) -> dict:
    r = config.get()["retention"]
    now = utcnow()
    done = ctx.db.execute(delete(Job).where(Job.status == "done",
                                            Job.finished_at < now - timedelta(days=int(r["jobs_done_days"]))))
    failed = ctx.db.execute(delete(Job).where(Job.status.in_(["dead", "failed"]),
                                              Job.finished_at < now - timedelta(days=int(r["jobs_failed_days"]))))
    return {"done_deleted": done.rowcount or 0, "failed_deleted": failed.rowcount or 0}


@job("ops.retention", queue="default", schedule=Cron("17 3 * * *", tz="Europe/Berlin"), timeout=600, max_attempts=3,
     description="Aufbewahrungsfristen: Fehlerlogs, Audit-Protokoll, Nutzungsstatistik")
def retention(ctx: JobContext, payload: dict) -> dict:
    r = config.get()["retention"]
    now = utcnow()
    errs = ctx.db.execute(delete(ErrorLog).where(ErrorLog.ts < now - timedelta(days=int(r["error_logs_days"]))))
    audit = ctx.db.execute(delete(AuditEvent).where(AuditEvent.ts < now - timedelta(days=int(r["audit_days"]))))
    usage = ctx.db.execute(delete(ApiUsage).where(ApiUsage.day < (now - timedelta(days=int(r["api_usage_days"]))).date()))
    return {"error_logs": errs.rowcount or 0, "audit_events": audit.rowcount or 0, "api_usage": usage.rowcount or 0}
