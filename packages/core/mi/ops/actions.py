"""Betriebsaktionen (nur über die Betriebs-CLI `python -m mi_api.ops_cli`).

Der Admin-Bereich der Website ist bewusst nur lesend: Jobs wiederholen/starten, Zeitpläne pausieren,
Circuit Breaker zurücksetzen, Quarantäne entscheiden, Datenquellen schalten und Instrumente anlegen
geschehen ausschließlich hier – mit Audit-Eintrag (via "cli").
"""
from __future__ import annotations

from sqlalchemy.orm import Session

from .. import jobs as mjobs
from .. import settings_store
from ..models import Job, utcnow
from ..models_ops import ScheduleState
from ..platform.audit import audit
from . import registry


class ActionError(Exception):
    """Fachlicher Fehler einer Betriebsaktion (deutsche Meldung für die CLI)."""


def retry_job(db: Session, job_id: int) -> dict:
    j = db.get(Job, job_id)
    if j is None:
        raise ActionError(f"Job {job_id} existiert nicht")
    if j.status not in ("dead", "failed"):
        raise ActionError("Nur Jobs im Dead-Letter bzw. fehlgeschlagene Jobs können wiederholt werden")
    j.status, j.attempts, j.run_after, j.locked_by, j.finished_at = "queued", 0, utcnow(), None, None
    audit(db, "job.retry", target=f"job:{j.id}", via="cli", name=j.name)
    return {"job_id": j.id, "name": j.name, "status": j.status}


def run_job(db: Session, name: str, payload: dict | None = None) -> dict:
    registry.load_job_modules()
    if name not in mjobs.REGISTRY:
        raise ActionError(f"Unbekannter Job {name!r}")
    now = utcnow()
    j = mjobs.enqueue(db, name, payload or {}, idem_key=f"{name}@manuell:{now.isoformat()}", priority=1)
    audit(db, "job.run", target=name, via="cli")
    return {"job_id": j.id if j else None, "status": "queued"}


def set_schedule_paused(db: Session, name: str, paused: bool) -> dict:
    registry.load_job_modules()
    if name not in mjobs.REGISTRY:
        raise ActionError(f"Unbekannter Zeitplan {name!r}")
    st = db.get(ScheduleState, name)
    if st is None:
        st = ScheduleState(name=name)
        db.add(st)
    st.paused = paused
    st.updated_at = utcnow()
    audit(db, "schedule.pause" if paused else "schedule.resume", target=name, via="cli")
    return {"name": name, "paused": paused}


def reset_circuit(db: Session, provider: str) -> dict:
    from .circuit import breaker

    breaker(provider).reset()
    audit(db, "circuit.reset", target=provider, via="cli")
    return breaker(provider).snapshot()


def resolve_quarantine(db: Session, qid: int, action: str, note: str | None = None) -> dict:
    from ..data import store

    if action not in ("accept", "reject"):
        raise ActionError("Entscheidung muss accept oder reject sein")
    try:
        res = store.resolve_quarantine(db, qid, action, note, user="cli")
    except KeyError:
        raise ActionError(f"Quarantäne-Eintrag {qid} existiert nicht") from None
    audit(db, "data.quarantine_resolve", target=str(qid), via="cli", decision=action)
    return res


def set_source_enabled(db: Session, name: str, enabled: bool) -> dict:
    """Schaltet eine Datenquelle (settings "providers"). Schreibt über eine eigene Verbindung → vorher committen."""
    from ..providers import registry as preg

    if name not in preg.PROVIDERS:
        raise ActionError(f"Unbekannte Datenquelle {name!r}")
    if enabled and not preg.implemented(name):
        raise ActionError("Diese Quelle ist nicht implementiert (kostenpflichtige API)")
    provs = dict(settings_store.get("providers") or {})
    provs[name] = bool(enabled)
    settings_store.put("providers", provs)
    audit(db, "data.source_toggle", target=name, via="cli", enabled=bool(enabled))
    return {"name": name, "enabled": bool(enabled), "configured": preg.configured(name)[0]}
