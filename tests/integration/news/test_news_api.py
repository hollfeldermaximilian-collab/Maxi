"""API-Tests F-NEWS: /news, /news/{id}, /news/clusters, /news/sentiment, /news/sources, /trends, /graph."""
from __future__ import annotations


def test_all_routes_require_login(anon):
    assert anon.get("/v1/news").status_code == 200  # Liste öffentlich (nur Titel/Quelle/Zeit/Link)
    assert anon.get("/v1/news/1").status_code == 404
    for path in ("/v1/news/clusters", "/v1/news/sentiment", "/v1/news/sources",
                 "/v1/news/sources/feeds", "/v1/trends", "/v1/trends/1", "/v1/graph/1"):
        assert anon.get(path).status_code == 401, path
    assert anon.post("/v1/graph/edges", json={}).status_code in (401, 403)
    assert anon.put("/v1/news/sources/domain:example.org", json={"score": 10}).status_code in (401, 403)


def test_feed_lists_with_credibility_and_filters(client, seeded):
    r = client.get("/v1/news", params={"limit": 50})
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 6 and len(body["items"]) == 6
    for it in body["items"]:
        assert set(it["credibility"]) >= {"score", "label", "factors", "signal_eligible"}
        assert it["source"] and it["url"]  # API liefert Quellen immer; Anzeige entscheidet die UI
        assert it["published_at"] or it["received_at"]
    # Medientyp und Mindestseriosität
    vids = client.get("/v1/news", params={"media_type": "video"}).json()
    assert vids["total"] == 1 and vids["items"][0]["info_type"] in ("meinung", "geruecht")
    high = client.get("/v1/news", params={"min_credibility": 60}).json()
    assert all(i["credibility"]["score"] >= 60 for i in high["items"])
    assert seeded["ids"]["video"][0] not in {i["id"] for i in high["items"]}
    assert client.get("/v1/news", params={"media_type": "fax"}).status_code == 422
    # Volltext, Informationsart, Relevanz
    q = client.get("/v1/news", params={"q": "Leitzins"}).json()
    assert q["total"] == 1
    assert client.get("/v1/news", params={"info_type": "rumor"}).status_code == 422
    rel = client.get("/v1/news", params={"min_relevance": 0.99}).json()
    assert all(i["relevance"] >= 0.99 for i in rel["items"])


def test_instrument_filter_is_exact_and_collapse(client, seeded, db):
    from mi.news.pipeline import ingest_items
    from mi.news.testing import FIXED_NOW

    tw = seeded["insts"]["testwerk"]
    other_id = int(f"{tw}1")  # gleiche Ziffernfolge (z. B. 1 → 11)
    ingest_items(db, [{"url": "https://www.reuters.com/x/fill", "title": "Fülltext ohne Bezug",
                       "source": "Reuters"}], provider="rss", instrument_ids=[other_id], now=FIXED_NOW)
    db.commit()
    items = client.get("/v1/news", params={"instrument_id": tw, "limit": 100}).json()["items"]
    assert items and all(tw in i["instrument_ids"] for i in items)
    assert "Fülltext ohne Bezug" not in {i["title"] for i in items}
    collapsed = client.get("/v1/news", params={"instrument_id": tw, "collapse": True}).json()["items"]
    clusters = [i["cluster_id"] for i in collapsed if i["cluster_id"]]
    assert len(clusters) == len(set(clusters)) and len(collapsed) < len(items)


def test_news_detail_and_404(client, seeded):
    nid = seeded["ids"]["agency"][0]
    d = client.get(f"/v1/news/{nid}").json()
    assert d["id"] == nid and d["relevance_factors_detail"]["neuigkeit"] is not None
    assert len(d["cluster_articles"]) == 2
    assert "kein Wahrheitsurteil" in d["note"]
    inj = client.get(f"/v1/news/{seeded['ids']['injection'][0]}").json()
    assert inj["flags"]["injection_verdacht"] is True and inj["credibility"]["signal_eligible"] is False
    r = client.get("/v1/news/999999")
    assert r.status_code == 404 and r.json()["error"]["code"] == "nicht_gefunden"


