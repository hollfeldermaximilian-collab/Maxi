"""Jobs des Bereichs Portfolio: tägliche Klumpenrisiko-Prüfung mit Hinweisen (dedupliziert)."""
from __future__ import annotations

from sqlalchemy import select

from ..alerts.notify import raise_alert
from ..jobs import Cron, JobContext, job
from ..models import Portfolio
from . import config, insights, service


@job("portfolio.daily_check", queue="analysis", schedule=Cron("15 18 * * 1-5", tz="Europe/Berlin"), timeout=600,
     description="Prüft alle echten Depots auf Klumpenrisiken und meldet neue Befunde")
def daily_check(ctx: JobContext, payload: dict) -> dict:
    if not config.get().get("alerts_enabled", True):
        return {"skipped": "deaktiviert"}
    db = ctx.db
    raised = 0
    checked = 0
    for p in db.scalars(select(Portfolio).where(Portfolio.kind == "real")):
        summ, rows, _ = service.summary(db, p)
        checked += 1
        for f in insights.phrase(db, insights.cluster_risks(db, p, summ, rows)):
            a = raise_alert(db, category="markt", kind="portfolio_klumpenrisiko", title=f["title"],
                            message=f.get("wording") or f["message"],
                            dedupe_key=f"portfolio:{p.id}:{f['code']}:{f['title']}",
                            priority="normal", user_id=p.user_id, data={"portfolio_id": p.id, **f},
                            cooldown_minutes=7 * 24 * 60)
            raised += 1 if a else 0
    return {"portfolios": checked, "alerts": raised}
