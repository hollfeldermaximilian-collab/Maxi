"""YouTube – offizielle YouTube Data API v3 und öffentliche Kanal-RSS-Feeds.

Nur Metadaten (Titel, Beschreibung, Kanal, Veröffentlichung, Statistiken). **Keine** Transkript-Scraper,
keine inoffiziellen Endpunkte, keine Downloads. Untertitel fremder Videos sind über die offizielle API
nicht abrufbar.

Kontingent (Google, Stand 2026): 10 000 Einheiten/Tag je Projekt. Kosten: `search.list` = 100,
`videos.list`/`channels.list`/`playlistItems.list` = 1 Einheit je Aufruf. Ein Tageszähler
(`quota`) schützt das Kontingent; Kanäle werden daher bevorzugt über die Upload-Playlist (1 Einheit)
statt über die Suche abgefragt. Verbrauchte Einheiten werden in `api_usage.input_tokens` der Zeile
`youtube` mitgezählt (Anzeige „Quoten-Einheiten“).

Rückgabeformat (Nachrichten): dict(url, title, summary, published_at, source=Kanalname,
source_key="youtube:<channel_id>", author, language, media_type="video", provider="youtube",
license="youtube-api", metrics={views, likes, comments}, video_id, channel_id)
"""
from __future__ import annotations

import re
import threading
from datetime import date, datetime, timezone
from typing import Any
from zoneinfo import ZoneInfo

import feedparser

from ..util import num
from .base import HttpProvider, ProviderError, RateLimited, usage
from .rss import strip_html

NAME = "youtube"
API = "https://www.googleapis.com/youtube/v3"
FEED = "https://www.youtube.com/feeds/videos.xml"
LICENSE = "youtube-api"

COST = {"search": 100, "videos": 1, "channels": 1, "playlistItems": 1}
DEFAULT_DAILY_UNITS = 10_000
RESERVE_UNITS = 1_000  # Sicherheitsreserve: nie das volle Kontingent ausschöpfen
_PT = ZoneInfo("America/Los_Angeles")


class QuotaExceeded(RateLimited):
    def __init__(self, needed: int, left: int):
        super().__init__(NAME, f"YouTube-Tageskontingent erschöpft (benötigt {needed}, frei {left} Einheiten)")


class Quota:
    """Tageszähler der API-Einheiten; Google setzt das Kontingent um Mitternacht Pazifikzeit zurück."""

    def __init__(self):
        self.day: date | None = None
        self.used = 0
        self.lock = threading.Lock()

    def limit(self) -> int:
        try:
            from .. import settings_store

            cfg = settings_store.get("data") or {}
            return int(cfg.get("youtube_daily_units", DEFAULT_DAILY_UNITS))
        except Exception:  # noqa: BLE001 – ohne DB (Tests) Standardwert
            return DEFAULT_DAILY_UNITS

    def _roll(self) -> None:
        today = datetime.now(_PT).date()
        if self.day != today:
            self.day, self.used = today, 0

    def left(self) -> int:
        with self.lock:
            self._roll()
            return max(0, self.limit() - RESERVE_UNITS - self.used)

    def take(self, units: int) -> None:
        with self.lock:
            self._roll()
            free = max(0, self.limit() - RESERVE_UNITS - self.used)
            if units > free:
                raise QuotaExceeded(units, free)
            self.used += units

    def snapshot(self) -> dict:
        with self.lock:
            self._roll()
            return {"day": str(self.day), "used": self.used, "limit": self.limit(), "reserve": RESERVE_UNITS}


quota = Quota()


class YouTube(HttpProvider):
    name = NAME
    per_minute = 60.0
    key_secret = "YOUTUBE_API_KEY"
    key_label = "YouTube-Data-API-Schlüssel"

    def check_payload(self, data: Any) -> None:
        err = (data or {}).get("error") if isinstance(data, dict) else None
        if err:
            reason = ((err.get("errors") or [{}])[0]).get("reason", "")
            if reason in ("quotaExceeded", "dailyLimitExceeded", "rateLimitExceeded", "userRateLimitExceeded"):
                raise RateLimited(NAME, f"YouTube: {reason}")
            raise ProviderError(NAME, f"YouTube-API-Fehler: {err.get('message') or reason}", err.get("code"))

    def call(self, resource: str, params: dict) -> dict:
        key = self.require_key()
        units = COST.get(resource, 1)
        quota.take(units)
        usage.add_units(NAME, units)
        return self.get(f"{API}/{resource}", {**params, "key": key})


