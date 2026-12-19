"""API-Tests Instrumente/Analytik (nur DB, synthetische Daten)."""
from __future__ import annotations

from datetime import datetime, timedelta

from mi.db import session_scope
from mi.instruments.testing import make_fundamentals
from mi.testing import make_bars, make_instrument, make_quote


def _seed(intraday: bool = False) -> dict:
    with session_scope() as s:
        a = make_instrument(s, "SAPX.DE", name="Testwert A", memberships=["DAX"], sector="Technologie")
        b = make_instrument(s, "SIEX.DE", name="Testwert B", memberships=["DAX"], sector="Industrie")
        c = make_instrument(s, "BTCX", name="Krypto", asset_class="crypto", mic=None, sector=None, currency="USD")
        for i, x in enumerate((a, b, c)):
            make_bars(s, x, 400, seed=i + 1)
            make_quote(s, x, 100.0 + i, 99.0)
        make_fundamentals(s, a)
        make_fundamentals(s, b, revenue=3000.0)
        if intraday:
            now = datetime.utcnow().replace(second=0, microsecond=0)
            make_bars(s, a, 120, interval="5m", end=now - timedelta(minutes=10), seed=5)
        return {"a": a.id, "b": b.id, "c": c.id}


def test_public_read_but_models_personal(anon):
    # Instrumente/Charts/DCF-Rechner öffentlich; gespeicherte DCF-Modelle nur mit Konto
    assert anon.get("/v1/instruments").status_code == 200
    assert anon.get("/v1/instruments/1/bars").status_code == 404
    assert anon.post("/v1/analytics/dcf", json={}).status_code == 422
    assert anon.get("/v1/analytics/dcf/models").status_code == 401
    assert anon.post("/v1/analytics/dcf/models", json={}).status_code in (401, 403)


def test_list_filters_and_freshness(client):
    ids = _seed()
    r = client.get("/v1/instruments", params={"asset_class": "stock", "membership": "DAX"})
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 2 and {x["id"] for x in body["items"]} == {ids["a"], ids["b"]}
    assert body["items"][0]["freshness"]["status"] == "demo"
    assert client.get("/v1/instruments", params={"sector": "Industrie"}).json()["total"] == 1
    assert client.get("/v1/instruments", params={"q": "krypto"}).json()["items"][0]["id"] == ids["c"]
    assert client.get("/v1/instruments", params={"sort": "kaputt"}).status_code == 422
    paged = client.get("/v1/instruments", params={"limit": 1}).json()
    assert len(paged["items"]) == 1 and paged["next_cursor"]
    f = client.get("/v1/instruments/facets").json()
    assert ["DAX", 2] in f["memberships"]


def test_detail_and_404(client):
    ids = _seed()
    d = client.get(f"/v1/instruments/{ids['a']}").json()
    assert d["ticker"] == "SAPX.DE" and d["quote"]["price"] == 100.0
    assert d["market_state"]["mic"] == "XETR" and d["bar_intervals"]["1d"] == 400
    r = client.get("/v1/instruments/999999")
    assert r.status_code == 404 and r.json()["error"]["code"] == "nicht_gefunden"


def test_bars_ranges(client):
    ids = _seed(intraday=True)
    y = client.get(f"/v1/instruments/{ids['a']}/bars", params={"range": "1Y"}).json()
    assert y["interval"] == "1d" and 250 < len(y["items"]) <= 367  # synthetische Kerzen auch am Wochenende
    first = y["items"][0]
    assert {"time", "ts", "open", "high", "low", "close", "volume", "complete"} <= set(first)
    assert first["ts"].endswith("Z") and isinstance(first["time"], int)
    assert y["freshness"]["status"] == "demo"
    d1 = client.get(f"/v1/instruments/{ids['a']}/bars", params={"range": "1D"}).json()
    assert d1["intraday"] is True and d1["interval"] == "5m"
    fb = client.get(f"/v1/instruments/{ids['b']}/bars", params={"range": "1D"}).json()
    assert fb["fallback"] is True and fb["interval"] == "1d" and "Intraday" in fb["note"]
    w = client.get(f"/v1/instruments/{ids['a']}/bars", params={"range": "5Y"}).json()
    assert w["interval"] == "1w" and w["aggregated"] is True
    unadj = client.get(f"/v1/instruments/{ids['a']}/bars", params={"range": "3M", "adjusted": "false"}).json()
    assert unadj["adjusted"] is False
    assert client.get(f"/v1/instruments/{ids['a']}/bars", params={"range": "2J"}).status_code == 422
    assert client.get(f"/v1/instruments/{ids['a']}/bars", params={"range": "1M", "interval": "4h"}).json()["interval"] == "4h"


