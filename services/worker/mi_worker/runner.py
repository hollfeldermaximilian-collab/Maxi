"""Job-Ausführung (Kap. 17): persistente Queue, Locking, Retry, Dead-Letter, Heartbeats.

Ablauf je Job:
1. Claim: Postgres `FOR UPDATE SKIP LOCKED`, SQLite atomares UPDATE … WHERE status='queued'.
   attempts wird beim Claim erhöht.
2. Vorprüfungen: Budget (`cost_category`), Circuit Breaker (`provider`) – gesperrter Anbieter
   verschiebt den Job ohne Versuch zu verbrauchen.
3. Ausführung in eigener Session; Fachdaten UND Jobstatus `done` werden in EINER Transaktion
   bestätigt (kein Verlust bestätigter Jobs bei Neustart, keine halben Ergebnisse).
4. Fehler: Rollback, Retry mit exp. Backoff + Jitter; nach max_attempts -> `dead` + Systemalarm.
   Nicht wiederholbare Anbieterfehler gehen direkt in den Dead-Letter.
5. Zeitüberschreitung: weiches Timeout – das Ergebnis des Threads wird verworfen, der Job
   wie ein Fehler behandelt.
6. Heartbeats: Worker-Zeile + heartbeat_at laufender Jobs; verwaiste Jobs (Heartbeat zu alt)
   werden wieder eingereiht.
"""
from __future__ import annotations

import logging
import os
import signal
import socket
import threading
import time
import traceback
import uuid
from concurrent.futures import Future, ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

from mi import bus
from mi import jobs as mjobs
from mi.alerts.notify import raise_alert
from mi.config import get_settings
from mi.db import is_sqlite, new_session, session_scope
from mi.models import Job, utcnow
from mi.models_ops import WorkerHeartbeat
from mi.ops import config as ops_config
from mi.ops.circuit import breaker
from mi.ops.logging import redact
from mi.util import clean
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .scheduler import Scheduler

log = logging.getLogger("mi_worker")

# Attribute, die jeder LogRecord selbst belegt; `extra` darf sie nicht überschreiben (sonst KeyError).
_RESERVED_LOG_KEYS = frozenset(logging.LogRecord("", 0, "", 0, "", None, None).__dict__) | {"message", "asctime"}


def safe_log_fields(fields: dict[str, Any]) -> dict[str, Any]:
    """Benennt Felder um, die mit reservierten LogRecord-Attributen kollidieren (z. B. `created`)."""
    return {(f"feld_{k}" if k in _RESERVED_LOG_KEYS else k): v for k, v in fields.items()}

VERSION = "1.0.0"


class JobTimeout(Exception):
    pass


@dataclass
class Ctx:
    """Implementiert mi.jobs.JobContext."""
    job_id: int
    attempt: int
    name: str
    db: Session
    payload: dict
    started: float = field(default_factory=time.monotonic)
    last_beat: float = field(default_factory=time.monotonic)
    cancelled: bool = False
    finished: bool = False
    lock: threading.Lock = field(default_factory=threading.Lock)

    def heartbeat(self) -> None:
        self.last_beat = time.monotonic()

    def log(self, msg: str, **fields: Any) -> None:
        log.info(msg, extra={"job": self.name, "job_id": self.job_id, **safe_log_fields(fields)})


@dataclass
class Claimed:
    id: int
    name: str
    attempts: int
    max_attempts: int
    payload: dict


@dataclass
class Running:
    claimed: Claimed
    ctx: Ctx | None
    future: Future | None
    started: float
    timeout: float


def _provider_error_types():
    try:
        from mi.providers.base import CircuitOpen, NotConfigured, ProviderError

        return ProviderError, NotConfigured, CircuitOpen
    except Exception:  # pragma: no cover
        return (), (), ()


