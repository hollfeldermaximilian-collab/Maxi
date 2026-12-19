"""F-NEWS: Nachrichten, Ereigniscluster, Stimmung, Quellenregister, Trend Scout, Unternehmensgraph.

Quellen (Name, URL, Autor) werden immer geliefert (Pflichtenheft Kap. 08); die Oberfläche zeigt sie nur auf
Wunsch (`/me/prefs` → `sources.show`). Jede Meldung trägt eine Seriositätseinordnung (`credibility`) –
eine Einordnung, kein Wahrheitsurteil.
"""
from __future__ import annotations

import re
from collections import defaultdict
from datetime import date, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request
from mi import settings_store
from mi.data.licensing import viewer_sees_all_data
from mi.jobs import enqueue
from mi.models import Instrument, News, NewsCluster, User, utcnow
from mi.models_news import GRAPH_RELATIONS, GraphEdge, NewsSource, NewsTheme, NewsThemeObservation
from mi.news import credibility, graph, registry, sources
from mi.news import read as nread
from mi.news import scoring as nscoring
from mi.news.lexicon import sentiment_label
from mi.util import clean, iso
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..deps import client_ip, get_db, optional_user, require_admin
from ..errors import ApiError, not_found
from ..pagination import Page

PUBLIC_NEWS_FIELDS = ("id", "title", "url", "source", "source_key", "provider", "media_type", "media_type_label",
                      "language", "published_at", "received_at", "time_known", "instrument_ids", "instruments")


def public_news_view(v: dict) -> dict:
    """Öffentliche Sicht: Titel, Quelle, Zeit, Link (keine Zusammenfassungen, Bewertungen, KI-Felder)."""
    out = {k: v.get(k) for k in PUBLIC_NEWS_FIELDS}
    out["restricted"] = True
    return out


router = APIRouter(tags=["Nachrichten"], dependencies=[Depends(optional_user)])

INFO_TYPES = ("bestaetigt", "geruecht", "meinung", "prognose")


def _insts(db: Session, ids) -> dict[int, Instrument]:
    ids = {int(i) for i in ids if i is not None}
    if not ids:
        return {}
    return {i.id: i for i in db.scalars(select(Instrument).where(Instrument.id.in_(ids))).all()}


def _feed_floor() -> float:
    cfg = settings_store.get("credibility") or {}
    try:
        return float(cfg.get("min_score_for_feed") or 0)
    except (TypeError, ValueError):
        return 0.0


def _like(q: str) -> str:
    return "%" + q.replace("\\", "").replace("%", r"\%").replace("_", r"\_") + "%"


