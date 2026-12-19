"""Screener (Kap. 13) – F-STRATEGY.

Filter sind ausschließlich Whitelist-Strukturen {field, op, value} (kein freies SQL). Natürliche Sprache
wird über POST /screener/parse in einen *Vorschlag* übersetzt, der vor der Ausführung angezeigt und
bestätigt werden muss (`confirm_required`).

Öffentlich (auch ohne Konto): Feldkatalog, Übersetzen (regelbasiert), Ausführen, CSV-Export.
Gespeicherte Screens sind persönlich (Konto mit bestätigter E-Mail). Score-/Ranking-Felder und
die KI-Übersetzung stehen nur Eigentümer/Admin zur Verfügung; Kurswerte unterliegen der
Lizenz-Schranke (`mi.data.licensing`).
"""
from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from mi.data.licensing import viewer_privileged
from mi.models import User
from mi.models_strategy import SavedScreen
from mi.screener import engine, nl
from mi.screener.fields import ASSET_CLASSES, DEFAULT_COLUMNS, MEMBERSHIPS, SECTORS, catalog
from mi.screener.filters import FilterError, describe, validate_definition
from mi.util import clean, iso, utcnow
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..deps import current_user, get_db, optional_user, optional_user_csrf, rate_limit, require_verified
from ..errors import ApiError, not_found
from ..pagination import Page

router = APIRouter(prefix="/screener", tags=["Screener"], dependencies=[Depends(optional_user)])

EXAMPLES = ["KGV unter 15", "Dividendenrendite über 3 %", "DAX-Werte mit RSI unter 30", "Marktkapitalisierung > 10 Mrd",
            "S&P 500 mit Performance 6 Monate über 10 % sortiert nach Gesamtscore"]


class ParseIn(BaseModel):
    query: str = Field(..., min_length=1, max_length=nl.MAX_LEN)
    use_ai: bool = False


class RunIn(BaseModel):
    definition: dict[str, Any]


class SavedIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=128)
    definition: dict[str, Any]
    nl_query: str | None = Field(None, max_length=nl.MAX_LEN)


class SavedUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=128)
    definition: dict[str, Any] | None = None
    nl_query: str | None = Field(None, max_length=nl.MAX_LEN)


def _score_keys() -> set[str]:
    from mi.screener.fields import FIELDS

    return {k for k, f in FIELDS.items() if f.source == "score"}


def _guard_definition(defn: dict | None) -> dict | None:
    """Besucher/Nutzer: Score-/Ranking-Felder sind dem Eigentümer vorbehalten."""
    if viewer_privileged() or not isinstance(defn, dict):
        return defn
    keys = _score_keys()
    used = {f.get("field") for f in (defn.get("filters") or []) if isinstance(f, dict)}
    sort = defn.get("sort") if isinstance(defn.get("sort"), dict) else {}
    if used & keys or sort.get("field") in keys:
        raise ApiError(403, "nur_eigentuemer", "Score- und Ranking-Felder stehen nur dem Eigentümer zur Verfügung")
    out = dict(defn)
    if isinstance(out.get("columns"), list):
        out["columns"] = [c for c in out["columns"] if c not in keys]
    return out


def _invalid(e: FilterError) -> ApiError:
    return ApiError(422, "validierung", "Filter ungültig", {"problems": e.problems})


def _own(db: Session, user: User, sid: int) -> SavedScreen:
    s = db.get(SavedScreen, sid)
    if s is None or s.user_id != user.id:
        raise not_found("Gespeicherter Screen")
    return s


def _saved_view(s: SavedScreen) -> dict:
    return {"id": s.id, "name": s.name, "definition": s.definition, "nl_query": s.nl_query,
            "description": describe(s.definition), "created_at": iso(s.created_at), "updated_at": iso(s.updated_at)}


@router.get("/fields")
def fields() -> dict:
    priv = viewer_privileged()
    fields_ = [f for f in catalog() if priv or f.get("source") != "score"]
    keys = _score_keys()
    return {"fields": fields_, "memberships": list(MEMBERSHIPS),
            "asset_classes": [a for a in ASSET_CLASSES if a not in ("index", "fx")], "sectors": list(SECTORS),
            "default_columns": DEFAULT_COLUMNS if priv else [c for c in DEFAULT_COLUMNS if c not in keys],
            "examples": EXAMPLES if priv else [e for e in EXAMPLES if "score" not in e.lower()],
            "ai_available": priv,
            "notes": ["Fehlende Werte werden nicht als 0 gewertet – betroffene Titel fallen aus dem Ergebnis.",
                      "Marktkapitalisierung und Umsatz in EUR zum aktuellen Devisenkurs.",
                      "Fundamentaldaten: jeweils jüngster veröffentlichter Wert (TTM bevorzugt)."]}


