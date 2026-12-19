"""Screener: NL-Parser (DE/EN), Ablehnung unbekannter Felder, Whitelist-Validierung, Auswertung, CSV."""
from __future__ import annotations

import pytest
from mi.models import Quote, Score
from mi.screener import engine, nl
from mi.screener.filters import FilterError, validate_definition
from mi.testing import make_instrument, make_quote


@pytest.mark.parametrize("query,expected", [
    ("KGV unter 15", {"field": "pe", "op": "<", "value": 15.0}),
    ("Dividendenrendite über 3 %", {"field": "dividend_yield", "op": ">", "value": 3.0}),
    ("Marktkapitalisierung > 10 Mrd", {"field": "market_cap", "op": ">", "value": 10e9}),
    ("Marktkapitalisierung über 500 Mio. €", {"field": "market_cap", "op": ">", "value": 500e6}),
    ("KGV kleiner gleich 12,5", {"field": "pe", "op": "<=", "value": 12.5}),
    ("dividend yield at least 2.5%", {"field": "dividend_yield", "op": ">=", "value": 2.5}),
    ("P/E between 10 and 20", {"field": "pe", "op": "between", "value": [10.0, 20.0]}),
    ("Volatilität höchstens 25 %", {"field": "volatility_1y", "op": "<=", "value": 25.0}),
    ("Umsatzwachstum positiv", {"field": "revenue_growth", "op": ">", "value": 0.0}),
    ("Gesamtscore mindestens 70", {"field": "score_total", "op": ">=", "value": 70.0}),
])
def test_nl_single_conditions(query, expected):
    r = nl.parse(query)
    assert r["valid"], r
    assert expected in r["definition"]["filters"]
    assert r["confirm_required"] is True


def test_nl_universe_and_rsi():
    r = nl.parse("DAX-Werte mit RSI unter 30")
    assert r["definition"]["universe"]["membership"] == "DAX"
    assert r["definition"]["filters"] == [{"field": "rsi14", "op": "<", "value": 30.0}]
    assert r["valid"] and not r["unrecognized"]
    assert nl.parse("MDAX Aktien mit KGV < 20")["definition"]["universe"] == {"membership": "MDAX", "asset_class": "stock"}
    assert nl.parse("S&P 500 stocks with P/E below 20")["definition"]["universe"]["membership"] == "S&P 500"


def test_nl_combined_sector_sort_and_top():
    r = nl.parse("Top 10 Technologieaktien mit KGV zwischen 10 und 20 und Dividende mindestens 2,5% sortiert nach Momentum")
    d = r["definition"]
    assert {"field": "sector", "op": "=", "value": "Technologie"} in d["filters"]
    assert {"field": "pe", "op": "between", "value": [10.0, 20.0]} in d["filters"]
    assert {"field": "dividend_yield", "op": ">=", "value": 2.5} in d["filters"]
    assert d["sort"] == {"field": "momentum_12m", "dir": "desc"}
    assert r["limit"] == 10


def test_nl_rejects_unknown_fields_instead_of_guessing():
    r = nl.parse("EBITDA-Marge unter 10")
    assert not r["valid"] and r["definition"]["filters"] == []
    assert r["unrecognized"]
    r = nl.parse("KGV unter 15 und Gewinnmarge über 10")
    assert r["definition"]["filters"] == [{"field": "pe", "op": "<", "value": 15.0}]
    assert any("gewinnmarge" in u for u in r["unrecognized"])
    assert not r["valid"]  # Teilübernahme muss bewusst bestätigt/korrigiert werden


def test_nl_sql_like_input_produces_nothing():
    for q in ["1; DROP TABLE users", "' OR 1=1 --", "SELECT * FROM instruments"]:
        r = nl.parse(q)
        assert r["definition"]["filters"] == []
        assert not r["valid"]


def test_nl_currency_warning_and_conversion(db):
    from mi.testing import make_instrument as mk

    r = nl.parse("market cap above 5 bn USD")
    assert r["definition"]["filters"][0]["value"] == 5e9
    assert any("USD" in w for w in r["warnings"])
    fx = mk(db, "EURUSD", asset_class="fx", mic=None, currency="USD")
    make_quote(db, fx, 1.25)
    r = nl.parse("market cap above 5 bn USD", db)
    assert r["definition"]["filters"][0]["value"] == pytest.approx(4e9)


