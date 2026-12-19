"""Seriosität (CONTRACTS §10): Werbung/Clickbait niedrig, Bestätigung hebt, niedrige Seriosität
erreicht nie Scores oder Alarme; Kursaussagen werden als unveränderliche Prognosen erfasst."""
from __future__ import annotations

from datetime import timedelta

from mi import settings_store
from mi.models import Alert, Prediction
from mi.models_news import NewsSource
from mi.news import credibility, registry
from mi.news.scoring import factor_scores
from mi.news.testing import FIXED_NOW as NOW
from mi.news.testing import ingest_analyze
from sqlalchemy import select


def test_ad_clickbait_video_rated_low(db, insts, fx):
    v = fx["clickbait_video"]
    r = credibility.rate(db, source_key="youtube:" + v["channel_id"], media_type="video", source=v["source"],
                         text=f"{v['title']} {v['summary']}", url=v["url"])
    assert r["score"] < 40
    assert r["label"] == "niedrig"
    names = {f["name"] for f in r["factors"]}
    assert {"quellentyp", "interessenkonflikt", "reisserisch"} <= names


def test_agency_article_rated_high(db, insts, fx):
    a = fx["same_event"][0]
    r = credibility.rate(db, source_key="domain:reuters.com", media_type="agentur", source="Reuters",
                         text=a["title"], url=a["url"])
    assert r["score"] >= credibility.HIGH and r["label"] == "hoch"


def test_confirmation_by_reputable_source_raises_score(db, insts, fx):
    v = fx["factual_video"]
    kw = dict(source_key="youtube:" + v["channel_id"], media_type="video", source=v["source"], author=v["author"],
              text=v["title"], url=v["url"])
    alone = credibility.rate(db, **kw, cluster_confirmed=False)
    confirmed = credibility.rate(db, **kw, cluster_confirmed=True)
    assert confirmed["score"] > alone["score"]
    assert any(f["name"] == "bestaetigung" for f in confirmed["factors"])


def test_video_stays_opinion_until_confirmed_in_cluster(db, insts, fx):
    video = ingest_analyze(db, [fx["factual_video"]], provider="youtube")[0]
    assert video.media_type == "video"
    assert video.info_type in ("meinung", "geruecht")
    assert video.credibility_factors["cluster_confirmed"] is False
    before = video.credibility

    # seriöse Agenturmeldung zum selben Ereignis → gleicher Cluster
    reuters = ingest_analyze(db, [fx["same_event"][0]])[0]
    assert reuters.cluster_id == video.cluster_id
    # erneute Bewertung des Videos: jetzt durch seriöse Quelle bestätigt
    from mi.news.pipeline import analyze, make_context

    analyze(db, video, make_context(db, NOW))
    assert video.credibility_factors["cluster_confirmed"] is True
    assert video.credibility > before


def test_manual_override_number_and_dict(db, insts):
    db.commit()
    settings_store.put("credibility", {"overrides": {"domain:example.org": 12, "youtube:UCx": {"score": 88,
                                                                                              "note": "geprüft"}},
                                       "min_score_for_signals": 40, "min_score_for_feed": 0})
    settings_store.clear_cache()
    a = credibility.rate(db, source_key="domain:example.org", media_type="artikel", source="x")
    b = credibility.rate(db, source_key="youtube:UCx", media_type="video", source="y")
    assert a["score"] == 12 and b["score"] == 88
    assert any(f["name"] == "uebersteuerung" for f in b["factors"])


def _clickbait_variants(fx, n: int) -> list[dict]:
    base = fx["clickbait_video"]
    out = []
    for i in range(n):
        out.append(dict(base, url=f"https://www.youtube.com/watch?v=TESTCLICK{i:02d}",
                        title=f"{base['title']} Teil {i} – {['Rakete', 'Mondfahrt', 'Geheimtipp', 'Turbo'][i % 4]} "
                              f"Woche {i}",
                        published_at=(NOW - timedelta(days=3 * i, hours=1)).isoformat() + "Z"))
    return out


