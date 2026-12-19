"""Betriebsmetriken (Kap. 17): Datenalter, Queue-Lag, Fehlerquote, Kosten, Latenz.

`collect(db)` liefert ein JSON-sicheres Dict (Admin-Oberfläche, /v1/system/metrics);
`prometheus(data)` rendert dasselbe im Prometheus-Textformat.
"""
from __future__ import annotations

import statistics
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..data import freshness
from ..data.calendar import calendar_mic_for
from ..models import ApiUsage, ErrorLog, Instrument, Job, Quote, utcnow
from ..models_ops import WorkerHeartbeat


def _iso(dt: datetime | None) -> str | None:
    return dt.isoformat() + "Z" if dt else None


def data_age(db: Session, now: datetime | None = None) -> dict:
    now = now or utcnow()
    rows = db.execute(
        select(Instrument.asset_class, Instrument.mic, Quote.event_time, Quote.received_at, Quote.provider,
               Quote.license, Quote.delay_minutes)
        .join(Quote, Quote.instrument_id == Instrument.id)
        .where(Instrument.active.is_(True))
    ).all()
    total_active = db.scalar(select(func.count()).select_from(Instrument).where(Instrument.active.is_(True))) or 0
    by_class: dict[str, dict] = {}
    by_provider: dict[str, dict] = {}
    for ac, mic, ev, rec, prov, lic, delay in rows:
        m = calendar_mic_for(ac, mic)
        fr = freshness.assess(event_time=ev, received_at=rec, provider=prov, license=lic, delay_minutes=delay,
                              mic=m, now=now)
        b = by_class.setdefault(ac, {"count": 0, "ages": [], "status": {}})
        b["count"] += 1
        b["status"][fr["status"]] = b["status"].get(fr["status"], 0) + 1
        if ev is not None:
            b["ages"].append((now - ev).total_seconds())
        if prov:
            p = by_provider.setdefault(prov, {"count": 0, "last_received_at": None})
            p["count"] += 1
            if rec and (p["last_received_at"] is None or rec > p["last_received_at"]):
                p["last_received_at"] = rec
    out_class = {}
    for ac, b in by_class.items():
        ages = b.pop("ages")
        out_class[ac] = {
            **b,
            "median_age_seconds": int(statistics.median(ages)) if ages else None,
            "max_age_seconds": int(max(ages)) if ages else None,
        }
    return {
        "instruments_active": int(total_active),
        "instruments_with_quote": len(rows),
        "instruments_without_source": int(total_active) - len(rows),
        "by_asset_class": out_class,
        "by_provider": {k: {"count": v["count"], "last_received_at": _iso(v["last_received_at"]),
                            "age_seconds": int((now - v["last_received_at"]).total_seconds())
                            if v["last_received_at"] else None}
                        for k, v in by_provider.items()},
    }


def queue_stats(db: Session, now: datetime | None = None) -> dict:
    now = now or utcnow()
    counts: dict[str, dict[str, int]] = {}
    for queue, status, n in db.execute(select(Job.queue, Job.status, func.count()).group_by(Job.queue, Job.status)):
        counts.setdefault(queue, {})[status] = int(n)
    lag: dict[str, int | None] = {}
    for queue, oldest in db.execute(
        select(Job.queue, func.min(Job.run_after)).where(Job.status == "queued", Job.run_after <= now).group_by(Job.queue)
    ):
        lag[queue] = int((now - oldest).total_seconds()) if oldest else 0
    oldest_running = db.scalar(select(func.min(Job.started_at)).where(Job.status == "running"))
    return {
        "by_queue": {q: {"counts": c, "lag_seconds": lag.get(q, 0)} for q, c in counts.items()},
        "queued_due": int(db.scalar(select(func.count()).select_from(Job)
                                    .where(Job.status == "queued", Job.run_after <= now)) or 0),
        "running": int(db.scalar(select(func.count()).select_from(Job).where(Job.status == "running")) or 0),
        "dead": int(db.scalar(select(func.count()).select_from(Job).where(Job.status == "dead")) or 0),
        "max_lag_seconds": max(lag.values()) if lag else 0,
        "oldest_running_seconds": int((now - oldest_running).total_seconds()) if oldest_running else None,
    }


