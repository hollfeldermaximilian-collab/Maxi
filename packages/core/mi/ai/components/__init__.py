"""Analysekomponenten (Kap. 08).

Vertrag: `run(db, component, instrument_id=None, scope=None) -> Analysis`
Komponenten: technical, fundamental, macro, news, sentiment, risk, trend_scout, quant,
portfolio, devils_advocate, chief. Instrumentbezogene Komponenten benötigen eine
instrument_id; macro/news/sentiment/trend_scout funktionieren auch marktweit
(scope="market"); portfolio mit scope="portfolio:<id>".
"""
from __future__ import annotations

from collections.abc import Callable

from sqlalchemy.orm import Session

from ...data import read
from ...models import Analysis, Instrument
from . import devils, fundamental, macro, news, risk, technical
from .base import COMPONENT_LABELS, Collected, finalize, inst_label

COLLECTORS: dict[str, Callable[..., Collected]] = {
    "technical": technical.collect,
    "fundamental": fundamental.collect,
    "macro": macro.collect,
    "news": news.collect_news,
    "sentiment": news.collect_sentiment,
    "trend_scout": news.collect_trend_scout,
    "risk": risk.collect_risk,
    "quant": risk.collect_quant,
    "portfolio": risk.collect_portfolio,
}
INSTRUMENT_ONLY = {"technical", "fundamental", "risk", "quant"}
MARKET_CAPABLE = {"macro", "news", "sentiment", "trend_scout"}
COMPONENTS = list(COLLECTORS) + ["devils_advocate", "chief"]


class ComponentError(ValueError):
    pass


def collect(db: Session, component: str, inst: Instrument | None, scope: str | None = None) -> Collected:
    if component not in COLLECTORS:
        raise ComponentError(f"unbekannte Komponente {component!r}")
    if component in INSTRUMENT_ONLY and inst is None:
        raise ComponentError(f"Komponente {component} benötigt ein Instrument")
    if component == "portfolio" and inst is None and not (scope or "").startswith("portfolio:"):
        raise ComponentError("Komponente portfolio benötigt ein Instrument oder scope=portfolio:<id>")
    return COLLECTORS[component](db, inst, scope)


def run(db: Session, component: str, instrument_id: int | None = None, scope: str | None = None) -> Analysis:
    """Führt eine Komponente aus und speichert die (unveränderliche) Analyse."""
    inst = read.instrument(db, instrument_id) if instrument_id is not None else None
    if instrument_id is not None and inst is None:
        raise ComponentError("Instrument nicht gefunden")
    if component == "chief":
        from ..chief import analyze_instrument, analyze_market

        return analyze_instrument(db, inst.id) if inst else analyze_market(db)
    if component == "devils_advocate":
        if inst is None:
            raise ComponentError("Advocatus Diaboli benötigt ein Instrument")
        others = [collect(db, k, inst) for k in ("technical", "fundamental", "quant", "risk", "news", "sentiment")]
        c = devils.collect(others, inst.id, scope)
        return finalize(db, c, subject=inst_label(inst), thesis=c.data.get("thesis"), prompt_version="devils-v1")
    c = collect(db, component, inst, scope)
    subject = inst_label(inst) if inst else ("Portfolio" if (scope or "").startswith("portfolio:") else "Gesamtmarkt")
    return finalize(db, c, subject=subject, prompt_version=f"{component}-v1")


def run_component(db: Session, component: str, instrument_id: int | None = None, scope: str | None = None) -> Analysis:
    return run(db, component, instrument_id=instrument_id, scope=scope)


__all__ = ["COMPONENTS", "COMPONENT_LABELS", "ComponentError", "collect", "run", "run_component"]
