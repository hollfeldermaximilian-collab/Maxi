"""Registriert alle Tabellen aller Fachbereiche (für Alembic und Tests).

Jeder Fork darf ausschließlich SEINE Datei `mi/models_<bereich>.py` anlegen
(siehe docs/CONTRACTS.md). Fehlende Module werden übersprungen.
"""
from __future__ import annotations

import importlib
import logging

from . import models  # noqa: F401

log = logging.getLogger(__name__)

AREA_MODEL_MODULES = [
    "mi.models_platform",
    "mi.models_ops",
    "mi.models_data",
    "mi.models_markets",
    "mi.models_instrument",
    "mi.models_ranking",
    "mi.models_ai",
    "mi.models_news",
    "mi.models_macro",
    "mi.models_portfolio",
    "mi.models_alerts",
    "mi.models_strategy",
]

loaded: list[str] = []
for _name in AREA_MODEL_MODULES:
    try:
        importlib.import_module(_name)
        loaded.append(_name)
    except ModuleNotFoundError as exc:
        if exc.name != _name:
            raise
