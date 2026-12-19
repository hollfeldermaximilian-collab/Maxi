"""Quellenabruf mit Attrappen der F-DATA-Adapter (RSS, YouTube, Podcasts, Reddit, Finnhub) – ohne Netz."""
from __future__ import annotations

import sys
import types
from datetime import timedelta

import pytest
from mi import settings_store
from mi.models import Alert, News
from mi.news import sources
from mi.news.testing import FIXED_NOW as NOW
from sqlalchemy import select

CH = "UCtesttesttesttesttest02"


def _module(monkeypatch, name: str, **funcs) -> types.ModuleType:
    mod = types.ModuleType(f"mi.providers.{name}")
    for k, v in funcs.items():
        setattr(mod, k, v)
    monkeypatch.setitem(sys.modules, f"mi.providers.{name}", mod)
    import mi.providers as pkg

    monkeypatch.setattr(pkg, name, mod, raising=False)
    return mod


@pytest.fixture()
def cfg(db, insts):
    """Einstellungen schreiben, bevor die Test-Session Schreibsperren hält."""
    db.commit()

    def put(key, value):
        settings_store.put(key, value)
        settings_store.clear_cache()

    return put


def test_rss_feed_ingest_interval_and_dedupe(db, cfg, fx, monkeypatch):
    calls = []

    def fetch(url, name, lang):
        calls.append((url, name, lang))
        return [dict(a, source=None) for a in fx["same_event"]]

    _module(monkeypatch, "rss", fetch=fetch)
    cfg("rss_feeds", [{"name": "Testfeed", "url": "https://feeds.example.org/wirtschaft.xml", "lang": "de"}])
    res = sources.ingest_all(db, now=NOW)
    assert res["new"] == 3, res
    assert calls == [("https://feeds.example.org/wirtschaft.xml", "Testfeed", "de")]
    rows = db.scalars(select(News)).all()
    assert all(n.provider == "rss" and n.source == "Testfeed" for n in rows)  # Feedname als Quelle
    assert all(n.published_at is not None for n in rows)
    # vor Ablauf des Intervalls kein erneuter Abruf
    res2 = sources.ingest_all(db, now=NOW + timedelta(seconds=60))
    assert res2["results"][0]["status"] == "nicht_faellig" and len(calls) == 1
    # danach: Abruf, aber alles Duplikate
    res3 = sources.ingest_all(db, now=NOW + timedelta(seconds=sources.INTERVALS["rss"] + 1))
    assert res3["new"] == 0 and len(calls) == 2


def test_missing_adapter_reports_state_without_inventing(db, cfg, monkeypatch):
    monkeypatch.setitem(sys.modules, "mi.providers.rss", None)  # Import schlägt fehl
    cfg("rss_feeds", [{"name": "Testfeed", "url": "https://feeds.example.org/a.xml", "lang": "de"}])
    res = sources.ingest_all(db, now=NOW)
    r = next(x for x in res["results"] if x["key"].startswith("rss:"))
    assert r["status"] == "nicht_verfuegbar" and "Adapter" in r["reason"]
    assert db.scalars(select(News)).all() == []


def test_youtube_channel_rss_stored_as_video_with_channel_source_key(db, cfg, fx, monkeypatch):
    v = fx["factual_video"]

    def channel_rss(channel_id):
        assert channel_id == CH
        return [{"video_id": "TESTVIDEO02", "title": v["title"], "description": v["summary"],
                 "published_at": v["published_at"], "channel_title": "Finanz-Erklärkanal", "channel_id": CH}]

    _module(monkeypatch, "youtube", channel_rss=channel_rss)
    cfg("rss_feeds", [])
    cfg("social_sources", {"youtube_channels": [{"channel_id": CH, "name": "Finanz-Erklärkanal"}],
                           "youtube_queries": [], "podcast_feeds": [], "reddit_subreddits": []})
    res = sources.ingest_all(db, now=NOW)
    assert res["new"] == 1
    n = db.scalars(select(News)).one()
    assert n.provider == "youtube" and n.media_type == "video"
    assert n.source_key == f"youtube:{CH}"
    assert n.url == "https://www.youtube.com/watch?v=TESTVIDEO02"
    assert n.author == "Finanz-Erklärkanal" and n.summary


def test_youtube_search_requires_official_api_key(db, cfg, monkeypatch):
    _module(monkeypatch, "youtube", search_videos=lambda q: [])
    cfg("rss_feeds", [])
    cfg("social_sources", {"youtube_channels": [], "youtube_queries": ["DAX Analyse"], "podcast_feeds": [],
                           "reddit_subreddits": []})
    monkeypatch.setattr(sources, "_secret", lambda name: None)
    specs = [s for s in sources.source_specs() if s.provider == "youtube"]
    assert specs and specs[0].fetch is None and "YOUTUBE_API_KEY" in specs[0].reason


def test_podcast_and_reddit_default_off(db, cfg, monkeypatch):
    seen = []
    _module(monkeypatch, "podcasts", fetch=lambda url, name, lang: seen.append(url) or [
        {"url": "https://pod.example.org/folge-1", "title": "Folge 1: Märkte im Dezember", "source": name}])
    _module(monkeypatch, "reddit", subreddit_posts=lambda name, limit: pytest.fail("Reddit ist standardmäßig aus"))
    cfg("rss_feeds", [])
    cfg("social_sources", {"youtube_channels": [], "youtube_queries": [],
                           "podcast_feeds": [{"name": "Testpodcast", "url": "https://pod.example.org/feed.xml",
                                              "lang": "de"}],
                           "reddit_subreddits": ["testboerse"]})
    res = sources.ingest_all(db, now=NOW)
    by = {r["key"]: r for r in res["results"]}
    assert by["podcast:https://pod.example.org/feed.xml"]["status"] == "ok"
    assert by["reddit:r/testboerse"]["status"] == "nicht_verfuegbar"
    n = db.scalars(select(News)).one()
    assert n.media_type == "podcast" and n.provider == "podcast"


def test_errors_are_sanitized_and_alert_after_five_failures(db, cfg, monkeypatch):
    def broken(url, name, lang):
        raise RuntimeError("HTTP 500 für https://api.example.org/feed?key=GEHEIM123456&x=1")

    _module(monkeypatch, "rss", fetch=broken)
    cfg("rss_feeds", [{"name": "Kaputt", "url": "https://feeds.example.org/kaputt.xml", "lang": "de"}])
    for i in range(5):
        res = sources.ingest_all(db, now=NOW + timedelta(minutes=10 * i))
        r = res["results"][0]
        assert r["status"] == "fehler"
        assert "GEHEIM123456" not in r["error"] and "key=***" in r["error"]
    alerts = db.scalars(select(Alert).where(Alert.kind == "news_feed")).all()
    assert len(alerts) == 1 and alerts[0].category == "daten"
    assert "GEHEIM123456" not in alerts[0].message
