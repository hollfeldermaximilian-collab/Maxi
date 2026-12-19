"""RSS/Atom-Nachrichtenfeeds (feedparser).

`fetch(url, name, lang)` → [{url, title, summary, published_at, source, language, source_key, media_type,
author, provider, license}]

* `source_key` = "domain:<registrierbare Domain>" des Artikellinks (Fallback: Feed-Host).
* `media_type`: offiziell (Zentralbanken, Behörden, Statistikämter) | pressemitteilung (Unternehmens-
  mitteilungen/Newswires, Presse-Pfade) | agentur (Nachrichtenagenturen) | artikel (sonst).
* Ohne Veröffentlichungszeit bleibt `published_at` leer – es wird keine Zeit erfunden.
* Feed-Inhalte sind nicht vertrauenswürdig: nur Text, HTML entfernt, Länge begrenzt.
"""
from __future__ import annotations

import hashlib
import html
import re
from datetime import datetime, timedelta
from urllib.parse import urlparse

import feedparser

from ..util import utcnow
from .base import HttpProvider

NAME = "rss"
MAX_ITEMS = 60
MAX_SUMMARY = 1200


class Rss(HttpProvider):
    name = NAME
    per_minute = 60.0
    timeout = 20.0

    def headers(self) -> dict:
        return {"Accept": "application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.5"}


client = Rss()

# ------------------------------------------------------------------ Hilfen

_TAG = re.compile(r"<[^>]+>")
_WS = re.compile(r"\s+")
_SCRIPT = re.compile(r"<(script|style)[^>]*>.*?</\1>", re.S | re.I)


def strip_html(text: str | None, limit: int = MAX_SUMMARY) -> str | None:
    if not text:
        return None
    t = _SCRIPT.sub(" ", text)
    t = _TAG.sub(" ", t)
    t = html.unescape(t)
    t = _WS.sub(" ", t).strip()
    if not t:
        return None
    return t if len(t) <= limit else t[: limit - 1].rstrip() + "…"


# Domains, bei denen die Subdomain der Herausgeber ist bzw. Suffixe mit zwei Ebenen
_THREE_LABEL_SUFFIXES = (
    "co.uk", "org.uk", "gov.uk", "ac.uk", "com.au", "co.jp", "com.cn", "com.hk", "co.in", "com.br", "europa.eu",
    "substack.com", "beehiiv.com", "ghost.io", "blogspot.com", "wordpress.com", "github.io", "tumblr.com",
    "medium.com", "buttondown.email", "podbean.com",
)


def host_of(url: str | None) -> str | None:
    if not url:
        return None
    h = (urlparse(url).hostname or "").lower().rstrip(".")
    return h[4:] if h.startswith("www.") else (h or None)


def registrable_domain(host: str) -> str:
    labels = host.split(".")
    for suf in _THREE_LABEL_SUFFIXES:
        if host == suf:
            return host
        if host.endswith("." + suf):
            n = suf.count(".") + 2
            return ".".join(labels[-n:])
    return ".".join(labels[-2:]) if len(labels) >= 2 else host


def domain_key(url: str | None) -> str | None:
    h = host_of(url)
    return f"domain:{registrable_domain(h)}" if h else None


def feed_key(url: str) -> str:
    return "feed:" + hashlib.sha256(url.strip().encode()).hexdigest()[:12]


OFFICIAL_DOMAINS = {
    "ecb.europa.eu", "federalreserve.gov", "bundesbank.de", "sec.gov", "destatis.de", "bls.gov", "bea.gov",
    "treasury.gov", "bundesfinanzministerium.de", "bafin.de", "esma.europa.eu", "eba.europa.eu",
    "ec.europa.eu", "imf.org", "bis.org", "oecd.org", "worldbank.org", "bankofengland.co.uk", "boj.or.jp",
    "snb.ch", "census.gov", "stlouisfed.org", "newyorkfed.org", "eurostat.ec.europa.eu",
}
PRESS_RELEASE_DOMAINS = {
    "businesswire.com", "prnewswire.com", "globenewswire.com", "eqs-news.com", "dgap.de", "accesswire.com",
    "newswire.ca", "pressebox.de", "ots.at", "presseportal.de", "irw-press.com",
}
AGENCY_DOMAINS = {"reuters.com", "apnews.com", "dpa.com", "afp.com", "bloomberg.com"}
_PRESS_PATH = re.compile(r"/(press|presse|pressemitteilung\w*|news-?releases?|press-?releases?|medienmitteilung\w*)(/|\.|$)", re.I)


def media_type_for(item_url: str | None, feed_url: str | None = None, feed_name: str | None = None) -> str:
    for u in (item_url, feed_url):
        h = host_of(u)
        if not h:
            continue
        dom = registrable_domain(h)
        if h in OFFICIAL_DOMAINS or dom in OFFICIAL_DOMAINS:
            return "offiziell"
        if dom in PRESS_RELEASE_DOMAINS:
            return "pressemitteilung"
        if dom in AGENCY_DOMAINS:
            return "agentur"
    for u in (item_url, feed_url):
        if u and _PRESS_PATH.search(urlparse(u).path or ""):
            return "pressemitteilung"
    if feed_name and re.search(r"pressemitteilung|press release|ad[- ]hoc", feed_name, re.I):
        return "pressemitteilung"
    return "artikel"


def _ts(entry) -> datetime | None:
    t = entry.get("published_parsed") or entry.get("updated_parsed")
    if not t:
        return None
    try:
        dt = datetime(*t[:6])
    except (TypeError, ValueError):
        return None
    if dt > utcnow() + timedelta(hours=12):  # offensichtlich falsche Zukunftszeit
        return None
    return dt


def _author(entry) -> str | None:
    a = entry.get("author")
    if not a and entry.get("authors"):
        a = (entry["authors"][0] or {}).get("name")
    return strip_html(a, 160) if a else None


def entry_link(e) -> str:
    """Artikel-Link; bei Podcasts ohne <link> Permalink-GUID oder Enclosure."""
    link = (e.get("link") or "").strip()
    if not link:
        guid = str(e.get("id") or "")
        enc = next((x.get("href") for x in (e.get("enclosures") or []) if x.get("href")), None)
        link = guid if guid.startswith("http") else (enc or "")
    return link


def parse_feed(content: bytes | str, *, name: str, lang: str | None, feed_url: str,
               provider: str = NAME, license_: str = "feed", default_media: str | None = None,
               source_key: str | None = None) -> list[dict]:
    """Feed-Inhalt → Nachrichten im Standardformat (ohne Netzwerkzugriff, für Tests)."""
    fp = feedparser.parse(content)
    out: list[dict] = []
    seen: set[str] = set()
    for e in fp.entries[:MAX_ITEMS]:
        link = entry_link(e)
        title = strip_html(e.get("title"), 400)
        if not link or not title or link in seen:
            continue
        seen.add(link)
        summary = e.get("summary") or ""
        if not summary and e.get("content"):
            summary = (e.content[0] or {}).get("value", "")
        out.append({
            "url": link, "title": title, "summary": strip_html(summary),
            "published_at": _ts(e), "source": name, "language": lang or (fp.feed.get("language") or "")[:2] or None,
            "source_key": source_key or domain_key(link) or domain_key(feed_url) or feed_key(feed_url),
            "media_type": default_media or media_type_for(link, feed_url, name),
            "author": _author(e), "provider": provider, "license": license_, "feed_url": feed_url,
        })
    return out


def fetch(url: str, name: str, lang: str | None = None) -> list[dict]:
    content = client.get(url, expect="bytes", attempts=2)
    return parse_feed(content, name=name, lang=lang, feed_url=url)
