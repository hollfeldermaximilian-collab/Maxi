"""Admin-Bereich (Kap. 18): Quellen, Schlüsselstatus, Quoten, Kosten, Worker, Datenbank, Logs,
Backups, Modelle, Analysequalität, Datenalter, Alarme, Intervalle, Audit.

Alle Routen verlangen die Rolle owner/admin. Geheimnisse werden nie ausgegeben.
"""
from __future__ import annotations

import json
import statistics
from datetime import timedelta
from pathlib import Path

from fastapi import APIRouter, Depends, Query
from mi import settings_store
from mi.config import get_settings
from mi.data import read
from mi.db import Base, get_engine
from mi.models import (
    Alert,
    AlertDelivery,
    Analysis,
    ApiUsage,
    AuditEvent,
    ErrorLog,
    Instrument,
    Job,
    ModelVersion,
    Quarantine,
    Quote,
    utcnow,
)
from mi.platform import budget
from mi.platform.policy import app_version, require_2fa
from mi.util import iso
from sqlalchemy import case, func, inspect, select, text
from sqlalchemy.orm import Session

from ..deps import get_db, require_admin
from ..pagination import Page

router = APIRouter(prefix="/admin", tags=["Admin"], dependencies=[Depends(require_admin)])

# Zuordnung Anbieter -> Geheimnisname (Schlüsselstatus)
PROVIDER_SECRETS = {
    "finnhub": "FINNHUB_API_KEY", "alphavantage": "ALPHAVANTAGE_API_KEY", "twelvedata": "TWELVEDATA_API_KEY",
    "fmp": "FMP_API_KEY", "polygon": "POLYGON_API_KEY", "fred": "FRED_API_KEY", "coingecko": "COINGECKO_API_KEY",
    "sec": "SEC_USER_AGENT", "anthropic": "ANTHROPIC_API_KEY", "youtube": "YOUTUBE_API_KEY",
    "reddit": "REDDIT_CLIENT_ID",
}
# Anbieter, die ohne Schlüssel arbeiten können (eingeschränkt)
KEY_OPTIONAL = {"coingecko", "fred", "ecb", "bundesbank", "rss", "yahoo_public", "podcast"}


# --------------------------------------------------------------------------- Bausteine
def sources(db: Session) -> list[dict]:
    providers = settings_store.get("providers") or {}
    secrets_ = settings_store.secret_status()
    month_start = utcnow().date().replace(day=1)
    today = utcnow().date()
    usage = {}
    for row in db.execute(select(ApiUsage.provider, func.sum(ApiUsage.calls), func.sum(ApiUsage.errors),
                                 func.sum(ApiUsage.rate_limited), func.sum(ApiUsage.est_cost),
                                 func.max(ApiUsage.last_call_at))
                          .where(ApiUsage.day >= month_start).group_by(ApiUsage.provider)):
        usage[row[0]] = {"calls_month": int(row[1] or 0), "errors_month": int(row[2] or 0),
                         "rate_limited_month": int(row[3] or 0), "cost_month_usd": round(float(row[4] or 0), 4),
                         "last_call_at": iso(row[5])}
    today_rows = {r.provider: r for r in db.scalars(select(ApiUsage).where(ApiUsage.day == today))}
    names = sorted(set(providers) | set(usage) | {"anthropic"})
    out = []
    for name in names:
        secret = PROVIDER_SECRETS.get(name)
        key_set = bool(secrets_.get(secret, {}).get("set")) if secret else None
        t = today_rows.get(name)
        enabled = bool(providers.get(name, True)) if name in providers else None
        if enabled is False:
            state = "deaktiviert"
        elif secret and not key_set and name not in KEY_OPTIONAL:
            state = "nicht_konfiguriert"
        elif t is not None and t.calls and t.errors and t.errors >= t.calls:
            state = "fehler"
        else:
            state = "bereit"
        out.append({
            "provider": name, "enabled": enabled, "state": state, "key_name": secret, "key_set": key_set,
            "key_required": bool(secret) and name not in KEY_OPTIONAL,
            "unofficial": name == "yahoo_public",
            "today": {"calls": t.calls, "errors": t.errors, "rate_limited": t.rate_limited,
                      "cost_usd": round(t.est_cost or 0, 4), "last_error": (t.last_error or "")[:300] or None}
            if t else None,
            "month": usage.get(name),
        })
    return out


