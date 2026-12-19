"""Router Märkte (F-MARKETS, Kap. 03). Alle Kurszeilen tragen `freshness`."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from mi.data import licensing
from mi.markets import analysis as m_analysis
from mi.markets.assets import ALLOWED, asset_list, crypto_global, fx_matrix
from mi.markets.breadth import breadth
from mi.markets.config import cfg
from mi.markets.heatmap import PERIODS, WEIGHTS, heatmap
from mi.markets.hours import hours
from mi.markets.movers import movers
from mi.markets.overview import overview
from mi.markets.rotation import rotation
from mi.util import clean
from sqlalchemy.orm import Session

from ..deps import get_db, optional_user
from ..errors import ApiError

router = APIRouter(prefix="/markets", tags=["Märkte"], dependencies=[Depends(optional_user)])


def _universe(u: str | None) -> str | None:
    if u is None or u == "":
        return None
    return u


@router.get("")
def get_overview(db: Session = Depends(get_db)):
    """Leitindizes mit Referenzschluss, Marktstatus und Datenaktualität."""
    return clean(overview(db))


@router.get("/universes")
def get_universes():
    return {"items": cfg().get("universes", []), "default": cfg().get("heatmap_default_universe", "DAX")}


@router.get("/heatmap")
def get_heatmap(universe: str | None = Query(None, description="Index-Mitgliedschaft, z. B. DAX; leer = alle Aktien"),
                period: str = Query("1d"), weight: str = Query("market_cap"), db: Session = Depends(get_db)):
    if period not in PERIODS:
        raise ApiError(422, "validierung", f"Zeitraum muss einer von {', '.join(PERIODS)} sein")
    if weight not in WEIGHTS:
        raise ApiError(422, "validierung", f"Gewichtung muss eine von {', '.join(WEIGHTS)} sein")
    u = _universe(universe) if universe is not None else cfg().get("heatmap_default_universe", "DAX")
    return clean(heatmap(db, u, period, weight))


@router.get("/breadth")
def get_breadth(universe: str | None = Query("DAX"), days: int = Query(60, ge=5, le=250), db: Session = Depends(get_db)):
    return clean(breadth(db, _universe(universe), ad_days=days))


@router.get("/sectors")
def get_sectors(universe: str | None = Query(None), tail: int = Query(5, ge=1, le=20), db: Session = Depends(get_db)):
    return clean(rotation(db, _universe(universe), tail=tail))


@router.get("/movers")
def get_movers(universe: str | None = Query(None), min_volume: float | None = Query(None, ge=0,
               description="Mindest-Ø-Tagesumsatz in EUR"), limit: int = Query(10, ge=1, le=50),
               db: Session = Depends(get_db)):
    return clean(movers(db, _universe(universe), min_turnover_eur=min_volume, limit=limit))


@router.get("/hours")
def get_hours(days: int = Query(45, ge=1, le=120)):
    return clean(hours(holiday_days=days))


@router.get("/assets/{asset_class}")
def get_assets(asset_class: str, db: Session = Depends(get_db)):
    classes = [a.strip() for a in asset_class.split(",") if a.strip()]
    bad = [a for a in classes if a not in ALLOWED]
    if not classes or bad:
        raise ApiError(404, "nicht_gefunden", f"Unbekannte Anlageklasse: {', '.join(bad) or asset_class}")
    return clean(asset_list(db, classes))


@router.get("/fx/matrix")
def get_fx_matrix(currencies: str | None = Query(None, description="Kommagetrennt, z. B. EUR,USD,GBP"),
                  db: Session = Depends(get_db)):
    ccys = [c.strip().upper() for c in currencies.split(",")] if currencies else None
    if ccys and any(len(c) != 3 or not c.isalpha() for c in ccys):
        raise ApiError(422, "validierung", "Währungen als dreistellige ISO-Codes angeben")
    return clean(fx_matrix(db, ccys))


@router.get("/crypto/global")
def get_crypto_global(db: Session = Depends(get_db)):
    return clean(crypto_global(db))


@router.get("/analysis")
def get_analysis(db: Session = Depends(get_db)):
    """Letzte veröffentlichte (regelbasierte) Gesamtmarkt-Analyse: Bereiche, Fakten, Quellen je Fakt.

    Die Lizenz-Schranke wirkt je Fakt (siehe `mi.markets.analysis.analysis_view`): Besucher sehen alle
    Angaben aus öffentlich anzeigbaren Quellen; ausgeblendete Angaben werden je Bereich gezählt."""
    a = m_analysis.latest(db)
    if a is None:
        return {"status": "keine_analyse", "reason": "Noch keine Marktanalyse – sie entsteht, sobald die ersten "
                "Daten (Zinsen, Inflation, Devisen, Kurse oder Nachrichten) vorliegen.", "analysis": None}
    view = m_analysis.analysis_view(db, a)
    if view is None:  # ältere Analyse ohne Quellen je Fakt
        return {"analysis": None, **licensing.locked_block("Marktanalyse")}
    return clean({"status": "ok", "analysis": view})
