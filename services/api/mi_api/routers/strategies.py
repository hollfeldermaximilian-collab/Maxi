"""Strategie-Editor, Backtests, Champion/Challenger und Paper-Trading (Kap. 16) – F-STRATEGY.

* POST /backtests rechnet kleine Läufe synchron (201 + Ergebnis) und reiht große als Job
  `strategy.backtest` ein (202 {"job_id", "run_id"}). Läufe sind unveränderlich.
* Freigabe (promote) und Rollback nur als ausdrückliche Nutzeraktion (`confirm: true`) mit
  dokumentiertem Vergleich; es gibt keinen automatischen Wechsel.
* Paper-Trading ist rein virtuell – es werden niemals Broker-Orders erzeugt.
"""
from __future__ import annotations

import copy
from decimal import Decimal, InvalidOperation
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse
from mi import jobs as mi_jobs
from mi.data import read
from mi.models import ModelVersion, User
from mi.models_strategy import BacktestRun, PaperOrder, Strategy
from mi.strategy import paper, rules, service
from mi.util import clean
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..deps import current_user, get_db, rate_limit, require_admin
from ..errors import ApiError, not_found
from ..pagination import Page

router = APIRouter(tags=["Strategien"], dependencies=[Depends(require_admin)])

DISCLAIMER = ("Backtest-Ergebnisse sind hypothetisch und keine Garantie für künftige Ergebnisse. "
              "Keine Anlageberatung.")


# --------------------------------------------------------------------------- Schemas
class StrategyIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=128)
    description: str | None = Field(None, max_length=4000)
    config: dict[str, Any]


class StrategyUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=128)
    description: str | None = Field(None, max_length=4000)
    config: dict[str, Any] | None = None
    note: str | None = Field(None, max_length=1000)
    archived: bool | None = None


class PromoteIn(BaseModel):
    version_id: int
    confirm: bool = False
    note: str | None = Field(None, max_length=2000)


class RollbackIn(BaseModel):
    confirm: bool = False
    note: str | None = Field(None, max_length=2000)


class BacktestIn(BaseModel):
    config: dict[str, Any] | None = None
    strategy_id: int | None = None
    version_id: int | None = None
    kind: Literal["einzel", "validierung"] = "einzel"
    align_with_run_id: int | None = None  # Vergleichslauf: Zeitraum/Universum/Kosten aus diesem Lauf übernehmen
    force_async: bool = False


class PaperPortfolioIn(BaseModel):
    name: str = Field("Musterdepot", min_length=1, max_length=128)
    starting_cash: float = Field(100_000, gt=0, le=1e12)
    base_currency: str = Field("EUR", min_length=3, max_length=3)
    follow_ideas: bool = False
    config: dict[str, Any] | None = None
    benchmark_instrument_id: int | None = None


class PaperPortfolioUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=128)
    follow_ideas: bool | None = None
    config: dict[str, Any] | None = None


class PaperOrderIn(BaseModel):
    portfolio_id: int
    instrument_id: int | None = None
    ticker: str | None = Field(None, max_length=48)
    side: Literal["buy", "sell"]
    quantity: str | float
    order_type: Literal["market", "limit"] = "market"
    limit_price: str | float | None = None
    idem_key: str | None = Field(None, max_length=128)


# --------------------------------------------------------------------------- Hilfen
def _validation_error(problems: list[str]) -> ApiError:
    return ApiError(422, "validierung", "Konfiguration ungültig", {"problems": problems})


def _own_strategy(db: Session, user: User, sid: int) -> Strategy:
    st = db.get(Strategy, sid)
    if st is None or st.user_id != user.id:
        raise not_found("Strategie")
    return st


def _own_run(db: Session, user: User, rid: int) -> BacktestRun:
    run = db.get(BacktestRun, rid)
    if run is None or (run.user_id is not None and run.user_id != user.id):
        raise not_found("Backtest")
    return run


def _own_paper(db: Session, user: User, pid: int) -> None:
    try:
        pf, _ = paper.get_account(db, pid)
    except LookupError:
        raise not_found("Paper-Depot") from None
    if pf.user_id != user.id:
        raise not_found("Paper-Depot")


