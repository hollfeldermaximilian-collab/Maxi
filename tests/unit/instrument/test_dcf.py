"""DCF: reproduzierbares Ergebnis, WACC-Sensitivität, Validierung, fehlende Daten, Währungen, Multiples."""
from __future__ import annotations

import pytest

from mi.analytics import fundamental as F
from mi.instruments.testing import make_fundamentals
from mi.testing import make_bars, make_instrument, make_quote

BASE = {"years": 5, "base_fcf": 100.0, "growth": 0.0, "wacc": 0.10, "terminal_growth": 0.02, "net_debt": 100.0,
        "adjustments": [{"label": "Beteiligung", "amount": 50.0}], "shares_diluted": 10.0, "currency": "EUR",
        "price": 100.0}


def test_dcf_matches_hand_calculation():
    r = F.dcf(BASE)
    pv = sum(100.0 / 1.1 ** t for t in range(1, 6))
    tv = 100.0 * 1.02 / (0.10 - 0.02)
    pv_tv = tv / 1.1 ** 5
    ev = pv + pv_tv
    assert r["pv_fcf_sum"] == pytest.approx(pv)
    assert r["terminal"]["value"] == pytest.approx(tv)
    assert r["terminal"]["pv"] == pytest.approx(pv_tv)
    assert r["enterprise_value"] == pytest.approx(ev)
    assert r["equity_value"] == pytest.approx(ev - 100.0 + 50.0)
    assert r["per_share"] == pytest.approx((ev - 50.0) / 10.0)
    assert r["upside_pct"] == pytest.approx(((ev - 50.0) / 10.0 / 100.0 - 1) * 100)
    assert len(r["projection"]) == 5 and r["projection"][0]["discount_factor"] == pytest.approx(1 / 1.1)
    assert "TV = FCF_(n+1)/(WACC−g)" in r["formula"]


def test_dcf_is_deterministic():
    assert F.dcf(dict(BASE)) == F.dcf(dict(BASE))


def test_revenue_margin_ramp():
    r = F.dcf({**BASE, "base_fcf": None, "base_revenue": 1000.0, "growth": [0.1, 0.1, 0.05], "fcf_margin": 0.10,
               "margin_target": 0.15})
    proj = r["projection"]
    assert proj[0]["revenue"] == pytest.approx(1100.0)
    assert proj[2]["revenue"] == pytest.approx(1000 * 1.1 * 1.1 * 1.05)
    assert proj[3]["growth"] == pytest.approx(0.05)  # letzter Wert wird fortgeschrieben
    assert proj[0]["fcf_margin"] == pytest.approx(0.11) and proj[-1]["fcf_margin"] == pytest.approx(0.15)
    assert proj[-1]["fcf"] == pytest.approx(proj[-1]["revenue"] * 0.15)


def test_wacc_sensitivity_matrix():
    r = F.dcf(BASE)
    sens = r["sensitivity"]
    assert sens["wacc"][2] == pytest.approx(0.10) and sens["terminal_growth"][2] == pytest.approx(0.02)
    vals = sens["values"]
    assert vals[2][2] == pytest.approx(r["per_share"])
    for col in range(5):  # höherer WACC -> niedrigerer Wert
        column = [vals[row][col] for row in range(5)]
        assert all(a > b for a, b in zip(column, column[1:]))
    for row in range(5):  # höheres g -> höherer Wert
        assert all(a < b for a, b in zip(vals[row], vals[row][1:]))
    low = F.dcf({**BASE, "wacc": 0.035, "terminal_growth": 0.025})
    # WACC-Zeile 1,5 % liegt unter g -> Zelle nicht definiert
    assert low["sensitivity"]["values"][0][0] is None


@pytest.mark.parametrize("bad,msg", [
    ({"wacc": 0.02, "terminal_growth": 0.02}, "größer"),
    ({"wacc": 0.03, "terminal_growth": 0.04}, "größer"),
    ({"shares_diluted": None}, "Aktienzahl"),
    ({"base_fcf": None}, "Basis-FCF"),
    ({"fcf_margin": 0.1, "base_fcf": None}, "Basisumsatz"),
    ({"years": 40}, "Prognosejahre"),
])
def test_validation_errors(bad, msg):
    with pytest.raises(F.DcfError, match=msg):
        F.dcf({**BASE, **bad})


