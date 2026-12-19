from datetime import timedelta

from mi.db import session_scope
from mi.models import utcnow
from mi.models_ops import CircuitState


def test_opens_after_threshold_and_recovers(fresh_breakers):
    cb = fresh_breakers.breaker("p1")
    for _ in range(4):
        cb.failure("HTTP 429")
        assert cb.allow()
    cb.failure("HTTP 429")
    assert cb.state == "open" and not cb.allow()
    # Abkühlzeit abgelaufen -> genau ein Probeaufruf
    cb._snap.next_attempt_at = utcnow() - timedelta(seconds=1)
    assert cb.allow() is True
    assert cb.allow() is False
    cb.success()
    assert cb.state == "closed" and cb.allow()


def test_half_open_failure_doubles_cooldown(fresh_breakers):
    cb = fresh_breakers.breaker("p2")
    for _ in range(5):
        cb.failure("x")
    first = (cb._snap.next_attempt_at - cb._snap.opened_at).total_seconds()
    cb._snap.next_attempt_at = utcnow() - timedelta(seconds=1)
    assert cb.allow()
    cb.failure("noch kaputt")
    second = (cb._snap.next_attempt_at - cb._snap.opened_at).total_seconds()
    assert cb.state == "open" and second == 2 * first


def test_state_is_persisted_and_shared(fresh_breakers):
    cb = fresh_breakers.breaker("p3")
    for _ in range(5):
        cb.failure("token=SEHRGEHEIM99 abgelehnt")
    assert fresh_breakers.flush_pending()
    with session_scope() as s:
        row = s.get(CircuitState, "p3")
        assert row.state == "open" and row.total_opens == 1
        assert "SEHRGEHEIM99" not in (row.last_error or "")
    fresh_breakers.reset_registry()  # "anderer Prozess"
    assert fresh_breakers.breaker("p3").state == "open"
    fresh_breakers.breaker("p3").reset()
    fresh_breakers.flush_pending()
    with session_scope() as s:
        assert s.get(CircuitState, "p3").state == "closed"
