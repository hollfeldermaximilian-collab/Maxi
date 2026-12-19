"""Admin-Bereich (Kap. 18): Quellen, Schlüsselstatus, Quoten, Kosten, Worker, Datenbank, Logs,
Backups, Modelle, Analysequalität, Datenalter, Alarme, Intervalle, Audit – dazu Systemstatus,
Aktualität, Datenqualität, Datenabgleich mit dem Markt, Nutzer, Sicherheit und Speicher.

* Alle Routen verlangen die Rolle owner/admin.
* Der Admin-Bereich ist **nur lesend** (ausschließlich GET). Ändernde Betriebsaktionen laufen über
  die Betriebs-CLI `python -m mi_api.ops_cli`.
* Geheimnisse werden nie ausgegeben – nur „konfiguriert ja/nein“; Fehlertexte werden maskiert.
"""
from __future__ import annotations

import json
import re
import statistics
from collections import Counter, defaultdict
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
    Bar,
    CompanyProfile,
    CorporateAction,
    ErrorLog,
    Fundamental,
    Instrument,
    Job,
    MacroObservation,
    ModelVersion,
    Quarantine,
    Quote,
    User,
    UserSession,
    utcnow,
)
from mi.models_data import ReconcileFinding, ReconcileRun
from mi.platform import budget
from mi.platform.policy import app_version, require_2fa
from mi.util import clean, iso
from sqlalchemy import case, exists, func, inspect, select, text
from sqlalchemy.orm import Session

from ..deps import get_db, require_admin
from ..errors import not_found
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
    sizes = table_sizes(db)
    tables = []
    for name, t in sorted(Base.metadata.tables.items()):
        n = None
        if name in existing:
            try:
                n = int(db.execute(select(func.count()).select_from(t)).scalar() or 0)
            except Exception:
                db.rollback()
        tables.append({"table": name, "rows": n, "bytes": sizes.get(name)})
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
            "generated_at": iso(utcnow()), "table_sizes_available": bool(sizes),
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


# --------------------------------------------------------------------------- Geheimnisse maskieren
_SECRET_PATTERNS = (
    re.compile(r"(?i)\b((?:api[_-]?key|apikey|access[_-]?token|token|key|secret|client[_-]?secret|password|"
               r"passwort|sig|signature)=)[^&\s\"'<>]+"),
    re.compile(r"(?i)\b(bearer\s+)[A-Za-z0-9._~+/=\-]+"),
    re.compile(r"(?i)(\"(?:api[_-]?key|token|secret|password|authorization)\"\s*:\s*\")[^\"]+"),
)


def redact(text_: str | None, limit: int = 300) -> str | None:
    """Fehlertexte für die Anzeige: Schlüssel/Token in URLs, Headern und JSON werden durch *** ersetzt."""
    if not text_:
        return None
    out = str(text_)
    for pat in _SECRET_PATTERNS:
        out = pat.sub(r"\1***", out)
    return out[:limit]


