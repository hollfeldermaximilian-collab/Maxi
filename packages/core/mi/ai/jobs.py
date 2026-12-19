"""Jobs des KI-Bereichs (Kap. 17). Deterministische Analysen laufen immer; KI-Interpretationen
nur, wenn ein Schlüssel hinterlegt ist und das Budget es erlaubt."""
from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select

from .. import settings_store
from ..jobs import Every, OnEvent, enqueue, job
from ..models import Analysis, Ranking, WatchlistItem, utcnow


@job("ai.analyze_instrument", queue="llm", schedule=OnEvent("Chefanalyse eines Instruments"), timeout=600,
     max_attempts=3, cost_category="ki", description="Alle Komponenten + Chefanalyst für ein Instrument")
def analyze_instrument_job(ctx, payload: dict) -> dict:
    from .chief import analyze_instrument

    iid = int(payload["instrument_id"])
    a = analyze_instrument(ctx.db, iid)
    return {"analysis_id": a.id, "status": a.status, "mode": (a.data or {}).get("mode")}


@job("ai.run_component", queue="llm", schedule=OnEvent("Einzelne Analysekomponente"), timeout=600,
     max_attempts=3, cost_category="ki")
def run_component_job(ctx, payload: dict) -> dict:
    from .components import run

    a = run(ctx.db, payload["component"], instrument_id=payload.get("instrument_id"), scope=payload.get("scope"))
    return {"analysis_id": a.id, "status": a.status}


@job("ai.market_analysis", queue="llm", schedule=Every(seconds=900, setting="market_analysis"), timeout=600,
     max_attempts=2, cost_category="ki", description="KI-Marktanalyse (ergänzt die regelbasierte Marktanalyse)")
def market_analysis_job(ctx, payload: dict) -> dict:
    from .chief import analyze_market

    a = analyze_market(ctx.db)
    return {"analysis_id": a.id, "status": a.status, "mode": (a.data or {}).get("mode")}


def due_instruments(db, reuse_minutes: int | None = None) -> list[int]:
    """Instrumente aus aktuellen Ranglisten und Watchlists ohne frische Chefanalyse."""
    cfg = settings_store.get("ai") or {}
    reuse = reuse_minutes if reuse_minutes is not None else int(cfg.get("reuse_minutes", 55))
    ids: list[int] = []
    for kind in cfg.get("auto_rankings") or []:
        r = db.scalar(select(Ranking).where(Ranking.list_kind == kind).order_by(Ranking.as_of.desc()).limit(1))
        if r is not None and not r.locked:
            ids.extend(e.instrument_id for e in r.entries)
    if cfg.get("auto_watchlist", True):
        try:  # Watchlist-Option „automatische Analyse“ (F-ALERTS) respektieren
            from ..alerts.watchlists import auto_analysis_targets
            ids.extend(auto_analysis_targets(db))
        except ImportError:  # pragma: no cover - Bereich fehlt
            ids.extend(db.scalars(select(WatchlistItem.instrument_id)))
    seen, out = set(), []
    since = utcnow() - timedelta(minutes=reuse)
    for iid in ids:
        if iid in seen:
            continue
        seen.add(iid)
        fresh = db.scalar(select(Analysis.id).where(Analysis.component == "chief", Analysis.instrument_id == iid,
                                                    Analysis.as_of >= since).limit(1))
        if fresh is None:
            out.append(iid)
    return out


@job("ai.scheduled_instrument_analyses", queue="analysis", schedule=Every(seconds=3600), timeout=120,
     description="Reiht stündlich Analysen für Top-Ranglisten und Watchlist ein")
def scheduled_job(ctx, payload: dict) -> dict:
    from . import llm

    cap = int((settings_store.get("ai") or {}).get("max_scheduled_per_hour", 25))
    ids = due_instruments(ctx.db)[:cap]
    # Deterministische Analysen laufen immer; die KI-Interpretation nur innerhalb des Budgets
    # (wird je Analyse in components.base.finalize über llm.available geprüft).
    llm_ok, reason = llm.available(ctx.db)
    slot = utcnow().strftime("%Y-%m-%dT%H")
    for iid in ids:
        enqueue(ctx.db, "ai.analyze_instrument", {"instrument_id": iid}, idem_key=f"ai.analyze_instrument:{iid}@{slot}")
    return {"enqueued": len(ids), "llm": llm_ok, "llm_reason": reason}
