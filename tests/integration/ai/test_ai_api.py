"""F-AI: API-Router /v1/analyses und /v1/assistant (gefälschter Client, keine echten API-Aufrufe)."""
from __future__ import annotations

import json
from datetime import timedelta

import pytest
from mi.ai.testing import FakeClient, install, text_response, tool_use_response
from mi.db import session_scope
from mi.models import News, utcnow
from mi.testing import make_bars, make_instrument, make_quote


@pytest.fixture()
def data(engine):
    with session_scope() as s:
        inst = make_instrument(s, "SAP.DE", name="SAP SE")
        make_bars(s, inst, 300, seed=7)
        make_quote(s, inst, 101.5, 100.0)
        s.add(News(uid="a1", url="https://example.org/a1", title="SAP hebt Prognose an", source="Reuters",
                   provider="rss", media_type="article", credibility=90, credibility_label="hoch",
                   published_at=utcnow() - timedelta(hours=2), instrument_ids=[inst.id], sentiment=0.6,
                   relevance=0.8, info_type="bestaetigt"))
        s.add(News(uid="a2", url="https://youtube.com/watch?v=1", title="SAP Crash kommt!", source="CrashTV",
                   provider="youtube", media_type="video", credibility=10, credibility_label="niedrig",
                   published_at=utcnow() - timedelta(hours=1), instrument_ids=[inst.id], sentiment=-0.9,
                   relevance=0.5))
        s.flush()
        iid = inst.id
    return {"iid": iid}


def _analyze(iid):
    from mi.ai.chief import analyze_instrument

    with session_scope() as s:
        return analyze_instrument(s, iid).id


def test_analyses_list_detail_with_resolved_evidence(client, data):
    aid = _analyze(data["iid"])
    r = client.get("/v1/analyses", params={"component": "chief", "instrument_id": data["iid"]})
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 1 and body["items"][0]["id"] == aid and body["items"][0]["mode"] == "regelbasiert"
    r = client.get(f"/v1/analyses/{aid}")
    assert r.status_code == 200
    a = r.json()
    for key in ("thesis", "facts", "evidence", "assumptions", "scenarios", "risks", "invalidation", "conflicts",
                "missing_data", "confidence", "coverage", "model_version", "prompt_version", "components"):
        assert key in a
    ev_ids = {e["id"] for e in a["evidence"]}
    assert all(set(f["evidence_ids"]) <= ev_ids for f in a["facts"])
    news_ev = [e for e in a["evidence"] if e["kind"] == "news"]
    assert news_ev and all(e["credibility_label"] in {"hoch", "niedrig"} for e in news_ev)
    assert all(e["source"] and e["as_of"] for e in news_ev)
    # Quellenkonflikt seriös vs. Video sichtbar, Video nur Meinung
    assert any(c.get("type") == "quellen" for c in a["conflicts"])
    assert any(f["kind"] == "meinung" and "CrashTV" in f["text"] for f in a["facts"])
    # Komponentenliste und Filter
    r = client.get("/v1/analyses", params={"instrument_id": data["iid"], "mode": "regelbasiert", "limit": 3})
    assert r.status_code == 200 and len(r.json()["items"]) == 3 and r.json()["next_cursor"]
    assert client.get("/v1/analyses", params={"component": "unsinn"}).status_code == 422
    assert client.get("/v1/analyses/999999").status_code == 404


def test_market_status_quality(client, data):
    from mi.ai.chief import analyze_market

    with session_scope() as s:
        analyze_market(s)
    m = client.get("/v1/analyses/market").json()
    assert m["analysis"]["scope"] == "market" and m["llm"]["available"] is False
    st = client.get("/v1/analyses/status").json()
    assert st["reason"] == "nicht_konfiguriert" and st["model"] == "claude-opus-5-5"
    assert "sk-" not in json.dumps(st)
    q = client.get("/v1/analyses/quality").json()
    assert q["analyses"]["total"] >= 1 and "block_rate" in q["analyses"] and "by_task" in q["calls"]


