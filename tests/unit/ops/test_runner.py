import threading
import time
from datetime import datetime, timedelta

import pytest
from mi import jobs as mjobs
from mi.db import session_scope
from mi.models import Alert, AppSetting, Job, utcnow
from mi_worker.runner import Worker
from sqlalchemy import func, select


@pytest.fixture()
def no_backoff(monkeypatch):
    monkeypatch.setattr(mjobs, "backoff_seconds", lambda attempt, **kw: 3600.0)


def _job(name):
    with session_scope() as s:
        return s.scalar(select(Job).where(Job.name == name))


def _enqueue(name, payload=None, key=None, max_attempts=None):
    with session_scope() as s:
        return mjobs.enqueue(s, name, payload or {}, idem_key=key or f"{name}@test", max_attempts=max_attempts).id


def test_success_commits_work_and_status_atomically(engine, registry_sandbox):
    @mjobs.job("t.ok")
    def ok(ctx, payload):
        ctx.db.add(AppSetting(key="ops-test", value={"v": payload["v"]}))
        ctx.heartbeat()
        return {"written": 1}

    _enqueue("t.ok", {"v": 7})
    res = Worker(run_scheduler=False).run_once()
    assert res["outcomes"] == {"done": 1}
    j = _job("t.ok")
    assert j.status == "done" and j.result == {"written": 1} and j.attempts == 1 and j.duration_ms is not None
    with session_scope() as s:
        assert s.get(AppSetting, "ops-test").value == {"v": 7}


def test_failure_rolls_back_and_retries_with_backoff(engine, registry_sandbox, no_backoff):
    calls = {"n": 0}

    @mjobs.job("t.flaky", max_attempts=3)
    def flaky(ctx, payload):
        calls["n"] += 1
        ctx.db.add(AppSetting(key=f"half-{calls['n']}", value=1))
        if calls["n"] == 1:
            raise RuntimeError("vorübergehend api_key=GEHEIM123456")
        return {}

    _enqueue("t.flaky")
    w = Worker(run_scheduler=False)
    assert w.run_once()["outcomes"] == {"retry": 1}
    j = _job("t.flaky")
    assert j.status == "queued" and j.attempts == 1 and j.run_after > utcnow() + timedelta(minutes=30)
    assert "GEHEIM123456" not in j.last_error and "***" in j.last_error
    with session_scope() as s:
        assert s.get(AppSetting, "half-1") is None  # halbe Ergebnisse verworfen
        s.get(Job, j.id).run_after = utcnow() - timedelta(seconds=1)
    assert w.run_once()["outcomes"] == {"done": 1}
    assert _job("t.flaky").attempts == 2


def test_dead_letter_after_max_attempts_raises_system_alert(engine, registry_sandbox, no_backoff):
    @mjobs.job("t.broken", max_attempts=2)
    def broken(ctx, payload):
        raise ValueError("kaputt")

    jid = _enqueue("t.broken", max_attempts=2)
    w = Worker(run_scheduler=False)
    w.run_once()
    with session_scope() as s:
        s.get(Job, jid).run_after = utcnow() - timedelta(seconds=1)
    assert w.run_once()["outcomes"] == {"dead": 1}
    assert _job("t.broken").status == "dead"
    with session_scope() as s:
        a = s.scalar(select(Alert).where(Alert.kind == "job_dead_letter"))
        assert a.category == "system" and "t.broken" in a.title


def test_non_retryable_provider_error_goes_to_dead_letter(engine, registry_sandbox):
    from mi.providers.base import ProviderError

    @mjobs.job("t.auth", max_attempts=5)
    def auth(ctx, payload):
        raise ProviderError("finnhub", "Zugriff verweigert", status=401, retryable=False)

    _enqueue("t.auth")
    assert Worker(run_scheduler=False).run_once()["outcomes"] == {"dead": 1}


