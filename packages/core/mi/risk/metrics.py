"""Risikokennzahlen (Kap. 15) – getrennt vom Score.

Methoden (dokumentiert):
* Volatilität: Standardabweichung täglicher einfacher Renditen × √252.
* Maximaler Drawdown: größter Rückgang vom laufenden Hoch.
* VaR/CVaR historisch: empirisches (1−α)-Quantil der Tagesrenditen bzw. Mittel der
  Renditen darunter; parametrisch: Normalverteilung mit Stichprobenmittel/-streuung.
  Ausweis als positiver Verlust in Prozent für 1 Tag; mehrtägig per √t-Skalierung (Näherung).
* Konzentration: Herfindahl-Hirschman-Index der Gewichte (0–1) und effektive Positionszahl 1/HHI.
* Liquidität: Tage bis zur Auflösung bei max. 20 % des durchschnittlichen Tagesumsatzes.
"""
from __future__ import annotations

import math
from datetime import timedelta

import numpy as np
import pandas as pd
from scipy.stats import norm
from sqlalchemy.orm import Session

from ..data import read
from ..models import Instrument, utcnow
from ..scoring.types import FactorScore

TRADING_DAYS = 252
ADV_PARTICIPATION = 0.20


def _returns(series: pd.Series, kind: str) -> pd.Series:
    s = pd.Series(series, dtype=float).dropna()
    if kind == "price":
        s = s[s > 0]
        return s.pct_change(fill_method=None).dropna()
    return s


def max_drawdown(prices: pd.Series) -> float | None:
    p = pd.Series(prices, dtype=float).dropna()
    if len(p) < 2:
        return None
    peak = p.cummax()
    dd = p / peak - 1.0
    return float(-dd.min())


def var_cvar(returns: pd.Series, alpha: float = 0.95) -> dict:
    r = pd.Series(returns, dtype=float).dropna()
    if len(r) < 30:
        return {"alpha": alpha, "historical_var": None, "historical_cvar": None, "parametric_var": None,
                "parametric_cvar": None, "observations": len(r)}
    q = float(np.quantile(r, 1 - alpha))
    tail = r[r <= q]
    mu, sd = float(r.mean()), float(r.std(ddof=1))
    z = norm.ppf(1 - alpha)
    p_var = -(mu + z * sd)
    p_cvar = -(mu - sd * norm.pdf(z) / (1 - alpha))
    return {"alpha": alpha, "historical_var": -q, "historical_cvar": float(-tail.mean()) if len(tail) else -q,
            "parametric_var": p_var, "parametric_cvar": p_cvar, "observations": len(r)}


def returns_stats(series: pd.Series, kind: str = "price", periods_per_year: int = TRADING_DAYS,
                  rf: float = 0.0, benchmark: pd.Series | None = None) -> dict:
    """Kennzahlen einer Preis- (kind="price") oder Renditereihe (kind="return")."""
    r = _returns(series, kind)
    n = len(r)
    out: dict = {"observations": n}
    if n < 2:
        return {**out, "volatility": None, "mean_return": None, "cagr": None, "sharpe": None, "sortino": None,
                "max_drawdown": None, "var_95": var_cvar(r, 0.95), "var_99": var_cvar(r, 0.99)}
    vol = float(r.std(ddof=1) * math.sqrt(periods_per_year))
    mean_ann = float(r.mean() * periods_per_year)
    growth = float((1 + r).prod())
    years = n / periods_per_year
    cagr = growth ** (1 / years) - 1 if years > 0 and growth > 0 else None
    downside = r[r < 0]
    dvol = float(downside.std(ddof=1) * math.sqrt(periods_per_year)) if len(downside) > 1 else None
    prices = (1 + r).cumprod() if kind == "return" else pd.Series(series, dtype=float).dropna()
    out.update({
        "volatility": vol,
        "mean_return": mean_ann,
        "cagr": cagr,
        "sharpe": (mean_ann - rf) / vol if vol > 0 else None,
        "sortino": (mean_ann - rf) / dvol if dvol else None,
        "max_drawdown": max_drawdown(prices),
        "skew": float(r.skew()) if n > 2 else None,
        "kurtosis": float(r.kurt()) if n > 3 else None,
        "var_95": var_cvar(r, 0.95),
        "var_99": var_cvar(r, 0.99),
    })
    if benchmark is not None:
        b = _returns(benchmark, kind)
        j = pd.concat([r, b], axis=1, join="inner").dropna()
        if len(j) >= 30 and j.iloc[:, 1].var() > 0:
            cov = np.cov(j.iloc[:, 0], j.iloc[:, 1])
            out["beta"] = float(cov[0, 1] / cov[1, 1])
            out["correlation"] = float(np.corrcoef(j.iloc[:, 0], j.iloc[:, 1])[0, 1])
    return out


