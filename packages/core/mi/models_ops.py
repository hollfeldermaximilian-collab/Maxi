"""Betriebstabellen (F-OPS): Worker-Heartbeats, Circuit-Breaker-Zustände, Zeitplan-Zustände."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import utcnow


class WorkerHeartbeat(Base):
    __tablename__ = "worker_heartbeats"
    worker_id: Mapped[str] = mapped_column(String(96), primary_key=True)  # host:pid:zufall
    hostname: Mapped[str] = mapped_column(String(128))
    pid: Mapped[int] = mapped_column(Integer)
    started_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    queues: Mapped[dict] = mapped_column(JSON, default=dict)  # Queue -> Parallelität
    running: Mapped[int] = mapped_column(Integer, default=0)
    scheduler: Mapped[bool] = mapped_column(Boolean, default=True)
    version: Mapped[str | None] = mapped_column(String(32))
    stopped_at: Mapped[datetime | None] = mapped_column(DateTime)
    info: Mapped[dict] = mapped_column(JSON, default=dict)  # geladene/fehlende Jobmodule


class CircuitState(Base):
    __tablename__ = "circuit_states"
    provider: Mapped[str] = mapped_column(String(32), primary_key=True)
    state: Mapped[str] = mapped_column(String(12), default="closed")  # closed | open | half_open
    failures: Mapped[int] = mapped_column(Integer, default=0)  # aufeinanderfolgende Fehler
    opens: Mapped[int] = mapped_column(Integer, default=0)  # Öffnungen in Folge (für Abkühlzeit)
    total_opens: Mapped[int] = mapped_column(Integer, default=0)
    opened_at: Mapped[datetime | None] = mapped_column(DateTime)
    next_attempt_at: Mapped[datetime | None] = mapped_column(DateTime)
    last_failure_at: Mapped[datetime | None] = mapped_column(DateTime)
    last_error: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ScheduleState(Base):
    __tablename__ = "schedule_states"
    name: Mapped[str] = mapped_column(String(64), primary_key=True)  # Jobname
    last_slot: Mapped[datetime | None] = mapped_column(DateTime)  # zuletzt bediente Fälligkeit
    last_enqueued_at: Mapped[datetime | None] = mapped_column(DateTime)
    last_job_id: Mapped[int | None] = mapped_column(Integer)
    last_skip_reason: Mapped[str | None] = mapped_column(String(64))  # markt_geschlossen | pausiert | deaktiviert
    next_run_at: Mapped[datetime | None] = mapped_column(DateTime)
    paused: Mapped[bool] = mapped_column(Boolean, default=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
