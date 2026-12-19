"""Circuit Breaker je Datenanbieter (Kap. 17).

    from mi.ops.circuit import breaker
    cb = breaker("finnhub")
    if not cb.allow():
        ...  # Anbieter gesperrt bis cb.next_attempt_at – letzten gültigen Wert mit Alter zeigen
    try:
        data = call()
        cb.success()
    except ProviderError as exc:
        cb.failure(str(exc))

Zustände: closed -> (failure_threshold Fehler in Folge) -> open -> (Abkühlzeit) -> half_open
(genau ein Probeaufruf) -> closed bei Erfolg bzw. open mit verdoppelter Abkühlzeit.
Der Zustand wird prozessübergreifend in `circuit_states` gespeichert. Schreibzugriffe
erfolgen asynchron in einem Hintergrund-Thread, damit ein Job mit offener
SQLite-Schreibtransaktion sich nicht selbst blockiert.
"""
from __future__ import annotations

import logging
import queue
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timedelta

from ..db import session_scope
from ..models import utcnow

log = logging.getLogger(__name__)

_REFRESH_SECONDS = 10.0


@dataclass
class _Snapshot:
    provider: str
    state: str = "closed"
    failures: int = 0
    opens: int = 0
    total_opens: int = 0
    opened_at: datetime | None = None
    next_attempt_at: datetime | None = None
    last_failure_at: datetime | None = None
    last_error: str | None = None


def _cfg() -> dict:
    try:
        from . import config

        return config.get()["circuit"]
    except Exception:  # pragma: no cover - Einstellungen nicht verfügbar
        return {"failure_threshold": 5, "cooldown_seconds": 60, "max_cooldown_seconds": 1800}


class CircuitBreaker:
    def __init__(self, provider: str):
        self.provider = provider
        self._lock = threading.Lock()
        self._snap = _Snapshot(provider)
        self._loaded_at = 0.0
        self._half_open_inflight = False

    # ------------------------------------------------------------------ Zustand
    def _maybe_refresh(self) -> None:
        if time.monotonic() - self._loaded_at < _REFRESH_SECONDS:
            return
        self._loaded_at = time.monotonic()
        try:
            from ..models_ops import CircuitState

            with session_scope() as s:
                row = s.get(CircuitState, self.provider)
                if row is not None:
                    self._snap = _Snapshot(
                        provider=row.provider, state=row.state, failures=row.failures, opens=row.opens,
                        total_opens=row.total_opens, opened_at=row.opened_at, next_attempt_at=row.next_attempt_at,
                        last_failure_at=row.last_failure_at, last_error=row.last_error,
                    )
        except Exception as exc:  # Tabelle fehlt (frische DB) oder DB gesperrt: In-Memory-Zustand behalten
            log.debug("Circuit-Zustand %s nicht lesbar: %s", self.provider, exc.__class__.__name__)

    @property
    def state(self) -> str:
        with self._lock:
            self._maybe_refresh()
            return self._effective_state(utcnow())

    @property
    def next_attempt_at(self) -> datetime | None:
        with self._lock:
            return self._snap.next_attempt_at

    def _effective_state(self, now: datetime) -> str:
        s = self._snap
        if s.state == "open" and s.next_attempt_at is not None and now >= s.next_attempt_at:
            return "half_open"
        return s.state

    def snapshot(self) -> dict:
        with self._lock:
            self._maybe_refresh()
            s = self._snap
            return {
                "provider": s.provider, "state": self._effective_state(utcnow()), "failures": s.failures,
                "opens": s.opens, "total_opens": s.total_opens,
                "opened_at": _iso(s.opened_at), "next_attempt_at": _iso(s.next_attempt_at),
                "last_failure_at": _iso(s.last_failure_at), "last_error": s.last_error,
            }

    # ------------------------------------------------------------------ API
    def allow(self) -> bool:
        with self._lock:
            self._maybe_refresh()
            now = utcnow()
            st = self._effective_state(now)
            if st == "closed":
                return True
            if st == "half_open":
                if self._half_open_inflight:
                    return False
                self._half_open_inflight = True
                if self._snap.state != "half_open":
                    self._snap.state = "half_open"
                    self._persist()
                return True
            return False

    def success(self) -> None:
        with self._lock:
            changed = self._snap.state != "closed" or self._snap.failures != 0
            self._snap.state = "closed"
            self._snap.failures = 0
            self._snap.opens = 0
            self._snap.next_attempt_at = None
            self._half_open_inflight = False
            if changed:
                log.info("Circuit %s geschlossen", self.provider)
                self._persist()

    def failure(self, error: str | None = None) -> None:
        cfg = _cfg()
        with self._lock:
            now = utcnow()
            s = self._snap
            s.failures += 1
            s.last_failure_at = now
            s.last_error = _redact(error)[:500] if error else None
            if s.state == "half_open" or s.failures >= int(cfg["failure_threshold"]):
                s.opens += 1
                s.total_opens += 1
                cooldown = min(float(cfg["max_cooldown_seconds"]), float(cfg["cooldown_seconds"]) * 2 ** (s.opens - 1))
                s.state = "open"
                s.opened_at = now
                s.next_attempt_at = now + timedelta(seconds=cooldown)
                log.warning("Circuit %s geöffnet für %.0f s", self.provider, cooldown)
            self._half_open_inflight = False
            self._persist()

    def reset(self) -> None:
        with self._lock:
            self._snap = _Snapshot(self.provider)
            self._half_open_inflight = False
            self._persist()

    # ------------------------------------------------------------------ Persistenz
    def _persist(self) -> None:
        snap = _Snapshot(**vars(self._snap))
        self._loaded_at = time.monotonic()
        _writer.submit(snap)


