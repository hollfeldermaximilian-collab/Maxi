"""Watchlists (verwaltete Regeln, automatische Analysen) und Frühwarnsystem."""
from __future__ import annotations

from datetime import timedelta

import pytest
from mi.alerts import early_warning, engine
from mi.alerts import watchlists as wls
from mi.models import Alert, AlertRule, Job, Quarantine, utcnow
from mi.testing import make_owner
from sqlalchemy import select


def _rules(db, wl):
    return {(r.params or {}).get("role"): r for r in db.scalars(select(AlertRule))
            if (r.params or {}).get("managed_by") == f"watchlist:{wl.id}"}


def test_watchlist_items_create_managed_rules(db, clock, ah):
    u = make_owner(db)
    inst = ah.instrument(db)
    ah.quote(db, inst, 100.0)
    wl = wls.create(db, u.id, "Kernwerte", options={"notify_news": True, "earnings_reminder_days": 3,
                                                     "priority": "hoch", "channels": ["email"]})
    item = wls.add_item(db, wl, inst.id, note="Langfristig", target_price=120)
    assert item.added_price == 100.0
    rules = _rules(db, wl)
    assert set(rules) == {"target", "news", "earnings"}
    t = rules["target"]
    assert t.kind == "price_cross" and t.direction == "above" and t.threshold == 120
    assert t.priority == "hoch" and t.channels == ["intern", "email"]
    assert wls.is_managed(t)

    # Ziel unter Kurs -> Richtung "below"; Notiz ändern lässt Richtung stabil
    wls.update_item(db, wl, item, target_price=90)
    assert _rules(db, wl)["target"].direction == "below"
    ah.quote(db, inst, 85.0)
    wls.update_item(db, wl, item, note="neu")
    assert _rules(db, wl)["target"].direction == "below"

    # Option ausschalten entfernt die Regel
    wls.update(db, wl, options={"notify_news": False})
    assert "news" not in _rules(db, wl)
    wls.remove_item(db, wl, item)
    assert _rules(db, wl) == {}


def test_watchlist_detail_with_quotes_and_freshness(db, clock, ah):
    u = make_owner(db)
    inst = ah.instrument(db)
    ah.quote(db, inst, 100.0, ref=98.0)
    wl = wls.create(db, u.id, "Liste")
    wls.add_item(db, wl, inst.id, target_price=110)
    ah.quote(db, inst, 104.0, ref=98.0)
    d = wls.detail(db, u.id, wl.id)
    it = d["items"][0]
    assert it["quote"]["price"] == 104.0
    assert it["quote"]["freshness"]["status"] == "schluss"
    assert it["since_added_pct"] == pytest.approx(4.0)
    assert it["to_target_pct"] == pytest.approx((110 / 104 - 1) * 100)
    with pytest.raises(wls.WatchlistError):
        wls.add_item(db, wl, inst.id)
    with pytest.raises(LookupError):
        wls.get_owned(db, u.id + 1, wl.id)


def test_target_alert_and_auto_analysis(db, clock, ah):
    u = make_owner(db)
    inst = ah.instrument(db)
    ah.quote(db, inst, 100.0)
    wl = wls.create(db, u.id, "Auto", options={"auto_analysis": True})
    wls.add_item(db, wl, inst.id, target_price=105)
    ah.quote(db, inst, 106.0)
    res = engine.evaluate_all(db, clock.now)
    assert res["alerts"] == 1
    job = db.scalar(select(Job).where(Job.name == "ai.analyze_instrument"))
    assert job is not None and job.payload == {"instrument_id": inst.id}
    assert wls.auto_analysis_targets(db) == [inst.id]


def test_delete_watchlist_removes_rules(db, clock, ah):
    u = make_owner(db)
    inst = ah.instrument(db)
    wl = wls.create(db, u.id, "Weg", options={"notify_news": True})
    wls.add_item(db, wl, inst.id)
    assert db.scalar(select(AlertRule)) is not None
    wls.delete(db, wl)
    assert db.scalar(select(AlertRule)) is None


# --------------------------------------------------------------------------- Frühwarnsystem
def test_index_drop_once_per_day_and_level(db, clock, ah):
    idx = ah.instrument(db, "^GDAXI", asset_class="index", name="DAX")
    ah.quote(db, idx, 9600.0, ref=10000.0)  # −4 %
    r = early_warning.run(db, clock.now)
    assert r["alerts"] == 1
    a = db.scalar(select(Alert).where(Alert.kind == "fw_indexeinbruch"))
    assert a.priority == "hoch" and a.category == "markt"
    assert early_warning.run(db, clock.advance(minutes=5))["alerts"] == 0
    ah.quote(db, idx, 9300.0, ref=10000.0)  # −7 % -> kritisch
    assert early_warning.run(db, clock.advance(minutes=5))["alerts"] == 1
    assert db.scalar(select(Alert).where(Alert.priority == "kritisch")) is not None


