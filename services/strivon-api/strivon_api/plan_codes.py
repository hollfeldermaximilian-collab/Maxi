"""Trainingspläne per Code teilen – auch öffentlich, z. B. wenn jemand auf Instagram für den eigenen Plan wirbt.

- Erstellen (angemeldet): eine bereinigte Kopie des Plans (chat_medien.plan_pruefen: nur Übungs-IDs, Sätze, Titel –
  ohne Verlauf, Gewichte, Gesundheitsdaten), verschlüsselt gespeichert. Der Code ist zufällig („PLAN-AB2C-D3EF“) oder
  selbst gewählt („MAXPUSH“, 4–16 Zeichen, einmalig, durch den Wortfilter). Er gilt, bis die Besitzerin/der Besitzer
  ihn löscht oder das Konto gelöscht wird. Den Plan dahinter kann sie/er jederzeit aktualisieren; gezählt wird nur, wie
  oft er übernommen wurde (keine Namen, keine Liste, wer).
- Gespeichert wird statt des Codes nur seine Prüfsumme (HMAC mit dem Server-Schlüssel); der Code selbst steht
  verschlüsselt neben dem Plan, damit er unter „Meine Codes“ wieder angezeigt werden kann.
- Einlösen (angemeldet): beliebig viele Konten; höchstens 30 Versuche je 10 Minuten und Konto, damit zufällige Codes
  (8 Zeichen aus 32 ≈ 10^12) nicht zu erraten sind.
- Start-Codes (plan_seed_codes.json im öffentlichen Repo): nur sha256 des Codes und der mit dem Code selbst
  verschlüsselte Plan (Schlüssel = scrypt(Code)) – ohne den Code ist der Inhalt nicht lesbar.
"""
from __future__ import annotations

import base64
import datetime as dt
import hashlib
import json
import logging
import re
import secrets
from functools import lru_cache
from pathlib import Path

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi import APIRouter, Request
from starlette.concurrency import run_in_threadpool

from . import chat, chat_medien, crypto, db, wortfilter
from .data import json_body
from .security import ApiError, check_csrf, rate_ok, require_user

log = logging.getLogger("strivon.plan_codes")
router = APIRouter()

ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"  # zufällige Codes: ohne 0/O und 1/I – nichts zum Verwechseln
LAENGE = 8
WUNSCH = re.compile(r"^[A-Z0-9]{4,16}$")
MAX_AKTIV = 30
SEED_FILE = Path(__file__).with_name("plan_seed_codes.json")
SEED_SCRYPT = {"n": 2 ** 14, "r": 8, "p": 1, "dklen": 32, "maxmem": 64 * 1024 * 1024}


def normalisieren(code) -> str:
    """Großbuchstaben, nur A–Z/0–9 (Leerzeichen und Striche fallen weg)."""
    return re.sub(r"[^A-Z0-9]", "", str(code or "").upper())[:24]


def kandidaten(code) -> list[str]:
    """Mögliche Schreibweisen: wie eingegeben und ohne das vorangestellte „PLAN“ der zufälligen Codes."""
    n = normalisieren(code)
    out = [n] if 4 <= len(n) <= 16 else []
    if n.startswith("PLAN") and 4 <= len(n) - 4 <= 16:
        out.append(n[4:])
    return out


def anzeigen_zufall(n: str) -> str:
    return "PLAN-" + "-".join(n[i:i + 4] for i in range(0, len(n), 4))


def _kennung(n: str) -> bytes:
    return crypto.digest("plancode", n)


def _aad(kennung: bytes) -> str:
    return f"plancode|{kennung.hex()}"


def seed_kennung(n: str) -> str:
    return hashlib.sha256(f"strivon-plan-seed\x1f{n}".encode()).hexdigest()


def seed_schluessel(n: str, salz: bytes) -> bytes:
    return hashlib.scrypt(n.encode(), salt=salz, **SEED_SCRYPT)


