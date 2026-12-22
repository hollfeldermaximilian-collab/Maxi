"""Freunde finden: Suche nach Namen und Benutzernamen im Reiter „Freunde“.

Gesucht wird im Benutzernamen (@jonas, siehe benutzername.py) und
- bei Community-Mitgliedern im selbst gewählten Anzeigenamen ihres Profils,
- bei allen anderen Konten NUR im Vornamen (erstes Wort des Kontonamens, z. B. „Jonas“ beim Code JONAS) – angezeigt
  wird auch nur dieser Vorname, nie Nachname oder E-Mail-Adresse.
Treffer sind nur Konten, die auffindbar sind (users.auffindbar, Standard an, im Konto abschaltbar). Nicht gezeigt:
die eigene Person, schon befreundete (beide haben sich hinzugefügt) und Blockierte (in beide Richtungen).
Hinzufügen läuft über den bestehenden Mechanismus der Community (eigene Freundesliste in shared/social); die Kennung im
Treffer ist die zufällige Konto-ID (u_ + 24 Hex-Zeichen), die Mitglieder ohnehin als Dokument-ID sehen.

Profile liegen verschlüsselt (AES-GCM, STRIVON_DATA_SECRET); für die Suche werden sie wie beim Laden der Community
entschlüsselt (höchstens 5000) – bei der Größe dieser Instanz einfacher und sicherer als ein zusätzlicher Suchindex,
der Namen als Prüfsumme dauerhaft auswertbar machen würde.
"""
from __future__ import annotations

import unicodedata

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from psycopg import errors
from pydantic import BaseModel, Field

from . import benutzername, community, crypto, db, wortfilter
from .chat import _Graph, _social
from .config import settings
from .security import ApiError, check_csrf, rate_ok, require_user

router = APIRouter()

MIN_LEN, MAX_TREFFER, MAX_DOCS = 2, 10, 5000
SUCHE_LIMIT, SUCHE_FENSTER_S = 60, 600
OHNE_NAMEN = {"testkonto"}  # Platzhalter-Namen von Testkonten nicht auflisten


def _check() -> None:
    if not settings().community_enabled:
        raise ApiError(503, "unavailable", "Die Community ist auf diesem Server ausgeschaltet.")


def norm(text: str | None) -> str:
    """Klein, ohne Akzente, Leerzeichen zusammengefasst („Bénni “ → „benni“)."""
    t = unicodedata.normalize("NFKD", text or "")
    t = "".join(ch for ch in t if not unicodedata.combining(ch))
    return " ".join(t.casefold().split())


def passt(q: str, name: str, *handles: str | None) -> int:
    """0 = kein Treffer, 3 = Benutzername genau, 2 = Name oder Benutzername beginnt mit der Suche,
    1 = ein Wort im Namen beginnt damit."""
    hs = [norm(h) for h in handles if h]
    if q in hs:
        return 3
    n = norm(name)
    if n.startswith(q) or any(h.startswith(q) for h in hs):
        return 2
    return 1 if any(w.startswith(q) for w in n.split()) else 0


def vorname(name: str | None) -> str:
    teile = (name or "").split()
    return teile[0][:40] if teile else ""


def auffindbar(c, uid: str) -> bool:
    row = c.execute("SELECT auffindbar FROM users WHERE id = %s", (uid,)).fetchone()
    return bool(row and row["auffindbar"])


def _no_store(payload) -> JSONResponse:
    return JSONResponse(payload, headers={"Cache-Control": "no-store"})


class SucheIn(BaseModel):
    q: str = Field(max_length=100)


class AuffindbarIn(BaseModel):
    an: bool


class NameIn(BaseModel):
    name: str = Field(max_length=40)


@router.post("/konto/freunde/suche")
def suche(body: SucheIn, request: Request):
    """POST statt GET: der gesuchte Name landet so nicht in Server-Protokollen (URL)."""
    check_csrf(request)
    user = require_user(request)
    _check()
    q = norm(body.q).lstrip("@").strip()
    if len(q) < MIN_LEN:
        raise ApiError(400, "zu_kurz", f"Bitte mindestens {MIN_LEN} Zeichen eingeben.")
    me = user["id"]
    with db.conn() as c:  # Zählung bleibt gespeichert, Fehler erst nach dem Commit
        erlaubt = rate_ok(c, f"freunde-suche:{me}", SUCHE_LIMIT, SUCHE_FENSTER_S)
    if not erlaubt:
        raise ApiError(429, "rate_limited", "Zu viele Suchen. Bitte in ein paar Minuten erneut versuchen.")
    kandidaten: list[tuple[int, str, dict]] = []
    with db.conn() as c:
        for r in c.execute("""SELECT s.owner_id, s.body, u.benutzername FROM shared s JOIN users u ON u.id = s.owner_id
                              WHERE s.coll = 'profiles' AND u.auffindbar AND s.owner_id <> %s LIMIT %s""",
                           (me, MAX_DOCS)).fetchall():
            try:
                p = crypto.decrypt_json(r["body"], community._aad("profiles", r["owner_id"])) or {}
            except ValueError:
                continue
            name = str(p.get("display_name") or "").strip()[:40]
            handle = r["benutzername"] or str(p.get("handle") or "")[:24] or None
            wert = passt(q, name, handle, p.get("handle") if isinstance(p.get("handle"), str) else None) if name else 0
            if wert:
                kandidaten.append((wert, name, {"id": r["owner_id"], "name": name, "handle": handle,
                                                "avatar_v": p.get("avatar_v"), "mitglied": True}))
        for r in c.execute("""SELECT id, name, benutzername FROM users u WHERE auffindbar AND id <> %s
                              AND (name IS NOT NULL OR benutzername IS NOT NULL)
                              AND NOT EXISTS (SELECT 1 FROM shared s WHERE s.coll = 'profiles' AND s.owner_id = u.id)
                              LIMIT %s""", (me, MAX_DOCS)).fetchall():
            name = vorname(r["name"])
            if norm(name) in OHNE_NAMEN:
                continue  # Testkonten ohne eigenen Namen nicht auflisten
            wert = passt(q, name, r["benutzername"])
            if wert and not name and wert < 3:
                continue  # Konten ohne Namen („mitglied7“) nur bei genauem Benutzernamen
            if wert:
                kandidaten.append((wert, name or r["benutzername"], {"id": r["id"], "name": name or r["benutzername"],
                                                                     "handle": r["benutzername"], "avatar_v": None,
                                                                     "mitglied": False}))
        kandidaten.sort(key=lambda k: (-k[0], norm(k[1]), k[2]["id"]))
        g = _Graph(c)
        meine_freunde, meine_blockierten = g.of(me)
        treffer = []
        for _, _, t in kandidaten:
            uid = t["id"]
            if uid in meine_blockierten or me in g.of(uid)[1]:
                continue
            ich, sie = uid in meine_freunde, me in g.of(uid)[0]
            if ich and sie:
                continue  # schon befreundet
            t["status"] = "angefragt" if ich else "anfrage" if sie else "neu"
            treffer.append(t)
            if len(treffer) >= MAX_TREFFER:
                break
    return _no_store({"treffer": treffer})