def hhi(weights: list[float]) -> dict:
    w = np.array([x for x in weights if x is not None and x > 0], dtype=float)
    if w.size == 0:
        return {"hhi": None, "effective_positions": None}
    w = w / w.sum()
    h = float((w ** 2).sum())
    return {"hhi": h, "effective_positions": 1.0 / h if h > 0 else None}


def liquidity_days(position_value: float, avg_volume: float | None, price: float | None, fx: float = 1.0) -> float | None:
    if not avg_volume or not price or avg_volume <= 0 or price <= 0:
        return None
    adv_value = avg_volume * price * fx
    return position_value / (adv_value * ADV_PARTICIPATION)


def _avg_turnover(df: pd.DataFrame, days: int = 20) -> float | None:
    if df.empty or "volume" not in df:
        return None
    sub = df.tail(days)
    tv = (sub["close"] * sub["volume"]).dropna()
    return float(tv.mean()) if len(tv) else None


def _piecewise(x: float, points: list[tuple[float, float]]) -> float:
    xs, ys = zip(*points, strict=False)
    return float(np.interp(x, xs, ys))


def instrument_risk(db: Session, instrument_id: int, days: int = 365) -> dict:
    inst = db.get(Instrument, instrument_id)
    start = utcnow() - timedelta(days=days)
    df = read.bars(db, instrument_id, "1d", start=start, adjusted=True)
    if df.empty:
        return {"instrument_id": instrument_id, "available": False, "reason": "Keine Kurshistorie"}
    stats = returns_stats(df["close"])
    turnover = _avg_turnover(read.bars(db, instrument_id, "1d", start=start, adjusted=False))
    ccy = inst.currency if inst else None
    fx = read.fx_rate(db, ccy, "EUR") if ccy and ccy != "EUR" else 1.0
    return {"instrument_id": instrument_id, "ticker": inst.ticker if inst else None, "available": True,
            "from": df.index[0], "to": df.index[-1], **stats,
            "avg_turnover_20d": turnover, "avg_turnover_20d_eur": turnover * fx if turnover and fx else None,
            "currency": ccy}


def risk_quality_factor(db: Session, instrument_id: int) -> FactorScore | None:
    """Risikoqualität 0–100 (höher = geringeres Risiko) aus Volatilität, Drawdown und Liquidität (1 Jahr)."""
    info = instrument_risk(db, instrument_id)
    if not info.get("available") or (info.get("observations") or 0) < 120:
        return None
    vol, mdd = info.get("volatility"), info.get("max_drawdown")
    if vol is None or mdd is None:
        return None
    s_vol = _piecewise(vol, [(0.10, 95), (0.20, 75), (0.30, 55), (0.45, 35), (0.70, 15), (1.20, 0)])
    s_dd = _piecewise(mdd, [(0.05, 95), (0.15, 75), (0.30, 50), (0.50, 25), (0.80, 5)])
    parts = [(s_vol, 0.45), (s_dd, 0.35)]
    tv = info.get("avg_turnover_20d_eur")
    s_liq = None
    if tv:
        s_liq = _piecewise(math.log10(max(tv, 1.0)), [(5, 10), (6, 45), (7, 70), (8, 90), (9, 100)])
        parts.append((s_liq, 0.20))
    score = sum(s * w for s, w in parts) / sum(w for _, w in parts)
    n = info["observations"]
    as_of = info["to"].to_pydatetime() if hasattr(info["to"], "to_pydatetime") else info["to"]
    reason = (f"Volatilität {vol * 100:.1f} % p. a., max. Rückgang {mdd * 100:.1f} % (1 Jahr)"
              + (f", Ø Tagesumsatz {tv / 1e6:.1f} Mio. EUR" if tv else ", Umsatz unbekannt"))
    metrics = [
        {"name": "volatilitaet_1j", "value": vol, "unit": "ratio", "source": "berechnet aus Tageskursen", "as_of": as_of},
        {"name": "max_drawdown_1j", "value": mdd, "unit": "ratio", "source": "berechnet aus Tageskursen", "as_of": as_of},
    ]
    if tv:
        metrics.append({"name": "umsatz_20t_eur", "value": tv, "unit": "EUR", "source": "berechnet", "as_of": as_of})
    return FactorScore(score=round(float(score), 2), reason=reason, metrics=metrics,
                       confidence=round(min(1.0, n / TRADING_DAYS) * (1.0 if tv else 0.85), 3), as_of=as_of)
