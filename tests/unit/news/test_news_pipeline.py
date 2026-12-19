"""Deduplizierung, Ereigniscluster, Relevanzfaktoren, Informationsart."""
from __future__ import annotations

from datetime import timedelta

from mi.models import News
from mi.news.pipeline import ingest_items
from mi.news.testing import FIXED_NOW as NOW
from mi.news.testing import ingest_analyze
from mi.news.text import normalize_url, title_similarity, url_uid


def test_normalize_url_removes_tracking_and_variants():
    a = "https://www.Example.com/artikel/123/?utm_source=rss&utm_medium=feed&id=7#kommentare"
    b = "http://example.com/artikel/123?id=7"
    assert normalize_url(a) == normalize_url(b) == "https://example.com/artikel/123?id=7"
    assert url_uid(a) == url_uid(b)


def test_dedupe_same_url_and_same_title_same_source(db, insts, fx):
    first = fx["same_event"][0]
    variant = dict(first, url=first["url"].replace("?utm_source=rss", "?utm_campaign=x"))
    same_title_other_url = dict(first, url="https://www.reuters.com/other-path/abc")
    other_source = dict(fx["same_event"][1])
    stats = ingest_items(db, [first, variant, same_title_other_url, other_source], provider="rss", now=NOW)
    assert stats.new == 2
    assert stats.duplicates == 2
    # zweiter Lauf: alles bekannt
    again = ingest_items(db, [first, other_source], provider="rss", now=NOW)
    assert again.new == 0 and again.duplicates == 2


def test_invalid_items_rejected_and_future_time_flagged(db, insts, fx):
    bad = [{"title": "ohne URL"}, {"url": "javascript:alert(1)", "title": "x"}, {"url": "https://a.example/x"}]
    future = dict(fx["other_event"], published_at=(NOW + timedelta(days=2)).isoformat() + "Z")
    stats = ingest_items(db, bad + [future], provider="rss", now=NOW)
    assert stats.invalid == 3 and stats.new == 1
    n = db.get(News, stats.new_ids[0])
    assert n.published_at is None  # unplausible Zeit wird nicht übernommen …
    assert n.relevance_factors.get("zeitstempel_unplausibel")  # … aber vermerkt
    assert n.source == "tagesschau"  # Quelle bleibt immer erhalten


def test_same_event_from_several_sources_forms_one_cluster(db, insts, fx):
    rows = ingest_analyze(db, fx["same_event"] + [fx["other_event"]])
    clusters = {n.cluster_id for n in rows[:3]}
    assert len(clusters) == 1, "drei Meldungen zum selben Ereignis → ein Cluster"
    assert rows[3].cluster_id not in clusters
    for n in rows[:3]:
        assert insts["testwerk"].id in n.instrument_ids  # Entitätenverknüpfung über den Namen
        assert n.source and n.published_at  # Quelle und Zeit bleiben erhalten
    from mi.models import NewsCluster

    c = db.get(NewsCluster, rows[0].cluster_id)
    assert c.article_count == 3
    assert "m&a" in c.data.get("families", [])


def test_paraphrased_titles_are_similar_but_unrelated_are_not():
    a = "Testwerk AG übernimmt Beispiel GmbH für 2 Milliarden Euro"
    b = "Übernahme: Testwerk kauft Beispiel GmbH"
    c = "EZB belässt Leitzins unverändert"
    assert title_similarity(a, b) > title_similarity(a, c)
    assert title_similarity(a, c) < 0.2


def test_relevance_factors_and_formula(db, watch, insts, fx):
    rows = ingest_analyze(db, fx["same_event"] + [fx["other_event"]])
    first, follow = rows[0], rows[2]
    rf = first.relevance_factors
    for key in ("neuigkeit", "exposition", "glaubwuerdigkeit", "ereignisgroesse", "signalfaehig"):
        assert key in rf
    assert rf["neuigkeit"] == 1.0
    assert follow.relevance_factors["neuigkeit"] < 1.0  # Folgemeldung desselben Ereignisses
    assert rf["exposition"] == 1.0  # Testwerk steht auf der Watchlist
    assert rows[3].relevance_factors["exposition"] < 1.0
    expected = 0.3 * rf["neuigkeit"] + 0.25 * rf["exposition"] + 0.2 * rf["glaubwuerdigkeit"] \
        + 0.25 * rf["ereignisgroesse"]
    assert abs(first.relevance - round(min(1.0, expected), 3)) < 1e-3
    assert rf["ereignisgroesse"] >= 0.6  # Übernahme ist ein großes Ereignis
    assert first.relevance > rows[3].relevance


def test_info_types(db, insts):
    items = [
        {"url": "https://www.handelsblatt.com/a1", "title": "Insider: Testwerk prüft angeblich Verkauf einer Sparte",
         "source": "Handelsblatt"},
        {"url": "https://www.handelsblatt.com/a2", "title": "Kommentar: Warum Testwerk unterschätzt wird",
         "source": "Handelsblatt"},
        {"url": "https://www.handelsblatt.com/a3", "title": "Analysten erwarten 2027 höheren Umsatz bei Testwerk",
         "source": "Handelsblatt"},
        {"url": "https://www.handelsblatt.com/a4", "title": "Testwerk meldet Quartalszahlen",
         "summary": "Das Unternehmen teilte mit, der Umsatz sei gestiegen.", "source": "Handelsblatt"},
    ]
    rows = ingest_analyze(db, items)
    assert [n.info_type for n in rows] == ["geruecht", "meinung", "prognose", "bestaetigt"]
