"""Backtester: kein Look-ahead, negative Ergebnisse sichtbar, Determinismus, Corporate Actions,
delistete Titel, Liquidität, point-in-time Fundamentaldaten, Survivorship-Warnung."""
from __future__ import annotations

from datetime import date, datetime

import pandas as pd
import pytest
from mi.models import Bar, CorporateAction, Fundamental, Score
from mi.strategy import backtest, rules
from mi.testing import make_instrument


def _run(db, cfg):
    cfg = rules.validate_config(cfg)
    data = backtest.load_data(db, cfg)
    return backtest.run(data, cfg), data, cfg


def test_execution_at_next_open_never_at_known_close(db, helpers):
    inst = make_instrument(db, "LA.DE")
    closes = [100 + i for i in range(60)]
    opens = [c - 0.5 + (i % 3) for i, c in enumerate(closes)]  # Eröffnung ≠ Vortagesschluss
    days = helpers.add_bars(db, inst, closes, opens)
    cfg = helpers.base_config(universe={"instrument_ids": [inst.id]}, start=days[30].date().isoformat(),
                              end=days[-1].date().isoformat())
    res, data, cfg = _run(db, cfg)
    trades = res["trades"]
    assert trades, "Es muss mindestens ein Kauf stattfinden"
    first = trades[0]
    tl = list(data.timeline)
    assert first["signal_date"] == tl[0].date().isoformat()
    assert first["date"] == tl[1].date().isoformat()  # frühestens nächster Handelstag
    mult = 1 + (5.0 + 10.0 / 2) / 1e4
    assert first["price"] == pytest.approx(opens[31] * mult, rel=1e-9)
    assert first["price"] != pytest.approx(closes[30] * mult, rel=1e-6)  # nie zum bekannten Schluss
    for t in trades:
        if t["signal_date"] is not None:
            assert t["signal_date"] < t["date"]


def test_future_data_does_not_change_past_trades(db, helpers):
    inst = make_instrument(db, "LB.DE")
    closes = helpers.gbm(260, seed=7, vol=0.02)
    days = helpers.add_bars(db, inst, closes)
    cfg = helpers.base_config(
        universe={"instrument_ids": [inst.id]}, start=days[60].date().isoformat(), end=days[-1].date().isoformat(),
        entry={"mode": "all", "conditions": [{"left": {"ind": "close"}, "op": ">", "right": {"ind": "sma", "params": {"n": 10}}}]},
        exit={"mode": "any", "conditions": [{"left": {"ind": "close"}, "op": "<", "right": {"ind": "sma", "params": {"n": 10}}}]})
    res1, _, _ = _run(db, cfg)
    cutoff = days[180]
    # Zukunft nach dem Stichtag drastisch verändern
    for b in db.query(Bar).filter(Bar.instrument_id == inst.id, Bar.ts > cutoff.to_pydatetime()):
        b.close *= 0.5
        b.adj_close *= 0.5
        b.open *= 0.5
    db.flush()
    res2, _, _ = _run(db, cfg)
    past1 = [t for t in res1["trades"] if t["date"] <= cutoff.date().isoformat()]
    past2 = [t for t in res2["trades"] if t["date"] <= cutoff.date().isoformat()]
    assert len(past1) >= 2
    assert past1 == past2


def test_negative_result_is_visible(db, helpers):
    inst = make_instrument(db, "NEG.DE")
    closes = [100 * (0.995 ** i) for i in range(120)]
    days = helpers.add_bars(db, inst, closes)
    cfg = helpers.base_config(universe={"instrument_ids": [inst.id]}, start=days[30].date().isoformat(),
                              end=days[-1].date().isoformat())
    res, _, _ = _run(db, cfg)
    assert res["metrics"]["total_return_pct"] < 0
    assert res["metrics"]["max_drawdown_pct"] < 0
    assert any("Negatives Ergebnis" in w for w in res["warnings"])


