import json

from mi import settings_store


def test_secrets_never_returned(client):
    secret = "sk-test-GEHEIM-1234567890abcdef"
    r = client.put("/v1/settings/secrets/FINNHUB_API_KEY", json={"value": secret})
    assert r.status_code == 200 and r.json()["set"] is True and r.json()["hint"] == "…cdef"
    assert secret not in r.text
    for path in ("/v1/settings", "/v1/settings/secrets", "/v1/admin/overview", "/v1/admin/audit", "/v1/me/export?format=json"):
        resp = client.get(path)
        assert resp.status_code == 200, (path, resp.text)
        assert secret not in resp.text and "GEHEIM" not in resp.text, path
    assert settings_store.get_secret("FINNHUB_API_KEY") == secret
    assert client.put("/v1/settings/secrets/UNBEKANNT", json={"value": "x"}).status_code == 404
    assert client.put("/v1/settings/secrets/FINNHUB_API_KEY", json={"value": None}).json()["set"] is False


def test_settings_validation_and_merge(client):
    r = client.put("/v1/settings/intervals", json={"crypto": 20})
    assert r.status_code == 200 and r.json()["value"]["crypto"] == 20 and r.json()["value"]["news"] == 180
    assert client.put("/v1/settings/intervals", json={"crypto": 1}).status_code == 422
    assert client.put("/v1/settings/intervals", json={"unbekannt": 60}).status_code == 422
    assert client.put("/v1/settings/llm", json={"effort_analysis": "ultra"}).status_code == 422
    assert client.put("/v1/settings/budget", json={"monthly_soft_usd": 100, "monthly_hard_usd": 50}).status_code == 422
    assert client.put("/v1/settings/score_weights", json={"technical": 30}).status_code == 409
    assert client.put("/v1/settings/secret:FINNHUB_API_KEY", json={}).status_code == 404
    r = client.put("/v1/settings/rss_feeds", json=[{"name": "x", "url": "http://unsicher.example/feed"}])
    assert r.status_code == 422
    r = client.post("/v1/settings/intervals/reset")
    assert r.json()["value"]["crypto"] == settings_store.DEFAULTS["intervals"]["crypto"]


def test_social_sources_and_credibility(client):
    r = client.put("/v1/settings/social_sources", json={
        "youtube_channels": [{"channel_id": "UCabc_123", "name": "Kanal"}],
        "podcast_feeds": [{"name": "Podcast", "url": "https://example.org/feed.xml"}],
        "reddit_subreddits": ["r/finanzen"], "youtube_queries": ["DAX Ausblick"]})
    assert r.status_code == 200, r.text
    assert r.json()["value"]["reddit_subreddits"] == ["finanzen"]
    bad = client.put("/v1/settings/social_sources", json={"podcast_feeds": [{"name": "x", "url": "ftp://example.org/f"}]})
    assert bad.status_code == 422
    r = client.put("/v1/settings/credibility", json={"overrides": {"youtube:UCabc_123": 25}, "min_score_for_signals": 60})
    assert r.status_code == 200 and r.json()["value"]["overrides"] == {"youtube:UCabc_123": 25.0}
    assert client.put("/v1/settings/credibility", json={"overrides": {"x": 101}}).status_code == 422


def test_prefs_sources_default_hidden(client):
    p = client.get("/v1/me/prefs").json()
    assert p["sources"] == {"show": False, "min_credibility": 0}
    r = client.put("/v1/me/prefs", json={"sources": {"show": True, "min_credibility": 40},
                                         "dashboard": {"order": ["a"], "hidden": [], "sizes": {"a": "l"}}})
    assert r.status_code == 200 and r.json()["sources"]["show"] is True and r.json()["theme"] == "dark"
    assert client.put("/v1/me/prefs", json={"horizons": ["2d"]}).status_code == 422
    assert client.put("/v1/me/prefs", json={"sources": {"show": True, "min_credibility": 101}}).status_code == 422
    # Weitere Schlüssel (usePref anderer Bereiche) sind erlaubt, aber Name und Größe werden geprüft;
    # die Web-Shell sendet bei jedem Speichern das vollständige Objekt inkl. dashboard.shown.
    full = {**client.get("/v1/me/prefs").json(), "watchlist_view": "kompakt",
            "dashboard": {"order": [], "hidden": ["x"], "shown": ["y"], "sizes": {}}}
    r = client.put("/v1/me/prefs", json=full)
    assert r.status_code == 200 and r.json()["watchlist_view"] == "kompakt" and r.json()["dashboard"]["shown"] == ["y"]
    assert client.put("/v1/me/prefs", json={"Ungültig-Name": 1}).status_code == 422
    assert client.put("/v1/me/prefs", json={"gross": "x" * 30000}).status_code == 422


def test_admin_overview_shape(client):
    r = client.get("/v1/admin/overview")
    assert r.status_code == 200
    body = r.json()
    for key in ("sources", "budget", "jobs", "backup", "data_age", "analysis_quality", "alerts", "models", "intervals"):
        assert key in body
    assert body["backup"]["status"] in {"kein_backup", "ok", "unlesbar", "fehler"}
    assert client.get("/v1/admin/db").json()["dialect"] in {"sqlite", "postgresql"}
    assert "items" in client.get("/v1/admin/logs").json()
    assert client.get("/v1/admin/audit").status_code == 200


def test_settings_changes_are_audited(client):
    client.put("/v1/settings/providers", json={"finnhub": False})
    items = client.get("/v1/admin/audit?action=settings").json()["items"]
    assert any(i["action"] == "settings.change" and i["target"] == "providers" for i in items)
    assert json.dumps(items).count("finnhub") >= 1
