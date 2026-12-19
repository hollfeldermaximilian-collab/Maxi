"""Standardeinstellungen des Nachrichtenbereichs (settings_store-Schlüssel "news")."""
from __future__ import annotations

from .. import settings_store

DEFAULTS = {
    "alert_min_relevance": 0.75,  # Nachrichtenalarm für Watchlist-/Portfolio-Werte ab dieser Relevanz
    "cluster_window_hours": 48,  # Artikel innerhalb dieses Fensters können zum selben Ereignis gehören
    "llm_min_relevance": 0.5,  # LLM-Verfeinerung nur für relevante Meldungen (Budget)
    "company_news_max_per_run": 25,
    "analyze_batch": 300,
    "retention_days": 365,
    "trend": {
        "recent_days": 3,
        "base_days": 27,
        "min_docs": 3,  # Mindestzahl Artikel im aktuellen Fenster
        "min_sources": 2,  # aus mindestens zwei Quellen
        "min_clusters": 2,  # über mindestens zwei Ereignisse (sonst ist es nur eine Meldung)
        "min_ratio": 4.0,  # Wachstumsfaktor gegenüber der Basis
        "max_new_per_run": 5,
        "inactive_after_days": 30,
    },
}

settings_store.register_defaults("news", DEFAULTS)


def get() -> dict:
    return settings_store.get("news")
