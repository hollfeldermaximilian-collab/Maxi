"""Investmentideen, Positionsrechner, Chancen-Radar, Prognosearchiv (Kap. 10, 16) – F-RANKING.

GET  /v1/ideas                     Ideen (Filter status, list_kind, horizon, instrument_id)
GET  /v1/ideas/radar               Chancen-Radar: x = Risiko, y = Potenzial, Größe = Liquidität
POST /v1/ideas/calculator          Positionsrechner (Decimal, ohne Hebel)
GET  /v1/ideas/{id}                Idee mit allen unveränderlichen Versionen, Statusverlauf, Prognosen
POST /v1/ideas/{id}/status         manueller Statuswechsel (aktiv <-> in_pruefung, -> zurueckgezogen)
GET  /v1/predictions               Prognosearchiv (Filter source, status, list_kind, instrument_id)
GET  /v1/predictions/stats         Erfolgsbilanz (Filter source, list_kind, horizon; Gruppierung)

Statische Pfade stehen vor /ideas/{idea_id}.
"""
from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, Depends, Query, Request
from mi.models import Idea, Instrument, Prediction, Score, User, utcnow
from mi.models_ranking import IdeaStatusEvent
from mi.platform.audit import audit
from mi.scoring import ideas as ideas_mod
from mi.scoring import predictions as pred_mod
from mi.scoring.calculator import position_size
from mi.scoring.lists import LIST_KINDS
from mi.util import clean, num
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..deps import client_ip, current_user, get_db, require_admin
from ..errors import ApiError, not_found
from ..pagination import Page

router = APIRouter(tags=["Ideen"], dependencies=[Depends(require_admin)])

OPEN_STATUSES = ("aktiv", "in_pruefung")


def _check(value: str | None, allowed, what: str) -> None:
    if value is not None and value not in allowed:
        raise ApiError(422, "validierung", f"Unbekannte(r) {what} {value!r}", {"erlaubt": list(allowed)})


# --------------------------------------------------------------------------- Ideen
@router.get("/ideas")
def list_ideas(status: str | None = Query(None, description="aktiv | in_pruefung | zurueckgezogen | abgelaufen | offen"),
               list_kind: str | None = None, horizon: str | None = None, instrument_id: int | None = None,
               page: Page = Depends(), db: Session = Depends(get_db)):
    _check(list_kind, LIST_KINDS, "Liste")
    _check(horizon, ideas_mod.HORIZON_CAL_DAYS, "Horizont")
    _check(status, (*ideas_mod.STATUSES, "offen"), "Status")
    q = select(Idea)
    if status == "offen":
        q = q.where(Idea.status.in_(OPEN_STATUSES))
    elif status:
        q = q.where(Idea.status == status)
    if list_kind:
        q = q.where(Idea.list_kind == list_kind)
    if horizon:
        q = q.where(Idea.horizon == horizon)
    if instrument_id is not None:
        q = q.where(Idea.instrument_id == instrument_id)
    total = db.scalar(select(func.count()).select_from(q.subquery())) or 0
    rows = db.scalars(q.order_by(Idea.updated_at.desc(), Idea.id.desc()).offset(page.offset)
                      .limit(page.limit + 1)).all()
    out = page.result([ideas_mod.idea_to_dict(i) for i in rows], total)
    out["disclaimer"] = ideas_mod.DISCLAIMER
    return out


