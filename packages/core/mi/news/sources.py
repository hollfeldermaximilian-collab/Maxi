"""Abruf der Nachrichtenquellen für `news.ingest` (Kap. 08, CONTRACTS §10).

Adapter stammen von F-DATA und werden **defensiv** importiert (fehlt ein Modul, erscheint die Quelle mit
Zustand „Adapter nicht verfügbar“ – es wird nichts erfunden):

* `mi.providers.rss.fetch(url, name, lang)` – RSS/Atom (Feeds aus settings_store `rss_feeds`)
* `mi.providers.finnhub.general_news(category)`, `company_news(symbol, from, to)`, `peers(symbol)`
* `mi.providers.youtube.channel_rss(channel_id)` (öffentlicher Kanal-RSS), `channel_videos(channel_id)`,
  `search_videos(query)`, `video_details(ids)` (offizielle Data API v3, `YOUTUBE_API_KEY`)
* `mi.providers.podcasts.fetch(url, name, lang)` – Podcast-/Blog-/Newsletter-RSS
* `mi.providers.reddit.subreddit_posts(name, limit)` – nur offizielle API, standardmäßig aus

Abrufintervalle richten sich nach Lizenz/Kontingent (`INTERVALS`); jede Quelle führt einen
`NewsFeedState`. Ab 5 Fehlern in Folge wird ein Datenalarm ausgelöst (dedupliziert je Quelle).
Fehlermeldungen werden von Schlüsseln bereinigt, bevor sie gespeichert werden.
"""
from __future__ import annotations

import importlib
import logging
import re
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from functools import partial
from types import ModuleType
from typing import Any

from sqlalchemy.orm import Session

from .. import settings_store
from ..models import utcnow
from ..models_news import NewsFeedState
from . import config as news_config
from .pipeline import ingest_items
from .text import fold

log = logging.getLogger(__name__)

# Mindestabstände je Quellenart in Sekunden (Lizenz/Kontingent, Höflichkeit gegenüber Feeds)
INTERVALS = {
    "rss": 300,
    "finnhub_general": 180,  # Finnhub Free: 60 Aufrufe/Minute
    "finnhub_company": 900,
    "youtube_rss": 900,  # öffentlicher Kanal-RSS, ohne Kontingent
    "youtube_api": 3600,  # channelVideos über Data API (Kontingent schonen)
    "youtube_search": 21600,  # search.list kostet 100 Einheiten → höchstens alle 6 h je Begriff
    "podcast": 3600,
    "reddit": 900,
}
MIN_INTERVAL = 60
ERROR_ALERT_AFTER = 5
_YT_CHANNEL = re.compile(r"^UC[0-9A-Za-z_-]{22}$")
_SECRET_PARAM = re.compile(r"((?:key|token|api_key|apikey|access_token|client_secret)=)[^&\s'\"]+", re.I)


def sanitize_error(exc: BaseException | str) -> str:
    """Fehlertext ohne Schlüssel/Token (z. B. `?key=` in YouTube-URLs)."""
    msg = str(exc) if not isinstance(exc, str) else exc
    msg = _SECRET_PARAM.sub(r"\1***", msg)
    for name in ("YOUTUBE_API_KEY", "FINNHUB_API_KEY", "REDDIT_CLIENT_SECRET"):
        try:
            val = settings_store.get_secret(name)
        except Exception:  # noqa: BLE001 – unbekannter Schlüssel / keine DB
            val = None
        if val and len(val) >= 6:
            msg = msg.replace(val, "***")
    return (type(exc).__name__ + ": " if not isinstance(exc, str) else "") + msg[:480]


def adapter(name: str) -> ModuleType | None:
    """Importiert `mi.providers.<name>` oder gibt None zurück (Adapter noch nicht vorhanden)."""
    try:
        return importlib.import_module(f"mi.providers.{name}")
    except ImportError:
        return None


def _enabled(provider: str) -> bool:
    try:
        return settings_store.provider_enabled(provider)
    except Exception:  # noqa: BLE001
        return False


def _secret(name: str) -> str | None:
    try:
        return settings_store.get_secret(name)
    except Exception:  # noqa: BLE001
        return None