def db_stats(db: Session) -> dict:
    eng = get_engine()
    existing = set(inspect(eng).get_table_names())
    tables = []
    for name, t in sorted(Base.metadata.tables.items()):
        n = None
        if name in existing:
            try:
                n = int(db.execute(select(func.count()).select_from(t)).scalar() or 0)
            except Exception:
                db.rollback()
        tables.append({"table": name, "rows": n})
    size = None
    try:
        if eng.dialect.name == "sqlite":
            pc = db.execute(text("PRAGMA page_count")).scalar() or 0
            ps = db.execute(text("PRAGMA page_size")).scalar() or 0
            size = int(pc) * int(ps)
        elif eng.dialect.name == "postgresql":
            size = int(db.execute(text("SELECT pg_database_size(current_database())")).scalar() or 0)
    except Exception:
        size = None
    missing = sorted(set(Base.metadata.tables) - existing)
    return {"dialect": eng.dialect.name, "size_bytes": size, "tables": tables, "missing_tables": missing,
            "timescale": _timescale(db) if eng.dialect.name == "postgresql" else False}


def _timescale(db: Session) -> bool:
    try:
        return bool(db.execute(text("SELECT 1 FROM pg_extension WHERE extname='timescaledb'")).scalar())
    except Exception:
        return False


def backup_status() -> dict:
    f = Path(get_settings().DATA_DIR) / "backups" / "last.json"
    if not f.exists():
        return {"status": "kein_backup",
                "message": "Kein Backup gefunden – Sicherung einrichten (siehe docs/BETRIEB.md)."}
    try:
        data = json.loads(f.read_text())
    except (OSError, ValueError):
        return {"status": "unlesbar", "message": "Backup-Statusdatei ist nicht lesbar."}
    allowed = {"finished_at", "started_at", "file", "size_bytes", "encrypted", "status", "duration_s",
               "restore_test_at", "restore_test_ok", "retention_days", "error", "sha256", "failed_at",
               "restore_test_file", "keep", "kind"}
    info = {k: v for k, v in data.items() if k in allowed}
    info.setdefault("status", "ok")
    return info


def jobs_overview(db: Session) -> dict:
    now = utcnow()
    counts = dict(db.execute(select(Job.status, func.count()).group_by(Job.status)).all())
    oldest_queued = db.scalar(select(func.min(Job.run_after)).where(Job.status == "queued", Job.run_after <= now))
    last_done = db.scalar(select(func.max(Job.finished_at)).where(Job.status == "done"))
    hb = db.scalar(select(func.max(Job.heartbeat_at)).where(Job.status == "running"))
    failed_24h = db.scalar(select(func.count()).select_from(Job).where(
        Job.status.in_(("failed", "dead")), Job.finished_at >= now - timedelta(hours=24))) or 0
    return {
        "counts": {k: int(v) for k, v in counts.items()},
        "queue_lag_seconds": int((now - oldest_queued).total_seconds()) if oldest_queued else 0,
        "last_finished_at": iso(last_done),
        "last_heartbeat_at": iso(hb),
        "failed_24h": int(failed_24h),
        "dead_letter": int(counts.get("dead", 0)),
    }