def test_run_enqueues_job(client, data):
    from mi.db import session_scope as ss
    from mi.models import Job

    r = client.post("/v1/analyses/run", json={"component": "chief", "instrument_id": data["iid"]})
    assert r.status_code == 202 and r.json()["job_id"]
    with ss() as s:
        job = s.get(Job, r.json()["job_id"])
        assert job.name == "ai.analyze_instrument" and job.payload == {"instrument_id": data["iid"]}
    r = client.post("/v1/analyses/run", json={"component": "technical", "instrument_id": data["iid"]})
    assert r.status_code == 202
    assert client.post("/v1/analyses/run", json={"component": "technical"}).status_code == 422
    assert client.post("/v1/analyses/run", json={"component": "orders"}).status_code == 422
    assert client.post("/v1/analyses/run", json={"component": "chief", "instrument_id": 424242}).status_code == 404


def test_requires_login(anon):
    assert anon.get("/v1/analyses").status_code == 401
    assert anon.get("/v1/assistant/threads").status_code == 401


def test_assistant_threads_crud_and_not_configured(client, data):
    st = client.get("/v1/assistant/status").json()
    assert st["available"] is False and st["explanation"] and st["read_only"] is True
    t = client.post("/v1/assistant/threads", json={}).json()
    assert t["title"] == "Neue Unterhaltung"
    r = client.post(f"/v1/assistant/threads/{t['id']}/messages", params={"stream": "false"},
                    json={"content": "Wie steht SAP?"})
    assert r.status_code == 200
    msg = r.json()["message"]
    assert msg["status"] == "nicht_konfiguriert" and "API-Schlüssel" in msg["content"]
    detail = client.get(f"/v1/assistant/threads/{t['id']}").json()
    assert [m["role"] for m in detail["messages"]] == ["user", "assistant"]
    assert detail["title"] == "Wie steht SAP?"
    assert client.patch(f"/v1/assistant/threads/{t['id']}", json={"title": "SAP"}).json()["title"] == "SAP"
    assert client.get("/v1/assistant/threads").json()["items"][0]["message_count"] == 2
    assert client.delete(f"/v1/assistant/threads/{t['id']}").status_code == 204
    assert client.get(f"/v1/assistant/threads/{t['id']}").status_code == 404


def test_assistant_sse_with_tool_loop(client, data, monkeypatch):
    install(monkeypatch, FakeClient([
        tool_use_response([("get_news", {"instrument": "SAP.DE"})]),
        text_response("Seriöse Meldung: Prognose angehoben [Q1]. Ein Video meint das Gegenteil [Q2] – nur Meinung."),
    ]))
    t = client.post("/v1/assistant/threads", json={"title": "Test"}).json()
    events = []
    with client.stream("POST", f"/v1/assistant/threads/{t['id']}/messages", json={"content": "News zu SAP?"}) as r:
        assert r.status_code == 200 and r.headers["content-type"].startswith("text/event-stream")
        raw = "".join(r.iter_text())
    for block in raw.strip().split("\n\n"):
        lines = dict(line.split(": ", 1) for line in block.splitlines() if not line.startswith(":"))
        if "event" in lines:
            events.append((lines["event"], json.loads(lines["data"])))
    names = [e for e, _ in events]
    assert names[0] == "status" and names[-1] == "done" and "tool" in names and "message" in names
    final = next(d for e, d in events if e == "message")
    assert final["status"] == "ok" and final["tool_calls"][0]["name"] == "get_news"
    labels = {s.get("credibility_label") for s in final["sources"]}
    assert {"hoch", "niedrig"} <= labels


def test_foreign_thread_not_accessible(client, data):
    from mi.ai import assistant as A
    from mi.testing import make_owner

    with session_scope() as s:
        other = make_owner(s, username="andere")
        tid = A.create_thread(s, other.id).id
    assert client.get(f"/v1/assistant/threads/{tid}").status_code == 404
    r = client.post(f"/v1/assistant/threads/{tid}/messages", params={"stream": "false"}, json={"content": "x"})
    assert r.status_code == 404
