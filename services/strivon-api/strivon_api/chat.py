"""Freunde-Chats (einzeln und in Gruppen), Einmal-Fotos und Profilbilder.

Regeln (der Server erzwingt sie, die App zeigt sie nur an):
- Chatten nur unter gegenseitigen Freunden (beide stehen in shared/social.friends des anderen); wer blockiert ist
  (social.blocked, in beide Richtungen), kann nicht mehr schreiben, und seine Nachrichten werden nicht ausgeliefert –
  auch nicht in Gruppen. Gruppen legt jemand mit eigenen Freunden an (höchstens 20 Mitglieder).
- Einmal-Foto: Jede Empfängerin/jeder Empfänger kann es genau einmal öffnen (POST …/oeffnen liefert die Bytes und
  vermerkt sofort „angesehen“). Haben alle es gesehen, werden die Bild-Bytes sofort gelöscht; die Nachricht bleibt als
  „Angesehen“ stehen. Unangesehene Fotos verfallen nach 7 Tagen. Wer es geschickt hat, kann es nicht mehr öffnen.
- Melden: Texte und Einmal-Fotos. Beim Foto schickt die App die angezeigten Bytes mit; angenommen wird nur, was zur beim
  Hochladen gespeicherten SHA-256 passt. Meldungen sehen nur Betreiber/Moderation (CLI `strivon chat meldungen`).
- Texte und Gruppennamen prüft der Wortfilter (wortfilter.py) vor dem Speichern.
- Alles verschlüsselt in der Datenbank (Texte, Gruppennamen, Bilder, Meldungen; AES-256-GCM, gebunden an das Objekt).
- Push (Web-Push und APNs, falls eingeschaltet) nennt nur, von wem etwas kam – nie den Inhalt.
"""
from __future__ import annotations

import base64
import binascii
import datetime as dt
import hashlib
import logging
import secrets

from fastapi import APIRouter, BackgroundTasks, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool

from . import crypto, db, wortfilter
from .config import settings
from .data import json_body
from .security import ApiError, check_csrf, rate_ok, require_user

log = logging.getLogger("strivon.chat")
router = APIRouter()

MAX_MITGLIEDER = 20
MAX_TEXT = 2000
MAX_NAME = 60
MAX_FOTO_BYTES = 1_572_864  # 1,5 MB (die App verkleinert vorher auf höchstens 1600 px)
MAX_PROFILBILD_BYTES = 300 * 1024
DAUERN = (3, 5, 10, 0)  # Sekunden; 0 = bis zum Schließen
FOTO_TAGE = 7
SEITE = 50
INFO_SCREENSHOT = "{name} hat einen Screenshot gemacht"
INFO_VERLASSEN = "{name} hat die Gruppe verlassen"


# ------------------------------------------------------------------ Hilfen
def _no_store(payload) -> JSONResponse:
    return JSONResponse(payload, headers={"Cache-Control": "no-store"})


def _iso(t: dt.datetime | None) -> str | None:
    return t.astimezone(dt.UTC).isoformat().replace("+00:00", "Z") if t else None


def _check_enabled() -> None:
    if not settings().community_enabled:
        raise ApiError(503, "unavailable", "Die Community ist auf diesem Server ausgeschaltet.")


def _social(c, uid: str) -> tuple[set[str], set[str]]:
    """(Freunde, Blockierte) aus dem Community-Dokument shared/social der Person."""
    from .community import _read
    try:
        d = _read(c, "social", uid) or {}
    except ValueError:
        d = {}
    ids = lambda k: {x for x in (d.get(k) or []) if isinstance(x, str)}  # noqa: E731
    return ids("friends"), ids("blocked")


class _Graph:
    """Freundschaften/Blockaden, je Anfrage einmal gelesen."""

    def __init__(self, c):
        self.c, self.cache = c, {}

    def of(self, uid: str) -> tuple[set[str], set[str]]:
        if uid not in self.cache:
            self.cache[uid] = _social(self.c, uid)
        return self.cache[uid]

    def friends(self, a: str, b: str) -> bool:
        return b in self.of(a)[0] and a in self.of(b)[0]

    def blocked(self, a: str, b: str) -> bool:
        return b in self.of(a)[1] or a in self.of(b)[1]


def _name(c, uid: str | None) -> str:
    """Anzeigename aus dem Community-Profil, sonst Kontoname."""
    if uid:
        from .community import _read
        try:
            p = _read(c, "profiles", uid) or {}
        except ValueError:
            p = {}
        n = p.get("display_name") if isinstance(p.get("display_name"), str) else None
        if not n:
            row = c.execute("SELECT name FROM users WHERE id = %s", (uid,)).fetchone()
            n = row["name"] if row else None
        if n:
            return n.strip()[:60]
    return "Jemand"


def _aad_chat(chat_id: str) -> str:
    return f"chat|{chat_id}"


