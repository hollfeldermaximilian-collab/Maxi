"""Gemeinsame SSE-Verteilung je API-Prozess (Live-Stream für viele gleichzeitige Verbindungen).

Ein Poller liest `stream_events` alle `POLL_SECONDS` (Standard 0,25 s) EINMAL für alle Verbindungen,
serialisiert jedes Ereignis genau einmal und verteilt es an die Abonnenten. Die DB-Last ist damit
unabhängig von der Zahl der Verbindungen (4 Abfragen/s je Prozess statt 1 Abfrage/s je Verbindung).

Gegendruck: Jede Verbindung hat eine geordnete Warteschlange. Kurs-Ereignisse desselben Instruments
ersetzen ältere, noch nicht gesendete Stände (langsame Clients verlieren Zwischenstände, nicht die
Verbindung). Läuft die Warteschlange mit anderen Ereignissen über, bekommt der Client `resync`
und lädt einen frischen Snapshot. Die Reihenfolge nach Sequenz bleibt immer erhalten.

Nachholen nach Reconnect: aus dem Ringpuffer (letzte `RING_SIZE` Ereignisse), sonst aus der DB.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import time
from collections import Counter, OrderedDict, deque
from dataclasses import dataclass, field

from mi import bus
from mi.data.live_access import PRIVATE_CHANNELS, Viewer, event_visible, quote_visible, redact_payload
from mi.db import session_scope
from mi.util import clean, iso
from starlette.concurrency import run_in_threadpool

log = logging.getLogger("mi_api.stream")


def _env_float(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name, default))
    except ValueError:
        return default


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except ValueError:
        return default


POLL_SECONDS = _env_float("STREAM_POLL_SECONDS", 0.25)
RING_SIZE = _env_int("STREAM_RING_SIZE", 20000)
MAX_PENDING = _env_int("STREAM_MAX_PENDING", 500)  # Nicht-Kurs-Ereignisse je Verbindung bis resync
IDLE_STOP_SECONDS = 60.0
FETCH_LIMIT = 2000


def max_per_ip() -> int:
    return _env_int("STREAM_MAX_PER_IP", 30)  # Mobilfunk-CGNAT/Büros teilen sich IPs


def max_connections() -> int:
    return _env_int("STREAM_MAX_CONNECTIONS", 2000)


def sse(data: dict, event: str | None = None, id_: int | None = None) -> str:
    lines = []
    if event:
        lines.append(f"event: {event}")
    if id_ is not None:
        lines.append(f"id: {id_}")
    payload = json.dumps(clean(data), ensure_ascii=False, separators=(",", ":"))
    lines.append(f"data: {payload}")
    return "\n".join(lines) + "\n\n"


@dataclass
class Event:
    """Ein Ereignis, einmal serialisiert, mit vorab berechneter Sichtbarkeit."""
    seq: int
    channel: str
    payload: dict
    chunk: str
    instrument_id: int | None = None
    quote_public: bool = True  # Besucher/Mitglieder dürfen den Kurs sehen (Lizenz)
    redacted_chunk: str | None = None  # geschwärzte Fassung für Nicht-Privilegierte (nur wenn nicht öffentlich)

    @classmethod
    def build(cls, seq: int, channel: str, ts, payload: dict | None) -> Event:
        payload = payload or {}
        iid = payload.get("instrument_id") if channel == "quotes" else None
        try:
            iid = int(iid) if iid is not None else None
        except (TypeError, ValueError):
            iid = None
        ts_iso = iso(ts) if ts is not None else None
        chunk = sse({"seq": seq, "channel": channel, "ts": ts_iso, "data": payload}, id_=seq)
        if channel == "quotes":  # Sichtbarkeit vorab berechnet; Nutzdaten nur noch als Chunk (spart Speicher)
            public = quote_visible(None, payload)
            redacted = None
            if not public:  # Schranke für alle Nicht-Privilegierten gleich (Besucher wie Mitglieder)
                redacted = sse({"seq": seq, "channel": channel, "ts": ts_iso, "data": redact_payload(payload, None)},
                               id_=seq)
            return cls(seq=seq, channel=channel, payload={}, chunk=chunk, instrument_id=iid,
                       quote_public=public, redacted_chunk=redacted)
        return cls(seq=seq, channel=channel, payload=payload, chunk=chunk)


@dataclass(eq=False)
class Subscriber:
    viewer: Viewer
    channels: set[str]
    ids: set[int]
    ip: str | None = None
    max_pending: int = MAX_PENDING
    pending: OrderedDict = field(default_factory=OrderedDict)
    overflow: bool = False
    dropped: int = 0
    sent: int = 0
    _wake: asyncio.Event = field(default_factory=asyncio.Event)
    _others: int = 0
    _redacted: set = field(default_factory=set)  # Instrumente, deren gesperrter Zustand schon gemeldet ist

    def wants(self, ev: Event) -> bool:
        if ev.channel not in self.channels:
            return False
        if ev.channel == "quotes":
            return not (self.ids and (ev.instrument_id is None or ev.instrument_id not in self.ids))
        if ev.channel in PRIVATE_CHANNELS or ev.channel == "system":
            # private Kanäle: nur Ereignisse mit eigener data.user_id (ohne user_id nur Inhaber/Admin)
            return event_visible(self.viewer, ev.channel, ev.payload)
        return True

    def chunk_for(self, ev: Event) -> str | None:
        """Was dieser Abonnent von `ev` bekommt (None = nichts).

        Kurse ohne Anzeigelizenz gehen an Nicht-Privilegierte nur geschwärzt und nur beim Wechsel in den
        gesperrten Zustand (keine sekündlichen Leer-Ereignisse); Werte werden nie übertragen.
        """
        if not self.wants(ev):
            return None
        if ev.channel != "quotes" or self.viewer.privileged or ev.quote_public:
            if ev.instrument_id is not None:
                self._redacted.discard(ev.instrument_id)
            return ev.chunk
        if ev.redacted_chunk is None or ev.instrument_id in self._redacted:
            return None
        if ev.instrument_id is not None:
            self._redacted.add(ev.instrument_id)
        return ev.redacted_chunk

    def offer(self, ev: Event) -> None:
        if self.overflow:
            return
        chunk = self.chunk_for(ev)
        if chunk is None:
            return
        if ev.channel == "quotes" and ev.instrument_id is not None:
            key = ("q", ev.instrument_id)
            if key in self.pending:  # älterer, noch nicht gesendeter Stand wird ersetzt
                del self.pending[key]
                self.dropped += 1
        else:
            key = ("e", ev.seq)
            self._others += 1
            if self._others > self.max_pending:
                self.overflow = True
                self.pending.clear()
                self._wake.set()
                return
        self.pending[key] = chunk
        self._wake.set()

    def take(self) -> list[str]:
        out = list(self.pending.values())
        self.pending.clear()
        self._others = 0
        self._wake.clear()
        self.sent += len(out)
        return out

    async def wait(self, timeout: float) -> list[str]:
        if not self.pending and not self.overflow:
            try:
                await asyncio.wait_for(self._wake.wait(), timeout=timeout)
            except TimeoutError:
                return []
        return self.take()


class StreamHub:
    """Verteiler je API-Prozess. Wird beim ersten Abonnenten im laufenden Event-Loop gestartet."""

    def __init__(self, poll_seconds: float = POLL_SECONDS, ring_size: int = RING_SIZE):
        self.poll_seconds = poll_seconds
        self.subs: set[Subscriber] = set()
        self.by_ip: Counter = Counter()
        self.ring: deque[Event] = deque(maxlen=ring_size)
        self.last_seq: int | None = None
        self._task: asyncio.Task | None = None
        self._loop: asyncio.AbstractEventLoop | None = None
        self._idle_since: float | None = None
        self.stats = {"polls": 0, "events": 0, "deliveries": 0, "errors": 0, "started_at": None,
                      "last_poll_ms": 0.0, "max_poll_ms": 0.0}

    # ------------------------------------------------------------------ Lebenszyklus
    def _ensure_running(self) -> None:
        loop = asyncio.get_running_loop()
        if self._loop is not loop or self._task is None or self._task.done():
            if self._loop is not loop:
                self.ring.clear()
                self.last_seq = None
            self._loop = loop
            self._task = loop.create_task(self._run(), name="sse-hub")
            self.stats["started_at"] = time.time()

    async def _init_seq(self) -> int:
        if self.last_seq is None:
            def latest() -> int:
                with session_scope() as db:
                    return bus.latest_seq(db)
            seq = await run_in_threadpool(latest)
            if self.last_seq is None:  # kein anderer Aufrufer war schneller
                self.last_seq = seq
        return int(self.last_seq)

    def can_accept(self, ip: str | None) -> str | None:
        """None = ok, sonst Grund ("ip" | "gesamt")."""
        if len(self.subs) >= max_connections():
            return "gesamt"
        if ip and self.by_ip[ip] >= max_per_ip():
            return "ip"
        return None

    async def register(self, sub: Subscriber) -> int:
        """Nimmt den Abonnenten auf und gibt die Sequenz zurück, ab der er live beliefert wird."""
        self._ensure_running()  # setzt bei neuem Event-Loop den Zustand zurück – daher zuerst
        await self._init_seq()
        start = int(self.last_seq or 0)  # ohne await bis zur Aufnahme: lückenlos ab hier
        self.subs.add(sub)
        if sub.ip:
            self.by_ip[sub.ip] += 1
        self._idle_since = None
        return start

    def unregister(self, sub: Subscriber) -> None:
        if sub in self.subs:
            self.subs.discard(sub)
            if sub.ip:
                self.by_ip[sub.ip] -= 1
                if self.by_ip[sub.ip] <= 0:
                    del self.by_ip[sub.ip]
        if not self.subs:
            self._idle_since = time.monotonic()

    # ------------------------------------------------------------------ Poller
    def _fetch(self, after: int) -> list[Event]:
        with session_scope() as db:
            rows = bus.since(db, after, None, limit=FETCH_LIMIT)
            return [Event.build(int(r.seq), r.channel, r.ts, r.payload) for r in rows]

    async def poll_once(self) -> int:
        after = await self._init_seq()
        t0 = time.perf_counter()
        events = await run_in_threadpool(self._fetch, after)
        ms = (time.perf_counter() - t0) * 1000
        self.stats["polls"] += 1
        self.stats["last_poll_ms"] = round(ms, 2)
        self.stats["max_poll_ms"] = round(max(self.stats["max_poll_ms"], ms), 2)
        for ev in events:
            if self.last_seq is not None and ev.seq <= self.last_seq:
                continue
            self.last_seq = ev.seq
            self.ring.append(ev)
            self.stats["events"] += 1
            for sub in tuple(self.subs):
                before = len(sub.pending)
                sub.offer(ev)
                if len(sub.pending) != before or sub.overflow:
                    self.stats["deliveries"] += 1
        return len(events)

    async def _run(self) -> None:
        while True:
            try:
                n = await self.poll_once()
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001 – Poller darf nie sterben
                self.stats["errors"] += 1
                log.exception("SSE-Poller: Fehler beim Lesen der Ereignisse")
                n = 0
            if not self.subs and self._idle_since is not None and \
                    time.monotonic() - self._idle_since > IDLE_STOP_SECONDS:
                self._task = None
                self.last_seq = None  # beim Neustart ab aktuellem Stand, Ring verwerfen
                self.ring.clear()
                return
            if n >= FETCH_LIMIT:
                continue  # Rückstau sofort weiter abarbeiten
            await asyncio.sleep(self.poll_seconds)

    # ------------------------------------------------------------------ Nachholen
    def from_ring(self, since: int, until: int) -> list[Event] | None:
        """Ereignisse (since, until] aus dem Ring – None, wenn der Ring sie nicht lückenlos enthält."""
        if since >= until:
            return []
        if not self.ring:
            return None
        oldest = self.ring[0].seq
        if since + 1 < oldest:
            return None
        return [e for e in self.ring if since < e.seq <= until]

    def snapshot_stats(self) -> dict:
        return {**self.stats, "subscribers": len(self.subs), "ips": len(self.by_ip), "ring": len(self.ring),
                "last_seq": self.last_seq, "running": bool(self._task and not self._task.done()),
                "poll_seconds": self.poll_seconds, "max_per_ip": max_per_ip(), "max_connections": max_connections()}


def get_hub(app) -> StreamHub:
    hub = getattr(app.state, "stream_hub", None)
    if hub is None:
        hub = StreamHub()
        app.state.stream_hub = hub
    return hub
