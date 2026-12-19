from datetime import datetime, timedelta

from mi import jobs as mjobs
from mi.db import session_scope
from mi.models import Job
from mi.models_ops import ScheduleState
from mi_worker.scheduler import Scheduler
from sqlalchemy import func, select


def _count(name=None):
    with session_scope() as s:
        q = select(func.count()).select_from(Job)
        if name:
            q = q.where(Job.name == name)
        return s.scalar(q)


def test_exactly_one_job_per_slot_even_with_two_schedulers(engine, registry_sandbox):
    mjobs.job("t.every", schedule=mjobs.Every(seconds=60))(lambda ctx, p: {})
    now = datetime(2026, 12, 16, 10, 0, 30)
    a, b = Scheduler(), Scheduler()
    a.tick(now)
    b.tick(now)
    a.tick(now + timedelta(seconds=10))
    assert _count("t.every") == 1
    a.tick(now + timedelta(seconds=60))
    assert _count("t.every") == 2
    with session_scope() as s:
        keys = sorted(s.scalars(select(Job.idem_key)))
    assert keys == ["t.every@2026-12-16T10:00:00", "t.every@2026-12-16T10:01:00"]


def test_interval_from_settings_and_disable(engine, registry_sandbox):
    from mi import settings_store

    mjobs.job("t.setting", schedule=mjobs.Every(seconds=60, setting="t_setting"))(lambda ctx, p: {})
    settings_store.put("intervals", {**settings_store.get("intervals"), "t_setting": 0})
    Scheduler().tick(datetime(2026, 12, 16, 10, 0))
    assert _count("t.setting") == 0
    settings_store.put("intervals", {**settings_store.get("intervals"), "t_setting": 3600})
    Scheduler().tick(datetime(2026, 12, 16, 10, 30))
    with session_scope() as s:
        assert s.scalar(select(Job.idem_key).where(Job.name == "t.setting")) == "t.setting@2026-12-16T10:00:00"


def test_cron_catch_up_only_once_after_outage(engine, registry_sandbox):
    mjobs.job("t.cron", schedule=mjobs.Cron("0 * * * *", tz="UTC"))(lambda ctx, p: {})
    with session_scope() as s:
        s.add(ScheduleState(name="t.cron", last_slot=datetime(2026, 12, 16, 5, 0)))
    now = datetime(2026, 12, 16, 10, 20)  # fünf Fälligkeiten versäumt
    Scheduler().tick(now)
    Scheduler().tick(now + timedelta(minutes=5))
    assert _count("t.cron") == 1
    with session_scope() as s:
        assert s.scalar(select(Job.idem_key)) == "t.cron@2026-12-16T10:00:00"
        st = s.get(ScheduleState, "t.cron")
        assert st.next_run_at == datetime(2026, 12, 16, 11, 0)


def test_cron_timezone_berlin(engine, registry_sandbox):
    mjobs.job("t.morning", schedule=mjobs.Cron("30 7 * * 1-5", tz="Europe/Berlin"))(lambda ctx, p: {})
    Scheduler().tick(datetime(2026, 12, 16, 7, 0))  # 08:00 MEZ -> 06:30 UTC war fällig
    with session_scope() as s:
        assert s.scalar(select(Job.idem_key)) == "t.morning@2026-12-16T06:30:00"


def test_market_hours_skip_without_catch_up(engine, registry_sandbox):
    mjobs.job("t.market", schedule=mjobs.Every(seconds=300), market_hours=["XETR"])(lambda ctx, p: {})
    saturday = datetime(2026, 12, 19, 12, 0)
    Scheduler().tick(saturday)
    assert _count("t.market") == 0
    with session_scope() as s:
        assert s.get(ScheduleState, "t.market").last_skip_reason == "markt_geschlossen"
    Scheduler().tick(datetime(2026, 12, 21, 10, 2))  # Montag, XETRA offen
    assert _count("t.market") == 1


def test_paused_schedule(engine, registry_sandbox):
    mjobs.job("t.paused", schedule=mjobs.Every(seconds=60))(lambda ctx, p: {})
    with session_scope() as s:
        s.add(ScheduleState(name="t.paused", paused=True))
    Scheduler().tick(datetime(2026, 12, 16, 10, 0))
    assert _count("t.paused") == 0