def _iso(dt: datetime | None) -> str | None:
    return dt.isoformat() + "Z" if dt else None


def _redact(text: str) -> str:
    try:
        from .logging import redact

        return redact(text)
    except Exception:  # pragma: no cover
        return text


class _Writer:
    """Serialisiert Zustandsänderungen in einem Daemon-Thread (letzter Stand gewinnt)."""

    def __init__(self) -> None:
        self._q: queue.Queue[_Snapshot | None] = queue.Queue()
        self._thread: threading.Thread | None = None
        self._lock = threading.Lock()
        self._pending = 0
        self._cv = threading.Condition()

    def submit(self, snap: _Snapshot) -> None:
        with self._cv:
            self._pending += 1
        self._q.put(snap)
        with self._lock:
            if self._thread is None or not self._thread.is_alive():
                self._thread = threading.Thread(target=self._run, name="circuit-writer", daemon=True)
                self._thread.start()

    def _run(self) -> None:
        while True:
            snap = self._q.get()
            if snap is None:
                return
            try:
                _write(snap)
            except Exception as exc:
                log.warning("Circuit-Zustand %s nicht gespeichert: %s", snap.provider, exc.__class__.__name__)
            finally:
                with self._cv:
                    self._pending -= 1
                    self._cv.notify_all()

    def flush(self, timeout: float = 10.0) -> bool:
        deadline = time.monotonic() + timeout
        with self._cv:
            while self._pending > 0:
                left = deadline - time.monotonic()
                if left <= 0:
                    return False
                self._cv.wait(left)
        return True


def _write(snap: _Snapshot) -> None:
    from ..models_ops import CircuitState

    with session_scope() as s:
        row = s.get(CircuitState, snap.provider)
        if row is None:
            row = CircuitState(provider=snap.provider)
            s.add(row)
        row.state = snap.state
        row.failures = snap.failures
        row.opens = snap.opens
        row.total_opens = snap.total_opens
        row.opened_at = snap.opened_at
        row.next_attempt_at = snap.next_attempt_at
        row.last_failure_at = snap.last_failure_at
        row.last_error = snap.last_error
        row.updated_at = utcnow()


_writer = _Writer()
_breakers: dict[str, CircuitBreaker] = {}
_breakers_lock = threading.Lock()


def breaker(provider: str) -> CircuitBreaker:
    with _breakers_lock:
        cb = _breakers.get(provider)
        if cb is None:
            cb = _breakers[provider] = CircuitBreaker(provider)
        return cb


def flush_pending(timeout: float = 10.0) -> bool:
    """Wartet, bis alle Zustandsänderungen gespeichert sind (Tests, Herunterfahren)."""
    return _writer.flush(timeout)


def reset_registry() -> None:
    """Nur Tests: vergisst alle In-Memory-Breaker."""
    flush_pending()
    with _breakers_lock:
        _breakers.clear()


def all_states() -> list[dict]:
    """Alle bekannten Breaker (gespeichert + im Prozess)."""
    from sqlalchemy import select

    from ..models_ops import CircuitState

    names: set[str] = set(_breakers)
    try:
        with session_scope() as s:
            names |= set(s.scalars(select(CircuitState.provider)))
    except Exception:  # pragma: no cover
        log.debug("ignoriert (best effort)", exc_info=True)
    return [breaker(n).snapshot() for n in sorted(names)]