# --------------------------------------------------------------------------- Feed
@router.get("/news")
def list_news(
    page: Page = Depends(),
    instrument_id: int | None = Query(None),
    sector: str | None = Query(None, max_length=64),
    topic: str | None = Query(None, max_length=96),
    info_type: Literal["bestaetigt", "geruecht", "meinung", "prognose"] | None = Query(None),
    min_relevance: float | None = Query(None, ge=0, le=1),
    q: str | None = Query(None, max_length=200),
    media_type: str | None = Query(None, max_length=64, description="Kommagetrennt, z. B. video,podcast"),
    provider: str | None = Query(None, max_length=32),
    min_credibility: float | None = Query(None, ge=0, le=100),
    cluster_id: int | None = Query(None),
    hours: int | None = Query(None, ge=1, le=24 * 365),
    collapse: bool = Query(False, description="Je Ereigniscluster nur die relevanteste Meldung"),
    db: Session = Depends(get_db),
):
    if not viewer_sees_all_data():  # öffentlich: Bewertungen sind Eigentümerfunktionen – Filter ignorieren
        info_type, min_relevance, min_credibility, cluster_id, collapse = None, None, None, None, False
    stmt = select(News)
    if instrument_id is not None:
        stmt = nread.instrument_filter(stmt, instrument_id)
    if sector:
        stmt = stmt.where(nread.json_str_contains(News.sectors, sector))
    if topic:
        stmt = stmt.where(nread.json_str_contains(News.topics, topic))
    if info_type:
        stmt = stmt.where(News.info_type == info_type)
    if min_relevance is not None:
        stmt = stmt.where(News.relevance >= min_relevance)
    if media_type:
        types = [t.strip() for t in media_type.split(",") if t.strip() in credibility.MEDIA_TYPES]
        if not types:
            raise ApiError(422, "validierung", "Unbekannter Medientyp",
                           {"allowed": list(credibility.MEDIA_TYPES)})
        stmt = stmt.where(News.media_type.in_(types))
    if provider:
        stmt = stmt.where(News.provider == provider)
    floor = max(float(min_credibility or 0), _feed_floor())
    if floor > 0:
        stmt = stmt.where(News.credibility >= floor)
    if cluster_id is not None:
        stmt = stmt.where(News.cluster_id == cluster_id)
    if hours:
        stmt = stmt.where(nread.ts_expr() >= utcnow() - timedelta(hours=hours))
    if q and q.strip():
        pat = _like(q.strip())
        stmt = stmt.where(or_(News.title.ilike(pat, escape="\\"), News.summary.ilike(pat, escape="\\")))
    if collapse:
        # relevanteste Meldung je Cluster (Meldungen ohne Cluster bleiben einzeln)
        ranked = stmt.subquery()  # Maximum innerhalb der gefilterten Menge bestimmen
        best = (select(ranked.c.cluster_id, func.max(ranked.c.relevance).label("r"))
                .where(ranked.c.cluster_id.is_not(None)).group_by(ranked.c.cluster_id).subquery())
        ids_stmt = (select(ranked.c.id).outerjoin(best, best.c.cluster_id == ranked.c.cluster_id)
                    .where(or_(ranked.c.cluster_id.is_(None), ranked.c.relevance == best.c.r)))
        stmt = select(News).where(News.id.in_(ids_stmt))
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = list(db.scalars(stmt.order_by(nread.ts_expr().desc(), News.id.desc())
                           .offset(page.offset).limit(page.limit + 1)))
    if collapse:  # gleiche Relevanz im Cluster → nur die erste behalten
        seen: set[int] = set()
        uniq = []
        for n in rows:
            if n.cluster_id and n.cluster_id in seen:
                continue
            if n.cluster_id:
                seen.add(n.cluster_id)
            uniq.append(n)
        rows = uniq
    views = nread.views(db, rows)
    if not viewer_sees_all_data():
        views = [public_news_view(v) for v in views]
    out = page.result(views, total)
    out["filters"] = {"min_credibility_effective": floor,
                      "min_score_for_signals": credibility.min_score_for_signals()}
    return clean(out)


@router.get("/news/clusters", dependencies=[Depends(require_admin)])
def list_clusters(
    page: Page = Depends(),
    instrument_id: int | None = Query(None),
    hours: int = Query(72, ge=1, le=24 * 90),
    min_size: int = Query(1, ge=1, le=100),
    db: Session = Depends(get_db),
):
    stmt = select(NewsCluster).where(NewsCluster.last_seen >= utcnow() - timedelta(hours=hours),
                                     NewsCluster.article_count >= min_size)
    if instrument_id is not None:
        stmt = stmt.where(nread.json_int_contains(NewsCluster.instrument_ids, instrument_id))
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = list(db.scalars(stmt.order_by(NewsCluster.article_count.desc(), NewsCluster.last_seen.desc())
                           .offset(page.offset).limit(page.limit + 1)))
    insts = _insts(db, {i for c in rows for i in (c.instrument_ids or [])})
    items = [nread.cluster_view(c, insts) for c in rows]
    # Leitmeldung je Cluster (relevanteste)
    cids = [c.id for c in rows]
    if cids:
        lead: dict[int, News] = {}
        for n in db.scalars(select(News).where(News.cluster_id.in_(cids))):
            cur = lead.get(n.cluster_id)
            if cur is None or (n.relevance or 0) > (cur.relevance or 0):
                lead[n.cluster_id] = n
        lead_views = dict(zip(lead.keys(), nread.views(db, list(lead.values())), strict=True))
        for it in items:
            it["lead"] = lead_views.get(it["id"])
    return clean(page.result(items, total))


