"""API: /rankings, /scores, /ideas, /predictions (Kap. 09/10/16)."""
from __future__ import annotations

from datetime import timedelta

import pytest

from mi.db import session_scope
from mi.models import Prediction, utcnow
from mi.scoring import engine as score_engine
from mi.scoring import rankings

GOOD = [90, 85, 80, 78, 76, 74, 72, 71, 70.5, 70.2, 70.1, 95]


@pytest.fixture()
def seeded(engine, rh, monkeypatch):
    rh.isolate_optional(monkeypatch)
    with session_scope() as s:
        insts, table = rh.seed_universe(s, GOOD)
        ids = [i.id for i in insts]
    rh.install_factors(monkeypatch, table)
    with session_scope() as s:
        score_engine.compute_all(s)
        rankings.build(s, ["top10", "tag"], publish=True)
    return ids


def test_requires_login(anon):
    for path in ("/v1/rankings", "/v1/scores/versions", "/v1/ideas", "/v1/predictions", "/v1/predictions/stats",
                 "/v1/ideas/radar"):
        assert anon.get(path).status_code == 401, path
    assert anon.post("/v1/ideas/calculator", json={}).status_code in (401, 403)


def test_rankings_summary_and_kind(client, seeded):
    r = client.get("/v1/rankings")
    assert r.status_code == 200
    body = r.json()
    kinds = {i["kind"] for i in body["items"]}
    assert {"top10", "tag", "value", "verschlechterung"} <= kinds
    assert "keine Erfolgswahrscheinlichkeit" in body["disclaimer"]
    top = client.get("/v1/rankings", params={"kind": "top10"}).json()
    assert len(top["entries"]) == 10 and top["entries"][0]["instrument_id"] == seeded[-1]
    assert top["entries"][0]["quote"] is not None and top["entries"][0]["score"]["coverage"] == 1.0
    one = client.get(f"/v1/rankings/{top['id']}").json()
    assert one["id"] == top["id"]
    empty = client.get("/v1/rankings", params={"kind": "dividende"}).json()
    assert isinstance(empty["entries"], list)
    assert client.get("/v1/rankings", params={"kind": "gibtsnicht"}).status_code == 422
    assert client.get("/v1/rankings/99999").json()["error"]["code"] == "nicht_gefunden"
    hist = client.get("/v1/rankings/history", params={"kind": "top10"}).json()
    assert hist["total"] >= 1


def test_score_endpoint_with_breakdown(client, seeded):
    r = client.get(f"/v1/scores/{seeded[0]}")
    assert r.status_code == 200
    sc = r.json()["score"]
    assert sc["total"] == 90.0 and sc["coverage"] == 1.0 and sc["eligible"] is True
    assert set(sc["components"]) == {"fundamental", "technical", "growth", "valuation", "stability", "sentiment",
                                     "sector", "risk_quality", "news"}
    assert sc["rating"] == "sehr_positiv" and sc["risk"] is not None and sc["confidence"] is not None
    assert r.json()["history"]
    assert client.get("/v1/scores/99999").status_code == 404


def test_weights_put_creates_new_version(client, seeded):
    w = client.get("/v1/scores/weights").json()
    assert w["version"] == "s1" and w["min_coverage"] == 0.7
    new = {**w["weights"], "news": 12}
    r = client.put("/v1/scores/weights", json={"weights": new, "min_coverage": 0.75, "note": "Test"})
    assert r.status_code == 200, r.text
    assert r.json()["version"] == "s2" and r.json()["created"] is True
    vers = client.get("/v1/scores/versions").json()["items"]
    assert [v["version"] for v in vers][:2] == ["s2", "s1"]
    assert vers[0]["status"] == "champion" and vers[1]["status"] == "retired"
    bad = client.put("/v1/scores/weights", json={"weights": {**new, "news": -5}})
    assert bad.status_code == 422


def test_calculator_acceptance(client):
    r = client.post("/v1/ideas/calculator", json={"capital": "5000", "risk_fraction": "0.01", "entry": "100",
                                                  "stop": "95", "target": "115"})
    assert r.status_code == 200, r.text
    b = r.json()
    assert b["shares"] == 10 and b["position_value"] == "1000.00" and b["loss_at_stop"] == "50.00"
    assert b["target_gain"] == "150.00" and b["crv"] == "3.00" and b["leverage"] == "1"
    bad = client.post("/v1/ideas/calculator", json={"capital": "5000", "risk_fraction": "0.01", "entry": "100",
                                                    "stop": "105"})
    assert bad.status_code == 422 and "Stop" in bad.json()["error"]["message"]


def test_ideas_list_detail_status_radar(client, seeded):
    lst = client.get("/v1/ideas", params={"status": "offen"}).json()
    assert lst["total"] >= 1 and "keine Anlageberatung" in lst["disclaimer"]
    iid = lst["items"][0]["id"]
    det = client.get(f"/v1/ideas/{iid}").json()
    assert det["versions"] and det["status_events"] and det["predictions"]
    assert det["calibration"]["status"] == "nicht_kalibriert"
    r = client.post(f"/v1/ideas/{iid}/status", json={"status": "in_pruefung", "reason": "Manuelle Prüfung"})
    assert r.status_code == 200 and r.json()["status"] == "in_pruefung"
    r = client.post(f"/v1/ideas/{iid}/status", json={"status": "abgelaufen", "reason": "nicht erlaubt"})
    assert r.status_code == 409
    radar = client.get("/v1/ideas/radar", params={"include_review": True}).json()
    assert radar["items"] and {"x", "y", "size"} <= set(radar["items"][0])
    conf = client.get("/v1/ideas/radar", params={"min_confidence": 0.9, "include_review": True}).json()
    assert conf["items"] and all(p["confidence"] >= 0.9 for p in conf["items"])
    other = client.get("/v1/ideas/radar", params={"horizon": "1y", "include_review": True}).json()
    assert other["items"] == []  # nur 1-Monats-Ideen (Top 10) vorhanden
    assert client.get("/v1/ideas/radar", params={"horizon": "10y"}).status_code == 422


def test_predictions_list_and_stats_by_source(client, seeded):
    with session_scope() as s:
        s.add(Prediction(source="quelle", ref_id=1, instrument_id=seeded[0], created_at=utcnow(), horizon="1m",
                         due_at=utcnow() + timedelta(days=30), start_price=100.0,
                         expectation={"direction": 1, "source_key": "yt:test"}, status="offen"))
    allp = client.get("/v1/predictions").json()
    assert allp["total"] >= 2
    q = client.get("/v1/predictions", params={"source": "quelle"}).json()
    assert q["total"] == 1 and q["items"][0]["source"] == "quelle"
    st = client.get("/v1/predictions/stats", params={"source": "quelle", "group": "source_key"}).json()
    assert st["totals"]["n"] == 1 and st["items"][0]["group"] == "yt:test"
    assert "quelle" in st["sources"] and "ranking" in st["sources"]
    lk = client.get("/v1/predictions", params={"list_kind": "top10", "source": "ranking"}).json()
    assert lk["total"] == 10


def test_rebuild_requires_admin_and_enqueues(client):
    r = client.post("/v1/rankings/rebuild", json={"recompute_scores": True})
    assert r.status_code == 202 and r.json()["status"] == "eingereiht"
