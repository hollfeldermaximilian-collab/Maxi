"""Regel-Engine (Kap. 13): Hysterese, Abkühlung, keine Wiederholung, Neustart, Datenfehler, Seriosität."""
from __future__ import annotations

from datetime import date, timedelta

import pytest
from mi.alerts import engine as eng
from mi.models import Alert, AlertRule, Event, News, Score, Signal, utcnow
from mi.testing import make_owner
from sqlalchemy import select


def _alerts(db, category=None):
    q = select(Alert).order_by(Alert.id)
    if category:
        q = q.where(Alert.category == category)
    return list(db.scalars(q))


def _eval(db, r, clock):
    return eng.evaluate_rule(db, r, clock.now)


# --------------------------------------------------------------------------- Kursschwelle / Hysterese
def test_price_cross_hysteresis_and_no_repeat(db, clock, ah):
    u = make_owner(db)
    inst = ah.instrument(db)
    ah.quote(db, inst, 95.0)
    r = ah.rule(db, u.id, inst, threshold=100, direction="above", hysteresis=2, cooldown_minutes=0)

    assert _eval(db, r, clock) is None  # unter Schwelle
    ah.quote(db, inst, 101.0)
    clock.advance(minutes=1)
    a = _eval(db, r, clock)
    assert a is not None and a.category == "markt" and a.kind == "price_cross"
    assert a.data["observation"]["value"] == 101.0
    assert a.data["observation"]["provider"] == "testquelle"
    assert a.data["rule"]["threshold"] == 100

    # unveränderte Lage: keine Wiederholung
    for _ in range(5):
        clock.advance(minutes=1)
        assert _eval(db, r, clock) is None
    # kurz unter die Schwelle, aber innerhalb der Hysterese: nicht neu scharf
    ah.quote(db, inst, 99.0)
    clock.advance(minutes=1)
    _eval(db, r, clock)
    assert r.state["armed"] is False
    ah.quote(db, inst, 100.5)
    clock.advance(minutes=1)
    assert _eval(db, r, clock) is None
    # deutlich zurück (≤ 98) -> wieder scharf, erneutes Kreuzen löst aus
    ah.quote(db, inst, 97.5)
    clock.advance(minutes=1)
    _eval(db, r, clock)
    assert r.state["armed"] is True
    ah.quote(db, inst, 100.2)
    clock.advance(minutes=1)
    assert _eval(db, r, clock) is not None
    assert len(_alerts(db, "markt")) == 2
    assert r.state["fired"] == 2


def test_price_cross_already_met_on_creation(db, clock, ah):
    u = make_owner(db)
    inst = ah.instrument(db)
    ah.quote(db, inst, 105.0)
    r = ah.rule(db, u.id, inst, threshold=100, direction="above")
    assert _eval(db, r, clock) is None
    assert r.state["armed"] is False and "bereits erfüllt" in r.state["note"]
    # Ausdrücklich gewünscht (z. B. Watchlist-Kursziel): sofort melden
    r2 = ah.rule(db, u.id, inst, threshold=100, direction="above", params={"fire_if_already_met": True})
    assert _eval(db, r2, clock) is not None


def test_price_cross_below(db, clock, ah):
    u = make_owner(db)
    inst = ah.instrument(db)
    ah.quote(db, inst, 60.0)
    r = ah.rule(db, u.id, inst, threshold=50, direction="below", hysteresis=1)
    _eval(db, r, clock)
    ah.quote(db, inst, 49.9)
    clock.advance(minutes=1)
    a = _eval(db, r, clock)
    assert a is not None and "unterschritten" in a.message


def test_price_cross_both_directions_event_mode(db, clock, ah):
    u = make_owner(db)
    inst = ah.instrument(db)
    ah.quote(db, inst, 95.0)
    r = ah.rule(db, u.id, inst, threshold=100, direction="both", hysteresis=1, cooldown_minutes=0)
    assert _eval(db, r, clock) is None  # Startseite merken
    ah.quote(db, inst, 101.5)
    clock.advance(minutes=1)
    assert _eval(db, r, clock) is not None
    ah.quote(db, inst, 100.5)  # Hysterese: keine Seite gewechselt
    clock.advance(minutes=1)
    assert _eval(db, r, clock) is None
    ah.quote(db, inst, 98.5)
    clock.advance(minutes=1)
    assert _eval(db, r, clock) is not None
    assert len(_alerts(db, "markt")) == 2


