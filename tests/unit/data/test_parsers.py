"""Parser je Adapter gegen synthetische Fixtures (tests/fixtures/data, keine Netzwerkzugriffe)."""
from __future__ import annotations

import json
from datetime import date, datetime
from pathlib import Path

import pytest

FIX = Path(__file__).resolve().parents[2] / "fixtures" / "data"


def text(name: str) -> str:
    return (FIX / name).read_text(encoding="utf-8")


def js(name: str):
    return json.loads(text(name))


# ------------------------------------------------------------------ Makro
def test_fred_graph_csv_skips_missing_values():
    from mi.providers.fred import parse_graph_csv

    rows = parse_graph_csv(text("fred_graph.csv"), "DGS10", vintage=date(2026, 12, 19))
    assert [r["ref_date"] for r in rows] == [date(2026, 12, 10), date(2026, 12, 14), date(2026, 12, 15)]
    assert rows[-1]["value"] == pytest.approx(4.18)
    assert all(r["vintage"] == date(2026, 12, 19) for r in rows)  # "." ist kein 0-Wert


def test_fred_alfred_vintages_keep_revisions():
    from mi.providers.fred import parse_observations, parse_series_info

    rows = parse_observations(js("fred_observations.json"), "GDP")
    q3 = [r for r in rows if r["ref_date"] == date(2026, 7, 1)]
    assert [r["value"] for r in q3] == [30512.1, 30530.7, 30528.0]  # Erstwert + 2 Revisionen
    assert [r["vintage"] for r in q3] == [date(2026, 10, 30), date(2026, 11, 26), date(2026, 12, 20)]
    assert not [r for r in rows if r["ref_date"] == date(2026, 10, 1)]  # fehlender Wert bleibt fehlend
    info = parse_series_info(js("fred_series.json"))
    assert info["series_id"] == "GDP" and info["frequency"] == "Q"


def test_ecb_series_and_reference_rates():
    from mi.providers.ecb import parse_csv, parse_fx_csv, period_to_date

    assert period_to_date("2026-Q3") == date(2026, 7, 1)
    assert period_to_date("2026-11") == date(2026, 11, 1)
    assert period_to_date("2026-W02") == date(2026, 1, 5)
    rows = parse_csv(text("ecb_series.csv"))
    assert [r["value"] for r in rows] == [2.1, 2.0]  # NaN wird ausgelassen
    fx = parse_fx_csv(text("ecb_exr.csv"))
    assert set(fx) == {"EURUSD", "EURGBP"}  # JPY ohne Wert fehlt
    assert fx["EURUSD"][-1]["value"] == pytest.approx(1.0498)
    # Fixing 14:15 Berlin = 13:15 UTC im Winter
    assert fx["EURUSD"][-1]["event_time"] == datetime(2026, 12, 17, 13, 15)


def test_bundesbank_semicolon_csv():
    from mi.providers.bundesbank import parse_csv

    rows = parse_csv(text("bundesbank.csv"))
    assert [(r["ref_date"], r["value"]) for r in rows] == [(date(2026, 12, 16), 2.41), (date(2026, 12, 17), 2.38)]


# ------------------------------------------------------------------ SEC
def test_sec_company_facts_periods_and_restatements():
    from mi.providers.sec import parse_company_facts

    res = parse_company_facts(js("sec_companyfacts.json"))
    rev = [r for r in res["rows"] if r["metric"] == "revenue"]
    periods = {r["period"] for r in rev}
    assert {"FY2024", "FY2025", "Q1-2025", "Q2-2025", "Q1-2026"} <= periods
    assert not any(p.startswith("Q4") for p in periods)  # Q4 wird nicht abgeleitet
    fy24 = sorted((r for r in rev if r["period"] == "FY2024"), key=lambda r: r["filed_at"])
    assert [r["value"] for r in fy24] == [380e9, 381.5e9]  # gleicher Wert nur einmal, Restatement zusätzlich
    assert fy24[0]["filed_at"] == datetime(2024, 11, 1)
    capex = next(r for r in res["rows"] if r["metric"] == "capex")
    assert capex["value"] == 11e9  # positiv normiert
    eps = next(r for r in res["rows"] if r["metric"] == "eps_diluted")
    assert eps["unit"] == "USD"
    assets = {r["period"]: r["value"] for r in res["rows"] if r["metric"] == "total_assets"}
    assert assets == {"FY2025": 350e9, "Q1-2026": 345e9}
    shares = [r for r in res["rows"] if r["metric"] == "shares_outstanding"]
    assert shares and all(r["unit"] == "shares" for r in shares)
    # fehlende Kennzahl bleibt fehlend (keine 0)
    assert not [r for r in res["rows"] if r["metric"] == "gross_profit"]
    by = {r["metric"]: r["value"] for r in res["rows"] if r["period"] == "FY2025"}
    assert by["income_tax"] == 20e9 and by["interest_expense"] == 3e9
    assert "pretax_income" not in by  # nicht geliefert → nicht berechnet


