"""Private Daten je Person, synchron über alle Geräte.

Abbild der Ablage, die die App schon nutzt (store.js): je Sammlung Dokumente mit id und updated_at. Konflikte löst
der Server wie die App: das Dokument mit dem neueren updated_at gewinnt ("zuletzt geändert gewinnt"). Gelöschte
Dokumente bleiben als Grabstein (ohne Inhalt) stehen, damit ein älterer Stand von einem anderen Gerät sie nicht
wiederbelebt. Jede Änderung bekommt eine fortlaufende Nummer (seq); Geräte holen mit ?seit=<seq> nur Neues.

Inhalte liegen verschlüsselt in der Datenbank (AES-256-GCM, gebunden an Person/Sammlung/Dokument).
"""
from __future__ import annotations

import datetime as dt
import json
import re

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from . import crypto, db
from .config import settings
from .security import ApiError, check_csrf, require_user

router = APIRouter()

PREMIUM_COLLS = frozenset({"foodlog", "foods", "recipes"})  # siehe billing.py
COLLS = ("meta", "sessions", "foodlog", "foods", "recipes", "metrics", "activities", "xp", "planversions", "templates", "consents",
         "photos",  # Fortschrittsfotos: ein Dokument je Foto {id, date, mime, data: Base64-JPEG}, höchstens 1 MB
         "myexercises")  # eigene Übungen, nur für diese Person: {id, name, category, kg, sets, reps}
ID_RE = re.compile(r"^[A-Za-z0-9_.:-]{1,200}$")
MAX_DOC_BYTES = 1_000_000
MAX_BODY_BYTES = 1_200_000
PAGE = 500


def iso_now() -> str:
    t = dt.datetime.now(dt.UTC)
    return t.strftime("%Y-%m-%dT%H:%M:%S.") + f"{t.microsecond // 1000:03d}Z"


def _aad(user_id: str, coll: str, doc_id: str) -> str:
    return f"privat|{user_id}|{coll}|{doc_id}"


def check_path(coll: str, doc_id: str | None = None) -> None:
    if coll not in COLLS:
        raise ApiError(404, "sammlung", "Unbekannte Sammlung.")
    if doc_id is not None and not ID_RE.match(doc_id):
        raise ApiError(400, "id", "Ungültige Dokument-ID.")


def read_doc(c, user_id: str, coll: str, doc_id: str) -> dict | None:
    row = c.execute("SELECT body, deleted FROM docs WHERE user_id = %s AND coll = %s AND doc_id = %s",
                    (user_id, coll, doc_id)).fetchone()
    if not row or row["deleted"] or row["body"] is None:
        return None
    return crypto.decrypt_json(row["body"], _aad(user_id, coll, doc_id))


def all_docs(c, user_id: str, coll: str) -> list[dict]:
    rows = c.execute("SELECT doc_id, body FROM docs WHERE user_id = %s AND coll = %s AND NOT deleted ORDER BY doc_id",
                     (user_id, coll)).fetchall()
    return [crypto.decrypt_json(r["body"], _aad(user_id, coll, r["doc_id"])) for r in rows]


def lock_user(c, user_id: str) -> None:
    # Schreibvorgänge je Person nacheinander: so sind die seq-Nummern einer Person immer in Commit-Reihenfolge
    c.execute("SELECT pg_advisory_xact_lock(hashtext('strivon-docs'), hashtext(%s))", (user_id,))


def write_doc(c, user_id: str, coll: str, doc_id: str, doc: dict) -> dict:
    """Speichert ein Dokument (zuletzt geändert gewinnt). Rückgabe: {"ok", "behalten": "neu"|"server", "seq"}."""
    lock_user(c, user_id)
    doc = {**doc, "id": doc_id}
    if not isinstance(doc.get("updated_at"), str) or not doc["updated_at"]:
        doc["updated_at"] = iso_now()
    doc["updated_at"] = doc["updated_at"][:40]
    raw = json.dumps(doc, ensure_ascii=False, separators=(",", ":"))
    size = len(raw.encode())
    if size > MAX_DOC_BYTES:
        raise ApiError(413, "zu_gross", "Dieser Eintrag ist zu groß (höchstens 1 MB).")
    cur = c.execute("SELECT updated_at, deleted, size, seq FROM docs WHERE user_id = %s AND coll = %s AND doc_id = %s",
                    (user_id, coll, doc_id)).fetchone()
    if cur and (doc["updated_at"] < cur["updated_at"] or (cur["deleted"] and doc["updated_at"] <= cur["updated_at"])):
        return {"ok": True, "behalten": "server", "seq": cur["seq"]}
    used = c.execute("SELECT coalesce(sum(size), 0) AS n FROM docs WHERE user_id = %s", (user_id,)).fetchone()["n"]
    if used - (cur["size"] if cur else 0) + size > settings().user_quota_bytes:
        raise ApiError(413, "speicher_voll", "Dein Speicherplatz auf diesem Server ist voll. Bitte alte Daten löschen.")
    body = crypto.encrypt_json(doc, _aad(user_id, coll, doc_id))
    seq = c.execute("""INSERT INTO docs(user_id, coll, doc_id, seq, updated_at, deleted, body, size)
                       VALUES (%s, %s, %s, nextval('doc_seq'), %s, false, %s, %s)
                       ON CONFLICT (user_id, coll, doc_id) DO UPDATE SET seq = excluded.seq, updated_at = excluded.updated_at,
                         deleted = false, body = excluded.body, size = excluded.size
                       RETURNING seq""", (user_id, coll, doc_id, doc["updated_at"], body, size)).fetchone()["seq"]
    return {"ok": True, "behalten": "neu", "seq": seq}


