"""Quellenregister und Trefferbilanz (§10).

* `touch(db, news)` pflegt je Quelle Anzahl, letzte Sichtung, Quellen-Seriosität.
* `record_claim(db, news)` legt erkennbare Kursaussagen aus Meinungsquellen (Video, Social,
  Forum, Podcast, Blog, Newsletter) als UNVERÄNDERLICHE Prognose an
  (`predictions`, source="quelle", ref_id=news.id, Horizont 1 Monat). Ausgewertet wird
  generisch von F-RANKING; ohne vorhandenen Kurs wird nichts angelegt (kein erfundener Startkurs).
* `update_track_records(db)` berechnet aus ausgewerteten Prognosen die Trefferquote je Quelle.
"""
from __future__ import annotations

import re
from collections import defaultdict
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import News, Prediction, utcnow
from ..models_news import NewsSource
from . import credibility
from .text import fold

CLAIM_MODEL_VERSION = "news-claims-v1"
_UP = re.compile(r"(wird (stark |deutlich |massiv )?(steigen|explodieren|durchstarten|zulegen)|kursziel|"
                 r"verdoppel\w*|verdreifach\w*|kaufen!|jetzt kaufen|kaufchance|kaufsignal|"
                 r"will (rise|soar|explode|double|go up|rally)|price target|to the moon|buy now|strong buy|"
                 r"undervalued|unterbewertet|nachkaufen|rakete)", re.I)
_DOWN = re.compile(r"(wird (stark |deutlich |massiv )?(fallen|crashen|abstürzen|einbrechen|sinken)|"
                   r"verkaufen!|jetzt verkaufen|verkaufssignal|crash kommt|short|leerverkauf\w*|"
                   r"will (fall|crash|collapse|drop|go down|tank)|sell now|strong sell|overvalued|überbewertet|"
                   r"blase platzt|bubble)", re.I)
_TARGET = re.compile(r"(?:kursziel|price target|ziel(?:kurs)?|target)\s*(?:von|of|bei|at|:)?\s*\$?€?\s*"
                     r"(\d{1,6}(?:[.,]\d{1,2})?)", re.I)


def touch(db: Session, n: News) -> NewsSource | None:
    if not n.source_key:
        return None
    reg = db.get(NewsSource, n.source_key)
    if reg is None:
        reg = NewsSource(source_key=n.source_key, name=n.source, media_type=n.media_type, provider=n.provider,
                         first_seen=utcnow(), articles=0, factors=[])
        db.add(reg)
    reg.articles = (reg.articles or 0) + 1
    reg.last_seen = utcnow()
    reg.name = reg.name or n.source
    reg.media_type = n.media_type or reg.media_type
    if n.credibility is not None:
        prev = reg.avg_article_score
        reg.avg_article_score = round(n.credibility if prev is None else 0.8 * prev + 0.2 * n.credibility, 1)
    base = credibility.rate(db, source_key=n.source_key, media_type=n.media_type, source=n.source,
                            author=n.author, text=None, url=n.url)
    reg.score, reg.label, reg.factors = base["score"], base["label"], base["factors"]
    db.flush()
    return reg


def detect_claim(text: str) -> dict | None:
    up, down = bool(_UP.search(text)), bool(_DOWN.search(text))
    if up == down:  # keine oder widersprüchliche Aussage
        return None
    target = None
    m = _TARGET.search(text)
    if m:
        try:
            target = float(m.group(1).replace(",", "."))
        except ValueError:
            target = None
    excerpt = (_UP.search(text) or _DOWN.search(text)).group(0)
    return {"direction": 1 if up else -1, "target": target, "claim": excerpt}


def record_claim(db: Session, n: News) -> Prediction | None:
    if n.media_type not in credibility.OPINION_TYPES or len(n.instrument_ids or []) != 1:
        return None
    claim = detect_claim(f"{n.title}. {n.summary or ''}")
    if claim is None:
        return None
    iid = int(n.instrument_ids[0])
    exists = db.scalar(select(Prediction.id).where(Prediction.source == "quelle", Prediction.ref_id == n.id,
                                                   Prediction.instrument_id == iid))
    if exists is not None:
        return None
    from ..data import read

    price = read.last_price(db, iid)
    if price is None:
        return None
    created = utcnow()
    p = Prediction(source="quelle", ref_id=n.id, instrument_id=iid, created_at=created, horizon="1m",
                   due_at=created + timedelta(days=30), start_price=float(price),
                   expectation={**claim, "source_key": n.source_key, "news_id": n.id, "media_type": n.media_type,
                                "hinweis": "Automatisch erkannte Kursaussage einer Quelle (für Trefferbilanz)"},
                   model_version=CLAIM_MODEL_VERSION, status="offen")
    db.add(p)
    db.flush()
    return p


def update_track_records(db: Session) -> dict:
    rows = db.scalars(select(Prediction).where(Prediction.source == "quelle")).all()
    stats: dict[str, dict] = defaultdict(lambda: {"hits": 0, "misses": 0, "open": 0, "neutral": 0})
    for p in rows:
        key = (p.expectation or {}).get("source_key")
        if not key:
            continue
        s = stats[key]
        if p.status == "treffer":
            s["hits"] += 1
        elif p.status == "fehler":
            s["misses"] += 1
        elif p.status == "offen":
            s["open"] += 1
        else:
            s["neutral"] += 1
    for key, s in stats.items():
        reg = db.get(NewsSource, key)
        if reg is None:
            continue
        total = s["hits"] + s["misses"]
        reg.hits, reg.misses, reg.open_predictions, reg.predictions_total = s["hits"], s["misses"], s["open"], total
        reg.hit_rate = round(s["hits"] / total, 4) if total else None
        base = credibility.rate(db, source_key=key, media_type=reg.media_type, source=reg.name, url=None)
        reg.score, reg.label, reg.factors = base["score"], base["label"], base["factors"]
    db.flush()
    return {"sources": len(stats)}


def source_view(reg: NewsSource, override: dict | None = None) -> dict:
    return {
        "source_key": reg.source_key, "name": reg.name, "media_type": reg.media_type,
        "media_type_label": credibility.MEDIA_TYPE_LABELS.get(reg.media_type or "", "unbekannt"),
        "provider": reg.provider, "score": reg.score, "label": reg.label, "factors": reg.factors or [],
        "avg_article_score": reg.avg_article_score, "articles": reg.articles,
        "track_record": {"evaluated": reg.predictions_total, "hits": reg.hits, "misses": reg.misses,
                         "open": reg.open_predictions, "hit_rate": reg.hit_rate},
        "override": override, "note": reg.note,
        "first_seen": reg.first_seen.isoformat() + "Z" if reg.first_seen else None,
        "last_seen": reg.last_seen.isoformat() + "Z" if reg.last_seen else None,
        "signal_eligible": credibility.signal_eligible(reg.score),
        "name_folded": fold(reg.name or ""),
    }
