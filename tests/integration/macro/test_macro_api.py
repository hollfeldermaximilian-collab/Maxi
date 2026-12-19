"""API des Bereichs Makro/Kalender/Berichte (F-MACRO) – ohne Netzwerk (Adapter per Fixture)."""
from __future__ import annotations

import json
from datetime import date, datetime
from pathlib import Path

import mi.macro.jobs  # noqa: F401 – registriert Jobs
import mi.reports.jobs  # noqa: F401
from mi.db import session_scope
from mi.jobs import REGISTRY
from mi.macro import catalog, events, ingest
from mi.models import Job, User

FIX = Path(__file__).resolve().parents[2] / "fixtures" / "macro"


class _Ctx:
    def __init__(self, db):
        self.db, self.job_id, self.attempt, self.name = db, 0, 1, "test"

    def heartbeat(self):
        pass

    def log(self, msg, **fields):
        pass


def test_public_routes_and_owner_reports(anon):
    for path in ("/v1/macro/series", "/v1/macro/dashboard", "/v1/macro/regime", "/v1/sentiment",
                 "/v1/institutional", "/v1/calendar"):
        assert anon.get(path).status_code == 200, path
    assert anon.get("/v1/reports").status_code == 401
    # Regime/Stimmung sind aus Kursdaten abgeleitet → für Besucher gesperrt (kein Ersatzwert)
    assert anon.get("/v1/macro/regime").json()["status"] == "nicht_lizenziert"
    assert anon.get("/v1/sentiment").json()["index"] is None


def test_series_catalogue_and_detail_with_vintages(client):
    with session_scope() as s:
        sd = catalog.get("FRED:UNRATE")
        v1 = json.loads((FIX / "fred_unrate_v1.json").read_text())
        v2 = json.loads((FIX / "fred_unrate_v2.json").read_text())
        ingest.store_observations(s, sd, ingest.normalize(v1), now=datetime(2026, 11, 7, 14))
        ingest.store_observations(s, sd, ingest.normalize(v2), now=datetime(2026, 12, 5, 14))
    r = client.get("/v1/macro/series", params={"category": "labor"})
    assert r.status_code == 200
    by = {x["series_id"]: x for x in r.json()["items"]}
    un = by["FRED:UNRATE"]
    assert un["status"] in ("ok", "veraltet")
    assert un["latest"]["ref_date"] == "2026-11-01" and un["latest"]["value"] == 4.5
    pmi = client.get("/v1/macro/series").json()["items"]
    assert any(x["series_id"] == "NA:PMI_US" and x["status"] == "nicht_verfuegbar" for x in pmi)

    d = client.get("/v1/macro/series/FRED:UNRATE")
    assert d.status_code == 200
    body = d.json()
    assert len(body["points"]) == 5
    assert body["revision_history"], "Revisionen müssen sichtbar sein"
    old = client.get("/v1/macro/series/FRED:UNRATE", params={"as_of": "2026-11-20"}).json()
    assert old["points"][-1]["value"] == 4.3 and len(old["points"]) == 4
    assert client.get("/v1/macro/series/FRED:GIBTSNICHT").status_code == 404
    # ECB-Schlüssel enthalten Schrägstriche
    assert client.get("/v1/macro/series/ECB:HICP/M.U2.N.000000.4D0.ANR").status_code == 200


def test_dashboard_regime_sentiment_institutional(client):
    for path in ("/v1/macro/dashboard", "/v1/macro/regime", "/v1/macro/regime/history", "/v1/sentiment",
                 "/v1/sentiment/history", "/v1/institutional", "/v1/macro/yield-curve?region=EA"):
        r = client.get(path)
        assert r.status_code == 200, (path, r.text)
    s = client.get("/v1/sentiment").json()
    comps = s["index"]["components"]
    assert comps["put_call"]["status"] == "nicht_verfuegbar"
    assert "Eigenbau" in s["index"]["note"]
    inst = client.get("/v1/institutional").json()
    assert "keine Live-Orders" in inst["disclaimer_13f"]
    assert {u["key"] for u in inst["unavailable"]} >= {"rueckkaeufe", "leerverkaeufe", "optionen", "etf_fluesse"}