def test_low_credibility_never_reaches_scores_or_alerts(db, watch, insts, fx):
    rows = ingest_analyze(db, _clickbait_variants(fx, 4), provider="youtube")
    tw = insts["testwerk"].id
    assert all(tw in n.instrument_ids for n in rows)
    assert all(n.credibility < credibility.min_score_for_signals() for n in rows)
    assert all(n.relevance_factors["signalfaehig"] is False for n in rows)
    assert len({n.cluster_id for n in rows}) >= 3
    fs = factor_scores(db, tw, now=NOW)
    assert fs == {"sentiment": None, "news": None}
    assert db.scalars(select(Alert)).all() == []


def test_reputable_news_on_watchlist_raises_one_alert_per_cluster(db, watch, insts, fx):
    ingest_analyze(db, fx["same_event"])
    alerts = db.scalars(select(Alert).where(Alert.kind == "news")).all()
    assert len(alerts) == 1, "Alarm je Cluster dedupliziert"
    a = alerts[0]
    assert a.category == "markt" and a.instrument_id == insts["testwerk"].id
    assert "reuters" not in a.message.lower()  # Quelle nur in data (Anzeige nur auf Wunsch)
    assert a.data["sources"][0]["url"].startswith("https://")


def test_factor_scores_from_reputable_articles(db, insts):
    items = []
    titles = [("Testwerk AG erzielt Rekordgewinn", "reuters.com"),
              ("Großauftrag aus Asien stärkt Testwerk", "handelsblatt.com"),
              ("Testwerk übertrifft Erwartungen deutlich", "tagesschau.de"),
              ("Neues Werk: Testwerk wächst kräftig", "apnews.com")]
    for i, (title, src) in enumerate(titles):
        items.append({"url": f"https://www.{src}/test/{i}", "title": title,
                      "source": src, "published_at": (NOW - timedelta(days=i * 3)).isoformat() + "Z"})
    rows = ingest_analyze(db, items)
    assert len({n.cluster_id for n in rows}) == 4
    fs = factor_scores(db, insts["testwerk"].id, now=NOW)
    assert fs["sentiment"] is not None and fs["sentiment"].score > 50
    assert 0 <= fs["sentiment"].score <= 100


def test_price_claim_from_video_becomes_immutable_prediction(db, insts, fx):
    from mi.testing import make_quote

    make_quote(db, insts["testwerk"], 100.0)
    v = ingest_analyze(db, [fx["clickbait_video"]], provider="youtube")[0]
    preds = db.scalars(select(Prediction).where(Prediction.source == "quelle")).all()
    assert len(preds) == 1
    p = preds[0]
    assert p.ref_id == v.id and p.horizon == "1m" and p.instrument_id == insts["testwerk"].id
    assert p.expectation["direction"] == 1 and p.expectation["source_key"] == v.source_key
    # idempotent: erneute Analyse erzeugt keine zweite Prognose
    from mi.news.pipeline import analyze, make_context

    analyze(db, v, make_context(db, NOW))
    assert len(db.scalars(select(Prediction).where(Prediction.source == "quelle")).all()) == 1


def test_track_record_feeds_back_into_source_score(db, insts, fx):
    from mi.testing import make_quote

    make_quote(db, insts["testwerk"], 100.0)
    v = ingest_analyze(db, [fx["clickbait_video"]], provider="youtube")[0]
    key = v.source_key
    reg = db.get(NewsSource, key)
    assert reg is not None and reg.articles == 1
    base_score = credibility.rate(db, source_key=key, media_type="video", source=v.source)["score"]
    # F-RANKING wertet Prognosen aus – hier simuliert: 6 Treffer
    for i in range(6):
        db.add(Prediction(source="quelle", ref_id=10_000 + i, instrument_id=insts["testwerk"].id,
                          horizon="1m", created_at=NOW - timedelta(days=60), due_at=NOW - timedelta(days=30),
                          start_price=100.0, expectation={"direction": 1, "source_key": key},
                          model_version="news-claims-v1", status="treffer"))
    db.flush()
    registry.update_track_records(db)
    reg = db.get(NewsSource, key)
    assert reg.predictions_total == 6 and reg.hits == 6 and reg.hit_rate == 1.0
    after = credibility.rate(db, source_key=key, media_type="video", source=v.source)["score"]
    assert after > base_score
