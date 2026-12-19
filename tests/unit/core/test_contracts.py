from datetime import datetime, timedelta

from mi import bus
from mi.data import freshness, read
from mi.jobs import enqueue
from mi.testing import make_bars, make_instrument, make_quote


def test_create_all_and_read_helpers(db):
    inst = make_instrument(db, "SAP.DE")
    make_bars(db, inst, 50)
    make_quote(db, inst, 101.0, 100.0)
    df = read.bars(db, inst.id)
    assert len(df) == 50 and list(df.columns)[:4] == ["open", "high", "low", "close"]
    q = read.quotes(db, [inst.id])[inst.id]
    assert q["freshness"]["status"] == "demo" and round(q["change_pct"], 6) == 1.0
    assert read.instrument(db, "sap.de").id == inst.id


def test_bus_sequence(db):
    a = bus.publish(db, "quotes", {"x": 1})
    b = bus.publish(db, "alerts", {"y": 2})
    assert b > a
    assert [e.seq for e in bus.since(db, a)] == [b]


def test_enqueue_idempotent(db):
    j1 = enqueue(db, "x.test", {"a": 1}, idem_key="k1")
    j2 = enqueue(db, "x.test", {"a": 1}, idem_key="k1")
    assert j1.id == j2.id


def test_freshness_rules():
    now = datetime(2026, 12, 16, 10, 0)  # Mittwoch, XETRA offen (09:00 UTC = 10:00 MEZ)
    assert freshness.assess(event_time=None, provider=None)["status"] == "keine_quelle"
    live = freshness.assess(event_time=now - timedelta(seconds=30), provider="x", license="licensed",
                            delay_minutes=0, mic="XETR", now=now)
    assert live["status"] == "live"
    stale = freshness.assess(event_time=now - timedelta(hours=3), provider="x", license="licensed",
                             delay_minutes=0, mic="XETR", now=now)
    assert stale["status"] == "veraltet"
    delayed = freshness.assess(event_time=now - timedelta(minutes=16), provider="x", license="licensed",
                               delay_minutes=15, mic="XETR", now=now)
    assert delayed["status"] == "verzoegert"
    sat = datetime(2026, 12, 19, 12, 0)
    closed = freshness.assess(event_time=datetime(2026, 12, 18, 16, 30), provider="x", license="licensed",
                              delay_minutes=0, mic="XETR", now=sat)
    assert closed["status"] == "schluss"


def test_auth_required(anon):
    r = anon.get("/v1/does-not-exist")
    assert r.status_code == 404 and "error" in r.json()
