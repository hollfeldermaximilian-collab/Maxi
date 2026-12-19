"""Ranglisten und Scores (Kap. 09) – F-RANKING.

GET  /v1/rankings                    Übersicht aller Listen (oder ?kind= -> vollständige aktuelle Liste)
GET  /v1/rankings/history?kind=      frühere Ranglisten einer Liste
GET  /v1/rankings/{id}               eine gespeicherte Rangliste (unverändert, wie berechnet)
POST /v1/rankings/rebuild            Neuberechnung anstoßen (Admin, 202)
GET  /v1/scores/weights              aktuelle Gewichte + Coverage-Schwelle
PUT  /v1/scores/weights              neue Gewichte -> neue Modellversion (Admin)
GET  /v1/scores/versions             alle Score-Versionen
GET  /v1/scores/{instrument_id}      aktueller Score inkl. Faktorzerlegung und Verlauf
POST /v1/scores/{instrument_id}/recompute   Neuberechnung eines Werts anstoßen (202)

Statische Pfade stehen vor den Pfaden mit Parametern.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import JSONResponse
from mi import settings_store
from mi.jobs import enqueue
from mi.models import Instrument, ModelVersion, Ranking, User, utcnow
from mi.platform.audit import audit
from mi.scoring import engine, rankings, read, weights
from mi.scoring.lists import LIST_KINDS, LIST_LABELS, RULES
from mi.scoring.types import FACTOR_LABELS, FACTORS
from mi.util import clean
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..deps import client_ip, current_user, get_db, require_admin
from ..errors import ApiError, not_found
from ..pagination import Page

router = APIRouter(tags=["Ranglisten"], dependencies=[Depends(current_user)])


def _check_kind(kind: str) -> str:
    if kind not in LIST_KINDS:
        raise ApiError(422, "validierung", f"Unbekannte Liste {kind!r}", {"erlaubt": LIST_KINDS})
    return kind


# --------------------------------------------------------------------------- Ranglisten
@router.get("/rankings")
def get_rankings(kind: str | None = Query(None), db: Session = Depends(get_db)):
    if kind:
        _check_kind(kind)
        out = read.latest_ranking(db, kind)
        if out is None:
            rule = RULES[kind]
            out = {"id": None, "kind": kind, "label": LIST_LABELS[kind], "description": rule.description,
                   "horizon": rule.horizon, "as_of": None, "model_version": None, "locked": False,
                   "lock_reason": None, "market_context": {}, "entries": [],
                   "note": "Für diese Liste wurde noch keine Rangliste berechnet.", "disclaimer": engine.DISCLAIMER}
        return out
    return clean({"items": rankings.summary(db), "disclaimer": engine.DISCLAIMER,
                  "rules": {k: {"label": LIST_LABELS[k], "description": RULES[k].description,
                                "horizon": RULES[k].horizon} for k in LIST_KINDS}})


@router.get("/rankings/history")
def ranking_history(kind: str = Query(...), page: Page = Depends(), db: Session = Depends(get_db)):
    _check_kind(kind)
    total = db.scalar(select(func.count()).select_from(Ranking).where(Ranking.list_kind == kind)) or 0
    rows = db.scalars(select(Ranking).where(Ranking.list_kind == kind)
                      .order_by(Ranking.as_of.desc(), Ranking.id.desc())
                      .offset(page.offset).limit(page.limit + 1)).all()
    items = [{"id": r.id, "as_of": r.as_of, "model_version": r.model_version, "locked": r.locked,
              "lock_reason": r.lock_reason, "entries": len(r.entries),
              "weak_market": bool((r.market_context or {}).get("weak_market"))} for r in rows]
    return clean(page.result(items, total))


class RebuildIn(BaseModel):
    kinds: list[str] | None = None
    recompute_scores: bool = True
    publish: bool = False


@router.post("/rankings/rebuild", status_code=202)
def rebuild(body: RebuildIn, request: Request, user: User = Depends(require_admin), db: Session = Depends(get_db)):
    for k in body.kinds or []:
        _check_kind(k)
    stamp = utcnow().strftime("%Y-%m-%dT%H:%M")
    if body.recompute_scores:
        job = enqueue(db, "scoring.compute_scores", {"trigger": "manuell"}, idem_key=f"scoring.compute_scores@{stamp}:manuell")
    else:
        job = enqueue(db, "scoring.build_rankings", {"kinds": body.kinds, "force": True, "publish": body.publish},
                      idem_key=f"scoring.build_rankings@{stamp}:manuell")
    audit(db, "rankings.rebuild", user_id=user.id, ip=client_ip(request), kinds=body.kinds,
          recompute_scores=body.recompute_scores)
    db.commit()
    return {"job_id": job.id if job else None, "status": "eingereiht"}


@router.get("/rankings/{ranking_id}")
def get_ranking(ranking_id: int, db: Session = Depends(get_db)):
    rk = db.get(Ranking, ranking_id)
    if rk is None:
        raise not_found("Rangliste")
    return read.ranking_to_dict(db, rk)


# --------------------------------------------------------------------------- Gewichte & Versionen
def _champion(db: Session) -> ModelVersion | None:
    return db.scalar(select(ModelVersion).where(ModelVersion.kind == weights.KIND, ModelVersion.status == "champion")
                     .order_by(ModelVersion.id.desc()).limit(1))


@router.get("/scores/weights")
def get_weights(db: Session = Depends(get_db)):
    params = weights.current_params()
    champ = _champion(db)
    in_sync = champ is not None and weights._canon(champ.params) == weights._canon(params)
    return clean({
        "weights": params["weights"], "min_coverage": params["min_coverage"],
        "factors": [{"key": f, "label": FACTOR_LABELS.get(f, f)} for f in FACTORS],
        "version": champ.version if champ else None, "version_in_sync": in_sync,
        "params": params, "lock_on_critical_staleness": bool(settings_store.get("ranking").get(
            "lock_on_critical_staleness", True)),
        "note": "Score = Σ(Gewicht × Faktorwert) / Σ(Gewicht verfügbarer Faktoren). Fehlende Faktoren werden nicht "
                "neutral ersetzt; unter der Coverage-Schwelle ist ein Wert nicht ranglistenfähig.",
    })


class WeightsIn(BaseModel):
    weights: dict[str, float]
    min_coverage: float | None = Field(None, gt=0, le=1)
    note: str | None = Field(None, max_length=500)


@router.put("/scores/weights")
def put_weights(body: WeightsIn, request: Request, user: User = Depends(require_admin),
                db: Session = Depends(get_db)):
    old = _champion(db)
    try:
        model = weights.update_weights(db, body.weights, min_coverage=body.min_coverage, note=body.note,
                                       user_id=user.id)
    except ValueError as exc:
        raise ApiError(422, "validierung", str(exc)) from exc
    audit(db, "scores.weights", user_id=user.id, ip=client_ip(request), target=f"score:{model.version}",
          previous=old.version if old else None, weights=model.weights, min_coverage=model.min_coverage)
    db.commit()
    enqueue(db, "scoring.compute_scores", {"trigger": "gewichte"},
            idem_key=f"scoring.compute_scores@{utcnow().strftime('%Y-%m-%dT%H:%M')}:gewichte:{model.version}")
    db.commit()
    return clean({"version": model.version, "weights": model.weights, "min_coverage": model.min_coverage,
                  "created": old is None or old.version != model.version,
                  "note": "Scores werden mit der neuen Version neu berechnet."})


@router.get("/scores/versions")
def score_versions(db: Session = Depends(get_db)):
    return clean({"items": weights.list_versions(db)})


@router.get("/scores/{instrument_id}")
def get_score(instrument_id: int, history_days: int = Query(120, ge=1, le=1825), db: Session = Depends(get_db)):
    inst = db.get(Instrument, instrument_id)
    if inst is None:
        raise not_found("Instrument")
    sc = read.latest_score(db, instrument_id)
    return clean({"instrument_id": instrument_id, "ticker": inst.ticker, "name": inst.name, "score": sc,
                  "history": engine.score_history(db, instrument_id, days=history_days),
                  "scorable": inst.asset_class in engine.SCORABLE_CLASSES,
                  "disclaimer": engine.DISCLAIMER,
                  "note": None if sc else ("Für diesen Wert liegt noch kein Score vor." if inst.asset_class in
                                           engine.SCORABLE_CLASSES else
                                           "Für diese Anlageklasse wird kein Gesamtscore berechnet.")})


@router.post("/scores/{instrument_id}/recompute", status_code=202)
def recompute_score(instrument_id: int, db: Session = Depends(get_db)):
    inst = db.get(Instrument, instrument_id)
    if inst is None:
        raise not_found("Instrument")
    if inst.asset_class not in engine.SCORABLE_CLASSES:
        raise ApiError(422, "nicht_bewertbar", "Für diese Anlageklasse wird kein Gesamtscore berechnet")
    job = enqueue(db, "scoring.compute_scores", {"instrument_ids": [instrument_id]})
    db.commit()
    return JSONResponse({"job_id": job.id if job else None, "status": "eingereiht"}, status_code=202)