# --------------------------------------------------------------------------- Abkühlzeit
def test_cooldown_suppresses_then_allows(db, clock, ah):
    u = make_owner(db)
    inst = ah.instrument(db)
    ah.quote(db, inst, 95.0)
    r = ah.rule(db, u.id, inst, threshold=100, direction="above", hysteresis=0, cooldown_minutes=60)
    _eval(db, r, clock)
    ah.quote(db, inst, 101.0)
    clock.advance(minutes=1)
    assert _eval(db, r, clock) is not None
    # zurück und erneut über die Schwelle innerhalb der Abkühlzeit
    ah.quote(db, inst, 99.0)
    clock.advance(minutes=5)
    _eval(db, r, clock)
    ah.quote(db, inst, 101.0)
    clock.advance(minutes=5)
    assert _eval(db, r, clock) is None
    assert r.state["suppressed"] == 1
    # nach Ablauf der Abkühlzeit
    ah.quote(db, inst, 99.0)
    clock.advance(minutes=60)
    _eval(db, r, clock)
    ah.quote(db, inst, 101.0)
    clock.advance(minutes=1)
    assert _eval(db, r, clock) is not None
    assert len(_alerts(db, "markt")) == 2


# --------------------------------------------------------------------------- Neustart
def test_state_survives_restart(engine, clock, ah):
    from mi.db import new_session

    s1 = new_session()
    u = make_owner(s1)
    inst = ah.instrument(s1)
    ah.quote(s1, inst, 95.0)
    r = ah.rule(s1, u.id, inst, threshold=100, direction="above", hysteresis=2)
    eng.evaluate_rule(s1, r, clock.now)
    ah.quote(s1, inst, 101.0)
    assert eng.evaluate_rule(s1, r, clock.advance(minutes=1)) is not None
    rid = r.id
    s1.commit()
    s1.close()

    # "Neustart": neue Sitzung, Zustand aus der Datenbank
    s2 = new_session()
    try:
        r2 = s2.get(AlertRule, rid)
        assert r2.state["armed"] is False and r2.state["fired"] == 1
        assert eng.evaluate_all(s2, clock.advance(minutes=1))["alerts"] == 0
        s2.commit()
        assert len(list(s2.scalars(select(Alert)))) == 1
    finally:
        s2.close()


# --------------------------------------------------------------------------- Datenfehler
def test_stale_data_never_triggers_market_alert(db, clock, ah):
    u = make_owner(db)
    inst = ah.instrument(db)
    ah.quote(db, inst, 150.0, age_minutes=60 * 72)  # 3 Tage alt -> veraltet
    r = ah.rule(db, u.id, inst, threshold=100, direction="above", params={"fire_if_already_met": True})
    assert _eval(db, r, clock) is None
    assert _alerts(db, "markt") == []
    daten = _alerts(db, "daten")
    assert len(daten) == 1 and daten[0].kind == "regel_daten" and daten[0].priority == "niedrig"
    assert "kein Marktalarm" in daten[0].message
    assert r.state["data_issue"]
    # weiterhin veraltet: keine weitere Meldung
    for _ in range(3):
        clock.advance(minutes=5)
        _eval(db, r, clock)
    assert len(_alerts(db, "daten")) == 1
    # gültige Daten: Regel arbeitet wieder (ein Marktalarm)
    ah.quote(db, inst, 150.0)
    clock.advance(minutes=1)
    assert _eval(db, r, clock) is not None
    assert r.state["data_issue"] is None


