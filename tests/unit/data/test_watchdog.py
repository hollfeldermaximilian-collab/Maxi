"""Veraltet-Wächter mit eingefrorener Uhr (Xetra-Zeiten im Winter: 08:00–16:30 UTC)."""
from datetime import datetime, timedelta

from mi import bus
from mi.data import watchdog
from mi.models import Alert, Bar, StreamEvent
from mi.testing import make_instrument, make_quote

WED = datetime(2026, 12, 16)


def _xetra(db, event_time, delay=0, ticker="SAP.DE"):
    inst = make_instrument(db, ticker, mic="XETR")
    make_quote(db, inst, 100.0, 99.0, event_time=event_time, delay_minutes=delay, provider="twelvedata",
               license="commercial")
    return inst


def _group(state, g="XETR"):
    return next(x for x in state["groups"] if x["group"] == g)


def test_no_sources_means_keine_daten(db):
    st = watchdog.evaluate(db, WED.replace(hour=10))
    assert st["status"] == "keine_daten" and st["groups"] == []


def test_open_market_fresh_vs_stale(db):
    _xetra(db, WED.replace(hour=10, minute=25))
    assert watchdog.evaluate(db, WED.replace(hour=10, minute=30))["status"] == "ok"
    st = watchdog.evaluate(db, WED.replace(hour=10, minute=36))  # 11 min alt > 10 min Schwelle
    g = _group(st)
    assert st["status"] == "gestoert" and g["status"] == "veraltet" and g["stale"] == ["SAP.DE"]
    assert g["market"] == "open" and g["age_seconds"] == 11 * 60


def test_delay_entitlement_extends_threshold(db):
    _xetra(db, WED.replace(hour=10, minute=0), delay=15)
    assert watchdog.evaluate(db, WED.replace(hour=10, minute=24))["status"] == "ok"  # 15 + 10 min
    assert watchdog.evaluate(db, WED.replace(hour=10, minute=26))["status"] == "gestoert"


def test_warmup_after_open_is_not_stale(db):
    _xetra(db, datetime(2026, 12, 15, 16, 29))  # Schlusskurs Vortag
    assert watchdog.evaluate(db, WED.replace(hour=8, minute=5))["status"] == "ok"
    assert watchdog.evaluate(db, WED.replace(hour=8, minute=11))["status"] == "gestoert"


def test_closed_market_requires_close_then_daily_bar(db):
    inst = _xetra(db, datetime(2026, 12, 15, 16, 29))  # Kurs vom Vortag – heutiger Schluss fehlt
    assert watchdog.evaluate(db, WED.replace(hour=18))["status"] == "ok"  # < 3 h nach Schluss
    g = _group(watchdog.evaluate(db, WED.replace(hour=21)))
    assert g["status"] == "schluss_fehlt" and g["market"] == "closed"
    make_quote(db, inst, 101.0, 99.0, event_time=WED.replace(hour=16, minute=29), provider="twelvedata",
               license="commercial")
    assert watchdog.evaluate(db, WED.replace(hour=21))["status"] == "ok"
    db.add(Bar(instrument_id=inst.id, interval="1d", ts=datetime(2026, 12, 15), close=99.0, provider="twelvedata"))
    db.flush()
    g = _group(watchdog.evaluate(db, WED.replace(hour=23)))
    assert g["status"] == "kerzen_fehlen" and g["latest_daily_bar"] == "2026-12-15"
    db.add(Bar(instrument_id=inst.id, interval="1d", ts=WED, close=101.0, provider="twelvedata"))
    db.flush()
    assert watchdog.evaluate(db, WED.replace(hour=23))["status"] == "ok"


def test_weekend_uses_friday_close(db):
    _xetra(db, datetime(2026, 12, 18, 16, 29))  # Freitag
    assert watchdog.evaluate(db, datetime(2026, 12, 19, 12, 0))["status"] == "ok"  # Samstag


def test_crypto_always_open(db):
    btc = make_instrument(db, "BTC-USD", asset_class="crypto", mic=None, currency="USD")
    make_quote(db, btc, 1.0, 1.0, event_time=datetime(2026, 12, 19, 11, 0), provider="coingecko", license="free")
    assert _group(watchdog.evaluate(db, datetime(2026, 12, 19, 11, 5)), "CRYPTO")["status"] == "ok"
    assert _group(watchdog.evaluate(db, datetime(2026, 12, 19, 11, 30)), "CRYPTO")["status"] == "veraltet"


def test_run_stores_publishes_on_change_and_alerts_once(db):
    _xetra(db, WED.replace(hour=10, minute=0))
    seq0 = bus.latest_seq(db)
    st = watchdog.run(db, WED.replace(hour=10, minute=30))
    assert st["changed"] and st["status"] == "gestoert"
    evs = db.query(StreamEvent).filter(StreamEvent.seq > seq0, StreamEvent.channel == "system").all()
    assert len(evs) == 1 and evs[0].payload["audience"] == "public" and evs[0].payload["type"] == "daten_status"
    assert evs[0].payload["affected"] == ["Xetra"] and "stale" not in str(evs[0].payload["groups"])
    alerts = db.query(Alert).all()
    assert len(alerts) == 1 and alerts[0].category == "daten" and alerts[0].user_id is None
    # unverändert → kein neues Ereignis, kein neuer Alarm
    st2 = watchdog.run(db, WED.replace(hour=10, minute=31))
    assert not st2["changed"] and db.query(Alert).count() == 1
    assert db.query(StreamEvent).filter(StreamEvent.seq > seq0, StreamEvent.channel == "system").count() == 1


def test_public_view_detects_stopped_watcher(db):
    _xetra(db, WED.replace(hour=10, minute=25))
    watchdog.run(db, WED.replace(hour=10, minute=30))
    assert watchdog.public_status(db, WED.replace(hour=10, minute=33))["status"] == "ok"
    pv = watchdog.public_status(db, WED.replace(hour=10, minute=30) + timedelta(minutes=6))
    assert pv["status"] == "waechter_aus" and pv["message"]
    assert watchdog.public_view(None)["status"] == "unbekannt"