# --------------------------------------------------------------------------- Systemstatus
def system_status(db: Session) -> dict:
    """API, Worker-Heartbeats, Warteschlangen, fehlgeschlagene/tote Jobs."""
    from mi.ops import metrics as ops_metrics

    now = utcnow()
    try:
        db.execute(text("SELECT 1"))
        db_state = "ok"
    except Exception:  # noqa: BLE001 – Anzeige statt Absturz
        db.rollback()
        db_state = "fehler"
    workers = ops_metrics.workers(db, now)
    queues: dict[str, dict] = {}

    def q(name: str) -> dict:
        return queues.setdefault(name, {"queue": name, "queued": 0, "due": 0, "running": 0, "oldest_due_at": None,
                                        "lag_seconds": 0})

    for queue, status, n in db.execute(select(Job.queue, Job.status, func.count())
                                       .where(Job.status.in_(("queued", "running")))
                                       .group_by(Job.queue, Job.status)):
        q(queue)[status] = int(n)
    for queue, n, oldest in db.execute(select(Job.queue, func.count(), func.min(Job.run_after))
                                       .where(Job.status == "queued", Job.run_after <= now).group_by(Job.queue)):
        e = q(queue)
        e["due"], e["oldest_due_at"] = int(n), iso(oldest)
        e["lag_seconds"] = int((now - oldest).total_seconds()) if oldest else 0
    failed = db.scalars(select(Job).where(Job.status.in_(("failed", "dead")))
                        .order_by(func.coalesce(Job.finished_at, Job.created_at).desc()).limit(25)).all()
    return {
        "generated_at": iso(now),
        "api": {"status": "ok", "version": app_version(), "db": db_state},
        "workers": workers,
        "workers_alive": sum(1 for w in workers if w["alive"]),
        "queues": sorted(queues.values(), key=lambda x: x["queue"]),
        "jobs": jobs_overview(db),
        "failed_jobs": [{"id": j.id, "name": j.name, "queue": j.queue, "status": j.status, "attempts": j.attempts,
                         "max_attempts": j.max_attempts, "finished_at": iso(j.finished_at or j.created_at),
                         "error": redact((j.last_error or "").strip().splitlines()[-1] if j.last_error else None)}
                        for j in failed],
    }


# --------------------------------------------------------------------------- Datenquellen
_LAST_SUCCESS_TABLES = ((Quote, "Kurs"), (MacroObservation, "Makrowert"), (CorporateAction, "Kapitalmaßnahme"),
                        (CompanyProfile, "Profil"), (Fundamental, "Fundamentaldaten"))


def last_success(db: Session) -> dict[str, dict]:
    """Letzter gespeicherter Datensatz je Anbieter (= letzter erfolgreicher, gültiger Abruf)."""
    out: dict[str, dict] = {}
    for model, label in _LAST_SUCCESS_TABLES:
        try:
            rows = db.execute(select(model.provider, func.max(model.received_at))
                              .where(model.provider.is_not(None)).group_by(model.provider)).all()
        except Exception:  # noqa: BLE001 – Tabelle fehlt (Migration ausstehend)
            db.rollback()
            continue
        for prov, ts in rows:
            if ts is not None and (prov not in out or ts > out[prov]["at"]):
                out[prov] = {"at": ts, "kind": label}
    return out


def providers_status(db: Session) -> list[dict]:
    """Je Anbieter: Lizenz, öffentliche Anzeige, Schlüssel konfiguriert (nie der Wert), Nutzung, Fehlerquote,
    Rate-Limit/Tagesbudget, letzter Erfolg, Circuit Breaker."""
    from mi.data.licensing import public_providers
    from mi.ops.circuit import breaker
    from mi.providers import registry as preg

    now = utcnow()
    today = now.date()
    since = today - timedelta(days=6)
    usage7: dict[str, dict] = {}
    for prov, calls, errors, rl, last in db.execute(
            select(ApiUsage.provider, func.sum(ApiUsage.calls), func.sum(ApiUsage.errors),
                   func.sum(ApiUsage.rate_limited), func.max(ApiUsage.last_call_at))
            .where(ApiUsage.day >= since).group_by(ApiUsage.provider)):
        usage7[prov] = {"calls": int(calls or 0), "errors": int(errors or 0), "rate_limited": int(rl or 0),
                        "last_call_at": last}
    today_rows = {r.provider: r for r in db.scalars(select(ApiUsage).where(ApiUsage.day == today))}
    ok = last_success(db)
    public = public_providers()
    secrets_ = settings_store.secret_status()
    out = []
    for name in preg.PROVIDERS:
        d = preg.as_dict(name)
        info = preg.info(name)
        key_names = list(info.extra.get("secrets") or ([info.key_secret] if info.key_secret else []))
        key_configured = (all(bool((secrets_.get(n) or {}).get("set")) for n in key_names) if key_names else None)
        u = usage7.get(name) or {}
        t = today_rows.get(name)
        calls_today = int(t.calls) if t else 0
        daily_limit = d.get("daily_limit")
        try:
            cb = breaker(name).snapshot()
            circuit = {"state": cb.get("state"), "failures": cb.get("failures"),
                       "next_attempt_at": cb.get("next_attempt_at")}
        except Exception:  # noqa: BLE001
            circuit = None
        configured, why = preg.configured(name)
        last_ok = ok.get(name)
        out.append(clean({
            "provider": name, "label": d.get("label") or name, "implemented": preg.implemented(name),
            "enabled": preg.enabled(name), "active": preg.active(name), "configured": configured,
            "configured_note": why,
            "license": d.get("license"), "usage_rights": d.get("usage_rights"),
            "public_display": name in public, "unofficial": d.get("license") == "unofficial",
            "key_required": bool(info.key_required), "key_names": key_names, "key_configured": key_configured,
            "rate_limit": d.get("rate_limit"), "per_minute": d.get("per_minute"), "daily_limit": daily_limit,
            "calls_today": calls_today,
            "daily_used_pct": round(calls_today / daily_limit * 100, 1) if daily_limit else None,
            "calls_7d": u.get("calls", 0), "errors_7d": u.get("errors", 0), "rate_limited_7d": u.get("rate_limited", 0),
            "error_rate_7d": round(u["errors"] / u["calls"], 4) if u.get("calls") else None,
            "last_call_at": u.get("last_call_at"),
            "last_success_at": last_ok["at"] if last_ok else None,
            "last_success_kind": last_ok["kind"] if last_ok else None,
            "last_error": redact(t.last_error) if t else None,
            "circuit": circuit, "docs_url": d.get("docs_url"),
        }))
    return out