def test_demo_data_not_evaluated_outside_demo_mode(db, clock, ah):
    from mi.testing import make_quote

    u = make_owner(db)
    inst = ah.instrument(db)
    make_quote(db, inst, 150.0)  # synthetisch / Lizenz demo
    r = ah.rule(db, u.id, inst, threshold=100, direction="above", params={"fire_if_already_met": True})
    assert _eval(db, r, clock) is None
    assert _alerts(db, "markt") == []
    assert "Demo" in r.state["data_issue"] or "demo" in r.state["data_issue"].lower()


def test_missing_quote_is_data_issue(db, clock, ah):
    u = make_owner(db)
    inst = ah.instrument(db)
    r = ah.rule(db, u.id, inst, kind="pct_move", threshold=3)
    assert _eval(db, r, clock) is None
    assert r.state["data_issue"]
    assert [a.category for a in _alerts(db)] == ["daten"]


def test_data_quality_rule_reports_as_daten(db, clock, ah):
    u = make_owner(db)
    inst = ah.instrument(db)
    ah.quote(db, inst, 10.0, age_minutes=60 * 72)
    r = ah.rule(db, u.id, inst, kind="data_quality")
    a = _eval(db, r, clock)
    assert a is not None and a.category == "daten"
    clock.advance(minutes=1)
    assert _eval(db, r, clock) is None  # gleiche Lage


# --------------------------------------------------------------------------- Prozent / Volumen
def test_pct_move_daily_and_window(db, clock, ah):
    from mi.testing import make_bars

    u = make_owner(db)
    inst = ah.instrument(db)
    ah.quote(db, inst, 94.0, ref=100.0)
    r = ah.rule(db, u.id, inst, kind="pct_move", threshold=5, direction="both")
    a = _eval(db, r, clock)
    assert a is not None and ("−6,00" in a.title or "-6,00" in a.title)

    # Fenster 60 Minuten über 5-Minuten-Kerzen
    inst2 = ah.instrument(db, "WIN.DE")
    now = utcnow()
    make_bars(db, inst2, n=30, interval="5m", closes=[100.0] * 30, end=now - timedelta(minutes=5))
    ah.quote(db, inst2, 103.5, ref=103.0)
    r2 = ah.rule(db, u.id, inst2, kind="pct_move", threshold=3, direction="above", window_minutes=60)
    a2 = eng.evaluate_rule(db, r2, now)
    assert a2 is not None
    assert a2.data["observation"]["details"]["interval"] == "5m"


def test_volume_spike(db, clock, ah):
    u = make_owner(db)
    inst = ah.instrument(db)
    ah.quote(db, inst, 10.0, volume=4_000_000, avg_volume=1_000_000)
    r = ah.rule(db, u.id, inst, kind="volume_spike", threshold=3)
    a = _eval(db, r, clock)
    assert a is not None and a.data["observation"]["value"] == pytest.approx(4.0)


# --------------------------------------------------------------------------- Nachrichten + Seriosität
def _news(db, inst, n, **kw):
    item = News(uid=f"n{n}-{inst.id}", url=f"https://example.org/{n}", title=kw.pop("title", f"Meldung {n}"),
                instrument_ids=[inst.id], relevance=kw.pop("relevance", 0.9), published_at=utcnow(),
                provider=kw.pop("provider", "rss"), source=kw.pop("source", "Beispiel-Agentur"), **kw)
    db.add(item)
    db.flush()
    return item