def test_deterministic_digest(db, helpers):
    a = make_instrument(db, "DA.DE")
    b = make_instrument(db, "DB.DE")
    days = helpers.add_bars(db, a, helpers.gbm(200, seed=1))
    helpers.add_bars(db, b, helpers.gbm(200, seed=2))
    cfg = helpers.base_config(universe={"instrument_ids": [a.id, b.id]}, start=days[40].date().isoformat(),
                              end=days[-1].date().isoformat(), rebalance="weekly", entry=None,
                              ranking={"by": "momentum", "lookback": 20, "top_n": 1}, max_positions=1)
    r1, _, _ = _run(db, cfg)
    r2, _, _ = _run(db, cfg)
    r1.pop("equity"), r2.pop("equity")
    assert backtest.result_digest(r1) == backtest.result_digest(r2)
    assert r1["metrics"]["turnover_pct_pa"] is not None


def test_split_adjusts_position_and_dividend_is_credited(db, helpers):
    inst = make_instrument(db, "SPL.DE")
    raw = [100.0] * 20 + [50.0] * 20
    adj = [50.0] * 40
    days = helpers.add_bars(db, inst, raw, adj_closes=adj)
    db.add(CorporateAction(instrument_id=inst.id, kind="split", ex_date=days[20].date(), value=2.0))
    db.add(CorporateAction(instrument_id=inst.id, kind="dividend", ex_date=days[30].date(), value=1.0,
                           currency="EUR"))
    db.flush()
    cfg = helpers.base_config(universe={"instrument_ids": [inst.id]}, start=days[0].date().isoformat(),
                              end=days[-1].date().isoformat(), costs={"fee_bps": 0, "fee_fixed": 0,
                                                                       "slippage_bps": 0, "spread_bps": 0})
    res, _, _ = _run(db, cfg)
    buys = [t for t in res["trades"] if t["side"] == "buy"]
    assert len(buys) == 1
    qty0 = buys[0]["quantity"]
    pos = res["open_positions"][0]
    assert pos["quantity"] == pytest.approx(qty0 * 2)
    # Kein Scheinverlust durch den Split, Dividende gutgeschrieben
    assert res["metrics"]["max_drawdown_pct"] > -0.5
    assert res["metrics"]["total_return_pct"] > 0
    assert res["counters"]["split_already_adjusted"] == 0


def test_delisted_instrument_is_included_and_liquidated(db, helpers):
    alive = make_instrument(db, "ALV.DE")
    dead = make_instrument(db, "DEAD.DE")
    dead.active = False
    days = helpers.add_bars(db, alive, [100.0 + i * 0.1 for i in range(80)])
    helpers.add_bars(db, dead, [50.0 - i * 0.2 for i in range(40)])
    cfg = helpers.base_config(universe={"instrument_ids": [alive.id, dead.id]}, start=days[1].date().isoformat(),
                              end=days[-1].date().isoformat(), max_positions=2)
    res, data, _ = _run(db, cfg)
    assert dead.id in data.insts  # inaktive Titel werden einbezogen
    assert res["counters"]["delisted"] == 1
    assert any(t["instrument_id"] == dead.id and t["side"] == "sell" for t in res["trades"])


def test_liquidity_cap_limits_quantity(db, helpers):
    inst = make_instrument(db, "ILL.DE")
    days = helpers.add_bars(db, inst, [10.0] * 60, volume=1000.0)
    cfg = helpers.base_config(universe={"instrument_ids": [inst.id]}, start=days[30].date().isoformat(),
                              end=days[-1].date().isoformat(), max_adv_pct=5.0)
    res, _, _ = _run(db, cfg)
    buy = [t for t in res["trades"] if t["side"] == "buy"][0]
    assert buy["quantity"] <= 50  # 5 % von Ø 1000 Stück
    assert res["counters"]["liquidity_capped"] >= 1
    assert any("Liquid" in w or "Volumen" in w for w in res["warnings"])


