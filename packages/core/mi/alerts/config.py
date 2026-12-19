"""Einstellungen des Bereichs Alerts (registriert im Settings-Store).

Schlüssel:
* ``alert_delivery`` – Kanäle (E-Mail, Web-Push), Mindestprioritäten, Ruhezeiten, Wiederholungen
* ``early_warning``  – Schwellen des regelbasierten Frühwarnsystems
"""
from __future__ import annotations

from datetime import datetime, time, timezone
from typing import Any
from zoneinfo import ZoneInfo

from .. import settings_store
from ..config import get_settings

PRIORITY_ORDER = {"niedrig": 0, "normal": 1, "hoch": 2, "kritisch": 3}
CHANNELS = ("intern", "email", "push")

DELIVERY_DEFAULTS: dict[str, Any] = {
    "email": {
        "enabled": False,
        "to": None,  # Empfängeradresse; leer = E-Mail des Eigentümers
        "min_priority": "hoch",
        # Server-Daten (nicht geheim). Leer = Werte aus der Umgebung (SMTP_*).
        "smtp_host": None,
        "smtp_port": None,
        "smtp_user": None,
        "smtp_from": None,
        "smtp_starttls": None,
    },
    "push": {"enabled": False, "min_priority": "normal"},
    "quiet_hours": {"enabled": False, "start": "22:00", "end": "07:00", "timezone": "Europe/Berlin",
                    "allow_critical": True},
    "retry": {"max_attempts": 5, "base_seconds": 30, "max_seconds": 3600},
    # Kanäle für Alarme ohne eigene Regel (Frühwarnsystem, Daten-, Systemereignisse)
    "default_channels": ["intern", "email", "push"],
}

EARLY_WARNING_DEFAULTS: dict[str, Any] = {
    "enabled": True,
    "index_drop_pct": 3.0,  # Tagesverlust eines Index (in %) -> Alarm, doppelte Schwelle -> kritisch
    "volatility_level": 30.0,  # Volatilitätsindex (z. B. VIX) über diesem Niveau
    "volatility_jump_pct": 20.0,  # Anstieg eines Volatilitätsindex gegenüber Vortag in %
    "breadth_decline_pct": 80.0,  # Anteil fallender Aktien (in %) -> Breiteneinbruch
    "breadth_min_count": 20,  # Mindestanzahl Aktien mit gültigen Kursen
    "yield_jump_bp": 15.0,  # Renditeänderung in Basispunkten gegenüber Vortag
    "position_move_pct": 5.0,  # Tagesbewegung einer Portfolio-Position in %
    "stale_check": True,  # veraltete Kurse für Watchlist/Portfolio/Indizes melden (Kategorie daten)
    "dead_jobs": True,  # endgültig fehlgeschlagene Jobs melden (Kategorie system)
}

for _key, _val in (("alert_delivery", DELIVERY_DEFAULTS), ("early_warning", EARLY_WARNING_DEFAULTS)):
    if _key not in settings_store.DEFAULTS:
        settings_store.register_defaults(_key, _val)


def delivery_settings() -> dict:
    return settings_store.get("alert_delivery")


def early_warning_settings() -> dict:
    return settings_store.get("early_warning")


def priority_at_least(priority: str, minimum: str) -> bool:
    return PRIORITY_ORDER.get(priority, 1) >= PRIORITY_ORDER.get(minimum, 1)


def _parse_hhmm(s: str) -> time:
    h, m = s.split(":", 1)
    return time(int(h), int(m))


def in_quiet_hours(now_utc: datetime, quiet: dict) -> bool:
    """True, wenn `now_utc` (naive UTC) in den Ruhezeiten liegt (über Mitternacht möglich)."""
    if not quiet or not quiet.get("enabled"):
        return False
    try:
        tz = ZoneInfo(quiet.get("timezone") or "Europe/Berlin")
        start, end = _parse_hhmm(quiet["start"]), _parse_hhmm(quiet["end"])
    except (KeyError, ValueError):
        return False
    local = now_utc.replace(tzinfo=timezone.utc).astimezone(tz).time()
    if start == end:
        return False
    if start < end:
        return start <= local < end
    return local >= start or local < end


def smtp_config() -> dict:
    """SMTP-Konfiguration aus Oberfläche (Vorrang) bzw. Umgebung. Passwort nur als Status."""
    env = get_settings()
    em = delivery_settings().get("email", {})
    return {
        "host": em.get("smtp_host") or env.SMTP_HOST,
        "port": int(em.get("smtp_port") or env.SMTP_PORT or 587),
        "user": em.get("smtp_user") or env.SMTP_USER,
        "from": em.get("smtp_from") or env.SMTP_FROM or em.get("smtp_user") or env.SMTP_USER,
        "starttls": env.SMTP_STARTTLS if em.get("smtp_starttls") is None else bool(em.get("smtp_starttls")),
    }