# --------------------------------------------------------------------------- Aktualität
FRESHNESS_ORDER = ("live", "verzoegert", "schluss", "veraltet", "keine_quelle", "demo")


def freshness_detail(db: Session, oldest_limit: int = 20, missing_limit: int = 100) -> dict:
    """Je Anlageklasse Anteil live/verzögert/Schluss/veraltet, älteste Kurse, Instrumente ohne Daten."""
    now = utcnow()
    insts = {i.id: i for i in db.scalars(select(Instrument).where(Instrument.active.is_(True)))}
    qs = {q.instrument_id: q for q in db.scalars(select(Quote).where(Quote.instrument_id.in_(list(insts))))} \
        if insts else {}
    classes: dict[str, dict] = {}
    with_time: list[tuple] = []
    no_quote = []
    for iid, inst in insts.items():
        g = classes.setdefault(inst.asset_class, {"asset_class": inst.asset_class, "instruments": 0,
                                                  "status": Counter(), "oldest_event_time": None})
        g["instruments"] += 1
        q = qs.get(iid)
        view = read.quote_view(q, inst)
        fr = view["freshness"]
        g["status"][fr["status"]] += 1
        if q is None or q.event_time is None:
            no_quote.append({"instrument_id": iid, "ticker": inst.ticker, "name": inst.name,
                             "asset_class": inst.asset_class})
            continue
        if g["oldest_event_time"] is None or q.event_time < g["oldest_event_time"]:
            g["oldest_event_time"] = q.event_time
        with_time.append((q.event_time, inst, q, fr))
    rows = []
    for g in sorted(classes.values(), key=lambda x: x["asset_class"]):
        n = g["instruments"] or 1
        st = g.pop("status")
        rows.append({**g, "status": {k: int(st.get(k, 0)) for k in FRESHNESS_ORDER if st.get(k)},
                     "shares": {k: round(st.get(k, 0) / n * 100, 1) for k in FRESHNESS_ORDER if st.get(k)}})
    with_time.sort(key=lambda x: x[0])
    oldest = [{"instrument_id": inst.id, "ticker": inst.ticker, "name": inst.name, "asset_class": inst.asset_class,
               "provider": q.provider, "event_time": et, "received_at": q.received_at,
               "age_seconds": int((now - et).total_seconds()), "status": fr["status"], "label": fr["label"]}
              for et, inst, q, fr in with_time[:oldest_limit]]
    no_bars_q = (select(Instrument.id, Instrument.ticker, Instrument.name, Instrument.asset_class)
                 .where(Instrument.active.is_(True),
                        ~exists(select(Bar.instrument_id).where(Bar.instrument_id == Instrument.id,
                                                                Bar.interval == "1d")))
                 .order_by(Instrument.ticker))
    no_bars = [{"instrument_id": i, "ticker": t, "name": nm, "asset_class": ac} for i, t, nm, ac in db.execute(no_bars_q)]
    totals = Counter()
    for r in rows:
        totals.update(r["status"])
    return clean({
        "generated_at": now, "instruments": len(insts), "by_class": rows,
        "totals": {k: int(totals.get(k, 0)) for k in FRESHNESS_ORDER if totals.get(k)},
        "oldest": oldest,
        "without_quote": {"count": len(no_quote), "items": sorted(no_quote, key=lambda x: x["ticker"])[:missing_limit]},
        "without_daily_bars": {"count": len(no_bars), "items": no_bars[:missing_limit]},
    })