def delete_doc(c, user_id: str, coll: str, doc_id: str) -> int | None:
    lock_user(c, user_id)
    cur = c.execute("SELECT updated_at FROM docs WHERE user_id = %s AND coll = %s AND doc_id = %s",
                    (user_id, coll, doc_id)).fetchone()
    # Grabstein mindestens so neu wie der gelöschte Stand (falls die Uhr des Geräts vorging)
    stamp = max(iso_now(), cur["updated_at"]) if cur else iso_now()
    row = c.execute("""INSERT INTO docs(user_id, coll, doc_id, seq, updated_at, deleted, body, size)
                       VALUES (%s, %s, %s, nextval('doc_seq'), %s, true, NULL, 0)
                       ON CONFLICT (user_id, coll, doc_id) DO UPDATE SET seq = excluded.seq, updated_at = excluded.updated_at,
                         deleted = true, body = NULL, size = 0
                       RETURNING seq""", (user_id, coll, doc_id, stamp)).fetchone()
    return row["seq"]


def _max_seq(c, user_id: str) -> int:
    return c.execute("SELECT coalesce(max(seq), 0) AS s FROM docs WHERE user_id = %s", (user_id,)).fetchone()["s"]


async def json_body(request: Request, limit: int = MAX_BODY_BYTES):
    raw = await request.body()
    if len(raw) > limit:
        raise ApiError(413, "zu_gross", "Anfrage zu groß.")
    try:
        return json.loads(raw or b"null")
    except ValueError as e:
        raise ApiError(400, "json", "Ungültiges JSON.") from e


def _no_store(payload) -> JSONResponse:
    return JSONResponse(payload, headers={"Cache-Control": "no-store"})


# ------------------------------------------------------------------ Endpunkte
@router.get("/konto/daten")
def changes(request: Request, seit: int = 0):
    """Änderungen seit seq (alle Sammlungen). data = null heißt gelöscht."""
    user = require_user(request)
    with db.conn() as c:
        c.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        rows = c.execute("""SELECT coll, doc_id, seq, deleted, body FROM docs WHERE user_id = %s AND seq > %s
                            ORDER BY seq LIMIT %s""", (user["id"], max(0, seit), PAGE + 1)).fetchall()
        more = len(rows) > PAGE
        rows = rows[:PAGE]
        out = [{"coll": r["coll"], "id": r["doc_id"],
                "data": None if r["deleted"] else crypto.decrypt_json(r["body"], _aad(user["id"], r["coll"], r["doc_id"]))}
               for r in rows]
        seq = rows[-1]["seq"] if rows else max(seit, 0)
        if not more:
            seq = max(seq, _max_seq(c, user["id"]))
    return _no_store({"changes": out, "seq": seq, "mehr": more})


@router.get("/konto/daten/{coll}")
def list_coll(coll: str, request: Request):
    user = require_user(request)
    check_path(coll)
    with db.conn() as c:
        c.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        docs = all_docs(c, user["id"], coll)
        seq = _max_seq(c, user["id"])
    return _no_store({"docs": [{"id": d.get("id"), "data": d} for d in docs], "seq": seq})


@router.get("/konto/daten/{coll}/{doc_id}")
def get_one(coll: str, doc_id: str, request: Request):
    user = require_user(request)
    check_path(coll, doc_id)
    with db.conn() as c:
        d = read_doc(c, user["id"], coll, doc_id)
    return _no_store({"exists": d is not None, "data": d})


@router.put("/konto/daten/{coll}/{doc_id}")
async def put_one(coll: str, doc_id: str, request: Request):
    check_csrf(request)
    check_path(coll, doc_id)
    doc = await json_body(request)
    if not isinstance(doc, dict):
        raise ApiError(400, "json", "Erwartet wird ein JSON-Objekt.")

    def run():
        user = require_user(request)
        with db.conn() as c:
            if coll in PREMIUM_COLLS:  # Ernährung schreiben nur mit Premium (Lesen, Export und Löschen gehen immer)
                from .billing import require_premium
                require_premium(c, user["id"])
            return write_doc(c, user["id"], coll, doc_id, doc)
    return _no_store(await run_in_threadpool(run))


@router.delete("/konto/daten/{coll}/{doc_id}")
def delete_one(coll: str, doc_id: str, request: Request):
    check_csrf(request)
    user = require_user(request)
    check_path(coll, doc_id)
    with db.conn() as c:
        seq = delete_doc(c, user["id"], coll, doc_id)
    return _no_store({"ok": True, "seq": seq})
