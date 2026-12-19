"""Integration: /v1/search und /v1/data/* (F-DATA)."""
from __future__ import annotations

import pytest


@pytest.fixture()
def seeded(engine):
    from mi.data.universe import ensure_instruments
    from mi.db import session_scope

    with session_scope() as s:
        ensure_instruments(s)


def test_search_ticker_isin_name_fuzzy(client, seeded):
    r = client.get("/v1/search", params={"q": "SAP"})
    assert r.status_code == 200, r.text
    items = r.json()["items"]
    assert items and items[0]["ticker"] in ("SAP.DE", "SAP")
    # Präfix
    r = client.get("/v1/search", params={"q": "NVD"})
    assert any(i["ticker"] == "NVDA" for i in r.json()["items"])
    # Name
    r = client.get("/v1/search", params={"q": "Siemens"})
    assert any("Siemens" in (i["name"] or "") for i in r.json()["items"])
    # Tippfehler
    r = client.get("/v1/search", params={"q": "Mircosoft"})
    assert any(i["ticker"] == "MSFT" for i in r.json()["items"])
    # Filter Anlageklasse
    r = client.get("/v1/search", params={"q": "EUR", "asset_class": "fx"})
    assert r.json()["items"] and all(i["asset_class"] == "fx" for i in r.json()["items"])


def test_search_public_but_remote_owner_only(anon):
    # Suche ist öffentlich (Besucher); Anbietersuche (Kontingent) nur für Eigentümer/Admin
    r = anon.get("/v1/search", params={"q": "SAP", "remote": True})
    assert r.status_code == 200 and "remote" not in r.json()
    assert anon.get("/v1/data/sources").status_code == 401


def test_sources_never_expose_secret_values(client):
    from mi import settings_store

    settings_store.set_secret("FINNHUB_API_KEY", "geheim-123456789")
    r = client.get("/v1/data/sources")
    assert r.status_code == 200, r.text
    body = r.text
    assert "geheim" not in body and "6789" not in body
    fin = next(i for i in r.json()["items"] if i["name"] == "finnhub")
    assert fin["keys"]["FINNHUB_API_KEY"]["set"] is True
    assert fin["keys"]["FINNHUB_API_KEY"]["origin"] == "oberflaeche"
    x = next(i for i in r.json()["items"] if i["name"] == "x_twitter")
    assert x["implemented"] is False and x["active"] is False


def test_entitlements_matrix(client):
    r = client.get("/v1/data/entitlements")
    assert r.status_code == 200
    rows = {row["provider"]: row for row in r.json()["rows"]}
    assert rows["coingecko"]["types"]["quotes"] is True
    assert rows["fred"]["types"]["macro"] is True
    assert "US" in rows["finnhub"]["delays"]


def _cli(capsys, *argv):
    """Betriebs-CLI ausführen → (Rückgabecode, JSON-Ausgabe oder Fehlertext)."""
    import json

    from mi_api import ops_cli

    code = ops_cli.main(list(argv))
    out = capsys.readouterr()
    return code, (json.loads(out.out) if code == 0 else out.err)


def test_toggle_source_and_not_implemented(client, capsys):
    """Datenquellen werden nur über die Betriebs-CLI geschaltet; die Website zeigt den Zustand."""
    code, res = _cli(capsys, "source-disable", "coingecko")
    assert code == 0 and res["enabled"] is False
    from mi.providers import registry

    assert registry.enabled("coingecko") is False
    row = next(r for r in client.get("/v1/data/sources").json()["items"] if r["name"] == "coingecko")
    assert row["enabled"] is False
    code, err = _cli(capsys, "source-enable", "x_twitter")
    assert code == 2 and "nicht implementiert" in err
    assert _cli(capsys, "source-enable", "gibtsnicht")[0] == 2
    assert _cli(capsys, "source-enable", "coingecko")[1]["enabled"] is True


