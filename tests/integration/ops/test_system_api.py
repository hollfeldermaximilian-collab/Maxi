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
    """Ansehen über die API (nur lesend), Ändern ausschließlich über die Betriebs-CLI."""
    from mi.ops import actions
    from mi.ops.actions import ActionError

    mjobs.job("t.api", schedule=mjobs.Every(seconds=120))(lambda ctx, p: {})
    with session_scope() as s:
        jid = actions.run_job(s, "t.api", {"a": 1})["job_id"]
        with pytest.raises(ActionError):
            actions.run_job(s, "gibt.es.nicht")
    with session_scope() as s:
        s.get(Job, jid).status = "dead"
    lst = client.get("/v1/system/jobs", params={"status": "dead"}).json()
    assert lst["total"] == 1 and lst["items"][0]["id"] == jid
    with session_scope() as s:
        assert actions.retry_job(s, jid)["status"] == "queued"
    with session_scope() as s, pytest.raises(ActionError):
        actions.retry_job(s, jid)
    sched = client.get("/v1/system/schedules").json()["items"]
    assert any(x["name"] == "t.api" and x["next_run_at"] for x in sched)
    with session_scope() as s:
        assert actions.set_schedule_paused(s, "t.api", True)["paused"] is True
    assert any(x["name"] == "t.api" and x["paused"] for x in client.get("/v1/system/schedules").json()["items"])
    with session_scope() as s:
        assert actions.set_schedule_paused(s, "t.api", False)["paused"] is False
    detail = client.get(f"/v1/system/jobs/{jid}").json()
    assert detail["payload"] == {"a": 1}


@pytest.mark.parametrize(("method", "path"), [
    ("post", "/v1/system/jobs/1/retry"),
    ("post", "/v1/system/jobs/run"),
    ("post", "/v1/system/schedules/t.api/pause"),
    ("post", "/v1/system/schedules/t.api/resume"),
    ("post", "/v1/system/circuits/x/reset"),
    ("put", "/v1/data/sources/yahoo_public"),
    ("post", "/v1/data/quarantine/1/resolve"),
    ("post", "/v1/data/instruments"),
])
def test_admin_mutations_removed(client, method, path):
    """Der Admin-Bereich ist nur lesend: ehemals ändernde Routen existieren nicht mehr (404/405)."""
    r = getattr(client, method)(path, json={})
    assert r.status_code in (404, 405)


def test_circuit_reset(client):
    from mi.ops import actions, circuit

    cb = circuit.breaker("api-test-prov")
    for _ in range(6):
        cb.failure("x")
    assert any(c["provider"] == "api-test-prov" and c["state"] == "open" for c in client.get("/v1/system/circuits").json()["items"])
    with session_scope() as s:
        assert actions.reset_circuit(s, "api-test-prov")["state"] == "closed"
    assert any(c["provider"] == "api-test-prov" and c["state"] == "closed" for c in client.get("/v1/system/circuits").json()["items"])
    circuit.reset_registry()
