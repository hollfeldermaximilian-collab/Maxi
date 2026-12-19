"""Queue-Tests gegen echtes PostgreSQL (FOR UPDATE SKIP LOCKED).

Laufen nur mit MI_TEST_PG_URL (z. B. in der CI mit Postgres-Service):
    MI_TEST_PG_URL=postgresql+psycopg://mi@127.0.0.1:5432/mi_test pytest tests/integration/ops
"""
import os
import threading

import pytest
from mi import jobs as mjobs
from sqlalchemy import select, text

PG = os.environ.get("MI_TEST_PG_URL")
pytestmark = pytest.mark.skipif(not PG, reason="MI_TEST_PG_URL nicht gesetzt")


@pytest.fixture()
def pg():
    from mi import db as mdb
    from mi import settings_store

    eng = mdb.configure(PG)
    import mi.models_all  # noqa: F401

    with eng.begin() as c:
        c.execute(text("DROP TABLE IF EXISTS alembic_version"))
    mdb.Base.metadata.drop_all(eng)
    mdb.Base.metadata.create_all(eng)
    settings_store.clear_cache()
    saved = dict(mjobs.REGISTRY)
    mjobs.REGISTRY.clear()
    yield eng
    mjobs.REGISTRY.clear()
    mjobs.REGISTRY.update(saved)
    mdb.Base.metadata.drop_all(eng)
    settings_store.clear_cache()
    eng.dispose()


def test_concurrent_claims_never_overlap(pg):
    from mi.db import session_scope
    from mi.models import Job
    from mi_worker.runner import Worker

    mjobs.job("pg.t")(lambda ctx, p: {})
    with session_scope() as s:
        for i in range(60):
            mjobs.enqueue(s, "pg.t", {"i": i}, idem_key=f"pg.t@{i}")
    claimed: list[int] = []
    lock = threading.Lock()

    def grab(wid):
        w = Worker(run_scheduler=False, worker_id=wid)
        while True:
            got = w.claim("default", 3)
            if not got:
                return
            with lock:
                claimed.extend(c.id for c in got)

    threads = [threading.Thread(target=grab, args=(f"w{i}:1:x",)) for i in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert len(claimed) == 60 and len(set(claimed)) == 60
    with session_scope() as s:
        assert set(s.scalars(select(Job.status))) == {"running"}


def test_run_once_on_postgres(pg):
    from mi.db import session_scope
    from mi.models import Job
    from mi_worker.runner import Worker

    mjobs.job("pg.ok")(lambda ctx, p: {"ok": True})
    with session_scope() as s:
        mjobs.enqueue(s, "pg.ok", {}, idem_key="pg.ok@1")
    assert Worker(run_scheduler=False).run_once()["outcomes"] == {"done": 1}
    with session_scope() as s:
        assert s.scalar(select(Job.status)) == "done"