def test_point_in_time_fundamentals(db, helpers):
    inst = make_instrument(db, "PIT.DE")
    days = helpers.add_bars(db, inst, [100.0] * 60)
    # KGV 10 erst ab Tag 40 veröffentlicht (filed_at) – vorher darf der Filter nicht greifen
    db.add(Fundamental(instrument_id=inst.id, metric="eps", period="TTM", period_end=date(2023, 12, 31),
                       value=10.0, unit="EUR", filed_at=days[40].to_pydatetime(), provider="test"))
    db.flush()
    cfg = helpers.base_config(universe={"instrument_ids": [inst.id]}, start=days[30].date().isoformat(),
                              end=days[-1].date().isoformat(),
                              filters={"min_score": None, "fundamental": [{"metric": "pe", "op": "<", "value": 15}]})
    res, _, _ = _run(db, cfg)
    buy = [t for t in res["trades"] if t["side"] == "buy"][0]
    assert buy["signal_date"] > days[40].date().isoformat()


def test_score_filter_uses_only_past_scores(db, helpers):
    inst = make_instrument(db, "SCO.DE")
    days = helpers.add_bars(db, inst, [100.0] * 50)
    db.add(Score(instrument_id=inst.id, as_of=days[35].to_pydatetime() + pd.Timedelta(hours=7), total=80.0,
                 coverage=1.0, score_version="t", is_latest=True))
    db.flush()
    cfg = helpers.base_config(universe={"instrument_ids": [inst.id]}, start=days[20].date().isoformat(),
                              end=days[-1].date().isoformat(), filters={"min_score": 70, "fundamental": []})
    res, _, _ = _run(db, cfg)
    buy = [t for t in res["trades"] if t["side"] == "buy"][0]
    assert buy["signal_date"] > days[35].date().isoformat()


def test_membership_universe_warns_about_survivorship(db, helpers):
    inst = make_instrument(db, "SURV.DE", memberships=["DAX"])
    days = helpers.add_bars(db, inst, helpers.gbm(80))
    cfg = helpers.base_config(universe={"membership": "DAX"}, start=days[30].date().isoformat(),
                              end=days[-1].date().isoformat())
    res, _, _ = _run(db, cfg)
    assert any("Survivorship" in w for w in res["warnings"])


def test_index_is_not_tradable(db, helpers):
    idx = make_instrument(db, "^GDAXI", asset_class="index")
    stock = make_instrument(db, "OK.DE")
    days = helpers.add_bars(db, idx, helpers.gbm(60, seed=3))
    helpers.add_bars(db, stock, helpers.gbm(60, seed=4))
    cfg = helpers.base_config(universe={"instrument_ids": [idx.id, stock.id]}, start=days[20].date().isoformat(),
                              end=days[-1].date().isoformat(), benchmark_instrument_id=idx.id)
    res, data, _ = _run(db, cfg)
    assert idx.id not in data.insts
    assert all(t["instrument_id"] != idx.id for t in res["trades"])
    assert res["baselines"]["benchmark"] is not None


def test_metrics_contain_required_keys(db, helpers):
    inst = make_instrument(db, "MET.DE")
    bench = make_instrument(db, "BEN.DE")
    days = helpers.add_bars(db, inst, helpers.gbm(300, seed=11))
    helpers.add_bars(db, bench, helpers.gbm(300, seed=12))
    cfg = helpers.base_config(universe={"instrument_ids": [inst.id]}, start=days[50].date().isoformat(),
                              end=days[-1].date().isoformat(), benchmark_instrument_id=bench.id,
                              entry={"mode": "all", "conditions": [{"left": {"ind": "rsi", "params": {"n": 14}}, "op": "<",
                                                                     "right": {"value": 45}}]},
                              exit={"mode": "any", "conditions": [{"left": {"ind": "rsi", "params": {"n": 14}}, "op": ">",
                                                                    "right": {"value": 60}}]})
    res, _, _ = _run(db, cfg)
    m = res["metrics"]
    for k in ("cagr_pct", "volatility_pct", "sharpe", "sortino", "max_drawdown_pct", "calmar", "hit_rate_pct",
              "turnover_pct_pa", "exposure_avg_pct", "alpha_pct", "beta"):
        assert k in m, k
    assert res["series"]["equity"] and res["series"]["benchmark"]