def test_news_requires_credibility(db, clock, ah):
    u = make_owner(db)
    inst = ah.instrument(db)
    _news(db, inst, 0, credibility=90, credibility_label="hoch")  # historisch: wird nicht nachgemeldet
    r = ah.rule(db, u.id, inst, kind="news", threshold=0.6)
    assert _eval(db, r, clock) is None  # Startpunkt

    _news(db, inst, 1, credibility=20, credibility_label="niedrig", media_type="artikel")
    _news(db, inst, 2, credibility=None, media_type="artikel")  # unbewertet
    _news(db, inst, 3, credibility=85, credibility_label="hoch", media_type="video")  # unbestätigt
    _news(db, inst, 4, credibility=95, credibility_label="hoch", relevance=0.2)  # nicht relevant
    clock.advance(minutes=1)
    assert _eval(db, r, clock) is None
    assert r.state["news_skipped_low_credibility"] == 3
    assert _alerts(db, "markt") == []

    good = _news(db, inst, 5, credibility=80, credibility_label="hoch", media_type="agentur",
                 info_type="bestaetigt", title="Gewinnwarnung")
    clock.advance(minutes=1)
    a = _eval(db, r, clock)
    assert a is not None and a.kind == "news"
    assert "Gewinnwarnung" in a.message and "Seriosität hoch" in a.message
    assert "Beispiel-Agentur" not in a.message  # Quellen nur getrennt in data (Anzeige nach Nutzerwunsch)
    src = a.data["observation"]["details"]["sources"][0]
    assert src["url"] == good.url and src["credibility_label"] == "hoch"


def test_social_video_confirmed_by_credible_cluster(db, clock, ah):
    u = make_owner(db)
    inst = ah.instrument(db)
    r = ah.rule(db, u.id, inst, kind="news", threshold=0.5, cooldown_minutes=0)
    _eval(db, r, clock)
    _news(db, inst, 10, credibility=70, credibility_label="mittel", media_type="artikel", cluster_id=7,
          relevance=0.1)  # bestätigende seriöse Meldung (selbst nicht relevant genug)
    vid = _news(db, inst, 11, credibility=60, credibility_label="mittel", media_type="video", cluster_id=7)
    _news(db, inst, 12, credibility=60, credibility_label="mittel", media_type="social", cluster_id=99)
    _news(db, inst, 13, credibility=60, credibility_label="mittel", media_type="forum", cluster_id=99,
          relevance=0.8)
    clock.advance(minutes=1)
    a = _eval(db, r, clock)
    assert a is not None
    assert a.data["observation"]["details"]["news_ids"] == [vid.id]


def test_min_credibility_setting_is_respected(db, clock, ah):
    from mi import settings_store

    db.commit()
    settings_store.put("credibility", {"min_score_for_signals": 75})
    u = make_owner(db)
    inst = ah.instrument(db)
    r = ah.rule(db, u.id, inst, kind="news", threshold=0.5)
    _eval(db, r, clock)
    _news(db, inst, 20, credibility=70, credibility_label="mittel", media_type="artikel")
    clock.advance(minutes=1)
    assert _eval(db, r, clock) is None
    _news(db, inst, 21, credibility=80, credibility_label="hoch", media_type="artikel")
    clock.advance(minutes=1)
    assert _eval(db, r, clock) is not None


# --------------------------------------------------------------------------- Score / Signale / Termine
def test_score_change(db, clock, ah):
    u = make_owner(db)
    inst = ah.instrument(db)
    db.add(Score(instrument_id=inst.id, total=55, coverage=0.8, score_version="t1", is_latest=True))
    db.flush()
    r = ah.rule(db, u.id, inst, kind="score_change", threshold=10)
    assert _eval(db, r, clock) is None and r.state["baseline"] == 55
    db.execute(Score.__table__.update().values(is_latest=False))
    db.add(Score(instrument_id=inst.id, total=60, coverage=0.8, score_version="t1", is_latest=True,
                 as_of=utcnow() + timedelta(seconds=1)))
    db.flush()
    clock.advance(minutes=1)
    assert _eval(db, r, clock) is None  # +5 < 10
    db.execute(Score.__table__.update().values(is_latest=False))
    db.add(Score(instrument_id=inst.id, total=67, coverage=0.8, score_version="t1", is_latest=True,
                 as_of=utcnow() + timedelta(seconds=2)))
    db.flush()
    clock.advance(minutes=1)
    a = _eval(db, r, clock)
    assert a is not None and "keine Erfolgswahrscheinlichkeit" in a.message
    assert r.state["baseline"] == 67