def test_not_configured_is_not_an_error(engine, registry_sandbox):
    from mi.providers.base import NotConfigured

    @mjobs.job("t.nokey")
    def nokey(ctx, payload):
        raise NotConfigured("finnhub", "FINNHUB_API_KEY")

    _enqueue("t.nokey")
    Worker(run_scheduler=False).run_once()
    j = _job("t.nokey")
    assert j.status == "done" and j.result["status"] == "nicht_konfiguriert"


def test_orphaned_running_job_is_requeued(engine, registry_sandbox):
    mjobs.job("t.orphan")(lambda ctx, p: {"ok": True})
    jid = _enqueue("t.orphan")
    old = utcnow() - timedelta(minutes=10)
    with session_scope() as s:
        j = s.get(Job, jid)
        j.status, j.locked_by, j.heartbeat_at, j.attempts = "running", "toter-worker:1:abc", old, 1
    w = Worker(run_scheduler=False)
    assert w.recover_orphans() == 1
    j = _job("t.orphan")
    assert j.status == "queued" and "Verwaist" in j.last_error
    assert w.run_once()["outcomes"] == {"done": 1}


def test_restart_keeps_confirmed_jobs_and_finishes_interrupted_once(engine, registry_sandbox):
    """Worker A bestätigt einen Job, wird dann mitten in einem zweiten 'getötet'; Worker B übernimmt."""
    runs = []

    @mjobs.job("t.work")
    def work(ctx, payload):
        runs.append(payload["n"])
        ctx.db.add(AppSetting(key=f"work-{payload['n']}", value=payload["n"]))
        return {}

    _enqueue("t.work", {"n": 1}, key="w1")
    _enqueue("t.work", {"n": 2}, key="w2")
    a = Worker(run_scheduler=False, worker_id="a:1:x")
    c1 = a.claim("default", 1)[0]
    a.execute(c1)  # bestätigt
    a.claim("default", 1)  # zweiter Job geclaimt, Prozess stirbt vor Ausführung
    with session_scope() as s:
        s.execute(Job.__table__.update().where(Job.status == "running").values(heartbeat_at=utcnow() - timedelta(minutes=5)))
    b = Worker(run_scheduler=False, worker_id="b:1:y")
    assert b.recover_orphans() == 1
    b.run_once()
    with session_scope() as s:
        assert sorted(s.scalars(select(Job.status))) == ["done", "done"]
        assert s.get(AppSetting, "work-1").value == 1 and s.get(AppSetting, "work-2").value == 2
    assert sorted(runs) == [1, 2]


def test_graceful_release_returns_attempt(engine, registry_sandbox):
    mjobs.job("t.rel")(lambda ctx, p: {})
    _enqueue("t.rel")
    w = Worker(run_scheduler=False)
    c = w.claim("default", 1)[0]
    from mi_worker.runner import Running

    w._running[c.id] = Running(c, None, None, time.monotonic(), 60)
    assert w.release_own() == 1
    j = _job("t.rel")
    assert j.status == "queued" and j.attempts == 0


def test_soft_timeout_discards_late_result(engine, registry_sandbox, no_backoff):
    gate = threading.Event()

    @mjobs.job("t.slow", timeout=1)
    def slow(ctx, payload):
        gate.wait(5)
        ctx.db.add(AppSetting(key="slow-result", value=1))
        return {"late": True}

    _enqueue("t.slow")
    w = Worker(run_scheduler=False)
    c = w.claim("default", 1)[0]
    from mi_worker.runner import Running

    holder = {}
    w._running[c.id] = Running(c, None, None, time.monotonic() - 5, 1)
    t = threading.Thread(target=lambda: holder.setdefault("res", w.execute(c, holder)))
    t.start()
    for _ in range(50):
        if holder.get("ctx") is not None:
            break
        time.sleep(0.05)
    w._running[c.id].ctx = holder["ctx"]
    assert w.check_timeouts() == 1
    gate.set()
    t.join(5)
    assert holder["res"] == "timeout"
    j = _job("t.slow")
    assert j.status == "queued" and "Zeitüberschreitung" in j.last_error
    with session_scope() as s:
        assert s.get(AppSetting, "slow-result") is None


