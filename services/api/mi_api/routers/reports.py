"""F-MACRO: Berichte (Morgen, Mittag, Schluss, Woche, Monat, Quartalsausblick, Portfolio).

GET  /v1/reports?kind                Liste (Page)
GET  /v1/reports/latest?kind         Neuester Bericht (Kurzform) – Dashboard-Modul
GET  /v1/reports/{id}                Bericht mit Abschnitten, Quellen (immer gespeichert/abrufbar), KI-Erzählung
GET  /v1/reports/{id}/text           Klartext; Quellenlinks nur bei prefs sources.show (wie E-Mail)
POST /v1/reports/generate {kind, date?} → 202 {job_id}; je (Art, Periode) höchstens ein Bericht

Die Oberfläche blendet Quellen nur auf Wunsch ein (`show_sources` = prefs sources.show, CONTRACTS §10).
"""
from __future__ import annotations

from datetime import date as Date

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse, PlainTextResponse
from mi.jobs import enqueue
from mi.models import User
from mi.models_macro import Report
from mi.reports import builder
from mi.reports import read as rread
from mi.util import clean
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..deps import current_user, get_db, require_admin
from ..errors import ApiError, not_found
from ..pagination import Page

router = APIRouter(tags=["Berichte"], dependencies=[Depends(require_admin)])


def _show_sources(user: User) -> bool:
    return bool(((user.prefs or {}).get("sources") or {}).get("show", False))


def _kind(kind: str | None) -> str | None:
    if kind is not None and kind not in builder.KINDS:
        raise ApiError(422, "ungueltig", "Unbekannte Berichtsart", {"allowed": list(builder.KINDS)})
    return kind


@router.get("/reports")
def list_reports(page: Page = Depends(), kind: str | None = Query(None), db: Session = Depends(get_db)):
    items, total = rread.list_reports(db, kind=_kind(kind), limit=page.limit + 1, offset=page.offset)
    return page.result(items, total) | {"kinds": builder.KINDS}


@router.get("/reports/latest")
def latest(kind: str | None = Query(None), db: Session = Depends(get_db)):
    return {"item": rread.latest(db, _kind(kind))}


@router.get("/reports/{report_id}")
def get_report(report_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    out = rread.get(db, report_id)
    if out is None:
        raise not_found("Bericht")
    return clean(out | {"show_sources": _show_sources(user)})


@router.get("/reports/{report_id}/text", response_class=PlainTextResponse)
def get_report_text(report_id: int, db: Session = Depends(get_db), user: User = Depends(current_user)):
    r = db.get(Report, report_id)
    if r is None:
        raise not_found("Bericht")
    return PlainTextResponse(rread.render_text(r, show_sources=_show_sources(user)))


class GenerateBody(BaseModel):
    kind: str
    date: Date | None = None
    narrative: bool | None = None


@router.post("/reports/generate", status_code=202)
def generate(body: GenerateBody, db: Session = Depends(get_db)):
    _kind(body.kind)
    payload = {"kind": body.kind}
    if body.date:
        payload["date"] = body.date.isoformat()
    if body.narrative is not None:
        payload["narrative"] = body.narrative
    job = enqueue(db, "reports.generate", payload)
    db.commit()
    return JSONResponse({"job_id": job.id if job else None, "status": "eingereiht"}, status_code=202)
