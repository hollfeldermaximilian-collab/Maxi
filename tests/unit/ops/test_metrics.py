from datetime import timedelta

from mi.db import session_scope
from mi.jobs import enqueue
from mi.models import utcnow
from mi.ops import metrics
from mi.testing import make_instrument, make_quote


def test_collect_and_prometheus(engine):
    with session_scope() as s:
        a = make_instrument(s, "AAA.DE")
        make_quote(s, a, 10.0, 9.5, event_time=utcnow() - timedelta(minutes=3), provider="finnhub", license="licensed")
        make_instrument(s, "BBB.DE")  # ohne Quelle
        j = enqueue(s, "x.lag", {}, idem_key="lag1")
        j.run_after = utcnow() - timedelta(seconds=120)
    with session_scope() as s:
        m = metrics.collect(s)
    assert m["data_age"]["instruments_without_source"] == 1
    assert m["data_age"]["by_asset_class"]["stock"]["max_age_seconds"] >= 170
    assert m["queue"]["by_queue"]["default"]["lag_seconds"] >= 119
    text = metrics.prometheus(m)
    assert 'mi_queue_lag_seconds{queue="default"}' in text
    assert "mi_instruments_without_source 1" in text
