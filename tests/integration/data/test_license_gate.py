"""Lizenz-Schranke: Besucher und registrierte Nutzer erhalten keine Werte aus Quellen ohne
öffentliches Anzeigerecht (z. B. Yahoo, Lizenz "unofficial"); es werden keine Ersatzwerte erfunden.
Eigentümer/Admin sehen alles (private Nutzung)."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from mi.data import licensing, read
from mi.db import session_scope
from mi.models import Bar, Fundamental, User, utcnow
from mi.platform.security import CSRF_COOKIE, CSRF_HEADER, SESSION_COOKIE, create_session
from mi.testing import make_bars, make_instrument, make_quote, make_user


def _seed_yahoo() -> int:
    with session_scope() as s:
        inst = make_instrument(s, "YHO.DE", name="Yahoo-Wert")
        make_quote(s, inst, 123.45, 120.0, provider="yahoo_public", license="unofficial")
        bars = make_bars(s, inst, 60)
        for b in bars:
            b.provider, b.license = "yahoo_public", "unofficial"
        s.add(Fundamental(instrument_id=inst.id, metric="pe", period="TTM", value=12.3, provider="fmp",
                          received_at=utcnow(), revision=0))
        s.add(Fundamental(instrument_id=inst.id, metric="revenue", period="FY2025", value=1e9, provider="sec",
                          received_at=utcnow(), revision=0))
        return inst.id


def _user_client() -> TestClient:
    from mi_api.main import create_app

    with session_scope() as s:
        u = make_user(s, "leser")
        token, sess = create_session(s, s.get(User, u.id), "127.0.0.1", "pytest", mfa_passed=True)
        csrf = sess.csrf_token
    c = TestClient(create_app())
    c.cookies.set(SESSION_COOKIE, token)
    c.cookies.set(CSRF_COOKIE, csrf)
    c.headers[CSRF_HEADER] = csrf
    return c


def test_can_view_rules(monkeypatch):
    assert licensing.can_view("owner", "yahoo_public", "unofficial")
    assert not licensing.can_view(None, "yahoo_public", "unofficial")
    assert not licensing.can_view("user", "twelvedata", "licensed")
    assert licensing.can_view("user", "ecb", "public") and licensing.can_view(None, "sec", "public")
    assert licensing.can_view(None, "synthetic", "demo")
    assert licensing.can_view(None, "coingecko", "public")  # Anzeige mit Pflichtangabe „Data provided by CoinGecko“
    assert licensing.can_view(None, "fred", licensing.PUBLIC_DOMAIN)  # gemeinfreie Werte, gleich welcher Verteiler
    assert not licensing.can_view(None, "fred", "public")  # FRED pauschal nicht (Rechte Dritter je Reihe)
    assert not licensing.can_view(None, None, None)
    monkeypatch.setenv("PUBLIC_DISPLAY_PROVIDERS", "twelvedata")
    assert licensing.can_view("user", "twelvedata", "licensed")
    monkeypatch.setenv("PUBLIC_DISPLAY_DENY", "ecb,coingecko")
    assert not licensing.can_view(None, "ecb", "public")
    assert not licensing.can_view(None, "coingecko", "public")
    # Inoffizielle Quellen nie öffentlich, auch nicht per Freigabe
    monkeypatch.setenv("PUBLIC_DISPLAY_PROVIDERS", "yahoo_public")
    assert not licensing.can_view(None, "yahoo_public", "unofficial")


def test_read_layer_redacts_for_visitors(db):
    iid = _seed_yahoo()
    with licensing.viewer_context(None):
        q = read.quotes(db, [iid])[iid]
        assert q["price"] is None and q["change_pct"] is None
        assert q["freshness"]["status"] == "nicht_lizenziert"
        assert q["freshness"]["label"] == licensing.LABEL
        assert read.bars(db, iid).empty and read.last_price(db, iid) is None
        assert read.bars_locked(db, iid)
        f = read.fundamentals(db, iid)
        assert set(f["provider"]) == {"sec"}  # SEC-Werte sind öffentlich, FMP nicht
    # ohne Anfragekontext (Worker) sieht die Berechnung alles
    assert read.quotes(db, [iid])[iid]["price"] == pytest.approx(123.45)
    assert len(read.bars(db, iid)) == 60


def test_visitor_gets_no_yahoo_values_via_api(anon, client):
    iid = _seed_yahoo()
    r = anon.get(f"/v1/instruments/{iid}")
    assert r.status_code == 200
    q = r.json()["quote"]
    assert q["price"] is None and q["freshness"]["status"] == "nicht_lizenziert"
    bars = anon.get(f"/v1/instruments/{iid}/bars", params={"range": "3M"}).json()
    assert bars["items"] == [] and bars["status"] == "nicht_lizenziert"
    tech = anon.get(f"/v1/instruments/{iid}/technicals").json()
    assert tech["snapshot"]["status"] == "nicht_lizenziert"
    hits = anon.get("/v1/search", params={"q": "YHO"}).json()["items"]
    assert hits and hits[0]["price"] is None and hits[0]["freshness"] == "nicht_lizenziert"
    lst = anon.get("/v1/instruments").json()["items"]
    row = next(i for i in lst if i["id"] == iid)
    assert (row.get("quote") or {}).get("price") is None
    run = anon.post("/v1/screener/run", json={"definition": {"filters": [], "columns": ["price", "change_pct"]}})
    assert run.status_code == 200
    assert all(r_.get("values", r_).get("price") is None for r_ in run.json()["items"])
    cmp = anon.get("/v1/analytics/compare", params={"ids": str(iid)})
    assert "123.45" not in cmp.text
    # Eigentümer sieht die Werte (private Nutzung)
    owner_q = client.get(f"/v1/instruments/{iid}").json()["quote"]
    assert owner_q["price"] == pytest.approx(123.45)
    assert client.get(f"/v1/instruments/{iid}/bars", params={"range": "3M"}).json()["items"]


def test_registered_user_also_gated(anon):
    iid = _seed_yahoo()
    user = _user_client()
    assert user.get(f"/v1/instruments/{iid}").json()["quote"]["price"] is None
    wl = user.post("/v1/watchlists", json={"name": "W"}).json()["id"]
    assert user.post(f"/v1/watchlists/{wl}/items", json={"instrument_id": iid}).status_code in (200, 201)
    assert "123.45" not in user.get(f"/v1/watchlists/{wl}").text


def test_demo_data_visible_and_public_provider_toggle(anon, monkeypatch):
    with session_scope() as s:
        inst = make_instrument(s, "DEMO.DE")
        make_quote(s, inst, 50.0, 49.0)  # synthetische Demo-Daten
        lic = make_instrument(s, "LIC.DE")
        make_quote(s, lic, 77.0, 70.0, provider="twelvedata", license="licensed")
        ids = (inst.id, lic.id)
    assert anon.get(f"/v1/instruments/{ids[0]}").json()["quote"]["price"] == pytest.approx(50.0)
    assert anon.get(f"/v1/instruments/{ids[1]}").json()["quote"]["price"] is None
    monkeypatch.setenv("PUBLIC_DISPLAY_PROVIDERS", "twelvedata")  # nach Abschluss eines Business-Tarifs
    assert anon.get(f"/v1/instruments/{ids[1]}").json()["quote"]["price"] == pytest.approx(77.0)


def test_news_public_view_without_ai(anon, client):
    from mi.models import News

    with session_scope() as s:
        s.add(News(uid="h1", title="Titel", url="https://example.org/a", source="Quelle", provider="rss",
                   license="public", summary="Zusammenfassung", ai_summary="KI-Text", sentiment=0.4,
                   relevance=0.9, published_at=utcnow(), received_at=utcnow()))
    item = anon.get("/v1/news").json()["items"][0]
    assert item["title"] == "Titel" and item["url"] and item["source"] == "Quelle"
    for k in ("summary", "ai_summary", "sentiment", "relevance", "credibility", "impact"):
        assert k not in item
    full = client.get("/v1/news").json()["items"][0]
    assert full["ai_summary"] == "KI-Text"


def test_macro_fred_per_series(anon):
    from mi.macro import catalog
    from mi.models import MacroObservation, MacroSeries

    with session_scope() as s:
        for sid in ("FRED:UNRATE", "FRED:UMCSENT"):
            s.add(MacroSeries(series_id=sid, name=sid, provider="fred", meta={}))
            s.flush()
            s.add(MacroObservation(series_id=sid, ref_date=utcnow().date().replace(day=1), value=4.2,
                                   vintage=utcnow().date(), received_at=utcnow(), provider="fred"))
    assert catalog.get("FRED:UMCSENT").license == "copyright"
    pub = anon.get("/v1/macro/series/FRED:UNRATE").json()
    assert pub["status"] == "ok" and pub["latest"]["value"] == pytest.approx(4.2)
    cr = anon.get("/v1/macro/series/FRED:UMCSENT").json()
    assert cr["status"] == "nicht_lizenziert" and cr["latest"] is None and cr["points"] == []


def test_quote_payload_redaction_for_stream():
    payload = {"instrument_id": 1, "ticker": "X", "price": 10.0,
               "freshness": {"provider": "yahoo_public", "license": "unofficial", "status": "live"}}
    red = licensing.redact_quote_payload(payload, None)
    assert "price" not in red and red["freshness"]["status"] == "nicht_lizenziert"
    assert licensing.redact_quote_payload(payload, "owner") is payload


def test_bars_filter_keeps_demo(db):
    with session_scope() as s:
        inst = make_instrument(s, "MIX.DE")
        make_bars(s, inst, 10)
        iid = inst.id
    with session_scope() as s:
        b = s.query(Bar).filter_by(instrument_id=iid).order_by(Bar.ts).first()
        b.provider, b.license = "yahoo_public", "unofficial"
    with licensing.viewer_context("user"):
        assert len(read.bars(db, iid)) == 9