def data_age(db: Session) -> list[dict]:
    insts = {i.id: i for i in db.scalars(select(Instrument).where(Instrument.active.is_(True)))}
    qs = {q.instrument_id: q for q in db.scalars(select(Quote))}
    groups: dict[str, dict] = {}
    for iid, inst in insts.items():
        g = groups.setdefault(inst.asset_class, {"asset_class": inst.asset_class, "instruments": 0, "with_quote": 0,
                                                 "ages": [], "status": {}})
        g["instruments"] += 1
        q = qs.get(iid)
        view = read.quote_view(q, inst)
        st = view["freshness"]["status"]
        g["status"][st] = g["status"].get(st, 0) + 1
        if q is not None and q.event_time is not None:
            g["with_quote"] += 1
            age = view["freshness"]["age_seconds"]
            if age is not None:
                g["ages"].append(age)
    out = []
    for g in sorted(groups.values(), key=lambda x: x["asset_class"]):
        ages = g.pop("ages")
        g["age_seconds"] = {"min": min(ages), "median": int(statistics.median(ages)), "max": max(ages)} if ages else None
        out.append(g)
    return out


def analysis_quality(db: Session) -> dict:
    since = utcnow() - timedelta(days=7)
    by_status = dict(db.execute(select(Analysis.status, func.count()).where(Analysis.as_of >= since)
                                .group_by(Analysis.status)).all())
    blocked_expr = func.sum(case((Analysis.status == "blockiert", 1), else_=0))
    by_component = [
        {"component": c, "count": int(n), "blocked": int(b or 0), "cost_usd": round(float(cost or 0), 4),
         "avg_latency_ms": int(lat) if lat else None}
        for c, n, b, cost, lat in db.execute(
            select(Analysis.component, func.count(), blocked_expr, func.sum(Analysis.cost_usd),
                   func.avg(Analysis.latency_ms))
            .where(Analysis.as_of >= since).group_by(Analysis.component))
    ]
    blocked = [{"id": a.id, "component": a.component, "instrument_id": a.instrument_id, "as_of": iso(a.as_of),
                "reason": (a.blocked_reason or "")[:500], "model_version": a.model_version}
               for a in db.scalars(select(Analysis).where(Analysis.status == "blockiert")
                                   .order_by(Analysis.as_of.desc()).limit(20))]
    return {"window_days": 7, "by_status": {k: int(v) for k, v in by_status.items()},
            "by_component": by_component, "recent_blocked": blocked}


def alert_stats(db: Session) -> dict:
    now = utcnow()
    out: dict = {}
    for label, delta in (("24h", timedelta(hours=24)), ("7d", timedelta(days=7))):
        rows = db.execute(select(Alert.category, Alert.priority, func.count()).where(Alert.created_at >= now - delta)
                          .group_by(Alert.category, Alert.priority)).all()
        out[label] = [{"category": c, "priority": p, "count": int(n)} for c, p, n in rows]
    deliveries = db.execute(select(AlertDelivery.channel, AlertDelivery.status, func.count())
                            .group_by(AlertDelivery.channel, AlertDelivery.status)).all()
    out["deliveries"] = [{"channel": c, "status": s, "count": int(n)} for c, s, n in deliveries]
    out["unread"] = int(db.scalar(select(func.count()).select_from(Alert).where(Alert.read_at.is_(None))) or 0)
    return out


def model_versions(db: Session) -> list[dict]:
    return [{"id": m.id, "kind": m.kind, "version": m.version, "status": m.status, "created_at": iso(m.created_at),
             "note": m.note} for m in db.scalars(select(ModelVersion).order_by(ModelVersion.kind,
                                                                                ModelVersion.created_at.desc()))]


