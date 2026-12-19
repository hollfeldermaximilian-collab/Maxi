"""Regelsprache (Whitelist), Kennzahlen, Validierung (Walk-forward, Sensitivität, Deflated Sharpe)."""
from __future__ import annotations

import numpy as np
import pandas as pd
import pytest
from mi.strategy import backtest, metrics, rules, validation
from mi.testing import make_instrument


def test_validate_config_rejects_unknown_and_unsafe_input():
    with pytest.raises(rules.ConfigError) as e:
        rules.validate_config({
            "universe": {},
            "entry": {"conditions": [{"left": {"value": 3}, "op": ">", "right": {"ind": "rsi"}},
                                     {"left": {"ind": "evil; DROP TABLE"}, "op": ">", "right": {"value": 1}},
                                     {"left": {"ind": "rsi", "params": {"n": 10_000}}, "op": "~", "right": {"value": 1}}]},
            "sql": "select * from users",
            "grid": {"max_positions": list(range(1, 12))},
        })
    text = " | ".join(e.value.problems)
    assert "Unbekannte Felder" in text
    assert "Universum fehlt" in text
    assert "linke Seite muss ein Indikator sein" in text
    assert "unbekannter Indikator" in text
    assert "Operator" in text
    assert "zwischen" in text  # Parametergrenzen
    assert "grid" in text


def test_config_hash_stable_and_sensitive():
    cfg = rules.validate_config({"universe": {"instrument_ids": [3, 1]}, "ranking": {"lookback": 20, "top_n": 2}})
    again = rules.validate_config({"ranking": {"top_n": 2, "lookback": 20}, "universe": {"instrument_ids": [1, 3]}})
    assert rules.config_hash(cfg) == rules.config_hash(again)
    changed = rules.validate_config({"universe": {"instrument_ids": [1, 3]}, "ranking": {"lookback": 21, "top_n": 2}})
    assert rules.config_hash(changed) != rules.config_hash(cfg)


def test_condition_series_is_causal():
    close = pd.Series(np.linspace(100, 120, 50), index=pd.bdate_range("2024-01-01", periods=50))
    df = pd.DataFrame({"open": close, "high": close, "low": close, "close": close, "volume": 1e6})
    cond = {"left": {"ind": "close", "params": {}}, "op": "crosses_above", "right": {"ind": "sma", "params": {"n": 5}}}
    s_full = rules.condition_series(df, cond, {})
    s_cut = rules.condition_series(df.iloc[:30], cond, {})
    assert (s_full.iloc[:30] == s_cut).all()
    hi = {"left": {"ind": "highest", "params": {"n": 5}}, "op": "<", "right": {"ind": "close", "params": {}}}
    # Ausbruch über das Hoch der VORHERIGEN 5 Schlusskurse ist bei steigenden Kursen täglich wahr
    assert rules.condition_series(df, hi, {}).iloc[10:].all()


def test_equity_metrics_known_values():
    idx = pd.bdate_range("2024-01-01", periods=253)
    eq = pd.Series(np.linspace(100, 200, 253), index=idx)
    m = metrics.equity_metrics(eq, 0.0)
    assert m["total_return_pct"] == pytest.approx(100.0)
    assert m["max_drawdown_pct"] == pytest.approx(0.0)
    assert m["cagr_pct"] > 90


def test_deflated_sharpe_penalises_many_trials():
    few = metrics.deflated_sharpe(0.08, 750, [0.05, 0.06], 0.0, 3.0, 2)
    many = metrics.deflated_sharpe(0.08, 750, list(np.linspace(-0.05, 0.08, 50)), 0.0, 3.0, 50)
    assert many["sr0_daily"] > few["sr0_daily"]
    assert many["dsr"] <= few["dsr"]
    assert 0 <= many["dsr"] <= 1


def test_validation_grid_walk_forward_and_multiple_testing(db, helpers):
    a = make_instrument(db, "VA.DE")
    b = make_instrument(db, "VB.DE")
    days = helpers.add_bars(db, a, helpers.gbm(420, seed=5))
    helpers.add_bars(db, b, helpers.gbm(420, seed=6))
    cfg = rules.validate_config(helpers.base_config(
        universe={"instrument_ids": [a.id, b.id]}, start=days[80].date().isoformat(), end=days[-1].date().isoformat(),
        entry=None, rebalance="weekly", ranking={"by": "momentum", "lookback": 20, "top_n": 1},
        grid={"ranking.lookback": [10, 20, 40]}))
    data = backtest.load_data(db, cfg, extra_warmup_bars=40)
    v = validation.validate(data, cfg, folds=3, prior_trial_sharpes=[0.01])
    assert len(v["sensitivity"]["rows"]) == 3
    assert v["sensitivity"]["params"] == ["ranking.lookback"]
    assert v["split"]["segments"]["train"] and v["split"]["segments"]["test"]
    assert len(v["walk_forward"]["folds"]) >= 2
    mt = v["multiple_testing"]
    assert mt["variants_in_run"] == 3 and mt["prior_runs"] == 1
    assert mt["n_trials"] == 4 and "dsr" in mt
    assert v["walk_forward"]["out_of_sample"] is not None
    assert any("Varianten getestet" in w for w in v["warnings"])