# --------------------------------------------------------------------------- Datenqualität
def quality_overview(db: Session) -> dict:
    """quality_check-Ergebnisse, Quarantäne (nach Art/Grund/Quelle), Ausreißer."""
    now = utcnow()
    runs = db.scalars(select(Job).where(Job.name == "data.quality_check").order_by(Job.id.desc()).limit(10)).all()
    alert = db.scalar(select(Alert).where(Alert.dedupe_key == "data_quality").order_by(Alert.created_at.desc()).limit(1))
    open_rows = db.execute(select(Quarantine.kind, Quarantine.provider, Quarantine.reason)
                           .where(Quarantine.resolved_at.is_(None)).limit(20000)).all()
    by_kind, by_code, by_provider = Counter(), Counter(), Counter()
    for kind, prov, reason in open_rows:
        by_kind[kind] += 1
        by_code[(reason or "").split(":")[0].strip() or "unbekannt"] += 1
        by_provider[prov or "unbekannt"] += 1
    tickers = dict(db.execute(select(Instrument.id, Instrument.ticker)).all())

    def qrow(r: Quarantine) -> dict:
        return {"id": r.id, "created_at": r.created_at, "instrument_id": r.instrument_id,
                "ticker": tickers.get(r.instrument_id), "kind": r.kind, "provider": r.provider,
                "code": (r.reason or "").split(":")[0], "reason": (r.reason or "")[:300]}

    recent = db.scalars(select(Quarantine).where(Quarantine.resolved_at.is_(None))
                        .order_by(Quarantine.created_at.desc()).limit(25)).all()
    outliers = db.scalars(select(Quarantine).where(Quarantine.reason.like("ausreisser%"))
                          .order_by(Quarantine.created_at.desc()).limit(15)).all()
    resolved_7d = db.scalar(select(func.count()).select_from(Quarantine)
                            .where(Quarantine.resolved_at >= now - timedelta(days=7))) or 0
    return clean({
        "generated_at": now,
        "quality_runs": [{"job_id": j.id, "status": j.status, "finished_at": j.finished_at or j.created_at,
                          "result": j.result or {}, "error": redact(j.last_error)} for j in runs],
        "last_alert": ({"created_at": alert.created_at, "title": alert.title, "message": alert.message,
                        "gaps": (alert.data or {}).get("gaps") or {}, "stale": (alert.data or {}).get("stale") or []}
                       if alert else None),
        "quarantine": {"open": len(open_rows), "resolved_7d": int(resolved_7d),
                       "by_kind": dict(by_kind.most_common()), "by_code": dict(by_code.most_common()),
                       "by_provider": dict(by_provider.most_common()), "recent": [qrow(r) for r in recent]},
        "outliers": {"open": int(by_code.get("ausreisser", 0)), "recent": [qrow(r) for r in outliers]},
    })


