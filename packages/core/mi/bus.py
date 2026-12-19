"""Ereignisbus für Live-Updates (SSE-Stream mit Sequenznummern, Kap. 05).

Vertrag:
    from mi.bus import publish
    seq = publish(db, "quotes", {"instrument_id": 5, "price": 101.2, ...})

* Jede Veröffentlichung schreibt eine Zeile in `stream_events` (monoton steigende seq).
  Der API-Stream (GET /v1/stream, SSE) liefert Ereignisse mit `id: <seq>`; beim
  Reconnect sendet der Browser Last-Event-ID und erhält alle verpassten Ereignisse
  (bzw. ein `resync`, falls die Aufbewahrung überschritten ist).
* Kanäle: quotes, alerts, jobs, rankings, news, analyses, system, portfolio.
* Payloads müssen JSON-sicher sein (mi.util.clean) und dürfen keine Geheimnisse enthalten.
* Wird innerhalb der Transaktion des Aufrufers geschrieben (flush, kein Commit).
"""
from __future__ import annotations

import logging
from datetime import timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from .models import StreamEvent, utcnow
from .util import clean

log = logging.getLogger(__name__)

CHANNELS = {"quotes", "alerts", "jobs", "rankings", "news", "analyses", "system", "portfolio"}
RETENTION = timedelta(hours=6)


def publish(db: Session, channel: str, payload: dict) -> int:
    if channel not in CHANNELS:
        raise ValueError(f"unbekannter Kanal {channel!r}")
    ev = StreamEvent(channel=channel, payload=clean(payload), ts=utcnow())
    db.add(ev)
    db.flush()
    return int(ev.seq)


def since(db: Session, seq: int, channels: set[str] | None = None, limit: int = 1000) -> list[StreamEvent]:
    q = select(StreamEvent).where(StreamEvent.seq > seq).order_by(StreamEvent.seq).limit(limit)
    if channels:
        q = q.where(StreamEvent.channel.in_(channels))
    return list(db.scalars(q))


def latest_seq(db: Session) -> int:
    return int(db.scalar(select(func.max(StreamEvent.seq))) or 0)


def oldest_seq(db: Session) -> int:
    return int(db.scalar(select(func.min(StreamEvent.seq))) or 0)


def prune(db: Session) -> int:
    res = db.execute(delete(StreamEvent).where(StreamEvent.ts < utcnow() - RETENTION))
    return res.rowcount or 0
