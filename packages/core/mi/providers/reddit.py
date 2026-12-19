"""Reddit – offizielle Data API (OAuth2 client_credentials, nur lesend). Standardmäßig AUS.

Voraussetzungen: eigene Reddit-App ("script"/"web") → REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET.
Reddit Data API Terms: nicht-kommerzielle Nutzung, ≈100 Anfragen/Minute je OAuth-Client, eindeutiger
User-Agent Pflicht; Inhalte bleiben Eigentum der Verfasser (nur Anzeige mit Link, kein Weiterverkauf,
kein Training). Forenbeiträge sind Meinungen/Gerüchte, nie bestätigte Fakten.

`subreddit_posts(name, limit)` → Nachrichtenformat mit media_type="forum", source_key="reddit:r/<name>".
"""
from __future__ import annotations

import re
import threading
import time
from typing import Any

from ..util import from_ts, num
from .base import (
    USER_AGENT,
    Disabled,
    HttpProvider,
    NotConfigured,
    ProviderError,
    RateLimited,
    _retry_after,
    with_retries,
)
from .rss import strip_html

NAME = "reddit"
TOKEN_URL = "https://www.reddit.com/api/v1/access_token"
API = "https://oauth.reddit.com"
LICENSE = "reddit-api"
_SUB = re.compile(r"^[A-Za-z0-9_]{2,21}$")


class Reddit(HttpProvider):
    name = NAME
    per_minute = 60.0  # unter dem Reddit-Limit (≈100/min)

    def __init__(self):
        super().__init__()
        self._token: str | None = None
        self._token_exp = 0.0
        self._tlock = threading.Lock()

    def credentials(self) -> tuple[str, str]:
        from .. import settings_store

        cid, sec = settings_store.get_secret("REDDIT_CLIENT_ID"), settings_store.get_secret("REDDIT_CLIENT_SECRET")
        if not cid or not sec:
            raise NotConfigured(NAME, "Reddit-Zugangsdaten (REDDIT_CLIENT_ID und REDDIT_CLIENT_SECRET) fehlen")
        return cid, sec

    def token(self) -> str:
        with self._tlock:
            if self._token and time.time() < self._token_exp - 60:
                return self._token
            cid, sec = self.credentials()

            def _fetch():
                self.limiter.acquire()
                r = self.client.post(TOKEN_URL, data={"grant_type": "client_credentials"}, auth=(cid, sec),
                                     headers={"User-Agent": USER_AGENT})
                if r.status_code == 429:
                    raise RateLimited(NAME, retry_after=_retry_after(r.headers))
                if r.status_code in (401, 403):
                    raise ProviderError(NAME, "Reddit-Anmeldung abgelehnt – Zugangsdaten prüfen", r.status_code)
                if r.status_code >= 400:
                    raise ProviderError(NAME, f"Token-Abruf HTTP {r.status_code}", r.status_code,
                                        retryable=r.status_code >= 500)
                return r.json()

            d = with_retries(NAME, _fetch, attempts=2)
            tok = (d or {}).get("access_token")
            if not tok:
                raise ProviderError(NAME, "Reddit lieferte kein Zugriffstoken")
            self._token, self._token_exp = tok, time.time() + float(d.get("expires_in") or 3600)
            return tok

    def headers(self) -> dict:
        return {"Authorization": f"bearer {self.token()}"}


client = Reddit()


def parse_listing(d: dict, subreddit: str | None = None, lang: str | None = None) -> list[dict]:
    out = []
    for ch in ((d or {}).get("data") or {}).get("children") or []:
        p = ch.get("data") or {}
        if ch.get("kind") != "t3" or p.get("stickied") or p.get("over_18") or p.get("removed_by_category"):
            continue
        title = strip_html(p.get("title"), 400)
        permalink = p.get("permalink")
        if not title or not permalink:
            continue
        sub = p.get("subreddit") or subreddit or ""
        author = p.get("author")
        out.append({
            "url": f"https://www.reddit.com{permalink}", "title": title,
            "summary": strip_html(p.get("selftext")) or None,
            "published_at": from_ts(p.get("created_utc")), "source": f"r/{sub}",
            "source_key": f"reddit:r/{sub.lower()}", "author": None if author in (None, "[deleted]") else f"u/{author}",
            "language": lang, "media_type": "forum", "provider": NAME, "license": LICENSE,
            "link_url": p.get("url") if p.get("url") and not p.get("is_self") else None,
            "flair": p.get("link_flair_text"),
            "metrics": {k: int(v) for k, v in (("score", num(p.get("score"))), ("comments", num(p.get("num_comments"))))
                        if v is not None} | ({"upvote_ratio": float(p["upvote_ratio"])} if p.get("upvote_ratio") is not None else {}),
        })
    return out


def subreddit_posts(name: str, limit: int = 25, sort: str = "new", lang: str | None = None) -> list[dict]:
    from .. import settings_store

    if not settings_store.provider_enabled(NAME):
        raise Disabled(NAME)
    sub = name.strip().removeprefix("r/").removeprefix("/r/")
    if not _SUB.match(sub):
        raise ProviderError(NAME, f"Ungültiger Subreddit-Name '{name}'", 400)
    if sort not in ("new", "hot", "top", "rising"):
        sort = "new"
    d: Any = client.get(f"{API}/r/{sub}/{sort}", {"limit": max(1, min(100, int(limit))), "raw_json": 1})
    return parse_listing(d, sub, lang)
