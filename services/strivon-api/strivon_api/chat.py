"""Freunde-Chats (einzeln und in Gruppen), Einmal-Fotos und Profilbilder.

Regeln (der Server erzwingt sie, die App zeigt sie nur an):
- Chatten nur unter gegenseitigen Freunden (beide stehen in shared/social.friends des anderen); wer blockiert ist
  (social.blocked, in beide Richtungen), kann nicht mehr schreiben, und seine Nachrichten werden nicht ausgeliefert –
  auch nicht in Gruppen. Gruppen legt jemand mit eigenen Freunden an (höchstens 20 Mitglieder); wer sie anlegt, ist
  Admin. Jedes Mitglied kann eigene Freunde hinzufügen (sie sehen Nachrichten erst ab ihrem Beitritt), Name und Bild
  (Emoji + Farbe) ändern und den Chat stummschalten; nur Admins entfernen Mitglieder und ernennen Admins. Geht der
  letzte Admin, rückt das am längsten dabei Mitglied nach.
- Antworten (Zitat) und Reaktionen (feste Emoji-Auswahl, eine je Person) auf sichtbare Nachrichten.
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
INFO_HINZU = "{name} hat {wen} hinzugefügt"
INFO_ENTFERNT = "{name} hat {wen} entfernt"
INFO_UMBENANNT = "{name} hat die Gruppe in „{neu}“ umbenannt"
INFO_NAME_WEG = "{name} hat den Gruppennamen entfernt"
INFO_BILD = "{name} hat das Gruppenbild geändert"
INFO_ADMIN = "{name} hat {wen} zum Admin gemacht"
INFO_NEUER_ADMIN = "{wen} ist jetzt Admin"
# Feste Auswahl (gleich in der App, core/chat.js): kein freier Text, also nichts für den Wortfilter
REAKTIONEN = ("👍", "❤️", "😂", "🔥", "💪", "😮")  # Doppeltippen in der App = 👍
GRUPPEN_EMOJI = ("🏃", "🚴", "🏊", "⚽", "🏀", "🎾", "🧘", "🔥", "💪", "🎯", "🏆", "⚡", "🌟", "🥇", "🍀", "🎉")
GRUPPEN_FARBEN = ("gruen", "blau", "violett", "rot", "orange", "gelb", "grau")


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


CHAT_SPALTEN = "id, art, name, paar, bild, erstellt_von"


def _member(c, chat_id: str, uid: str, lock: bool = False) -> dict:
    row = c.execute(f"SELECT {CHAT_SPALTEN} FROM chats WHERE id = %s" + (" FOR UPDATE" if lock else ""),
                    (chat_id,)).fetchone()
    if not row or not c.execute("SELECT 1 FROM chat_mitglieder WHERE chat_id = %s AND user_id = %s",
                                (chat_id, uid)).fetchone():
        raise ApiError(404, "chat", "Diesen Chat gibt es nicht.")
    return row


def _mitglied(c, chat_id: str, uid: str) -> dict:
    """Mitgliedschaft (admin, stumm, seit, gelesen_bis) – nur nach _member aufrufen."""
    return c.execute("SELECT admin, stumm, seit, gelesen_bis FROM chat_mitglieder WHERE chat_id = %s AND user_id = %s",
                     (chat_id, uid)).fetchone() or {"admin": False, "stumm": False, "seit": 0, "gelesen_bis": 0}


def _gruppe_admin(c, chat: dict, uid: str) -> None:
    if chat["art"] != "gruppe":
        raise ApiError(400, "einzelchat", "Das geht nur in Gruppen.")
    if not _mitglied(c, chat["id"], uid)["admin"]:
        raise ApiError(403, "kein_admin", "Das dürfen nur Admins der Gruppe.")


def _stumm(c, chat_id: str, uids: list[str]) -> list[str]:
    """Empfänger ohne die, die den Chat stummgeschaltet haben (für Mitteilungen)."""
    if not uids:
        return []
    still = {r["user_id"] for r in c.execute("SELECT user_id FROM chat_mitglieder WHERE chat_id = %s AND stumm",
                                             (chat_id,)).fetchall()}
    return [u for u in uids if u not in still]


def _letzte_id(c, chat_id: str) -> int:
    return c.execute("SELECT coalesce(max(id), 0) AS n FROM chat_nachrichten WHERE chat_id = %s", (chat_id,)).fetchone()["n"]


def _admin_nachruecken(c, chat_id: str) -> None:
    """Hat eine Gruppe keinen Admin mehr, wird das am längsten dabei Mitglied Admin."""
    if c.execute("SELECT 1 FROM chat_mitglieder WHERE chat_id = %s AND admin", (chat_id,)).fetchone():
        return
    nxt = c.execute("""SELECT user_id FROM chat_mitglieder WHERE chat_id = %s ORDER BY beigetreten_at, user_id LIMIT 1""",
                    (chat_id,)).fetchone()
    if nxt:
        c.execute("UPDATE chat_mitglieder SET admin = true WHERE chat_id = %s AND user_id = %s", (chat_id, nxt["user_id"]))
        _info(c, chat_id, INFO_NEUER_ADMIN.format(wen=_name(c, nxt["user_id"])))


def _aad_gruppenbild(chat_id: str) -> str:
    return f"chat|{chat_id}|bild"


def _gruppenbild(chat: dict) -> dict | None:
    return crypto.decrypt_json(chat["bild"], _aad_gruppenbild(chat["id"])) if chat.get("bild") else None


def _clean_bild(bild) -> dict | None:
    """Gruppenbild: Emoji und Farbe aus fester Auswahl (kein Upload)."""
    if bild is None:
        return None
    if not isinstance(bild, dict) or bild.get("emoji") not in GRUPPEN_EMOJI or bild.get("farbe") not in GRUPPEN_FARBEN:
        raise ApiError(400, "bild", "Gruppenbild: bitte ein Symbol und eine Farbe aus der Auswahl.")
    return {"emoji": bild["emoji"], "farbe": bild["farbe"]}


def _namen_liste(namen: list[str]) -> str:
    return namen[0] if len(namen) == 1 else ", ".join(namen[:-1]) + " und " + namen[-1]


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
                          AND e.angesehen_at IS NULL))""").rowcount + _purge_medien(c)