# --------------------------------------------------------------------------- Datenabgleich
def reconcile_view(db: Session, run_id: int | None = None, severity: str | None = None, check: str | None = None,
                   include_ok: bool = False, limit: int = 500) -> dict:
    from mi.data import reconcile

    runs = db.scalars(select(ReconcileRun).order_by(ReconcileRun.started_at.desc(), ReconcileRun.id.desc())
                      .limit(48)).all()
    run = db.get(ReconcileRun, run_id) if run_id else (runs[0] if runs else None)
    if run_id and run is None:
        raise not_found("Abgleichslauf")
    findings: list[dict] = []
    counts: dict[str, int] = {}
    if run is not None:
        base = select(ReconcileFinding).where(ReconcileFinding.run_id == run.id)
        if severity:
            base = base.where(ReconcileFinding.severity == severity)
        elif not include_ok:
            base = base.where(ReconcileFinding.severity != "ok")
        if check:
            base = base.where(ReconcileFinding.check == check)
        rank = case({"fehler": 0, "warnung": 1, "hinweis": 2, "ok": 3}, value=ReconcileFinding.severity, else_=4)
        rows = db.scalars(base.order_by(rank, ReconcileFinding.check, ReconcileFinding.ticker).limit(limit)).all()
        findings = [reconcile.as_dict(f) for f in rows]
        counts = {s: int(n) for s, n in db.execute(
            select(ReconcileFinding.severity, func.count()).where(ReconcileFinding.run_id == run.id)
            .group_by(ReconcileFinding.severity))}
    return clean({
        "generated_at": utcnow(),
        "run": reconcile.run_dict(run) if run else None,
        "runs": [reconcile.run_dict(r) for r in runs],
        "findings": findings,
        "finding_counts": counts,
        "checks": [{"key": k, "label": v, "external": k in reconcile.EXTERNAL_CHECKS} for k, v in reconcile.CHECKS.items()],
        "thresholds": {"relativ_je_anlageklasse": reconcile.THRESHOLDS, "absolut_pp": reconcile.ABS_THRESHOLDS,
                       "relativ": reconcile.REL_THRESHOLDS},
        "schedule": [{"job": "data.reconcile", "label": "stündlich"},
                     {"job": "data.reconcile_close", "label": "nach Börsenschluss (17:40 und 22:40 Uhr, Mo–Fr)"}],
    })


# --------------------------------------------------------------------------- Nutzer
def _col(model, *names: str):
    """Erste vorhandene Spalte (robust gegen Felder, die andere Bereiche erst ergänzen)."""
    for n in names:
        c = getattr(model, n, None)
        if c is not None and hasattr(c, "expression"):
            return c
    return None