@router.get("/news/clusters/{cluster_id}", dependencies=[Depends(require_admin)])
def get_cluster(cluster_id: int, db: Session = Depends(get_db)):
    c = db.get(NewsCluster, cluster_id)
    if c is None:
        raise not_found("Ereigniscluster")
    rows = list(db.scalars(select(News).where(News.cluster_id == c.id)
                           .order_by(nread.ts_expr().asc(), News.id.asc()).limit(200)))
    view = nread.cluster_view(c, _insts(db, c.instrument_ids or []))
    view["articles"] = nread.views(db, rows)
    view["timeline"] = [{"id": a["id"], "published_at": a["published_at"] or a["received_at"],
                         "credibility": a["credibility"], "info_type": a["info_type"]} for a in view["articles"]]
    return clean(view)


@router.get("/news/sentiment", dependencies=[Depends(require_admin)])
def news_sentiment(
    instrument_id: int | None = Query(None),
    days: int = Query(14, ge=1, le=90),
    db: Session = Depends(get_db),
):
    """Stimmung aus Nachrichten: nur signalfähige Meldungen (Seriosität ≥ Mindestwert), je Cluster eine."""
    since = utcnow() - timedelta(days=days)
    stmt = select(News).where(nread.ts_expr() >= since, News.sentiment.is_not(None))
    if instrument_id is not None:
        stmt = nread.instrument_filter(stmt, instrument_id)
    rows = list(db.scalars(stmt.order_by(nread.ts_expr().desc()).limit(5000)))
    used, excluded = [], 0
    seen_clusters: set[int] = set()
    for n in rows:
        rf = n.relevance_factors or {}
        if not rf.get("signalfaehig") or rf.get("injection_verdacht"):
            excluded += 1
            continue
        if n.cluster_id:
            if n.cluster_id in seen_clusters:
                continue
            seen_clusters.add(n.cluster_id)
        used.append(n)

    def _w(n: News) -> float:
        return max(0.05, (n.relevance or 0.3)) * ((n.credibility or 50) / 100.0)

    daily: dict[date, list[News]] = defaultdict(list)
    for n in used:
        daily[(n.published_at or n.received_at).date()].append(n)
    series = []
    for i in range(days - 1, -1, -1):
        d = (utcnow() - timedelta(days=i)).date()
        items = daily.get(d, [])
        wsum = sum(_w(n) for n in items)
        avg = round(sum(n.sentiment * _w(n) for n in items) / wsum, 3) if wsum else None
        series.append({"date": d.isoformat(), "sentiment": avg, "count": len(items),
                       "positive": sum(1 for n in items if n.sentiment_label == "positiv"),
                       "negative": sum(1 for n in items if n.sentiment_label == "negativ")})
    wsum = sum(_w(n) for n in used)
    overall = round(sum(n.sentiment * _w(n) for n in used) / wsum, 3) if wsum else None
    out: dict = {
        "days": days, "instrument_id": instrument_id, "overall": overall, "label": sentiment_label(overall),
        "articles": len(used), "excluded_low_credibility": excluded, "series": series,
        "method": ("Lexikon-/Modellstimmung je Ereignis (ein Beitrag je Cluster), gewichtet mit Relevanz × "
                   "Seriosität; Beiträge unter der Mindestseriosität fließen nicht ein."),
    }
    if instrument_id is not None:
        fs = nscoring.factor_scores(db, instrument_id)
        out["factor_scores"] = {k: (None if v is None else {"score": v.score, "reason": v.reason,
                                                             "confidence": v.confidence, "metrics": v.metrics})
                                for k, v in fs.items()}
    else:
        by_sector: dict[str, list[News]] = defaultdict(list)
        by_inst: dict[int, list[News]] = defaultdict(list)
        for n in used:
            for s in n.sectors or []:
                by_sector[s].append(n)
            for i in n.instrument_ids or []:
                by_inst[i].append(n)

        def agg(items: list[News]) -> float | None:
            w = sum(_w(n) for n in items)
            return round(sum(n.sentiment * _w(n) for n in items) / w, 3) if w else None

        out["sectors"] = sorted(({"sector": s, "sentiment": agg(v), "count": len(v)} for s, v in by_sector.items()),
                                key=lambda x: -x["count"])[:30]
        ranked = [(i, agg(v), len(v)) for i, v in by_inst.items() if len(v) >= 2]
        insts = _insts(db, [i for i, _, _ in ranked])

        def inst_row(i, s, c):
            inst = insts.get(i)
            return {"instrument_id": i, "ticker": inst.ticker if inst else None, "name": inst.name if inst else None,
                    "sentiment": s, "count": c}

        ranked = [r for r in ranked if r[1] is not None]
        out["most_positive"] = [inst_row(*r) for r in sorted(ranked, key=lambda r: -r[1])[:8] if r[1] > 0]
        out["most_negative"] = [inst_row(*r) for r in sorted(ranked, key=lambda r: r[1])[:8] if r[1] < 0]
        topic_counts: dict[str, int] = defaultdict(int)
        for n in used:
            for t in n.topics or []:
                topic_counts[t] += 1
        out["topics"] = [{"topic": t, "count": c} for t, c in sorted(topic_counts.items(), key=lambda x: -x[1])[:12]]
    return clean(out)