def _aad_msg(chat_id: str, mid: int) -> str:
    return f"chat|{chat_id}|{mid}"


def _aad_foto(mid: int) -> str:
    return f"foto|{mid}"


def _aad_bild(uid: str) -> str:
    return f"profilbild|{uid}"


def _aad_meldung(nachricht_id: int) -> str:
    return f"meldung|{nachricht_id}"


def _bildart(raw: bytes, content_type: str | None) -> str:
    """image/jpeg oder image/webp – geprüft an den ersten Bytes, nicht nur am Header."""
    if raw[:3] == b"\xff\xd8\xff":
        mime = "image/jpeg"
    elif raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        mime = "image/webp"
    else:
        raise ApiError(415, "bildformat", "Nur JPEG- oder WebP-Bilder.")
    if (content_type or "").split(";")[0].strip().lower() != mime:
        raise ApiError(415, "bildformat", "Nur JPEG- oder WebP-Bilder.")
    return mime


async def _bild_body(request: Request, limit: int) -> bytes:
    if int(request.headers.get("content-length") or 0) > limit:
        raise ApiError(413, "zu_gross", f"Bild zu groß (höchstens {limit // 1024} KB).")
    raw = await request.body()
    if len(raw) > limit:
        raise ApiError(413, "zu_gross", f"Bild zu groß (höchstens {limit // 1024} KB).")
    if not raw:
        raise ApiError(400, "bild_fehlt", "Kein Bild.")
    return raw


def _member(c, chat_id: str, uid: str, lock: bool = False) -> dict:
    row = c.execute("SELECT id, art, name, paar FROM chats WHERE id = %s" + (" FOR UPDATE" if lock else ""),
                    (chat_id,)).fetchone()
    if not row or not c.execute("SELECT 1 FROM chat_mitglieder WHERE chat_id = %s AND user_id = %s",
                                (chat_id, uid)).fetchone():
        raise ApiError(404, "chat", "Diesen Chat gibt es nicht.")
    return row


def _members(c, chat_id: str) -> list[str]:
    return [r["user_id"] for r in c.execute("SELECT user_id FROM chat_mitglieder WHERE chat_id = %s ORDER BY user_id",
                                            (chat_id,)).fetchall()]


def _paar_partner(chat: dict, uid: str) -> str | None:
    if chat["art"] != "einzel" or not chat["paar"]:
        return None
    a, _, b = chat["paar"].partition("|")
    return b if a == uid else a


def _chat_name(chat: dict) -> str | None:
    return crypto.decrypt_json(chat["name"], _aad_chat(chat["id"])) if chat["name"] else None


def _hidden(c, g: _Graph, chat_id: str, uid: str) -> list[str]:
    """Absender, deren Nachrichten diese Person nicht sehen soll (Blockade in eine der beiden Richtungen) – auch
    frühere Mitglieder, die ausgetreten sind."""
    others = {r["von"] for r in c.execute("SELECT DISTINCT von FROM chat_nachrichten WHERE chat_id = %s AND von IS NOT NULL",
                                          (chat_id,)).fetchall()} | set(_members(c, chat_id))
    return sorted(o for o in others if o != uid and g.blocked(uid, o))


def _info(c, chat_id: str, text: str) -> None:
    row = c.execute("INSERT INTO chat_nachrichten(chat_id, von, art) VALUES (%s, NULL, 'info') RETURNING id",
                    (chat_id,)).fetchone()
    c.execute("UPDATE chat_nachrichten SET body = %s WHERE id = %s",
              (crypto.encrypt_json({"text": text}, _aad_msg(chat_id, row["id"])), row["id"]))


def purge(c) -> int:
    """Bild-Bytes löschen, sobald alle Empfänger das Foto gesehen haben oder es abgelaufen ist."""
    return c.execute("""UPDATE chat_fotos f SET bild = NULL WHERE bild IS NOT NULL AND (laeuft_ab <= now() OR NOT EXISTS (
                          SELECT 1 FROM chat_foto_empfaenger e WHERE e.nachricht_id = f.nachricht_id
                          AND e.angesehen_at IS NULL))""").rowcount


def _push(empfaenger: list[str], body: str, chat_id: str) -> None:
    """Mitteilung an alle aktiven Geräte (ohne Inhalt); Fehler beim Versand bleiben folgenlos."""
    s = settings()
    if not (s.push_enabled and empfaenger):
        return
    from . import push
    with db.conn() as c:
        subs = c.execute("SELECT * FROM push_subs WHERE aktiv AND user_id = ANY(%s)", (empfaenger,)).fetchall()
    msg = {"title": "STRIVON", "body": body, "url": "./#community", "tag": f"strivon-chat-{chat_id}"}
    for sub in subs:
        try:
            push.deliver(sub, msg)
        except Exception:  # noqa: BLE001
            log.exception("Chat-Mitteilung fehlgeschlagen")