def test_technicals_params_and_signals(client):
    ids = _seed()
    t = client.get(f"/v1/instruments/{ids['a']}/technicals",
                   params={"timeframe": "1d", "rsi_period": 21, "range": "6M"}).json()
    snap = t["snapshot"]
    assert snap["available"] and snap["params"]["rsi_period"] == 21
    assert snap["entry"]["status"] in ("attraktiv", "ruecksetzer_abwarten", "bestaetigung_abwarten", "beobachten",
                                       "keine_gelegenheit")
    assert t["overlays"]["series"]["rsi"]
    bad = client.get(f"/v1/instruments/{ids['a']}/technicals", params={"rsi_period": 1})
    assert bad.status_code == 422
    assert client.get(f"/v1/instruments/{ids['a']}/technicals", params={"timeframe": "7x"}).status_code == 422
    from mi.analytics import technical

    with session_scope() as s:
        technical.run_for_instrument(s, ids["a"], ["1d"])
    sig = client.get(f"/v1/instruments/{ids['a']}/signals", params={"timeframe": "1d"}).json()
    assert sig["total"] >= 1
    assert all(x["status"] in ("provisorisch", "bestaetigt", "aufwaermphase") for x in sig["items"])
    assert sig["items"][0]["label"] and sig["items"][0]["explanation"]


def test_fundamentals_endpoint(client):
    ids = _seed()
    f = client.get(f"/v1/instruments/{ids['a']}/fundamentals").json()
    assert f["available"] and f["ratios"]["pe"]["value"] > 0
    assert f["factor_scores"]["fundamental"]["score"] >= 0
    crypto = client.get(f"/v1/instruments/{ids['c']}/fundamentals").json()
    assert crypto["available"] is False
    with session_scope() as s:
        empty = make_instrument(s, "LEER.DE")
        eid = empty.id
    e = client.get(f"/v1/instruments/{eid}/fundamentals").json()
    assert e["available"] is False and e["status"] == "nicht_konfiguriert"


def test_dcf_endpoints_and_models(client):
    ids = _seed()
    d = client.get(f"/v1/analytics/dcf/defaults/{ids['a']}").json()
    assert d["defaults"]["available"] and d["result"]["per_share"] > 0
    inputs = d["defaults"]["inputs"]
    r = client.post("/v1/analytics/dcf", json={**inputs, "instrument_id": ids["a"], "wacc": 0.09})
    assert r.status_code == 200
    res = r.json()
    assert len(res["sensitivity"]["values"]) == 5 and res["comparison"]
    bad = client.post("/v1/analytics/dcf", json={**inputs, "wacc": 0.02, "terminal_growth": 0.03})
    assert bad.status_code == 422 and "größer" in bad.json()["error"]["message"]
    saved = client.post("/v1/analytics/dcf/models", json={"instrument_id": ids["a"], "name": "Basisfall",
                                                          "inputs": {**inputs, "wacc": 0.09}})
    assert saved.status_code == 201
    lst = client.get("/v1/analytics/dcf/models", params={"instrument_id": ids["a"]}).json()
    assert lst["total"] == 1 and lst["items"][0]["name"] == "Basisfall"
    assert client.delete(f"/v1/analytics/dcf/models/{saved.json()['id']}").status_code == 204
    assert client.get("/v1/analytics/dcf/models").json()["total"] == 0
    m = client.get(f"/v1/analytics/multiples/{ids['a']}").json()
    assert m["available"] and m["comparison"]


def test_compare_endpoint(client):
    ids = _seed()
    r = client.get("/v1/analytics/compare", params={"ids": f"{ids['a']},{ids['b']},{ids['c']}", "range": "6M"})
    assert r.status_code == 200
    body = r.json()
    assert len(body["lines"]) == 3 and body["lines"][0]["points"][0]["value"] == 100.0
    assert len(body["radar"]["series"]) == 3
    assert client.get("/v1/analytics/compare", params={"ids": "a,b"}).status_code == 422
    assert client.get("/v1/analytics/compare", params={"ids": ",".join(str(i) for i in range(1, 13))}).status_code == 422
    assert client.get("/v1/analytics/compare", params={"ids": "999999"}).status_code == 404