# --------------------------------------------------------------------------- Quellenregister
class SourceOverride(BaseModel):
    score: float | None = Field(default=None, ge=0, le=100, description="None = Übersteuerung entfernen")
    note: str | None = Field(default=None, max_length=500)


def _overrides() -> dict:
    cfg = settings_store.get("credibility") or {}
    ov = cfg.get("overrides") or {}
    return ov if isinstance(ov, dict) else {}


def _ov_view(ov) -> dict | None:
    if isinstance(ov, (int, float)) and not isinstance(ov, bool):
        return {"score": float(ov), "note": None}
    if isinstance(ov, dict) and ov.get("score") is not None:
        return {"score": ov.get("score"), "note": ov.get("note")}
    return None


@router.get("/news/sources", dependencies=[Depends(require_admin)])
def list_sources(
    page: Page = Depends(),
    media_type: str | None = Query(None, max_length=32),
    q: str | None = Query(None, max_length=200),
    sort: Literal["score", "articles", "hit_rate", "last_seen", "name"] = Query("articles"),
    db: Session = Depends(get_db),
):
    stmt = select(NewsSource)
    if media_type:
        stmt = stmt.where(NewsSource.media_type == media_type)
    if q and q.strip():
        pat = _like(q.strip())
        stmt = stmt.where(or_(NewsSource.name.ilike(pat, escape="\\"), NewsSource.source_key.ilike(pat, escape="\\")))
    order = {"score": NewsSource.score.desc(), "articles": NewsSource.articles.desc(),
             "hit_rate": NewsSource.hit_rate.desc(), "last_seen": NewsSource.last_seen.desc(),
             "name": NewsSource.name.asc()}[sort]
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = list(db.scalars(stmt.order_by(order, NewsSource.source_key).offset(page.offset).limit(page.limit + 1)))
    ovs = _overrides()
    items = [registry.source_view(r, _ov_view(ovs.get(r.source_key))) for r in rows]
    for it in items:
        it.pop("name_folded", None)
    out = page.result(items, total)
    cfg = settings_store.get("credibility") or {}
    out["thresholds"] = {"min_score_for_signals": credibility.min_score_for_signals(),
                         "min_score_for_feed": cfg.get("min_score_for_feed", 0),
                         "high": credibility.HIGH, "medium": credibility.MEDIUM}
    out["note"] = "Seriosität ist eine Einordnung, kein Wahrheitsurteil."
    return clean(out)


@router.get("/news/sources/feeds", dependencies=[Depends(require_admin)])
def list_feeds(db: Session = Depends(get_db)):
    """Abrufzustand aller konfigurierten Quellen (RSS, Finnhub, YouTube, Podcasts, Reddit)."""
    states = {s["key"]: s for s in sources.feed_states(db)}
    items = []
    for spec in sources.source_specs():
        st = states.pop(spec.key, None) or {}
        items.append({"key": spec.key, "name": spec.name, "provider": spec.provider, "license": spec.license,
                      "interval_seconds": spec.interval, "available": spec.fetch is not None,
                      "reason": spec.reason, **{k: st.get(k) for k in ("last_fetch_at", "last_ok_at", "items_last",
                                                                       "items_new_last", "error",
                                                                       "consecutive_errors")}})
    company = [s for k, s in states.items() if k.startswith("finnhub:company:")]
    return clean({"items": items, "company_feeds": len(company),
                  "company_errors": sum(1 for s in company if s.get("error")),
                  "providers": {p: settings_store.provider_enabled(p)
                                for p in ("rss", "finnhub", "youtube", "podcasts", "reddit")},
                  "youtube_api_key": bool(settings_store.get_secret("YOUTUBE_API_KEY")),
                  "settings_endpoint": "/v1/settings/social_sources"})


