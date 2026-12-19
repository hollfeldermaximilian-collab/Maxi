"""Router Instrumente (F-INSTRUMENT, Kap. 06/07). Liest ausschließlich die Datenbank."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from mi.analytics import fundamental, technical
from mi.analytics.technical.params import DEFAULT_PARAMS
from mi.data import licensing, read
from mi.instruments import service
from mi.news import quellencheck
from mi.util import clean
from sqlalchemy.orm import Session

from ..deps import get_db, optional_user
from ..errors import ApiError, not_found
from ..pagination import Page

router = APIRouter(prefix="/instruments", tags=["Instrumente"], dependencies=[Depends(optional_user)])

SORTS = {"ticker", "name", "change", "-change", "market_cap", "score"}


def _inst(db: Session, iid: int):
    inst = read.instrument(db, iid)
    if inst is None:
        raise not_found("Instrument")
    return inst


def _params(request: Request) -> dict:
    """Indikator-Parameter aus Query-Parametern (nur bekannte Schlüssel)."""
    return {k: v for k, v in request.query_params.items() if k in DEFAULT_PARAMS}


@router.get("")
def list_instruments(asset_class: str | None = Query(None, description="z. B. stock oder stock,etf"),
                     membership: str | None = Query(None, description="Indexmitgliedschaft, z. B. DAX"),
                     sector: str | None = None, q: str | None = Query(None, max_length=64),
                     sort: str = Query("ticker"), page: Page = Depends(), db: Session = Depends(get_db)):
    if sort not in SORTS:
        raise ApiError(422, "validierung", f"Sortierung muss eine von {', '.join(sorted(SORTS))} sein")
    items, total = service.list_instruments(db, asset_class=asset_class, membership=membership, sector=sector, q=q,
                                            sort=sort, offset=page.offset, limit=page.limit)
    return page.result(items, total)


@router.get("/facets")
def get_facets(db: Session = Depends(get_db)):
    """Verfügbare Mitgliedschaften, Sektoren und Anlageklassen für Filter."""
    return service.facets(db)


@router.get("/{iid}")
def get_instrument(iid: int, db: Session = Depends(get_db)):
    return service.detail(db, _inst(db, iid))


@router.get("/{iid}/bars")
def get_bars(iid: int, range: str = Query("1Y", alias="range"), interval: str | None = None,
             adjusted: bool = True, db: Session = Depends(get_db)):
    inst = _inst(db, iid)
    try:
        return service.bars_for_range(db, inst, range, interval, adjusted)
    except ValueError as exc:
        raise ApiError(422, "validierung", str(exc)) from exc


@router.get("/{iid}/technicals")
def get_technicals(iid: int, request: Request, timeframe: str = Query("1d"), overlays: bool = True,
                   range: str | None = Query(None, description="Zeitraum der Overlay-Reihen wie /bars"),
                   db: Session = Depends(get_db)):
    _inst(db, iid)
    if read.bars_locked(db, iid):
        return {"snapshot": {"instrument_id": iid, "available": False, **licensing.locked_block("Technische Analyse")},
                "overlays": None, "defaults": DEFAULT_PARAMS}
    params = _params(request)
    try:
        snap = technical.snapshot(db, iid, timeframe, params=params)
        out = {"snapshot": snap}
        if overlays:
            start = None
            if range:
                plan = service.RANGE_PLAN.get(range.upper())
                if plan is None:
                    raise ValueError(f"Zeitraum muss einer von {', '.join(service.RANGES)} sein")
                look = plan[1]
                now = service._now()
                start = service._ytd_start(now) if range.upper() == "YTD" else (now - look if look else None)
            out["overlays"] = technical.overlays(db, iid, timeframe, params=params, start=start)
    except ValueError as exc:
        raise ApiError(422, "validierung", str(exc)) from exc
    out["defaults"] = DEFAULT_PARAMS
    return clean(out)


@router.get("/{iid}/signals")
def get_signals(iid: int, timeframe: str | None = None, status: str | None = Query(None, pattern="^(provisorisch|bestaetigt|aufwaermphase)$"),
                page: Page = Depends(), db: Session = Depends(get_db)):
    _inst(db, iid)
    if read.bars_locked(db, iid):  # Signale stammen aus Kursdaten ohne Anzeigerecht
        out = page.result([], 0)
        out.update(licensing.locked_block("Signale"))
        return out
    try:
        items, total = service.signals(db, iid, timeframe, status, page.offset, page.limit)
    except ValueError as exc:
        raise ApiError(422, "validierung", str(exc)) from exc
    return page.result(items, total)


@router.get("/{iid}/fundamentals")
def get_fundamentals(iid: int, db: Session = Depends(get_db)):
    inst = _inst(db, iid)
    snap = fundamental.snapshot(db, inst.id)
    if not snap.get("available") and inst.asset_class == "stock":
        snap["status"] = "nicht_konfiguriert" if "konfigurieren" in (snap.get("reason") or "") else "keine_daten"
    if licensing.viewer_privileged():  # Faktor-Scores gehören zum Ranking (nur Eigentümer/Admin)
        scores = fundamental.factor_scores(db, inst.id)
        snap["factor_scores"] = {k: (v.as_dict() if v else None) for k, v in scores.items()}
    else:
        snap["factor_scores"] = {}
    return clean(snap)


@router.get("/{iid}/quellen-check")
def get_source_check(iid: int, days: int = Query(quellencheck.WINDOW_DAYS, ge=1, le=60), db: Session = Depends(get_db)):
    """Bis zu drei seriöse, unabhängige Quellen zum Wert – mit Seriositätseinordnung und Links zum Nachlesen."""
    inst = _inst(db, iid)
    if not licensing.viewer_sees_all_data():  # Seriositätsbewertungen nur auf der privaten Seite bzw. für den Inhaber
        return {"instrument": {"id": inst.id, "ticker": inst.ticker, "name": inst.name}, "available": False,
                **licensing.locked_block("Quellen-Check")}
    out = quellencheck.check(db, inst, days=days)
    out["available"] = True
    return clean(out)
