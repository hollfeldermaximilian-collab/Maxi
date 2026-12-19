import pytest
from mi import jobs as mjobs
from mi.db import session_scope
from mi.models import Job


@pytest.fixture()
def registry_sandbox():
    saved = dict(mjobs.REGISTRY)
    yield mjobs.REGISTRY
    mjobs.REGISTRY.clear()
    mjobs.REGISTRY.update(saved)


def test_health_is_public_and_minimal(anon):
    r = anon.get("/v1/system/health")
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {"status", "db", "worker_heartbeat_age", "version", "time"}
    assert body["status"] == "degraded" and body["db"] == "ok"  # kein Worker läuft


def test_metrics_require_login(anon, client):
    assert anon.get("/v1/system/metrics").status_code == 401
    assert anon.get("/v1/system/metrics/prometheus").status_code == 401
    assert anon.get("/v1/system/jobs").status_code == 401
    r = client.get("/v1/system/metrics")
    assert r.status_code == 200 and {"data_age", "queue", "jobs", "budget", "workers", "circuits"} <= set(r.json())
    p = client.get("/v1/system/metrics/prometheus")
    assert p.status_code == 200 and "mi_jobs_dead" in p.text


def test_job_admin_flow(client, registry_sandbox):
    mjobs.job("t.api", schedule=mjobs.Every(seconds=120))(lambda ctx, p: {})
    r = client.post("/v1/system/jobs/run", json={"name": "t.api", "payload": {"a": 1}})
    assert r.status_code == 202
    jid = r.json()["job_id"]
    assert client.post("/v1/system/jobs/run", json={"name": "gibt.es.nicht"}).status_code == 404
    with session_scope() as s:
        s.get(Job, jid).status = "dead"
    lst = client.get("/v1/system/jobs", params={"status": "dead"}).json()
    assert lst["total"] == 1 and lst["items"][0]["id"] == jid
    assert client.post(f"/v1/system/jobs/{jid}/retry").json()["status"] == "queued"
    assert client.post(f"/v1/system/jobs/{jid}/retry").status_code == 409
    sched = client.get("/v1/system/schedules").json()["items"]
    assert any(x["name"] == "t.api" and x["next_run_at"] for x in sched)
    assert client.post("/v1/system/schedules/t.api/pause").json()["paused"] is True
    assert client.post("/v1/system/schedules/t.api/resume").json()["paused"] is False
    detail = client.get(f"/v1/system/jobs/{jid}").json()
    assert detail["payload"] == {"a": 1}


def test_csrf_required_for_admin_mutations(client):
    r = client.post("/v1/system/jobs/run", json={"name": "x"}, headers={"X-CSRF-Token": "falsch"})
    assert r.status_code == 403


def test_circuit_reset(client):
    from mi.ops import circuit

    cb = circuit.breaker("api-test-prov")
    for _ in range(6):
        cb.failure("x")
    assert any(c["provider"] == "api-test-prov" and c["state"] == "open" for c in client.get("/v1/system/circuits").json()["items"])
    assert client.post("/v1/system/circuits/api-test-prov/reset").json()["state"] == "closed"
    circuit.reset_registry()