def job_stats(db: Session, now: datetime | None = None, hours: int = 24) -> dict:
    now = now or utcnow()
    since = now - timedelta(hours=hours)
    rows = db.execute(
        select(Job.name, Job.status, Job.duration_ms, Job.attempts)
        .where(Job.finished_at >= since)
    ).all()
    retries = db.execute(
        select(Job.name, func.count()).where(Job.status == "queued", Job.attempts > 0, Job.created_at >= since)
        .group_by(Job.name)
    ).all()
    per: dict[str, dict] = {}
    for name, status, dur, attempts in rows:
        b = per.setdefault(name, {"done": 0, "dead": 0, "failed": 0, "durations": [], "retried": 0})
        b[status] = b.get(status, 0) + 1
        if dur is not None:
            b["durations"].append(dur)
        if attempts and attempts > 1:
            b["retried"] += 1
    for name, n in retries:
        per.setdefault(name, {"done": 0, "dead": 0, "failed": 0, "durations": [], "retried": 0})["retrying"] = int(n)
    out = {}
    tot_ok = tot_err = 0
    for name, b in per.items():
        d = sorted(b.pop("durations"))
        ok, err = b.get("done", 0), b.get("dead", 0) + b.get("failed", 0)
        tot_ok, tot_err = tot_ok + ok, tot_err + err
        out[name] = {
            **b,
            "error_rate": round(err / (ok + err), 4) if ok + err else 0.0,
            "p50_ms": d[len(d) // 2] if d else None,
            "p95_ms": d[min(len(d) - 1, int(len(d) * 0.95))] if d else None,
        }
    return {"window_hours": hours, "by_job": out,
            "error_rate": round(tot_err / (tot_ok + tot_err), 4) if tot_ok + tot_err else 0.0}


def provider_usage(db: Session, now: datetime | None = None) -> dict:
    now = now or utcnow()
    today = now.date()
    out = {}
    for row in db.scalars(select(ApiUsage).where(ApiUsage.day == today)):
        out[row.provider] = {
            "calls": row.calls, "errors": row.errors, "rate_limited": row.rate_limited,
            "error_rate": round(row.errors / row.calls, 4) if row.calls else 0.0,
            "est_cost_usd": round(row.est_cost or 0.0, 4),
            "avg_latency_ms": int((row.latency_ms_sum or 0) / row.calls) if row.calls else None,
            "last_call_at": _iso(row.last_call_at), "last_error": row.last_error,
        }
    return out


def workers(db: Session, now: datetime | None = None) -> list[dict]:
    now = now or utcnow()
    rows = db.scalars(select(WorkerHeartbeat).where(WorkerHeartbeat.last_seen_at >= now - timedelta(days=1))
                      .order_by(WorkerHeartbeat.last_seen_at.desc()))
    return [{
        "worker_id": w.worker_id, "hostname": w.hostname, "pid": w.pid, "started_at": _iso(w.started_at),
        "last_seen_at": _iso(w.last_seen_at), "age_seconds": int((now - w.last_seen_at).total_seconds()),
        "queues": w.queues, "running": w.running, "scheduler": w.scheduler, "version": w.version,
        "stopped_at": _iso(w.stopped_at),
        "alive": w.stopped_at is None and (now - w.last_seen_at).total_seconds() < 90,
        "modules": (w.info or {}).get("modules", {}),
    } for w in rows]


def worker_heartbeat_age(db: Session, now: datetime | None = None) -> int | None:
    now = now or utcnow()
    last = db.scalar(select(func.max(WorkerHeartbeat.last_seen_at)).where(WorkerHeartbeat.stopped_at.is_(None)))
    return int((now - last).total_seconds()) if last else None


def collect(db: Session, now: datetime | None = None) -> dict:
    from ..platform import budget
    from .circuit import all_states

    now = now or utcnow()
    errors_24h = db.scalar(select(func.count()).select_from(ErrorLog).where(ErrorLog.ts >= now - timedelta(hours=24)))
    try:
        cost = budget.status(db)
    except Exception as exc:  # pragma: no cover - Budget-Einstellungen defekt
        cost = {"state": "unbekannt", "error": exc.__class__.__name__}
    return {
        "generated_at": _iso(now),
        "data_age": data_age(db, now),
        "queue": queue_stats(db, now),
        "jobs": job_stats(db, now),
        "providers": provider_usage(db, now),
        "budget": cost,
        "workers": workers(db, now),
        "worker_heartbeat_age_seconds": worker_heartbeat_age(db, now),
        "circuits": all_states(),
        "error_logs_24h": int(errors_24h or 0),
    }


def _label(v: str) -> str:
    return str(v).replace("\\", "\\\\").replace('"', '\\"').replace("\n", " ")


def prometheus(m: dict) -> str:
    lines: list[str] = []

    def metric(name: str, help_: str, typ: str, samples: list[tuple[dict, float | int | None]]) -> None:
        lines.append(f"# HELP {name} {help_}")
        lines.append(f"# TYPE {name} {typ}")
        for labels, value in samples:
            if value is None:
                continue
            lab = ",".join(f'{k}="{_label(v)}"' for k, v in labels.items())
            lines.append(f"{name}{{{lab}}} {value}" if lab else f"{name} {value}")

    da = m["data_age"]["by_asset_class"]
    metric("mi_data_age_max_seconds", "Maximales Datenalter je Anlageklasse", "gauge",
           [({"asset_class": k}, v["max_age_seconds"]) for k, v in da.items()])
    metric("mi_data_age_median_seconds", "Median-Datenalter je Anlageklasse", "gauge",
           [({"asset_class": k}, v["median_age_seconds"]) for k, v in da.items()])
    metric("mi_instruments_without_source", "Aktive Instrumente ohne Kursquelle", "gauge",
           [({}, m["data_age"]["instruments_without_source"])])
    q = m["queue"]
    metric("mi_queue_lag_seconds", "Wartezeit des ältesten fälligen Jobs je Queue", "gauge",
           [({"queue": k}, v["lag_seconds"]) for k, v in q["by_queue"].items()])
    metric("mi_jobs", "Jobs je Queue und Status", "gauge",
           [({"queue": k, "status": s}, n) for k, v in q["by_queue"].items() for s, n in v["counts"].items()])
    metric("mi_jobs_dead", "Jobs im Dead-Letter", "gauge", [({}, q["dead"])])
    metric("mi_job_error_rate", "Fehlerquote je Job (24 h)", "gauge",
           [({"job": k}, v["error_rate"]) for k, v in m["jobs"]["by_job"].items()])
    metric("mi_job_duration_p95_ms", "p95-Laufzeit je Job (24 h)", "gauge",
           [({"job": k}, v["p95_ms"]) for k, v in m["jobs"]["by_job"].items()])
    metric("mi_provider_calls_today", "Anbieteraufrufe heute", "gauge",
           [({"provider": k}, v["calls"]) for k, v in m["providers"].items()])
    metric("mi_provider_errors_today", "Anbieterfehler heute", "gauge",
           [({"provider": k}, v["errors"]) for k, v in m["providers"].items()])
    metric("mi_provider_latency_avg_ms", "Mittlere Anbieterlatenz heute", "gauge",
           [({"provider": k}, v["avg_latency_ms"]) for k, v in m["providers"].items()])
    metric("mi_cost_month_usd", "Kosten im laufenden Monat (USD)", "gauge",
           [({}, m["budget"].get("spent_usd"))])
    metric("mi_worker_heartbeat_age_seconds", "Alter des jüngsten Worker-Heartbeats", "gauge",
           [({}, m["worker_heartbeat_age_seconds"])])
    metric("mi_circuit_open", "Circuit Breaker offen (1) oder nicht (0)", "gauge",
           [({"provider": c["provider"]}, 1 if c["state"] == "open" else 0) for c in m["circuits"]])
    return "\n".join(lines) + "\n"
