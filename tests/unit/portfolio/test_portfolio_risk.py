"""Risiko: Kennzahlen, Monte Carlo (Reproduzierbarkeit), Stresstests (gewichtete Schocks)."""
import math

import numpy as np
import pandas as pd
import pytest

from mi.risk import montecarlo, stress
from mi.risk.metrics import hhi, max_drawdown, returns_stats, var_cvar


def test_zero_volatility_is_deterministic():
    res = montecarlo.simulate(mean=np.array([0.001]), cov=np.array([[0.0]]), weights=np.array([1.0]),
                              initial_value=1000.0, horizon_days=100, paths=5000, seed=7)
    expected = 1000.0 * 1.001 ** 100
    for q in ("p5", "p25", "p50", "p75", "p95"):
        assert res["quantiles"][q] == pytest.approx(expected, rel=1e-12)
    assert res["loss_probability"] == 0.0
    assert res["paths"] == 5000


def test_same_seed_same_simulation_and_min_paths():
    kw = dict(mean=np.array([0.0003, 0.0002]), cov=np.array([[1e-4, 2e-5], [2e-5, 2e-4]]),
              weights=np.array([0.6, 0.4]), initial_value=10_000.0, horizon_days=252)
    a = montecarlo.simulate(**kw, seed=42, paths=100)  # unter Minimum → 5000
    b = montecarlo.simulate(**kw, seed=42, paths=5000)
    c = montecarlo.simulate(**kw, seed=43, paths=5000)
    assert a["paths"] == 5000
    assert a["quantiles"] == b["quantiles"] and a["fan"] == b["fan"]
    assert a["quantiles"] != c["quantiles"]
    q = a["quantiles"]
    assert q["p5"] < q["p25"] < q["p50"] < q["p75"] < q["p95"]
    assert 0.0 < a["loss_probability"] < 1.0
    assert sum(a["histogram"]["counts"]) == 5000
    assert a["limits"]


def test_student_t_bootstrap_rebalancing_cashflows_fees():
    rng = np.random.default_rng(1)
    hist = rng.normal(0.0004, 0.01, size=(300, 2))
    base = dict(weights=np.array([0.5, 0.5]), initial_value=1000.0, horizon_days=126, seed=3)
    t = montecarlo.simulate(mean=hist.mean(0), cov=np.cov(hist.T), method="student_t", df=4, **base)
    bs = montecarlo.simulate(history=hist, method="bootstrap", rebalancing="monthly", **base)
    assert t["method"] == "student_t" and bs["method"] == "bootstrap"
    cf = montecarlo.simulate(mean=np.array([0.0, 0.0]), cov=np.zeros((2, 2)), cashflow_monthly=100.0, **base)
    assert cf["invested"] == pytest.approx(1000.0 + 100.0 * (126 // 21))
    assert cf["quantiles"]["p50"] == pytest.approx(cf["invested"])
    fee = montecarlo.simulate(mean=np.array([0.0, 0.0]), cov=np.zeros((2, 2)), fees_annual=0.01, **base)
    assert fee["quantiles"]["p50"] == pytest.approx(1000.0 * (1 - 0.01 / 252) ** 126)
    with pytest.raises(ValueError):
        montecarlo.simulate(history=hist[:30], method="bootstrap", **base)


def test_stress_loss_equals_weighted_shocks(engine):
    positions = [
        {"label": "Aktie EUR", "value": 6000.0, "asset_class": "stock", "sector": "Technologie", "currency": "EUR"},
        {"label": "Aktie USD", "value": 3000.0, "asset_class": "stock", "sector": "Energie", "currency": "USD"},
        {"label": "ETF", "value": 1000.0, "asset_class": "etf", "sector": None, "currency": "EUR"},
    ]
    scns = stress.scenarios()
    for res in stress.run(positions, cash=500.0, base="EUR"):
        scn = scns[res["key"]]
        expected = sum(p["value"] * stress.position_shock(scn, asset_class=p["asset_class"], sector=p["sector"],
                                                          currency=p["currency"], base="EUR") for p in positions)
        assert res["pnl"] == pytest.approx(expected)
        assert res["pnl_pct"] == pytest.approx(expected / 10_500.0)
    m10 = stress.run(positions, ["markt_10"], cash=500.0)[0]
    assert m10["pnl"] == pytest.approx(-1000.0)  # 10 % von 10.000 € Aktien/ETF, Kasse unverändert
    fx = stress.run(positions, ["waehrungsschock"])[0]
    usd = next(r for r in fx["positions"] if r["label"] == "Aktie USD")
    assert usd["shock"] < 0 and next(r for r in fx["positions"] if r["label"] == "Aktie EUR")["shock"] == 0
    sc = stress.run(positions, ["sektorcrash"], sector_param="Energie")[0]
    assert sc["pnl"] == pytest.approx(3000.0 * -0.35 + 7000.0 * -0.03)  # Sektor −35 %, übriger Markt −3 %


def test_all_required_scenarios_present(engine):
    need = {"markt_10", "markt_20", "markt_40", "rezession", "bankenkrise", "immobilienkrise", "energiekrise",
            "zinsanstieg", "sektorcrash", "waehrungsschock", "handelskrieg", "geopolitik"}
    assert need <= set(stress.scenarios())


def test_returns_stats_and_drawdown():
    prices = pd.Series([100, 110, 99, 120, 90, 108], index=pd.bdate_range("2024-01-01", periods=6), dtype=float)
    assert max_drawdown(prices) == pytest.approx(1 - 90 / 120)  # als positiver Verlustanteil
    flat = pd.Series([100.0] * 50, index=pd.bdate_range("2024-01-01", periods=50))
    s = returns_stats(flat)
    assert s["volatility"] == 0 and s["max_drawdown"] == 0
    rng = np.random.default_rng(0)
    r = pd.Series(rng.normal(0, 0.01, 1000))
    st = returns_stats(r, kind="return")
    assert st["volatility"] == pytest.approx(0.01 * math.sqrt(252), rel=0.1)
    hist = var_cvar(r, 0.95)
    assert hist["historical_var"] > 0 and hist["historical_cvar"] >= hist["historical_var"]
    assert hist["parametric_var"] == pytest.approx(1.6449 * r.std() - r.mean(), rel=0.01)
    assert hist["parametric_cvar"] > hist["parametric_var"]


def test_hhi_concentration():
    assert hhi([1.0])["hhi"] == pytest.approx(1.0)
    eq = hhi([0.25] * 4)
    assert eq["hhi"] == pytest.approx(0.25) and eq["effective_positions"] == pytest.approx(4.0)
