"""Einsammeln der Faktor-Scores bei den liefernden Fachbereichen (CONTRACTS §5).

Fehlt ein Lieferant (Modul noch nicht vorhanden) oder liefert er `None`, bleibt der
Faktor leer – es gibt KEINE neutrale Ersatzbewertung. Fehler einzelner Lieferanten
werden protokolliert und senken die Datenqualität, brechen den Score aber nicht ab.
"""
from __future__ import annotations

import importlib
import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy.orm import Session

from .types import FACTORS, FactorScore

log = logging.getLogger(__name__)

# Faktor -> (Modul, Funktion, liefert mehrere Faktoren?)
SOURCES: dict[str, tuple[str, str, bool]] = {
    "technical": ("mi.analytics.technical", "factor_score", False),
    "fundamental": ("mi.analytics.fundamental", "factor_scores", True),
    "growth": ("mi.analytics.fundamental", "factor_scores", True),
    "valuation": ("mi.analytics.fundamental", "factor_scores", True),
    "stability": ("mi.analytics.fundamental", "factor_scores", True),
    "sentiment": ("mi.news.scoring", "factor_scores", True),
    "news": ("mi.news.scoring", "factor_scores", True),
    "sector": ("mi.markets.scoring", "sector_factor", False),
    "risk_quality": ("mi.risk.metrics", "risk_quality_factor", False),
}

PROVIDER_LABELS = {
    "mi.analytics.technical": "Technische Analyse",
    "mi.analytics.fundamental": "Fundamentalanalyse",
    "mi.news.scoring": "Nachrichten/Stimmung",
    "mi.markets.scoring": "Branchenanalyse",
    "mi.risk.metrics": "Risikoanalyse",
}


@dataclass
class Collected:
    factors: dict[str, FactorScore | None]
    missing: dict[str, str] = field(default_factory=dict)  # Faktor -> Grund
    errors: dict[str, str] = field(default_factory=dict)  # Modul -> Fehler


def _resolve(module: str, attr: str) -> Callable[..., Any] | None:
    try:
        mod = importlib.import_module(module)
    except ModuleNotFoundError as exc:
        if exc.name and module.startswith(exc.name):
            return None
        raise
    fn = getattr(mod, attr, None)
    return fn if callable(fn) else None


def _coerce(value: Any) -> FactorScore | None:
    """Wandelt Lieferantenwerte in FactorScore; ungültige Werte (NaN, außerhalb 0..100) -> None."""
    if value is None:
        return None
    try:
        return _coerce_inner(value)
    except (TypeError, ValueError):
        return None


def _coerce_inner(value: Any) -> FactorScore | None:
    if isinstance(value, FactorScore):
        fs = value
    elif isinstance(value, dict) and "score" in value:
        fs = FactorScore(score=float(value["score"]), reason=str(value.get("reason", "")),
                         metrics=list(value.get("metrics") or []), confidence=float(value.get("confidence", 1.0)),
                         as_of=value.get("as_of"))
    else:
        # Fremde Klasse mit gleichen Attributen (Duck Typing)
        score = getattr(value, "score", None)
        if score is None:
            return None
        fs = FactorScore(score=float(score), reason=str(getattr(value, "reason", "")),
                         metrics=list(getattr(value, "metrics", []) or []),
                         confidence=float(getattr(value, "confidence", 1.0) or 0.0), as_of=getattr(value, "as_of", None))
    s = float(fs.score)
    if s != s or not (0.0 <= s <= 100.0):  # NaN oder außerhalb
        return None
    fs.confidence = min(1.0, max(0.0, float(fs.confidence)))
    return fs


def collect(db: Session, instrument_id: int, *, resolver: Callable[[str, str], Callable | None] | None = None) -> Collected:
    resolver = resolver or _resolve
    out = Collected(factors={f: None for f in FACTORS})
    cache: dict[tuple[str, str], Any] = {}
    for factor in FACTORS:
        module, attr, multi = SOURCES[factor]
        key = (module, attr)
        if key not in cache:
            try:
                fn = resolver(module, attr)
            except Exception as exc:  # Importfehler im Lieferanten
                log.warning("Faktorquelle %s nicht ladbar: %s", module, exc)
                out.errors[module] = f"{exc.__class__.__name__}: {exc}"[:300]
                fn = None
            if fn is None:
                cache[key] = ("missing", None)
            else:
                try:
                    cache[key] = ("ok", fn(db, instrument_id))
                except Exception as exc:
                    log.warning("Faktorquelle %s.%s fehlgeschlagen für %s: %s", module, attr, instrument_id, exc)
                    out.errors[module] = f"{exc.__class__.__name__}: {exc}"[:300]
                    cache[key] = ("error", None)
        state, value = cache[key]
        if state == "missing":
            out.missing[factor] = f"Lieferant nicht verfügbar ({PROVIDER_LABELS.get(module, module)})"
            continue
        if state == "error":
            out.missing[factor] = "Berechnung fehlgeschlagen"
            continue
        raw = value.get(factor) if (multi and isinstance(value, dict)) else (None if multi else value)
        fs = _coerce(raw)
        if fs is None:
            out.missing[factor] = "Daten nicht verfügbar"
        out.factors[factor] = fs
    return out
