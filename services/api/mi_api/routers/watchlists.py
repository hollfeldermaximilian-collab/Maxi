"""Watchlists (Kap. 13) – F-ALERTS."""
from __future__ import annotations

from fastapi import APIRouter, Depends
from mi.alerts import watchlists as wls
from mi.data import read
from mi.models import User, WatchlistItem
from mi.util import clean
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..deps import current_user, get_db, require_verified_writes
from ..errors import ApiError, not_found

router = APIRouter(prefix="/watchlists", tags=["Watchlists"], dependencies=[Depends(require_verified_writes)])


class Options(BaseModel):
    notify_target: bool | None = None
    notify_news: bool | None = None
    news_min_relevance: float | None = Field(None, ge=0, le=1)
    notify_score: bool | None = None
    score_points: float | None = Field(None, ge=1, le=100)
    notify_signals: bool | None = None
    earnings_reminder_days: int | None = Field(None, ge=0, le=60)
    auto_analysis: bool | None = None
    priority: str | None = None
    channels: list[str] | None = None

    def provided(self) -> dict:
        data = self.model_dump(exclude_unset=True)
        return data


class WatchlistIn(BaseModel):
    name: str = Field(..., min_length=1, max_length=128)
    description: str | None = Field(None, max_length=2000)
    options: Options | None = None


class WatchlistUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=128)
    description: str | None = Field(None, max_length=2000)
    options: Options | None = None
    position: int | None = Field(None, ge=0, le=10_000)


class ItemIn(BaseModel):
    instrument_id: int | None = None
    ticker: str | None = Field(None, max_length=48)
    note: str | None = Field(None, max_length=4000)
    target_price: float | None = Field(None, gt=0)


class ItemUpdate(BaseModel):
    note: str | None = Field(None, max_length=4000)
    target_price: float | None = Field(None, gt=0)


def _owned(db: Session, user: User, wl_id: int):
    try:
        return wls.get_owned(db, user.id, wl_id)
    except LookupError:
        raise not_found("Watchlist") from None


def _item(db: Session, wl, item_id: int) -> WatchlistItem:
    item = db.get(WatchlistItem, item_id)
    if item is None or item.watchlist_id != wl.id:
        raise not_found("Eintrag")
    return item


def _err(exc: Exception) -> ApiError:
    return ApiError(400, "ungueltig", str(exc))


@router.get("")
def list_watchlists(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return {"items": wls.list_watchlists(db, user.id)}


@router.post("", status_code=201)
def create_watchlist(body: WatchlistIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    try:
        wl = wls.create(db, user.id, body.name, body.description, body.options.provided() if body.options else None)
    except wls.WatchlistError as exc:
        raise _err(exc) from None
    db.commit()
    return clean(wls.detail(db, user.id, wl.id))


@router.get("/containing/{instrument_id}")
def containing(instrument_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return {"items": wls.containing(db, user.id, instrument_id)}


@router.get("/{wl_id}")
def get_watchlist(wl_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _owned(db, user, wl_id)
    return clean(wls.detail(db, user.id, wl_id))


@router.put("/{wl_id}")
def update_watchlist(wl_id: int, body: WatchlistUpdate, user: User = Depends(current_user),
                     db: Session = Depends(get_db)):
    wl = _owned(db, user, wl_id)
    try:
        wls.update(db, wl, name=body.name, description=body.description,
                   options=body.options.provided() if body.options else None, position=body.position)
    except wls.WatchlistError as exc:
        raise _err(exc) from None
    db.commit()
    return clean(wls.detail(db, user.id, wl.id))


@router.delete("/{wl_id}", status_code=204)
def delete_watchlist(wl_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    wl = _owned(db, user, wl_id)
    wls.delete(db, wl)
    db.commit()


@router.post("/{wl_id}/items", status_code=201)
def add_item(wl_id: int, body: ItemIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    wl = _owned(db, user, wl_id)
    ref = body.instrument_id if body.instrument_id is not None else body.ticker
    if ref is None:
        raise ApiError(422, "validierung", "instrument_id oder ticker angeben")
    inst = read.instrument(db, ref)
    if inst is None:
        raise not_found("Instrument")
    try:
        wls.add_item(db, wl, inst.id, note=body.note, target_price=body.target_price)
    except wls.WatchlistError as exc:
        raise ApiError(409 if "bereits" in str(exc) else 400, "konflikt" if "bereits" in str(exc) else "ungueltig",
                       str(exc)) from None
    db.commit()
    return clean(wls.detail(db, user.id, wl.id))


@router.put("/{wl_id}/items/{item_id}")
def update_item(wl_id: int, item_id: int, body: ItemUpdate, user: User = Depends(current_user),
                db: Session = Depends(get_db)):
    wl = _owned(db, user, wl_id)
    item = _item(db, wl, item_id)
    fields = body.model_dump(exclude_unset=True)
    try:
        wls.update_item(db, wl, item, **fields)
    except wls.WatchlistError as exc:
        raise _err(exc) from None
    db.commit()
    return clean(wls.detail(db, user.id, wl.id))


@router.delete("/{wl_id}/items/{item_id}", status_code=204)
def remove_item(wl_id: int, item_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    wl = _owned(db, user, wl_id)
    item = _item(db, wl, item_id)
    wls.remove_item(db, wl, item)
    db.commit()