def test_terminal_value_share_warning():
    r = F.dcf({**BASE, "wacc": 0.06, "terminal_growth": 0.03})
    assert r["terminal"]["share_of_ev_pct"] > 75
    assert any("Endwert" in w for w in r["warnings"])


def test_currency_conversion_of_fair_value():
    r = F.dcf({**BASE, "currency": "USD", "price_currency": "EUR", "fx_rate": 0.9})
    assert r["per_share_price_ccy"] == pytest.approx(r["per_share"] * 0.9)
    assert r["sensitivity"]["unit"] == "EUR"
    unknown = F.dcf({**BASE, "currency": "USD", "price_currency": "EUR", "fx_rate": None})
    assert unknown["per_share_price_ccy"] is None and unknown["upside_pct"] is None
    assert any("Devisenkurs" in w for w in unknown["warnings"])


def test_defaults_from_data_and_missing_data(db):
    inst = make_instrument(db, "DCF.DE")
    make_bars(db, inst, 60)
    make_fundamentals(db, inst)
    make_quote(db, inst, 25.0)
    d = F.dcf_defaults(db, inst.id)
    assert d["available"] and d["inputs"]["wacc"] > d["inputs"]["terminal_growth"]
    names = [x["name"] for x in d["derivation"]]
    assert {"FCF-Marge", "Wachstum p. a.", "Beta", "WACC"} <= set(names)
    assert all(x["explanation"] for x in d["derivation"])
    r = F.dcf(d["inputs"])
    assert r["per_share"] > 0 and r["currency"] == "EUR"
    empty = make_instrument(db, "EMPTYDCF.DE")
    assert F.dcf_defaults(db, empty.id)["available"] is False


def test_defaults_with_foreign_reporting_currency(db):
    fx = make_instrument(db, "EURUSD", asset_class="fx", mic=None, currency="USD", sector=None)
    make_bars(db, fx, 5, closes=[1.25] * 5)
    inst = make_instrument(db, "USREP.DE", currency="EUR")
    make_fundamentals(db, inst, currency="USD")
    make_quote(db, inst, 25.0)
    d = F.dcf_defaults(db, inst.id)
    assert d["inputs"]["currency"] == "USD" and d["inputs"]["price_currency"] == "EUR"
    assert d["inputs"]["fx_rate"] == pytest.approx(0.8)
    r = F.dcf(d["inputs"])
    assert r["per_share_price_ccy"] == pytest.approx(r["per_share"] * 0.8)


def test_multiples_and_deterministic_explanation(db):
    insts = []
    for i, t in enumerate(["P1.DE", "P2.DE", "P3.DE", "P4.DE"]):
        inst = make_instrument(db, t, sector="Industrie")
        make_bars(db, inst, 400, seed=i + 1)
        make_fundamentals(db, inst, revenue=1000 * (i + 1), net_margin=0.08 + 0.02 * i)
        make_quote(db, inst, 30.0 + 5 * i)
        insts.append(inst)
    m = F.multiples(db, insts[0].id)
    assert m["peers"]["count"] == 3 and m["peers"]["basis"] == "Sektor Industrie"
    assert m["peers"]["median"]["pe"] > 0
    assert {"peer_pe", "peer_ps"} <= set(m["implied_per_share"])
    assert m["historical"]["series"], "historisches KGV aus Schlusskurs zum Geschäftsjahresende"
    d = F.dcf_defaults(db, insts[0].id)
    r = F.dcf(d["inputs"])
    e1 = F.explain(r, m, d)
    e2 = F.explain(r, m, d)
    assert e1 == e2 and any(s.startswith("DCF:") for s in e1)
    assert all("." not in s.split(":")[1][:4] for s in e1 if s.startswith("DCF:"))  # deutsche Zahlen


def test_explain_negative_earnings(db):
    inst = make_instrument(db, "NEG.DE", sector="Energie")
    make_fundamentals(db, inst, net_margin=-0.1)
    make_quote(db, inst, 10.0)
    m = F.multiples(db, inst.id)
    assert m["current"]["pe"] is None
    text = " ".join(F.explain(None, m))
    assert "KGV nicht sinnvoll" in text
