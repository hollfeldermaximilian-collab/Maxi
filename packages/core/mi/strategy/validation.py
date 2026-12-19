"""Robustheitsprüfungen (Kap. 16): Train/Validierung/Test, Walk-forward, Sensitivität,
Risiko multipler Tests (Deflated Sharpe).

Parameterauswahl erfolgt ausschließlich auf Trainingsdaten (höchste Sharpe-Ratio, bei Gleichstand
die erste Kombination). Validierungs-/Testzeiträume sind Out-of-sample und werden mit frischem
Startkapital, aber mit vorhandener Vorlaufhistorie für Indikatoren gerechnet.
"""
from __future__ import annotations

import copy
import itertools
import math

import pandas as pd

from . import backtest, rules
from .metrics import deflated_sharpe, equity_metrics


def grid_combos(cfg: dict) -> list[dict]:
    grid = cfg.get("grid") or {}
    if not grid:
        return [{}]
    keys = sorted(grid)
    return [dict(zip(keys, vals, strict=True)) for vals in itertools.product(*(grid[k] for k in keys))]


def apply_combo(cfg: dict, combo: dict) -> dict:
    c = copy.deepcopy(cfg)
    for path, val in combo.items():
        rules.set_path(c, path, val)
    c["grid"] = None
    return c


def _sharpe(res: dict) -> float:
    s = res["metrics"].get("sharpe")
    return s if s is not None else -math.inf


def _best(data, cfg: dict, combos: list[dict], start, end) -> tuple[dict, list[dict]]:
    rows = []
    for combo in combos:
        res = backtest.run(data, apply_combo(cfg, combo), start, end, detail=False)
        rows.append({"params": combo, "metrics": _slim(res["metrics"])})
    best_idx = max(range(len(rows)), key=lambda i: (_sharpe({"metrics": rows[i]["metrics"]}), -i))
    return combos[best_idx], rows


def _slim(m: dict) -> dict:
    keys = ("total_return_pct", "cagr_pct", "volatility_pct", "sharpe", "sortino", "max_drawdown_pct", "calmar",
            "hit_rate_pct", "turnover_pct_pa", "closed_trades", "sharpe_daily", "days")
    return {k: m.get(k) for k in keys}


def split_dates(timeline: pd.DatetimeIndex, fractions=(0.6, 0.2, 0.2)) -> list[tuple[pd.Timestamp, pd.Timestamp]]:
    n = len(timeline)
    a = int(n * fractions[0])
    b = int(n * (fractions[0] + fractions[1]))
    return [(timeline[0], timeline[max(a - 1, 0)]), (timeline[min(a, n - 1)], timeline[max(b - 1, 0)]),
            (timeline[min(b, n - 1)], timeline[-1])]


def validate(data, cfg: dict, folds: int = 4, prior_trial_sharpes: list[float] | None = None) -> dict:
    """Vollständige Validierung: Sensitivität, Train/Val/Test, Walk-forward, Deflated Sharpe."""
    tl = data.timeline
    out: dict = {"warnings": []}
    combos = grid_combos(cfg)
    if len(tl) < 60:
        out["warnings"].append("Zu kurze Historie für Train/Validierung/Test (mind. 60 Handelstage).")
        return out

    # Sensitivität über den Gesamtzeitraum
    sens = []
    for combo in combos:
        res = backtest.run(data, apply_combo(cfg, combo), detail=False)
        sens.append({"params": combo, "metrics": _slim(res["metrics"])})
    out["sensitivity"] = {"params": sorted((cfg.get("grid") or {}).keys()), "rows": sens}

    # Train / Validierung / Test
    (tr_s, tr_e), (va_s, va_e), (te_s, te_e) = split_dates(tl)
    best, train_rows = _best(data, cfg, combos, tr_s, tr_e)
    chosen = apply_combo(cfg, best)
    seg = {}
    for name, (s, e) in (("train", (tr_s, tr_e)), ("validierung", (va_s, va_e)), ("test", (te_s, te_e))):
        r = backtest.run(data, chosen, s, e, detail=False)
        seg[name] = {"start": s.date().isoformat(), "end": e.date().isoformat(), "metrics": _slim(r["metrics"])}
    out["split"] = {"chosen_params": best, "segments": seg}
    tr, te = seg["train"]["metrics"].get("sharpe"), seg["test"]["metrics"].get("sharpe")
    if tr is not None and te is not None and tr > 0 and te < tr * 0.5:
        out["warnings"].append("Deutlicher Leistungsabfall außerhalb der Trainingsdaten – Überanpassung wahrscheinlich.")

    # Walk-forward (expandierendes Trainingsfenster)
    folds = max(2, min(folds, 8))
    n = len(tl)
    first_train = int(n * 0.4)
    step = max((n - first_train) // folds, 1)
    wf = []
    oos_returns = []
    for k in range(folds):
        t_start = first_train + k * step
        t_end = n - 1 if k == folds - 1 else min(first_train + (k + 1) * step - 1, n - 1)
        if t_start >= n or t_end <= t_start:
            break
        best_k, _ = _best(data, cfg, combos, tl[0], tl[t_start - 1])
        r = backtest.run(data, apply_combo(cfg, best_k), tl[t_start], tl[t_end], detail=False)
        eq = r["equity"]
        if len(eq) > 1:
            oos_returns.append(eq.pct_change().dropna())
        wf.append({"fold": k + 1, "train": [tl[0].date().isoformat(), tl[t_start - 1].date().isoformat()],
                   "test": [tl[t_start].date().isoformat(), tl[t_end].date().isoformat()],
                   "params": best_k, "metrics": _slim(r["metrics"])})
    oos = None
    if oos_returns:
        rets = pd.concat(oos_returns)
        rets = rets[~rets.index.duplicated(keep="first")].sort_index()
        eq = (1 + rets).cumprod() * float(cfg["initial_capital"])
        oos = _slim(equity_metrics(eq, cfg.get("risk_free_rate", 0.0)))
        out["walk_forward_curve"] = [{"x": ts.date().isoformat(), "y": round(float(v), 4)} for ts, v in eq.items()]
    out["walk_forward"] = {"folds": wf, "out_of_sample": oos}

    # Risiko multipler Tests
    trial_sharpes = [r["metrics"]["sharpe_daily"] for r in sens if r["metrics"].get("sharpe_daily") is not None]
    trial_sharpes += [s for s in (prior_trial_sharpes or []) if s is not None]
    full = backtest.run(data, chosen, detail=False)
    m = full["metrics"]
    n_trials = max(len(combos) + len(prior_trial_sharpes or []), 1)
    out["multiple_testing"] = {
        "variants_in_run": len(combos),
        "prior_runs": len(prior_trial_sharpes or []),
        **deflated_sharpe(m.get("sharpe_daily"), m.get("days") or 0, trial_sharpes, m.get("skew"), m.get("kurtosis"),
                          n_trials),
    }
    if n_trials > 1:
        out["warnings"].append(f"{n_trials} Varianten getestet – Kennzahlen der besten Variante sind nach oben verzerrt "
                               "(siehe Deflated Sharpe).")
    return out
