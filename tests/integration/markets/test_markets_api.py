from types import SimpleNamespace

from mi.db import session_scope
from mi.jobs import REGISTRY
from mi.models import Quote, utcnow
from mi.testing import make_instrument


def _q(s, inst, price, ref, **kw):
    q = Quote(instrument_id=inst.id, price=price, reference_close=ref, change=price - ref,
              change_pct=(price / ref - 1) * 100, currency=inst.currency, provider="synthetic", license="demo",
              event_time=utcnow(), received_at=utcnow(), delay_minutes=0, quality_flags=[], **kw)
    s.add(q)
    return q


def _seed():
    with session_scope() as s:
        dax = make_instrument(s, "^GDAXI", name="DAX", asset_class="index", sector=None)
        _q(s, dax, 25464.88, 25175.51)
        for i, (sec, chg) in enumerate((("Technologie", 3.0), ("Finanzen", -2.0), ("Energie", 1.0))):
            st = make_instrument(s, f"S{i}.DE", sector=sec, memberships=["DAX"])
            _q(s, st, 100 + chg, 100.0, market_cap=1e9 * (i + 1), avg_volume_20d=100_000)
        btc = make_instrument(s, "BTC", name="Bitcoin", asset_class="crypto", mic=None, sector=None)
        _q(s, btc, 42793.0, 42000.0, market_cap=8e11)
        eth = make_instrument(s, "ETH", name="Ether", asset_class="crypto", mic=None, sector=None)
        _q(s, eth, 3000.0, 3100.0, market_cap=2e11)
        fx = make_instrument(s, "EURUSD", name="EUR/USD", asset_class="fx", mic=None, sector=None, currency="USD")
        _q(s, fx, 1.0671, 1.06)
        gold = make_instrument(s, "GC=F", name="Gold", asset_class="commodity", mic="CMES", sector=None,
                               currency="USD", category="Edelmetalle", unit="USD je Feinunze")
        _q(s, gold, 3675.1, 3650.0)


def test_public_for_visitors(anon):
    assert anon.get("/v1/markets").status_code == 200
    assert anon.get("/v1/markets/heatmap").status_code == 200
    # Marktanalyse ist öffentlich; die Lizenz-Schranke wirkt je Fakt (Test in tests/unit/markets)
    assert anon.get("/v1/markets/analysis").json()["status"] == "keine_analyse"


def test_overview_and_lists(client):
    _seed()
    r = client.get("/v1/markets")
    assert r.status_code == 200
    body = r.json()
    assert len(body["headline"]) == 10
    dax = next(x for x in body["headline"] if x["code"] == "DAX")
    assert dax["freshness"]["status"] == "demo" and dax["reference_source"] == "anbieter"
    assert next(x for x in body["headline"] if x["code"] == "SPX")["freshness"]["status"] == "keine_quelle"

    hm = client.get("/v1/markets/heatmap", params={"universe": "DAX", "period": "1d", "weight": "market_cap"}).json()
    assert len(hm["items"]) == 3 and {s["sector"] for s in hm["sectors"]} == {"Technologie", "Finanzen", "Energie"}
    assert client.get("/v1/markets/heatmap", params={"period": "5y"}).status_code == 422
    assert client.get("/v1/markets/heatmap", params={"weight": "magic"}).status_code == 422

    br = client.get("/v1/markets/breadth", params={"universe": "DAX"}).json()
    assert br["advancers"] == 2 and br["decliners"] == 1

    mv = client.get("/v1/markets/movers", params={"universe": "DAX", "min_volume": 1_000_000}).json()
    assert [g["ticker"] for g in mv["gainers"]] == ["S0.DE", "S2.DE"] and mv["losers"][0]["ticker"] == "S1.DE"

    assert client.get("/v1/markets/sectors").status_code == 200
    hours = client.get("/v1/markets/hours").json()
    assert any(v["mic"] == "XETR" for v in hours["venues"])

    crypto = client.get("/v1/markets/assets/crypto").json()
    assert [c["ticker"] for c in crypto["items"]] == ["BTC", "ETH"]
    glob = client.get("/v1/markets/crypto/global").json()
    assert glob["source"] == "berechnet" and round(glob["dominance"][0]["share_pct"], 6) == 80.0
    com = client.get("/v1/markets/assets/commodity").json()
    assert com["items"][0]["instrument_type"] == "Future" and com["items"][0]["category"] == "Edelmetalle"
    assert client.get("/v1/markets/assets/unicorn").status_code == 404

    fxm = client.get("/v1/markets/fx/matrix", params={"currencies": "EUR,USD,GBP"}).json()
    assert fxm["matrix"][0][1] == 1.0671 and round(fxm["matrix"][1][0], 6) == round(1 / 1.0671, 6)
    assert fxm["matrix"][0][2] is None  # kein EUR/GBP-Paar -> leer, nicht geschätzt
    assert client.get("/v1/markets/fx/matrix", params={"currencies": "EU"}).status_code == 422


def test_market_analysis_job_and_endpoint(client, anon):
    assert client.get("/v1/markets/analysis").json()["status"] == "keine_analyse"
    _seed()
    import mi.markets.jobs  # noqa: F401  (registriert Job)

    spec = REGISTRY["markets.analysis"]
    with session_scope() as s:
        res = spec.fn(SimpleNamespace(db=s, job_id=1, attempt=1, name="markets.analysis"), {})
    assert res["created"] is True
    body = client.get("/v1/markets/analysis").json()
    assert body["status"] == "ok" and body["analysis"]["facts"][0]["evidence"]
    assert body["analysis"]["method"] == "regelbasiert"
    # Besucher: Demo-Daten sind synthetisch und dürfen gezeigt werden – mit sichtbarer Quellenangabe
    pub = anon.get("/v1/markets/analysis").json()["analysis"]
    keys = [s["key"] for s in pub["sections"]]
    assert keys[:2] == ["aktien", "etf"] and "nachrichten" in keys
    aktien = pub["sections"][0]
    assert aktien["facts"] and aktien["facts"][0]["sources"][0]["provider_name"] == "Demo-Daten (synthetisch)"
    assert any(s["provider"] == "synthetic" for s in pub["sources"])
