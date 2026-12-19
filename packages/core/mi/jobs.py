"""Job-Registry und Einreihen in die persistente Queue (Kap. 17).

Vertrag (docs/CONTRACTS.md, Abschnitt "Jobs"):

    from mi.jobs import job, Every, Cron, JobContext, enqueue

    @job("markets.overview", queue="analysis", schedule=Every(seconds=900, setting="market_analysis"),
         timeout=300, market_hours=None)
    def build_overview(ctx: JobContext, payload: dict) -> dict:
        ...
        return {"rows": 12}

* Fachbereiche registrieren Jobs in `mi/<bereich>/jobs.py`; der Worker importiert
  die Module aus `JOB_MODULES`.
* Jobs müssen idempotent sein: gleiche Eingaben -> gleiches Ergebnis, keine Duplikate.
* Der Scheduler erzeugt je Fälligkeit genau einen Job mit
  idem_key = f"{name}@{slot_iso}" (eindeutiger Index -> keine Doppeljobs).
* Ausführung, Locking (SKIP LOCKED), Retry mit exp. Backoff + Jitter, Dead-Letter,
  Heartbeats und Circuit Breaker implementiert der Worker (services/worker).
"""
from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Protocol

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .models import Job, utcnow

log = logging.getLogger(__name__)

# Module, die der Worker beim Start importiert (fehlende werden übersprungen).
JOB_MODULES = [
    "mi.ops.jobs",
    "mi.data.jobs",
    "mi.data.reconcile",
    "mi.markets.jobs",
    "mi.instruments.jobs",
    "mi.scoring.jobs",
    "mi.ai.jobs",
    "mi.news.jobs",
    "mi.macro.jobs",
    "mi.reports.jobs",
    "mi.portfolio.jobs",
    "mi.alerts.jobs",
    "mi.strategy.jobs",
    "mi.platform.jobs",
]


@dataclass(frozen=True)
class Every:
    """Festes Intervall. `setting`: Schlüssel in settings_store "intervals" (überschreibt seconds)."""
    seconds: int
    setting: str | None = None
    jitter_seconds: int = 0


@dataclass(frozen=True)
class Cron:
    """Cron-Ausdruck (5 Felder) in Zeitzone `tz`, z. B. Cron("0 7 * * 1-5", tz="Europe/Berlin")."""
    expr: str
    tz: str = "Europe/Berlin"


@dataclass(frozen=True)
class OnEvent:
    """Ereignisgesteuert: Job wird von anderen Jobs per enqueue() ausgelöst (kein Zeitplan)."""
    description: str = ""


Schedule = Every | Cron | OnEvent | None


class JobContext(Protocol):
    job_id: int
    attempt: int
    name: str
    db: Session  # eigene Session des Jobs; Commit übernimmt der Worker nach Erfolg

    def heartbeat(self) -> None: ...
    def log(self, msg: str, **fields: Any) -> None: ...


JobFn = Callable[[JobContext, dict], dict | None]


@dataclass
class JobSpec:
    name: str
    fn: JobFn
    queue: str = "default"  # market | analysis | llm | io | default
    schedule: Schedule = None
    timeout: int = 300
    max_attempts: int = 5
    priority: int = 5  # kleiner = wichtiger
    # None = immer; "any" = nur wenn irgendein relevanter Markt geöffnet; MIC-Liste = nur wenn einer davon offen
    market_hours: str | list[str] | None = None
    provider: str | None = None  # für Circuit Breaker / Budget
    cost_category: str | None = None  # daten | ki – Budgetprüfung vor Start
    description: str = ""
    tags: list[str] = field(default_factory=list)


REGISTRY: dict[str, JobSpec] = {}


def job(name: str, **kwargs: Any) -> Callable[[JobFn], JobFn]:
    def deco(fn: JobFn) -> JobFn:
        if name in REGISTRY and REGISTRY[name].fn is not fn:
            raise ValueError(f"Job {name!r} ist doppelt registriert")
        REGISTRY[name] = JobSpec(name=name, fn=fn, **kwargs)
        return fn

    return deco


def enqueue(
    db: Session,
    name: str,
    payload: dict | None = None,
    *,
    idem_key: str | None = None,
    run_after: datetime | None = None,
    priority: int | None = None,
    max_attempts: int | None = None,
) -> Job | None:
    """Reiht einen Job idempotent ein. Gibt den neuen oder bestehenden Job zurück.

    Ohne idem_key wird ein minutengenauer Schlüssel erzeugt (verhindert Doppelklicks).
    Commit erfolgt durch den Aufrufer bzw. hier über einen Savepoint.
    """
    spec = REGISTRY.get(name)
    now = utcnow()
    key = idem_key or f"{name}@{now.strftime('%Y-%m-%dT%H:%M')}:{_payload_key(payload)}"
    existing = db.scalar(select(Job).where(Job.idem_key == key))
    if existing is not None:
        return existing
    row = Job(
        name=name,
        idem_key=key,
        payload=payload or {},
        queue=spec.queue if spec else "default",
        priority=priority if priority is not None else (spec.priority if spec else 5),
        max_attempts=max_attempts if max_attempts is not None else (spec.max_attempts if spec else 5),
        run_after=run_after or now,
        status="queued",
    )
    try:
        with db.begin_nested():
            db.add(row)
    except IntegrityError:
        return db.scalar(select(Job).where(Job.idem_key == key))
    return row


def _payload_key(payload: dict | None) -> str:
    if not payload:
        return "-"
    import hashlib
    import json

    return hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()[:12]


def backoff_seconds(attempt: int, base: float = 5.0, cap: float = 1800.0) -> float:
    """Exponentieller Backoff mit vollem Jitter (Kap. 17)."""
    import random

    return random.uniform(0, min(cap, base * (2 ** max(0, attempt - 1))))


def next_slot(now: datetime, seconds: int) -> datetime:
    """Beginn des aktuellen Intervall-Slots (für idem_key des Schedulers)."""
    epoch = datetime(1970, 1, 1)
    n = int((now - epoch).total_seconds()) // seconds
    return epoch + timedelta(seconds=n * seconds)
