"""Router Analytik (F-INSTRUMENT): DCF, Multiples, Methodenvergleich, Unternehmensvergleich.

Öffentlich lesbar (Vergleich, Multiples, DCF-Rechner); gespeicherte DCF-Modelle sind persönlich.
Kurs-/Kennzahlwerte unterliegen der Lizenz-Schranke (`mi.data.licensing`)."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query
from mi.analytics import compare as cmp
from mi.analytics import fundamental
from mi.data import read
from mi.models import User
from mi.models_instrument import DcfModel
from mi.util import clean, utcnow
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..deps import current_user, get_db, optional_user, optional_user_csrf, require_verified
from ..errors import ApiError, not_found

router = APIRouter(prefix="/analytics", tags=["Analytik"], dependencies=[Depends(optional_user)])


class Adjustment(BaseModel):
    label: str = Field("Anpassung", max_length=80)
    amount: float


class DcfInputs(BaseModel):
    instrument_id: int | None = None
    years: int = Field(5, ge=1, le=15)
    growth: float | list[float] = 0.05
    base_revenue: float | None = None
    fcf_margin: float | None = None
    margin_target: float | None = None
    base_fcf: float | None = None
    wacc: float
    terminal_growth: float = 0.02
    net_debt: float = 0.0
    adjustments: list[Adjustment] = []
    shares_diluted: float
    currency: str | None = Field(None, max_length=8)
    price: float | None = None
    price_currency: str | None = Field(None, max_length=8)
    fx_rate: float | None = None


class SaveModel(BaseModel):
    instrument_id: int
    name: str = Field(..., min_length=1, max_length=120)
    note: str | None = Field(None, max_length=2000)
    inputs: DcfInputs


def _run_dcf(db: Session, inp: DcfInputs) -> dict:
    data: dict[str, Any] = inp.model_dump()
    data["adjustments"] = [a.model_dump() for a in inp.adjustments]
    try:
        res = fundamental.dcf(data)
    except ValueError as exc:
        raise ApiError(422, "validierung", str(exc)) from exc
    if inp.instrument_id is not None:
        try:
            mult = fundamental.multiples(db, inp.instrument_id)
            dflt = fundamental.dcf_defaults(db, inp.instrument_id)
        except Exception:  # noqa: BLE001 – Vergleich optional
            mult, dflt = None, None
        res["comparison"] = fundamental.explain(res, mult, dflt)
    return res


@router.post("/dcf")
def post_dcf(inp: DcfInputs, db: Session = Depends(get_db), user: User | None = Depends(optional_user_csrf)):
    """Deterministischer DCF mit Sensitivitätsmatrix WACC × g (keine Speicherung)."""
    return clean(_run_dcf(db, inp))


@router.get("/dcf/defaults/{iid}")
def get_dcf_defaults(iid: int, db: Session = Depends(get_db)):
    if read.instrument(db, iid) is None:
        raise not_found("Instrument")
    d = fundamental.dcf_defaults(db, iid)
    out = {"defaults": d}
    if d.get("available"):
        try:
            out["result"] = fundamental.dcf(d["inputs"])
        except ValueError as exc:
            out["error"] = str(exc)
    return clean(out)


@router.get("/multiples/{iid}")
def get_multiples(iid: int, db: Session = Depends(get_db)):
    if read.instrument(db, iid) is None:
        raise not_found("Instrument")
    m = fundamental.multiples(db, iid)
    d = fundamental.dcf_defaults(db, iid)
    dcf_res = None
    if d.get("available"):
        try:
            dcf_res = fundamental.dcf(d["inputs"])
        except ValueError:
            dcf_res = None
    m["comparison"] = fundamental.explain(dcf_res, m, d)
    return clean(m)


@router.get("/dcf/models")
def list_models(instrument_id: int | None = None, db: Session = Depends(get_db), user: User = Depends(current_user)):
    q = select(DcfModel).where(DcfModel.user_id == user.id)
    if instrument_id is not None:
        q = q.where(DcfModel.instrument_id == instrument_id)
    rows = list(db.scalars(q.order_by(DcfModel.created_at.desc()).limit(200)))
    return clean({"items": [_model_dict(r) for r in rows], "next_cursor": None, "total": len(rows)})


@router.post("/dcf/models", status_code=201)
def save_model(body: SaveModel, db: Session = Depends(get_db), user: User = Depends(require_verified)):
    if read.instrument(db, body.instrument_id) is None:
        raise not_found("Instrument")
    inp = body.inputs.model_copy(update={"instrument_id": body.instrument_id})
    res = _run_dcf(db, inp)
    row = DcfModel(instrument_id=body.instrument_id, user_id=user.id, name=body.name, note=body.note,
                   inputs=clean(res["inputs"]), result=clean({k: v for k, v in res.items() if k != "inputs"}),
                   created_at=utcnow())
    db.add(row)
    db.commit()
    return clean(_model_dict(row))


@router.delete("/dcf/models/{mid}", status_code=204)
def delete_model(mid: int, db: Session = Depends(get_db), user: User = Depends(require_verified)):
    row = db.get(DcfModel, mid)
    if row is None or row.user_id != user.id:
        raise not_found("DCF-Modell")
    db.delete(row)
    db.commit()


def _model_dict(r: DcfModel) -> dict:
    return {"id": r.id, "instrument_id": r.instrument_id, "name": r.name, "note": r.note, "inputs": r.inputs,
            "result": r.result, "created_at": r.created_at}


@router.get("/compare")
def get_compare(ids: str = Query(..., description="Kommagetrennte Instrument-IDs (max. 10)"),
                range: str = Query("1Y"), db: Session = Depends(get_db)):
    try:
        id_list = [int(x) for x in ids.split(",") if x.strip()]
    except ValueError as exc:
        raise ApiError(422, "validierung", "ids muss eine kommagetrennte Liste von Zahlen sein") from exc
    try:
        return cmp.compare(db, id_list, range)
    except LookupError as exc:
        raise ApiError(404, "nicht_gefunden", str(exc)) from exc
    except ValueError as exc:
        raise ApiError(422, "validierung", str(exc)) from exc