@router.get("/news/sources/youtube/search", dependencies=[Depends(require_admin)])
def youtube_channel_search(q: str = Query(..., min_length=2, max_length=100),
                           user: User = Depends(require_admin)):
    """Kanalsuche über die offizielle YouTube Data API (Suche nach Videos, Kanäle daraus abgeleitet)."""
    mod = sources.adapter("youtube")
    if not settings_store.provider_enabled("youtube"):
        raise ApiError(409, "nicht_konfiguriert", "Anbieter youtube ist deaktiviert")
    if not settings_store.get_secret("YOUTUBE_API_KEY"):
        raise ApiError(409, "nicht_konfiguriert", "YOUTUBE_API_KEY fehlt (Einstellungen › Datenquellen & Schlüssel)")
    if mod is None or not hasattr(mod, "search_videos"):
        raise ApiError(503, "adapter_fehlt", "YouTube-Adapter nicht verfügbar")
    try:
        found = mod.search_videos(q) or []
    except Exception as e:  # noqa: BLE001
        raise ApiError(502, "anbieter_fehler", sources.sanitize_error(e)) from None
    channels: dict[str, dict] = {}
    for v in found:
        if not isinstance(v, dict):
            continue
        cid = v.get("channel_id")
        if not cid or not re.fullmatch(r"UC[0-9A-Za-z_-]{22}", str(cid)):
            continue
        ch = channels.setdefault(cid, {"channel_id": cid, "name": v.get("channel_title") or v.get("channel")
                                       or v.get("author") or cid, "videos": 0, "examples": []})
        ch["videos"] += 1
        if len(ch["examples"]) < 3 and v.get("title"):
            ch["examples"].append(v.get("title"))
    configured = {c.get("channel_id") for c in (settings_store.get("social_sources") or {}).get("youtube_channels", [])
                  if isinstance(c, dict)}
    items = sorted(channels.values(), key=lambda c: -c["videos"])
    for it in items:
        it["configured"] = it["channel_id"] in configured
        it["source_key"] = f"youtube:{it['channel_id']}"
    return {"items": items[:25], "hint": "Hinzufügen über PUT /v1/settings/social_sources (youtube_channels)"}


@router.put("/news/sources/{source_key:path}")
def put_source(source_key: str, body: SourceOverride, request: Request, user: User = Depends(require_admin),
               db: Session = Depends(get_db)):
    if not re.fullmatch(r"[a-z]+:[^\s]{1,150}", source_key):
        raise ApiError(422, "validierung", "Ungültiger Quellenschlüssel")
    cfg = settings_store.get("credibility") or {}
    ovs = dict(cfg.get("overrides") or {})
    if body.score is None:
        ovs.pop(source_key, None)
    else:
        ovs[source_key] = {"score": round(body.score, 1), "note": (body.note or "").strip() or None}
    cfg["overrides"] = ovs
    settings_store.put("credibility", cfg)
    settings_store.clear_cache()
    reg = db.get(NewsSource, source_key)
    if reg is None:
        reg = NewsSource(source_key=source_key, name=source_key.split(":", 1)[1][:160], media_type=None,
                         provider=None, articles=0, factors=[])
        db.add(reg)
    reg.override_score = body.score
    if body.note is not None:
        reg.note = body.note.strip() or None
    base = credibility.rate(db, source_key=source_key, media_type=reg.media_type, source=reg.name, url=None)
    reg.score, reg.label, reg.factors = base["score"], base["label"], base["factors"]
    try:
        from mi.platform.audit import audit

        audit(db, "news.source_override", user_id=user.id, target=source_key, ip=client_ip(request),
              score=body.score)
    except ImportError:  # pragma: no cover
        pass
    enqueue(db, "news.reanalyze", {"source_key": source_key, "days": 14},
            idem_key=f"news.reanalyze:{source_key}@{utcnow().strftime('%Y-%m-%dT%H:%M')}")
    db.commit()
    return clean(registry.source_view(reg, _ov_view(ovs.get(source_key))) | {"reanalysis": "eingereiht"})