@lru_cache(maxsize=1)
def _seeds() -> dict:
    try:
        rows = json.loads(SEED_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return {r["kennung"]: r for r in rows if isinstance(r, dict) and isinstance(r.get("kennung"), str)}


def _seed_plan(n: str, row: dict) -> dict:
    salz, nonce, daten = (base64.b64decode(row[k]) for k in ("salz", "nonce", "daten"))
    roh = AESGCM(seed_schluessel(n, salz)).decrypt(nonce, daten, row["kennung"].encode())
    return chat_medien.plan_pruefen(json.loads(roh))


def _zeit(v):
    return v.isoformat() if isinstance(v, (dt.date, dt.datetime)) else v


def _plan_aus(body) -> dict:
    return chat_medien.plan_pruefen((body or {}).get("plan") if isinstance(body, dict) else None)


def _eigener(c, code: str, uid: str):
    """Eigenen Code finden (für Löschen/Aktualisieren): (kennung, blob) oder (None, None)."""
    for n in kandidaten(code):
        k = _kennung(n)
        r = c.execute("SELECT plan FROM plan_codes WHERE kennung = %s AND user_id = %s", (k, uid)).fetchone()
        if r:
            return k, crypto.decrypt_json(r["plan"], _aad(k))
    return None, None


@router.post("/konto/plaene/codes")
async def code_erstellen(request: Request):
    check_csrf(request)
    body = await json_body(request, chat_medien.MAX_PLAN_BYTES + 4096)
    p = _plan_aus(body)
    kurz = chat_medien.plan_kurz(p)
    wunsch = normalisieren(body.get("code")) if isinstance(body.get("code"), str) and body.get("code").strip() else ""
    if wunsch:
        if not WUNSCH.match(wunsch):
            raise ApiError(400, "code", "Eigener Code: 4 bis 16 Buchstaben oder Ziffern, z. B. MAXPUSH.")
        wortfilter.pruefen(wunsch)

    def run():
        user = require_user(request)
        uid = user["id"]
        with db.conn() as c:
            if not rate_ok(c, f"plancode-neu:{uid}", 20, 86400):
                raise ApiError(429, "zu_viele", "Heute wurden schon viele Codes erstellt. Morgen geht es wieder.")
            if c.execute("SELECT count(*) AS n FROM plan_codes WHERE user_id = %s", (uid,)).fetchone()["n"] >= MAX_AKTIV:
                raise ApiError(409, "voll", f"Du hast schon {MAX_AKTIV} Codes. Lösch zuerst alte unter „Meine Codes“.")
            versuche = [wunsch] if wunsch else ["".join(secrets.choice(ALPHABET) for _ in range(LAENGE)) for _ in range(5)]
            for n in versuche:
                if seed_kennung(n) in _seeds():
                    continue
                k = _kennung(n)
                anzeige = n if wunsch else anzeigen_zufall(n)
                row = c.execute("""INSERT INTO plan_codes(kennung, user_id, plan) VALUES (%s, %s, %s)
                                   ON CONFLICT (kennung) DO NOTHING RETURNING erstellt""",
                                (k, uid, crypto.encrypt_json({"code": anzeige, "plan": p, "kurz": kurz}, _aad(k)))).fetchone()
                if row:
                    return {"code": anzeige, "kurz": kurz, "abrufe": 0, "erstellt": _zeit(row["erstellt"])}
        if wunsch:
            raise ApiError(409, "vergeben", "Diesen Code gibt es schon. Probier einen anderen.")
        raise ApiError(503, "nochmal", "Bitte gleich nochmal versuchen.")

    return chat._no_store(await run_in_threadpool(run))


@router.get("/konto/plaene/codes")
def meine_codes(request: Request):
    user = require_user(request)
    out = []
    with db.conn() as c:
        rows = c.execute("SELECT kennung, plan, erstellt, geaendert, abrufe FROM plan_codes WHERE user_id = %s ORDER BY erstellt DESC",
                         (user["id"],)).fetchall()
    for r in rows:
        try:
            b = crypto.decrypt_json(r["plan"], _aad(bytes(r["kennung"])))
        except Exception:  # noqa: BLE001 – ein kaputter Eintrag soll die Liste nicht verhindern
            continue
        out.append({"code": b["code"], "kurz": b.get("kurz"), "erstellt": _zeit(r["erstellt"]),
                    "geaendert": _zeit(r["geaendert"]), "abrufe": r["abrufe"]})
    return chat._no_store({"codes": out})


@router.put("/konto/plaene/codes/{code}")
async def code_aktualisieren(code: str, request: Request):
    """Neuen Plan hinter einen eigenen Code legen (der Code und sein Zähler bleiben)."""
    check_csrf(request)
    body = await json_body(request, chat_medien.MAX_PLAN_BYTES + 4096)
    p = _plan_aus(body)
    kurz = chat_medien.plan_kurz(p)

    def run():
        user = require_user(request)
        with db.conn() as c:
            k, b = _eigener(c, code, user["id"])
            if not k:
                raise ApiError(404, "unbekannt", "Diesen Code gibt es bei dir nicht.")
            c.execute("UPDATE plan_codes SET plan = %s, geaendert = now() WHERE kennung = %s",
                      (crypto.encrypt_json({"code": b["code"], "plan": p, "kurz": kurz}, _aad(k)), k))
            return {"code": b["code"], "kurz": kurz}

    return chat._no_store(await run_in_threadpool(run))


@router.delete("/konto/plaene/codes/{code}")
def code_loeschen(code: str, request: Request):
    check_csrf(request)
    user = require_user(request)
    with db.conn() as c:
        k, _ = _eigener(c, code, user["id"])
        if k:
            c.execute("DELETE FROM plan_codes WHERE kennung = %s", (k,))
    return chat._no_store({"ok": True})


@router.post("/konto/plaene/einloesen")
async def code_einloesen(request: Request):
    check_csrf(request)
    body = await json_body(request, 1024)
    roh = (body or {}).get("code") if isinstance(body, dict) else None

    def run():
        user = require_user(request)
        uid = user["id"]
        with db.conn() as c:
            if not rate_ok(c, f"plancode-try:{uid}", 30, 600):
                raise ApiError(429, "zu_viele", "Zu viele Versuche. Warte ein paar Minuten.")
            namen = kandidaten(roh)
            if not namen:
                raise ApiError(400, "code", "Das ist kein Plan-Code. Er sieht z. B. so aus: PLAN-AB2C-D3EF.")
            for n in namen:
                k = _kennung(n)
                r = c.execute("UPDATE plan_codes SET abrufe = abrufe + 1 WHERE kennung = %s RETURNING user_id, plan",
                              (k,)).fetchone()
                if r:
                    b = crypto.decrypt_json(r["plan"], _aad(k))
                    eigen = r["user_id"] == uid
                    return {"plan": b["plan"], "kurz": b.get("kurz"), "code": b["code"], "eigen": eigen,
                            "von": "dir" if eigen else chat._name(c, r["user_id"])}
            for n in namen:
                row = _seeds().get(seed_kennung(n))
                if row:
                    try:
                        p = _seed_plan(n, row)
                    except Exception:  # noqa: BLE001
                        log.warning("Start-Plan-Code nicht lesbar")
                        raise ApiError(500, "kaputt", "Dieser Code ist beschädigt.") from None
                    return {"plan": p, "kurz": chat_medien.plan_kurz(p), "code": anzeigen_zufall(n), "eigen": False, "von": "STRIVON"}
        raise ApiError(404, "unbekannt", "Code nicht gefunden. Prüf die Schreibweise.")

    return chat._no_store(await run_in_threadpool(run))


def export(c, uid: str) -> list:
    """Für den Datenexport: eigene Plan-Codes mit Plan, Zeiten und Zähler."""
    out = []
    for r in c.execute("SELECT kennung, plan, erstellt, geaendert, abrufe FROM plan_codes WHERE user_id = %s", (uid,)).fetchall():
        try:
            b = crypto.decrypt_json(r["plan"], _aad(bytes(r["kennung"])))
        except Exception:  # noqa: BLE001
            continue
        out.append({"code": b["code"], "plan": b.get("plan"), "erstellt": _zeit(r["erstellt"]),
                    "geaendert": _zeit(r["geaendert"]), "abrufe": r["abrufe"]})
    return out
