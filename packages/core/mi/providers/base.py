"""Gemeinsame Grundlagen für alle Datenanbieter (Kap. 04/17).

* einheitliche Fehlerklassen (`ProviderError`, `NotConfigured`, `RateLimited`)
* Ratenbegrenzung je Anbieter (Token-Bucket)
* Wiederholungen mit exponentiellem Backoff + Jitter, Beachtung von Retry-After
* Circuit Breaker je Anbieter (`mi.ops.circuit`, falls vorhanden)
* Nutzungsstatistik (Aufrufe, Fehler, 429, Latenz, Kosten) für Admin/Budget

Geheimnisse (API-Schlüssel) werden nie geloggt: Fehlermeldungen enthalten keine URLs
mit Query-Parametern.
"""
from __future__ import annotations

import logging
import random
import re
import threading
import time
from collections import defaultdict
from collections.abc import Callable
from datetime import date
from typing import Any

import httpx

from ..util import utcnow

log = logging.getLogger("providers")

USER_AGENT = "MarketIntelligence/1.0 (self-hosted, private use)"


_SECRET_RE = re.compile(r"(?i)((?:api_?key|apikey|key|token|access_token|client_secret|secret)=)[^&\s'\"]+")
_BEARER_RE = re.compile(r"(?i)(bearer\s+)[A-Za-z0-9._~+/=-]+")


def mask_secrets(text: str) -> str:
    """Schlüssel in URLs/Fehlertexten unkenntlich machen (nie in Logs, Ausnahmen oder API-Antworten)."""
    return _BEARER_RE.sub(r"\1***", _SECRET_RE.sub(r"\1***", text or ""))


class ProviderError(Exception):
    def __init__(self, provider: str, message: str, status: int | None = None, retryable: bool = False,
                 retry_after: float | None = None):
        message = mask_secrets(str(message))
        super().__init__(f"{provider}: {message}")
        self.provider = provider
        self.message = message
        self.status = status
        self.retryable = retryable
        self.retry_after = retry_after


class NotConfigured(ProviderError):
    """Anbieter ohne Schlüssel/Konfiguration – Funktion zeigt Konfigurationszustand statt Fehler."""

    def __init__(self, provider: str, what: str, action: str = "Einstellungen › Datenquellen & Schlüssel"):
        super().__init__(provider, f"nicht konfiguriert: {what}")
        self.what = what
        self.action = action


class Disabled(ProviderError):
    def __init__(self, provider: str):
        super().__init__(provider, "in den Einstellungen deaktiviert")


class RateLimited(ProviderError):
    def __init__(self, provider: str, message: str = "Ratenlimit erreicht (HTTP 429)", retry_after: float | None = None):
        super().__init__(provider, message, 429, retryable=True, retry_after=retry_after)


class CircuitOpen(ProviderError):
    def __init__(self, provider: str):
        super().__init__(provider, "vorübergehend gesperrt (Circuit Breaker offen)", retryable=True)


class RateLimiter:
    """Token-Bucket: höchstens `per_minute` Aufrufe pro Minute."""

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
            lambda: {"calls": 0, "errors": 0, "rate_limited": 0, "cost": 0.0, "in": 0, "out": 0,
                     "latency": 0, "last_error": None, "last": None}
        )

    def record(self, provider: str, ok: bool, error: str | None = None, cost: float = 0.0,
               input_tokens: int = 0, output_tokens: int = 0, latency_ms: int = 0,
               rate_limited: bool = False) -> None:
        with self.lock:
            b = self.buf[(provider, utcnow().date())]
            b["calls"] += 1
            b["cost"] += cost
            b["in"] += input_tokens
            b["out"] += output_tokens
            b["latency"] += int(latency_ms)
            b["last"] = utcnow()
            if rate_limited:
                b["rate_limited"] += 1
            if not ok:
                b["errors"] += 1
                b["last_error"] = (error or "")[:500]

    def add_units(self, provider: str, units: int) -> None:
        """Kontingent-Einheiten ohne eigenen Aufruf zählen (z. B. YouTube-Quote → input_tokens)."""
        with self.lock:
            self.buf[(provider, utcnow().date())]["in"] += int(units)

    def snapshot(self) -> dict[tuple[str, date], dict[str, Any]]:
        with self.lock:
            return {k: dict(v) for k, v in self.buf.items()}

    def flush(self) -> int:
        """Schreibt gepufferte Zähler in api_usage (eigene Transaktion). Gibt Zeilenzahl zurück."""
        from ..db import session_scope
        from ..models import ApiUsage

        with self.lock:
            items = dict(self.buf)
            self.buf.clear()
        if not items:
            return 0
        with session_scope() as s:
            for (prov, day), b in items.items():
                row = s.get(ApiUsage, (prov, day))
                if row is None:
                    row = ApiUsage(provider=prov, day=day, calls=0, errors=0, rate_limited=0, est_cost=0.0,
                                   input_tokens=0, output_tokens=0, latency_ms_sum=0)
                    s.add(row)
                row.calls = (row.calls or 0) + b["calls"]
                row.errors = (row.errors or 0) + b["errors"]
                row.rate_limited = (row.rate_limited or 0) + b["rate_limited"]
                row.est_cost = (row.est_cost or 0.0) + b["cost"]
                row.input_tokens = (row.input_tokens or 0) + b["in"]
                row.output_tokens = (row.output_tokens or 0) + b["out"]
                row.latency_ms_sum = (row.latency_ms_sum or 0) + b["latency"]
                row.last_call_at = b["last"]
                if b["last_error"]:
                    row.last_error = b["last_error"]
        return len(items)

    def reset(self) -> None:
        with self.lock:
            self.buf.clear()


