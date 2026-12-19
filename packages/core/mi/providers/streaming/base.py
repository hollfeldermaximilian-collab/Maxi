"""Gemeinsame Typen der Stream-Adapter."""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import datetime, timezone


@dataclass
class Tick:
    """Ein Kurs-Ereignis eines Anbieters (Preise in der vom Anbieter gemeldeten Währungseinheit).

    `day_volume` = kumuliertes Tagesvolumen (falls geliefert); `size` = Volumen nur dieses Ereignisses
    bzw. Aggregatfensters. `open_day` = offizieller Tageseröffnungskurs (falls geliefert).
    """
    symbol: str
    price: float
    event_time: datetime  # naive UTC
    exchange: str | None = None
    currency: str | None = None
    high: float | None = None
    low: float | None = None
    first: float | None = None  # Eröffnung des Aggregatfensters
    size: float | None = None
    day_volume: float | None = None
    open_day: float | None = None
    bid: float | None = None
    ask: float | None = None
    flags: tuple[str, ...] = ()


@dataclass
class ParseResult:
    ticks: list[Tick] = field(default_factory=list)
    # Steuerereignisse: ("auth_ok"|"auth_failed"|"subscribed"|"subscribe_failed"|"error"|"info", Detail)
    control: list[tuple[str, str]] = field(default_factory=list)


class StreamAdapter:
    """Protokollbeschreibung eines Anbieter-Streams (ohne Netzwerkzugriff, daher voll testbar)."""

    provider: str = ""  # Name in mi.providers.registry (Lizenz/Entitlement)
    label: str = ""
    license: str | None = None
    heartbeat_seconds: float | None = None
    needs_auth_ack: bool = False  # erst nach "auth_ok" abonnieren
    max_symbols: int = 500
    live_tested: bool = False

    def url(self) -> str:  # enthält ggf. den Schlüssel – niemals loggen
        raise NotImplementedError

    def headers(self) -> dict[str, str]:
        return {}

    def auth_messages(self) -> list[dict]:
        return []

    def subscribe_messages(self, symbols: list[str]) -> list[dict]:
        raise NotImplementedError

    def unsubscribe_messages(self, symbols: list[str]) -> list[dict]:
        raise NotImplementedError

    def heartbeat_message(self) -> dict | None:
        return None

    def parse(self, raw: str | bytes) -> ParseResult:
        raise NotImplementedError

    def delay_minutes(self, asset_class: str | None, region: str | None) -> int | None:
        """Verzögerung der gelieferten Kurse (None = aus dem Entitlement des Anbieters)."""
        return None

    def symbol_for(self, ticker: str, asset_class: str | None, region: str | None, mic: str | None) -> str | None:
        raise NotImplementedError


def loads(raw: str | bytes):
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return None


def from_unix(value, ms: bool = False) -> datetime | None:
    try:
        v = float(value)
    except (TypeError, ValueError):
        return None
    if v <= 0:
        return None
    if ms:
        v /= 1000.0
    return datetime.fromtimestamp(v, tz=timezone.utc).replace(tzinfo=None)


def fnum(value) -> float | None:
    try:
        v = float(value)
    except (TypeError, ValueError):
        return None
    return v if v == v and v not in (float("inf"), float("-inf")) else None


def sanitize(text: str, *secrets: str | None) -> str:
    """Entfernt Schlüssel aus Fehlermeldungen (z. B. URL mit apikey=…)."""
    out = str(text)
    for s in secrets:
        if s:
            out = out.replace(s, "***")
    return out