def test_open_circuit_defers_without_consuming_attempt(engine, registry_sandbox, fresh_breakers):
    called = []
    mjobs.job("t.prov", provider="testprov")(lambda ctx, p: called.append(1) or {})
    cb = fresh_breakers.breaker("testprov")
    for _ in range(5):
        cb.failure("HTTP 503")
    _enqueue("t.prov")
    assert Worker(run_scheduler=False).run_once()["outcomes"] == {"deferred": 1}
    j = _job("t.prov")
    assert j.status == "queued" and j.attempts == 0 and j.run_after > utcnow() and not called


def test_circuit_open_raised_inside_job_defers(engine, registry_sandbox, fresh_breakers):
    from mi.providers.base import CircuitOpen

    def fn(ctx, p):
        raise CircuitOpen("testprov2")

    mjobs.job("t.co", provider="testprov2")(fn)
    _enqueue("t.co")
    assert Worker(run_scheduler=False).run_once()["outcomes"] == {"deferred": 1}
    j = _job("t.co")
    assert j.status == "queued" and j.attempts == 0 and "Circuit" in j.last_error


def test_worker_does_not_double_count_breaker(engine, registry_sandbox, fresh_breakers):
    from mi.providers.base import ProviderError

    def fn(ctx, p):
        raise ProviderError("testprov3", "HTTP 503", retryable=True)

    mjobs.job("t.fail", provider="testprov3", max_attempts=5)(fn)
    _enqueue("t.fail")
    Worker(run_scheduler=False).run_once()
    # Nur der Adapter (with_retries) meldet Fehler an den Breaker – der Worker nicht zusätzlich.
    assert fresh_breakers.breaker("testprov3").snapshot()["failures"] == 0
    assert _job("t.fail").status == "queued"


def test_budget_hard_limit_skips_cost_jobs(engine, registry_sandbox):
    from mi.platform import budget

    called = []
    mjobs.job("t.llm", cost_category="ki")(lambda ctx, p: called.append(1) or {})
    with session_scope() as s:
        budget.record(s, "anthropic", 10_000.0)
    _enqueue("t.llm")
    Worker(run_scheduler=False).run_once()
    j = _job("t.llm")
    assert j.status == "done" and j.result["skipped"] == "budget" and not called


def test_scheduler_and_runner_end_to_end(engine, registry_sandbox):
    mjobs.job("t.tick", schedule=mjobs.Every(seconds=60))(lambda ctx, p: {"ok": 1})
    w = Worker()
    now = datetime(2026, 12, 16, 10, 0, 5)
    res = w.run_once(now=now)
    assert len(res["enqueued"]) == 1 and res["outcomes"] == {"done": 1}
    assert w.run_once(now=now + timedelta(seconds=20))["outcomes"] == {}
    with session_scope() as s:
        assert s.scalar(select(func.count()).select_from(Job)) == 1


def test_heartbeat_row(engine, registry_sandbox):
    from mi.models_ops import WorkerHeartbeat

    w = Worker(run_scheduler=False, worker_id="hb:1:z")
    w.beat()
    with session_scope() as s:
        hb = s.get(WorkerHeartbeat, "hb:1:z")
        assert hb is not None and hb.stopped_at is None


def test_job_log_reserved_fields_do_not_crash(caplog):
    """Regression: `ctx.log(..., created=...)` überschrieb LogRecord.created → KeyError, Berichtsjobs endeten tot."""
    import logging

    from mi_worker.runner import safe_log_fields

    assert safe_log_fields({"created": 1, "name": "x", "kind": "morgen"}) == {
        "feld_created": 1, "feld_name": "x", "kind": "morgen"}
    with caplog.at_level(logging.INFO, logger="mi_worker"):
        logging.getLogger("mi_worker").info("bericht", extra=safe_log_fields({"created": True}))
    assert any(getattr(r, "feld_created", None) is True for r in caplog.records)
