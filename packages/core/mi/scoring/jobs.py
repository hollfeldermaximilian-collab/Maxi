"""Jobs des Ranking-Bereichs (Kap. 09/17).

* scoring.morning_run        – Mo–Fr 07:30 Europe/Berlin: Scores, Ranglisten, Ideen, Prognosearchiv
* scoring.compute_scores     – stündlich (Intervall "scores") und ereignisbasiert
                               (payload {"instrument_ids": [...]}) -> löst build_rankings aus
* scoring.build_rankings     – ereignisbasiert nach neuen Scores (nur bei Änderungen neue Zeile)
* scoring.evaluate_predictions – stündlich (Intervall "tracking"): fällige Prognosen auswerten,
                               Ideen-Lebenszyklus (Ablauf, Stop, Score) pflegen
"""
from __future__ import annotations

from ..jobs import Cron, Every, JobContext, OnEvent, enqueue, job
from ..models import utcnow
from . import engine, ideas, predictions, rankings


@job("scoring.compute_scores", queue="analysis", schedule=Every(seconds=3600, setting="scores"), timeout=1800,
     description="Gesamtscores aller bewertbaren Instrumente berechnen")
def compute_scores(ctx: JobContext, payload: dict) -> dict:
    ids = payload.get("instrument_ids") or None
    res = engine.compute_all(ctx.db, ids, heartbeat=ctx.heartbeat)
    if not payload.get("skip_rankings"):
        enqueue(ctx.db, "scoring.build_rankings", {"trigger": "scores"},
                idem_key=f"scoring.build_rankings@{utcnow().strftime('%Y-%m-%dT%H:%M')}:scores")
    return res


@job("scoring.build_rankings", queue="analysis", schedule=OnEvent("nach neuen Scores"), timeout=900,
     description="Ranglisten aktualisieren (nur bei Änderungen)")
def build_rankings(ctx: JobContext, payload: dict) -> dict:
    res = rankings.build(ctx.db, payload.get("kinds"), force=bool(payload.get("force")),
                         publish=bool(payload.get("publish")))
    return {"locked": res["locked"], "lists": {k: v for k, v in res["lists"].items() if not k.startswith("_")},
            "ideas": res["lists"].get("_ideas")}


@job("scoring.morning_run", queue="analysis", schedule=Cron("30 7 * * 1-5", tz="Europe/Berlin"), timeout=3600,
     priority=2, description="Tägliche Ranglisten und Ideen vor Marktöffnung")
def morning_run(ctx: JobContext, payload: dict) -> dict:
    sc = engine.compute_all(ctx.db, heartbeat=ctx.heartbeat)
    lc = ideas.update_lifecycle(ctx.db)
    res = rankings.build(ctx.db, force=True, publish=True)
    pruned = engine.prune_history(ctx.db)
    return {"scores": sc, "lifecycle": lc, "locked": res["locked"], "ideas": res["lists"].get("_ideas"),
            "pruned_scores": pruned}


@job("scoring.evaluate_predictions", queue="analysis", schedule=Every(seconds=3600, setting="tracking"),
     timeout=1200, description="Fällige Prognosen auswerten und Ideen-Status pflegen")
def evaluate_predictions(ctx: JobContext, payload: dict) -> dict:
    ev = predictions.evaluate_due(ctx.db, source=payload.get("source"))
    lc = ideas.update_lifecycle(ctx.db)
    return {"evaluated": ev, "lifecycle": lc}