def users_overview(db: Session, days: int = 30) -> dict:
    """Anzahl, Registrierungen je Tag, aktive Sitzungen, gesperrte Konten – nur aus vorhandenen Spalten."""
    now = utcnow()
    since = now - timedelta(days=days - 1)
    total = int(db.scalar(select(func.count()).select_from(User)) or 0)
    by_role = {r or "unbekannt": int(n) for r, n in db.execute(select(User.role, func.count()).group_by(User.role))}
    per_day: Counter = Counter()
    for (created,) in db.execute(select(User.created_at).where(User.created_at >= since.replace(hour=0, minute=0,
                                                                                                  second=0, microsecond=0))):
        if created is not None:
            per_day[created.date()] += 1
    start = since.date()
    registrations = [{"day": (start + timedelta(days=i)).isoformat(), "count": int(per_day.get(start + timedelta(days=i), 0))}
                     for i in range(days)]
    active = (UserSession.revoked_at.is_(None), UserSession.expires_at > now, UserSession.idle_expires_at > now)
    sessions_active = int(db.scalar(select(func.count()).select_from(UserSession).where(*active)) or 0)
    users_active = int(db.scalar(select(func.count(func.distinct(UserSession.user_id))).where(*active)) or 0)
    seen_24h = int(db.scalar(select(func.count(func.distinct(UserSession.user_id)))
                             .where(UserSession.last_seen_at >= now - timedelta(hours=24))) or 0)
    locked = db.scalars(select(User).where(User.locked_until > now).order_by(User.locked_until.desc()).limit(50)).all()
    out = {
        "generated_at": now, "total": total, "by_role": by_role, "registrations": registrations,
        "registrations_window_days": days, "new_7d": sum(r["count"] for r in registrations[-7:]),
        "sessions_active": sessions_active, "users_active": users_active, "users_seen_24h": seen_24h,
        "locked": [{"id": u.id, "username": u.username, "role": u.role, "locked_until": u.locked_until,
                    "failed_logins": u.failed_logins} for u in locked],
        "with_failed_logins": int(db.scalar(select(func.count()).select_from(User).where(User.failed_logins > 0)) or 0),
        "totp_enabled": int(db.scalar(select(func.count()).select_from(User).where(User.totp_enabled.is_(True))) or 0),
        "fields": {},
    }
    # Optionale Felder (z. B. E-Mail-Bestätigung, Sperre durch Admin) – nur, wenn die Spalte existiert
    verified = _col(User, "email_verified_at")
    if verified is not None:
        out["email_verified"] = int(db.scalar(select(func.count()).select_from(User).where(verified.is_not(None))) or 0)
        out["fields"]["email_verified"] = True
    else:
        flag = _col(User, "email_verified")
        if flag is not None:
            out["email_verified"] = int(db.scalar(select(func.count()).select_from(User).where(flag.is_(True))) or 0)
            out["fields"]["email_verified"] = True
    disabled = _col(User, "disabled_at", "blocked_at", "deactivated_at")
    if disabled is not None:
        out["disabled"] = int(db.scalar(select(func.count()).select_from(User).where(disabled.is_not(None))) or 0)
        out["fields"]["disabled"] = True
    return clean(out)


# --------------------------------------------------------------------------- Sicherheit
FAILED_LOGIN_ACTIONS = ("login.fail", "login.mfa_fail", "login.locked")
SECURITY_PREFIXES = ("login.", "logout", "password", "2fa", "mfa", "totp", "session", "user.", "role.", "key.",
                     "secret", "settings.", "register", "account.", "auth.")


def security_overview(db: Session, days: int = 14) -> dict:
    now = utcnow()
    since = now - timedelta(days=days - 1)
    fails = db.execute(select(AuditEvent.ts, AuditEvent.action, AuditEvent.ip)
                       .where(AuditEvent.action.in_(FAILED_LOGIN_ACTIONS), AuditEvent.ts >= since
                              .replace(hour=0, minute=0, second=0, microsecond=0))).all()
    per_day: dict = defaultdict(Counter)
    ips_24h: Counter = Counter()
    for ts, action, ip in fails:
        per_day[ts.date()][action] += 1
        if ts >= now - timedelta(hours=24) and action != "login.locked":
            ips_24h[ip or "unbekannt"] += 1
    start = since.date()
    daily = [{"day": (start + timedelta(days=i)).isoformat(),
              **{a: int(per_day.get(start + timedelta(days=i), Counter()).get(a, 0)) for a in FAILED_LOGIN_ACTIONS}}
             for i in range(days)]

    def n(action_filter, delta):
        return int(db.scalar(select(func.count()).select_from(AuditEvent)
                             .where(action_filter, AuditEvent.ts >= now - delta)) or 0)

    sec_filter = None
    for p in SECURITY_PREFIXES:
        cond = AuditEvent.action.like(f"{p}%")
        sec_filter = cond if sec_filter is None else (sec_filter | cond)
    recent = db.scalars(select(AuditEvent).where(sec_filter).order_by(AuditEvent.ts.desc()).limit(50)).all()
    return clean({
        "generated_at": now, "window_days": days,
        "failed_logins_24h": n(AuditEvent.action.in_(("login.fail", "login.mfa_fail")), timedelta(hours=24)),
        "failed_logins_7d": n(AuditEvent.action.in_(("login.fail", "login.mfa_fail")), timedelta(days=7)),
        "lockouts_7d": n(AuditEvent.action == "login.locked", timedelta(days=7)),
        "logins_ok_24h": n(AuditEvent.action == "login.ok", timedelta(hours=24)),
        "daily": daily,
        "top_ips_24h": [{"ip": ip, "count": int(c)} for ip, c in ips_24h.most_common(10)],
        "recent": [{"id": r.id, "ts": r.ts, "user_id": r.user_id, "action": r.action, "target": r.target, "ip": r.ip,
                    "details": r.details} for r in recent],
        "policy": {"require_2fa": require_2fa()},
    })