def _is_not_configured(exc: BaseException) -> bool:
    return type(exc).__name__ == "NotConfigured"


# --------------------------------------------------------------------------- Quellenbeschreibung
@dataclass
class SourceSpec:
    key: str
    name: str
    provider: str
    license: str
    interval: int
    fetch: Callable[[], list[dict]] | None  # None → Adapter/Konfiguration fehlt (reason)
    reason: str | None = None
    ingest: dict[str, Any] = field(default_factory=dict)  # weitere Argumente für ingest_items
    normalize: Callable[[dict], dict | None] | None = None


def _interval(value: Any, default: int) -> int:
    try:
        v = int(value)
    except (TypeError, ValueError):
        return default
    return max(MIN_INTERVAL, v)


def _rss_specs() -> list[SourceSpec]:
    feeds = settings_store.get("rss_feeds") or []
    mod = adapter("rss")
    enabled = _enabled("rss")
    out: list[SourceSpec] = []
    for f in feeds:
        if not isinstance(f, dict) or not f.get("url") or f.get("enabled") is False:
            continue
        url, name, lang = str(f["url"]), str(f.get("name") or f["url"]), f.get("lang") or f.get("language")
        reason = None
        fetch = None
        if not enabled:
            reason = "Anbieter rss deaktiviert"
        elif mod is None or not hasattr(mod, "fetch"):
            reason = "Adapter nicht verfügbar (mi.providers.rss)"
        else:
            fetch = partial(mod.fetch, url, name, lang)
        out.append(SourceSpec(
            key=f"rss:{url}"[:160], name=name, provider="rss", license=str(f.get("license") or "public"),
            interval=_interval(f.get("interval_seconds"), INTERVALS["rss"]), fetch=fetch, reason=reason,
            ingest={"default_source": name, "language": lang, "media_type": f.get("media_type"), "feed_url": url},
        ))
    return out


def _finnhub_general_spec() -> SourceSpec:
    mod = adapter("finnhub")
    reason = None
    if not _enabled("finnhub"):
        reason = "Anbieter finnhub deaktiviert"
    elif not _secret("FINNHUB_API_KEY"):
        reason = "FINNHUB_API_KEY fehlt"
    elif mod is None or not hasattr(mod, "general_news"):
        reason = "Adapter nicht verfügbar (mi.providers.finnhub)"
    return SourceSpec(key="finnhub:general", name="Finnhub Marktnachrichten", provider="finnhub",
                      license="finnhub", interval=INTERVALS["finnhub_general"],
                      fetch=None if reason else (lambda: mod.general_news("general")), reason=reason,
                      ingest={"default_source": "Finnhub", "language": "en"})


def _yt_item(raw: dict) -> dict | None:
    """Vereinheitlicht YouTube-Einträge (RSS oder API) auf das News-Schema; nur Metadaten."""
    if not isinstance(raw, dict):
        return None
    vid = raw.get("video_id") or (raw.get("id") if isinstance(raw.get("id"), str) else None)
    url = raw.get("url") or raw.get("link") or (f"https://www.youtube.com/watch?v={vid}" if vid else None)
    channel = raw.get("channel_title") or raw.get("channel") or raw.get("author") or raw.get("source")
    out = dict(raw)
    out.update({
        "url": url,
        "title": raw.get("title"),
        "summary": raw.get("summary") or raw.get("description"),
        "published_at": raw.get("published_at") or raw.get("published"),
        "source": raw.get("source") or channel or "YouTube",
        "author": raw.get("author") or channel,
        "channel_id": raw.get("channel_id"),
        "media_type": "video",
    })
    return out


class ChannelMismatch(ValueError):
    pass


def _expect_channel(fetch, expect: str) -> list[dict]:
    """Schutz für vorbelegte Kanäle: Gehört der Feed nicht zum erwarteten Sender, wird nichts übernommen."""
    rows = fetch()
    want = fold(expect)
    ok = [r for r in rows if want in fold(str(r.get("channel_title") or r.get("channel") or r.get("author")
                                              or r.get("source") or ""))]
    if rows and not ok:
        raise ChannelMismatch(f"Kanal gehört nicht zu „{expect}“ – Einträge verworfen")
    return ok