# --------------------------------------------------------------------------- Strategien
@router.get("/strategies/meta")
def strategies_meta() -> dict:
    """Bausteine für den Editor (Whitelist): Indikatoren mit Parametergrenzen, Operatoren, Standardwerte."""
    return {
        "indicators": [{"key": k, "label": v["label"],
                        "params": [{"name": p, "default": d, "min": lo, "max": hi} for p, (d, lo, hi) in v["params"].items()]}
                       for k, v in rules.INDICATORS.items()],
        "ops": [{"key": k, "label": rules.OP_TEXT[k]} for k in ("<", "<=", ">", ">=", "crosses_above", "crosses_below")],
        "rebalance": [{"key": "daily", "label": "täglich"}, {"key": "weekly", "label": "wöchentlich"},
                      {"key": "monthly", "label": "monatlich"}],
        "memberships": sorted(rules.MEMBERSHIPS),
        "asset_classes": sorted(rules.ASSET_CLASSES - {"index", "fx"}),
        "fundamental_metrics": sorted(rules.FUNDAMENTAL_METRICS),
        "defaults": rules.DEFAULT_CONFIG,
        "sync_limit": service.SYNC_LIMIT,
        "execution": "Signal nach Kerzenschluss → Ausführung frühestens zur nächsten Eröffnung (nie zum bekannten Schluss)",
        "disclaimer": DISCLAIMER,
    }


@router.post("/strategies/validate")
def validate_strategy(body: dict[str, Any], user: User = Depends(current_user)) -> dict:
    try:
        cfg = rules.validate_config(body.get("config") if "config" in body else body)
    except rules.ConfigError as e:
        return {"valid": False, "problems": e.problems}
    return {"valid": True, "problems": [], "config": cfg, "config_hash": rules.config_hash(cfg),
            "description": service.describe(cfg)}


@router.get("/strategies")
def list_strategies(page: Page = Depends(), archived: bool = False, user: User = Depends(current_user),
                    db: Session = Depends(get_db)) -> dict:
    q = select(Strategy).where(Strategy.user_id == user.id, Strategy.archived.is_(archived))
    total = db.scalar(select(func.count()).select_from(q.subquery())) or 0
    rows = db.scalars(q.order_by(Strategy.updated_at.desc(), Strategy.id.desc()).offset(page.offset)
                      .limit(page.limit + 1))
    return page.result([service.strategy_view(db, s) for s in rows], total)


