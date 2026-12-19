"""F-MACRO: Makroserien (mit Vintages), Dashboard, Zinskurven, Marktregime, Stimmungsradar, Institutionelle.

GET  /v1/macro/series?category&region            Katalog mit letztem Stand (Bezugsperiode, Veröffentlichung, Revisionen)
GET  /v1/macro/series/{series_id}?as_of&start     Verlauf (point-in-time über as_of) inkl. aller Vintages
GET  /v1/macro/dashboard                          Gruppiert nach Kategorie + Kurven + Regime + Stimmung + Rohstoffe/FX
GET  /v1/macro/yield-curve?region=US|EA&at        Zinskurve aktuell / vor 1 Monat / vor 1 Jahr
GET  /v1/macro/regime                             Regime mit Wahrscheinlichkeiten, Unsicherheit, Treibern
GET  /v1/macro/regime/history?days                Verlauf der Momentaufnahmen
GET  /v1/sentiment                                Stimmungsradar (Eigenbau-Angst-Gier-Index, Breite, Volatilität …)
GET  /v1/sentiment/history?days
GET  /v1/institutional?instrument_id              13F-Bestände (Stichtag vs. Meldedatum), Insidergeschäfte
GET  /v1/institutional/filers/{cik}               Bestände eines 13F-Melders
POST /v1/macro/refresh {target}                   Abruf anstoßen → 202 {job_id} (Admin)
"""
from __future__ import annotations

from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse
from mi.data import licensing
from mi.jobs import enqueue
from mi.macro import catalog, dashboard, institutional, regime, sentiment
from mi.macro import read as mread
from mi.util import clean
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..deps import get_db, optional_user, require_admin
from ..errors import ApiError, not_found

router = APIRouter(tags=["Wirtschaft"], dependencies=[Depends(optional_user)])


@router.get("/macro/series")
def list_series(category: str | None = Query(None), region: str | None = Query(None),
                db: Session = Depends(get_db)):
    items = dashboard.series_list(db, category=category, region=region)
    return clean({"items": items, "categories": catalog.CATEGORIES, "frequencies": catalog.FREQ_LABELS})


@router.get("/macro/series/{series_id:path}")
def get_series(series_id: str, as_of: date | None = Query(None), start: date | None = Query(None),
               db: Session = Depends(get_db)):
    out = mread.series_detail(db, series_id, as_of=as_of, start=start)
    if out is None:
        raise not_found("Makroserie")
    return clean(out)


@router.get("/macro/dashboard")
def macro_dashboard(db: Session = Depends(get_db)):
    return clean(dashboard.build(db))


@router.get("/macro/yield-curve")
def yield_curve(region: Literal["US", "EA"] = Query("US"), at: date | None = Query(None),
                db: Session = Depends(get_db)):
    return clean(mread.yield_curve(db, region, at=at))


@router.get("/macro/regime")
def get_regime(db: Session = Depends(get_db)):
    if not licensing.derived_public():
        return {"regime": None, "probabilities": None, "drivers": [], **licensing.locked_block("Marktregime")}
    with licensing.viewer_context(licensing.SYSTEM):
        out = regime.current(db)
    db.commit()
    return clean(out)


@router.get("/macro/regime/history")
def regime_history(days: int = Query(90, ge=1, le=1825), db: Session = Depends(get_db)):
    if not licensing.derived_public():
        return {"items": [], **licensing.locked_block("Marktregime")}
    return clean({"items": regime.history(db, days)})


@router.get("/sentiment")
def get_sentiment(db: Session = Depends(get_db)):
    if not licensing.derived_public():
        return {"index": None, "history": [], **licensing.locked_block("Stimmungsradar")}
    with licensing.viewer_context(licensing.SYSTEM):
        out = sentiment.current(db)
    db.commit()
    return clean(out)


@router.get("/sentiment/history")
def sentiment_history(days: int = Query(90, ge=1, le=1825), db: Session = Depends(get_db)):
    if not licensing.derived_public():
        return {"items": [], **licensing.locked_block("Stimmungsradar")}
    return clean({"items": sentiment.history(db, days)})


@router.get("/institutional")
def get_institutional(instrument_id: int | None = Query(None), db: Session = Depends(get_db)):
    return clean(institutional.overview(db, instrument_id))


@router.get("/institutional/filers/{cik}")
def get_filer(cik: str, db: Session = Depends(get_db)):
    out = institutional.filer_overview(db, cik)
    if out is None:
        raise not_found("13F-Melder")
    return clean(out)


class RefreshBody(BaseModel):
    target: Literal["ingest", "calendar", "institutional", "regime", "sentiment"] = "ingest"
    series_ids: list[str] | None = None


JOB_FOR = {"ingest": "macro.ingest", "calendar": "macro.calendar", "institutional": "macro.institutional",
           "regime": "macro.regime", "sentiment": "macro.sentiment"}


@router.post("/macro/refresh", status_code=202, dependencies=[Depends(require_admin)])
def refresh(body: RefreshBody, db: Session = Depends(get_db)):
    if body.series_ids:
        unknown = [s for s in body.series_ids if catalog.get(s) is None]
        if unknown:
            raise ApiError(422, "ungueltig", "Unbekannte Serien", {"unknown": unknown})
    payload = {"series_ids": body.series_ids} if body.series_ids else {}
    job = enqueue(db, JOB_FOR[body.target], payload)
    db.commit()
    return JSONResponse({"job_id": job.id if job else None, "status": "eingereiht"}, status_code=202)