def _youtube_specs() -> list[SourceSpec]:
    cfg = settings_store.get("social_sources") or {}
    channels = [c for c in (cfg.get("youtube_channels") or []) if isinstance(c, dict) and c.get("channel_id")]
    queries = [q for q in (cfg.get("youtube_queries") or []) if isinstance(q, str) and q.strip()]
    if not channels and not queries:
        return []
    mod = adapter("youtube")
    enabled = _enabled("youtube")
    has_key = bool(_secret("YOUTUBE_API_KEY"))
    out: list[SourceSpec] = []
    for c in channels:
        cid, name = str(c["channel_id"]), str(c.get("name") or c["channel_id"])
        reason, fetch, interval = None, None, INTERVALS["youtube_rss"]
        if not enabled:
            reason = "Anbieter youtube deaktiviert"
        elif not _YT_CHANNEL.match(cid):
            reason = "ungültige Kanal-ID"
        elif mod is None:
            reason = "Adapter nicht verfügbar (mi.providers.youtube)"
        elif hasattr(mod, "channel_rss"):
            fetch = partial(mod.channel_rss, cid)
            if c.get("expect"):
                fetch = partial(_expect_channel, fetch, str(c["expect"]))
        elif has_key and hasattr(mod, "channel_videos"):
            fetch, interval = partial(mod.channel_videos, cid), INTERVALS["youtube_api"]
        else:
            reason = "weder Kanal-RSS noch YOUTUBE_API_KEY verfügbar"
        out.append(SourceSpec(key=f"youtube:channel:{cid}", name=f"YouTube: {name}", provider="youtube",
                              license="youtube", interval=interval, fetch=fetch, reason=reason,
                              ingest={"default_source": name, "language": c.get("lang"), "media_type": "video"},
                              normalize=lambda r, c_=cid: (_yt_item({**r, "channel_id": r.get("channel_id") or c_}))))
    for q in queries:
        reason, fetch = None, None
        if not enabled:
            reason = "Anbieter youtube deaktiviert"
        elif not has_key:
            reason = "YOUTUBE_API_KEY fehlt (Suche nur über die offizielle Data API)"
        elif mod is None or not hasattr(mod, "search_videos"):
            reason = "Adapter nicht verfügbar (mi.providers.youtube.search_videos)"
        else:
            fetch = partial(mod.search_videos, q)
        out.append(SourceSpec(key=f"youtube:search:{q.strip().lower()}"[:160], name=f"YouTube-Suche: {q}",
                              provider="youtube", license="youtube", interval=INTERVALS["youtube_search"],
                              fetch=fetch, reason=reason, ingest={"media_type": "video"}, normalize=_yt_item))
    return out


def _podcast_specs() -> list[SourceSpec]:
    cfg = settings_store.get("social_sources") or {}
    feeds = [f for f in (cfg.get("podcast_feeds") or []) if isinstance(f, dict) and f.get("url")]
    if not feeds:
        return []
    mod = adapter("podcasts")
    enabled = _enabled("podcasts")
    out = []
    for f in feeds:
        url, name, lang = str(f["url"]), str(f.get("name") or f["url"]), f.get("lang")
        reason, fetch = None, None
        if not enabled:
            reason = "Anbieter podcasts deaktiviert"
        elif mod is None or not hasattr(mod, "fetch"):
            reason = "Adapter nicht verfügbar (mi.providers.podcasts)"
        else:
            fetch = partial(mod.fetch, url, name, lang)
        out.append(SourceSpec(key=f"podcast:{url}"[:160], name=name, provider="podcast", license="public",
                              interval=_interval(f.get("interval_seconds"), INTERVALS["podcast"]), fetch=fetch,
                              reason=reason, ingest={"default_source": name, "language": lang,
                                                     "media_type": f.get("media_type") or "podcast",
                                                     "feed_url": url}))
    return out