def _purge_medien(c) -> int:
    from . import chat_medien
    return chat_medien.purge(c)  # Audio abgelaufener Sprachnachrichten


def _ungelesen_gesamt(c, uids: list[str]) -> dict[str, int]:
    """Ungelesene Nachrichten je Person über alle Chats (Zahl am App-Symbol; ohne Hinweise und eigene Nachrichten)."""
    if not uids:
        return {}
    rows = c.execute("""SELECT m.user_id, count(n.id) AS n FROM chat_mitglieder m
                        JOIN chat_nachrichten n ON n.chat_id = m.chat_id AND n.id > m.gelesen_bis
                          AND n.von IS NOT NULL AND n.von <> m.user_id
                        WHERE m.user_id = ANY(%s) GROUP BY m.user_id""", (list(uids),)).fetchall()
    out = {u: 0 for u in uids}
    out.update({r["user_id"]: int(r["n"]) for r in rows})
    return out


def _push(empfaenger: list[str], body: str, chat_id: str, *, text: str | None = None, von: str | None = None,
          kategorie: str | None = None) -> None:
    """Mitteilung an die Empfänger über push.an_personen: nur bei eingeschalteter Kategorie (Nachrichten bzw. Gruppen),
    leise in der Ruhezeit, mit der Zahl ungelesener Nachrichten am App-Symbol. Ohne „Vorschau zeigen“ steht darin nur,
    von wem etwas kam – mit Vorschau auch der Text (text). Tippen öffnet den Chat. Fehler beim Versand bleiben folgenlos."""
    s = settings()
    if not (s.push_enabled and empfaenger):
        return
    from . import push
    kategorie = kategorie or ("gruppen" if "zu einer Gruppe hinzugefügt" in body else "chat")
    try:
        with db.conn() as c:
            chat = c.execute("SELECT id, art, name FROM chats WHERE id = %s", (chat_id,)).fetchone()
            if kategorie == "chat":
                empfaenger = _stumm(c, chat_id, list(empfaenger))
            badge = _ungelesen_gesamt(c, list(empfaenger))
            gruppe = (_chat_name(chat) or "Gruppe") if chat and chat["art"] == "gruppe" else None
    except Exception:  # noqa: BLE001 – Mitteilung ohne Extras ist besser als keine
        log.exception("Chat-Mitteilung: Angaben nicht lesbar")
        chat, badge, gruppe = None, None, None
    msg = {"title": gruppe or "STRIVON", "body": body, "url": f"./#chat/{chat_id}", "tag": f"strivon-chat-{chat_id}"}
    if text and von:
        kurz = " ".join(str(text).split())
        kurz = kurz if len(kurz) <= 140 else kurz[:139] + "…"
        msg["vorschau"] = f"{von}: {kurz}" if gruppe else kurz
        if not gruppe:
            msg["vorschau_titel"] = von
    push.an_personen(list(empfaenger), kategorie, msg, badge=badge)


