"""Lesefunktionen und JSON-Darstellung von Nachrichten (Vertrag §5: `latest`)."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.orm import Session

from ..models import Instrument, News, NewsCluster
from ..util import iso
from .credibility import MEDIA_TYPE_LABELS

INFO_TYPE_LABELS = {"bestaetigt": "Bestätigte Meldung", "geruecht": "Gerücht", "meinung": "Meinung",
                    "prognose": "Prognose"}


def ts_expr():
    return func.coalesce(News.published_at, News.received_at)


def json_int_contains(col, value: int):
    """Exakter Test „Zahl in JSON-Liste“ über Textmuster (SQLite und PostgreSQL, mit/ohne Leerzeichen)."""
    v = int(value)
    txt = cast(col, String)
    pats = [f"[{v}]", f"[{v},%", f"[{v} ,%", f"%,{v},%", f"%, {v},%", f"%,{v}]", f"%, {v}]"]
    return or_(*[txt.like(p) for p in pats])


def json_str_contains(col, value: str):
    """Exakter Test „Zeichenkette in JSON-Liste“ (Anführungszeichen begrenzen den Wert)."""
    safe = str(value).replace("\\", "").replace('"', "").replace("%", "").replace("_", "\\_")
    return cast(col, String).like(f'%"{safe}"%', escape="\\")


def instrument_filter(q, instrument_id: int):
    return q.where(json_int_contains(News.instrument_ids, instrument_id))


def news_view(n: News, instruments: dict[int, Instrument] | None = None, cluster: NewsCluster | None = None) -> dict:
    instruments = instruments or {}
    rf = dict(n.relevance_factors or {})
    return {
        "id": n.id,
        "title": n.title,
        "url": n.url,
        "summary": n.summary,
        "summary_kind": "quelltext",
        "ai_summary": n.ai_summary,
        "source": n.source,
        "source_key": n.source_key,
        "author": n.author,
        "provider": n.provider,
        "license": n.license,
        "media_type": n.media_type,
        "media_type_label": MEDIA_TYPE_LABELS.get(n.media_type or "", "unbekannt"),
        "language": n.language,
        "published_at": iso(n.published_at),
        "received_at": iso(n.received_at),
        "time_known": n.published_at is not None,
        "instrument_ids": list(n.instrument_ids or []),
        "instruments": [{"id": i, "ticker": instruments[i].ticker, "name": instruments[i].name}
                        for i in (n.instrument_ids or []) if i in instruments],
        "sectors": list(n.sectors or []),
        "topics": list(n.topics or []),
        "sentiment": n.sentiment,
        "sentiment_label": n.sentiment_label,
        "relevance": n.relevance,
        "relevance_factors": {k: rf.get(k) for k in ("neuigkeit", "exposition", "glaubwuerdigkeit",
                                                     "ereignisgroesse", "ereignisbegriffe")},
        "info_type": n.info_type,
        "info_type_label": INFO_TYPE_LABELS.get(n.info_type or "", None),
        "credibility": {"score": n.credibility, "label": n.credibility_label or "unbekannt",
                        "factors": (n.credibility_factors or {}).get("factors", []),
                        "cluster_confirmed": (n.credibility_factors or {}).get("cluster_confirmed", False),
                        "signal_eligible": bool(rf.get("signalfaehig", False))},
        "impact": n.impact,
        "analyzed_by": n.analyzed_by,
        "analysis_kind": ("modell" if (n.analyzed_by or "").startswith("modell:") else
                          ("regel" if n.analyzed_by else "ausstehend")),
        "cluster_id": n.cluster_id,
        "cluster_size": cluster.article_count if cluster else None,
        "flags": {"injection_verdacht": bool(rf.get("injection_verdacht")),
                  "zeitstempel_unplausibel": rf.get("zeitstempel_unplausibel")},
    }


def views(db: Session, rows: list[News]) -> list[dict]:
    ids = {i for n in rows for i in (n.instrument_ids or [])}
    insts = {i.id: i for i in db.scalars(select(Instrument).where(Instrument.id.in_(ids))).all()} if ids else {}
    cids = {n.cluster_id for n in rows if n.cluster_id}
    clusters = {c.id: c for c in db.scalars(select(NewsCluster).where(NewsCluster.id.in_(cids))).all()} if cids else {}
    return [news_view(n, insts, clusters.get(n.cluster_id)) for n in rows]


def latest(db: Session, instrument_id: int | None = None, limit: int = 20, since: datetime | None = None) -> list[dict]:
    q = select(News)
    if since is not None:
        q = q.where(ts_expr() >= since)
    if instrument_id is not None:
        q = instrument_filter(q, instrument_id)
    rows = list(db.scalars(q.order_by(ts_expr().desc(), News.id.desc()).limit(limit)))
    return views(db, rows)


def cluster_view(c: NewsCluster, instruments: dict[int, Instrument] | None = None) -> dict:
    instruments = instruments or {}
    data = dict(c.data or {})
    return {
        "id": c.id, "title": c.title, "summary": c.summary, "article_count": c.article_count,
        "first_seen": iso(c.first_seen), "last_seen": iso(c.last_seen),
        "instrument_ids": list(c.instrument_ids or []),
        "instruments": [{"id": i, "ticker": instruments[i].ticker, "name": instruments[i].name}
                        for i in (c.instrument_ids or []) if i in instruments],
        "event_families": data.get("families", []),
        "sources": data.get("sources", []),
        "confirmed_by_reputable": bool(data.get("reputable_ids")),
        "max_relevance": data.get("max_relevance"),
    }


def theme_view(th, instruments: dict[int, Instrument] | None = None, detail: bool = False) -> dict:
    instruments = instruments or {}
    data = dict(th.data or {})
    companies = [{**c, "ticker": instruments[c["instrument_id"]].ticker, "name": instruments[c["instrument_id"]].name}
                 if c.get("instrument_id") in instruments else c for c in data.get("companies", [])]
    out = {
        "id": th.id, "key": th.key, "label": th.label, "seed": th.seed,
        "origin": "vordefiniert" if th.seed else "automatisch erkannt",
        "status": th.status, "active": th.active, "terms": list(th.terms or [])[:20],
        "first_seen": iso(th.first_seen), "last_seen": iso(th.last_seen),
        "article_count_7d": th.article_count_7d, "article_count_prev_7d": th.article_count_prev_7d,
        "growth": th.growth, "sentiment_avg": th.sentiment_avg,
        "companies": companies[: (12 if detail else 5)],
        "clusters": data.get("clusters"), "source_count": len(data.get("sources", [])),
        "counterarguments_count": len(data.get("counterarguments", [])),
    }
    if detail:
        out.update({"sources": data.get("sources", []), "counterarguments": data.get("counterarguments", []),
                    "top_articles": data.get("top_articles", []),
                    "discovery": None if th.seed else {k: data.get(k) for k in (
                        "herkunft", "entdeckt_am", "begriffe", "artikel_im_fenster", "quellen", "hinweis")}})
    return out