def test_clusters_endpoint(client, seeded):
    body = client.get("/v1/news/clusters", params={"hours": 24 * 90, "min_size": 2}).json()
    assert body["total"] >= 1
    c = body["items"][0]
    assert c["article_count"] >= 3 and c["lead"]["id"] in seeded["ids"]["agency"] + seeded["ids"]["video"]
    d = client.get(f"/v1/news/clusters/{c['id']}").json()
    assert len(d["articles"]) == c["article_count"] and d["timeline"]
    assert client.get("/v1/news/clusters/999999").status_code == 404


def test_sentiment_excludes_low_credibility(client, seeded):
    body = client.get("/v1/news/sentiment", params={"days": 90}).json()
    assert "series" in body and body["excluded_low_credibility"] >= 2  # Clickbait-Video + Injection
    tw = client.get("/v1/news/sentiment", params={"instrument_id": seeded["insts"]["testwerk"], "days": 90}).json()
    assert set(tw["factor_scores"]) == {"sentiment", "news"}


def test_sources_registry_override_and_feeds(client, seeded):
    body = client.get("/v1/news/sources").json()
    keys = {s["source_key"] for s in body["items"]}
    assert "domain:reuters.com" in keys and any(k.startswith("youtube:") for k in keys)
    assert body["thresholds"]["min_score_for_signals"] == 40
    vid = next(s for s in body["items"] if s["source_key"].startswith("youtube:"))
    assert vid["score"] < 40 and vid["signal_eligible"] is False
    assert "track_record" in vid
    r = client.put(f"/v1/news/sources/{vid['source_key']}", json={"score": 75, "note": "manuell geprüft"})
    assert r.status_code == 200, r.text
    assert r.json()["override"]["score"] == 75 and r.json()["score"] == 75
    again = client.get("/v1/news/sources", params={"q": vid["source_key"]}).json()["items"][0]
    assert again["override"]["score"] == 75
    r = client.put(f"/v1/news/sources/{vid['source_key']}", json={"score": None})
    assert r.json()["override"] is None
    assert client.put("/v1/news/sources/kaputt", json={"score": 1}).status_code == 422
    assert client.put("/v1/news/sources/domain:x.org", json={"score": 101}).status_code == 422
    feeds = client.get("/v1/news/sources/feeds").json()
    assert "items" in feeds and "providers" in feeds and isinstance(feeds["youtube_api_key"], bool)


def test_trends_and_graph(client, seeded):
    from mi.db import session_scope
    from mi.news import themes

    with session_scope() as s:
        themes.update_trends(s)
    t = client.get("/v1/trends").json()
    assert len(t["items"]) >= 12
    first = t["items"][0]
    d = client.get(f"/v1/trends/{first['id']}").json()
    assert {"series", "articles", "counterarguments", "companies"} <= set(d)
    assert client.get("/v1/trends/999999").status_code == 404

    tw, bsp = seeded["insts"]["testwerk"], seeded["insts"]["beispiel"]
    bad = client.post("/v1/graph/edges", json={"src_instrument_id": tw, "dst_instrument_id": bsp,
                                               "relation": "supplier", "source": ""})
    assert bad.status_code == 422  # Quelle ist Pflicht
    bad_rel = client.post("/v1/graph/edges", json={"src_instrument_id": tw, "dst_instrument_id": bsp,
                                                   "relation": "freund", "source": "Bericht"})
    assert bad_rel.status_code == 422
    ok = client.post("/v1/graph/edges", json={"src_instrument_id": bsp, "dst_instrument_id": tw,
                                              "relation": "supplier", "source": "Geschäftsbericht 2025"})
    assert ok.status_code == 201, ok.text
    edge = ok.json()
    assert edge["status"] == "bestaetigt" and edge["is_fact"] is True
    g = client.get(f"/v1/graph/{tw}", params={"depth": 2}).json()
    assert any(f["id"] == edge["id"] for f in g["facts"]) and g["disclaimer"]
    assert client.get(f"/v1/graph/{tw}", params={"depth": 5}).status_code == 422
    assert client.delete(f"/v1/graph/edges/{edge['id']}").status_code == 200
    assert client.delete(f"/v1/graph/edges/{edge['id']}").status_code == 404