@router.post("/news/ingest")
def trigger_ingest(user: User = Depends(require_admin), db: Session = Depends(get_db)):
    j = enqueue(db, "news.ingest", {"force": True})
    db.commit()
    return {"job_id": j.id if j else None, "status": "eingereiht"}


@router.get("/news/{news_id}")
def get_news(news_id: int, db: Session = Depends(get_db)):
    n = db.get(News, news_id)
    if n is None:
        raise not_found("Meldung")
    v = nread.views(db, [n])[0]
    if not viewer_sees_all_data():  # öffentliche Besucher/Nutzer: nur Titel, Quelle, Zeit, Link
        return clean(public_news_view(v))
    rf = n.relevance_factors or {}
    v["relevance_factors_detail"] = {k: rf.get(k) for k in ("neuigkeit", "exposition", "glaubwuerdigkeit",
                                                            "ereignisgroesse", "ereignisbegriffe",
                                                            "ereignisfamilien", "stimmung_details", "version",
                                                            "signalfaehig")}
    v["relevance_formula"] = ("0,30·Neuigkeit + 0,25·Exposition + 0,20·Seriosität + 0,25·Ereignisgröße "
                              "(halbiert bei Injection-Verdacht)")
    if n.cluster_id:
        sib = list(db.scalars(select(News).where(News.cluster_id == n.cluster_id, News.id != n.id)
                              .order_by(nread.ts_expr().asc()).limit(30)))
        v["cluster_articles"] = nread.views(db, sib)
    else:
        v["cluster_articles"] = []
    edges = db.scalars(select(GraphEdge).where(GraphEdge.origin == "nachrichten")
                       .where(nread.json_str_contains(GraphEdge.evidence, f"news:{n.id}"))).all()
    insts = _insts(db, {e.src_instrument_id for e in edges} | {e.dst_instrument_id for e in edges})
    v["relations"] = [graph.edge_view(e, insts) for e in edges]
    v["note"] = "Seriosität ist eine Einordnung, kein Wahrheitsurteil. Zusammenfassungen stammen nur aus dem Quelltext."
    return clean(v)


# --------------------------------------------------------------------------- Trend Scout
@router.get("/trends", dependencies=[Depends(require_admin)])
def list_trends(
    status: Literal["aufkommend", "wachsend", "stabil", "abklingend", "ruhend"] | None = Query(None),
    include_inactive: bool = Query(False),
    origin: Literal["vordefiniert", "automatisch"] | None = Query(None),
    db: Session = Depends(get_db),
):
    stmt = select(NewsTheme)
    if not include_inactive:
        stmt = stmt.where(NewsTheme.active.is_(True))
    if status:
        stmt = stmt.where(NewsTheme.status == status)
    if origin:
        stmt = stmt.where(NewsTheme.seed.is_(origin == "vordefiniert"))
    rows = list(db.scalars(stmt))
    rows.sort(key=lambda t: (-(t.article_count_7d or 0), -(t.growth or 0), t.label))
    insts = _insts(db, {c.get("instrument_id") for t in rows for c in (t.data or {}).get("companies", [])})
    last = db.scalar(select(func.max(NewsTheme.updated_at)))
    return clean({"items": [nread.theme_view(t, insts) for t in rows], "updated_at": iso(last),
                  "note": ("Themen entstehen dynamisch aus Begriffshäufungen über mehrere Quellen und Ereignisse; "
                           "Wachstum = Meldungen der letzten 7 Tage ÷ vorige 7 Tage.")})


