"""Scheduler (Kap. 17): erzeugt Jobs aus den Zeitplänen der Registry – unabhängig vom Browser.

* Je Fälligkeit genau ein Job: idem_key = f"{name}@{slot}" (eindeutiger Index in `jobs`).
  Mehrere Worker-Prozesse dürfen parallel planen, ohne Doppeljobs zu erzeugen.
* `Every`: Slot = Beginn des aktuellen Intervalls (Intervall aus settings_store "intervals").
* `Cron`: letzte Fälligkeit <= jetzt (apscheduler CronTrigger, Zeitzone des Zeitplans).
* Nach Ausfall: pro Job höchstens EIN Nachhol-Lauf (nur die jüngste versäumte Fälligkeit).
* `market_hours`: außerhalb der Handelszeiten wird die Fälligkeit übersprungen (ohne Nachholen).
"""
from __future__ import annotations

import logging
import random
from datetime import datetime, timedelta

from mi import jobs as mjobs
from mi.data.calendar import any_open
from mi.db import session_scope
from mi.models import utcnow
from mi.models_ops import ScheduleState
from mi.ops import config as ops_config
from mi.ops import registry

log = logging.getLogger("mi_worker.scheduler")

FIRST_START_CRON_WINDOW = timedelta(hours=24)


def market_open_for(spec: mjobs.JobSpec, now: datetime) -> bool:
    mh = spec.market_hours
    if mh is None:
        return True
    if mh == "any":
        mics = list(ops_config.get().get("market_hours_any") or [])
    elif isinstance(mh, str):
        mics = [mh]
    else:
        mics = list(mh)
    try:
        return any_open(mics, now)
    except Exception:  # Kalenderfehler: lieber planen als stillschweigend aussetzen
        log.warning("Handelskalender für %s nicht auswertbar", mics)
        return True


class Scheduler:
    def __init__(self) -> None:
        self.last_tick: datetime | None = None

    def tick(self, now: datetime | None = None) -> list[int]:
        """Prüft alle Zeitpläne. Gibt die IDs neu eingereihter Jobs zurück."""
        now = now or utcnow()
        created: list[int] = []
        for name in sorted(mjobs.REGISTRY):
            spec = mjobs.REGISTRY[name]
            if not isinstance(spec.schedule, (mjobs.Every, mjobs.Cron)):
                continue
            try:
                jid = self._tick_spec(spec, now)
                if jid is not None:
                    created.append(jid)
            except Exception:
                log.exception("Zeitplan %s fehlgeschlagen", name)
        self.last_tick = now
        return created

    def _tick_spec(self, spec: mjobs.JobSpec, now: datetime) -> int | None:
        with session_scope() as db:
            state = db.get(ScheduleState, spec.name)
            if state is None:
                state = ScheduleState(name=spec.name, paused=False)
                db.add(state)
                db.flush()
            state.updated_at = now
            slot, next_run, first_start_ok = self._slot(spec, state, now)
            state.next_run_at = next_run
            if slot is None:
                state.last_skip_reason = "deaktiviert" if isinstance(spec.schedule, mjobs.Every) else None
                return None
            if state.last_slot is not None and slot <= state.last_slot:
                return None
            if state.paused:
                state.last_slot = slot
                state.last_skip_reason = "pausiert"
                return None
            if not first_start_ok:
                state.last_slot = slot
                state.last_skip_reason = "erststart_alt"
                return None
            if not market_open_for(spec, now):
                state.last_slot = slot
                state.last_skip_reason = "markt_geschlossen"
                return None
            jitter = getattr(spec.schedule, "jitter_seconds", 0) or 0
            run_after = now + timedelta(seconds=random.uniform(0, jitter)) if jitter else now
            job = mjobs.enqueue(db, spec.name, {}, idem_key=f"{spec.name}@{slot.isoformat()}", run_after=run_after)
            state.last_slot = slot
            state.last_enqueued_at = now
            state.last_skip_reason = None
            state.last_job_id = job.id if job is not None else None
            return job.id if job is not None else None

    @staticmethod
    def _slot(spec: mjobs.JobSpec, state: ScheduleState, now: datetime) -> tuple[datetime | None, datetime | None, bool]:
        sch = spec.schedule
        if isinstance(sch, mjobs.Every):
            secs = registry.interval_seconds(spec)
            if not secs:
                return None, None, True
            slot = mjobs.next_slot(now, secs)
            return slot, slot + timedelta(seconds=secs), True
        latest = registry.latest_cron_slot(spec, now)
        nxt = registry.next_cron_fire(spec, now)
        if latest is None:
            return None, nxt, True
        first_ok = state.last_slot is not None or (now - latest) <= FIRST_START_CRON_WINDOW
        return latest, nxt, first_ok


def set_paused(name: str, paused: bool) -> None:
    with session_scope() as db:
        st = db.get(ScheduleState, name)
        if st is None:
            st = ScheduleState(name=name)
            db.add(st)
        st.paused = paused
        st.updated_at = utcnow()