@router.post("/strategies", status_code=201)
def create_strategy(body: StrategyIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    try:
        st = service.create_strategy(db, user.id, body.name, body.config, body.description)
    except rules.ConfigError as e:
        raise _validation_error(e.problems) from None
    db.commit()
    return service.strategy_view(db, st, detail=True)


@router.get("/strategies/{sid}")
def get_strategy(sid: int, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    return service.strategy_view(db, _own_strategy(db, user, sid), detail=True)


@router.patch("/strategies/{sid}")
def update_strategy(sid: int, body: StrategyUpdate, user: User = Depends(current_user),
                    db: Session = Depends(get_db)) -> dict:
    st = _own_strategy(db, user, sid)
    try:
        st, mv = service.update_strategy(db, st, user.id, name=body.name, config=body.config,
                                         description=body.description, note=body.note)
    except rules.ConfigError as e:
        raise _validation_error(e.problems) from None
    if body.archived is not None:
        st.archived = body.archived
    db.commit()
    out = service.strategy_view(db, st, detail=True)
    out["new_version_id"] = mv.id if mv else None
    return out


@router.delete("/strategies/{sid}")
def archive_strategy(sid: int, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    """Archiviert (Läufe und Versionen bleiben unveränderlich erhalten)."""
    st = _own_strategy(db, user, sid)
    st.archived = True
    db.commit()
    return {"id": st.id, "archived": True}


@router.post("/strategies/{sid}/promote")
def promote(sid: int, body: PromoteIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    st = _own_strategy(db, user, sid)
    if not body.confirm:
        raise ApiError(422, "bestaetigung_fehlt", "Freigabe nur mit ausdrücklicher Bestätigung (confirm: true)")
    try:
        mv = service.promote(db, st, body.version_id, user.id, body.note)
    except LookupError as e:
        raise ApiError(404, "nicht_gefunden", str(e)) from None
    except service.ConflictError as e:
        raise ApiError(409, "konflikt", str(e)) from None
    db.commit()
    out = service.strategy_view(db, st, detail=True)
    out["promoted"] = service.version_view(mv, st.champion_version_id)
    return out


@router.post("/strategies/{sid}/rollback")
def rollback(sid: int, body: RollbackIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    st = _own_strategy(db, user, sid)
    if not body.confirm:
        raise ApiError(422, "bestaetigung_fehlt", "Rollback nur mit ausdrücklicher Bestätigung (confirm: true)")
    try:
        mv = service.rollback(db, st, user.id, body.note)
    except service.ConflictError as e:
        raise ApiError(409, "konflikt", str(e)) from None
    db.commit()
    out = service.strategy_view(db, st, detail=True)
    out["restored"] = service.version_view(mv, st.champion_version_id)
    return out


# --------------------------------------------------------------------------- Backtests
@router.post("/backtests", dependencies=[Depends(rate_limit("backtests", 30, 60))])
def create_backtest(body: BacktestIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    strategy_id = version_id = None
    if body.strategy_id is not None:
        if body.config is not None:
            raise ApiError(422, "validierung", "Entweder strategy_id/version_id oder config angeben, nicht beides")
        st = _own_strategy(db, user, body.strategy_id)
        version_id = body.version_id or st.latest_version_id
        mv = db.get(ModelVersion, version_id) if version_id else None
        if mv is None or mv.kind != "strategy" or (mv.params or {}).get("strategy_id") != st.id:
            raise not_found("Version")
        cfg: dict = copy.deepcopy(mv.params["config"])
        strategy_id = st.id
    elif body.config is not None:
        cfg = body.config
    else:
        raise ApiError(422, "validierung", "config oder strategy_id erforderlich")
    if body.align_with_run_id is not None:
        ref = _own_run(db, user, body.align_with_run_id)
        for k in service.COMPARISON_KEYS:
            if k in ref.config:
                cfg[k] = copy.deepcopy(ref.config[k])
    try:
        run = service.create_run(db, user_id=user.id, config=cfg, strategy_id=strategy_id,
                                 model_version_id=version_id, kind=body.kind)
    except rules.ConfigError as e:
        raise _validation_error(e.problems) from None
    work = service.estimate_work(db, run.config)
    if body.force_async or work > service.SYNC_LIMIT:
        job = mi_jobs.enqueue(db, "strategy.backtest", {"run_id": run.id}, idem_key=f"strategy.backtest:{run.id}")
        run.job_id = job.id if job is not None else None
        db.commit()
        return JSONResponse({"job_id": run.job_id, "run_id": run.id, "status": "queued", "estimated_work": work},
                            status_code=202)
    service.execute_run(db, run.id)
    db.commit()
    out = service.run_view(run, detail=True)
    out["disclaimer"] = DISCLAIMER
    return JSONResponse(clean(out), status_code=201)


@router.get("/backtests")
def list_backtests(page: Page = Depends(), strategy_id: int | None = None, status: str | None = None,
                   user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    q = select(BacktestRun).where(BacktestRun.user_id == user.id)
    if strategy_id is not None:
        q = q.where(BacktestRun.strategy_id == strategy_id)
    if status:
        q = q.where(BacktestRun.status == status)
    total = db.scalar(select(func.count()).select_from(q.subquery())) or 0
    rows = db.scalars(q.order_by(BacktestRun.id.desc()).offset(page.offset).limit(page.limit + 1))
    return page.result([service.run_view(r, detail=False) for r in rows], total)


@router.get("/backtests/{rid}")
def get_backtest(rid: int, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    out = service.run_view(_own_run(db, user, rid), detail=True)
    out["disclaimer"] = DISCLAIMER
    return clean(out)


# --------------------------------------------------------------------------- Paper-Trading
@router.get("/paper/portfolios")
def list_paper(user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    items = paper.list_accounts(db, user.id)
    return {"items": items, "next_cursor": None, "total": len(items)}


@router.post("/paper/portfolios", status_code=201)
def create_paper(body: PaperPortfolioIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    try:
        pf = paper.create_account(db, user.id, body.name, Decimal(str(body.starting_cash)), body.base_currency,
                                  None, body.follow_ideas, body.benchmark_instrument_id)
        if body.config:
            paper.update_account(db, pf.id, config=body.config)
    except (paper.PaperError, ValueError, TypeError) as e:
        raise ApiError(422, "validierung", str(e)) from None
    db.commit()
    return paper.account_view(db, pf.id)


@router.get("/paper/portfolios/{pid}")
def get_paper(pid: int, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    _own_paper(db, user, pid)
    out = paper.account_view(db, pid)
    db.commit()  # get_account legt ggf. fehlende Kontoeinstellungen an
    return out


@router.patch("/paper/portfolios/{pid}")
def update_paper(pid: int, body: PaperPortfolioUpdate, user: User = Depends(current_user),
                 db: Session = Depends(get_db)) -> dict:
    _own_paper(db, user, pid)
    try:
        paper.update_account(db, pid, name=body.name, follow_ideas=body.follow_ideas, config=body.config)
    except (paper.PaperError, ValueError, TypeError) as e:
        raise ApiError(422, "validierung", str(e)) from None
    db.commit()
    return paper.account_view(db, pid)


@router.post("/paper/orders", status_code=201, dependencies=[Depends(rate_limit("paper_orders", 60, 60))])
def submit_paper_order(body: PaperOrderIn, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    """Virtuelle Order. Antwort enthält den Status (ausgefuehrt | offen | wartend | abgelehnt) samt Grund."""
    _own_paper(db, user, body.portfolio_id)
    inst = None
    if body.instrument_id is not None:
        inst = read.instrument(db, body.instrument_id)
    elif body.ticker:
        inst = read.instrument(db, body.ticker)
    if inst is None:
        raise not_found("Instrument")
    try:
        qty = Decimal(str(body.quantity).replace(",", "."))
        lim = Decimal(str(body.limit_price).replace(",", ".")) if body.limit_price not in (None, "") else None
    except InvalidOperation:
        raise ApiError(422, "validierung", "Stückzahl oder Limit ungültig") from None
    try:
        out = paper.submit_order(db, body.portfolio_id, inst.id, body.side, qty, body.order_type, lim,
                                 source="manuell", idem_key=f"u{user.id}:{body.idem_key}" if body.idem_key else None)
    except paper.PaperError as e:
        raise ApiError(422, "validierung", str(e)) from None
    except LookupError as e:
        raise ApiError(404, "nicht_gefunden", str(e)) from None
    db.commit()
    return out


@router.get("/paper/orders")
def list_paper_orders(page: Page = Depends(), portfolio_id: int | None = None, status: str | None = None,
                      user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    from mi.models import Instrument, Portfolio

    own = select(Portfolio.id).where(Portfolio.user_id == user.id, Portfolio.kind == "paper")
    q = select(PaperOrder).where(PaperOrder.portfolio_id.in_(own))
    if portfolio_id is not None:
        q = q.where(PaperOrder.portfolio_id == portfolio_id)
    if status:
        q = q.where(PaperOrder.status == status)
    total = db.scalar(select(func.count()).select_from(q.subquery())) or 0
    rows = list(db.scalars(q.order_by(PaperOrder.created_at.desc(), PaperOrder.id.desc()).offset(page.offset)
                           .limit(page.limit + 1)))
    return page.result([paper.order_view(o, db.get(Instrument, o.instrument_id)) for o in rows], total)


@router.post("/paper/orders/{oid}/cancel")
def cancel_paper_order(oid: int, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    o = db.get(PaperOrder, oid)
    if o is None:
        raise not_found("Order")
    _own_paper(db, user, o.portfolio_id)
    try:
        out = paper.cancel_order(db, oid)
    except paper.PaperError as e:
        raise ApiError(409, "konflikt", str(e)) from None
    db.commit()
    return out


@router.post("/paper/follow-ideas/run", status_code=202)
def run_follow_ideas(user: User = Depends(current_user), db: Session = Depends(get_db)):
    job = mi_jobs.enqueue(db, "strategy.paper_follow_ideas", {"trigger": "manuell"})
    db.commit()
    return {"job_id": job.id if job else None, "status": "queued"}


@router.get("/paper/history/{pid}")
def paper_history(pid: int, user: User = Depends(current_user), db: Session = Depends(get_db),
                  limit: int = Query(500, ge=1, le=5000)) -> dict:
    """Transaktionsjournal des Paper-Depots (nur source=paper)."""
    from mi.models import Transaction

    _own_paper(db, user, pid)
    rows = db.scalars(select(Transaction).where(Transaction.portfolio_id == pid)
                      .order_by(Transaction.executed_at.desc(), Transaction.id.desc()).limit(limit))
    return {"items": [{"id": t.id, "kind": t.kind, "executed_at": t.executed_at, "instrument_id": t.instrument_id,
                       "quantity": str(t.quantity) if t.quantity is not None else None,
                       "price": str(t.price) if t.price is not None else None,
                       "amount": str(t.amount) if t.amount is not None else None,
                       "fees": str(t.fees) if t.fees is not None else None, "currency": t.currency,
                       "fx_rate": str(t.fx_rate) if t.fx_rate is not None else None, "note": t.note}
                      for t in rows]}