# ------------------------------------------------------------------ Darstellung
def _msg_json(c, row: dict, uid: str) -> dict:
    base = {"id": row["id"], "von": row["von"], "zeit": _iso(row["created_at"]), "art": row["art"]}
    if row["art"] in ("text", "info"):
        body = crypto.decrypt_json(row["body"], _aad_msg(row["chat_id"], row["id"])) if row["body"] else {}
        return {**base, "text": body.get("text", "")}
    f = c.execute("SELECT dauer, bild IS NOT NULL AS da, laeuft_ab FROM chat_fotos WHERE nachricht_id = %s",
                  (row["id"],)).fetchone()
    emp = c.execute("SELECT user_id, angesehen_at, screenshot_at FROM chat_foto_empfaenger WHERE nachricht_id = %s",
                    (row["id"],)).fetchall()
    gesehen = [e["user_id"] for e in emp if e["angesehen_at"]]
    abgelaufen = not f or not f["da"] or f["laeuft_ab"] <= dt.datetime.now(dt.UTC)
    mine = next((e for e in emp if e["user_id"] == uid), None)
    if row["von"] == uid:
        status = "angesehen" if emp and len(gesehen) == len(emp) else "abgelaufen" if abgelaufen else "neu"
    elif mine:
        status = "angesehen" if mine["angesehen_at"] else "abgelaufen" if abgelaufen else "neu"
    else:
        status = "abgelaufen"
    return {**base, "foto": {"id": row["id"], "status": status, "dauer": f["dauer"] if f else 0,
                             "angesehen_von": gesehen, "screenshot_von": [e["user_id"] for e in emp if e["screenshot_at"]],
                             "kann_oeffnen": bool(mine and not mine["angesehen_at"] and not abgelaufen)}}


def _vorschau(c, row: dict) -> dict:
    if row["art"] == "foto":
        text = "Einmal-Foto"
    else:
        body = crypto.decrypt_json(row["body"], _aad_msg(row["chat_id"], row["id"])) if row["body"] else {}
        text = str(body.get("text", ""))
        text = text if len(text) <= 80 else text[:79] + "…"
    return {"art": row["art"], "von": row["von"], "zeit": _iso(row["created_at"]), "vorschau": text}


def _chat_json(c, g: _Graph, chat: dict, uid: str) -> dict:
    mitglieder = _members(c, chat["id"])
    hidden = _hidden(c, g, chat["id"], uid)
    last = c.execute("""SELECT id, chat_id, von, art, body, created_at FROM chat_nachrichten
                        WHERE chat_id = %s AND (von IS NULL OR NOT von = ANY(%s)) ORDER BY id DESC LIMIT 1""",
                     (chat["id"], hidden)).fetchone()
    seen = c.execute("SELECT gelesen_bis FROM chat_mitglieder WHERE chat_id = %s AND user_id = %s",
                     (chat["id"], uid)).fetchone()
    unread = c.execute("""SELECT count(*) AS n FROM chat_nachrichten WHERE chat_id = %s AND id > %s
                          AND von IS NOT NULL AND von <> %s AND NOT von = ANY(%s)""",
                       (chat["id"], seen["gelesen_bis"] if seen else 0, uid, hidden)).fetchone()["n"]
    return {"id": chat["id"], "art": chat["art"], "name": _chat_name(chat), "mitglieder": mitglieder,
            "zuletzt": _vorschau(c, last) if last else None, "ungelesen": unread}


# ------------------------------------------------------------------ Chats
class ChatIn(BaseModel):
    mitglieder: list[str] = []
    name: str | None = None


class NameIn(BaseModel):
    name: str | None = None


class GelesenIn(BaseModel):
    bis: int = 0


class TextIn(BaseModel):
    text: str = ""


def _clean_name(name: str | None) -> str | None:
    n = " ".join((name or "").split())
    if len(n) > MAX_NAME:
        raise ApiError(400, "name", f"Name zu lang (höchstens {MAX_NAME} Zeichen).")
    wortfilter.pruefen(n)
    return n or None


@router.get("/konto/freunde/chats")
def chats(request: Request):
    _check_enabled()
    user = require_user(request)
    uid = user["id"]
    with db.conn() as c:
        g = _Graph(c)
        rows = c.execute("""SELECT k.id, k.art, k.name, k.paar FROM chats k JOIN chat_mitglieder m ON m.chat_id = k.id
                            WHERE m.user_id = %s""", (uid,)).fetchall()
        out = []
        for chat in rows:
            other = _paar_partner(chat, uid)
            if other and g.blocked(uid, other):
                continue  # Einzelchat mit blockierter Person: ausgeblendet
            out.append(_chat_json(c, g, chat, uid))
    out.sort(key=lambda x: (x["zuletzt"] or {}).get("zeit") or "", reverse=True)
    return _no_store({"chats": out})


