"""Steuerschätzer: Pauschbetrag, Verlusttöpfe, Teilfreistellung, Kirchensteuer, Vorabpauschale."""
from datetime import date, datetime
from decimal import Decimal as Dec

import pytest

from mi.models import Portfolio, Transaction
from mi.portfolio import tax
from mi.testing import make_bars, make_instrument, make_owner


@pytest.fixture()
def pf(db):
    u = make_owner(db)
    p = Portfolio(user_id=u.id, name="Steuer", kind="real", base_currency="EUR", tax_profile={})
    db.add(p)
    db.flush()
    return p


def _trade(db, p, inst, buy_px, sell_px, qty=10, year=2024, fees="0"):
    db.add(Transaction(portfolio_id=p.id, instrument_id=inst.id, kind="buy", executed_at=datetime(year, 2, 1),
                       quantity=Dec(qty), price=Dec(buy_px), fees=Dec(fees), taxes=Dec(0), currency="EUR",
                       fx_rate=Dec(1), source="manuell"))
    db.add(Transaction(portfolio_id=p.id, instrument_id=inst.id, kind="sell", executed_at=datetime(year, 6, 1),
                       quantity=Dec(qty), price=Dec(sell_px), fees=Dec(fees), taxes=Dec(0), currency="EUR",
                       fx_rate=Dec(1), source="manuell"))
    db.flush()


def test_allowance_single_and_joint(db, pf):
    stock = make_instrument(db, "AKT.DE")
    _trade(db, pf, stock, "100", "250")  # Gewinn 1.500 €
    res = tax.estimate(db, pf, 2024)
    assert res["allowance"] == Dec("1000") and res["allowance_used"] == Dec("1000")
    assert res["taxable"] == Dec("500")
    assert res["tax"] == {"kapest": Dec("125.00"), "soli": Dec("6.87"), "kirchensteuer": Dec("0"),
                          "total": Dec("131.87")}
    pf.tax_profile = {"joint": True}
    res = tax.estimate(db, pf, 2024)
    assert res["allowance"] == Dec("2000") and res["taxable"] == 0 and res["tax"]["total"] == 0
    pf.tax_profile = {"allowance_used_elsewhere": "800"}
    assert tax.estimate(db, pf, 2024)["taxable"] == Dec("1300")


def test_allowance_before_2023_was_801(db, pf):
    stock = make_instrument(db, "ALT.DE")
    _trade(db, pf, stock, "100", "200", year=2022)
    res = tax.estimate(db, pf, 2022)
    assert res["allowance"] == Dec("801") and res["taxable"] == Dec("199")


def test_stock_losses_only_against_stock_gains(db, pf):
    stock = make_instrument(db, "VERL.DE")
    etf = make_instrument(db, "ETF.DE", asset_class="etf", fund_type="aktienfonds")
    _trade(db, pf, stock, "200", "100")   # Aktienverlust 1.000 €
    _trade(db, pf, etf, "100", "250")     # Fondsgewinn 1.500 € → 70 % = 1.050 €
    res = tax.estimate(db, pf, 2024)
    assert res["stock_losses"] == Dec("1000")
    assert res["carry_out"]["aktien"] == Dec("1000")  # nicht mit Fondsgewinn verrechenbar
    assert res["income_after_netting"] == Dec("1050.0")
    assert res["taxable"] == Dec("50.0")
    assert res["tax"]["kapest"] == Dec("12.50") and res["tax"]["soli"] == Dec("0.68")
    # Verlustvortrag Aktien wird im Folgejahr mit Aktiengewinn verrechnet
    _trade(db, pf, stock, "100", "250", year=2025)  # +1.500 €
    res25 = tax.estimate(db, pf, 2025)
    assert res25["carry_in"]["aktien"] == Dec("1000")
    assert res25["income_after_netting"] == Dec("500")
    assert res25["taxable"] == 0


def test_general_losses_offset_stock_gains(db, pf):
    stock = make_instrument(db, "GEW.DE")
    etf = make_instrument(db, "ETFV.DE", asset_class="etf", fund_type="sonstige")
    _trade(db, pf, stock, "100", "400")  # +3.000 €
    _trade(db, pf, etf, "200", "100")    # −1.000 € (0 % Teilfreistellung)
    res = tax.estimate(db, pf, 2024)
    assert res["income_after_netting"] == Dec("2000")
    assert res["taxable"] == Dec("1000")


@pytest.mark.parametrize("fund_type,expected", [("aktienfonds", "700"), ("mischfonds", "850"),
                                                 ("immobilienfonds", "400"), ("immobilienfonds_ausland", "200"),
                                                 ("sonstige", "1000")])