def test_definition_whitelist_validation():
    with pytest.raises(FilterError):
        validate_definition({"filters": [{"field": "1=1; drop", "op": ">", "value": 1}]})
    with pytest.raises(FilterError):
        validate_definition({"filters": [{"field": "pe", "op": "LIKE", "value": 1}]})
    with pytest.raises(FilterError):
        validate_definition({"filters": [{"field": "pe", "op": "<", "value": "15 OR 1=1"}]})
    with pytest.raises(FilterError):
        validate_definition({"filters": [{"field": "sector", "op": "=", "value": "Unbekannt"}]})
    with pytest.raises(FilterError):
        validate_definition({"where": "1=1"})
    ok = validate_definition({"filters": [{"field": "pe", "op": "between", "value": [20, 10]}]})
    assert ok["filters"][0]["value"] == [10.0, 20.0]


def _universe(db):
    a = make_instrument(db, "SA.DE", name="Alpha AG", memberships=["DAX"])
    b = make_instrument(db, "SB.DE", name="Beta AG", memberships=["DAX"], sector="Finanzen")
    c = make_instrument(db, "SC", name="Gamma Inc", mic=None, currency="USD", memberships=["S&P 500"])
    fx = make_instrument(db, "EURUSD", asset_class="fx", mic=None, currency="USD")
    make_quote(db, fx, 1.25)
    for inst, px, mcap in ((a, 100.0, 20e9), (b, 50.0, None), (c, 200.0, 50e9)):
        make_quote(db, inst, px)
        q = db.get(Quote, inst.id)
        q.market_cap = mcap
        q.avg_volume_20d = 1_000_000
        q.high_52w = px * 1.25
    db.add(Score(instrument_id=a.id, total=72.0, coverage=0.9, score_version="t", is_latest=True, rating="positiv",
                 components={"technical": {"score": 80.0}}))
    db.add(Score(instrument_id=c.id, total=55.0, coverage=0.8, score_version="t", is_latest=True, rating="neutral",
                 components={}))
    db.flush()
    return a, b, c


def test_engine_filters_missing_values_and_fx(db):
    a, b, c = _universe(db)
    res = engine.run(db, {"filters": [{"field": "market_cap", "op": ">", "value": 10e9}],
                          "columns": ["price", "market_cap", "score_total"]})
    tickers = [r["ticker"] for r in res["items"]]
    assert tickers == ["SA.DE", "SC"]  # Standard: Gesamtscore absteigend (72 vor 55)
    by = {r["ticker"]: r for r in res["items"]}
    assert by["SC"]["values"]["market_cap"] == pytest.approx(40e9)  # 50 Mrd USD → EUR
    assert res["excluded_missing"] == {"market_cap": 1}  # Beta ohne Wert: ausgeschlossen, nicht 0
    assert any("nicht als 0" in w for w in res["warnings"])


def test_engine_sort_universe_and_csv(db):
    _universe(db)
    res = engine.run(db, {"universe": {"membership": "DAX"}, "filters": [],
                          "sort": {"field": "score_total", "dir": "desc"}})
    assert [r["ticker"] for r in res["items"]] == ["SA.DE", "SB.DE"]  # fehlender Score am Ende
    res = engine.run(db, {"filters": [{"field": "score_technical", "op": ">=", "value": 70}]})
    assert [r["ticker"] for r in res["items"]] == ["SA.DE"]
    res = engine.run(db, {"filters": [{"field": "dist_52w_high_pct", "op": "<", "value": -10}]})
    assert res["total"] == 3
    csv_text = engine.to_csv(db, {"filters": [{"field": "price", "op": ">", "value": 60}], "columns": ["price"]})
    assert csv_text.startswith("\ufeff")
    lines = csv_text.lstrip("\ufeff").splitlines()
    assert lines[0].startswith("# Screener-Export;Stand ")
    assert lines[1].split(";")[:2] == ["Ticker", "Name"]
    assert any(line.startswith("SA.DE;Alpha AG") and ";100" in line for line in lines)


def test_engine_technical_fields(db, helpers):
    inst = make_instrument(db, "TECH.DE")
    from mi.util import utcnow
    import pandas as pd

    start = (pd.Timestamp(utcnow().date()) - pd.offsets.BDay(299)).date().isoformat()
    helpers.add_bars(db, inst, [100 * (0.99 ** i) for i in range(300)], start=start)
    make_quote(db, inst, 5.0)
    res = engine.run(db, {"filters": [{"field": "rsi14", "op": "<", "value": 30}],
                          "columns": ["rsi14", "momentum_3m", "sma200_dist_pct"]})
    assert [r["ticker"] for r in res["items"]] == ["TECH.DE"]
    vals = res["items"][0]["values"]
    assert vals["momentum_3m"] < 0 and vals["sma200_dist_pct"] < 0