def test_early_warning_ignores_stale_or_demo_data(db, clock, ah):
    from mi.testing import make_quote

    idx = ah.instrument(db, "^STALE", asset_class="index")
    ah.quote(db, idx, 9000.0, ref=10000.0, age_minutes=60 * 72)
    idx2 = ah.instrument(db, "^DEMO", asset_class="index")
    make_quote(db, idx2, 9000.0, reference_close=10000.0)
    early_warning.run(db, clock.now)
    assert db.scalar(select(Alert).where(Alert.category == "markt")) is None
    # Veraltung wird als Datenalarm gemeldet – einmal je Übergang
    stale = list(db.scalars(select(Alert).where(Alert.kind == "daten_veraltet")))
    assert len(stale) == 1 and stale[0].category == "daten" and stale[0].instrument_id == idx.id
    early_warning.run(db, clock.advance(minutes=5))
    assert len(list(db.scalars(select(Alert).where(Alert.kind == "daten_veraltet")))) == 1


def test_breadth_volatility_yields(db, clock, ah):
    for i in range(25):
        s = ah.instrument(db, f"S{i}.DE")
        ah.quote(db, s, 90.0 if i < 22 else 101.0, ref=100.0)
    vix = ah.instrument(db, "^VIX", asset_class="volatility", name="VIX")
    ah.quote(db, vix, 36.0, ref=24.0)
    y = ah.instrument(db, "DE10Y", asset_class="rate", name="Bund 10J")
    ah.quote(db, y, 2.80, ref=2.60)
    early_warning.run(db, clock.now)
    kinds = {a.kind for a in db.scalars(select(Alert))}
    assert {"fw_marktbreite", "fw_volatilitaet", "fw_rendite"} <= kinds


def test_portfolio_position_move(db, clock, ah):
    from mi.models import Portfolio, Transaction

    u = make_owner(db)
    inst = ah.instrument(db)
    ah.quote(db, inst, 90.0, ref=100.0)
    p = Portfolio(user_id=u.id, name="Depot")
    db.add(p)
    db.flush()
    db.add(Transaction(portfolio_id=p.id, instrument_id=inst.id, kind="buy", quantity=10, price=80.0,
                       executed_at=utcnow() - timedelta(days=10)))
    db.flush()
    assert inst.id in early_warning.held_instruments(db)
    early_warning.run(db, clock.now)
    assert db.scalar(select(Alert).where(Alert.kind == "fw_position")) is not None


def test_system_events_dead_jobs_and_quarantine(db, clock, ah):
    early_warning.run(db, clock.now)  # Startpunkt Quarantäne
    db.add(Job(name="news.ingest", idem_key="x1", status="dead", attempts=5, last_error="Timeout"))
    db.add(Quarantine(kind="quote", provider="testquelle", reason="Sprung > 50 %"))
    db.flush()
    early_warning.run(db, clock.advance(minutes=5))
    dead = db.scalar(select(Alert).where(Alert.kind == "job_dead"))
    assert dead is not None and dead.category == "system"
    q = db.scalar(select(Alert).where(Alert.kind == "quarantaene"))
    assert q is not None and q.category == "daten"
    early_warning.run(db, clock.advance(minutes=5))
    assert len(list(db.scalars(select(Alert).where(Alert.kind.in_(["job_dead", "quarantaene"]))))) == 2


def test_early_warning_can_be_disabled(db, clock, ah):
    from mi import settings_store

    settings_store.put("early_warning", {"enabled": False})
    idx = ah.instrument(db, "^X", asset_class="index")
    ah.quote(db, idx, 5000.0, ref=10000.0)
    assert early_warning.run(db, clock.now) == {"enabled": False, "alerts": 0}


# --------------------------------------------------------------------------- Jobs
def test_jobs_registered_and_runnable(db, clock, ah):
    from types import SimpleNamespace

    from mi.alerts import jobs as ajobs
    from mi.jobs import REGISTRY

    for name in ("alerts.evaluate", "alerts.evaluate_instruments", "alerts.deliver", "alerts.early_warning",
                 "alerts.watchlist_analyses"):
        assert name in REGISTRY
    u = make_owner(db)
    inst = ah.instrument(db)
    ah.quote(db, inst, 100.0)
    wl = wls.create(db, u.id, "Auto", options={"auto_analysis": True})
    wls.add_item(db, wl, inst.id, target_price=99)  # Ziel unter Kurs -> Unterschreiten
    ah.quote(db, inst, 98.5)
    ctx = SimpleNamespace(db=db)
    assert ajobs.evaluate_instruments(ctx, {"instrument_ids": [inst.id]})["alerts"] == 1
    assert ajobs.evaluate_instruments(ctx, {})["rules"] == 0
    assert ajobs.evaluate(ctx, {})["alerts"] == 0  # unveränderte Lage
    assert ajobs.watchlist_analyses(ctx, {}) == {"enqueued": 1}
    assert ajobs.deliver(ctx, {})["fehler"] == 0
    assert "alerts" in ajobs.early_warning_job(ctx, {})
