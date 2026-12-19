"""Datenaktualität und Provenienz (Kap. 03/04/17).

Regeln:
* Ohne Quelle wird kein Live-Status behauptet -> "keine_quelle".
* Keine grüne Live-Anzeige für veraltete Daten: "live" nur bei geöffnetem Markt,
  Echtzeit-Entitlement (delay_minutes == 0) und frischem Zeitstempel.
* Bei Ausfall wird der letzte gültige Wert mit Alter angezeigt ("veraltet").
* Demo-Daten tragen immer den Status "demo".

Statuswerte (Vertrag, auch für das Frontend):
  live | verzoegert | schluss | veraltet | keine_quelle | demo
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from .calendar import market_state

LIVE_MAX_AGE = timedelta(minutes=2)
STALE_GRACE = timedelta(minutes=10)

LABELS = {
    "live": "Live",
    "verzoegert": "Verzögert",
    "schluss": "Schlusskurs",
    "veraltet": "Veraltet",
    "keine_quelle": "Keine Quelle",
    "demo": "Demo-Daten",
}


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def assess(
    *,
    event_time: datetime | None,
    received_at: datetime | None = None,
    provider: str | None = None,
    license: str | None = None,
    delay_minutes: int | None = None,
    mic: str | None = None,
    now: datetime | None = None,
    max_age: timedelta | None = None,
) -> dict:
    """Bewertet die Aktualität eines Werts. Gibt ein JSON-sicheres Dict zurück."""
    now = now or _now()
    base = {
        "provider": provider,
        "license": license,
        "event_time": event_time.isoformat() + "Z" if event_time else None,
        "received_at": received_at.isoformat() + "Z" if received_at else None,
        "delay_minutes": delay_minutes,
        "age_seconds": int((now - event_time).total_seconds()) if event_time else None,
        "unofficial": license == "unofficial",
    }
    if provider is None or event_time is None:
        return {**base, "status": "keine_quelle", "label": LABELS["keine_quelle"], "market_state": None}
    if license == "demo":
        return {**base, "status": "demo", "label": LABELS["demo"], "market_state": None}
    ms = market_state(mic, now) if mic else None
    age = now - event_time
    delay = timedelta(minutes=delay_minutes or 0)
    if max_age is not None:  # z. B. Makro- oder Fundamentaldaten
        status = "veraltet" if age > max_age else "schluss"
    elif ms is None or ms.state == "unknown":
        status = "veraltet" if age > timedelta(hours=36) else ("verzoegert" if delay_minutes else "schluss")
    elif ms.is_open:
        if delay_minutes and age <= delay + STALE_GRACE:
            status = "verzoegert"
        elif not delay_minutes and age <= LIVE_MAX_AGE:
            status = "live"
        elif not delay_minutes and age <= STALE_GRACE:
            status = "verzoegert"
        else:
            status = "veraltet"
    else:
        last_close = ms.last_close_utc
        if last_close is None or event_time >= last_close - timedelta(minutes=30) - delay:
            status = "schluss"
        else:
            status = "veraltet"
    label = LABELS[status]
    if status == "verzoegert" and delay_minutes:
        label = f"Verzögert {delay_minutes} min"
    return {**base, "status": status, "label": label, "market_state": ms.state if ms else None}