def _reddit_specs() -> list[SourceSpec]:
    cfg = settings_store.get("social_sources") or {}
    subs = [s for s in (cfg.get("reddit_subreddits") or []) if isinstance(s, str) and s.strip()]
    if not subs:
        return []
    mod = adapter("reddit")
    enabled = _enabled("reddit")
    out = []
    for s in subs:
        s = s.strip().removeprefix("r/")
        reason, fetch = None, None
        if not re.fullmatch(r"[A-Za-z0-9_]{2,32}", s):
            reason = "ungültiger Subreddit-Name"
        elif not enabled:
            reason = "Anbieter reddit deaktiviert (Standard; eigene API-Zugangsdaten nötig)"
        elif mod is None or not hasattr(mod, "subreddit_posts"):
            reason = "Adapter nicht verfügbar (mi.providers.reddit)"
        else:
            fetch = partial(mod.subreddit_posts, s, 50)
        out.append(SourceSpec(key=f"reddit:r/{s.lower()}", name=f"Reddit r/{s}", provider="reddit", license="reddit",
                              interval=INTERVALS["reddit"], fetch=fetch, reason=reason,
                              ingest={"default_source": f"r/{s}", "media_type": "forum"}))
    return out


def source_specs() -> list[SourceSpec]:
    """Alle konfigurierten Quellen (auch nicht abrufbare – mit Begründung)."""
    specs: list[SourceSpec] = []
    for build in (_rss_specs, lambda: [_finnhub_general_spec()], _youtube_specs, _podcast_specs, _reddit_specs):
        try:
            specs.extend(build())
        except Exception as e:  # noqa: BLE001 – fehlerhafte Konfiguration darf andere Quellen nicht blockieren
            log.warning("news: Quellenkonfiguration fehlerhaft: %s", sanitize_error(e))
    return specs


# --------------------------------------------------------------------------- Abruf
def _state(db: Session, spec: SourceSpec) -> NewsFeedState:
    st = db.get(NewsFeedState, spec.key)
    if st is None:
        st = NewsFeedState(key=spec.key, name=spec.name[:160], provider=spec.provider, license=spec.license,
                           items_last=0, items_new_last=0, consecutive_errors=0)
        db.add(st)
    else:
        st.name, st.provider, st.license = spec.name[:160], spec.provider, spec.license
    return st


def _due(st: NewsFeedState, interval: int, now: datetime) -> bool:
    return st.last_fetch_at is None or st.last_fetch_at <= now - timedelta(seconds=interval)


def _error_alert(db: Session, st: NewsFeedState) -> None:
    if (st.consecutive_errors or 0) < ERROR_ALERT_AFTER:
        return
    try:
        from ..alerts.notify import raise_alert
        raise_alert(db, category="daten", kind="news_feed", priority="normal",
                    title=f"Nachrichtenquelle gestört: {st.name}",
                    message=f"{st.consecutive_errors} Abrufe in Folge fehlgeschlagen. Letzter Fehler: {st.error}",
                    dedupe_key=f"newsfeed:{st.key}", data={"key": st.key, "provider": st.provider},
                    cooldown_minutes=24 * 60)
    except Exception as e:  # noqa: BLE001
        log.warning("news: Datenalarm nicht möglich: %s", e)


def run_source(db: Session, spec: SourceSpec, *, now: datetime | None = None, force: bool = False) -> dict:
    now = now or utcnow()
    st = _state(db, spec)
    if spec.fetch is None:
        st.error = spec.reason
        return {"key": spec.key, "status": "nicht_verfuegbar", "reason": spec.reason}
    if not force and not _due(st, spec.interval, now):
        return {"key": spec.key, "status": "nicht_faellig"}
    st.last_fetch_at = now
    try:
        raw_items = spec.fetch() or []
    except Exception as e:  # noqa: BLE001 – jede Quelle einzeln absichern
        if _is_not_configured(e):
            st.error = sanitize_error(str(e))
            return {"key": spec.key, "status": "nicht_konfiguriert", "reason": st.error}
        st.error = sanitize_error(e)
        st.consecutive_errors = (st.consecutive_errors or 0) + 1
        _error_alert(db, st)
        return {"key": spec.key, "status": "fehler", "error": st.error}
    items: list[dict] = []
    for r in raw_items if isinstance(raw_items, list) else []:
        if not isinstance(r, dict):
            continue
        item = spec.normalize(r) if spec.normalize else r
        if item:
            items.append(item)
    stats = ingest_items(db, items, provider=spec.provider, license=spec.license, now=now,
                         **{k: v for k, v in spec.ingest.items() if k != "instrument_ids"},
                         instrument_ids=spec.ingest.get("instrument_ids"))
    st.last_ok_at = now
    st.items_last = len(items)
    st.items_new_last = stats.new
    st.error = None
    st.consecutive_errors = 0
    return {"key": spec.key, "status": "ok", **stats.as_dict(), "new_ids": stats.new_ids}


