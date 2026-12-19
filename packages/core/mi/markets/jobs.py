"""Jobs des Bereichs Märkte."""
from __future__ import annotations

from ..jobs import Every, JobContext, job
from .analysis import run_market_analysis


@job("markets.analysis", queue="analysis", schedule=Every(seconds=900, setting="market_analysis"), timeout=300,
     description="Deterministische Marktanalyse (Fakten mit Evidenz) alle 15 Minuten")
def markets_analysis(ctx: JobContext, payload: dict) -> dict:
    return run_market_analysis(ctx.db)