client = YouTube()


# ------------------------------------------------------------------ Parser

def _dt(v: str | None) -> datetime | None:
    if not v:
        return None
    try:
        d = datetime.fromisoformat(v.replace("Z", "+00:00"))
    except ValueError:
        return None
    return d.astimezone(timezone.utc).replace(tzinfo=None) if d.tzinfo else d


def video_url(video_id: str) -> str:
    return f"https://www.youtube.com/watch?v={video_id}"


def _lang(snippet: dict) -> str | None:
    lang = snippet.get("defaultAudioLanguage") or snippet.get("defaultLanguage")
    return lang[:2].lower() if lang else None


def _item(video_id: str, sn: dict, stats: dict | None = None, lang: str | None = None) -> dict | None:
    title = strip_html(sn.get("title"), 400)
    ch = sn.get("channelId") or sn.get("videoOwnerChannelId")
    if not video_id or not title:
        return None
    metrics = {}
    for k_src, k_dst in (("viewCount", "views"), ("likeCount", "likes"), ("commentCount", "comments")):
        v = num((stats or {}).get(k_src))
        if v is not None:
            metrics[k_dst] = int(v)
    return {
        "url": video_url(video_id), "title": title, "summary": strip_html(sn.get("description")),
        "published_at": _dt(sn.get("publishedAt")),
        "source": sn.get("channelTitle") or sn.get("videoOwnerChannelTitle"),
        "source_key": f"youtube:{ch}" if ch else None, "author": sn.get("channelTitle") or sn.get("videoOwnerChannelTitle"),
        "language": _lang(sn) or lang, "media_type": "video", "provider": NAME, "license": LICENSE,
        "metrics": metrics, "video_id": video_id, "channel_id": ch,
        "channel_title": sn.get("channelTitle") or sn.get("videoOwnerChannelTitle"),
        "description": strip_html(sn.get("description")),
        "live": sn.get("liveBroadcastContent") in ("live", "upcoming"),
    }


def parse_search(d: dict, lang: str | None = None) -> list[dict]:
    out = []
    for it in (d or {}).get("items") or []:
        vid = (it.get("id") or {}).get("videoId")
        row = _item(vid, it.get("snippet") or {}, lang=lang)
        if row:
            out.append(row)
    return out


def parse_videos(d: dict) -> list[dict]:
    out = []
    for it in (d or {}).get("items") or []:
        row = _item(it.get("id"), it.get("snippet") or {}, it.get("statistics") or {})
        if row:
            row["duration"] = (it.get("contentDetails") or {}).get("duration")
            out.append(row)
    return out


def parse_playlist_items(d: dict) -> list[dict]:
    out = []
    for it in (d or {}).get("items") or []:
        sn = dict(it.get("snippet") or {})
        cd = it.get("contentDetails") or {}
        vid = cd.get("videoId") or (sn.get("resourceId") or {}).get("videoId")
        if cd.get("videoPublishedAt"):
            sn["publishedAt"] = cd["videoPublishedAt"]  # Upload-Zeit statt Zeit der Playlist-Aufnahme
        if sn.get("title") in ("Private video", "Deleted video"):
            continue
        row = _item(vid, sn)
        if row:
            out.append(row)
    return out


def parse_channels(d: dict) -> list[dict]:
    out = []
    for it in (d or {}).get("items") or []:
        if isinstance(it.get("id"), dict):  # search.list type=channel
            cid = it["id"].get("channelId")
            sn = it.get("snippet") or {}
            stats, cd = {}, {}
        else:
            cid = it.get("id")
            sn, stats, cd = it.get("snippet") or {}, it.get("statistics") or {}, it.get("contentDetails") or {}
        if not cid:
            continue
        subs = None if stats.get("hiddenSubscriberCount") else num(stats.get("subscriberCount"))
        out.append({"channel_id": cid, "title": sn.get("title") or sn.get("channelTitle"),
                    "description": strip_html(sn.get("description"), 600), "handle": sn.get("customUrl"),
                    "country": sn.get("country"), "published_at": _dt(sn.get("publishedAt")),
                    "subscribers": int(subs) if subs is not None else None,
                    "video_count": int(num(stats.get("videoCount")) or 0) if stats.get("videoCount") else None,
                    "uploads_playlist": ((cd.get("relatedPlaylists") or {}).get("uploads")),
                    "source_key": f"youtube:{cid}", "url": f"https://www.youtube.com/channel/{cid}"})
    return out