def test_config_validation(client):
    r = client.put("/v1/data/config", json={"quote_priority": {"US": ["finnhub", "unbekannt"]}})
    assert r.status_code == 422
    r = client.put("/v1/data/config", json={"crypto_top_n": 30})
    assert r.status_code == 200 and r.json()["value"]["crypto_top_n"] == 30
    assert client.put("/v1/data/config", json={"crypto_top_n": 0}).status_code == 422


def test_quarantine_list_and_resolve(client, seeded, capsys):
    from mi.data import read, store
    from mi.db import session_scope

    with session_scope() as s:
        inst = read.instrument(s, "AAPL")
        q = store.quarantine(s, kind="quote", provider="finnhub", reason="konflikt: Testfall",
                             payload={"price": 1.0}, instrument_id=inst.id, alert=False)
        qid = q.id
    r = client.get("/v1/data/quarantine")
    assert r.status_code == 200
    data = r.json()
    assert data["total"] == 1 and data["items"][0]["ticker"] == "AAPL"
    code, _ = _cli(capsys, "quarantine-resolve", str(qid), "reject", "--note", "falsch")
    assert code == 0
    assert client.get("/v1/data/quarantine").json()["total"] == 0
    assert client.get("/v1/data/quarantine", params={"status": "resolved"}).json()["total"] == 1
    assert _cli(capsys, "quarantine-resolve", "999999", "accept")[0] == 2


def test_provenance_and_status(client, seeded):
    from mi.data import read
    from mi.db import session_scope

    with session_scope() as s:
        iid = read.instrument(s, "MSFT").id
    r = client.get(f"/v1/data/instruments/{iid}/provenance")
    assert r.status_code == 200, r.text
    assert r.json()["ticker"] == "MSFT" and r.json()["quote"] is None
    assert client.get("/v1/data/instruments/999999/provenance").status_code == 404
    st = client.get("/v1/data/status").json()
    assert st["instruments"] > 300
    # ohne Quelle wird kein Live-Status behauptet
    assert st["freshness"].get("keine_quelle", 0) == st["instruments"]


def test_add_instrument_requires_source_confirmation(client, seeded, capsys):
    # Keine aktive Quelle mit Symbolsuche (Yahoo aus, keine Schlüssel) → nichts anlegen
    code, err = _cli(capsys, "instrument-add", "ZZZZ")
    assert code == 2 and "keiner aktiven Datenquelle" in err
    # Vorhandenes Instrument
    code, res = _cli(capsys, "instrument-add", "AAPL")
    assert code == 0 and res["status"] == "vorhanden"


def test_add_instrument_via_provider(client, seeded, monkeypatch, capsys):
    from mi_api.routers import data as data_router

    def fake_lookup(symbol, provider=None):
        return {"ticker": "NOVO-B.CO", "name": "Novo Nordisk B", "asset_class": "stock", "mic": "XCSE",
                "currency": "EUR", "symbols": {"yahoo_public": "NOVO-B.CO"}, "provider": "yahoo_public"}

    monkeypatch.setattr(data_router, "lookup", fake_lookup)
    code, body = _cli(capsys, "instrument-add", "NOVO-B.CO")
    assert code == 0, body
    assert body["status"] == "angelegt" and body["mic"] == "XCSE" and body["unofficial"] is True
    assert body["backfill_job_id"]
    from mi import settings_store

    assert any(c["ticker"] == "NOVO-B.CO" for c in settings_store.get("universe")["custom"])
    r = client.get("/v1/search", params={"q": "NOVO-B"})
    assert r.json()["items"][0]["ticker"] == "NOVO-B.CO"


def test_backfill_enqueues_job(client, seeded):
    from mi.data import read
    from mi.db import session_scope
    from mi.models import Job

    with session_scope() as s:
        iid = read.instrument(s, "NVDA").id
    r = client.post(f"/v1/data/backfill/{iid}", params={"years": 3})
    assert r.status_code == 200, r.text
    with session_scope() as s:
        job = s.get(Job, r.json()["job_id"])
        assert job.name == "data.backfill_instrument" and job.payload["years"] == 3


def test_admin_endpoints_need_csrf(anon):
    assert anon.put("/v1/data/config", json={"crypto_top_n": 30}).status_code in (401, 403)