# ------------------------------------------------------------------ Darstellung
MSG_SPALTEN = "id, chat_id, von, art, body, created_at, antwort_auf"


def _reaktionen(c, mids: list[int], hidden: list[str]) -> dict[int, dict[str, list[str]]]:
    """Reaktionen je Nachricht ({emoji: [Personen]}), ohne die von Blockierten."""
    out: dict[int, dict[str, list[str]]] = {}
    if not mids:
        return out
    for r in c.execute("""SELECT nachricht_id, user_id, emoji FROM chat_reaktionen WHERE nachricht_id = ANY(%s)
                          ORDER BY created_at, user_id""", (mids,)).fetchall():
        if r["user_id"] in hidden or not 0 <= r["emoji"] < len(REAKTIONEN):
            continue
        out.setdefault(r["nachricht_id"], {}).setdefault(REAKTIONEN[r["emoji"]], []).append(r["user_id"])
    return out


def _ctx(c, chat_id: str, uid: str, mids: list[int], g: _Graph | None = None) -> dict:
    """Was _msg_json je Seite einmal braucht: Blockierte, Beitritt (seit), Reaktionen."""
    hidden = _hidden(c, g or _Graph(c), chat_id, uid)
    return {"hidden": hidden, "seit": _mitglied(c, chat_id, uid)["seit"], "rx": _reaktionen(c, mids, hidden)}


def _antwort_json(c, row: dict, ctx: dict) -> dict | None:
    """Zitat der Nachricht, auf die geantwortet wird (Vorschau wie in der Chatliste)."""
    ref_id = row.get("antwort_auf")
    if not ref_id:
        return None
    ref = c.execute(f"SELECT {MSG_SPALTEN} FROM chat_nachrichten WHERE id = %s AND chat_id = %s",
                    (ref_id, row["chat_id"])).fetchone()
    if not ref:
        return None
    if ref["id"] <= ctx["seit"] or (ref["von"] and ref["von"] in ctx["hidden"]):
        return {"id": ref["id"], "von": None, "art": "info", "vorschau": "Nachricht nicht verfügbar"}
    return {"id": ref["id"], "von": ref["von"], "art": ref["art"], "vorschau": _vorschau(c, ref)["vorschau"]}


def _msg_json(c, row: dict, uid: str, ctx: dict | None = None) -> dict:
    """Eine Nachricht für die App. `ctx` (aus _ctx) einmal je Seite; Reaktionen und Antwort-Zitat gelten für jede Art."""
    ctx = ctx or _ctx(c, row["chat_id"], uid, [row["id"]])
    base = {"id": row["id"], "von": row["von"], "zeit": _iso(row["created_at"]), "art": row["art"],
            "reaktionen": ctx["rx"].get(row["id"], {})}
    antwort = _antwort_json(c, row, ctx)
    if antwort:
        base["antwort"] = antwort
    if row["art"] in ("sprache", "sticker", "gif", "plan", "bild"):  # Sprachnachricht, Sticker, GIF, Plan, behaltenes Foto (chat_medien.py)
        from . import chat_medien
        return {**base, **chat_medien.inhalt(c, row, uid)}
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
    if row["art"] in ("sprache", "sticker", "gif", "plan", "bild"):
        from . import chat_medien
        return {"art": row["art"], "von": row["von"], "zeit": _iso(row["created_at"]), "vorschau": chat_medien.vorschau(row)}
    if row["art"] == "foto":
        text = "Einmal-Foto"
    else:
        body = crypto.decrypt_json(row["body"], _aad_msg(row["chat_id"], row["id"])) if row["body"] else {}
        text = str(body.get("text", ""))
        text = text if len(text) <= 80 else text[:79] + "…"
    return {"art": row["art"], "von": row["von"], "zeit": _iso(row["created_at"]), "vorschau": text}


