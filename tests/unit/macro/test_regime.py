"""Marktregime: deterministisch, mit Unsicherheit und Treibern (F-MACRO)."""
from __future__ import annotations

import copy

from mi.macro import regime

BULL = {"benchmark": {"ticker": "^GSPC"}, "trend_sma200": 0.08, "ret_6m": 0.12, "ret_12m": 0.2, "ret_3m": 0.05,
        "drawdown": -0.02, "min_drawdown_6m": -0.06, "vol_20d": 0.12, "vix": 14.0, "breadth_200": 0.68,
        "t10y2y": 0.4, "t10y2y_min_2y": 0.1, "sahm": 0.1, "usrec": 0.0, "cpi_us": 2.4, "hicp_ea": 2.1,
        "baa10y": 1.7, "nfci": -0.5, "gdp_us": 2.0, "unrate_rise_12m": 0.1}


def test_evaluate_is_deterministic():
    a = regime.evaluate(copy.deepcopy(BULL))
    b = regime.evaluate(copy.deepcopy(BULL))
    assert a == b
    assert abs(sum(a["probabilities"].values()) - 1) < 1e-6
    assert a["regime"] == "bulle"
    assert 0 <= a["uncertainty"] <= 1
    assert a["drivers"], "Treiber müssen benannt werden"


def test_bear_and_recession_overlay():
    bear = BULL | {"trend_sma200": -0.12, "ret_6m": -0.18, "ret_12m": -0.22, "ret_3m": -0.1, "drawdown": -0.25,
                   "min_drawdown_6m": -0.25, "vix": 34.0, "breadth_200": 0.2}
    r = regime.evaluate(bear)
    assert max(r["probabilities"], key=r["probabilities"].get) == "baer"
    rec = bear | {"t10y2y_min_2y": -0.9, "sahm": 0.7, "usrec": 1.0, "unrate_rise_12m": 0.9}
    r2 = regime.evaluate(rec)
    assert r2["overlays"]["rezession"] >= 0.6
    assert r2["regime"] == "rezession"


def test_no_market_data_is_undetermined_not_guessed():
    r = regime.evaluate({"cpi_us": 3.0})
    assert not r["probabilities"]
    assert r["regime"] == "unbestimmt"
    assert r["uncertainty"] == 1.0
    assert r["reason"]


def test_missing_inputs_increase_uncertainty():
    full = regime.evaluate(BULL)
    sparse = regime.evaluate({k: BULL[k] for k in ("benchmark", "trend_sma200", "ret_6m")})
    assert sparse["coverage"] < full["coverage"]
    assert sparse["uncertainty"] >= full["uncertainty"]
