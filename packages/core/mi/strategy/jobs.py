"""Jobs des Strategie-Bereichs (Kap. 16).

* strategy.backtest           – ereignisbasiert (payload {"run_id"}): großen Backtest im Worker rechnen
* strategy.paper_process      – alle 60 s: offene/wartende Paper-Orders zum nächsten gültigen Kurs prüfen
* strategy.paper_follow_ideas – Mo–Fr 09:20 und 16:20 Europe/Berlin: „Musterdepot folgt Tagesideen“
                                (nur Depots mit follow_ideas=True)

Es gibt bewusst KEINEN Job, der Strategien verändert, optimiert oder freigibt (keine Selbstveränderung).
"""
from __future__ import annotations

from ..jobs import Cron, Every, JobContext, OnEvent, job
from . import paper, service

paper.ensure_defaults()


@job("strategy.backtest", queue="analysis", schedule=OnEvent("POST /v1/backtests bei großem Umfang"), timeout=3600,
     max_attempts=2, description="Backtest/Validierung einer Strategie rechnen (Ergebnis unveränderlich)")
def backtest_job(ctx: JobContext, payload: dict) -> dict:
    run_id = int(payload["run_id"])
    run = service.execute_run(ctx.db, run_id)
    return {"run_id": run.id, "status": run.status, "error": run.error}


@job("strategy.paper_process", queue="market", schedule=Every(seconds=60, setting="paper_orders"), timeout=120,
     max_attempts=3, description="Paper-Trading: offene Orders zum nächsten gültigen Kurs ausführen")
def paper_process(ctx: JobContext, payload: dict) -> dict:
    return paper.process_open_orders(ctx.db)


@job("strategy.paper_follow_ideas", queue="analysis", schedule=Cron("20 9,16 * * 1-5", tz="Europe/Berlin"),
     timeout=600, max_attempts=3, description="Musterdepot folgt Tagesideen (aktive Ideen, Risikobudget je Idee)")
def paper_follow_ideas(ctx: JobContext, payload: dict) -> dict:
    return paper.follow_ideas(ctx.db)
