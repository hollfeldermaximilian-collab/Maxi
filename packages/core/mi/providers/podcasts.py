"""Podcasts, Blogs und Newsletter über ihre öffentlichen RSS/Atom-Feeds.

`fetch(url, name, lang=None, media_type=None)` → Nachrichtenformat wie `rss.fetch`, zusätzlich
`media_type` podcast|blog|newsletter, `metrics` (z. B. Episodendauer) und `enclosure`.

* `source_key`: "domain:<host>" für eigenständige Websites/Newsletter-Subdomains
  (z. B. "domain:xyz.substack.com"); bei Podcast-Hostern (Megaphone, Libsyn, …), deren Domain nichts über
  den Herausgeber sagt: "feed:<hash der Feed-URL>".
* Keine Audio-Downloads, keine Transkription fremder Inhalte – nur Titel/Beschreibung aus dem Feed.
"""
from __future__ import annotations

import feedparser

from .base import HttpProvider
from .rss import domain_key, entry_link, feed_key, host_of, parse_feed, registrable_domain

NAME = "podcasts"

HOSTING_DOMAINS = {
    "megaphone.fm", "libsyn.com", "simplecast.com", "buzzsprout.com", "art19.com", "anchor.fm", "acast.com",
    "captivate.fm", "transistor.fm", "soundcloud.com", "spreaker.com", "podigee.io", "feedburner.com",
    "omny.fm", "omnycontent.com", "audioboom.com", "blubrry.com", "podomatic.com", "rss.com", "redcircle.com",
    "pinecast.com", "fireside.fm", "castos.com", "podcastics.com", "letscast.fm", "podcaster.de",
    "apple.com", "spotify.com", "podbean.com", "feeds.podbean.com",
}
NEWSLETTER_DOMAINS = {"substack.com", "beehiiv.com", "buttondown.email", "ghost.io", "mailchimp.com", "revue.co",
                      "steadyhq.com", "convertkit.com", "kit.com"}


class Podcasts(HttpProvider):
    name = NAME
    per_minute = 60.0
    timeout = 25.0


client = Podcasts()


def source_key_for(feed_url: str) -> str:
    h = host_of(feed_url) or ""
    base = ".".join(h.split(".")[-2:])
    if base in HOSTING_DOMAINS or h in HOSTING_DOMAINS:
        return feed_key(feed_url)
    return domain_key(feed_url) or feed_key(feed_url)


def detect_media_type(fp, feed_url: str) -> str:
    """podcast (Audio-Enclosures/iTunes-Namespace) | newsletter (Newsletter-Plattformen) | blog."""
    ns = " ".join((fp.get("namespaces") or {}).values()).lower()
    if "itunes" in ns or "podcastindex" in ns:
        return "podcast"
    for e in fp.entries[:5]:
        for enc in e.get("enclosures") or []:
            if str(enc.get("type", "")).startswith(("audio/", "video/")):
                return "podcast"
    h = host_of(feed_url) or ""
    if registrable_domain(h) in NEWSLETTER_DOMAINS or ".".join(h.split(".")[-2:]) in NEWSLETTER_DOMAINS:
        return "newsletter"
    return "blog"


def _duration_seconds(v) -> int | None:
    if v in (None, ""):
        return None
    s = str(v).strip()
    try:
        if ":" in s:
            parts = [int(p) for p in s.split(":")]
            sec = 0
            for p in parts:
                sec = sec * 60 + p
            return sec
        return int(float(s))
    except ValueError:
        return None


def parse(content: bytes | str, *, name: str, feed_url: str, lang: str | None = None,
          media_type: str | None = None) -> list[dict]:
    fp = feedparser.parse(content)
    mt = media_type or detect_media_type(fp, feed_url)
    key = source_key_for(feed_url)
    items = parse_feed(content, name=name or fp.feed.get("title") or feed_url, lang=lang, feed_url=feed_url,
                       provider="podcast" if mt == "podcast" else "rss", license_="feed", default_media=mt,
                       source_key=key)
    by_link = {entry_link(e): e for e in fp.entries}
    feed_author = fp.feed.get("author") or fp.feed.get("itunes_author")
    for it in items:
        e = by_link.get(it["url"]) or {}
        enc = next((x for x in (e.get("enclosures") or []) if x.get("href")), None)
        metrics = {}
        dur = _duration_seconds(e.get("itunes_duration"))
        if dur is not None:
            metrics["duration_s"] = dur
        it["metrics"] = metrics
        it["enclosure"] = {"url": enc.get("href"), "type": enc.get("type")} if enc else None
        if not it.get("author") and feed_author:
            it["author"] = str(feed_author)[:160]
    return items


def fetch(url: str, name: str | None = None, lang: str | None = None, media_type: str | None = None) -> list[dict]:
    content = client.get(url, expect="bytes", attempts=2)
    return parse(content, name=name or "", feed_url=url, lang=lang, media_type=media_type)
