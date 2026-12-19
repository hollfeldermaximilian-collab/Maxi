"""Systemrouter (F-OPS): Gesundheit, Metriken, Jobs, Zeitpläne, Worker, Circuit Breaker.

* GET /v1/system/health – ohne Anmeldung, nur Status (kein sensibler Inhalt).
* Alles andere angemeldet; Betriebsansichten (Jobs, Zeitpläne, Breaker) nur für Admins und nur lesend.
  Ändernde Betriebsaktionen laufen ausschließlich über `python -m mi_api.ops_cli`.
"""
from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse, PlainTextResponse
from mi import jobs as mjobs
from mi.db import get_db
from mi.models import Job, utcnow
from mi.models_ops import ScheduleState
from mi.ops import config as ops_config
from mi.ops import metrics as ops_metrics
from mi.ops import registry
from mi.ops.circuit import all_states
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from ..deps import current_user, require_admin
from ..errors import not_found
from ..pagination import Page

VERSION = "1.0.0"

router = APIRouter(prefix="/system", tags=["System"])


def _iso(dt: datetime | None) -> str | None:
    return dt.isoformat() + "Z" if dt else None


# --------------------------------------------------------------------------- Gesundheit (öffentlich)
@router.get("/health")
def health(db: Session = Depends(get_db)):
    """Minimaler Gesundheitsstatus für Docker/Monitoring – ohne Anmeldung, ohne Details."""
    db_ok = True
    hb_age = None
    try:
        db.execute(text("SELECT 1"))
        hb_age = ops_metrics.worker_heartbeat_age(db)
    except Exception:
        db_ok = False
    stale = float(ops_config.get()["health"]["worker_stale_seconds"]) if db_ok else 0
    worker_ok = hb_age is not None and hb_age <= stale
    status = "ok" if db_ok and worker_ok else "degraded"
    body = {"status": status, "db": "ok" if db_ok else "fehler", "worker_heartbeat_age": hb_age,
            "version": VERSION, "time": _iso(utcnow())}
    return JSONResponse(body, status_code=200 if db_ok else 503)


# --------------------------------------------------------------------------- Metriken
@router.get("/metrics", dependencies=[Depends(current_user)])
def metrics_json(db: Session = Depends(get_db)):
    return ops_metrics.collect(db)


@router.get("/metrics/prometheus", response_class=PlainTextResponse, dependencies=[Depends(current_user)])
def metrics_prometheus(db: Session = Depends(get_db)):
    return PlainTextResponse(ops_metrics.prometheus(ops_metrics.collect(db)),
                             media_type="text/plain; version=0.0.4; charset=utf-8")


@router.get("/workers", dependencies=[Depends(current_user)])
def list_workers(db: Session = Depends(get_db)):
    return {"items": ops_metrics.workers(db)}


# --------------------------------------------------------------------------- Jobs (Admin)
def _job_view(j: Job, full: bool = False) -> dict:
    d = {
        "id": j.id, "name": j.name, "queue": j.queue, "status": j.status, "priority": j.priority,
        "attempts": j.attempts, "max_attempts": j.max_attempts, "run_after": _iso(j.run_after),
        "created_at": _iso(j.created_at), "started_at": _iso(j.started_at), "finished_at": _iso(j.finished_at),
        "duration_ms": j.duration_ms, "locked_by": j.locked_by, "heartbeat_at": _iso(j.heartbeat_at),
        "idem_key": j.idem_key,
        "error": (j.last_error or "").strip().splitlines()[-1][:300] if j.last_error else None,
    }
    if full:
        d.update({"payload": j.payload, "result": j.result, "last_error": j.last_error})
    return d


@router.get("/jobs", dependencies=[Depends(require_admin)])
def list_jobs(status: str | None = None, name: str | None = None, queue: str | None = None,
              page: Page = Depends(), db: Session = Depends(get_db)):
    q = select(Job)
    cnt = select(func.count()).select_from(Job)
    for col, val in ((Job.status, status), (Job.name, name), (Job.queue, queue)):
        if val:
            q, cnt = q.where(col == val), cnt.where(col == val)
    rows = db.scalars(q.order_by(Job.id.desc()).offset(page.offset).limit(page.limit + 1)).all()
    return page.result([_job_view(j) for j in rows], total=int(db.scalar(cnt) or 0))


@router.get("/jobs/registry", dependencies=[Depends(require_admin)])
def job_registry():
    info = registry.load_job_modules()
    return {
        "modules": info,
        "items": [{"name": s.name, "queue": s.queue, "schedule": registry.describe(s), "timeout": s.timeout,
                   "max_attempts": s.max_attempts, "market_hours": s.market_hours, "provider": s.provider,
                   "cost_category": s.cost_category, "description": s.description}
                  for s in sorted(mjobs.REGISTRY.values(), key=lambda x: x.name)],
    }


@router.get("/jobs/{job_id}", dependencies=[Depends(require_admin)])
def get_job(job_id: int, db: Session = Depends(get_db)):
    j = db.get(Job, job_id)
    if j is None:
        raise not_found("Job")
    return _job_view(j, full=True)


# Ändernde Betriebsaktionen (wiederholen, starten, pausieren, Circuit zurücksetzen) gibt es nur über die
# Betriebs-CLI `python -m mi_api.ops_cli` – der Admin-Bereich der Website ist nur lesend.


# --------------------------------------------------------------------------- Zeitpläne
@router.get("/schedules", dependencies=[Depends(require_admin)])
def list_schedules(db: Session = Depends(get_db)):
    registry.load_job_modules()
    states = {s.name: s for s in db.scalars(select(ScheduleState))}
    now = utcnow()
    items = []
    for spec in sorted(mjobs.REGISTRY.values(), key=lambda s: s.name):
        if not isinstance(spec.schedule, (mjobs.Every, mjobs.Cron)):
            continue
        st = states.get(spec.name)
        nxt = st.next_run_at if st and st.next_run_at else None
        if nxt is None:
            try:
                if isinstance(spec.schedule, mjobs.Cron):
                    nxt = registry.next_cron_fire(spec, now)
                else:
                    secs = registry.interval_seconds(spec)
                    nxt = mjobs.next_slot(now, secs) if secs else None
            except Exception:
                nxt = None
        items.append({
            "name": spec.name, "queue": spec.queue, "schedule": registry.describe(spec),
            "market_hours": spec.market_hours, "paused": bool(st.paused) if st else False,
            "last_slot": _iso(st.last_slot) if st else None, "last_enqueued_at": _iso(st.last_enqueued_at) if st else None,
            "last_job_id": st.last_job_id if st else None, "last_skip_reason": st.last_skip_reason if st else None,
            "next_run_at": _iso(nxt),
        })
    return {"items": items}


# --------------------------------------------------------------------------- Circuit Breaker
@router.get("/circuits", dependencies=[Depends(current_user)])
def list_circuits():
    return {"items": all_states()}


# --------------------------------------------------------------------------- Dead-Letter (Kurzform)
@router.get("/dead-letter", dependencies=[Depends(require_admin)])
def dead_letter(limit: int = Query(100, ge=1, le=500), db: Session = Depends(get_db)):
    rows = db.scalars(select(Job).where(Job.status.in_(["dead", "failed"])).order_by(Job.id.desc()).limit(limit))
    return {"items": [_job_view(j) for j in rows]}
