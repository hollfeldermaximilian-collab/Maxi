"""Kennzahlen für Backtests (dokumentierte Definitionen, Kap. 16).

* Tagesrenditen aus der täglichen Equity-Kurve (Schlussbewertung).
* Annualisierung mit 252 Handelstagen; CAGR über Kalendertage (365,25).
* Sharpe/Sortino mit risikofreiem Zins `rf` (p. a., Standard 0) – Tagesbasis rf/252.
* Max. Drawdown: größter prozentualer Rückgang vom laufenden Höchststand.
* Calmar = CAGR / |max. Drawdown|.
* Turnover p. a. = (Σ gehandeltes Volumen / 2) / Ø Equity / Jahre.
* Alpha p. a. = (μ_s − rf_d − β·(μ_b − rf_d))·252; β = Cov(s,b)/Var(b) auf Tagesrenditen.
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd
from scipy import stats

TRADING_DAYS = 252
EULER_GAMMA = 0.5772156649015329


def _f(x) -> float | None:
    if x is None:
        return None
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(v) or math.isinf(v) else v


def equity_metrics(equity: pd.Series, rf: float = 0.0) -> dict:
    eq = equity.dropna()
    out: dict = {"start_value": None, "end_value": None, "total_return_pct": None, "cagr_pct": None,
                 "volatility_pct": None, "sharpe": None, "sortino": None, "max_drawdown_pct": None,
                 "calmar": None, "best_day_pct": None, "worst_day_pct": None, "days": int(len(eq)),
                 "sharpe_daily": None, "skew": None, "kurtosis": None}
    if len(eq) < 2 or eq.iloc[0] <= 0:
        return out
    r = eq.pct_change().dropna()
    years = max((eq.index[-1] - eq.index[0]).days / 365.25, 1 / 365.25)
    total = eq.iloc[-1] / eq.iloc[0] - 1
    out["start_value"] = _f(eq.iloc[0])
    out["end_value"] = _f(eq.iloc[-1])
    out["total_return_pct"] = _f(total * 100)
    out["cagr_pct"] = _f(((eq.iloc[-1] / eq.iloc[0]) ** (1 / years) - 1) * 100) if eq.iloc[-1] > 0 else -100.0
    rf_d = rf / TRADING_DAYS
    sd = r.std(ddof=1)
    if len(r) > 1 and sd and sd > 0:
        out["volatility_pct"] = _f(sd * math.sqrt(TRADING_DAYS) * 100)
        out["sharpe_daily"] = _f((r.mean() - rf_d) / sd)
        out["sharpe"] = _f((r.mean() - rf_d) / sd * math.sqrt(TRADING_DAYS))
        downside = r[r < rf_d] - rf_d
        dd_sd = math.sqrt((downside ** 2).sum() / len(r)) if len(r) else 0
        out["sortino"] = _f((r.mean() - rf_d) / dd_sd * math.sqrt(TRADING_DAYS)) if dd_sd > 0 else None
        out["skew"] = _f(stats.skew(r, bias=False)) if len(r) > 2 else None
        out["kurtosis"] = _f(stats.kurtosis(r, fisher=False, bias=False)) if len(r) > 3 else None
    elif len(r) > 1:
        out["volatility_pct"] = 0.0
    peak = eq.cummax()
    dd = eq / peak - 1
    out["max_drawdown_pct"] = _f(dd.min() * 100)
    if out["max_drawdown_pct"] and out["max_drawdown_pct"] < 0 and out["cagr_pct"] is not None:
        out["calmar"] = _f(out["cagr_pct"] / abs(out["max_drawdown_pct"]))
    out["best_day_pct"] = _f(r.max() * 100) if len(r) else None
    out["worst_day_pct"] = _f(r.min() * 100) if len(r) else None
    return out


def drawdown_series(equity: pd.Series) -> pd.Series:
    eq = equity.dropna()
    return (eq / eq.cummax() - 1) * 100


def relative_metrics(equity: pd.Series, bench: pd.Series | None, rf: float = 0.0) -> dict:
    out = {"beta": None, "alpha_pct": None, "correlation": None, "excess_return_pct": None,
           "tracking_error_pct": None, "information_ratio": None}
    if bench is None or bench.dropna().empty:
        return out
    df = pd.concat([equity.rename("s"), bench.rename("b")], axis=1).ffill().dropna()
    if len(df) < 3:
        return out
    r = df.pct_change().dropna()
    var_b = r["b"].var(ddof=1)
    rf_d = rf / TRADING_DAYS
    if var_b and var_b > 0:
        beta = r["s"].cov(r["b"]) / var_b
        out["beta"] = _f(beta)
        out["alpha_pct"] = _f((r["s"].mean() - rf_d - beta * (r["b"].mean() - rf_d)) * TRADING_DAYS * 100)
    out["correlation"] = _f(r["s"].corr(r["b"]))
    tot_s = df["s"].iloc[-1] / df["s"].iloc[0] - 1
    tot_b = df["b"].iloc[-1] / df["b"].iloc[0] - 1
    out["excess_return_pct"] = _f((tot_s - tot_b) * 100)
    diff = r["s"] - r["b"]
    te = diff.std(ddof=1)
    if te and te > 0:
        out["tracking_error_pct"] = _f(te * math.sqrt(TRADING_DAYS) * 100)
        out["information_ratio"] = _f(diff.mean() / te * math.sqrt(TRADING_DAYS))
    return out


def trade_metrics(closed: list[dict], traded_notional: float, avg_equity: float, years: float,
                  exposure: pd.Series | None, fees_total: float, n_executions: int) -> dict:
    wins = [t for t in closed if t["pnl"] > 0]
    losses = [t for t in closed if t["pnl"] <= 0]
    gross_win = sum(t["pnl"] for t in wins)
    gross_loss = -sum(t["pnl"] for t in losses)
    return {
        "executions": n_executions,
        "closed_trades": len(closed),
        "hit_rate_pct": _f(len(wins) / len(closed) * 100) if closed else None,
        "avg_win": _f(gross_win / len(wins)) if wins else None,
        "avg_loss": _f(-gross_loss / len(losses)) if losses else None,
        "profit_factor": _f(gross_win / gross_loss) if gross_loss > 0 else None,
        "avg_holding_days": _f(np.mean([t["holding_days"] for t in closed])) if closed else None,
        "turnover_pct_pa": _f(traded_notional / 2 / avg_equity / years * 100) if avg_equity > 0 and years > 0 else None,
        "exposure_avg_pct": _f(exposure.mean() * 100) if exposure is not None and len(exposure) else None,
        "fees_total": _f(fees_total),
    }


def deflated_sharpe(sharpe_daily: float | None, n_obs: int, trial_sharpes: list[float], skew: float | None,
                    kurtosis: float | None, n_trials: int) -> dict:
    """Deflated Sharpe Ratio (Bailey & López de Prado, 2014) auf Tagesbasis.

    SR0 = sqrt(V[SR]) · ((1−γ)·Φ⁻¹(1−1/N) + γ·Φ⁻¹(1−1/(N·e)))
    DSR = Φ((SR − SR0)·sqrt(T−1) / sqrt(1 − γ3·SR + (γ4−1)/4·SR²))
    Bei N = 1 entspricht DSR der Probabilistic Sharpe Ratio gegen 0.
    """
    out = {"n_trials": n_trials, "sr0_daily": None, "dsr": None, "psr": None,
           "interpretation": None}
    if sharpe_daily is None or n_obs < 10:
        out["interpretation"] = "Zu wenige Beobachtungen für eine Aussage."
        return out
    g3 = skew if skew is not None else 0.0
    g4 = kurtosis if kurtosis is not None else 3.0
    denom = 1 - g3 * sharpe_daily + (g4 - 1) / 4 * sharpe_daily ** 2
    if denom <= 0:
        denom = 1e-9
    sr0 = 0.0
    if n_trials > 1:
        var = float(np.var(trial_sharpes, ddof=1)) if len(trial_sharpes) > 1 else 0.0
        sr0 = math.sqrt(max(var, 0.0)) * ((1 - EULER_GAMMA) * stats.norm.ppf(1 - 1 / n_trials)
                                          + EULER_GAMMA * stats.norm.ppf(1 - 1 / (n_trials * math.e)))
    psr = stats.norm.cdf(sharpe_daily * math.sqrt(n_obs - 1) / math.sqrt(denom))
    dsr = stats.norm.cdf((sharpe_daily - sr0) * math.sqrt(n_obs - 1) / math.sqrt(denom))
    out.update({"sr0_daily": _f(sr0), "dsr": _f(dsr), "psr": _f(psr)})
    if dsr >= 0.95:
        out["interpretation"] = "Sharpe-Ratio auch nach Korrektur für Mehrfachtests statistisch belastbar (DSR ≥ 95 %)."
    elif dsr >= 0.5:
        out["interpretation"] = "Ergebnis nach Korrektur für Mehrfachtests nicht belastbar – Zufall plausibel."
    else:
        out["interpretation"] = "Nach Korrektur für Mehrfachtests kein Hinweis auf echte Überrendite."
    return out
