"""Positionsrechner (Kap. 10/16) – Abnahmefall und Kosten/FX/Lot."""
from __future__ import annotations

from decimal import Decimal

import pytest

from mi.scoring.calculator import position_size


def test_acceptance_case():
    r = position_size(Decimal("5000"), Decimal("0.01"), Decimal("100"), Decimal("95"), target=Decimal("115"))
    assert r["shares"] == 10
    assert r["position_value"] == "1000.00"
    assert r["risk_budget"] == "50.00"
    assert r["loss_at_stop"] == "50.00"
    assert r["target_gain"] == "150.00"
    assert Decimal(r["crv"]) == Decimal("3")
    assert r["leverage"] == "1"
    assert r["limiting_factor"] == "risiko"


def test_accepts_strings_and_floats_without_binary_error():
    r = position_size("5000", 0.01, "100", "95", target="115")
    assert r["shares"] == 10 and r["position_value"] == "1000.00"


def test_capital_limits_without_leverage():
    # Sehr enger Stop: Risiko erlaubt 500 Stück, Kapital nur 50 -> kein Hebel
    r = position_size("5000", "0.01", "100", "99.9")
    assert r["shares"] == 50
    assert r["limiting_factor"] == "kapital"
    assert Decimal(r["position_value"]) <= Decimal("5000")


def test_costs_reduce_shares_to_keep_risk_budget():
    r = position_size("5000", "0.01", "100", "95", target="115", fees="5", slippage="0.05")
    assert r["shares"] < 10
    assert Decimal(r["loss_at_stop_after_costs"]) <= Decimal("50.00")
    assert Decimal(r["crv_after_costs"]) < Decimal(r["crv"])


def test_fx_conversion():
    # Instrument in USD, 1 USD = 0.5 EUR (fiktiver Testkurs): Risiko je Stück 5 USD = 2.5 EUR -> 20 Stück
    r = position_size("5000", "0.01", "100", "95", fx_rate="0.5")
    assert r["shares"] == 20
    assert r["position_value_base"] == "1000.00"


def test_lot_size_rounds_down():
    r = position_size("5000", "0.01", "100", "95", lot_size=3)
    assert r["shares"] == 9


@pytest.mark.parametrize("args", [("0", "0.01", "100", "95"), ("5000", "0", "100", "95"),
                                  ("5000", "1.5", "100", "95"), ("5000", "0.01", "100", "100"),
                                  ("5000", "0.01", "100", "105"), ("5000", "0.01", "-1", "95"),
                                  ("abc", "0.01", "100", "95")])
def test_invalid_inputs(args):
    with pytest.raises(ValueError):
        position_size(*args)


def test_target_below_entry_rejected():
    with pytest.raises(ValueError):
        position_size("5000", "0.01", "100", "95", target="90")