@router.post("/parse", dependencies=[Depends(rate_limit("screener_parse", 60, 60))])
def parse(body: ParseIn, user: User | None = Depends(optional_user_csrf), db: Session = Depends(get_db)) -> dict:
    """Natürliche Sprache → Filterstruktur (Vorschlag, muss vor Ausführung bestätigt werden).

    KI-Übersetzung (`use_ai`) nur für Eigentümer/Admin; sonst regelbasiert."""
    if body.use_ai and not viewer_privileged():
        raise ApiError(403, "nur_eigentuemer", "KI-Funktionen stehen nur dem Eigentümer zur Verfügung")
    res = nl.parse_with_ai(db, body.query) if body.use_ai else nl.parse(body.query, db)
    if body.use_ai:
        db.commit()  # KI-Aufruf wird protokolliert (Kosten)
    return clean(res)


@router.post("/run", dependencies=[Depends(rate_limit("screener_run", 30, 60))])
def run(body: RunIn, page: Page = Depends(), user: User | None = Depends(optional_user_csrf),
        db: Session = Depends(get_db)) -> dict:
    try:
        res = engine.evaluate(db, _guard_definition(body.definition))
    except FilterError as e:
        raise _invalid(e) from None
    rows = res.pop("rows")
    out = page.result(rows[page.offset:page.offset + page.limit + 1], len(rows))
    out.update(res)
    return clean(out)


@router.get("/export", dependencies=[Depends(rate_limit("screener_export", 10, 60))])
def export(saved_id: int | None = None, definition: str | None = Query(None, max_length=8000),
           user: User | None = Depends(optional_user), db: Session = Depends(get_db)) -> Response:
    if saved_id is not None:
        if user is None:
            raise ApiError(401, "nicht_angemeldet", "Anmeldung erforderlich")
        defn = _own(db, user, saved_id).definition
        name = f"screener-{saved_id}"
    elif definition:
        try:
            defn = json.loads(definition)
        except ValueError:
            raise ApiError(422, "validierung", "definition muss gültiges JSON sein") from None
        name = "screener"
    else:
        raise ApiError(422, "validierung", "saved_id oder definition erforderlich")
    defn = _guard_definition(defn)
    try:
        csv_text = engine.to_csv(db, defn)
    except FilterError as e:
        raise _invalid(e) from None
    fname = f"{name}-{utcnow().strftime('%Y%m%d-%H%M')}.csv"
    return Response(content=csv_text.encode("utf-8"), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{fname}"', "Cache-Control": "no-store"})


@router.get("/saved")
def list_saved(page: Page = Depends(), user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    q = select(SavedScreen).where(SavedScreen.user_id == user.id)
    total = db.scalar(select(func.count()).select_from(q.subquery())) or 0
    rows = db.scalars(q.order_by(SavedScreen.updated_at.desc(), SavedScreen.id.desc()).offset(page.offset)
                      .limit(page.limit + 1))
    return page.result([_saved_view(s) for s in rows], total)


@router.post("/saved", status_code=201)
def create_saved(body: SavedIn, user: User = Depends(require_verified), db: Session = Depends(get_db)) -> dict:
    try:
        defn = validate_definition(body.definition)
    except FilterError as e:
        raise _invalid(e) from None
    s = SavedScreen(user_id=user.id, name=body.name.strip(), definition=defn, nl_query=body.nl_query,
                    created_at=utcnow(), updated_at=utcnow())
    db.add(s)
    db.commit()
    return _saved_view(s)


@router.get("/saved/{sid}")
def get_saved(sid: int, user: User = Depends(current_user), db: Session = Depends(get_db)) -> dict:
    return _saved_view(_own(db, user, sid))


@router.patch("/saved/{sid}")
def update_saved(sid: int, body: SavedUpdate, user: User = Depends(require_verified),
                 db: Session = Depends(get_db)) -> dict:
    s = _own(db, user, sid)
    if body.definition is not None:
        try:
            s.definition = validate_definition(body.definition)
        except FilterError as e:
            raise _invalid(e) from None
    if body.name is not None:
        s.name = body.name.strip()
    if body.nl_query is not None:
        s.nl_query = body.nl_query
    s.updated_at = utcnow()
    db.commit()
    return _saved_view(s)


@router.delete("/saved/{sid}", status_code=204)
def delete_saved(sid: int, user: User = Depends(require_verified), db: Session = Depends(get_db)) -> Response:
    db.delete(_own(db, user, sid))
    db.commit()
    return Response(status_code=204)