def test_calendar_timezone_and_manual_entry(client):
    with session_scope() as s:
        events.upsert_event(s, uid="t:cpi", kind="inflation", day=date(2027, 1, 13), title="US-Verbraucherpreise",
                            provider="test", starts_at=datetime(2027, 1, 13, 13, 30), time_known=True,
                            tz="America/New_York", country="US", now=datetime(2027, 1, 1))
    r = client.get("/v1/calendar", params={"from": "2027-01-13", "to": "2027-01-13", "tz": "Europe/Berlin"})
    assert r.status_code == 200
    item = r.json()["items"][0]
    assert item["local_time"] == "14:30" and item["display_timezone"] == "Europe/Berlin"
    ny = client.get("/v1/calendar", params={"from": "2027-01-13", "to": "2027-01-13", "tz": "America/New_York"})
    assert ny.json()["items"][0]["local_time"] == "08:30"
    assert client.get("/v1/calendar", params={"tz": "Mars/Base"}).status_code == 422
    assert client.get("/v1/calendar", params={"kind": "unsinn"}).status_code == 422

    bad = client.post("/v1/calendar/manual", json={"kind": "central_bank", "title": "Fed-Sitzung",
                                                   "date": "2027-01-27", "local_time": "14:00",
                                                   "tz": "America/New_York", "source_url": "kein-link"})
    assert bad.status_code == 422
    ok = client.post("/v1/calendar/manual", json={"kind": "central_bank", "title": "Fed-Sitzung",
                                                  "date": "2027-01-27", "local_time": "14:00",
                                                  "tz": "America/New_York", "source_url": "https://example.org/fomc"})
    assert ok.status_code == 201, ok.text
    assert ok.json()["source_url"] == "https://example.org/fomc"
    assert client.delete(f"/v1/calendar/manual/{ok.json()['id']}").status_code == 204


def test_reports_generate_via_job_and_read(client):
    r = client.post("/v1/reports/generate", json={"kind": "schluss", "date": "2026-12-16", "narrative": False})
    assert r.status_code == 202
    job_id = r.json()["job_id"]
    assert client.post("/v1/reports/generate", json={"kind": "unsinn"}).status_code == 422
    with session_scope() as s:
        job = s.get(Job, job_id)
        res = REGISTRY[job.name].fn(_Ctx(s), job.payload)
        assert res["status"] == "erstellt"
        again = REGISTRY[job.name].fn(_Ctx(s), job.payload)
        assert again["status"] == "vorhanden" and again["report_id"] == res["report_id"]
    lst = client.get("/v1/reports").json()
    assert lst["total"] == 1 and lst["items"][0]["kind"] == "schluss"
    rid = lst["items"][0]["id"]
    full = client.get(f"/v1/reports/{rid}").json()
    assert full["sections"] and "sources" in full and full["show_sources"] is False
    assert client.get("/v1/reports/latest").json()["item"]["id"] == rid
    txt = client.get(f"/v1/reports/{rid}/text")
    assert txt.status_code == 200 and "Schlussbericht" in txt.text
    assert client.get("/v1/reports/999999").status_code == 404


def test_report_text_shows_sources_with_pref(client, owner):
    with session_scope() as s:
        u = s.get(User, owner)
        u.prefs = {**(u.prefs or {}), "sources": {"show": True}}
        from mi.reports import builder
        rep, _ = builder.generate(s, "monat", on=date(2027, 1, 1), now=datetime(2027, 1, 1, 9), with_narrative=False)
        rid = rep.id
    assert client.get(f"/v1/reports/{rid}").json()["show_sources"] is True


def test_macro_refresh_enqueues(client):
    r = client.post("/v1/macro/refresh", json={"target": "ingest", "series_ids": ["FRED:UNRATE"]})
    assert r.status_code == 202 and r.json()["job_id"]
    assert client.post("/v1/macro/refresh", json={"series_ids": ["X:Y"]}).status_code == 422
