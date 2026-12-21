"""Gemeinsamer Speicher der Community (genau das, was views/community.js braucht).

Je Bereich (profiles, posts, …) hat jede Person ein eigenes Dokument, das nur sie selbst schreiben oder löschen kann.
Lesbar sind die Bereiche für alle angemeldeten Mitglieder dieser STRIVON-Instanz – mit einer Ausnahme: Meldungen
(reports) sieht jede Person nur selbst, Moderatorinnen/Moderatoren (STRIVON_MODERATOREN) sehen alle.
Moderation darf fremde Beiträge nur entfernen (nichts hinzufügen oder ändern) und fremde Dokumente löschen.
Neue Texte in Profilen, Beiträgen, Kommentaren, geteilten Plänen und Challenges prüft der Wortfilter (wortfilter.py).
"""
from __future__ import annotations

import json

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from . import crypto, db, wortfilter
from .config import settings
from .data import json_body
from .security import ApiError, check_csrf, is_moderator, require_user

router = APIRouter()

SHARED = ("profiles", "social", "posts", "reactions", "comments", "live", "sharedplans", "challenges", "chparts", "reports")
GEPRUEFT = ("profiles", "posts", "comments", "sharedplans", "challenges")  # Bereiche mit selbst geschriebenem Text
MAX_DOC_BYTES = 256 * 1024
MAX_DOCS = 5000


def _aad(coll: str, owner: str) -> str:
    return f"gemeinsam|{coll}|{owner}"


def _check(coll: str) -> None:
    if not settings().community_enabled:
        raise ApiError(503, "unavailable", "Die Community ist auf diesem Server ausgeschaltet.")
    if coll not in SHARED:
        raise ApiError(404, "sammlung", "Unbekannter Bereich.")


def _read(c, coll: str, owner: str):
    row = c.execute("SELECT body FROM shared WHERE coll = %s AND owner_id = %s", (coll, owner)).fetchone()
    return crypto.decrypt_json(row["body"], _aad(coll, owner)) if row else None


def _canon(x) -> str:
    return json.dumps(x, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def _is_removal_only(old: dict | None, new: dict) -> bool:
    """Moderation: neue Fassung darf nur Beiträge weglassen, sonst nichts ändern."""
    if not old:
        return False
    old_items = old.get("items") or []
    new_items = new.get("items")
    if not isinstance(new_items, list) or len(new_items) >= len(old_items):
        return False
    pool = [_canon(i) for i in old_items]
    for item in new_items:
        k = _canon(item)
        if k not in pool:
            return False
        pool.remove(k)
    rest_old = {k: v for k, v in old.items() if k not in ("items", "updated_at")}
    rest_new = {k: v for k, v in new.items() if k not in ("items", "updated_at")}
    return _canon(rest_old) == _canon(rest_new)


def _no_store(payload) -> JSONResponse:
    return JSONResponse(payload, headers={"Cache-Control": "no-store"})


@router.get("/konto/gemeinsam/{coll}")
def list_shared(coll: str, request: Request):
    user = require_user(request)
    _check(coll)
    with db.conn() as c:
        if coll == "reports" and not is_moderator(user):
            rows = c.execute("SELECT owner_id, body FROM shared WHERE coll = %s AND owner_id = %s", (coll, user["id"])).fetchall()
        else:
            rows = c.execute("SELECT owner_id, body FROM shared WHERE coll = %s ORDER BY updated_at DESC LIMIT %s",
                             (coll, MAX_DOCS)).fetchall()
    docs = [{"id": r["owner_id"], "data": crypto.decrypt_json(r["body"], _aad(coll, r["owner_id"]))} for r in rows]
    return _no_store({"docs": docs})


@router.get("/konto/gemeinsam/{coll}/{owner}")
def get_shared(coll: str, owner: str, request: Request):
    user = require_user(request)
    _check(coll)
    with db.conn() as c:
        if coll == "reports" and owner != user["id"] and not is_moderator(user):
            return _no_store({"exists": False, "data": None})
        d = _read(c, coll, owner)
    return _no_store({"exists": d is not None, "data": d})


@router.put("/konto/gemeinsam/{coll}/{owner}")
async def put_shared(coll: str, owner: str, request: Request):
    check_csrf(request)
    _check(coll)
    doc = await json_body(request, MAX_DOC_BYTES + 1024)
    if not isinstance(doc, dict):
        raise ApiError(400, "json", "Erwartet wird ein JSON-Objekt.")

    def run():
        user = require_user(request)
        raw = json.dumps(doc, ensure_ascii=False, separators=(",", ":")).encode()
        if len(raw) > MAX_DOC_BYTES:
            raise ApiError(413, "zu_gross", "Zu viel Inhalt (höchstens 256 KB je Bereich).")
        with db.conn() as c:
            if owner != user["id"]:
                if not (is_moderator(user) and coll == "posts" and _is_removal_only(_read(c, coll, owner), doc)):
                    raise ApiError(403, "permission_denied", "Nur eigene Inhalte können geändert werden.")
            elif coll in GEPRUEFT:
                wortfilter.neue_texte_pruefen(_read(c, coll, owner), doc)
            c.execute("""INSERT INTO shared(coll, owner_id, body, updated_at) VALUES (%s, %s, %s, now())
                         ON CONFLICT (coll, owner_id) DO UPDATE SET body = excluded.body, updated_at = now()""",
                      (coll, owner, crypto.encrypt_json(doc, _aad(coll, owner))))
        return {"ok": True}
    return _no_store(await run_in_threadpool(run))


@router.delete("/konto/gemeinsam/{coll}/{owner}")
def delete_shared(coll: str, owner: str, request: Request):
    check_csrf(request)
    user = require_user(request)
    _check(coll)
    if owner != user["id"] and not is_moderator(user):
        raise ApiError(403, "permission_denied", "Nur eigene Inhalte können gelöscht werden.")
    with db.conn() as c:
        c.execute("DELETE FROM shared WHERE coll = %s AND owner_id = %s", (coll, owner))
    return _no_store({"ok": True})
