"""F-MACRO: Termine (Quartalszahlen, Dividenden, HV, Notenbanken, Inflation, Arbeitsmarkt, IPOs, Splits).

GET    /v1/calendar?from&to&kind&country&instrument_id&tz&min_relevance
GET    /v1/calendar/upcoming?instrument_id&days&tz            (Vertrag: upcoming())
POST   /v1/calendar/manual    Termin mit Pflicht-Quellenangabe (z. B. Notenbanktermin) anlegen
DELETE /v1/calendar/manual/{id}
POST   /v1/calendar/refresh   Synchronisation anstoßen → 202 {job_id}

Zeiten werden in der gewünschten Zeitzone (`tz`, Standard Europe/Berlin) dargestellt; Quellzeitzone bleibt
erhalten. Konsens/Ist/Vorwert nur, wenn die Quelle sie liefert. Verspätete Meldungen sind gekennzeichnet.
"""
from __future__ import annotations

from datetime import date, timedelta
from datetime import date as Date
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse, Response
from mi.jobs import enqueue
from mi.macro import events
from mi.macro.settings import cfg
from mi.models import Event, utcnow
from mi.util import clean
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..deps import get_db, optional_user, require_admin
from ..errors import ApiError, not_found

router = APIRouter(tags=["Kalender"], dependencies=[Depends(optional_user)])


def _tz(tz: str | None) -> str:
    name = tz or cfg().get("timezone") or "Europe/Berlin"
    try:
        ZoneInfo(name)
    except Exception as exc:  # noqa: BLE001
        raise ApiError(422, "ungueltig", f"Unbekannte Zeitzone {name!r}") from exc
    return name


@router.get("/calendar")
def list_events(
    from_: date | None = Query(None, alias="from"),
    to: date | None = Query(None),
    kind: list[str] | None = Query(None),
    country: str | None = Query(None),
    instrument_id: int | None = Query(None),
    tz: str | None = Query(None),
    min_relevance: int = Query(1, ge=1, le=3),
    limit: int = Query(500, ge=1, le=2000),
    db: Session = Depends(get_db),
):
    start = from_ or utcnow().date()
    end = to or (start + timedelta(days=14))
    if end < start:
        raise ApiError(422, "ungueltig", "'to' liegt vor 'from'")
    if (end - start).days > 400:
        raise ApiError(422, "ungueltig", "Zeitraum höchstens 400 Tage")
    kinds = [k for part in (kind or []) for k in part.split(",") if k]
    bad = [k for k in kinds if k not in events.KINDS]
    if bad:
        raise ApiError(422, "ungueltig", "Unbekannte Terminart", {"unknown": bad, "allowed": list(events.KINDS)})
    tz_name = _tz(tz)
    items = events.query(db, start=start, end=end, kinds=kinds or None, country=country,
                         instrument_id=instrument_id, min_relevance=min_relevance, tz_name=tz_name, limit=limit)
    return clean({"items": items, "from": start, "to": end, "timezone": tz_name, "kinds": events.KINDS})


@router.get("/calendar/upcoming")
def upcoming(instrument_id: int | None = Query(None), days: int = Query(14, ge=1, le=120),
             tz: str | None = Query(None), db: Session = Depends(get_db)):
    return clean({"items": events.upcoming(db, instrument_id=instrument_id, days=days, tz_name=_tz(tz))})


class ManualEvent(BaseModel):
    kind: str
    title: str = Field(min_length=3, max_length=255)
    date: Date
    local_time: str | None = Field(None, pattern=r"^\d{2}:\d{2}$")
    tz: str = "Europe/Berlin"
    source_url: str = Field(min_length=8, max_length=500)
    country: str | None = Field(None, max_length=8)
    instrument_id: int | None = None
    consensus: float | None = None
    previous: float | None = None
    unit: str | None = Field(None, max_length=16)


@router.post("/calendar/manual", status_code=201, dependencies=[Depends(require_admin)])
def add_manual(body: ManualEvent, db: Session = Depends(get_db)):
    if body.kind not in events.KINDS:
        raise ApiError(422, "ungueltig", "Unbekannte Terminart", {"allowed": list(events.KINDS)})
    _tz(body.tz)
    try:
        ev = events.add_manual(db, kind=body.kind, title=body.title, day=body.date, local_time=body.local_time,
                               tz=body.tz, source_url=body.source_url, country=body.country,
                               instrument_id=body.instrument_id, consensus=body.consensus,
                               previous=body.previous, unit=body.unit)
    except ValueError as exc:
        raise ApiError(422, "ungueltig", str(exc)) from exc
    db.commit()
    return clean(events.view(ev, body.tz))


@router.delete("/calendar/manual/{event_id}", status_code=204, dependencies=[Depends(require_admin)])
def delete_manual(event_id: int, db: Session = Depends(get_db)):
    ev = db.get(Event, event_id)
    if ev is None or ev.provider != "manuell":
        raise not_found("Manueller Termin")
    db.delete(ev)
    db.commit()
    return Response(status_code=204)


@router.post("/calendar/refresh", status_code=202, dependencies=[Depends(require_admin)])
def refresh(db: Session = Depends(get_db)):
    job = enqueue(db, "macro.calendar", {})
    db.commit()
    return JSONResponse({"job_id": job.id if job else None, "status": "eingereiht"}, status_code=202)
