"""Hilfen für Strategie-/Screener-Tests: Tageskerzen mit getrennten Eröffnungs- und Schlusskursen
(ausschließlich synthetische Testdaten), ohne Netzwerk."""
from __future__ import annotations

from datetime import datetime

import numpy as np
import pandas as pd
import pytest


def add_bars(db, inst, closes, opens=None, *, start="2024-01-02", volume=1_000_000.0, adj_closes=None,
             volumes=None):
    from mi.models import Bar

    days = pd.bdate_range(start=start, periods=len(closes))
    rows = []
    for i, (ts, c) in enumerate(zip(days, closes)):
        o = opens[i] if opens is not None else (closes[i - 1] if i else c)
        rows.append(Bar(instrument_id=inst.id, interval="1d", ts=ts.to_pydatetime(), open=float(o),
                        high=float(max(o, c)) * 1.005, low=float(min(o, c)) * 0.995, close=float(c),
                        adj_close=float(adj_closes[i]) if adj_closes is not None else float(c),
                        volume=float(volumes[i]) if volumes is not None else float(volume), complete=True,
                        provider="synthetic", received_at=datetime(2024, 1, 1), license="demo", quality_flags=[]))
    db.add_all(rows)
    db.flush()
    return list(days)


def gbm(n, seed=1, start=100.0, drift=0.0004, vol=0.015):
    rng = np.random.default_rng(seed)
    return list(start * np.exp(np.cumsum(rng.normal(drift, vol, n))))


def base_config(**over):
    cfg = {
        "universe": {"instrument_ids": []},
        "rebalance": "daily",
        "entry": {"mode": "all", "conditions": [{"left": {"ind": "close"}, "op": ">", "right": {"value": 0}}]},
        "exit": {"mode": "any", "conditions": []},
        "max_positions": 1,
        "initial_capital": 100_000.0,
        "costs": {"fee_bps": 5.0, "fee_fixed": 1.0, "slippage_bps": 5.0, "spread_bps": 10.0},
    }
    cfg.update(over)
    return cfg


@pytest.fixture()
def helpers():
    class H:
        pass

    h = H()
    h.add_bars = add_bars
    h.gbm = gbm
    h.base_config = base_config
    return h