def test_technical_signal_only_confirmed(db, clock, ah):
    u = make_owner(db)
    inst = ah.instrument(db)
    r = ah.rule(db, u.id, inst, kind="technical_signal", threshold=0)
    _eval(db, r, clock)
    common = {"instrument_id": inst.id, "timeframe": "1d", "kind": "macd_cross", "direction": 1, "strength": 0.6,
              "bar_ts": utcnow(), "lib_version": "t"}
    db.add(Signal(status="provisorisch", **common))
    db.flush()
    clock.advance(minutes=1)
    assert _eval(db, r, clock) is None
    db.add(Signal(status="bestaetigt", **{**common, "bar_ts": common["bar_ts"] + timedelta(days=1)}))
    db.flush()
    clock.advance(minutes=1)
    assert _eval(db, r, clock) is not None


def test_earnings_reminder_once(db, clock, ah):
    u = make_owner(db)
    inst = ah.instrument(db)
    db.add(Event(uid=f"earn-{inst.id}", kind="earnings", date=clock.now.date() + timedelta(days=2),
                 instrument_id=inst.id, title="Q4", provider="testkalender"))
    db.add(Event(uid=f"earn-far-{inst.id}", kind="earnings", date=date(2099, 1, 1), instrument_id=inst.id,
                 title="Q1", provider="testkalender"))
    db.flush()
    r = ah.rule(db, u.id, inst, kind="earnings_reminder", threshold=3)
    a = _eval(db, r, clock)
    assert a is not None and "Quartalszahlen" in a.title
    clock.advance(hours=1)
    assert _eval(db, r, clock) is None


# --------------------------------------------------------------------------- Validierung / evaluate_all
@pytest.mark.parametrize("kind,kw,msg", [
    ("unbekannt", {}, "Unbekannte Regelart"),
    ("price_cross", {"threshold": -1}, "größer als 0"),
    ("pct_move", {"threshold": 0}, "Prozentschwelle"),
    ("price_cross", {"threshold": 10, "direction": "seitwärts"}, "Richtung"),
    ("price_cross", {"threshold": 10, "cooldown_minutes": -5}, "Abkühlzeit"),
    ("price_cross", {"threshold": 10, "channels": ["sms"]}, "Kanal"),
    ("price_cross", {"threshold": 10, "priority": "egal"}, "Priorität"),
])
def test_validate_rule_errors(kind, kw, msg):
    args = {"threshold": None, "direction": None, "window_minutes": None, "hysteresis": None,
            "cooldown_minutes": None, "priority": None, "channels": None}
    args.update(kw)
    with pytest.raises(eng.RuleError, match=msg):
        eng.validate_rule(kind, instrument_id=1, **args)


def test_validate_rule_defaults():
    f = eng.validate_rule("pct_move", instrument_id=1, threshold=None, direction=None, window_minutes=30,
                             hysteresis=None, cooldown_minutes=None, priority=None, channels=["email"])
    assert f["threshold"] == eng.RULE_KINDS["pct_move"]["default_threshold"]
    assert f["channels"] == ["intern", "email"] and f["cooldown_minutes"] == 60 and f["priority"] == "normal"


def test_evaluate_all_isolates_errors(db, clock, ah, monkeypatch):
    u = make_owner(db)
    inst = ah.instrument(db)
    ah.quote(db, inst, 95.0)
    good = ah.rule(db, u.id, inst, threshold=90, direction="above", params={"fire_if_already_met": True})
    bad = ah.rule(db, u.id, inst, kind="volume_spike", threshold=3)

    def boom(*a, **k):
        raise RuntimeError("kaputt")

    monkeypatch.setitem(eng.EVALUATORS, "volume_spike", boom)
    res = eng.evaluate_all(db, clock.now)
    assert res["errors"] == 1 and res["alerts"] == 1
    assert bad.state["last_error"] == "RuntimeError"
    assert good.state["fired"] == 1


def test_inactive_rules_are_skipped(db, clock, ah):
    u = make_owner(db)
    inst = ah.instrument(db)
    ah.quote(db, inst, 95.0)
    r = ah.rule(db, u.id, inst, threshold=90, params={"fire_if_already_met": True})
    r.active = False
    db.flush()
    assert eng.evaluate_all(db, clock.now)["rules"] == 0
