"""Gemeinsame Grundlagen für alle Datenanbieter.

* einheitliche Fehlerklasse
* Ratenbegrenzung je Anbieter (Token-Bucket)
* Wiederholungen mit exponentiellem Backoff
* Nutzungsstatistik (Aufrufe, Fehler, Kosten) für das Admin-Dashboard
"""
from __future__ import annotations

import logging
import random
import threading
import time
from collections import defaultdict
from datetime import date
from typing import Any, Callable

import httpx

from ..util import utcnow

log = logging.getLogger("providers")

USER_AGENT = "Boersenterminal/1.0 (self-hosted, private use)"


class ProviderError(Exception):
    def __init__(self, provider: str, message: str, status: int | None = None, retryable: bool = False):
        super().__init__(f"{provider}: {message}")
        self.provider = provider
        self.status = status
        self.retryable = retryable


class NotConfigured(ProviderError):
    def __init__(self, provider: str, what: str):
        super().__init__(provider, f"nicht konfiguriert ({what})")


class RateLimiter:
    """Einfacher Token-Bucket: höchstens `per_minute` Aufrufe pro Minute."""

    def __init__(self, per_minute: float, burst: int | None = None):
        self.rate = per_minute / 60.0
        self.capacity = burst or max(1, int(per_minute // 6) or 1)
        self.tokens = float(self.capacity)
        self.last = time.monotonic()
        self.lock = threading.Lock()

    def acquire(self, timeout: float = 120.0) -> None:
        deadline = time.monotonic() + timeout
        while True:
            with self.lock:
                now = time.monotonic()
                self.tokens = min(self.capacity, self.tokens + (now - self.last) * self.rate)
                self.last = now
                if self.tokens >= 1:
                    self.tokens -= 1
                    return
                wait = (1 - self.tokens) / self.rate
            if time.monotonic() + wait > deadline:
                raise ProviderError("ratelimit", "Wartezeit für Ratenbegrenzung überschritten", retryable=True)
            time.sleep(min(wait, 5.0))


# --------------------------------------------------------------------------- Nutzungsstatistik
class _Usage:
    def __init__(self):
        self.lock = threading.Lock()
        self.buf: dict[tuple[str, date], dict[str, Any]] = defaultdict(
            lambda: {"calls": 0, "errors": 0, "cost": 0.0, "in": 0, "out": 0, "last_error": None, "last": None}
        )

    def record(self, provider: str, ok: bool, error: str | None = None, cost: float = 0.0,
               input_tokens: int = 0, output_tokens: int = 0) -> None:
        with self.lock:
            b = self.buf[(provider, date.today())]
            b["calls"] += 1
            b["cost"] += cost
            b["in"] += input_tokens
            b["out"] += output_tokens
            b["last"] = utcnow()
            if not ok:
                b["errors"] += 1
                b["last_error"] = (error or "")[:500]

    def flush(self) -> None:
        from ..db import session_scope
        from ..models import ApiUsage

        with self.lock:
            items = dict(self.buf)
            self.buf.clear()
        if not items:
            return
        with session_scope() as s:
            for (prov, day), b in items.items():
                row = s.get(ApiUsage, (prov, day))
                if row is None:
                    row = ApiUsage(provider=prov, day=day, calls=0, errors=0, est_cost=0.0, input_tokens=0, output_tokens=0)
                    s.add(row)
                row.calls += b["calls"]
                row.errors += b["errors"]
                row.est_cost += b["cost"]
                row.input_tokens += b["in"]
                row.output_tokens += b["out"]
                row.last_call_at = b["last"]
                if b["last_error"]:
                    row.last_error = b["last_error"]

    def pending_cost_today(self, provider: str) -> float:
        with self.lock:
            b = self.buf.get((provider, date.today()))
            return b["cost"] if b else 0.0


usage = _Usage()


def with_retries(provider: str, fn: Callable[[], Any], attempts: int = 3, base_delay: float = 1.0) -> Any:
    last: Exception | None = None
    for i in range(attempts):
        try:
            res = fn()
            usage.record(provider, True)
            return res
        except ProviderError as exc:
            last = exc
            usage.record(provider, False, str(exc))
            if not exc.retryable:
                raise
        except (httpx.TimeoutException, httpx.TransportError) as exc:
            last = ProviderError(provider, f"Netzwerkfehler: {exc.__class__.__name__}", retryable=True)
            usage.record(provider, False, str(last))
        except Exception as exc:  # curl_cffi u. a.
            name = exc.__class__.__name__
            last = ProviderError(provider, f"{name}: {str(exc)[:200]}", retryable="Timeout" in name or "Connection" in name)
            usage.record(provider, False, str(last))
            if not last.retryable:
                raise last from exc
        if i < attempts - 1:
            time.sleep(base_delay * (2 ** i) + random.random() * 0.5)
    assert last is not None
    raise last


class HttpProvider:
    """Basisklasse für JSON/CSV-APIs über httpx."""

    name = "http"
    per_minute = 60.0
    timeout = 20.0

    def __init__(self):
        self.limiter = RateLimiter(self.per_minute)
        self._client: httpx.Client | None = None

    @property
    def client(self) -> httpx.Client:
        if self._client is None:
            self._client = httpx.Client(timeout=self.timeout, headers={"User-Agent": USER_AGENT},
                                        follow_redirects=True)
        return self._client

    def headers(self) -> dict[str, str]:
        return {}

    def _request(self, url: str, params: dict | None = None, expect: str = "json") -> Any:
        self.limiter.acquire()
        r = self.client.get(url, params=params, headers=self.headers())
        if r.status_code == 429 or r.status_code >= 500:
            raise ProviderError(self.name, f"HTTP {r.status_code}", r.status_code, retryable=True)
        if r.status_code in (401, 403):
            raise ProviderError(self.name, f"Zugriff verweigert (HTTP {r.status_code}) – Schlüssel/Tarif prüfen", r.status_code)
        if r.status_code >= 400:
            raise ProviderError(self.name, f"HTTP {r.status_code}: {r.text[:200]}", r.status_code)
        if expect == "json":
            try:
                return r.json()
            except ValueError as exc:
                raise ProviderError(self.name, "ungültige JSON-Antwort", r.status_code, retryable=True) from exc
        if expect == "bytes":
            return r.content
        return r.text

    def get(self, url: str, params: dict | None = None, expect: str = "json", attempts: int = 3) -> Any:
        return with_retries(self.name, lambda: self._request(url, params, expect), attempts=attempts)
