"""Risiko-API (F-PORTFOLIO, Kap. 15): Kennzahlen, Stresstests, Monte Carlo, Instrument-Risiko."""
from __future__ import annotations

from typing import Literal

import numpy as np
from fastapi import APIRouter, Depends
from mi.models import Instrument, Portfolio, User
from mi.risk import montecarlo, portfolio_risk, stress
from mi.risk.metrics import instrument_risk, risk_quality_factor
from mi.util import clean
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..deps import current_user, get_db, optional_user, rate_limit
from ..errors import ApiError, not_found

# Szenarien und Instrument-Risiko öffentlich; Portfolio-Risiko nur für das eigene Konto
router = APIRouter(prefix="/risk", tags=["Risiko"], dependencies=[Depends(optional_user)])


def _own(db: Session, user: User, portfolio_id: int) -> Portfolio:
    p = db.get(Portfolio, portfolio_id)
    if p is None or p.user_id != user.id:
        raise not_found("Portfolio")
    return p


class StressIn(BaseModel):
    portfolio_id: int
    scenarios: list[str] | None = None
    sector: str | None = None


class MonteCarloIn(BaseModel):
    portfolio_id: int | None = None
    horizon_days: int = Field(252, ge=5, le=252 * 30)
    paths: int = Field(5000, ge=montecarlo.MIN_PATHS, le=montecarlo.MAX_PATHS)
    seed: int = Field(42, ge=0, le=2**31 - 1)
    method: Literal["normal", "student_t", "bootstrap"] = "normal"
    df: float = Field(4.0, gt=2.0, le=100.0)
    rebalancing: Literal["none", "monthly", "yearly"] = "none"
    cashflow_monthly: float = Field(0.0, ge=0, le=1e9)
    fees_annual_pct: float = Field(0.0, ge=0, le=10)
    # Ohne Portfolio: eigene Annahmen (eine Anlage)
    initial_value: float | None = Field(None, gt=0, le=1e12)
    annual_return: float | None = Field(None, ge=-0.9, le=2.0)
    annual_volatility: float | None = Field(None, ge=0.0, le=3.0)


@router.get("/scenarios")
def get_scenarios():
    return clean({"items": [{"key": k, "label": v["label"], "description": v.get("description"),
                             "asset_class": v.get("asset_class", {}), "sector": v.get("sector", {}),
                             "currency": v.get("currency", {}), "param": v.get("param")}
                            for k, v in stress.scenarios().items()],
                  "note": "Hypothetische Annahmen, keine Prognosen."})


@router.get("/portfolio/{portfolio_id}")
def get_portfolio_risk(portfolio_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = _own(db, user, portfolio_id)
    res = portfolio_risk.portfolio_risk(db, p)
    res["historical_events"] = portfolio_risk.historical_events(db, p) if res.get("available") else []
    return clean(res)


@router.post("/stress")
def post_stress(body: StressIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = _own(db, user, body.portfolio_id)
    known = set(stress.scenarios())
    if body.scenarios and not set(body.scenarios) <= known:
        raise ApiError(422, "validierung", "Unbekanntes Szenario", sorted(set(body.scenarios) - known))
    return clean(portfolio_risk.portfolio_stress(db, p, body.scenarios, body.sector))


@router.post("/montecarlo", dependencies=[Depends(rate_limit("montecarlo", 10, 60))])
def post_montecarlo(body: MonteCarloIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    fees = body.fees_annual_pct / 100
    try:
        if body.portfolio_id is not None:
            p = _own(db, user, body.portfolio_id)
            res = portfolio_risk.portfolio_montecarlo(
                db, p, horizon_days=body.horizon_days, paths=body.paths, seed=body.seed, method=body.method,
                rebalancing=body.rebalancing, cashflow_monthly=body.cashflow_monthly, fees_annual=fees, df=body.df)
            res["assumptions"] = "Historische Tagesrenditen der aktuellen Positionen"
        else:
            if body.initial_value is None or body.annual_return is None or body.annual_volatility is None:
                raise ApiError(422, "validierung",
                               "Ohne Portfolio sind Startwert, erwartete Rendite und Volatilität anzugeben")
            if body.method == "bootstrap":
                raise ApiError(422, "validierung", "Bootstrap benötigt ein Portfolio mit Kurshistorie")
            mu = np.array([body.annual_return / 252])
            cov = np.array([[(body.annual_volatility ** 2) / 252]])
            res = montecarlo.simulate(mean=mu, cov=cov, weights=np.array([1.0]), initial_value=body.initial_value,
                                      horizon_days=body.horizon_days, paths=body.paths, seed=body.seed,
                                      method=body.method, rebalancing="none", cashflow_monthly=body.cashflow_monthly,
                                      fees_annual=fees, df=body.df)
            res["assumptions"] = (f"Eigene Annahmen: Rendite {body.annual_return * 100:.1f} % p. a., "
                                  f"Volatilität {body.annual_volatility * 100:.1f} % p. a.")
    except ValueError as exc:
        raise ApiError(422, "simulation", str(exc)) from exc
    return clean(res)


@router.get("/instrument/{instrument_id}")
def get_instrument_risk(instrument_id: int, db: Session = Depends(get_db)):
    if db.get(Instrument, instrument_id) is None:
        raise not_found("Instrument")
    info = instrument_risk(db, instrument_id)
    fs = risk_quality_factor(db, instrument_id)
    return clean({**info, "risk_quality": fs.as_dict() if fs else None,
                  "note": "Risiko ist getrennt vom Score ausgewiesen; Werte aus gespeicherten Tageskursen."})