@router.get("/ideas/radar")
def radar(horizon: str | None = None, min_confidence: float | None = Query(None, ge=0, le=1),
          list_kind: str | None = None, include_review: bool = False, db: Session = Depends(get_db)):
    """Chancen-Radar über offene Ideen. Potenzial = modellierte Zielspanne (Mitte) relativ zum Kurs der Idee."""
    _check(horizon, ideas_mod.HORIZON_CAL_DAYS, "Horizont")
    _check(list_kind, LIST_KINDS, "Liste")
    statuses = OPEN_STATUSES if include_review else ("aktiv",)
    q = select(Idea).where(Idea.status.in_(statuses))
    if horizon:
        q = q.where(Idea.horizon == horizon)
    if list_kind:
        q = q.where(Idea.list_kind == list_kind)
    rows = db.scalars(q.order_by(Idea.id)).all()
    ids = {i.instrument_id for i in rows}
    scores = {s.instrument_id: s for s in db.scalars(select(Score).where(Score.instrument_id.in_(ids),
                                                                         Score.is_latest.is_(True)))} if ids else {}
    points, skipped = [], 0
    for idea in rows:
        cur = idea.versions[-1].data if idea.versions else {}
        sc = scores.get(idea.instrument_id)
        conf = sc.confidence if sc is not None else (cur.get("score") or {}).get("confidence")
        if min_confidence is not None and (conf is None or conf < min_confidence):
            continue
        price = num(cur.get("price"))
        tr = cur.get("target_range") or {}
        lo, hi = num(tr.get("low")), num(tr.get("high"))
        risk = sc.risk if sc is not None else num(cur.get("risk"))
        if not price or lo is None or hi is None or risk is None:
            skipped += 1
            continue
        potential = ((lo + hi) / 2 / price - 1) * 100
        liq = num((sc.metrics or {}).get("liquidity_eur")) if sc is not None else None
        inst = cur.get("instrument") or {}
        points.append({
            "idea_id": idea.id, "instrument_id": idea.instrument_id, "ticker": inst.get("ticker"),
            "name": inst.get("name"), "list_kind": idea.list_kind, "horizon": idea.horizon, "status": idea.status,
            "x": round(float(risk), 2), "y": round(potential, 2), "size": liq, "confidence": conf,
            "crv": cur.get("crv"), "score": sc.total if sc is not None else None,
        })
    points.sort(key=lambda p: (-p["y"], p["x"], p["idea_id"]))
    return clean({
        "items": points, "skipped": skipped,
        "axes": {"x": "Risiko (0–100, höher = riskanter)",
                 "y": "Potenzial in % (Mitte der modellierten Zielspanne, vor Kosten)",
                 "size": "Liquidität (Ø Tagesumsatz in EUR)"},
        "disclaimer": ideas_mod.DISCLAIMER,
    })


class CalculatorIn(BaseModel):
    capital: str = Field(..., description="Kapital in Basiswährung (EUR)")
    risk_fraction: str = Field(..., description="Risikoanteil als Dezimalzahl, z. B. 0.01 = 1 %")
    entry: str
    stop: str
    target: str | None = None
    fees: str | None = "0"
    slippage: str | None = "0"
    fx_rate: str | None = "1"
    lot_size: str | None = "1"
    instrument_id: int | None = None


@router.post("/ideas/calculator")
def calculator(body: CalculatorIn, db: Session = Depends(get_db)):
    fx = body.fx_rate
    note = None
    if body.instrument_id is not None and (fx in (None, "", "1")):
        inst = db.get(Instrument, body.instrument_id)
        if inst is None:
            raise not_found("Instrument")
        if (inst.currency or "EUR") != "EUR":
            from mi.data import read

            rate = read.fx_rate(db, inst.currency, "EUR")
            if rate is None:
                raise ApiError(422, "wechselkurs_fehlt",
                               f"Kein Wechselkurs {inst.currency}/EUR verfügbar – bitte manuell angeben")
            fx = str(rate)
            note = f"Wechselkurs {inst.currency}/EUR automatisch übernommen: {rate}"
    try:
        res = position_size(body.capital, body.risk_fraction, body.entry, body.stop, target=body.target,
                            fees=body.fees, slippage=body.slippage, fx_rate=fx, lot_size=body.lot_size)
    except ValueError as exc:
        raise ApiError(422, "validierung", str(exc)) from exc
    if note:
        res["notes"] = [*res.get("notes", []), note]
    res["disclaimer"] = "Rechenhilfe ohne Hebel – keine Anlageberatung. Kosten und Steuern können abweichen."
    return clean(res)


