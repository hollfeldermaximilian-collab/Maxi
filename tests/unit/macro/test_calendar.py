"""Kalender: Zeitzonen, Verspätungen, kein Überschreiben von Ist-Werten (F-MACRO)."""
from __future__ import annotations

from datetime import date, datetime

import pytest
from mi.macro import events


def _ev(db, **kw):
    base = dict(uid="t:1", kind="inflation", day=date(2026, 12, 10), title="US-Verbraucherpreise",
                provider="test", starts_at=datetime(2026, 12, 10, 13, 30), time_known=True, tz="America/New_York",
                country="US")
    return events.upsert_event(db, **(base | kw))


def test_view_converts_timezones(db):
    ev = _ev(db, now=datetime(2026, 12, 1))
    berlin = events.view(ev, "Europe/Berlin", now=datetime(2026, 12, 1))
    ny = events.view(ev, "America/New_York", now=datetime(2026, 12, 1))
    assert (berlin["local_date"], berlin["local_time"]) == ("2026-12-10", "14:30")
    assert (ny["local_date"], ny["local_time"]) == ("2026-12-10", "08:30")
    assert berlin["source_timezone"] == "America/New_York"


def test_query_filters_by_local_date(db):
    # 23:30 UTC am 18.12. ist in Berlin bereits der 19.12.
    events.upsert_event(db, uid="t:late-night", kind="earnings", day=date(2026, 12, 18), title="Nachbörslich",
                        provider="test", starts_at=datetime(2026, 12, 18, 23, 30), time_known=True,
                        now=datetime(2026, 12, 1))
    in_berlin = events.query(db, start=date(2026, 12, 19), end=date(2026, 12, 19), tz_name="Europe/Berlin")
    in_ny = events.query(db, start=date(2026, 12, 19), end=date(2026, 12, 19), tz_name="America/New_York")
    assert [e["title"] for e in in_berlin] == ["Nachbörslich"]
    assert in_berlin[0]["local_time"] == "00:30"
    assert in_ny == []


def test_actual_after_deadline_is_flagged_late(db):
    _ev(db, now=datetime(2026, 12, 1))
    ev = _ev(db, actual=2.9, now=datetime(2026, 12, 10, 18, 0))  # 4,5 h nach Termin, Schwelle 2 h
    assert ev.late is True
    assert "nach Termin" in ev.data["late_reason"]


def test_actual_in_time_is_not_late_and_not_overwritten(db):
    _ev(db, consensus=2.7, now=datetime(2026, 12, 1))
    ev = _ev(db, actual=2.8, now=datetime(2026, 12, 10, 14, 0))
    assert ev.late is False and ev.actual == 2.8
    ev = _ev(db, actual=3.5, now=datetime(2026, 12, 11))
    assert ev.actual == 2.8, "Ist-Wert darf nicht überschrieben werden"
    v = events.view(ev, "Europe/Berlin", now=datetime(2026, 12, 11))
    assert v["surprise"] == pytest.approx(0.1)


def test_first_seen_after_event_is_not_late(db):
    ev = _ev(db, actual=2.8, now=datetime(2026, 12, 12))
    assert ev.late is False
    assert ev.data.get("first_seen_after_event") is True


def test_pending_when_actual_missing_after_deadline(db):
    ev = _ev(db, now=datetime(2026, 12, 1))
    v = events.view(ev, "Europe/Berlin", now=datetime(2026, 12, 10, 20, 0))
    assert v["pending"] is True


def test_manual_event_requires_source(db):
    with pytest.raises(ValueError):
        events.add_manual(db, kind="central_bank", title="EZB-Ratssitzung", day=date(2027, 1, 28),
                          local_time="14:15", tz="Europe/Berlin", source_url="")
    ev = events.add_manual(db, kind="central_bank", title="EZB-Ratssitzung", day=date(2027, 1, 28),
                           local_time="14:15", tz="Europe/Berlin", source_url="https://example.org/termine")
    v = events.view(ev, "America/New_York")
    assert v["local_time"] == "08:15" and v["source_url"] == "https://example.org/termine"
