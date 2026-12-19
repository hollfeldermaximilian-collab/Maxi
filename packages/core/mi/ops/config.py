"""Betriebs-Standardwerte (Schlüssel "ops" im Settings-Store)."""
from __future__ import annotations

from .. import settings_store

DEFAULTS = {
    "worker": {
        # Parallelität je Queue; nicht aufgeführte Queues nutzen WORKER_CONCURRENCY
        "concurrency": {"llm": 2},
        "poll_seconds": 1.0,
        "scheduler_tick_seconds": 5.0,
        "heartbeat_seconds": 10.0,
        "orphan_after_seconds": 90.0,  # running ohne Heartbeat -> verwaist
        "shutdown_grace_seconds": 30.0,
    },
    "circuit": {"failure_threshold": 5, "cooldown_seconds": 60, "max_cooldown_seconds": 1800},
    "retention": {
        "jobs_done_days": 7,
        "jobs_failed_days": 30,
        "error_logs_days": 90,
        "audit_days": 365,
        "api_usage_days": 400,
    },
    # Märkte für market_hours="any"
    "market_hours_any": ["XETR", "XNYS", "XLON", "XPAR", "XTKS", "XHKG"],
    # Schwellen für den Gesundheitsstatus
    "health": {"worker_stale_seconds": 120},
}

try:
    settings_store.register_defaults("ops", DEFAULTS)
except ValueError:  # pragma: no cover - doppelt registriert mit abweichendem Wert
    raise


def get() -> dict:
    return settings_store.get("ops")
