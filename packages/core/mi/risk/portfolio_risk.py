"""Portfolio-Risiko (Kap. 15): Kennzahlen, Konzentration, Liquidität, FX, VaR, Stress, Monte Carlo,
historische Ereignisvergleiche. Alles auf Basis gespeicherter Kurse – fehlen sie, steht „nicht verfügbar“.
"""
from __future__ import annotations

from datetime import datetime, timedelta

import numpy as np
import pandas as pd
from sqlalchemy.orm import Session

from ..data import read
from ..data.licensing import redact_quote
from ..models import Portfolio, Quote, utcnow
from ..portfolio import service
from . import montecarlo, stress
from .metrics import ADV_PARTICIPATION, hhi, liquidity_days, returns_stats

HISTORICAL_EVENTS = [
    {"key": "dotcom", "label": "Dotcom-Crash", "start": "2000-03-24", "end": "2002-10-09"},
    {"key": "finanzkrise", "label": "Finanzkrise 2008/09", "start": "2008-09-12", "end": "2009-03-09"},
    {"key": "eurokrise", "label": "Euro-Schuldenkrise 2011", "start": "2011-07-01", "end": "2011-09-22"},
    {"key": "covid", "label": "Corona-Crash 2020", "start": "2020-02-19", "end": "2020-03-23"},
    {"key": "zinsschock", "label": "Zinsschock 2022", "start": "2022-01-03", "end": "2022-10-12"},
]


def _float(x) -> float | None:
    return float(x) if x is not None else None


def holdings_frame(db: Session, portfolio: Portfolio) -> tuple[dict, list[dict], object]:
    summ, rows, led = service.summary(db, portfolio)
    return summ, rows, led


def return_matrix(db: Session, instrument_ids: list[int], days: int = 730) -> pd.DataFrame:
    if not instrument_ids:
        return pd.DataFrame()
    closes = read.daily_closes(db, instrument_ids, start=utcnow() - timedelta(days=days), adjusted=True)
    if closes.empty:
        return closes
    return closes.ffill(limit=3).pct_change(fill_method=None).iloc[1:]


def portfolio_risk(db: Session, portfolio: Portfolio) -> dict:
    summ, rows, led = holdings_frame(db, portfolio)
    base = portfolio.base_currency or "EUR"
    valued = [r for r in rows if r["market_value"] is not None]
    total_sec = sum(float(r["market_value"]) for r in valued)
    cash = float(led.cash)
    total = total_sec + max(cash, 0.0)
    warnings = list(summ["warnings"])
    if not valued:
        return {"available": False, "reason": "Keine bewerteten Positionen", "warnings": warnings}
    ids = [r["instrument_id"] for r in valued]
    weights = np.array([float(r["market_value"]) for r in valued]) / total_sec
    rets = return_matrix(db, ids)
    stats = None
    contributions = []
    if not rets.empty:
        cols = [i for i in ids if i in rets.columns]
        sub = rets[cols].dropna(how="all")
        if len(cols) < len(ids):
            warnings.append("Für einige Positionen fehlt die Kurshistorie – Risikokennzahlen ohne diese Positionen")
        w = np.array([weights[ids.index(i)] for i in cols])
        if w.sum() > 0 and len(sub) >= 30:
            w = w / w.sum()
            filled = sub.fillna(0.0)
            port = filled.values @ w
            port_s = pd.Series(port, index=sub.index)
            bench = None
            if portfolio.benchmark_instrument_id:
                b = read.bars(db, portfolio.benchmark_instrument_id, "1d", start=sub.index[0], adjusted=True)
                if not b.empty:
                    bench = b["close"].pct_change(fill_method=None).dropna()
            stats = returns_stats(port_s, kind="return", benchmark=bench)
            cov = np.cov(filled.values.T) if len(cols) > 1 else np.array([[filled.values.var(ddof=1)]])
            port_var = float(w @ cov @ w)
            if port_var > 0:
                mctr = (cov @ w) * w / port_var
                contributions = [{"instrument_id": i, "ticker": next(r["ticker"] for r in valued if r["instrument_id"] == i),
                                  "weight": float(wi), "risk_contribution": float(c)} for i, wi, c in zip(cols, w, mctr, strict=False)]
        else:
            warnings.append("Zu wenig gemeinsame Kurshistorie (mind. 30 Tage) für Portfolio-Kennzahlen")
    # Liquidität
    liq = []
    for r in valued:
        q = redact_quote(db.get(Quote, r["instrument_id"]))
        days = liquidity_days(float(r["market_value"]), q.avg_volume_20d if q else None,
                              float(r["price"]) if r["price"] is not None else None,
                              float(r["fx_rate"]) if r["fx_rate"] is not None else 1.0)
        liq.append({"instrument_id": r["instrument_id"], "ticker": r["ticker"], "value": float(r["market_value"]),
                    "days_to_liquidate": days})
    # FX-Exposure
    fx_exp: dict[str, float] = {}
    for r in valued:
        fx_exp[r["currency"]] = fx_exp.get(r["currency"], 0.0) + float(r["market_value"])
    if cash > 0:
        fx_exp[base] = fx_exp.get(base, 0.0) + cash
    fx_list = [{"currency": k, "value": v, "pct": v / total if total else None, "foreign": k != base}
               for k, v in sorted(fx_exp.items(), key=lambda kv: -kv[1])]
    var_amounts = None
    if stats and stats.get("var_95", {}).get("historical_var") is not None:
        v95, v99 = stats["var_95"], stats["var_99"]
        var_amounts = {
            "var_95_1d": v95["historical_var"] * total_sec, "cvar_95_1d": v95["historical_cvar"] * total_sec,
            "var_99_1d": (v99["historical_var"] or 0) * total_sec,
            "param_var_95_1d": v95["parametric_var"] * total_sec,
            "var_95_10d": v95["historical_var"] * np.sqrt(10) * total_sec,
        }
    return {
        "available": True,
        "as_of": utcnow(),
        "value": total, "securities_value": total_sec, "cash": cash, "base_currency": base,
        "stats": stats,
        "var_amounts": var_amounts,
        "concentration": {**hhi([float(r["market_value"]) for r in valued]),
                          "largest": max(valued, key=lambda r: r["market_value"])["ticker"],
                          "largest_pct": max(float(r["market_value"]) for r in valued) / total if total else None},
        "risk_contributions": contributions,
        "liquidity": {"participation": ADV_PARTICIPATION, "positions": liq},
        "fx_exposure": fx_list,
        "warnings": sorted(set(warnings)),
        "method": ("Historische Tagesrenditen (bis 2 Jahre, bereinigt) mit heutigen Gewichten; VaR/CVaR historisch "
                   "und parametrisch (Normalverteilung), 10-Tage-VaR per √10-Näherung."),
    }