@router.get("/ideas/{idea_id}")
def get_idea(idea_id: int, db: Session = Depends(get_db)):
    idea = db.get(Idea, idea_id)
    if idea is None:
        raise not_found("Idee")
    events = db.scalars(select(IdeaStatusEvent).where(IdeaStatusEvent.idea_id == idea.id)
                        .order_by(IdeaStatusEvent.ts, IdeaStatusEvent.id)).all()
    out = ideas_mod.idea_to_dict(idea, with_versions=True, events=list(events))
    preds = db.scalars(select(Prediction).where(Prediction.source == "idea", Prediction.ref_id == idea.id)
                       .order_by(Prediction.created_at)).all()
    out["predictions"] = [pred_mod.prediction_to_dict(p) for p in preds]
    cur = out.get("current") or {}
    out["calibration"] = pred_mod.calibration_status(db, idea.list_kind, idea.horizon)
    out["disclaimer"] = ideas_mod.DISCLAIMER
    if cur.get("expires_at") is None and idea.versions:
        out["note"] = "Ablaufdatum unbekannt"
    return out


class StatusIn(BaseModel):
    status: str
    reason: str = Field(..., min_length=3, max_length=500)


@router.post("/ideas/{idea_id}/status")
def change_status(idea_id: int, body: StatusIn, request: Request, user: User = Depends(current_user),
                  db: Session = Depends(get_db)):
    idea = db.get(Idea, idea_id)
    if idea is None:
        raise not_found("Idee")
    allowed = ideas_mod.ALLOWED_MANUAL.get(idea.status, set())
    if body.status not in allowed:
        raise ApiError(409, "statuswechsel_unzulaessig",
                       f"Wechsel von {idea.status!r} nach {body.status!r} ist nicht zulässig",
                       {"erlaubt": sorted(allowed)})
    old = idea.status
    ideas_mod.set_status(db, idea, body.status, body.reason, actor=f"user:{user.id}")
    audit(db, "ideas.status", user_id=user.id, ip=client_ip(request), target=f"idea:{idea.id}",
          from_status=old, to_status=body.status, reason=body.reason)
    db.commit()
    db.refresh(idea)
    return ideas_mod.idea_to_dict(idea)


# --------------------------------------------------------------------------- Prognosearchiv
@router.get("/predictions/stats")
def prediction_stats(source: str | None = None, list_kind: str | None = None, horizon: str | None = None,
                     group: str = Query("list_horizon", pattern="^(list_horizon|list_kind|horizon|source_key)$"),
                     days: int | None = Query(None, ge=1, le=3650), db: Session = Depends(get_db)):
    _check(list_kind, LIST_KINDS, "Liste")
    since = utcnow() - timedelta(days=days) if days else None
    out = pred_mod.stats(db, source=source, list_kind=list_kind, horizon=horizon, group=group, since=since)
    out["sources"] = [s for s, in db.execute(select(Prediction.source).distinct().order_by(Prediction.source))]
    out["calibration"] = ([pred_mod.calibration_status(db, list_kind, horizon)] if (list_kind and horizon) else None)
    return out


@router.get("/predictions")
def list_predictions(source: str | None = None, status: str | None = None, list_kind: str | None = None,
                     instrument_id: int | None = None, horizon: str | None = None, page: Page = Depends(),
                     db: Session = Depends(get_db)):
    _check(status, ("offen", "treffer", "fehler", "neutral"), "Status")
    _check(list_kind, LIST_KINDS, "Liste")
    q = select(Prediction)
    if source:
        q = q.where(Prediction.source == source)
    if status:
        q = q.where(Prediction.status == status)
    if instrument_id is not None:
        q = q.where(Prediction.instrument_id == instrument_id)
    if horizon:
        q = q.where(Prediction.horizon == horizon)
    q = q.order_by(Prediction.created_at.desc(), Prediction.id.desc())
    if list_kind:
        # list_kind steckt in expectation (JSON) – datenbankneutral in Python filtern
        rows_all = [p for p in db.scalars(q) if (p.expectation or {}).get("list_kind") == list_kind]
        total = len(rows_all)
        rows = rows_all[page.offset: page.offset + page.limit + 1]
    else:
        total = db.scalar(select(func.count()).select_from(q.order_by(None).subquery())) or 0
        rows = db.scalars(q.offset(page.offset).limit(page.limit + 1)).all()
    ids = {p.instrument_id for p in rows}
    insts = {i.id: i for i in db.scalars(select(Instrument).where(Instrument.id.in_(ids)))} if ids else {}
    return page.result([pred_mod.prediction_to_dict(p, insts.get(p.instrument_id)) for p in rows], total)