usage = _Usage()


# --------------------------------------------------------------------------- Circuit Breaker
def _breaker(provider: str):
    try:
        from ..ops.circuit import breaker
    except Exception:  # Modul (noch) nicht vorhanden
        return None
    try:
        return breaker(provider)
    except Exception:  # pragma: no cover - defensiv
        return None


def with_retries(provider: str, fn: Callable[[], Any], attempts: int = 3, base_delay: float = 1.0,
                 max_sleep: float = 30.0, use_breaker: bool = True) -> Any:
    """Führt `fn` mit Wiederholungen aus. Nur retrybare Fehler werden wiederholt.

    Zählt Aufrufe/Fehler/429 in der Nutzungsstatistik und meldet Erfolg/Fehler an den
    Circuit Breaker. Bei offenem Breaker wird sofort `CircuitOpen` geworfen.
    """
    cb = _breaker(provider) if use_breaker else None
    if cb is not None and not cb.allow():
        raise CircuitOpen(provider)
    last: ProviderError | None = None
    for i in range(attempts):
        t0 = time.monotonic()
        try:
            res = fn()
            usage.record(provider, True, latency_ms=int((time.monotonic() - t0) * 1000))
            if cb is not None:
                cb.success()
            return res
        except NotConfigured:
            raise
        except ProviderError as exc:
            last = exc
            usage.record(provider, False, str(exc), latency_ms=int((time.monotonic() - t0) * 1000),
                         rate_limited=exc.status == 429)
            if not exc.retryable:
                # Fachliche Fehler (404, ungültiges Symbol) sind kein Ausfall des Anbieters
                if cb is not None and exc.status not in (400, 404, 422):
                    cb.failure(str(exc))
                raise
        except (httpx.TimeoutException, httpx.TransportError) as exc:
            last = ProviderError(provider, f"Netzwerkfehler: {exc.__class__.__name__}", retryable=True)
            usage.record(provider, False, str(last), latency_ms=int((time.monotonic() - t0) * 1000))
        except Exception as exc:  # curl_cffi u. a.
            name = exc.__class__.__name__
            last = ProviderError(provider, f"{name}: {str(exc)[:200]}",
                                 retryable="Timeout" in name or "Connection" in name)
            usage.record(provider, False, str(last))
            if not last.retryable:
                if cb is not None:
                    cb.failure(str(last))
                raise last from exc
        if i < attempts - 1:
            delay = base_delay * (2 ** i)
            if last is not None and last.retry_after:
                delay = max(delay, float(last.retry_after))
            time.sleep(min(max_sleep, delay + random.random() * 0.5))
    assert last is not None
    if cb is not None:
        cb.failure(str(last))
    raise last


def _retry_after(headers: Any) -> float | None:
    raw = headers.get("retry-after") if headers is not None else None
    if not raw:
        return None
    try:
        return float(raw)
    except (TypeError, ValueError):
        return None


class HttpProvider:
    """Basisklasse für JSON/CSV-APIs über httpx."""

    name = "http"
    per_minute = 60.0
    timeout = 20.0
    key_secret: str | None = None  # Name in settings_store.SECRET_NAMES
    key_label: str = "API-Schlüssel"

    def __init__(self):
        self.limiter = RateLimiter(self.per_minute)
        self._client: httpx.Client | None = None

    # -- Konfiguration
    def api_key(self) -> str | None:
        if not self.key_secret:
            return None
        from .. import settings_store

        return settings_store.get_secret(self.key_secret)

    def require_key(self) -> str:
        key = self.api_key()
        if not key:
            raise NotConfigured(self.name, f"{self.key_label} ({self.key_secret}) fehlt")
        return key

    @property
    def client(self) -> httpx.Client:
        if self._client is None:
            self._client = httpx.Client(timeout=self.timeout, headers={"User-Agent": USER_AGENT},
                                        follow_redirects=True)
        return self._client

    def headers(self) -> dict[str, str]:
        return {}

    def check_payload(self, data: Any) -> None:
        """Hook: anbieterspezifische Fehler im 200-Body erkennen (z. B. Alpha Vantage „Note“)."""

    def _request(self, url: str, params: dict | None = None, expect: str = "json",
                 headers: dict | None = None) -> Any:
        self.limiter.acquire()
        h = self.headers()
        if headers:
            h.update(headers)
        r = self.client.get(url, params=params, headers=h)
        if r.status_code == 429:
            raise RateLimited(self.name, retry_after=_retry_after(r.headers))
        if r.status_code >= 500:
            raise ProviderError(self.name, f"HTTP {r.status_code}", r.status_code, retryable=True)
        if r.status_code in (401, 403):
            raise ProviderError(self.name, f"Zugriff verweigert (HTTP {r.status_code}) – Schlüssel/Tarif prüfen",
                                r.status_code)
        if r.status_code == 404:
            raise ProviderError(self.name, "nicht gefunden (HTTP 404)", 404)
        if r.status_code >= 400:
            raise ProviderError(self.name, f"HTTP {r.status_code}", r.status_code)
        if expect == "json":
            try:
                data = r.json()
            except ValueError as exc:
                raise ProviderError(self.name, "ungültige JSON-Antwort", r.status_code, retryable=True) from exc
            self.check_payload(data)
            return data
        if expect == "bytes":
            return r.content
        return r.text

    def get(self, url: str, params: dict | None = None, expect: str = "json", attempts: int = 3,
            headers: dict | None = None) -> Any:
        return with_retries(self.name, lambda: self._request(url, params, expect, headers), attempts=attempts)
