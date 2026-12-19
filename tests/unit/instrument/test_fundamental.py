"""Fundamentalkennzahlen: Periodenangaben, Restatements, negative Gewinne, Währungen, Teilscores."""
from __future__ import annotations

from datetime import datetime

import pytest

from mi.analytics import fundamental as F
from mi.instruments.testing import make_fundamentals
from mi.testing import make_bars, make_instrument, make_quote


def _fx(db, pair="EURUSD", rate=1.10):
    fx = make_instrument(db, pair, asset_class="fx", mic=None, currency=pair[3:], sector=None)
    make_bars(db, fx, 5, closes=[rate] * 5)
    return fx


def test_snapshot_metrics_carry_period_source_and_currency(db):
    inst = make_instrument(db, "FUND.DE")
    make_fundamentals(db, inst, revisions={("revenue", "FY2024"): 1300.0})
    make_quote(db, inst, 30.0)
    s = F.snapshot(db, inst.id)
    assert s["available"] and s["currency"] == "EUR"
    rev = s["metrics"]["revenue"]
    assert rev["period"] == "FY2025" and rev["provider"] == "synthetic" and rev["filed_at"] and rev["unit"] == "EUR"
    assert "revenue" in s["restated_metrics"]
    hist = {h["period"]: h for h in s["history"]["revenue"]}
    assert hist["FY2024"]["value"] == 1300.0 and hist["FY2024"]["restated"] is True
    r = s["ratios"]
    eps = 1000 * 1.08 ** 4 * 0.12 / 100
    assert r["pe"]["value"] == pytest.approx(30.0 / eps)
    assert r["market_cap"]["value"] == pytest.approx(3000.0)
    assert r["net_debt"]["value"] == pytest.approx(200.0)
    assert r["roe"]["value"] > 0 and r["roic"]["value"] > 0
    assert s["dcf"]["available"] is True and s["dcf"]["per_share"] > 0


def test_negative_earnings_pe_not_meaningful(db):
    inst = make_instrument(db, "LOSS.DE")
    make_fundamentals(db, inst, net_margin=-0.05)
    make_quote(db, inst, 10.0)
    r = F.snapshot(db, inst.id)["ratios"]
    assert r["pe"]["value"] is None
    assert "KGV nicht sinnvoll" in r["pe"]["note"]


def test_currency_conversion_reporting_vs_listing(db):
    _fx(db, "EURUSD", 1.10)  # 1 EUR = 1,10 USD
    inst = make_instrument(db, "ADR.DE", currency="EUR")
    make_fundamentals(db, inst, currency="USD")
    make_quote(db, inst, 40.0)
    s = F.snapshot(db, inst.id)
    ctx = s["price_context"]
    assert ctx["reporting_currency"] == "USD" and ctx["price_currency"] == "EUR"
    assert ctx["fx"] == pytest.approx(1 / 1.10)
    eps_usd = 1000 * 1.08 ** 4 * 0.12 / 100
    assert s["ratios"]["pe"]["value"] == pytest.approx(40.0 / (eps_usd / 1.10))


def test_missing_fx_rate_disables_valuation(db):
    inst = make_instrument(db, "NOFX.DE", currency="EUR")
    make_fundamentals(db, inst, currency="JPY")
    make_quote(db, inst, 40.0)
    s = F.snapshot(db, inst.id)
    assert s["ratios"]["pe"]["value"] is None
    assert any("Devisenkurs" in n for n in s["notes"])


def test_no_data_and_non_stock(db):
    inst = make_instrument(db, "NODATA.DE")
    s = F.snapshot(db, inst.id)
    assert s["available"] is False and "konfigurieren" in s["reason"]
    etf = make_instrument(db, "ETF.DE", asset_class="etf")
    assert F.snapshot(db, etf.id)["available"] is False
    assert all(v is None for v in F.factor_scores(db, etf.id).values())
    assert all(v is None for v in F.factor_scores(db, inst.id).values())


def test_bank_specific_metrics_not_applicable(db):
    inst = make_instrument(db, "BANK.DE", sector="Finanzen")
    inst.industry = "Banks - Regional"
    make_fundamentals(db, inst)
    make_quote(db, inst, 20.0)
    s = F.snapshot(db, inst.id)
    assert s["kind"] == "bank"
    assert s["ratios"]["ev_ebitda"]["value"] is None
    assert s["dcf"]["available"] is False


def test_factor_scores_range_and_reasons(db):
    good = make_instrument(db, "GOOD.DE")
    make_fundamentals(db, good, growth=0.15, net_margin=0.25, fcf_margin=0.22, op_margin=0.30, debt=50, cash=300)
    make_quote(db, good, 20.0)
    weak = make_instrument(db, "WEAK.DE")
    make_fundamentals(db, weak, growth=-0.05, net_margin=0.01, fcf_margin=-0.02, op_margin=0.02, debt=2000, cash=10,
                      equity=300)
    make_quote(db, weak, 20.0)
    g, w = F.factor_scores(db, good.id), F.factor_scores(db, weak.id)
    for k in ("fundamental", "growth", "valuation", "stability"):
        assert g[k] is not None and 0 <= g[k].score <= 100 and g[k].reason
        assert g[k].metrics and all("source" in m for m in g[k].metrics)
    assert g["fundamental"].score > w["fundamental"].score
    assert g["growth"].score > w["growth"].score
    assert g["stability"].score > w["stability"].score


def test_point_in_time_as_of(db):
    inst = make_instrument(db, "PIT.DE")
    make_fundamentals(db, inst)  # FY2021 … FY2025, veröffentlicht jeweils 1.3. des Folgejahres
    s = F.snapshot(db, inst.id, as_of=datetime(2024, 6, 1))
    assert s["metrics"]["revenue"]["period"] == "FY2023"