@router.get("/konto/freunde/anfragen")
def anfragen(request: Request):
    """Offene Freundschaftsanfragen an mich (für Personen, die der Community noch nicht beigetreten sind)."""
    user = require_user(request)
    _check()
    me = user["id"]
    namen: list[str] = []
    with db.conn() as c:
        meine_freunde, meine_blockierten = _social(c, me)
        for r in c.execute("SELECT owner_id, body FROM shared WHERE coll = 'social' AND owner_id <> %s LIMIT %s",
                           (me, MAX_DOCS)).fetchall():
            if r["owner_id"] in meine_freunde or r["owner_id"] in meine_blockierten:
                continue
            try:
                d = crypto.decrypt_json(r["body"], community._aad("social", r["owner_id"])) or {}
            except ValueError:
                continue
            if me not in (d.get("friends") or []) or me in (d.get("blocked") or []):
                continue
            try:
                p = community._read(c, "profiles", r["owner_id"])
            except ValueError:
                p = None
            if p:  # nur Anfragen von Mitgliedern (nur sie haben einen Anzeigenamen)
                namen.append(str(p.get("display_name") or "")[:40])
    return _no_store({"anzahl": len(namen), "namen": sorted(namen, key=norm)[:3]})


@router.post("/konto/freunde/auffindbar")
def auffindbar_setzen(body: AuffindbarIn, request: Request):
    check_csrf(request)
    user = require_user(request)
    with db.conn() as c:
        c.execute("UPDATE users SET auffindbar = %s WHERE id = %s", (body.an, user["id"]))
    return _no_store({"ok": True, "auffindbar": body.an})


def _profil_nachziehen(c, uid: str, neu: str) -> None:
    """Community-Profil (falls vorhanden) zeigt denselben @Namen wie das Konto."""
    try:
        p = community._read(c, "profiles", uid)
    except ValueError:
        return
    if isinstance(p, dict) and p.get("handle") != neu:
        p["handle"] = neu
        c.execute("UPDATE shared SET body = %s, updated_at = now() WHERE coll = 'profiles' AND owner_id = %s",
                  (crypto.encrypt_json(p, community._aad("profiles", uid)), uid))


@router.post("/konto/benutzername")
def benutzername_aendern(body: NameIn, request: Request):
    """Eigenen Benutzernamen ändern: eindeutig, 3–20 Zeichen a–z, 0–9, Punkt, Unterstrich (höchstens 10× am Tag)."""
    check_csrf(request)
    user = require_user(request)
    neu = benutzername.normalize(body.name)
    if not benutzername.gueltig(neu):
        raise ApiError(400, "benutzername_ungueltig", "Benutzername: 3–20 Zeichen aus a–z, 0–9, Punkt und Unterstrich "
                                                      "(nicht mit Punkt beginnen oder enden).")
    wortfilter.pruefen(neu)
    with db.conn() as c:
        erlaubt = rate_ok(c, f"benutzername:{user['id']}", 10, 86400)
    if not erlaubt:
        raise ApiError(429, "rate_limited", "Heute schon oft geändert. Bitte morgen erneut versuchen.")
    err: ApiError | None = None
    with db.conn() as c:
        if c.execute("SELECT 1 FROM users WHERE id = %s AND benutzername = %s", (user["id"], neu)).fetchone():
            return _no_store({"ok": True, "benutzername": neu})
        from .codes import PROVIDER, code_hash
        eigener_code = c.execute("SELECT 1 FROM identities WHERE provider = %s AND subject = %s AND user_id = %s",
                                 (PROVIDER, code_hash(neu), user["id"])).fetchone()
        if not benutzername.frei(c, neu, user["id"]) or (benutzername._namens_code(c, neu) and not eigener_code):
            err = ApiError(409, "benutzername_vergeben", "Dieser Benutzername ist schon vergeben.")
        else:
            try:
                with c.transaction():
                    c.execute("UPDATE users SET benutzername = %s WHERE id = %s", (neu, user["id"]))
            except errors.UniqueViolation:
                err = ApiError(409, "benutzername_vergeben", "Dieser Benutzername ist schon vergeben.")
            else:
                _profil_nachziehen(c, user["id"], neu)
    if err:
        raise err
    return _no_store({"ok": True, "benutzername": neu})
