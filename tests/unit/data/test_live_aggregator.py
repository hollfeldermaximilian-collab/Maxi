"""Live-Ticks → Kurs/Kerze/Ereignis mit eingefrorener Zeit (Xetra 08:00–16:30 UTC im Winter)."""
from datetime import datetime, timedelta

from mi import bus
from mi.data.live import InstMeta, LiveAggregator
from mi.models import Bar, Quote, StreamEvent
from mi.providers.streaming.base import Tick
from mi.testing import make_instrument, make_quote

D = datetime(2026, 12, 16)


def _setup(db, **quote):
    inst = make_instrument(db, "SAP.DE", mic="XETR")
    if quote:
        make_quote(db, inst, provider="twelvedata", license="commercial", **quote)
    agg = LiveAggregator("twelvedata", license="commercial", bar_write_seconds=10)
    agg.meta[inst.id] = InstMeta(asset_class="stock", cal_mic="XETR", currency="EUR", delay_minutes=0)
    agg.connected_since = D.replace(hour=7)
    return inst, agg


def _t(sec, price, **kw):
    return Tick(symbol="SAP", price=price, event_time=D.replace(hour=10, minute=30) + timedelta(seconds=sec), **kw)


def test_coalesces_ticks_one_event_per_flush_same_session(db):
    inst, agg = _setup(db, price=210.0, reference_close=205.0, event_time=D.replace(hour=10, minute=29))
    q = db.get(Quote, inst.id)
    q.open, q.day_high, q.day_low, q.volume = 206.0, 211.0, 204.0, 500.0
    db.flush()
    seq0 = bus.latest_seq(db)
    now = D.replace(hour=10, minute=30, second=1)
    for sec, p in ((0.1, 212.0), (0.5, 203.5), (0.9, 208.0)):
        assert agg.add(inst.id, _t(sec, p, day_volume=900.0, bid=207.9, ask=208.1), now)
    res = agg.flush(db, now)
    assert res["ok"] == 1
    q = db.get(Quote, inst.id)
    assert q.price == 208.0 and q.reference_close == 205.0 and q.open == 206.0
    assert q.day_high == 212.0 and q.day_low == 203.5 and q.volume == 900.0 and q.bid == 207.9
    assert abs(q.change - 3.0) < 1e-9 and abs(q.change_pct - (208 / 205 - 1) * 100) < 1e-9
    assert "live" in q.quality_flags
    evs = db.query(StreamEvent).filter(StreamEvent.seq > seq0, StreamEvent.channel == "quotes").all()
    assert len(evs) == 1 and evs[0].payload["price"] == 208.0  # höchstens ein Ereignis je Flush
    # Geld/Brief verschwindet, wenn der nächste Tick keine liefert (nie veraltet weitergereicht)
    agg.add(inst.id, _t(2, 209.0), now + timedelta(seconds=1))
    agg.flush(db, now + timedelta(seconds=2))
    q = db.get(Quote, inst.id)
    assert q.bid is None and q.ask is None and q.volume == 900.0 and q.day_high == 212.0


def test_new_session_uses_previous_daily_close_and_no_invented_range(db):
    inst, agg = _setup(db, price=199.0, reference_close=190.0, event_time=datetime(2026, 12, 15, 16, 29))
    db.add(Bar(instrument_id=inst.id, interval="1d", ts=datetime(2026, 12, 15), close=200.0, provider="twelvedata"))
    db.flush()
    now = D.replace(hour=10, minute=30, second=1)
    agg.add(inst.id, _t(0, 204.0), now)
    agg.flush(db, now)
    q = db.get(Quote, inst.id)
    assert q.reference_close == 200.0 and abs(q.change_pct - 2.0) < 1e-9
    # Sitzung läuft seit 08:00, ohne Intraday-Kerzen: Spanne unbekannt statt erfunden
    assert q.day_high is None and q.day_low is None and q.open is None
    assert "tagesspanne_unvollstaendig" in q.quality_flags


def test_new_session_range_from_intraday_bars(db):
    inst, agg = _setup(db, price=199.0, reference_close=190.0, event_time=datetime(2026, 12, 15, 16, 29))
    for m, (o, h, low) in enumerate([(201.0, 203.0, 200.5), (202.0, 206.0, 199.0)]):
        db.add(Bar(instrument_id=inst.id, interval="5m", ts=D.replace(hour=8, minute=5 * m), open=o, high=h,
                   low=low, close=o, provider="twelvedata"))
    db.flush()
    now = D.replace(hour=10, minute=30, second=1)
    agg.add(inst.id, _t(0, 207.0), now)
    agg.flush(db, now)
    q = db.get(Quote, inst.id)
    assert q.open == 201.0 and q.day_high == 207.0 and q.day_low == 199.0
    assert q.reference_close == 199.0  # letzter Kurs zum Sitzungsende (keine Tageskerze vorhanden)