@router.post("/konto/freunde/chats")
def chat_neu(body: ChatIn, request: Request):
    check_csrf(request)
    _check_enabled()
    user = require_user(request)
    uid = user["id"]
    andere = list(dict.fromkeys(m for m in body.mitglieder if isinstance(m, str) and m and m != uid))
    if not 1 <= len(andere) <= MAX_MITGLIEDER - 1:
        raise ApiError(400, "mitglieder", f"Bitte 1 bis {MAX_MITGLIEDER - 1} Freunde auswählen.")
    name = _clean_name(body.name)
    with db.conn() as c:
        if not rate_ok(c, f"chat-neu:{uid}", 30, 3600):
            raise ApiError(429, "rate_limited", "Zu viele neue Chats. Bitte später erneut versuchen.")
        g = _Graph(c)
        for o in andere:
            if g.blocked(uid, o):
                raise ApiError(403, "blockiert", "Mit dieser Person kannst du nicht chatten.")
            if not g.friends(uid, o):
                raise ApiError(403, "nicht_befreundet", "Chatten geht nur mit Freunden (beide haben sich hinzugefügt).")
        if len(andere) == 1 and not name:
            paar = "|".join(sorted((uid, andere[0])))
            chat = c.execute("SELECT id, art, name, paar FROM chats WHERE paar = %s FOR UPDATE", (paar,)).fetchone()
            if not chat:
                chat = c.execute("""INSERT INTO chats(id, art, paar) VALUES (%s, 'einzel', %s)
                                    RETURNING id, art, name, paar""", ("c_" + secrets.token_hex(12), paar)).fetchone()
            for m in (uid, andere[0]):
                c.execute("INSERT INTO chat_mitglieder(chat_id, user_id) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                          (chat["id"], m))
        else:
            cid = "c_" + secrets.token_hex(12)
            chat = c.execute("INSERT INTO chats(id, art, name) VALUES (%s, 'gruppe', %s) RETURNING id, art, name, paar",
                             (cid, crypto.encrypt_json(name, _aad_chat(cid)) if name else None)).fetchone()
            for m in (uid, *andere):
                c.execute("INSERT INTO chat_mitglieder(chat_id, user_id) VALUES (%s, %s)", (cid, m))
        return _no_store({"chat": _chat_json(c, g, chat, uid)})


@router.patch("/konto/freunde/chats/{chat_id}")
def chat_umbenennen(chat_id: str, body: NameIn, request: Request):
    check_csrf(request)
    _check_enabled()
    user = require_user(request)
    name = _clean_name(body.name)
    with db.conn() as c:
        chat = _member(c, chat_id, user["id"], lock=True)
        if chat["art"] != "gruppe":
            raise ApiError(400, "einzelchat", "Nur Gruppen haben einen Namen.")
        c.execute("UPDATE chats SET name = %s WHERE id = %s",
                  (crypto.encrypt_json(name, _aad_chat(chat_id)) if name else None, chat_id))
        chat = c.execute("SELECT id, art, name, paar FROM chats WHERE id = %s", (chat_id,)).fetchone()
        return _no_store({"chat": _chat_json(c, _Graph(c), chat, user["id"])})


@router.post("/konto/freunde/chats/{chat_id}/verlassen")
def chat_verlassen(chat_id: str, request: Request):
    check_csrf(request)
    _check_enabled()
    user = require_user(request)
    uid = user["id"]
    with db.conn() as c:
        chat = _member(c, chat_id, uid, lock=True)
        _leave(c, chat, uid)
    return _no_store({"ok": True})


def _leave(c, chat: dict, uid: str, info: bool = True) -> None:
    c.execute("DELETE FROM chat_mitglieder WHERE chat_id = %s AND user_id = %s", (chat["id"], uid))
    # Noch nicht gesehene Fotos dieses Chats bekommt die Person nicht mehr
    c.execute("""DELETE FROM chat_foto_empfaenger e USING chat_nachrichten n WHERE e.nachricht_id = n.id
                 AND n.chat_id = %s AND e.user_id = %s AND e.angesehen_at IS NULL""", (chat["id"], uid))
    if not _members(c, chat["id"]):
        c.execute("DELETE FROM chats WHERE id = %s", (chat["id"],))
    elif chat["art"] == "gruppe" and info:
        _info(c, chat["id"], INFO_VERLASSEN.format(name=_name(c, uid)))
    purge(c)


@router.post("/konto/freunde/chats/{chat_id}/gelesen")
def chat_gelesen(chat_id: str, body: GelesenIn, request: Request):
    check_csrf(request)
    _check_enabled()
    user = require_user(request)
    with db.conn() as c:
        _member(c, chat_id, user["id"])
        c.execute("UPDATE chat_mitglieder SET gelesen_bis = greatest(gelesen_bis, %s) WHERE chat_id = %s AND user_id = %s",
                  (max(0, body.bis), chat_id, user["id"]))
    return _no_store({"ok": True})


# ------------------------------------------------------------------ Nachrichten
@router.get("/konto/freunde/chats/{chat_id}/nachrichten")
def nachrichten(chat_id: str, request: Request, vor: int | None = None, n: int = SEITE):
    _check_enabled()
    user = require_user(request)
    uid = user["id"]
    n = max(1, min(n, 100))
    with db.conn() as c:
        _member(c, chat_id, uid)
        hidden = _hidden(c, _Graph(c), chat_id, uid)
        rows = c.execute("""SELECT id, chat_id, von, art, body, created_at FROM chat_nachrichten
                            WHERE chat_id = %s AND (%s::bigint IS NULL OR id < %s) AND (von IS NULL OR NOT von = ANY(%s))
                            ORDER BY id DESC LIMIT %s""", (chat_id, vor, vor, hidden, n)).fetchall()
        out = [_msg_json(c, r, uid) for r in reversed(rows)]
    return _no_store({"nachrichten": out})


def _recipients(c, g: _Graph, chat: dict, uid: str) -> list[str]:
    """Wer eine neue Nachricht bekommt; im Einzelchat muss die Freundschaft noch bestehen."""
    other = _paar_partner(chat, uid)
    if other:
        if g.blocked(uid, other):
            raise ApiError(403, "blockiert", "Mit dieser Person kannst du nicht chatten.")
        if not g.friends(uid, other):
            raise ApiError(403, "nicht_befreundet", "Chatten geht nur mit Freunden (beide haben sich hinzugefügt).")
        c.execute("INSERT INTO chat_mitglieder(chat_id, user_id) VALUES (%s, %s) ON CONFLICT DO NOTHING", (chat["id"], other))
    return [m for m in _members(c, chat["id"]) if m != uid and not g.blocked(uid, m)]


@router.post("/konto/freunde/chats/{chat_id}/nachrichten")
def text_senden(chat_id: str, body: TextIn, request: Request, background: BackgroundTasks):
    check_csrf(request)
    _check_enabled()
    user = require_user(request)
    uid = user["id"]
    text = body.text.strip()
    if not text:
        raise ApiError(400, "text", "Bitte etwas schreiben.")
    if len(text) > MAX_TEXT:
        raise ApiError(400, "text", f"Nachricht zu lang (höchstens {MAX_TEXT} Zeichen).")
    wortfilter.pruefen(text)
    with db.conn() as c:
        chat = _member(c, chat_id, uid, lock=True)
        if not rate_ok(c, f"chat-text:{uid}", 60, 600):
            raise ApiError(429, "rate_limited", "Zu viele Nachrichten. Bitte kurz warten.")
        empf = _recipients(c, _Graph(c), chat, uid)
        row = c.execute("""INSERT INTO chat_nachrichten(chat_id, von, art) VALUES (%s, %s, 'text')
                           RETURNING id, chat_id, von, art, created_at""", (chat_id, uid)).fetchone()
        enc = crypto.encrypt_json({"text": text}, _aad_msg(chat_id, row["id"]))
        c.execute("UPDATE chat_nachrichten SET body = %s WHERE id = %s", (enc, row["id"]))
        c.execute("UPDATE chat_mitglieder SET gelesen_bis = greatest(gelesen_bis, %s) WHERE chat_id = %s AND user_id = %s",
                  (row["id"], chat_id, uid))
        msg = _msg_json(c, {**row, "body": enc}, uid)
        absender = _name(c, uid)
    background.add_task(_push, empf, f"Neue Nachricht von {absender}", chat_id)
    return _no_store({"nachricht": msg})


@router.delete("/konto/freunde/nachrichten/{mid}")
def nachricht_loeschen(mid: int, request: Request):
    check_csrf(request)
    _check_enabled()
    user = require_user(request)
    with db.conn() as c:
        row = c.execute("SELECT von FROM chat_nachrichten WHERE id = %s", (mid,)).fetchone()
        if not row or row["von"] != user["id"]:
            raise ApiError(404, "nachricht", "Nachricht nicht gefunden (nur eigene lassen sich löschen).")
        c.execute("DELETE FROM chat_nachrichten WHERE id = %s", (mid,))
    return _no_store({"ok": True})


# ------------------------------------------------------------------ Einmal-Fotos
@router.post("/konto/freunde/chats/{chat_id}/fotos")
async def foto_senden(chat_id: str, request: Request, background: BackgroundTasks, dauer: int = 10):
    check_csrf(request)
    _check_enabled()
    if dauer not in DAUERN:
        raise ApiError(400, "dauer", "Anzeigedauer: 3, 5 oder 10 Sekunden oder 0 (bis zum Schließen).")
    raw = await _bild_body(request, MAX_FOTO_BYTES)
    mime = _bildart(raw, request.headers.get("content-type"))

    def run():
        user = require_user(request)
        uid = user["id"]
        with db.conn() as c:
            chat = _member(c, chat_id, uid, lock=True)
            if not rate_ok(c, f"chat-foto:{uid}", 30, 3600):
                raise ApiError(429, "rate_limited", "Zu viele Fotos. Bitte später erneut versuchen.")
            empf = _recipients(c, _Graph(c), chat, uid)
            if not empf:
                raise ApiError(409, "keine_empfaenger", "In diesem Chat ist niemand, der das Foto bekommen kann.")
            purge(c)
            row = c.execute("""INSERT INTO chat_nachrichten(chat_id, von, art) VALUES (%s, %s, 'foto')
                               RETURNING id, chat_id, von, art, body, created_at""", (chat_id, uid)).fetchone()
            c.execute("""INSERT INTO chat_fotos(nachricht_id, mime, dauer, sha256, bild, laeuft_ab)
                         VALUES (%s, %s, %s, %s, %s, now() + make_interval(days => %s))""",
                      (row["id"], mime, dauer, hashlib.sha256(raw).hexdigest(), crypto.encrypt_bytes(raw, _aad_foto(row["id"])),
                       FOTO_TAGE))
            for m in empf:
                c.execute("INSERT INTO chat_foto_empfaenger(nachricht_id, user_id) VALUES (%s, %s)", (row["id"], m))
            c.execute("UPDATE chat_mitglieder SET gelesen_bis = greatest(gelesen_bis, %s) WHERE chat_id = %s AND user_id = %s",
                      (row["id"], chat_id, uid))
            return empf, _msg_json(c, row, uid), _name(c, uid)

    empf, msg, absender = await run_in_threadpool(run)
    background.add_task(_push, empf, f"{absender} hat dir ein Einmal-Foto geschickt", chat_id)
    return _no_store({"nachricht": msg})


def _foto_fuer(c, mid: int, uid: str, lock: bool = False) -> tuple[dict, dict]:
    """(Nachricht, Empfänger-Zeile) – 403 für den Absender, 404 ohne Zugang."""
    msg = c.execute("SELECT id, chat_id, von FROM chat_nachrichten WHERE id = %s AND art = 'foto'", (mid,)).fetchone()
    if not msg or not c.execute("SELECT 1 FROM chat_mitglieder WHERE chat_id = %s AND user_id = %s",
                                (msg["chat_id"], uid)).fetchone():
        raise ApiError(404, "foto", "Foto nicht gefunden.")
    if msg["von"] == uid:
        raise ApiError(403, "eigenes_foto", "Eigene Einmal-Fotos lassen sich nach dem Senden nicht mehr öffnen.")
    e = c.execute("SELECT angesehen_at, screenshot_at FROM chat_foto_empfaenger WHERE nachricht_id = %s AND user_id = %s"
                  + (" FOR UPDATE" if lock else ""), (mid, uid)).fetchone()
    if not e or (msg["von"] and _Graph(c).blocked(uid, msg["von"])):
        raise ApiError(404, "foto", "Foto nicht gefunden.")
    return msg, e


@router.post("/konto/freunde/fotos/{mid}/oeffnen")
def foto_oeffnen(mid: int, request: Request):
    check_csrf(request)
    _check_enabled()
    user = require_user(request)
    with db.conn() as c:
        _, e = _foto_fuer(c, mid, user["id"], lock=True)
        f = c.execute("SELECT mime, dauer, bild, laeuft_ab FROM chat_fotos WHERE nachricht_id = %s FOR UPDATE",
                      (mid,)).fetchone()
        if e["angesehen_at"] or not f or f["bild"] is None or f["laeuft_ab"] <= dt.datetime.now(dt.UTC):
            raise ApiError(410, "foto_weg", "Dieses Einmal-Foto wurde schon angesehen oder ist abgelaufen.")
        raw = crypto.decrypt_bytes(f["bild"], _aad_foto(mid))
        c.execute("UPDATE chat_foto_empfaenger SET angesehen_at = now() WHERE nachricht_id = %s AND user_id = %s",
                  (mid, user["id"]))
        purge(c)
    return Response(content=raw, media_type=f["mime"],
                    headers={"Cache-Control": "no-store, private", "X-Dauer": str(f["dauer"])})


@router.post("/konto/freunde/fotos/{mid}/screenshot")
def foto_screenshot(mid: int, request: Request):
    check_csrf(request)
    _check_enabled()
    user = require_user(request)
    with db.conn() as c:
        msg, e = _foto_fuer(c, mid, user["id"], lock=True)
        if not e["angesehen_at"]:
            raise ApiError(409, "nicht_geoeffnet", "Das Foto wurde noch nicht geöffnet.")
        if not e["screenshot_at"]:
            c.execute("UPDATE chat_foto_empfaenger SET screenshot_at = now() WHERE nachricht_id = %s AND user_id = %s",
                      (mid, user["id"]))
            _info(c, msg["chat_id"], INFO_SCREENSHOT.format(name=_name(c, user["id"])))
    return _no_store({"ok": True})


# ------------------------------------------------------------------ Melden
@router.post("/konto/freunde/melden")
async def melden(request: Request):
    check_csrf(request)
    _check_enabled()
    body = await json_body(request, 2 * MAX_FOTO_BYTES + 8192)
    if not isinstance(body, dict) or not isinstance(body.get("nachricht_id"), int):
        raise ApiError(400, "eingabe", "Welche Nachricht soll gemeldet werden?")
    mid = body["nachricht_id"]
    grund = str(body.get("grund") or "").strip()[:500]
    bild_b64 = body.get("bild_base64")

    def run():
        user = require_user(request)
        uid = user["id"]
        with db.conn() as c:
            msg = c.execute("SELECT id, chat_id, von, art, body FROM chat_nachrichten WHERE id = %s", (mid,)).fetchone()
            if not msg or not c.execute("SELECT 1 FROM chat_mitglieder WHERE chat_id = %s AND user_id = %s",
                                        (msg["chat_id"], uid)).fetchone():
                raise ApiError(404, "nachricht", "Nachricht nicht gefunden.")
            if msg["art"] == "info" or msg["von"] == uid:
                raise ApiError(400, "nicht_meldbar", "Diese Nachricht lässt sich nicht melden.")
            if not rate_ok(c, f"chat-melden:{uid}", 20, 3600):
                raise ApiError(429, "rate_limited", "Zu viele Meldungen. Bitte später erneut versuchen.")
            if msg["art"] == "text":
                inhalt = {"text": crypto.decrypt_json(msg["body"], _aad_msg(msg["chat_id"], mid)).get("text", "")}
            else:
                f = c.execute("SELECT mime, sha256 FROM chat_fotos WHERE nachricht_id = %s", (mid,)).fetchone()
                try:
                    raw = base64.b64decode(bild_b64 or "", validate=True)
                except (binascii.Error, ValueError, TypeError):
                    raw = b""
                if not f or not raw or hashlib.sha256(raw).hexdigest() != f["sha256"]:
                    raise ApiError(400, "bild_passt_nicht", "Das mitgeschickte Bild passt nicht zu diesem Foto.")
                inhalt = {"mime": f["mime"], "bild": base64.b64encode(raw).decode()}
            row = c.execute("""INSERT INTO chat_meldungen(melder, gemeldet, nachricht_id, chat_id, art, body)
                               VALUES (%s, %s, %s, %s, %s, %s) RETURNING id""",
                            (uid, msg["von"], mid, msg["chat_id"], msg["art"],
                             crypto.encrypt_json({"grund": grund, **inhalt}, _aad_meldung(mid)))).fetchone()
        log.info("Neue Chat-Meldung #%s (strivon chat meldungen)", row["id"])
        return {"ok": True}
    return _no_store(await run_in_threadpool(run))


def meldungen(c, alle: bool = False) -> list[dict]:
    """Für die CLI: offene (oder alle) Meldungen ohne Bild."""
    rows = c.execute("""SELECT m.id, m.created_at, m.erledigt_at, m.art, m.nachricht_id, m.body, u.email, u.name,
                               m.gemeldet, (SELECT 1 FROM chat_nachrichten n WHERE n.id = m.nachricht_id) AS noch_da
                        FROM chat_meldungen m LEFT JOIN users u ON u.id = m.gemeldet
                        WHERE %s OR m.erledigt_at IS NULL ORDER BY m.id""", (alle,)).fetchall()
    out = []
    for r in rows:
        b = crypto.decrypt_json(r["body"], _aad_meldung(r["nachricht_id"]))
        out.append({"id": r["id"], "zeit": r["created_at"], "erledigt": r["erledigt_at"], "art": r["art"],
                    "gemeldet": r["email"] or r["name"] or r["gemeldet"], "gemeldet_id": r["gemeldet"],
                    "grund": b.get("grund", ""), "text": b.get("text"), "bild": bool(b.get("bild")),
                    "nachricht_noch_da": bool(r["noch_da"]), "nachricht_id": r["nachricht_id"]})
    return out


def meldung_bild(c, rid: int) -> tuple[str, bytes] | None:
    r = c.execute("SELECT nachricht_id, body FROM chat_meldungen WHERE id = %s", (rid,)).fetchone()
    b = crypto.decrypt_json(r["body"], _aad_meldung(r["nachricht_id"])) if r else {}
    return (b["mime"], base64.b64decode(b["bild"])) if b.get("bild") else None


def meldung_erledigen(c, rid: int, loeschen: bool) -> bool:
    """Meldung abschließen: die Kopie des Inhalts (Text bzw. Bild) wird gelöscht, nur der Grund bleibt."""
    r = c.execute("SELECT nachricht_id, body FROM chat_meldungen WHERE id = %s FOR UPDATE", (rid,)).fetchone()
    if not r:
        return False
    aad = _aad_meldung(r["nachricht_id"])
    grund = crypto.decrypt_json(r["body"], aad).get("grund", "")
    c.execute("UPDATE chat_meldungen SET erledigt_at = coalesce(erledigt_at, now()), body = %s WHERE id = %s",
              (crypto.encrypt_json({"grund": grund}, aad), rid))
    if loeschen:
        c.execute("DELETE FROM chat_nachrichten WHERE id = %s", (r["nachricht_id"],))
    return True


# ------------------------------------------------------------------ Profilbild
@router.put("/konto/freunde/profilbild")
async def profilbild_setzen(request: Request):
    check_csrf(request)
    _check_enabled()
    raw = await _bild_body(request, MAX_PROFILBILD_BYTES)
    mime = _bildart(raw, request.headers.get("content-type"))

    def run():
        user = require_user(request)
        with db.conn() as c:
            if not rate_ok(c, f"profilbild:{user['id']}", 20, 3600):
                raise ApiError(429, "rate_limited", "Zu oft geändert. Bitte später erneut versuchen.")
            row = c.execute("""INSERT INTO profilbilder(user_id, mime, bild) VALUES (%s, %s, %s)
                               ON CONFLICT (user_id) DO UPDATE SET mime = excluded.mime, bild = excluded.bild,
                                 version = profilbilder.version + 1, updated_at = now()
                               RETURNING version""",
                            (user["id"], mime, crypto.encrypt_bytes(raw, _aad_bild(user["id"])))).fetchone()
        return {"ok": True, "version": row["version"]}
    return _no_store(await run_in_threadpool(run))


@router.delete("/konto/freunde/profilbild")
def profilbild_loeschen(request: Request):
    check_csrf(request)
    user = require_user(request)
    with db.conn() as c:
        c.execute("DELETE FROM profilbilder WHERE user_id = %s", (user["id"],))
    return _no_store({"ok": True})


@router.get("/konto/freunde/profilbild/{uid}")
def profilbild(uid: str, request: Request):
    _check_enabled()
    require_user(request)
    with db.conn() as c:
        row = c.execute("SELECT mime, bild FROM profilbilder WHERE user_id = %s", (uid,)).fetchone()
    if not row:
        raise ApiError(404, "kein_bild", "Kein Profilbild.")
    return Response(content=crypto.decrypt_bytes(row["bild"], _aad_bild(uid)), media_type=row["mime"],
                    headers={"Cache-Control": "private, max-age=86400"})


# ------------------------------------------------------------------ Konto löschen, Export
def forget(c, uid: str) -> None:
    """Vor dem Löschen eines Kontos: Einzelchats ganz, aus Gruppen austreten, Meldungen über die Person entfernen.
    (Nachrichten, Fotos, Profilbild und Mitgliedschaften verschwinden mit dem Konto per Fremdschlüssel.)"""
    for chat in c.execute("""SELECT k.id, k.art, k.name, k.paar FROM chats k JOIN chat_mitglieder m ON m.chat_id = k.id
                             WHERE m.user_id = %s""", (uid,)).fetchall():
        if chat["art"] == "einzel":
            c.execute("DELETE FROM chats WHERE id = %s", (chat["id"],))
        else:
            _leave(c, chat, uid, info=False)
    c.execute("DELETE FROM chats WHERE art = 'einzel' AND (paar LIKE %s OR paar LIKE %s)", (f"{uid}|%", f"%|{uid}"))
    c.execute("DELETE FROM chat_meldungen WHERE gemeldet = %s", (uid,))
    purge(c)


def export(c, uid: str) -> dict:
    """Eigene Chats und Textnachrichten (ohne Fotos, ohne Nachrichten anderer)."""
    chats_ = []
    for chat in c.execute("""SELECT k.id, k.art, k.name, k.paar FROM chats k JOIN chat_mitglieder m ON m.chat_id = k.id
                             WHERE m.user_id = %s ORDER BY k.created_at""", (uid,)).fetchall():
        chats_.append({"id": chat["id"], "art": chat["art"], "name": _chat_name(chat), "mitglieder": _members(c, chat["id"])})
    texte = [{"chat": r["chat_id"], "zeit": _iso(r["created_at"]),
              "text": crypto.decrypt_json(r["body"], _aad_msg(r["chat_id"], r["id"])).get("text", "")}
             for r in c.execute("""SELECT id, chat_id, body, created_at FROM chat_nachrichten
                                   WHERE von = %s AND art = 'text' ORDER BY id""", (uid,)).fetchall()]
    fotos = c.execute("SELECT count(*) AS n FROM chat_nachrichten WHERE von = %s AND art = 'foto'", (uid,)).fetchone()["n"]
    bild = c.execute("SELECT updated_at FROM profilbilder WHERE user_id = %s", (uid,)).fetchone()
    return {"chats": chats_, "nachrichten": texte, "einmal_fotos_gesendet": fotos,
            "profilbild": _iso(bild["updated_at"]) if bild else None}