# --------------------------------------------------------------------------- Routen
@router.get("/overview")
def overview(db: Session = Depends(get_db)):
    now = utcnow()
    errors_24h = db.scalar(select(func.count()).select_from(ErrorLog).where(ErrorLog.ts >= now - timedelta(hours=24)))
    quarantine_open = db.scalar(select(func.count()).select_from(Quarantine).where(Quarantine.resolved_at.is_(None)))
    st = get_settings()
    return {
        "generated_at": iso(now),
        "app": {"version": app_version(), "env": st.APP_ENV, "demo_mode": st.DEMO_MODE,
                "require_2fa": require_2fa(), "broker_orders": st.ENABLE_BROKER_ORDERS,
                "worker_in_api": st.RUN_WORKER_IN_API},
        "sources": sources(db),
        "budget": budget.status(db),
        "jobs": jobs_overview(db),
        "backup": backup_status(),
        "errors_24h": int(errors_24h or 0),
        "quarantine_open": int(quarantine_open or 0),
        "data_age": data_age(db),
        "analysis_quality": analysis_quality(db),
        "alerts": alert_stats(db),
        "models": model_versions(db)[:50],
        "intervals": settings_store.get("intervals"),
    }


@router.get("/sources")
def get_sources(db: Session = Depends(get_db)):
    return {"items": sources(db)}


@router.get("/usage")
def usage(days: int = Query(30, ge=1, le=366), db: Session = Depends(get_db)):
    since = utcnow().date() - timedelta(days=days - 1)
    rows = db.scalars(select(ApiUsage).where(ApiUsage.day >= since).order_by(ApiUsage.day, ApiUsage.provider))
    return {"items": [{"provider": r.provider, "day": r.day.isoformat(), "calls": r.calls, "errors": r.errors,
                       "rate_limited": r.rate_limited, "cost_usd": round(r.est_cost or 0, 4),
                       "input_tokens": r.input_tokens, "output_tokens": r.output_tokens,
                       "avg_latency_ms": int((r.latency_ms_sum or 0) / r.calls) if r.calls else None}
                      for r in rows]}


@router.get("/budget")
def get_budget(db: Session = Depends(get_db)):
    return {"total": budget.status(db),
            "categories": {c: budget.status(db, c)["category"] for c in budget.CATEGORIES}}


@router.get("/db")
def get_db_stats(db: Session = Depends(get_db)):
    return db_stats(db)


@router.get("/backups")
def get_backups():
    return backup_status()


@router.get("/jobs")
def get_jobs(db: Session = Depends(get_db)):
    return jobs_overview(db)


@router.get("/logs")
def logs(page: Page = Depends(), level: str | None = None, source: str | None = None,
         db: Session = Depends(get_db)):
    q = select(ErrorLog)
    if level:
        q = q.where(ErrorLog.level == level)
    if source:
        q = q.where(ErrorLog.source == source)
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    rows = db.scalars(q.order_by(ErrorLog.ts.desc()).offset(page.offset).limit(page.limit + 1)).all()
    items = [{"id": r.id, "ts": iso(r.ts), "source": r.source, "level": r.level, "message": r.message[:2000],
              "detail": (r.detail or "")[:4000] or None} for r in rows]
    return page.result(items, total)


@router.get("/audit")
def audit_log(page: Page = Depends(), action: str | None = None, db: Session = Depends(get_db)):
    q = select(AuditEvent)
    if action:
        q = q.where(AuditEvent.action.like(f"{action}%"))
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    rows = db.scalars(q.order_by(AuditEvent.ts.desc()).offset(page.offset).limit(page.limit + 1)).all()
    items = [{"id": r.id, "ts": iso(r.ts), "user_id": r.user_id, "action": r.action, "target": r.target, "ip": r.ip,
              "details": r.details} for r in rows]
    return page.result(items, total)


@router.get("/models")
def get_models(db: Session = Depends(get_db)):
    return {"items": model_versions(db)}


@router.get("/analysis-quality")
def get_analysis_quality(db: Session = Depends(get_db)):
    return analysis_quality(db)


@router.get("/data-age")
def get_data_age(db: Session = Depends(get_db)):
    return {"items": data_age(db)}


@router.get("/alerts")
def get_alert_stats(db: Session = Depends(get_db)):
    return alert_stats(db)
