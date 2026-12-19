"""Lädt die Jobmodule aller Fachbereiche (mi.jobs.JOB_MODULES) und beschreibt Zeitpläne."""
from __future__ import annotations

import importlib
import logging
import threading
import traceback
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from .. import jobs as mjobs
from .. import settings_store

log = logging.getLogger(__name__)

_lock = threading.Lock()
_result: dict | None = None


def load_job_modules(force: bool = False) -> dict:
    """Importiert alle Jobmodule. Fehlende werden übersprungen, defekte protokolliert
    (ein defektes Modul eines Fachbereichs darf den Worker nicht stoppen)."""
    global _result
    with _lock:
        if _result is not None and not force:
            return _result
        loaded, missing, errors = [], [], {}
        for name in mjobs.JOB_MODULES:
            try:
                importlib.import_module(name)
                loaded.append(name)
            except ModuleNotFoundError as exc:
                if exc.name == name or (exc.name and name.startswith(exc.name + ".")):
                    missing.append(name)
                else:
                    errors[name] = f"{exc.__class__.__name__}: {exc}"
                    log.error("Jobmodul %s fehlerhaft", name, extra={"trace": traceback.format_exc()[-2000:]})
            except Exception as exc:
                errors[name] = f"{exc.__class__.__name__}: {exc}"
                log.error("Jobmodul %s fehlerhaft", name, extra={"trace": traceback.format_exc()[-2000:]})
        _result = {"loaded": loaded, "missing": missing, "errors": errors, "jobs": sorted(mjobs.REGISTRY)}
        log.info("Jobmodule geladen", extra={"loaded": loaded, "missing": missing, "errors": list(errors),
                                             "jobs": len(mjobs.REGISTRY)})
        return _result


# --------------------------------------------------------------------------- Zeitpläne
def interval_seconds(spec: mjobs.JobSpec) -> int | None:
    """Wirksames Intervall eines Every-Zeitplans (Settings überschreiben), None = deaktiviert."""
    sch = spec.schedule
    if not isinstance(sch, mjobs.Every):
        return None
    secs = sch.seconds
    if sch.setting:
        try:
            val = (settings_store.get("intervals") or {}).get(sch.setting)
            if val is not None:
                secs = int(val)
        except Exception:  # pragma: no cover - DB nicht verfügbar
            log.debug("ignoriert (best effort)", exc_info=True)
    return secs if secs and secs > 0 else None


def cron_trigger(spec: mjobs.JobSpec):
    from apscheduler.triggers.cron import CronTrigger

    sch = spec.schedule
    assert isinstance(sch, mjobs.Cron)
    return CronTrigger.from_crontab(sch.expr, timezone=ZoneInfo(sch.tz))


def _to_naive_utc(dt: datetime) -> datetime:
    return dt.astimezone(ZoneInfo("UTC")).replace(tzinfo=None)


def _aware(dt: datetime) -> datetime:
    return dt.replace(tzinfo=ZoneInfo("UTC"))


def latest_cron_slot(spec: mjobs.JobSpec, now: datetime, lookback: timedelta = timedelta(days=8)) -> datetime | None:
    """Letzte Fälligkeit <= now (naive UTC) eines Cron-Zeitplans."""
    trig = cron_trigger(spec)
    start = _aware(now - lookback)
    t = trig.get_next_fire_time(None, start)
    last = None
    guard = 0
    while t is not None and t <= _aware(now) and guard < 20000:
        last = t
        t = trig.get_next_fire_time(t, t + timedelta(seconds=1))
        guard += 1
    return _to_naive_utc(last) if last else None


def next_cron_fire(spec: mjobs.JobSpec, now: datetime) -> datetime | None:
    trig = cron_trigger(spec)
    t = trig.get_next_fire_time(None, _aware(now + timedelta(seconds=1)))
    return _to_naive_utc(t) if t else None


def describe(spec: mjobs.JobSpec) -> dict:
    sch = spec.schedule
    if isinstance(sch, mjobs.Every):
        secs = interval_seconds(spec)
        return {"type": "every", "seconds": secs, "setting": sch.setting,
                "text": f"alle {secs} s" if secs else "deaktiviert (Intervall 0)"}
    if isinstance(sch, mjobs.Cron):
        return {"type": "cron", "expr": sch.expr, "tz": sch.tz, "text": f"Cron „{sch.expr}“ ({sch.tz})"}
    if isinstance(sch, mjobs.OnEvent):
        return {"type": "event", "text": sch.description or "ereignisgesteuert"}
    return {"type": "manual", "text": "nur manuell"}
