"""Live-Tests gegen echte, frei zugängliche Quellen (nur mit MI_LIVE_TESTS=1).

Erlaubte Hosts: api.coingecko.com, fred.stlouisfed.org, data-api.ecb.europa.eu,
query1.finance.yahoo.com (nur Opt-in, inoffiziell). Keine Schlüssel nötig.
Die Tests prüfen Struktur und Plausibilität, nie konkrete Kurswerte.
"""
from __future__ import annotations

from datetime import date, timedelta

import pytest
from mi.util import utcnow

pytestmark = pytest.mark.live


@pytest.fixture(autouse=True)
def _db(engine):
    """Einstellungen/Schlüssel werden aus der (leeren) Testdatenbank gelesen."""
    yield


def test_live_coingecko_markets_and_global():
    from mi.providers import coingecko

    rows = coingecko.markets("eur", 10)
    assert len(rows) >= 5
    btc = next(r for r in rows if r["id"] == "bitcoin")
    assert btc["price"] > 0 and btc["event_time"] is not None
    assert utcnow() - btc["event_time"] < timedelta(hours=2)
    g = coingecko.global_raw()
    assert g["total_market_cap"]["eur"] > 0 and 0 < g["market_cap_percentage"]["btc"] < 100


def test_live_fred_graph_csv():
    from mi.providers import fred

    rows = fred.series("DGS10", start=date.today() - timedelta(days=60))
    assert len(rows) >= 10
    assert all(0 < r["value"] < 25 for r in rows)
    assert rows[-1]["ref_date"] >= date.today() - timedelta(days=14)


def test_live_ecb_reference_rates_and_series():
    from mi.providers import ecb

    fx = ecb.reference_rates(("USD", "GBP", "CHF"), last_n=3)
    assert {"EURUSD", "EURGBP", "EURCHF"} <= set(fx)
    assert 0.5 < fx["EURUSD"][-1]["value"] < 2.5
    hicp = ecb.series("HICP/M.U2.N.000000.4D0.ANR", last_n=3)
    assert hicp and -5 < hicp[-1]["value"] < 20


def test_live_yahoo_opt_in(monkeypatch):
    """Inoffizielle Quelle: nur im Test explizit freigeschaltet."""
    from mi.providers import yahoo_public

    monkeypatch.setattr(yahoo_public, "enabled", lambda: True)
    res = yahoo_public.spark(["^GDAXI", "EURUSD=X", "ZW=F"], range_="1d", interval="5m")
    assert res, "keine Antwort"
    for sym, q in res.items():
        assert q.get("price") is None or q["price"] > 0, sym
    ch = yahoo_public.chart("ZW=F", range_="5d", interval="1d", events=False)
    # Cent-notierte Futures: Währung dokumentieren (USX → wird normalisiert)
    print("ZW=F currency:", ch["meta"].get("currency"))
    assert ch["bars"]