def test_teilfreistellung(db, pf, fund_type, expected):
    etf = make_instrument(db, "TF.DE", asset_class="etf")
    pf.tax_profile = {"fund_types": {str(etf.id): fund_type}}
    _trade(db, pf, etf, "100", "200")  # Gewinn 1.000 €
    res = tax.estimate(db, pf, 2024)
    assert res["income_after_netting"] == Dec(expected)


def test_unknown_fund_type_warns(db, pf):
    etf = make_instrument(db, "UNK.DE", asset_class="etf")
    _trade(db, pf, etf, "100", "110")
    res = tax.estimate(db, pf, 2024)
    assert any("Fondsart" in w for w in res["warnings"])


def test_church_tax_reduces_kapest(db, pf):
    stock = make_instrument(db, "KIST.DE")
    _trade(db, pf, stock, "100", "400")  # 3.000 € → 2.000 € nach Pauschbetrag
    pf.tax_profile = {"church_tax_rate": "0.09"}
    t = tax.estimate(db, pf, 2024)["tax"]
    # KapESt = 2000 / (4 + 0,09) = 488,99 €; Soli 5,5 %; KiSt 9 % der KapESt
    assert t["kapest"] == Dec("488.99") and t["soli"] == Dec("26.89") and t["kirchensteuer"] == Dec("44.00")
    assert t["total"] == Dec("559.88")
    pf.tax_profile = {"church_tax_rate": "0.08"}
    t8 = tax.estimate(db, pf, 2024)["tax"]
    assert t8["kapest"] == Dec("490.19")  # 2000 / 4,08


def test_fees_reduce_gain(db, pf):
    stock = make_instrument(db, "FEE.DE")
    _trade(db, pf, stock, "100", "250", fees="10")
    assert tax.estimate(db, pf, 2024)["income_after_netting"] == Dec("1480")


def test_vorabpauschale_per_share(db):
    etf = make_instrument(db, "VP.DE", asset_class="etf", fund_type="aktienfonds")
    closes = [100 + 10 * i / 365 for i in range(366)]
    make_bars(db, etf, closes=closes, end=datetime(2024, 12, 31))
    w: set[str] = set()
    full = tax.vorabpauschale_per_share(db, etf, 2024, datetime(2023, 5, 1), "EUR", Dec(0), w)
    assert full.quantize(Dec("0.0001")) == Dec("1.6030")  # 100 × 2,29 % × 0,7
    part = tax.vorabpauschale_per_share(db, etf, 2024, datetime(2024, 3, 15), "EUR", Dec(0), w)
    assert part.quantize(Dec("0.0001")) == Dec("1.3358")  # 10/12 (Jan, Feb vor Erwerb)
    # Ausschüttung 1,00 € mindert die Vorabpauschale
    dist = tax.vorabpauschale_per_share(db, etf, 2024, datetime(2023, 5, 1), "EUR", Dec(1), w)
    assert dist.quantize(Dec("0.0001")) == Dec("0.6030")


def test_vorabpauschale_capped_by_gain_and_missing_basiszins(db):
    etf = make_instrument(db, "VPC.DE", asset_class="etf", fund_type="aktienfonds")
    make_bars(db, etf, closes=[100 + 0.5 * i / 365 for i in range(366)], end=datetime(2024, 12, 31))
    w: set[str] = set()
    v = tax.vorabpauschale_per_share(db, etf, 2024, datetime(2023, 1, 1), "EUR", Dec(0), w)
    assert v.quantize(Dec("0.0001")) == Dec("0.5000")
    assert tax.vorabpauschale_per_share(db, etf, 2026, datetime(2023, 1, 1), "EUR", Dec(0), w) is None
    assert any("Basiszins für 2026 nicht hinterlegt" in x for x in w)
    # negativer Basiszins (2021) → keine Vorabpauschale
    assert tax.vorabpauschale_per_share(db, etf, 2021, datetime(2020, 1, 1), "EUR", Dec(0), w) == 0


def test_rules_are_dated_and_editable(db):
    assert tax.rule(db, "basiszins", date(2024, 6, 30)) == Dec("0.0229")
    assert tax.rule(db, "basiszins", date(2026, 6, 30)) is None
    tax.upsert_rule(db, "basiszins", date(2026, 1, 1), Dec("0.03"), date(2026, 12, 31), "Test", None)
    assert tax.rule(db, "basiszins", date(2026, 6, 30)) == Dec("0.03")
    with pytest.raises(ValueError):
        tax.upsert_rule(db, "unbekannt", date(2026, 1, 1), Dec("1"))
