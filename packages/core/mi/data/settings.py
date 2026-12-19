"""Einstellungen des Datenbereichs (settings_store-Schlüssel "data").

* Anbieter-Priorität je Marktsegment (erster aktiver UND konfigurierter Anbieter gewinnt).
* Toleranzen für Quellenvergleich und Ausreißer je Anlageklasse.
* Überschreibbare Entitlements (`entitlement_overrides`) – z. B. wenn der eigene Tarif Echtzeit enthält:
  {"finnhub": {"delays": {"US": 0}}}.
"""
from __future__ import annotations

from typing import Any

from .. import settings_store
from ..config import get_settings

DEFAULTS: dict[str, Any] = {
    "demo_mode": bool(get_settings().DEMO_MODE),
    "entitlement_overrides": {},
    # Kurse: Reihenfolge je Segment (siehe registry.segment)
    "quote_priority": {
        "US": ["finnhub", "twelvedata", "fmp", "polygon", "alphavantage", "yahoo_public"],
        "EU": ["twelvedata", "fmp", "alphavantage", "yahoo_public"],
        "default": ["twelvedata", "fmp", "alphavantage", "yahoo_public"],
        "index": ["twelvedata", "fmp", "yahoo_public"],
        "fx": ["twelvedata", "fmp", "alphavantage", "yahoo_public", "ecb"],
        "crypto": ["coingecko", "twelvedata", "yahoo_public"],
        "commodity": ["twelvedata", "fmp", "yahoo_public"],
        "rate": ["yahoo_public"],
        "volatility": ["yahoo_public"],
    },
    # Tageskerzen
    "bars_priority": {
        "US": ["polygon", "fmp", "twelvedata", "alphavantage", "finnhub", "yahoo_public"],
        "EU": ["twelvedata", "fmp", "alphavantage", "yahoo_public"],
        "default": ["twelvedata", "fmp", "alphavantage", "yahoo_public"],
        "index": ["twelvedata", "fmp", "yahoo_public"],
        "fx": ["twelvedata", "fmp", "alphavantage", "yahoo_public", "ecb"],
        "crypto": ["coingecko", "twelvedata", "yahoo_public"],
        "commodity": ["twelvedata", "fmp", "yahoo_public"],
        "rate": ["yahoo_public"],
        "volatility": ["yahoo_public"],
    },
    "intraday_priority": ["twelvedata", "polygon", "yahoo_public"],
    "fundamentals_priority": ["sec", "fmp", "finnhub", "alphavantage", "yahoo_public"],
    "profile_priority": ["fmp", "finnhub", "alphavantage", "polygon"],
    "corporate_actions_priority": ["polygon", "fmp", "yahoo_public"],
    # Quellenvergleich: maximale relative Abweichung zeitgleicher Kurse verschiedener Quellen
    "cross_source_tolerance": {"stock": 0.02, "etf": 0.02, "fund": 0.02, "index": 0.01, "fx": 0.005,
                               "crypto": 0.03, "commodity": 0.02, "rate": 0.03, "bond": 0.02, "volatility": 0.05},
    # Ausreißer: Tagesbewegung ohne Kapitalmaßnahme, ab der quarantäniert wird
    "outlier_jump": {"stock": 0.40, "etf": 0.25, "fund": 0.25, "index": 0.15, "fx": 0.10, "crypto": 0.60,
                     "commodity": 0.30, "rate": 0.60, "bond": 0.30, "volatility": 1.50},
    "cross_source_window_minutes": 5,
    "crypto_top_n": 20,
    "crypto_vs": "eur",
    "backfill_years": 5,
    "intraday_interval": "5m",
    "intraday_days": 5,
    "fundamentals_batch": 10,
    "universe_quote_batch": 40,
    "polygon_base_url": "https://api.polygon.io",
    "youtube_daily_units": 10_000,
    "venue_holiday_years": 2,
    # Live-Stream (Worker, mi_worker.stream_service): auto | twelvedata | massive | aus
    "stream_provider": "auto",
    "stream_max_symbols": 100,  # gleichzeitig abonnierte Instrumente (Tarif-/Kreditgrenzen beachten)
    "massive_realtime": False,  # Massive-Aktien: False = 15 min verzögerter Feed, True = Echtzeit (Tarif!)
    "stream_bar_write_seconds": 10,  # laufende 1-Minuten-Kerze höchstens so oft speichern
}

try:
    settings_store.register_defaults("data", DEFAULTS)
except ValueError:  # pragma: no cover - doppelt importiert mit identischen Werten ist erlaubt
    pass


def cfg() -> dict[str, Any]:
    try:
        return settings_store.get("data") or dict(DEFAULTS)
    except Exception:  # noqa: BLE001 – ohne DB (reine Parser-Tests)
        return dict(DEFAULTS)


def demo_mode() -> bool:
    return bool(cfg().get("demo_mode"))


def tolerance(asset_class: str | None) -> float:
    return float((cfg().get("cross_source_tolerance") or {}).get(asset_class or "stock", 0.02))


def outlier_threshold(asset_class: str | None) -> float:
    return float((cfg().get("outlier_jump") or {}).get(asset_class or "stock", 0.4))