def _chat_json(c, g: _Graph, chat: dict, uid: str) -> dict:
    rows = c.execute("SELECT user_id, admin FROM chat_mitglieder WHERE chat_id = %s ORDER BY user_id", (chat["id"],)).fetchall()
    mitglieder = [r["user_id"] for r in rows]
    hidden = _hidden(c, g, chat["id"], uid)
    mine = _mitglied(c, chat["id"], uid)
    last = c.execute(f"""SELECT {MSG_SPALTEN} FROM chat_nachrichten
                         WHERE chat_id = %s AND id > %s AND (von IS NULL OR NOT von = ANY(%s)) ORDER BY id DESC LIMIT 1""",
                     (chat["id"], mine["seit"], hidden)).fetchone()
    unread = c.execute("""SELECT count(*) AS n FROM chat_nachrichten WHERE chat_id = %s AND id > %s
                          AND von IS NOT NULL AND von <> %s AND NOT von = ANY(%s)""",
                       (chat["id"], max(mine["gelesen_bis"], mine["seit"]), uid, hidden)).fetchone()["n"]
    # Ungeöffnete Einmal-Fotos an mich (ältestes zuerst): Die App zeigt sie beim Öffnen des Chats vor dem Verlauf
    fotos = [r["id"] for r in c.execute("""SELECT n.id FROM chat_nachrichten n JOIN chat_fotos f ON f.nachricht_id = n.id
                 JOIN chat_foto_empfaenger e ON e.nachricht_id = n.id AND e.user_id = %s
                 WHERE n.chat_id = %s AND e.angesehen_at IS NULL AND f.bild IS NOT NULL AND f.laeuft_ab > now()
                 AND NOT n.von = ANY(%s) ORDER BY n.id""", (uid, chat["id"], hidden)).fetchall()]
    out = {"id": chat["id"], "art": chat["art"], "name": _chat_name(chat), "mitglieder": mitglieder,
           "zuletzt": _vorschau(c, last) if last else None, "ungelesen": unread, "stumm": mine["stumm"],
           "neue_fotos": fotos}
    if chat["art"] == "gruppe":
        out.update({"bild": _gruppenbild(chat), "admins": [r["user_id"] for r in rows if r["admin"]],
                    "ich_admin": mine["admin"], "max_mitglieder": MAX_MITGLIEDER})
    return out


# ------------------------------------------------------------------ Chats
class ChatIn(BaseModel):
    mitglieder: list[str] = []
    name: str | None = None
    gruppe: bool = False  # auch mit nur einem Freund eine Gruppe (statt Einzelchat)
    bild: dict | None = None


class NameIn(BaseModel):
    """Gruppe bearbeiten: nur die mitgeschickten Felder ändern sich (name: null entfernt den Namen)."""
    name: str | None = None
    bild: dict | None = None


class GelesenIn(BaseModel):
    bis: int = 0


class TextIn(BaseModel):
    text: str = ""
    antwort_auf: int | None = None


class MitgliederIn(BaseModel):
    mitglieder: list[str] = []


class AdminIn(BaseModel):
    user_id: str
    admin: bool = True


class StummIn(BaseModel):
    an: bool = True


class ReaktionIn(BaseModel):
    emoji: str | None = None  # None = eigene Reaktion entfernen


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
        rows = c.execute(f"""SELECT {', '.join('k.' + s.strip() for s in CHAT_SPALTEN.split(','))} FROM chats k
                             JOIN chat_mitglieder m ON m.chat_id = k.id WHERE m.user_id = %s""", (uid,)).fetchall()
        out = []
        for chat in rows:
            other = _paar_partner(chat, uid)
            if other and g.blocked(uid, other):
                continue  # Einzelchat mit blockierter Person: ausgeblendet
            out.append(_chat_json(c, g, chat, uid))
    out.sort(key=lambda x: (x["zuletzt"] or {}).get("zeit") or "", reverse=True)
    return _no_store({"chats": out})