def test_sec_tickers_submissions_form4_13f():
    from mi.providers.sec import parse_13f_infotable, parse_company_tickers, parse_form4, parse_submissions

    t = parse_company_tickers(js("sec_company_tickers.json"))
    assert t["TSTF"]["cik"] == 999001 and t["BRK-B"]["cik"] == 999002
    sub = parse_submissions(js("sec_submissions.json"))
    assert sub["filings"][0]["form"] == "4" and sub["filings"][1]["report_date"] == "2025-12-27"
    tx = parse_form4(text("sec_form4.xml"), "acc-1", "2026-02-03")
    assert len(tx) == 2
    sale = tx[0]
    assert sale["code"] == "S" and sale["acquired"] is False and sale["value"] == pytest.approx(2_505_000)
    assert sale["roles"] == ["Führungskraft"] and sale["officer_title"] == "CFO"
    assert tx[1]["kind"] == "derivat" and tx[1]["direct"] is False
    rows = parse_13f_infotable(text("sec_13f_infotable.xml"))
    assert rows[0]["cusip"] == "999001109" and rows[0]["shares"] == 5000
    assert rows[1]["put_call"] == "Put"


def test_sec_requires_contact_user_agent(monkeypatch):
    from mi.providers import sec
    from mi.providers.base import NotConfigured

    monkeypatch.setattr(sec.client, "api_key", lambda: "ohne-kontakt")
    with pytest.raises(NotConfigured):
        sec.client.user_agent()


def test_sec_13f_value_factor_before_2023(monkeypatch):
    from mi.providers import sec

    def fake_get(url, params=None, expect="json", **kw):
        if url.endswith("CIK0000777001.json"):
            return js("sec_submissions_13f.json")
        if url.endswith("index.json"):
            return js("sec_13f_index.json")
        return text("sec_13f_infotable.xml")

    monkeypatch.setattr(sec.client, "get", fake_get)
    rows = sec.holdings_13f(777001, max_filings=2)
    new = [r for r in rows if r["filing_date"] == "2026-11-14"]
    old = [r for r in rows if r["filing_date"] == "2022-11-14"]
    assert new[0]["value_usd"] == 1_250_000 and old[0]["value_usd"] == 1_250_000_000
    assert new[0]["report_date"] == "2026-09-30"  # Stichtag ≠ Veröffentlichung


# ------------------------------------------------------------------ RSS / Podcasts
def test_rss_feed_parsing_and_classification():
    from mi.providers.rss import media_type_for, parse_feed, registrable_domain

    items = parse_feed(text("rss_feed.xml"), name="EZB", lang="de", feed_url="https://www.ecb.europa.eu/rss/press.html")
    by_title = {i["title"]: i for i in items}
    first = by_title["Geldpolitische Beschlüsse & Ausblick"]
    assert first["summary"].startswith("Der EZB-Rat hat heute")  # HTML entfernt
    assert first["published_at"] == datetime(2026, 12, 18, 13, 15)
    assert first["source_key"] == "domain:ecb.europa.eu" and first["media_type"] == "offiziell"
    assert first["language"] == "de" and first["author"] == "Pressestelle"
    assert by_title["Eintrag ohne Datum"]["published_at"] is None  # kein erfundenes Datum
    assert by_title["Eintrag aus der Zukunft"]["published_at"] is None
    assert by_title["Nur GUID"]["url"].endswith("guid.html")
    assert "Eintrag ohne Titel" not in by_title
    assert all(set(i) >= {"url", "title", "summary", "published_at", "source", "language"} for i in items)
    assert registrable_domain("news.bbc.co.uk") == "bbc.co.uk"
    assert media_type_for("https://www.reuters.com/markets/x") == "agentur"
    assert media_type_for("https://www.prnewswire.com/news-releases/x.html") == "pressemitteilung"


def test_podcast_and_newsletter_feeds():
    from mi.providers.podcasts import parse

    items = parse(text("podcast_feed.xml"), name="", feed_url="https://boersenpodcast.example.org/feed.xml")
    assert len(items) == 2 and all(i["media_type"] == "podcast" for i in items)
    assert items[0]["metrics"]["duration_s"] == 3723 and items[1]["metrics"]["duration_s"] == 2710
    assert items[0]["enclosure"]["type"] == "audio/mpeg"
    assert items[0]["author"] == "Test Redaktion" and items[0]["provider"] == "podcast"
    assert items[0]["source_key"] == "domain:example.org"
    nl = parse(text("newsletter_feed.xml"), name="Markt-Notizen", feed_url="https://marktnotizen.substack.com/feed")
    assert nl[0]["media_type"] == "newsletter" and nl[0]["source_key"] == "domain:marktnotizen.substack.com"


