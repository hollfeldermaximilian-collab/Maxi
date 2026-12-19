"""Einstellungen des Bereichs Portfolio/Risiko (settings_store-Schlüssel "portfolio")."""
from __future__ import annotations

from .. import settings_store

DEFAULTS = {
    # Klumpenrisiko-Hinweise (regelbasiert, keine Diagnosen)
    "limits": {
        "max_position_pct": 20.0,
        "max_sector_pct": 40.0,
        "max_foreign_currency_pct": 50.0,
        "correlation_cluster": 0.80,
        "correlation_cluster_weight_pct": 30.0,
    },
    # Prüfung vor Veröffentlichung einer Idee (Risikomanager)
    "pre_publication": {
        "max_position_pct": 20.0,
        "max_adv_participation": 0.05,  # Positionswert ≤ 5 % des Ø Tagesumsatzes
        "warn_adv_participation": 0.01,
        "min_turnover_eur": 250_000,
    },
    "default_benchmark_ticker": None,
    "montecarlo": {"paths": 5000, "seed": 42, "horizon_days": 252, "method": "normal"},
    "risk_scenarios": {},  # Überschreibungen der Stressszenarien
    "alerts_enabled": True,
    "llm_wording": True,  # Hinweistexte im täglichen Job optional von der KI umformulieren lassen
}

try:
    settings_store.register_defaults("portfolio", DEFAULTS)
except ValueError:  # bereits registriert (erneuter Import)
    pass


def get() -> dict:
    return settings_store.get("portfolio") or DEFAULTS