@router.get("/trends/{theme_id}", dependencies=[Depends(require_admin)])
def get_trend(theme_id: int, db: Session = Depends(get_db)):
    th = db.get(NewsTheme, theme_id)
    if th is None:
        raise not_found("Thema")
    insts = _insts(db, {c.get("instrument_id") for c in (th.data or {}).get("companies", [])})
    v = nread.theme_view(th, insts, detail=True)
    obs = db.scalars(select(NewsThemeObservation).where(NewsThemeObservation.theme_id == th.id)
                     .order_by(NewsThemeObservation.day.asc())).all()
    v["series"] = [{"date": o.day.isoformat(), "count": o.article_count, "sentiment": o.sentiment_avg} for o in obs]
    stmt = select(News).where(nread.json_str_contains(News.topics, th.key))
    v["articles"] = nread.views(db, list(db.scalars(stmt.order_by(nread.ts_expr().desc()).limit(20))))
    return clean(v)


# --------------------------------------------------------------------------- Unternehmensgraph
class EdgeIn(BaseModel):
    src_instrument_id: int
    dst_instrument_id: int | None = None
    dst_label: str | None = Field(default=None, max_length=160)
    relation: str = Field(max_length=24)
    source: str = Field(min_length=3, max_length=300, description="Beleg (z. B. Geschäftsbericht-URL)")
    note: str | None = Field(default=None, max_length=500)
    uncertainty: float | None = Field(default=None, ge=0, le=1)
    valid_from: date | None = None
    valid_to: date | None = None


@router.get("/graph/{instrument_id}", dependencies=[Depends(require_admin)])
def get_graph(instrument_id: int, depth: int = Query(2, ge=1, le=3),
              include_unconfirmed: bool = Query(True), db: Session = Depends(get_db)):
    if db.get(Instrument, instrument_id) is None:
        raise not_found("Instrument")
    return clean(graph.neighborhood(db, instrument_id, depth=depth, include_unconfirmed=include_unconfirmed))


@router.post("/graph/edges", status_code=201)
def post_edge(body: EdgeIn, request: Request, user: User = Depends(require_admin), db: Session = Depends(get_db)):
    if body.relation not in GRAPH_RELATIONS or body.relation == "co_mention":
        raise ApiError(422, "validierung", "Unbekannte Beziehungsart",
                       {"allowed": [r for r in GRAPH_RELATIONS if r != "co_mention"]})
    if db.get(Instrument, body.src_instrument_id) is None:
        raise not_found("Instrument")
    if body.dst_instrument_id is not None and db.get(Instrument, body.dst_instrument_id) is None:
        raise not_found("Ziel-Instrument")
    if body.dst_instrument_id is None and not (body.dst_label or "").strip():
        raise ApiError(422, "validierung", "Ziel (Instrument oder Bezeichnung) fehlt")
    if body.valid_from and body.valid_to and body.valid_to < body.valid_from:
        raise ApiError(422, "validierung", "Gültig-bis liegt vor Gültig-ab")
    try:
        e = graph.add_edge(db, src=body.src_instrument_id, dst=body.dst_instrument_id,
                           dst_label=(body.dst_label or "").strip() or None, relation=body.relation,
                           origin="manuell", source=body.source.strip(), note=body.note,
                           uncertainty=body.uncertainty, valid_from=body.valid_from, valid_to=body.valid_to)
    except ValueError as ex:
        raise ApiError(422, "validierung", str(ex)) from None
    try:
        from mi.platform.audit import audit

        audit(db, "graph.edge_add", user_id=user.id, target=str(e.id), ip=client_ip(request), relation=body.relation)
    except ImportError:  # pragma: no cover
        pass
    db.commit()
    return clean(graph.edge_view(e, _insts(db, [e.src_instrument_id, e.dst_instrument_id])))


@router.delete("/graph/edges/{edge_id}")
def delete_edge(edge_id: int, request: Request, user: User = Depends(require_admin), db: Session = Depends(get_db)):
    e = db.get(GraphEdge, edge_id)
    if e is None:
        raise not_found("Beziehung")
    if e.origin != "manuell":
        raise ApiError(409, "nicht_loeschbar", "Nur manuell angelegte Beziehungen können gelöscht werden")
    db.delete(e)
    try:
        from mi.platform.audit import audit

        audit(db, "graph.edge_delete", user_id=user.id, target=str(edge_id), ip=client_ip(request))
    except ImportError:  # pragma: no cover
        pass
    db.commit()
    return {"deleted": edge_id}