# ------------------------------------------------------------------ YouTube / Reddit
def test_youtube_parsers():
    from mi.providers import youtube as yt

    s = yt.parse_search(js("youtube_search.json"), lang="de")
    assert [i["video_id"] for i in s] == ["vid0000001", "vid0000002"]  # Kanaltreffer ignoriert
    assert s[0]["title"] == "Zinsentscheid & Märkte – Testvideo" and s[0]["summary"] == "Beschreibung mit HTML"
    assert s[0]["source_key"] == "youtube:UCtest000000000000000001" and s[0]["media_type"] == "video"
    assert s[1]["live"] is True
    v = yt.parse_videos(js("youtube_videos.json"))[0]
    assert v["metrics"] == {"views": 12345, "likes": 678, "comments": 90} and v["language"] == "de"
    assert v["duration"] == "PT12M30S"
    ch = yt.parse_channels(js("youtube_channels.json"))
    assert ch[0]["uploads_playlist"] == "UUtest000000000000000001" and ch[0]["subscribers"] == 250000
    assert ch[1]["subscribers"] is None  # verborgene Abozahl wird nicht geschätzt
    pl = yt.parse_playlist_items(js("youtube_playlist.json"))
    assert len(pl) == 1 and pl[0]["published_at"] == datetime(2026, 12, 18, 20, 0)
    feed = yt.parse_channel_feed(text("youtube_channel_feed.xml"))
    assert feed[0]["video_id"] == "vid0000005" and feed[0]["metrics"].get("views") == 4321
    assert feed[0]["license"] == "youtube-feed" and feed[0]["source_key"] == "youtube:UCtest000000000000000001"


def test_youtube_quota_error_and_budget(monkeypatch):
    from mi.providers import youtube as yt
    from mi.providers.base import RateLimited

    with pytest.raises(RateLimited):
        yt.client.check_payload(js("youtube_quota_error.json"))
    q = yt.Quota()
    monkeypatch.setattr(q, "limit", lambda: 1200)
    q.take(100)  # Suche
    with pytest.raises(RateLimited):
        q.take(150)  # Reserve (1000) bleibt geschützt
    assert yt.COST["search"] == 100 and yt.COST["videos"] == 1


def test_youtube_without_key_is_not_configured(engine):
    from mi.providers import youtube as yt
    from mi.providers.base import NotConfigured

    with pytest.raises(NotConfigured):
        yt.search_videos("DAX")


def test_reddit_listing_filters_and_format():
    from mi.providers.reddit import parse_listing

    items = parse_listing(js("reddit_listing.json"), "Finanzen", "de")
    assert [i["title"] for i in items] == ["Diskussion: Leitzins", "Link zu Artikel"]  # kein Sticky/Entfernt
    a = items[0]
    assert a["source_key"] == "reddit:r/finanzen" and a["media_type"] == "forum" and a["author"] == "u/nutzer_a"
    assert a["metrics"]["score"] == 120 and a["metrics"]["upvote_ratio"] == pytest.approx(0.93)
    assert items[1]["link_url"] == "https://www.example-news.de/artikel/123"


def test_reddit_default_off(engine):
    from mi.providers import reddit
    from mi.providers.base import Disabled

    with pytest.raises(Disabled):
        reddit.subreddit_posts("Finanzen")


# ------------------------------------------------------------------ Marktdaten-Anbieter
def test_coingecko_and_yahoo_parsers():
    from mi.providers.coingecko import parse_markets
    from mi.providers.yahoo_public import parse_chart

    rows = parse_markets([{"id": "bitcoin", "symbol": "btc", "name": "Bitcoin", "current_price": 90000,
                           "price_change_24h": -900, "market_cap": 1.8e12, "market_cap_rank": 1,
                           "last_updated": "2026-12-19T10:00:00.000Z"},
                          {"id": "kaputt", "symbol": "x", "current_price": None}])
    assert len(rows) == 1 and rows[0]["reference_close"] == 90900 and rows[0]["symbol"] == "BTC"
    ch = parse_chart(js("yahoo_chart_split.json"))
    assert ch["splits"][0]["ratio"] == 4.0
    assert ch["bars"][0]["close"] == 400.0 and len(ch["bars"]) == 4  # null-Schluss ausgelassen
    assert ch["bars"][0]["adj_close"] == 100.0 and ch["dividends"][0]["amount"] == 0.24


def test_http_429_retry_and_rate_limited_count():
    import httpx
    import respx
    from mi.providers.base import HttpProvider, RateLimited, usage

    class P(HttpProvider):
        name = "testprov"
        per_minute = 6000.0

    p = P()
    usage.reset()
    with respx.mock(assert_all_called=True) as m:
        route = m.get("https://api.example.test/x").mock(side_effect=[
            httpx.Response(429, headers={"Retry-After": "0"}), httpx.Response(200, json={"ok": True})])
        assert p.get("https://api.example.test/x", attempts=3) == {"ok": True}
        assert route.call_count == 2
    snap = {k[0]: v for k, v in usage.snapshot().items()}
    assert snap["testprov"]["rate_limited"] >= 1
    with respx.mock() as m:
        m.get("https://api.example.test/y").mock(return_value=httpx.Response(429, headers={"Retry-After": "0"}))
        with pytest.raises(RateLimited):
            p.get("https://api.example.test/y", attempts=2)
    usage.reset()
