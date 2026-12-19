"""Lesefunktionen des Ranking-Bereichs (Vertrag CONTRACTS §5).

    latest_score(db, instrument_id) -> dict | None
    latest_ranking(db, list_kind) -> dict | None
"""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..data import read as dread
from ..models import Instrument, Ranking, Score
from ..util import clean
from .engine import DISCLAIMER
from .lists import LIST_LABELS, RULES
from .types import FACTOR_LABELS, RATING_LABELS


def latest_score_row(db: Session, instrument_id: int) -> Score | None:
    return db.scalar(select(Score).where(Score.instrument_id == instrument_id, Score.is_latest.is_(True))
                     .order_by(Score.as_of.desc()).limit(1))


def score_to_dict(s: Score) -> dict:
    comps = dict(s.components or {})
    meta = comps.pop("_meta", {}) or {}
    return clean({
        "id": s.id, "instrument_id": s.instrument_id, "as_of": s.as_of, "total": s.total, "rating": s.rating,
        "rating_label": RATING_LABELS.get(s.rating or "", None), "coverage": s.coverage, "eligible": s.eligible,
        "ineligible_reasons": meta.get("ineligible_reasons", []), "risk": s.risk, "risk_basis": meta.get("risk_basis"),
        "confidence": s.confidence, "data_quality": s.data_quality,
        "data_quality_notes": meta.get("data_quality_notes", []), "score_version": s.score_version,
        "components": comps, "factor_labels": FACTOR_LABELS, "metrics": s.metrics or {},
        "missing": (meta.get("coverage_detail") or {}).get("missing", []),
        "provider_errors": meta.get("provider_errors", {}), "quote": meta.get("quote"),
        "disclaimer": meta.get("disclaimer", DISCLAIMER),
    })


def latest_score(db: Session, instrument_id: int) -> dict | None:
    s = latest_score_row(db, instrument_id)
    return score_to_dict(s) if s is not None else None


def ranking_to_dict(db: Session, rk: Ranking, *, with_quotes: bool = True) -> dict:
    ids = [e.instrument_id for e in rk.entries]
    insts = {i.id: i for i in db.scalars(select(Instrument).where(Instrument.id.in_(ids)))} if ids else {}
    quotes = dread.quotes(db, ids) if (with_quotes and ids) else {}
    scores = {s.instrument_id: s for s in db.scalars(select(Score).where(Score.instrument_id.in_(ids),
                                                                         Score.is_latest.is_(True)))} if ids else {}
    entries = []
    for e in rk.entries:
        inst = insts.get(e.instrument_id)
        sc = scores.get(e.instrument_id)
        entries.append({
            "rank": e.rank, "prev_rank": e.prev_rank, "instrument_id": e.instrument_id,
            "ticker": inst.ticker if inst else None, "name": inst.name if inst else None,
            "asset_class": inst.asset_class if inst else None, "sector": inst.sector if inst else None,
            "rank_score": e.rank_score, "reasons": e.reasons, "idea_id": e.idea_id,
            "score": None if sc is None else {"total": sc.total, "rating": sc.rating, "coverage": sc.coverage,
                                              "risk": sc.risk, "confidence": sc.confidence},
            "quote": quotes.get(e.instrument_id),
        })
    rule = RULES.get(rk.list_kind)
    return clean({
        "id": rk.id, "kind": rk.list_kind, "label": LIST_LABELS.get(rk.list_kind, rk.list_kind),
        "description": rule.description if rule else None, "horizon": rule.horizon if rule else None,
        "as_of": rk.as_of, "model_version": rk.model_version, "locked": rk.locked, "lock_reason": rk.lock_reason,
        "market_context": rk.market_context, "entries": entries, "disclaimer": DISCLAIMER,
    })


def latest_ranking(db: Session, list_kind: str) -> dict | None:
    rk = db.scalar(select(Ranking).where(Ranking.list_kind == list_kind)
                   .order_by(Ranking.as_of.desc(), Ranking.id.desc()).limit(1))
    if rk is None:
        return None
    out = ranking_to_dict(db, rk)
    if rk.locked:
        prev = db.scalar(select(Ranking).where(Ranking.list_kind == list_kind, Ranking.locked.is_(False))
                         .order_by(Ranking.as_of.desc(), Ranking.id.desc()).limit(1))
        out["last_valid"] = None if prev is None else {"id": prev.id, "as_of": clean(prev.as_of)}
    return out
