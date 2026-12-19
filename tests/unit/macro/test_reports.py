"""Berichte: keine Doppelberichte, unveränderlich, Abendvergleich korrekt, Quellen nur auf Wunsch (F-MACRO)."""
from __future__ import annotations

from datetime import date, datetime

import pytest
from mi.models import Alert, Bar, Idea, IdeaVersion, News, Ranking, RankingEntry
from mi.models_macro import ImmutableReportError, Report
from mi.reports import builder
from mi.reports import read as rread
from mi.testing import make_instrument, make_quote
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

D = date(2026, 12, 16)  # Mittwoch


def _bar(db, inst, day, *, o, h, lo, c):
    db.add(Bar(instrument_id=inst.id, interval="1d", ts=datetime.combine(day, datetime.min.time()), open=o, high=h,
               low=lo, close=c, adj_close=c, volume=1000.0, complete=True, provider="synthetic",
               received_at=datetime(2026, 12, 17), license="demo", quality_flags=[]))
    db.flush()


def _setup_idea(db):
    inst = make_instrument(db, "IDEA.DE", name="Ideenwert AG")
    bench = make_instrument(db, "^GSPC", name="S&P 500", asset_class="index", mic=None, currency="USD")
    idea = Idea(instrument_id=inst.id, list_kind="tag", horizon="1m", status="aktiv",
                created_at=datetime(2026, 12, 15, 18), updated_at=datetime(2026, 12, 15, 18))
    db.add(idea)
    db.flush()
    db.add(IdeaVersion(idea_id=idea.id, version=1, created_at=datetime(2026, 12, 15, 18), price=100.0,
                       data={"thesis": "Testthese", "entry_zone": {"low": 99.5, "high": 100.5},
                             "target_range": {"low": 103.5, "high": 106.0, "basis": "test"},
                             "stop_range": {"low": 95.0, "high": 96.0, "basis": "test"}, "horizon": "1m"}))
    rk = Ranking(list_kind="tag", as_of=datetime(2026, 12, 16, 5, 0), model_version="test")
    db.add(rk)
    db.flush()
    db.add(RankingEntry(ranking_id=rk.id, rank=1, instrument_id=inst.id, rank_score=80.0, reasons=[],
                        idea_id=idea.id))
    db.flush()
    make_quote(db, inst, 100.0, event_time=datetime(2026, 12, 15, 16, 30))
    _bar(db, bench, date(2026, 12, 15), o=5000, h=5010, lo=4990, c=5000)
    return inst, bench


def test_period_keys():
    assert builder.period_for("schluss", D).idem_key == "schluss:2026-12-16"
    assert builder.period_for("woche", date(2026, 12, 19)).idem_key == "woche:2026-W51"  # Samstag
    assert builder.period_for("woche", date(2026, 12, 16)).idem_key == "woche:2026-W50"  # Mittwoch → Vorwoche
    m = builder.period_for("monat", date(2027, 1, 1))
    assert (m.start, m.end, m.label) == (date(2026, 12, 1), date(2026, 12, 31), "2026-12")
    q = builder.period_for("quartal", date(2027, 1, 1))
    assert (q.start, q.end, q.label) == (date(2027, 1, 1), date(2027, 3, 31), "2027-Q1")
    q4 = builder.period_for("quartal", date(2026, 10, 1))
    assert q4.end == date(2026, 12, 31)


def test_no_duplicate_report_and_alert(db):
    r1, new1 = builder.generate(db, "morgen", on=D, now=datetime(2026, 12, 16, 6, 15), with_narrative=False)
    r2, new2 = builder.generate(db, "morgen", on=D, now=datetime(2026, 12, 16, 7, 45), with_narrative=False)
    assert new1 is True and new2 is False and r1.id == r2.id
    assert db.scalar(select(func.count()).select_from(Report)) == 1
    alerts = db.scalars(select(Alert).where(Alert.kind == "bericht")).all()
    assert len(alerts) == 1 and alerts[0].category == "system" and alerts[0].priority == "niedrig"
    # Datenbank verhindert Doppelberichte auch bei Umgehung des Builders
    with pytest.raises(IntegrityError), db.begin_nested():
        db.add(Report(kind="morgen", idem_key=r1.idem_key, title="x", period_start=D, period_end=D, sections=[],
                      sources=[], model_version="x", data={}))
        db.flush()


def test_report_is_immutable(db):
    rep, _ = builder.generate(db, "mittag", on=D, now=datetime(2026, 12, 16, 12), with_narrative=False)
    rep.title = "geändert"
    with pytest.raises(ImmutableReportError):
        db.flush()
    db.rollback()


def test_evening_compares_morning_ideas_with_results(db):
    inst, bench = _setup_idea(db)
    morning, _ = builder.generate(db, "morgen", on=D, now=datetime(2026, 12, 16, 6, 15), with_narrative=False)
    ideas = morning.data["morning_ideas"]
    assert len(ideas) == 1 and ideas[0]["ref_price"] == 100.0 and ideas[0]["ref_kind"] == "letzter_kurs"
    assert ideas[0]["entry_zone"] == {"low": 99.5, "high": 100.5}

    # Nach dem Morgenbriefing ändert sich die Idee – der Abendvergleich nutzt trotzdem die eingefrorene Fassung
    iv = db.scalar(select(IdeaVersion))
    db.add(IdeaVersion(idea_id=iv.idea_id, version=2, created_at=datetime(2026, 12, 16, 12), price=101.0,
                       data={"target_range": {"low": 200.0, "high": 210.0}}))
    _bar(db, inst, D, o=100.5, h=104.0, lo=99.0, c=103.0)
    _bar(db, bench, D, o=5000, h=5060, lo=4995, c=5050)

    evening, _ = builder.generate(db, "schluss", on=D, now=datetime(2026, 12, 16, 21, 15), with_narrative=False)
    cmp = evening.data["idea_comparison"]
    assert cmp["origin"] == "morgenbriefing"
    row = cmp["rows"][0]
    assert row["status"] == "ausgewertet" and row["result_kind"] == "tagesschluss"
    assert row["return"] == pytest.approx(0.03)
    assert row["excess"] == pytest.approx(0.02)
    assert row["outcome"] == "positiv"
    assert row["entry_zone_hit"] is True and row["target_hit"] is True and row["stop_hit"] is False
    s = cmp["summary"]
    assert (s["evaluated"], s["positiv"], s["hit_rate"]) == (1, 1, 1.0)
    sec = next(x for x in evening.sections if x["key"] == "ideenvergleich")
    assert sec["status"] == "ok" and "1 von 1" in sec["text"]


