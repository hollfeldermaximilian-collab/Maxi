"""Börsenpass-Verwaltung (private Seite): nur der Inhaber erzeugt, benennt und sperrt Zugangscodes.

GET  /access-codes              – alle Codes (freie mit Klartext zum Kopieren); legt beim ersten Aufruf
                                  die Start-Codes an (START_ACCESS_CODES, Standard 10)
POST /access-codes              – neue Codes erzeugen {count, label}
PATCH /access-codes/{id}        – Namen ändern {label}
POST /access-codes/{id}/revoke  – Code sperren; ein eingelöster Code verliert sofort den Zugang (Gerät abgemeldet)
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, Request
from mi.models import User, utcnow
from mi.models_platform import AccessCode
from mi.platform import access_codes
from mi.platform.audit import audit
from mi.platform.policy import private_mode
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..deps import client_ip, get_db, require_owner
from ..errors import ApiError, not_found

router = APIRouter(prefix="/access-codes", tags=["Börsenpass"], dependencies=[Depends(require_owner)])


class CreateBody(BaseModel):
    count: int = Field(default=1, ge=1, le=access_codes.MAX_PER_REQUEST)
    label: str | None = Field(default=None, max_length=64)


class LabelBody(BaseModel):
    label: str | None = Field(default=None, max_length=64)


def _payload(db: Session, rows: list[AccessCode]) -> dict:
    now = utcnow()
    items = [access_codes.view(db, r, now) for r in rows]
    counts = {"frei": 0, "eingeloest": 0, "gesperrt": 0}
    for it in items:
        counts[it["status"]] += 1
    return {"name": access_codes.NAME, "private": private_mode(), "counts": counts, "items": items}


@router.get("")
def list_codes(request: Request, db: Session = Depends(get_db), user: User = Depends(require_owner)):
    created = access_codes.ensure_start_codes(db, by=user.id)
    if created:
        audit(db, "code.start", user_id=user.id, ip=client_ip(request), count=created)
    db.commit()
    return _payload(db, access_codes.list_codes(db))


@router.post("")
def create_codes(body: CreateBody, request: Request, db: Session = Depends(get_db),
                 user: User = Depends(require_owner)):
    try:
        made = access_codes.create_codes(db, body.count, label=body.label, by=user.id)
    except ValueError as exc:
        raise ApiError(422, "validierung", str(exc)) from exc
    audit(db, "code.create", user_id=user.id, ip=client_ip(request), count=len(made))
    db.commit()
    return _payload(db, [r for r, _ in made])


def _get(db: Session, code_id: int) -> AccessCode:
    row = db.get(AccessCode, code_id)
    if row is None:
        raise not_found("Zugangscode")
    return row


@router.patch("/{code_id}")
def rename(code_id: int, body: LabelBody, request: Request, db: Session = Depends(get_db),
           user: User = Depends(require_owner)):
    row = _get(db, code_id)
    access_codes.set_label(row, body.label)
    audit(db, "code.label", user_id=user.id, ip=client_ip(request), target=f"code:{row.id}")
    db.commit()
    return access_codes.view(db, row)


@router.post("/{code_id}/revoke")
def revoke(code_id: int, request: Request, db: Session = Depends(get_db), user: User = Depends(require_owner)):
    row = _get(db, code_id)
    ended = access_codes.revoke(db, row)
    audit(db, "code.revoke", user_id=user.id, ip=client_ip(request), target=f"code:{row.id}", sessions=ended)
    db.commit()
    return {**access_codes.view(db, row), "sessions_ended": ended}