def parse_channel_feed(content: bytes | str, lang: str | None = None) -> list[dict]:
    """Öffentlicher Kanal-Atom-Feed (yt:videoId, media:group, media:statistics)."""
    fp = feedparser.parse(content)
    channel_title = fp.feed.get("title")
    out = []
    for e in fp.entries[:50]:
        vid = e.get("yt_videoid")
        cid = e.get("yt_channelid") or fp.feed.get("yt_channelid")
        sn = {"title": e.get("title"), "description": e.get("media_description") or e.get("summary"),
              "publishedAt": e.get("published"), "channelId": cid,
              "channelTitle": (e.get("author") or channel_title)}
        stats = {}
        if isinstance(e.get("media_statistics"), dict):
            stats["viewCount"] = e["media_statistics"].get("views")
        row = _item(vid, sn, stats, lang=lang)
        if row:
            row["license"] = "youtube-feed"
            out.append(row)
    return out


# ------------------------------------------------------------------ Öffentliche Funktionen

def search_videos(query: str, published_after: datetime | None = None, max_results: int = 25,
                  lang: str | None = None, region: str | None = None) -> list[dict]:
    """Videosuche (100 Einheiten!). Sparsam verwenden; Ergebnisse ohne Statistik → ggf. `video_details`."""
    params = {"part": "snippet", "q": query, "type": "video", "order": "date",
              "maxResults": max(1, min(50, int(max_results)))}
    if published_after:
        params["publishedAfter"] = published_after.replace(microsecond=0).isoformat() + ("" if published_after.tzinfo else "Z")
    if lang:
        params["relevanceLanguage"] = lang
    if region:
        params["regionCode"] = region
    return parse_search(client.call("search", params), lang=lang)


_uploads_cache: dict[str, str] = {}


def channel_info(channel_ids: list[str]) -> list[dict]:
    if not channel_ids:
        return []
    return parse_channels(client.call("channels", {"part": "snippet,statistics,contentDetails",
                                                   "id": ",".join(channel_ids[:50])}))


def channel_videos(channel_id: str, max_results: int = 25) -> list[dict]:
    """Neueste Uploads eines Kanals über die Upload-Playlist (2 Einheiten statt 100)."""
    pl = _uploads_cache.get(channel_id)
    if not pl:
        info = channel_info([channel_id])
        pl = info[0]["uploads_playlist"] if info else None
        if not pl:
            raise ProviderError(NAME, f"Kanal {channel_id} nicht gefunden", 404)
        _uploads_cache[channel_id] = pl
    d = client.call("playlistItems", {"part": "snippet,contentDetails", "playlistId": pl,
                                      "maxResults": max(1, min(50, int(max_results)))})
    return parse_playlist_items(d)


def video_details(ids: list[str]) -> list[dict]:
    """Statistiken/Details für bis zu 50 Videos je Aufruf (1 Einheit je Aufruf)."""
    out = []
    ids = [i for i in dict.fromkeys(ids) if i]
    for i in range(0, len(ids), 50):
        out.extend(parse_videos(client.call("videos", {"part": "snippet,statistics,contentDetails",
                                                       "id": ",".join(ids[i:i + 50])})))
    return out


_CHANNEL_ID = re.compile(r"^UC[0-9A-Za-z_-]{22}$")


def find_channel(query_or_handle: str, max_results: int = 5) -> list[dict]:
    """Kanal per ID, @Handle (je 1 Einheit) oder Freitext (Suche, 100 Einheiten)."""
    q = (query_or_handle or "").strip()
    m = re.search(r"youtube\.com/(channel/(UC[0-9A-Za-z_-]{22})|(@[\w.-]+))", q)
    if m:
        q = m.group(2) or m.group(3)
    if _CHANNEL_ID.match(q):
        return channel_info([q])
    if q.startswith("@"):
        return parse_channels(client.call("channels", {"part": "snippet,statistics,contentDetails", "forHandle": q}))
    d = client.call("search", {"part": "snippet", "q": q, "type": "channel", "maxResults": max(1, min(25, max_results))})
    found = parse_channels(d)
    return channel_info([c["channel_id"] for c in found]) or found


def channel_rss(channel_id: str, lang: str | None = None) -> list[dict]:
    """Öffentlicher Kanal-Feed (kein Schlüssel, keine Quote; max. 15 neueste Videos)."""
    from .rss import client as rss_client

    content = rss_client.get(FEED, {"channel_id": channel_id}, expect="bytes", attempts=2)
    return parse_channel_feed(content, lang=lang)