def stress_positions(rows: list[dict]) -> list[dict]:
    return [{"label": r["ticker"] or str(r["instrument_id"]), "instrument_id": r["instrument_id"],
             "value": float(r["market_value"]), "asset_class": r["asset_class"], "sector": r["sector"],
             "currency": r["currency"]} for r in rows if r["market_value"] is not None]


def portfolio_stress(db: Session, portfolio: Portfolio, scenario_keys: list[str] | None = None,
                     sector: str | None = None) -> dict:
    summ, rows, led = holdings_frame(db, portfolio)
    pos = stress_positions(rows)
    res = stress.run(pos, scenario_keys, base=portfolio.base_currency or "EUR", cash=max(float(led.cash), 0.0),
                     sector_param=sector)
    return {"scenarios": res, "unvalued": [r["ticker"] for r in rows if r["market_value"] is None],
            "note": "Hypothetische Schockszenarien – keine Prognose. Schockhöhen in den Einstellungen anpassbar.",
            "sectors": sorted({p["sector"] for p in pos if p["sector"]})}


def portfolio_montecarlo(db: Session, portfolio: Portfolio, *, horizon_days: int = 252, paths: int = 5000,
                         seed: int = 42, method: str = "normal", rebalancing: str = "none",
                         cashflow_monthly: float = 0.0, fees_annual: float = 0.0, df: float = 4.0,
                         history_days: int = 1095) -> dict:
    summ, rows, led = holdings_frame(db, portfolio)
    valued = [r for r in rows if r["market_value"] is not None]
    if not valued:
        raise ValueError("Keine bewerteten Positionen für die Simulation")
    ids = [r["instrument_id"] for r in valued]
    rets = return_matrix(db, ids, days=history_days)
    cols = [i for i in ids if not rets.empty and i in rets.columns and rets[i].notna().sum() >= 60]
    if not cols:
        raise ValueError("Zu wenig Kurshistorie (mind. 60 Tage) für die Simulation")
    sub = rets[cols].dropna()
    if len(sub) < 60:
        raise ValueError("Zu wenig gemeinsame Kurshistorie (mind. 60 Tage) für die Simulation")
    values = np.array([float(next(r["market_value"] for r in valued if r["instrument_id"] == i)) for i in cols])
    initial = float(values.sum()) + max(float(led.cash), 0.0)
    w = values / values.sum()
    kwargs = dict(weights=w, initial_value=float(values.sum()), horizon_days=horizon_days, paths=paths, seed=seed,
                  method=method, rebalancing=rebalancing, cashflow_monthly=cashflow_monthly, fees_annual=fees_annual,
                  df=df)
    if method == "bootstrap":
        res = montecarlo.simulate(history=sub.values, **kwargs)
    else:
        res = montecarlo.simulate(mean=sub.mean().values, cov=np.atleast_2d(np.cov(sub.values.T)), **kwargs)
    excluded = [r["ticker"] for r in valued if r["instrument_id"] not in cols]
    res.update({"history_from": sub.index[0], "history_to": sub.index[-1], "history_days": len(sub),
                "excluded": excluded, "cash_excluded": max(float(led.cash), 0.0), "portfolio_value": initial})
    return res


def historical_events(db: Session, portfolio: Portfolio) -> list[dict]:
    summ, rows, led = holdings_frame(db, portfolio)
    valued = [r for r in rows if r["market_value"] is not None]
    total = sum(float(r["market_value"]) for r in valued)
    out = []
    for ev in HISTORICAL_EVENTS:
        start, end = datetime.fromisoformat(ev["start"]), datetime.fromisoformat(ev["end"])
        covered = 0.0
        pnl = 0.0
        details = []
        for r in valued:
            df = read.bars(db, r["instrument_id"], "1d", start=start - timedelta(days=7), end=end + timedelta(days=1),
                           adjusted=True)
            if df.empty or df.index[0] > start + timedelta(days=7) or df.index[-1] < end - timedelta(days=7):
                details.append({"ticker": r["ticker"], "return": None})
                continue
            ret = float(df["close"].iloc[-1] / df["close"].iloc[0] - 1)
            covered += float(r["market_value"])
            pnl += float(r["market_value"]) * ret
            details.append({"ticker": r["ticker"], "return": ret})
        coverage = covered / total if total else 0.0
        out.append({**ev, "available": coverage > 0, "coverage": coverage,
                    "return": (pnl / covered) if covered else None, "pnl_if_repeated": pnl if covered else None,
                    "positions": details,
                    "note": None if coverage >= 0.999 else (
                        "Historische Daten nicht verfügbar" if coverage == 0 else
                        "Nur teilweise abgedeckt – Positionen ohne Historie fehlen")})
    return out