# --------------------------------------------------------------------------- Speicher
def table_sizes(db: Session) -> dict[str, int]:
    """Bytes je Tabelle (PostgreSQL: inkl. Indizes/TOAST; SQLite: dbstat, falls verfügbar)."""
    dialect = get_engine().dialect.name
    try:
        if dialect == "postgresql":
            rows = db.execute(text("SELECT relname, pg_total_relation_size(c.oid) FROM pg_class c "
                                   "JOIN pg_namespace n ON n.oid = c.relnamespace "
                                   "WHERE c.relkind IN ('r','p') AND n.nspname = current_schema()")).all()
            return {r[0]: int(r[1]) for r in rows}
        if dialect == "sqlite":
            rows = db.execute(text("SELECT name, SUM(pgsize) FROM dbstat GROUP BY name")).all()
            return {r[0]: int(r[1] or 0) for r in rows}
    except Exception:  # noqa: BLE001 – dbstat nicht einkompiliert o. Ä.
        db.rollback()
    return {}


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


@router.get("/system")
def get_system(db: Session = Depends(get_db)):
    """Systemstatus: API, Worker-Heartbeats, Warteschlangen, fehlgeschlagene/tote Jobs."""
    return system_status(db)


@router.get("/providers")
def get_providers(db: Session = Depends(get_db)):
    """Datenquellen mit Lizenz, öffentlicher Anzeige, Schlüsselstatus (nur ja/nein), Nutzung und letztem Erfolg."""
    return {"generated_at": iso(utcnow()), "items": providers_status(db)}


@router.get("/freshness")
def get_freshness(db: Session = Depends(get_db)):
    """Aktualität je Anlageklasse, älteste Kurse, Instrumente ohne Daten."""
    return freshness_detail(db)


@router.get("/quality")
def get_quality(db: Session = Depends(get_db)):
    """Datenqualität: quality_check-Läufe, Quarantäne, Ausreißer."""
    return quality_overview(db)


@router.get("/reconcile")
def get_reconcile(run_id: int | None = Query(None, ge=1),
                  severity: str | None = Query(None, pattern="^(ok|hinweis|warnung|fehler)$"),
                  check: str | None = Query(None, max_length=48), include_ok: bool = False,
                  limit: int = Query(500, ge=1, le=2000), db: Session = Depends(get_db)):
    """Datenabgleich mit dem Markt: letzter (oder gewählter) Lauf, Befunde, Prüfungen und Schwellen."""
    return reconcile_view(db, run_id=run_id, severity=severity, check=check, include_ok=include_ok, limit=limit)


@router.get("/reconcile/runs/{run_id}")
def get_reconcile_run(run_id: int, include_ok: bool = True, db: Session = Depends(get_db)):
    return reconcile_view(db, run_id=run_id, include_ok=include_ok, limit=2000)


@router.get("/users")
def get_users(days: int = Query(30, ge=7, le=366), db: Session = Depends(get_db)):
    """Nutzerzahlen (ohne personenbezogene Details außer gesperrten Konten)."""
    return users_overview(db, days=days)


@router.get("/security")
def get_security(days: int = Query(14, ge=1, le=90), db: Session = Depends(get_db)):
    """Fehlgeschlagene Anmeldungen, Sperren und sicherheitsrelevante Audit-Einträge."""
    return security_overview(db, days=days)