class Worker:
    def __init__(self, *, queues: list[str] | None = None, run_scheduler: bool = True,
                 concurrency: int | None = None, worker_id: str | None = None) -> None:
        st = get_settings()
        self.cfg = ops_config.get()["worker"]
        self.hostname = socket.gethostname()
        self.id = worker_id or f"{self.hostname}:{os.getpid()}:{uuid.uuid4().hex[:6]}"
        self.default_concurrency = int(concurrency or st.WORKER_CONCURRENCY or 4)
        self.only_queues = set(queues) if queues else None
        self.run_scheduler = run_scheduler
        self.scheduler = Scheduler()
        self._stop = threading.Event()
        self._running: dict[int, Running] = {}
        self._rlock = threading.Lock()
        self._pools: dict[str, ThreadPoolExecutor] = {}
        self._last_beat = 0.0
        self._last_tick = 0.0
        self._last_orphan = 0.0
        self.loaded: dict = {}

    # ------------------------------------------------------------------ Queues
    def queues(self) -> dict[str, int]:
        qs = {spec.queue for spec in mjobs.REGISTRY.values()} | {"default"}
        if self.only_queues:
            qs &= self.only_queues
        per = self.cfg.get("concurrency") or {}
        return {q: int(per.get(q, self.default_concurrency)) for q in sorted(qs)}

    def _pool(self, queue: str, size: int) -> ThreadPoolExecutor:
        pool = self._pools.get(queue)
        if pool is None:
            pool = self._pools[queue] = ThreadPoolExecutor(max_workers=size, thread_name_prefix=f"job-{queue}")
        return pool

    # ------------------------------------------------------------------ Claim
    def claim(self, queue: str, n: int, now: datetime | None = None) -> list[Claimed]:
        if n <= 0:
            return []
        names = [name for name, spec in mjobs.REGISTRY.items() if spec.queue == queue]
        if not names:
            return []
        now = now or utcnow()
        out: list[Claimed] = []
        with session_scope() as db:
            base = (select(Job).where(Job.status == "queued", Job.queue == queue, Job.run_after <= now,
                                      Job.name.in_(names))
                    .order_by(Job.priority, Job.run_after, Job.id).limit(n))
            if is_sqlite():
                ids = [j.id for j in db.scalars(base)]
                for jid in ids:
                    res = db.execute(
                        update(Job).where(Job.id == jid, Job.status == "queued")
                        .values(status="running", locked_by=self.id, locked_at=now, heartbeat_at=now,
                                started_at=now, attempts=Job.attempts + 1)
                        .execution_options(synchronize_session=False)
                    )
                    if res.rowcount == 1:
                        j = db.get(Job, jid)
                        db.refresh(j)
                        out.append(Claimed(j.id, j.name, j.attempts, j.max_attempts, dict(j.payload or {})))
            else:
                for j in db.scalars(base.with_for_update(skip_locked=True)):
                    j.status, j.locked_by, j.locked_at, j.heartbeat_at, j.started_at = "running", self.id, now, now, now
                    j.attempts = (j.attempts or 0) + 1
                    out.append(Claimed(j.id, j.name, j.attempts, j.max_attempts, dict(j.payload or {})))
        return out

    # ------------------------------------------------------------------ Ausführung
    def execute(self, c: Claimed, ctx_holder: dict | None = None) -> str:
        """Führt einen geclaimten Job aus. Rückgabe: done | skipped | deferred | retry | dead | timeout."""
        spec = mjobs.REGISTRY.get(c.name)
        db = new_session()
        ctx = Ctx(job_id=c.id, attempt=c.attempts, name=c.name, db=db, payload=c.payload)
        if ctx_holder is not None:
            ctx_holder["ctx"] = ctx
        with self._rlock:
            if c.id in self._running:
                self._running[c.id].ctx = ctx
        t0 = time.monotonic()
        # Erfolg/Fehler meldet der Anbieter-Adapter selbst (mi.providers.base.with_retries).
        # Der Worker prüft nur vorab (ohne den Probelauf zu verbrauchen) und stellt bei offenem
        # Breaker zurück, statt Versuche zu verbrennen.
        cb = breaker(spec.provider) if spec and spec.provider else None
        ProviderError, NotConfigured, CircuitOpen = _provider_error_types()
        try:
            if spec is None:
                raise RuntimeError(f"Job {c.name!r} ist in diesem Worker nicht registriert")
            if spec.cost_category:
                from mi.platform import budget

                if not budget.allow(db, spec.cost_category, expensive="expensive" in (spec.tags or [])):
                    db.rollback()
                    return self._finish(c, ctx, "done", {"skipped": "budget",
                                                         "hinweis": "Budgetgrenze erreicht – Lauf ausgelassen"}, t0)
            if cb is not None and cb.state == "open":
                db.rollback()
                return self._defer(c, cb.next_attempt_at, f"Circuit Breaker {spec.provider} offen")
            result = spec.fn(ctx, dict(c.payload or {}))
            return self._finish(c, ctx, "done", result if isinstance(result, dict) else {}, t0)
        except Exception as exc:  # noqa: BLE001 - Jobfehler sind Daten
            try:
                db.rollback()
            except Exception:  # pragma: no cover
                log.debug("ignoriert (best effort)", exc_info=True)
            if ctx.cancelled:
                return "timeout"
            if NotConfigured and isinstance(exc, NotConfigured):
                return self._finish(c, ctx, "done", {"status": "nicht_konfiguriert", "reason": redact(str(exc))}, t0,
                                    use_ctx_session=False)
            if CircuitOpen and isinstance(exc, CircuitOpen):
                prov = getattr(exc, "provider", None) or (spec.provider if spec else None)
                until = breaker(prov).next_attempt_at if prov else None
                return self._defer(c, until, f"Circuit Breaker {prov} offen")
            retryable = True
            if ProviderError and isinstance(exc, ProviderError):
                retryable = bool(getattr(exc, "retryable", False))
            return self.fail(c, exc, retryable=retryable, duration_ms=int((time.monotonic() - t0) * 1000))
        finally:
            ctx.finished = True
            try:
                db.close()
            except Exception:  # pragma: no cover
                log.debug("ignoriert (best effort)", exc_info=True)

    def _finish(self, c: Claimed, ctx: Ctx, status: str, result: dict, t0: float, use_ctx_session: bool = True) -> str:
        """Bestätigt Fachdaten + Jobstatus atomar in der Job-Session."""
        with ctx.lock:
            if ctx.cancelled:
                ctx.db.rollback()
                return "timeout"
            db = ctx.db if use_ctx_session else new_session()
            try:
                job = db.get(Job, c.id)
                if job is None or job.status != "running" or job.locked_by != self.id:
                    # Job wurde inzwischen als verwaist/abgelaufen behandelt – Ergebnis verwerfen
                    db.rollback()
                    log.warning("Job %s nicht mehr im Besitz dieses Workers – Ergebnis verworfen", c.id)
                    return "timeout"
                now = utcnow()
                job.status = status
                job.finished_at = now
                job.duration_ms = int((time.monotonic() - t0) * 1000)
                job.result = clean(result or {})
                job.last_error = None if status == "done" else job.last_error
                job.locked_by = None
                bus.publish(db, "jobs", {"id": job.id, "name": job.name, "status": status,
                                         "attempts": job.attempts, "duration_ms": job.duration_ms})
                db.commit()
            except Exception:
                db.rollback()
                raise
            finally:
                if not use_ctx_session:
                    db.close()
            ctx.finished = True
        return "skipped" if (result or {}).get("skipped") else status

    def _defer(self, c: Claimed, until: datetime | None, reason: str) -> str:
        with session_scope() as db:
            job = db.get(Job, c.id)
            if job is not None and job.status == "running":
                job.status = "queued"
                job.attempts = max(0, (job.attempts or 1) - 1)  # kein Versuch verbraucht
                job.run_after = until or (utcnow() + timedelta(seconds=60))
                job.locked_by = None
                job.last_error = reason
        return "deferred"

    def fail(self, c: Claimed, exc: BaseException | str, *, retryable: bool = True, duration_ms: int | None = None) -> str:
        if isinstance(exc, BaseException):
            text = redact("".join(traceback.format_exception(type(exc), exc, exc.__traceback__))[-4000:])
            short = redact(f"{exc.__class__.__name__}: {exc}")[:300]
        else:
            text = short = redact(str(exc))[:4000]
        with session_scope() as db:
            job = db.get(Job, c.id)
            if job is None:
                return "dead"
            now = utcnow()
            job.last_error = text
            job.locked_by = None
            job.duration_ms = duration_ms
            if retryable and job.attempts < job.max_attempts:
                delay = mjobs.backoff_seconds(job.attempts)
                job.status = "queued"
                job.run_after = now + timedelta(seconds=delay)
                outcome = "retry"
            else:
                job.status = "dead"
                job.finished_at = now
                outcome = "dead"
                raise_alert(
                    db, category="system", kind="job_dead_letter", priority="hoch",
                    title=f"Job {job.name} im Dead-Letter",
                    message=(f"Der Job {job.name} ist nach {job.attempts} Versuch(en) endgültig fehlgeschlagen: "
                             f"{short}. Admin › Betrieb › Dead-Letter: erneut ausführen oder Ursache beheben."),
                    dedupe_key=f"job_dead:{job.name}", data={"job_id": job.id, "name": job.name},
                )
            bus.publish(db, "jobs", {"id": job.id, "name": job.name, "status": job.status, "attempts": job.attempts,
                                     "error": short})
        log.warning("Job %s (%s) fehlgeschlagen: %s -> %s", c.id, c.name, short, outcome)
        return outcome

    # ------------------------------------------------------------------ Überwachung
    def check_timeouts(self) -> int:
        n = 0
        now = time.monotonic()
        with self._rlock:
            items = list(self._running.items())
        for _jid, r in items:
            if r.ctx is None or r.ctx.finished or now - r.started <= r.timeout:
                continue
            with r.ctx.lock:
                if r.ctx.finished or r.ctx.cancelled:
                    continue
                r.ctx.cancelled = True
            self.fail(r.claimed, JobTimeout(f"Zeitüberschreitung nach {int(r.timeout)} s"), retryable=True)
            n += 1
        return n

    def beat(self) -> None:
        """Worker-Heartbeat + heartbeat_at der laufenden Jobs speichern."""
        now = utcnow()
        with self._rlock:
            running_ids = [jid for jid, r in self._running.items() if not (r.ctx and (r.ctx.cancelled or r.ctx.finished))]
        with session_scope() as db:
            hb = db.get(WorkerHeartbeat, self.id)
            if hb is None:
                hb = WorkerHeartbeat(worker_id=self.id, hostname=self.hostname, pid=os.getpid(), started_at=now,
                                     version=VERSION)
                db.add(hb)
            hb.last_seen_at = now
            hb.queues = self.queues()
            hb.running = len(running_ids)
            hb.scheduler = self.run_scheduler
            hb.stopped_at = None
            hb.info = {"modules": self.loaded}
            if running_ids:
                db.execute(update(Job).where(Job.id.in_(running_ids), Job.locked_by == self.id)
                           .values(heartbeat_at=now).execution_options(synchronize_session=False))

    def recover_orphans(self, now: datetime | None = None) -> int:
        """Laufende Jobs ohne frischen Heartbeat (Worker abgestürzt/neu gestartet) wieder einreihen."""
        now = now or utcnow()
        limit = now - timedelta(seconds=float(self.cfg.get("orphan_after_seconds", 90)))
        n = 0
        with session_scope() as db:
            rows = list(db.scalars(select(Job).where(Job.status == "running", Job.heartbeat_at < limit)))
            for job in rows:
                if job.locked_by == self.id and job.id in self._running:
                    continue
                prev = job.locked_by
                job.locked_by = None
                job.last_error = redact(f"Verwaist (Worker {prev} ohne Heartbeat) – erneut eingereiht")
                if job.attempts >= job.max_attempts:
                    job.status = "dead"
                    job.finished_at = now
                    raise_alert(db, category="system", kind="job_dead_letter", priority="hoch",
                                title=f"Job {job.name} im Dead-Letter",
                                message=f"Der Job {job.name} wurde mehrfach durch Worker-Ausfälle unterbrochen.",
                                dedupe_key=f"job_dead:{job.name}", data={"job_id": job.id})
                else:
                    job.status = "queued"
                    job.run_after = now
                n += 1
        if n:
            log.warning("%d verwaiste Jobs wieder eingereiht", n)
        return n

    def release_own(self) -> int:
        """Beim Herunterfahren: eigene, noch laufende Jobs sofort freigeben (Versuch zurückgeben)."""
        with self._rlock:
            ids = [jid for jid, r in self._running.items() if not (r.ctx and r.ctx.finished)]
            for jid in ids:
                r = self._running[jid]
                if r.ctx is not None:
                    with r.ctx.lock:
                        r.ctx.cancelled = True
        if not ids:
            return 0
        with session_scope() as db:
            for job in db.scalars(select(Job).where(Job.id.in_(ids), Job.status == "running", Job.locked_by == self.id)):
                job.status = "queued"
                job.attempts = max(0, job.attempts - 1)
                job.locked_by = None
                job.run_after = utcnow()
                job.last_error = "Worker heruntergefahren – erneut eingereiht"
        return len(ids)

    # ------------------------------------------------------------------ Schleife
    def _dispatch(self) -> int:
        started = 0
        for queue, size in self.queues().items():
            with self._rlock:
                busy = sum(1 for r in self._running.values()
                           if mjobs.REGISTRY.get(r.claimed.name) and mjobs.REGISTRY[r.claimed.name].queue == queue)
            free = size - busy
            if free <= 0:
                continue
            for c in self.claim(queue, free):
                spec = mjobs.REGISTRY.get(c.name)
                timeout = float(spec.timeout if spec else 300)
                r = Running(c, None, None, time.monotonic(), timeout)
                with self._rlock:
                    self._running[c.id] = r
                r.future = self._pool(queue, size).submit(self._run_job, c)
                started += 1
        return started

    def _run_job(self, c: Claimed) -> None:
        try:
            self.execute(c)
        except Exception:  # pragma: no cover - execute fängt selbst
            log.exception("Unerwarteter Fehler im Job %s", c.id)
        finally:
            with self._rlock:
                self._running.pop(c.id, None)

    def step(self) -> None:
        mono = time.monotonic()
        if mono - self._last_beat >= float(self.cfg.get("heartbeat_seconds", 10)):
            self._last_beat = mono
            try:
                self.beat()
            except Exception:
                log.exception("Heartbeat fehlgeschlagen")
        if self.run_scheduler and mono - self._last_tick >= float(self.cfg.get("scheduler_tick_seconds", 5)):
            self._last_tick = mono
            self.scheduler.tick()
        if mono - self._last_orphan >= 30:
            self._last_orphan = mono
            try:
                self.recover_orphans()
            except Exception:
                log.exception("Wiederaufnahme verwaister Jobs fehlgeschlagen")
        self.check_timeouts()
        try:
            self._dispatch()
        except Exception:
            log.exception("Claim fehlgeschlagen")

    def run_forever(self) -> None:
        log.info("Worker %s gestartet", self.id, extra={"queues": self.queues(), "scheduler": self.run_scheduler})
        poll = float(self.cfg.get("poll_seconds", 1.0))
        while not self._stop.is_set():
            self.step()
            self._stop.wait(poll)
        self._shutdown()

    def stop(self) -> None:
        self._stop.set()

    def _shutdown(self) -> None:
        grace = float(self.cfg.get("shutdown_grace_seconds", 30))
        deadline = time.monotonic() + grace
        while time.monotonic() < deadline:
            with self._rlock:
                if not self._running:
                    break
            time.sleep(0.2)
        released = self.release_own()
        for pool in self._pools.values():
            pool.shutdown(wait=False, cancel_futures=True)
        try:
            with session_scope() as db:
                hb = db.get(WorkerHeartbeat, self.id)
                if hb is not None:
                    hb.stopped_at = utcnow()
                    hb.running = 0
        except Exception:  # pragma: no cover
            log.debug("ignoriert (best effort)", exc_info=True)
        try:
            from mi.ops.circuit import flush_pending

            flush_pending(5)
        except Exception:  # pragma: no cover
            log.debug("ignoriert (best effort)", exc_info=True)
        log.info("Worker %s beendet (%d Jobs freigegeben)", self.id, released)

    def install_signals(self) -> None:
        def _handler(signum, _frame):
            log.info("Signal %s empfangen – fahre herunter", signum)
            self.stop()

        signal.signal(signal.SIGTERM, _handler)
        signal.signal(signal.SIGINT, _handler)

    # ------------------------------------------------------------------ Tests/CLI
    def run_once(self, now: datetime | None = None, max_jobs: int = 1000) -> dict:
        """Synchroner Durchlauf (Tests, `--once`): planen, alle fälligen Jobs inline ausführen."""
        created = self.scheduler.tick(now) if self.run_scheduler else []
        outcomes: dict[str, int] = {}
        done = 0
        while done < max_jobs:
            claimed_any = False
            for queue in self.queues():
                for c in self.claim(queue, 1, now=now):
                    claimed_any = True
                    spec = mjobs.REGISTRY.get(c.name)
                    with self._rlock:
                        self._running[c.id] = Running(c, None, None, time.monotonic(), float(spec.timeout if spec else 300))
                    try:
                        res = self.execute(c)
                    finally:
                        with self._rlock:
                            self._running.pop(c.id, None)
                    outcomes[res] = outcomes.get(res, 0) + 1
                    done += 1
            if not claimed_any:
                break
        return {"enqueued": created, "outcomes": outcomes}
