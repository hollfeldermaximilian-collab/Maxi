"""Erstellung der Ranglisten (Kap. 09).

* Grundlage sind die jeweils neuesten Scores (`is_latest`) derselben Modellversion.
* Rangänderungen (prev_rank) und Gründe werden gespeichert.
* Bei kritischer Datenveraltung (mehr als `critical_stale_share` der Kandidaten ohne
  aktuelle Kurse) wird die Rangliste gesperrt und ohne Einträge gespeichert.
* Unveränderte Ergebnisse erzeugen keine neue Zeile (außer beim Morgenlauf).
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import bus, settings_store
from ..data.settings import demo_mode
from ..models import Instrument, Ranking, RankingEntry, Score, utcnow
from .lists import LIST_KINDS, LIST_LABELS, RULES, Candidate, evaluate
from .weights import ensure_version

log = logging.getLogger(__name__)

STALE_STATUSES = {"veraltet", "keine_quelle"}


def _market_context(db: Session, candidates: list[Candidate], stale_share: float) -> dict:
    ctx: dict = {"stale_share": round(stale_share, 4), "candidates": len(candidates)}
    elig = [c for c in candidates if c.eligible]
    ctx["eligible"] = len(elig)
    techs = [c.f("technical") for c in elig if c.f("technical") is not None]
    breadth = (sum(1 for t in techs if t >= 50) / len(techs)) if techs else None
    ctx["technical_breadth"] = None if breadth is None else round(breadth, 4)
    weak = False
    reasons = []
    if breadth is not None and len(techs) >= 10 and breadth < 0.3:
        weak = True
        reasons.append(f"Nur {breadth:.0%} der Werte technisch positiv")
    try:
        from ..macro.regime import current  # F-MACRO

        reg = current(db)
    except Exception:  # Modul fehlt oder keine Daten
        reg = None
    if isinstance(reg, dict) and reg.get("regime"):
        ctx["regime"] = {k: reg.get(k) for k in ("regime", "probabilities", "uncertainty", "as_of")}
        probs = reg.get("probabilities") or {}
        bear = sum(float(probs.get(k) or 0.0) for k in ("baer", "rezession", "liquiditaetsstress"))
        if reg.get("regime") in {"baer", "rezession", "liquiditaetsstress"} or bear >= 0.5:
            weak = True
            reasons.append(f"Marktregime: {reg.get('regime')}")
    ctx["weak_market"] = weak
    ctx["weak_reasons"] = reasons
    return ctx


def load_candidates(db: Session, score_version: str, *, now: datetime | None = None,
                    max_age_hours: float = 36.0) -> tuple[list[Candidate], int]:
    """Neueste Scores der Version; gibt (Kandidaten, Anzahl veraltete Scores) zurück."""
    now = now or utcnow()
    rows = db.execute(select(Score, Instrument).join(Instrument, Instrument.id == Score.instrument_id)
                      .where(Score.is_latest.is_(True), Instrument.active.is_(True))
                      .order_by(Instrument.id)).all()
    # Demo-Modus: nur die synthetischen Demo-Instrumente ranken. Echte Abrufe pausieren dann, echte
    # Instrumente hätten nie aktuelle Daten und würden die Listen dauerhaft wegen Veraltung sperren.
    # Außerhalb des Demo-Modus werden Demo-Instrumente nie gerankt.
    demo = demo_mode()
    rows = [(s, i) for s, i in rows if bool((i.meta or {}).get("demo")) == demo]
    cands: list[Candidate] = []
    outdated = 0
    ids = [s.instrument_id for s, _ in rows]
    prev = _scores_at(db, ids, now - timedelta(days=7))
    mins = _min_scores(db, ids, now - timedelta(days=90))
    for s, inst in rows:
        if s.score_version != score_version or (now - s.as_of) > timedelta(hours=max_age_hours):
            outdated += 1
            continue
        comps = {k: v for k, v in (s.components or {}).items() if not k.startswith("_")}
        cands.append(Candidate(
            instrument_id=inst.id, ticker=inst.ticker, name=inst.name, asset_class=inst.asset_class,
            sector=inst.sector, total=s.total, coverage=s.coverage or 0.0, eligible=bool(s.eligible), risk=s.risk,
            confidence=s.confidence, components=comps, metrics=s.metrics or {},
            prev_total=prev.get(inst.id), min_total_90d=mins.get(inst.id), score_id=s.id))
    return cands, outdated


def _scores_at(db: Session, ids: list[int], at: datetime) -> dict[int, float]:
    """Letzter Score je Instrument zum Zeitpunkt `at` (oder davor)."""
    if not ids:
        return {}
    sub = (select(Score.instrument_id, func.max(Score.as_of).label("mx"))
           .where(Score.instrument_id.in_(ids), Score.as_of <= at, Score.total.is_not(None))
           .group_by(Score.instrument_id).subquery())
    rows = db.execute(select(Score.instrument_id, Score.total)
                      .join(sub, (Score.instrument_id == sub.c.instrument_id) & (Score.as_of == sub.c.mx))).all()
    return {r.instrument_id: float(r.total) for r in rows}


def _min_scores(db: Session, ids: list[int], since: datetime) -> dict[int, float]:
    if not ids:
        return {}
    rows = db.execute(select(Score.instrument_id, func.min(Score.total)).where(
        Score.instrument_id.in_(ids), Score.as_of >= since, Score.total.is_not(None)).group_by(Score.instrument_id)).all()
    return {r[0]: float(r[1]) for r in rows}


def latest(db: Session, kind: str, *, unlocked: bool = False) -> Ranking | None:
    q = select(Ranking).where(Ranking.list_kind == kind)
    if unlocked:
        q = q.where(Ranking.locked.is_(False))
    return db.scalar(q.order_by(Ranking.as_of.desc(), Ranking.id.desc()).limit(1))


def _signature(entries: list[tuple[int, int, float]], locked: bool) -> tuple:
    return (locked, tuple(entries))


def build(db: Session, kinds: list[str] | None = None, *, force: bool = False, publish: bool = False,
          now: datetime | None = None) -> dict:
    """Erstellt Ranglisten. `publish=True` (Morgenlauf) archiviert Prognosen und erzeugt Ideen."""
    now = now or utcnow()
    model = ensure_version(db)
    rcfg = settings_store.get("ranking")
    max_entries = int(rcfg.get("max_entries", 10))
    min_cov = model.min_coverage
    cands, outdated = load_candidates(db, model.version, now=now, max_age_hours=float(rcfg.get("max_data_age_hours", 36)))
    n_all = len(cands) + outdated
    stale = sum(1 for c in cands if (c.metrics.get("freshness_status") in STALE_STATUSES)) + outdated
    stale_share = (stale / n_all) if n_all else 0.0
    ctx = _market_context(db, cands, stale_share)
    ctx["score_version"] = model.version
    ctx["outdated_scores"] = outdated
    critical = float(rcfg.get("critical_stale_share", 0.5))
    lock = bool(rcfg.get("lock_on_critical_staleness", True)) and n_all > 0 and stale_share > critical
    lock_reason = (f"Kritische Datenveraltung: {stale_share:.0%} der Kandidaten ohne aktuelle Kurse bzw. Scores"
                   if lock else None)
    results: dict[str, dict] = {}
    created: list[Ranking] = []
    for kind in kinds or LIST_KINDS:
        rule = RULES[kind]
        prev = latest(db, kind)
        prev_ranks = {e.instrument_id: e.rank for e in prev.entries} if prev is not None and not prev.locked else {}
        if prev is not None and prev.locked:
            last_ok = latest(db, kind, unlocked=True)
            prev_ranks = {e.instrument_id: e.rank for e in last_ok.entries} if last_ok else {}
        if lock:
            res_entries: list = []
            list_ctx = {**ctx, "rule": rule.description, "notes": [lock_reason], "excluded": {}}
        else:
            res = evaluate(rule, cands, max_entries=max_entries, min_coverage=min_cov,
                           weak_market=bool(ctx.get("weak_market")))
            res_entries = res.entries
            list_ctx = {**ctx, "rule": rule.description, "horizon": rule.horizon, "threshold": res.threshold,
                        "notes": res.notes, "excluded": res.excluded}
        sig = _signature([(c.instrument_id, i + 1, round(v, 6)) for i, (c, v, _) in enumerate(res_entries)], lock)
        if prev is not None and not force:
            prev_sig = _signature([(e.instrument_id, e.rank, round(e.rank_score, 6)) for e in prev.entries], prev.locked)
            if prev_sig == sig and prev.model_version == model.version:
                results[kind] = {"ranking_id": prev.id, "entries": len(prev.entries), "unchanged": True,
                                 "locked": prev.locked}
                continue
        rk = Ranking(list_kind=kind, as_of=now, model_version=model.version, market_context=list_ctx, locked=lock,
                     lock_reason=lock_reason)
        for i, (c, value, reasons) in enumerate(res_entries):
            pr = prev_ranks.get(c.instrument_id)
            change = ("neu" if pr is None else ("unverändert" if pr == i + 1 else
                      (f"↑ von Rang {pr}" if pr > i + 1 else f"↓ von Rang {pr}")))
            rk.entries.append(RankingEntry(rank=i + 1, instrument_id=c.instrument_id, rank_score=value, prev_rank=pr,
                                           reasons=[f"Rangänderung: {change}", *reasons]))
        dropped = [iid for iid in prev_ranks if iid not in {c.instrument_id for c, _, _ in res_entries}]
        rk.market_context = {**list_ctx, "dropped": dropped}
        db.add(rk)
        db.flush()
        created.append(rk)
        results[kind] = {"ranking_id": rk.id, "entries": len(rk.entries), "unchanged": False, "locked": lock}
    if publish and not lock:
        from .ideas import publish_from_rankings
        from .predictions import archive_ranking

        for rk in created:
            archive_ranking(db, rk, now=now)
        idea_stats = publish_from_rankings(db, [latest(db, k) for k in (kinds or LIST_KINDS)], now=now)
        results["_ideas"] = idea_stats
    if created:
        bus.publish(db, "rankings", {"kinds": [r.list_kind for r in created], "as_of": now, "locked": lock,
                                     "score_version": model.version})
    return {"score_version": model.version, "locked": lock, "lock_reason": lock_reason, "lists": results,
            "candidates": len(cands)}


def summary(db: Session) -> list[dict]:
    out = []
    for kind in LIST_KINDS:
        rk = latest(db, kind)
        out.append({"kind": kind, "label": LIST_LABELS[kind], "description": RULES[kind].description,
                    "horizon": RULES[kind].horizon, "ranking_id": rk.id if rk else None,
                    "as_of": rk.as_of if rk else None, "entries": len(rk.entries) if rk else 0,
                    "locked": rk.locked if rk else False, "lock_reason": rk.lock_reason if rk else None,
                    "model_version": rk.model_version if rk else None})
    return out