def _neu_mitglied(c, chat_id: str, uid: str, *, admin: bool = False, seit: int = 0) -> None:
    c.execute("""INSERT INTO chat_mitglieder(chat_id, user_id, admin, seit, gelesen_bis) VALUES (%s, %s, %s, %s, %s)
                 ON CONFLICT DO NOTHING""", (chat_id, uid, admin, seit, seit))


def _freunde_pruefen(g: _Graph, uid: str, andere: list[str]) -> None:
    for o in andere:
        if g.blocked(uid, o):
            raise ApiError(403, "blockiert", "Mit dieser Person kannst du nicht chatten.")
        if not g.friends(uid, o):
            raise ApiError(403, "nicht_befreundet", "Chatten geht nur mit Freunden (beide haben sich hinzugefügt).")


@router.post("/konto/freunde/chats")
def chat_neu(body: ChatIn, request: Request):
    """Einzelchat (eine Person, ohne Name/Gruppe) oder Gruppe; wer die Gruppe anlegt, ist ihr erster Admin."""
    check_csrf(request)
    _check_enabled()
    user = require_user(request)
    uid = user["id"]
    andere = list(dict.fromkeys(m for m in body.mitglieder if isinstance(m, str) and m and m != uid))
    if not 1 <= len(andere) <= MAX_MITGLIEDER - 1:
        raise ApiError(400, "mitglieder", f"Bitte 1 bis {MAX_MITGLIEDER - 1} Freunde auswählen.")
    name = _clean_name(body.name)
    bild = _clean_bild(body.bild)
    with db.conn() as c:
        if not rate_ok(c, f"chat-neu:{uid}", 30, 3600):
            raise ApiError(429, "rate_limited", "Zu viele neue Chats. Bitte später erneut versuchen.")
        g = _Graph(c)
        _freunde_pruefen(g, uid, andere)
        if len(andere) == 1 and not name and not body.gruppe and not bild:
            paar = "|".join(sorted((uid, andere[0])))
            chat = c.execute(f"SELECT {CHAT_SPALTEN} FROM chats WHERE paar = %s FOR UPDATE", (paar,)).fetchone()
            if not chat:
                chat = c.execute(f"""INSERT INTO chats(id, art, paar) VALUES (%s, 'einzel', %s)
                                     RETURNING {CHAT_SPALTEN}""", ("c_" + secrets.token_hex(12), paar)).fetchone()
            for m in (uid, andere[0]):
                c.execute("INSERT INTO chat_mitglieder(chat_id, user_id) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                          (chat["id"], m))
        else:
            cid = "c_" + secrets.token_hex(12)
            chat = c.execute(f"""INSERT INTO chats(id, art, name, bild, erstellt_von) VALUES (%s, 'gruppe', %s, %s, %s)
                                 RETURNING {CHAT_SPALTEN}""",
                             (cid, crypto.encrypt_json(name, _aad_chat(cid)) if name else None,
                              crypto.encrypt_json(bild, _aad_gruppenbild(cid)) if bild else None, uid)).fetchone()
            _neu_mitglied(c, cid, uid, admin=True)
            for m in andere:
                _neu_mitglied(c, cid, m)
        return _no_store({"chat": _chat_json(c, g, chat, uid)})


@router.patch("/konto/freunde/chats/{chat_id}")
def chat_umbenennen(chat_id: str, body: NameIn, request: Request):
    """Name und/oder Bild einer Gruppe ändern (jedes Mitglied; alle sehen einen Hinweis im Chat)."""
    check_csrf(request)
    _check_enabled()
    user = require_user(request)
    uid = user["id"]
    felder = body.model_fields_set or {"name"}
    name = _clean_name(body.name) if "name" in felder else None
    bild = _clean_bild(body.bild) if "bild" in felder else None
    with db.conn() as c:
        chat = _member(c, chat_id, uid, lock=True)
        if chat["art"] != "gruppe":
            raise ApiError(400, "einzelchat", "Nur Gruppen haben einen Namen.")
        wer = _name(c, uid)
        if "name" in felder and name != _chat_name(chat):
            c.execute("UPDATE chats SET name = %s WHERE id = %s",
                      (crypto.encrypt_json(name, _aad_chat(chat_id)) if name else None, chat_id))
            _info(c, chat_id, INFO_UMBENANNT.format(name=wer, neu=name) if name else INFO_NAME_WEG.format(name=wer))
        if "bild" in felder and bild != _gruppenbild(chat):
            c.execute("UPDATE chats SET bild = %s WHERE id = %s",
                      (crypto.encrypt_json(bild, _aad_gruppenbild(chat_id)) if bild else None, chat_id))
            _info(c, chat_id, INFO_BILD.format(name=wer))
        chat = c.execute(f"SELECT {CHAT_SPALTEN} FROM chats WHERE id = %s", (chat_id,)).fetchone()
        return _no_store({"chat": _chat_json(c, _Graph(c), chat, uid)})


@router.post("/konto/freunde/chats/{chat_id}/mitglieder")
def mitglieder_hinzufuegen(chat_id: str, body: MitgliederIn, request: Request, background: BackgroundTasks):
    """Eigene Freunde in eine Gruppe holen (jedes Mitglied). Neue sehen Nachrichten erst ab jetzt."""
    check_csrf(request)
    _check_enabled()
    user = require_user(request)
    uid = user["id"]
    with db.conn() as c:
        chat = _member(c, chat_id, uid, lock=True)
        if chat["art"] != "gruppe":
            raise ApiError(400, "einzelchat", "Mitglieder hinzufügen geht nur in Gruppen.")
        drin = set(_members(c, chat_id))
        neu = [m for m in dict.fromkeys(x for x in body.mitglieder if isinstance(x, str) and x) if m not in drin]
        if not neu:
            raise ApiError(400, "mitglieder", "Bitte mindestens einen Freund auswählen, der noch nicht in der Gruppe ist.")
        if len(drin) + len(neu) > MAX_MITGLIEDER:
            raise ApiError(400, "zu_viele", f"Eine Gruppe hat höchstens {MAX_MITGLIEDER} Mitglieder.")
        if not rate_ok(c, f"chat-mitglieder:{uid}", 60, 3600):
            raise ApiError(429, "rate_limited", "Zu oft geändert. Bitte später erneut versuchen.")
        g = _Graph(c)
        _freunde_pruefen(g, uid, neu)
        seit = _letzte_id(c, chat_id)
        for m in neu:
            _neu_mitglied(c, chat_id, m, seit=seit)
        wer = _name(c, uid)
        _info(c, chat_id, INFO_HINZU.format(name=wer, wen=_namen_liste([_name(c, m) for m in neu])))
        chat = c.execute(f"SELECT {CHAT_SPALTEN} FROM chats WHERE id = %s", (chat_id,)).fetchone()
        out = _chat_json(c, g, chat, uid)
    background.add_task(_push, neu, f"{wer} hat dich zu einer Gruppe hinzugefügt", chat_id, kategorie="gruppen")
    return _no_store({"chat": out})


@router.delete("/konto/freunde/chats/{chat_id}/mitglieder/{mitglied}")
def mitglied_entfernen(chat_id: str, mitglied: str, request: Request):
    """Nur Admins; sich selbst entfernt man über „verlassen“."""
    check_csrf(request)
    _check_enabled()
    user = require_user(request)
    uid = user["id"]
    with db.conn() as c:
        chat = _member(c, chat_id, uid, lock=True)
        _gruppe_admin(c, chat, uid)
        if mitglied == uid:
            raise ApiError(400, "selbst", "Zum Verlassen bitte „Gruppe verlassen“ nutzen.")
        if mitglied not in _members(c, chat_id):
            raise ApiError(404, "mitglied", "Diese Person ist nicht in der Gruppe.")
        _leave(c, chat, mitglied, info=False)
        _info(c, chat_id, INFO_ENTFERNT.format(name=_name(c, uid), wen=_name(c, mitglied)))
        chat = c.execute(f"SELECT {CHAT_SPALTEN} FROM chats WHERE id = %s", (chat_id,)).fetchone()
        return _no_store({"chat": _chat_json(c, _Graph(c), chat, uid)})


@router.post("/konto/freunde/chats/{chat_id}/admin")
def admin_setzen(chat_id: str, body: AdminIn, request: Request):
    """Admins ernennen andere zu Admins oder nehmen es zurück; der letzte Admin bleibt (sonst rückt jemand nach)."""
    check_csrf(request)
    _check_enabled()
    user = require_user(request)
    uid = user["id"]
    with db.conn() as c:
        chat = _member(c, chat_id, uid, lock=True)
        _gruppe_admin(c, chat, uid)
        if body.user_id not in _members(c, chat_id):
            raise ApiError(404, "mitglied", "Diese Person ist nicht in der Gruppe.")
        vorher = _mitglied(c, chat_id, body.user_id)["admin"]
        if not body.admin and body.user_id == uid and not c.execute(
                "SELECT 1 FROM chat_mitglieder WHERE chat_id = %s AND admin AND user_id <> %s", (chat_id, uid)).fetchone():
            raise ApiError(400, "letzter_admin", "Du bist der einzige Admin. Ernenne zuerst jemand anderen.")
        c.execute("UPDATE chat_mitglieder SET admin = %s WHERE chat_id = %s AND user_id = %s",
                  (body.admin, chat_id, body.user_id))
        if body.admin and not vorher:
            _info(c, chat_id, INFO_ADMIN.format(name=_name(c, uid), wen=_name(c, body.user_id)))
        chat = c.execute(f"SELECT {CHAT_SPALTEN} FROM chats WHERE id = %s", (chat_id,)).fetchone()
        return _no_store({"chat": _chat_json(c, _Graph(c), chat, uid)})


@router.post("/konto/freunde/chats/{chat_id}/stumm")
def chat_stumm(chat_id: str, body: StummIn, request: Request):
    """Stummgeschaltet: keine Mitteilungen aus diesem Chat (Nachrichten kommen weiter an)."""
    check_csrf(request)
    _check_enabled()
    user = require_user(request)
    with db.conn() as c:
        _member(c, chat_id, user["id"])
        c.execute("UPDATE chat_mitglieder SET stumm = %s WHERE chat_id = %s AND user_id = %s",
                  (body.an, chat_id, user["id"]))
    return _no_store({"ok": True, "stumm": body.an})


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
    elif chat["art"] == "gruppe":
        if info:
            _info(c, chat["id"], INFO_VERLASSEN.format(name=_name(c, uid)))
        _admin_nachruecken(c, chat["id"])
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
        ctx = _ctx(c, chat_id, uid, [])
        rows = c.execute(f"""SELECT {MSG_SPALTEN} FROM chat_nachrichten
                             WHERE chat_id = %s AND id > %s AND (%s::bigint IS NULL OR id < %s)
                             AND (von IS NULL OR NOT von = ANY(%s)) ORDER BY id DESC LIMIT %s""",
                         (chat_id, ctx["seit"], vor, vor, ctx["hidden"], n)).fetchall()
        ctx["rx"] = _reaktionen(c, [r["id"] for r in rows], ctx["hidden"])
        out = [_msg_json(c, r, uid, ctx) for r in reversed(rows)]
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
        g = _Graph(c)
        empf = _recipients(c, g, chat, uid)
        antwort = _antwort_pruefen(c, g, chat_id, uid, body.antwort_auf)
        row = c.execute(f"""INSERT INTO chat_nachrichten(chat_id, von, art, antwort_auf) VALUES (%s, %s, 'text', %s)
                            RETURNING {MSG_SPALTEN}""", (chat_id, uid, antwort)).fetchone()
        enc = crypto.encrypt_json({"text": text}, _aad_msg(chat_id, row["id"]))
        c.execute("UPDATE chat_nachrichten SET body = %s WHERE id = %s", (enc, row["id"]))
        c.execute("UPDATE chat_mitglieder SET gelesen_bis = greatest(gelesen_bis, %s) WHERE chat_id = %s AND user_id = %s",
                  (row["id"], chat_id, uid))
        msg = _msg_json(c, {**row, "body": enc}, uid)
        absender = _name(c, uid)
        empf = _stumm(c, chat_id, empf)
    background.add_task(_push, empf, f"Neue Nachricht von {absender}", chat_id, text=text, von=absender)
    return _no_store({"nachricht": msg})


def _antwort_pruefen(c, g: _Graph, chat_id: str, uid: str, antwort_auf: int | None) -> int | None:
    """Antworten nur auf sichtbare Nachrichten desselben Chats (nicht auf Hinweise). Auch für andere Nachrichtenarten."""
    if not antwort_auf:
        return None
    ref = c.execute("SELECT id, von, art FROM chat_nachrichten WHERE id = %s AND chat_id = %s",
                    (antwort_auf, chat_id)).fetchone()
    if (not ref or ref["art"] == "info" or ref["id"] <= _mitglied(c, chat_id, uid)["seit"]
            or (ref["von"] and ref["von"] != uid and g.blocked(uid, ref["von"]))):
        raise ApiError(400, "antwort", "Auf diese Nachricht kann man nicht antworten.")
    return ref["id"]


@router.post("/konto/freunde/nachrichten/{mid}/reaktion")
def reaktion(mid: int, body: ReaktionIn, request: Request):
    """Eine Reaktion je Person und Nachricht (feste Auswahl); emoji: null entfernt sie. Für alle Nachrichtenarten außer
    Hinweisen."""
    check_csrf(request)
    _check_enabled()
    user = require_user(request)
    uid = user["id"]
    erlaubt = [e.replace("\ufe0f", "") for e in REAKTIONEN]
    idx = None
    if body.emoji is not None:
        e = body.emoji.replace("\ufe0f", "")
        if e not in erlaubt:
            raise ApiError(400, "reaktion", "Diese Reaktion gibt es nicht.")
        idx = erlaubt.index(e)
    with db.conn() as c:
        msg = c.execute("SELECT id, chat_id, von, art FROM chat_nachrichten WHERE id = %s", (mid,)).fetchone()
        if not msg or not c.execute("SELECT 1 FROM chat_mitglieder WHERE chat_id = %s AND user_id = %s",
                                    (msg["chat_id"], uid)).fetchone():
            raise ApiError(404, "nachricht", "Nachricht nicht gefunden.")
        g = _Graph(c)
        if msg["art"] == "info" or msg["id"] <= _mitglied(c, msg["chat_id"], uid)["seit"] or (
                msg["von"] and msg["von"] != uid and g.blocked(uid, msg["von"])):
            raise ApiError(400, "reaktion", "Auf diese Nachricht kann man nicht reagieren.")
        if not rate_ok(c, f"chat-reaktion:{uid}", 120, 600):
            raise ApiError(429, "rate_limited", "Zu viele Reaktionen. Bitte kurz warten.")
        if idx is None:
            c.execute("DELETE FROM chat_reaktionen WHERE nachricht_id = %s AND user_id = %s", (mid, uid))
        else:
            c.execute("""INSERT INTO chat_reaktionen(nachricht_id, user_id, emoji) VALUES (%s, %s, %s)
                         ON CONFLICT (nachricht_id, user_id) DO UPDATE SET emoji = excluded.emoji, created_at = now()""",
                      (mid, uid, idx))
        hidden = _hidden(c, g, msg["chat_id"], uid)
        rx = _reaktionen(c, [mid], hidden).get(mid, {})
    return _no_store({"reaktionen": rx})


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
            row = c.execute(f"""INSERT INTO chat_nachrichten(chat_id, von, art) VALUES (%s, %s, 'foto')
                                RETURNING {MSG_SPALTEN}""", (chat_id, uid)).fetchone()
            c.execute("""INSERT INTO chat_fotos(nachricht_id, mime, dauer, sha256, bild, laeuft_ab)
                         VALUES (%s, %s, %s, %s, %s, now() + make_interval(days => %s))""",
                      (row["id"], mime, dauer, hashlib.sha256(raw).hexdigest(), crypto.encrypt_bytes(raw, _aad_foto(row["id"])),
                       FOTO_TAGE))
            for m in empf:
                c.execute("INSERT INTO chat_foto_empfaenger(nachricht_id, user_id) VALUES (%s, %s)", (row["id"], m))
            c.execute("UPDATE chat_mitglieder SET gelesen_bis = greatest(gelesen_bis, %s) WHERE chat_id = %s AND user_id = %s",
                      (row["id"], chat_id, uid))
            return _stumm(c, chat_id, empf), _msg_json(c, row, uid), _name(c, uid)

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
            elif msg["art"] in ("sprache", "sticker", "gif", "plan", "bild"):
                from . import chat_medien
                inhalt = chat_medien.meldung_inhalt(c, msg, bild_b64)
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