def test_outside_trading_hours_and_future_ticks_dropped(db):
    inst, agg = _setup(db, price=199.0, event_time=datetime(2026, 12, 15, 16, 29))
    evening = D.replace(hour=19)
    assert not agg.add(inst.id, Tick(symbol="SAP", price=1.0, event_time=evening), evening)
    now = D.replace(hour=10)
    assert not agg.add(inst.id, Tick(symbol="SAP", price=1.0, event_time=now + timedelta(minutes=5)), now)
    assert not agg.add(999, _t(0, 1.0), now)
    assert agg.stats["ausserhalb_handelszeit"] == 1 and agg.stats["zukunft"] == 1
    assert agg.stats["unbekanntes_instrument"] == 1 and not agg.pending


def test_minor_unit_converted(db):
    inst = make_instrument(db, "VOD.L", mic="XLON", currency="GBP")
    agg = LiveAggregator("twelvedata", license="commercial")
    agg.meta[inst.id] = InstMeta(asset_class="stock", cal_mic="XLON", currency="GBP", delay_minutes=0)
    now = D.replace(hour=10, minute=30, second=1)
    agg.add(inst.id, Tick(symbol="VOD", price=71.82, currency="GBp", event_time=D.replace(hour=10, minute=30)), now)
    agg.flush(db, now)
    q = db.get(Quote, inst.id)
    assert abs(q.price - 0.7182) < 1e-9 and q.currency == "GBP" and "untereinheit_umgerechnet" in q.quality_flags


def test_minute_bars_forming_then_complete(db):
    inst, agg = _setup(db, price=205.0, reference_close=205.0, event_time=D.replace(hour=10, minute=29))
    base = D.replace(hour=10, minute=30)
    agg.add(inst.id, _t(1, 206.0, day_volume=1000.0), base + timedelta(seconds=1))
    agg.flush(db, base + timedelta(seconds=1))
    agg.add(inst.id, _t(20, 207.5, day_volume=1300.0), base + timedelta(seconds=20))
    agg.flush(db, base + timedelta(seconds=20))
    bar = db.get(Bar, (inst.id, "1m", base))
    assert bar is not None and not bar.complete and bar.high == 207.5 and "aus_ticks" in bar.quality_flags
    agg.add(inst.id, _t(45, 204.0, day_volume=1500.0), base + timedelta(seconds=45))
    agg.flush(db, base + timedelta(seconds=45))
    # nächste Minute: vorige Kerze wird abgeschlossen (Stream lief seit Minutenbeginn)
    agg.add(inst.id, _t(61, 205.0, day_volume=1600.0), base + timedelta(seconds=61))
    agg.flush(db, base + timedelta(seconds=61))
    db.expire_all()
    bar = db.get(Bar, (inst.id, "1m", base))
    assert bar.complete and (bar.open, bar.high, bar.low, bar.close) == (206.0, 207.5, 204.0, 204.0)
    nxt = db.get(Bar, (inst.id, "1m", base + timedelta(minutes=1)))
    assert nxt is not None and nxt.volume == 100.0 and not nxt.complete  # 1600 − 1500 aus dem Tagesvolumen
    # ohne weitere Ticks wird die Minute nach Ablauf abgeschlossen
    agg.flush(db, base + timedelta(minutes=2, seconds=6))
    db.expire_all()
    assert db.get(Bar, (inst.id, "1m", base + timedelta(minutes=1))).complete


def test_bar_not_complete_if_stream_started_mid_minute(db):
    inst, agg = _setup(db, price=205.0, reference_close=205.0, event_time=D.replace(hour=10, minute=29))
    agg.connected_since = D.replace(hour=10, minute=30, second=30)
    base = D.replace(hour=10, minute=30)
    agg.add(inst.id, _t(31, 206.0), base + timedelta(seconds=31))
    agg.flush(db, base + timedelta(seconds=31))
    agg.add(inst.id, _t(61, 206.5), base + timedelta(seconds=61))
    agg.flush(db, base + timedelta(seconds=61))
    db.expire_all()
    assert not db.get(Bar, (inst.id, "1m", base)).complete