def test_evening_reconstructs_when_morning_report_missing(db):
    inst, _ = _setup_idea(db)
    _bar(db, inst, D, o=100, h=100.2, lo=97.0, c=98.0)
    evening, _ = builder.generate(db, "schluss", on=D, now=datetime(2026, 12, 16, 21, 15), with_narrative=False)
    cmp = evening.data["idea_comparison"]
    assert cmp["origin"] == "rekonstruiert"
    row = cmp["rows"][0]
    assert row["return"] == pytest.approx(-0.02) and row["outcome"] == "negativ"
    assert row["excess"] is None  # kein Leitindexkurs am Tag → keine erfundene Mehrrendite


def test_short_direction_and_missing_price(db):
    rows = builder.compare_ideas(db, [{"instrument_id": 999999, "ref_price": None}], D,
                                 builder._tz())["rows"]
    assert rows[0]["status"] == "keine_daten"


def test_news_section_filters_credibility_and_marks_opinion(db):
    now = datetime(2026, 12, 16, 10)
    db.add_all([
        News(uid="t-a", title="Agenturmeldung", url="https://example.org/a", source="Agentur", provider="rss",
             published_at=now, received_at=now, credibility=80, credibility_label="hoch", media_type="agentur",
             relevance=0.5, relevance_factors={}),
        News(uid="t-v", title="Video: Diese Aktie explodiert", url="https://video.example/v", source="Kanal X",
             provider="youtube", published_at=now, received_at=now, credibility=55, credibility_label="mittel",
             media_type="video", relevance=0.4, relevance_factors={}),
        News(uid="t-f", title="Forengerücht", url="https://forum.example/f", source="Forum", provider="reddit",
             published_at=now, received_at=now, credibility=10, credibility_label="niedrig", media_type="forum",
             relevance=0.9, relevance_factors={}),
    ])
    db.flush()
    ctx = builder.Ctx(db=db, kind="mittag", period=builder.period_for("mittag", D), now=now, tz=builder._tz())
    sec = builder.section_news(ctx, datetime(2026, 12, 16, 0))
    titles = {r["title"]: r for r in sec["rows"]}
    assert "Forengerücht" not in titles
    assert titles["Video: Diese Aktie explodiert"]["art"] == "Meinung"
    assert titles["Agenturmeldung"]["art"] != "Meinung"
    assert "1 weitere ausgeblendet" in sec["note"]
    # Quellen vollständig gespeichert, Titel als untrusted Daten für die KI
    assert any(s.get("url") == "https://example.org/a" for s in ctx.sources.values())
    assert all(u["id"].startswith("news:") for u in ctx.untrusted)


def test_text_rendering_hides_sources_unless_wanted(db):
    now = datetime(2026, 12, 16, 10)
    db.add(News(uid="t-a", title="Agenturmeldung", url="https://example.org/a", source="Agentur", provider="rss",
                published_at=now, received_at=now, credibility=80, credibility_label="hoch", media_type="agentur",
                relevance=0.5, relevance_factors={}))
    db.flush()
    rep, _ = builder.generate(db, "mittag", on=D, now=datetime(2026, 12, 16, 12), with_narrative=False)
    hidden = rread.render_text(rep, show_sources=False)
    shown = rread.render_text(rep, show_sources=True)
    assert "https://example.org/a" not in hidden and "Quellen anzeigen" in hidden
    assert "https://example.org/a" in shown
    assert rep.sources, "Quellen werden immer gespeichert"


def test_narrative_numbers_must_be_backed_by_sections():
    sections = [{"title": "Märkte", "text": "S&P 500 +0,42 %", "facts": [{"label": "x", "value": 0.0042}],
                 "rows": [{"price": 5050.0}]}]
    assert builder.unverified_numbers("Der S&P 500 stieg um 0,42 % auf 5.050 Punkte.", sections) == []
    assert builder.unverified_numbers("Der Index stieg um 3,7 %.", sections) == ["3,7"]


def test_narrative_skipped_when_llm_unavailable(db, monkeypatch):
    from mi.ai import llm

    monkeypatch.setattr(llm, "available", lambda db, expensive=False: (False, "nicht_konfiguriert"))
    rep, _ = builder.generate(db, "morgen", on=D, now=datetime(2026, 12, 16, 6), with_narrative=True)
    assert rep.narrative is None and rep.narrative_meta["status"] == "nicht_verfuegbar"


def test_all_kinds_generate_without_data(db):
    for kind in builder.KINDS:
        rep, created = builder.generate(db, kind, on=date(2027, 1, 1), now=datetime(2027, 1, 1, 9),
                                        with_narrative=False)
        assert created and rep.sections and rep.summary
        for s in rep.sections:
            assert s["status"] in ("ok", "keine_daten", "nicht_verfuegbar", "fehler")
