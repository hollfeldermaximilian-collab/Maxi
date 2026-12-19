"""Faktor-Scores "Stimmung" und "Nachrichten" (Kap. 09, Vertrag §5).

* Je Ereigniscluster zählt nur EINE Meldung (die relevanteste) – Syndikation verzerrt nicht.
* Nur Beiträge ab Mindestseriosität (`credibility.min_score_for_signals`) zählen.
* Seriosität und Relevanz gewichten; jüngere Meldungen zählen stärker (Halbwertszeit 3 Tage).
* Zu wenig Daten → None (keine neutrale Ersatzbewertung).
"""
from __future__ import annotations

import math
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import News, utcnow
from ..scoring.types import FactorScore
from . import credibility
from .read import instrument_filter, ts_expr

HALF_LIFE_DAYS = 3.0
MIN_CLUSTERS_SENTIMENT = 3


def _articles(db: Session, iid: int, since: datetime) -> list[News]:
    q = instrument_filter(select(News).where(ts_expr() >= since, News.analyzed_by.is_not(None)), iid)
    rows = [n for n in db.scalars(q).all() if iid in (n.instrument_ids or [])]
    min_score = credibility.min_score_for_signals()
    rows = [n for n in rows if n.credibility is not None and n.credibility >= min_score
            and not (n.relevance_factors or {}).get("injection_verdacht")]
    best: dict[int, News] = {}
    for n in rows:
        key = n.cluster_id or -n.id
        if key not in best or (n.relevance or 0) > (best[key].relevance or 0):
            best[key] = n
    return list(best.values())


def _recency(n: News, now: datetime) -> float:
    t = n.published_at or n.received_at or now
    age = max(0.0, (now - t).total_seconds() / 86400.0)
    return 0.5 ** (age / HALF_LIFE_DAYS)


def factor_scores(db: Session, iid: int, now: datetime | None = None) -> dict[str, FactorScore | None]:
    now = now or utcnow()
    return {"sentiment": _sentiment(db, iid, now), "news": _news(db, iid, now)}


def _sentiment(db: Session, iid: int, now: datetime) -> FactorScore | None:
    arts = [n for n in _articles(db, iid, now - timedelta(days=14)) if n.sentiment is not None]
    if len(arts) < MIN_CLUSTERS_SENTIMENT:
        return None
    wsum = vsum = 0.0
    for n in arts:
        w = (n.relevance or 0.1) * ((n.credibility or 0) / 100.0) * _recency(n, now)
        wsum += w
        vsum += w * float(n.sentiment)
    if wsum <= 0:
        return None
    mean = vsum / wsum
    score = max(0.0, min(100.0, 50.0 + 50.0 * mean))
    pos = sum(1 for n in arts if (n.sentiment or 0) >= 0.15)
    neg = sum(1 for n in arts if (n.sentiment or 0) <= -0.15)
    cred = sum(n.credibility or 0 for n in arts) / len(arts)
    tendenz = "positiv" if mean >= 0.15 else ("negativ" if mean <= -0.15 else "ausgeglichen")
    return FactorScore(
        score=round(score, 1),
        reason=f"Nachrichtenstimmung der letzten 14 Tage {tendenz}: {len(arts)} Ereignisse "
               f"({pos} positiv, {neg} negativ), gewichtet nach Relevanz, Seriosität und Aktualität.",
        metrics=[
            {"name": "stimmung_gewichtet", "value": round(mean, 3), "unit": "-1..1", "source": "Nachrichtenanalyse",
             "as_of": now.isoformat() + "Z", "period": "14T"},
            {"name": "ereignisse", "value": len(arts), "unit": "Anzahl", "source": "Nachrichtenanalyse",
             "as_of": now.isoformat() + "Z", "period": "14T"},
            {"name": "mittlere_serioesitaet", "value": round(cred, 1), "unit": "0..100", "source": "Quellenregister",
             "as_of": now.isoformat() + "Z", "period": "14T"},
        ],
        confidence=round(min(1.0, len(arts) / 8.0) * min(1.0, cred / 70.0), 3),
        as_of=now,
    )


def _news(db: Session, iid: int, now: datetime) -> FactorScore | None:
    arts = [n for n in _articles(db, iid, now - timedelta(days=7)) if (n.relevance or 0) >= 0.35
            and n.sentiment is not None]
    if not arts:
        return None
    impact = 0.0
    terms: list[str] = []
    for n in arts:
        size = float((n.relevance_factors or {}).get("ereignisgroesse", 0.2))
        w = (n.relevance or 0) * ((n.credibility or 0) / 100.0) * _recency(n, now)
        impact += math.copysign(1.0, n.sentiment) * size * w if abs(n.sentiment) >= 0.15 else 0.0
        terms += list((n.relevance_factors or {}).get("ereignisbegriffe", []))[:2]
    score = max(0.0, min(100.0, 50.0 + 50.0 * math.tanh(impact * 2.0)))
    richtung = "überwiegend positiv" if impact > 0.05 else ("überwiegend negativ" if impact < -0.05 else "ohne klare Richtung")
    top = ", ".join(dict.fromkeys(terms).keys()) if terms else "keine großen Ereignisse"
    return FactorScore(
        score=round(score, 1),
        reason=f"{len(arts)} relevante Ereignisse in 7 Tagen, {richtung} ({top}).",
        metrics=[
            {"name": "ereignis_impuls", "value": round(impact, 4), "unit": "gewichtet", "source": "Nachrichtenanalyse",
             "as_of": now.isoformat() + "Z", "period": "7T"},
            {"name": "relevante_ereignisse", "value": len(arts), "unit": "Anzahl", "source": "Nachrichtenanalyse",
             "as_of": now.isoformat() + "Z", "period": "7T"},
        ],
        confidence=round(min(1.0, len(arts) / 4.0), 3),
        as_of=now,
    )