def ingest_all(db: Session, *, now: datetime | None = None, force: bool = False,
               only: Callable[[SourceSpec], bool] | None = None) -> dict:
    now = now or utcnow()
    results = []
    new_ids: list[int] = []
    for spec in source_specs():
        if only and not only(spec):
            continue
        try:
            with db.begin_nested():
                res = run_source(db, spec, now=now, force=force)
        except Exception as e:  # noqa: BLE001
            res = {"key": spec.key, "status": "fehler", "error": sanitize_error(e)}
        results.append(res)
        new_ids.extend(res.get("new_ids") or [])
    return {"sources": len(results), "new": len(new_ids), "new_ids": new_ids[:500],
            "ok": sum(1 for r in results if r["status"] == "ok"),
            "errors": sum(1 for r in results if r["status"] == "fehler"), "results": results}


# --------------------------------------------------------------------------- Unternehmensnachrichten
def company_news(db: Session, instrument_ids: list[int], *, now: datetime | None = None,
                 max_calls: int | None = None) -> dict:
    """Finnhub-Unternehmensnachrichten für Watchlist/Portfolio (rotierend, Kontingent schonend)."""
    from ..data import read as dread
    from ..models import Instrument

    now = now or utcnow()
    max_calls = max_calls or int(news_config.get().get("company_news_max_per_run", 25))
    mod = adapter("finnhub")
    if not _enabled("finnhub") or not _secret("FINNHUB_API_KEY") or mod is None \
            or not hasattr(mod, "company_news"):
        return {"status": "nicht_verfuegbar", "calls": 0, "new": 0}
    calls, new_ids, errors = 0, [], 0
    states = {}
    for iid in instrument_ids:
        st = db.get(NewsFeedState, f"finnhub:company:{iid}")
        states[iid] = st.last_fetch_at if st and st.last_fetch_at else datetime.min
    for iid in sorted(instrument_ids, key=lambda i: states[i]):
        if calls >= max_calls:
            break
        inst = db.get(Instrument, iid)
        if inst is None:
            continue
        sym = dread.provider_symbol(db, iid, "finnhub")
        if not sym and hasattr(mod, "symbol_for"):
            sym = mod.symbol_for(inst.ticker, inst.asset_class, inst.region)
        if not sym:
            continue
        frm, to = (now - timedelta(days=3)).date(), now.date()
        spec = SourceSpec(key=f"finnhub:company:{iid}", name=f"Finnhub {sym}", provider="finnhub", license="finnhub",
                          interval=INTERVALS["finnhub_company"],
                          fetch=(lambda s=sym, a=frm, b=to: mod.company_news(s, a, b)),
                          ingest={"default_source": "Finnhub", "language": "en", "instrument_ids": [iid]})
        st = _state(db, spec)
        if not _due(st, spec.interval, now):
            continue
        calls += 1
        with db.begin_nested():
            res = run_source(db, spec, now=now)
        if res["status"] == "fehler":
            errors += 1
        new_ids.extend(res.get("new_ids") or [])
    return {"status": "ok", "calls": calls, "new": len(new_ids), "errors": errors, "new_ids": new_ids[:500]}


def feed_states(db: Session) -> list[dict]:
    from sqlalchemy import select

    rows = db.scalars(select(NewsFeedState).order_by(NewsFeedState.provider, NewsFeedState.name)).all()
    return [{
        "key": r.key, "name": r.name, "provider": r.provider, "license": r.license,
        "last_fetch_at": r.last_fetch_at.isoformat() + "Z" if r.last_fetch_at else None,
        "last_ok_at": r.last_ok_at.isoformat() + "Z" if r.last_ok_at else None,
        "items_last": r.items_last, "items_new_last": r.items_new_last, "error": r.error,
        "consecutive_errors": r.consecutive_errors,
    } for r in rows]
