"""Testzugänge per Code: Wer einen gültigen Code eingibt, ist angemeldet.

STRIVON ist kostenlos. Die früheren Freischalt-Codes (Hashes in seed_codes.json und per CLI erzeugte) sind Zugangscodes
für Testkonten: Beim ersten Mal entsteht ein Konto („Testkonto“, ohne E-Mail-Adresse), fest an den Code gebunden
(Tabelle identities: Anbieter 'code', subject = Hash des Codes). Danach meldet derselbe Code immer dasselbe Konto an.
Wird das Konto gelöscht, legt der Code beim nächsten Mal ein neues an.

Gespeichert wird nur sha256(normalisierter Code) – nie der Klartext. Normalisierung: Großbuchstaben, alles außer A–Z und
0–9 entfernt (STRV-7KQP-2WXE → STRV7KQP2WXE, niklas → NIKLAS). Der Code ist das einzige Geheimnis eines Testkontos:
darum strenge Mengenbegrenzung (Fehlversuche je IP und insgesamt) und neue Codes mit 8 zufälligen Zeichen aus 31
(≈ 8,5·10^11 Möglichkeiten). Reine Namen (Notiz „Name-Code“ in seed_codes.json, z. B. JONAS) sind erratbar und in
`code liste` markiert; sie gelten nur EINMAL: Ist das Konto angelegt, lehnt der Code jede weitere Anmeldung ab (wer ihn
errät, kommt nicht in ein fremdes Konto). `code zuruecksetzen` macht einen Code wieder frei (das Testkonto dazu wird
gelöscht). Die Spalten kind/max_uses/uses der Tabelle codes stammen aus der Premium-Zeit und haben keine Wirkung mehr.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import logging
import re
import secrets
from pathlib import Path

from fastapi import APIRouter, Request
from pydantic import BaseModel

from . import accounts, benutzername, db
from .security import ApiError, check_csrf, client_ip, create_session, login_response, new_id, rate_ok, rollen

log = logging.getLogger("strivon.codes")
router = APIRouter()

PROVIDER = "code"
ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # ohne 0/O und 1/I/L – beim Abschreiben eindeutig
SEED_FILE = Path(__file__).with_name("seed_codes.json")
NAME_CODE = "Name-Code"  # Notiz der erratbaren Start-Codes (reine Vornamen)
KONTO_NOTIZ = "Testkonto "  # Notiz „Testkonto Jonas“: das Testkonto heißt beim ersten Anmelden gleich „Jonas“


def kontoname(note: str | None) -> str:
    """Name des neuen Testkontos aus der Notiz („Testkonto Jonas“ → „Jonas“), sonst „Testkonto“."""
    rest = (note or "")[len(KONTO_NOTIZ):].strip() if (note or "").startswith(KONTO_NOTIZ) else ""
    return rest[:40] if rest else "Testkonto"
FAIL_WINDOW_S = 900
FAIL_LIMIT_IP = 5  # Fehlversuche je IP in 15 min
FAIL_LIMIT_ALL = 100  # Fehlversuche insgesamt in 15 min (Bremse gegen verteiltes Raten)
TRY_LIMIT_IP = 30  # Versuche je IP und Stunde, auch erfolgreiche


# ------------------------------------------------------------------ Codes
def normalize(code: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(code or "").upper())


def code_hash(code: str) -> str:
    return hashlib.sha256(normalize(code).encode()).hexdigest()


def new_code() -> str:
    raw = "".join(secrets.choice(ALPHABET) for _ in range(8))
    return f"STRV-{raw[:4]}-{raw[4:]}"


def guessable(row: dict) -> bool:
    return (row.get("note") or "") == NAME_CODE


def create_codes(c, count: int, note: str | None = None) -> list[str]:
    """Neue Zugangscodes; der Klartext wird nur zurückgegeben (einmal anzeigen), gespeichert ist nur der Hash."""
    if not 1 <= count <= 500:
        raise ValueError("anzahl")
    out: list[str] = []
    while len(out) < count:
        code = new_code()
        row = c.execute("""INSERT INTO codes(hash, prefix, kind, note) VALUES (%s, %s, 'lifetime', %s)
                           ON CONFLICT (hash) DO NOTHING RETURNING hash""", (code_hash(code), code[:9], note)).fetchone()
        if row:
            out.append(code)
    return out


def load_seed(c, path: Path = SEED_FILE) -> int:
    """Start-Codes (nur Hashes) aus seed_codes.json: fehlende ergänzen, Bestehendes nie ändern. Rückgabe: neu angelegt."""
    if not path.exists():
        return 0
    try:
        entries = json.loads(path.read_text(encoding="utf-8")).get("codes") or []
    except (OSError, ValueError, AttributeError):
        log.warning("seed_codes.json ist nicht lesbar – keine Start-Codes geladen")
        return 0
    neu = 0
    for e in entries:
        if not isinstance(e, dict):
            continue
        h = str(e.get("hash", "")).lower()
        if not re.fullmatch(r"[0-9a-f]{64}", h):
            continue
        row = c.execute("""INSERT INTO codes(hash, kind, note) VALUES (%s, 'lifetime', %s)
                           ON CONFLICT (hash) DO NOTHING RETURNING hash""",
                        (h, str(e.get("notiz") or "")[:200] or None)).fetchone()
        neu += bool(row)
    return neu


def startup() -> None:
    try:
        with db.conn() as c:
            n = load_seed(c)
    except Exception:  # noqa: BLE001 – der Dienst startet trotzdem; Codes lassen sich per CLI anlegen
        log.exception("Start-Codes konnten nicht geladen werden")
        return
    if n:
        log.info("%d Start-Code(s) übernommen", n)


def find_code(c, text: str, lock: bool = False) -> dict | None:
    """Code per Klartext finden (ohne Präfix „STRV“ geht auch: 7KQP2WXE → STRV7KQP2WXE)."""
    norm = normalize(text)
    cands = [norm] + ([f"STRV{norm}"] if len(norm) == 8 and not norm.startswith("STRV") else [])
    q = "SELECT hash, prefix, expires_at, disabled, note, created_at FROM codes WHERE hash = %s"
    for n in cands:
        row = c.execute(q + (" FOR UPDATE" if lock else ""), (hashlib.sha256(n.encode()).hexdigest(),)).fetchone()
        if row:
            return row
    return None


def find_for_cli(c, ziel: str) -> dict | None | str:
    """Für `code sperren`: Klartext, Anzeige-Präfix (STRV-XXXX) oder Anfang des Hashes; "mehrdeutig" bei mehreren."""
    row = find_code(c, ziel)
    if row:
        return row
    h = ziel.strip().lower()
    treffer = c.execute("SELECT hash FROM codes WHERE prefix = %s OR (length(%s) >= 6 AND hash LIKE %s)",
                        (ziel.strip().upper(), h, h + "%")).fetchall()
    if len(treffer) > 1:
        return "mehrdeutig"
    return treffer[0] if treffer else None


def any_active(c) -> bool:
    return bool(c.execute("""SELECT 1 FROM codes WHERE NOT disabled AND (expires_at IS NULL OR expires_at > now())
                             LIMIT 1""").fetchone())


def listing(c) -> list[dict]:
    """Für `code liste`: Kennung, Notiz, erratbar, gebunden an ein Konto, zuletzt angemeldet, Zustand."""
    rows = c.execute("""SELECT k.hash, k.prefix, k.disabled, k.expires_at, k.note, k.created_at,
                               i.user_id IS NOT NULL AS gebunden, u.last_login_at
                        FROM codes k
                        LEFT JOIN identities i ON i.provider = %s AND i.subject = k.hash
                        LEFT JOIN users u ON u.id = i.user_id
                        ORDER BY k.created_at, k.hash""", (PROVIDER,)).fetchall()
    now = dt.datetime.now(dt.UTC)
    return [{"kennung": r["prefix"] or r["hash"][:10], "notiz": r["note"] or "", "erratbar": guessable(r),
             "gebunden": r["gebunden"], "zuletzt": r["last_login_at"], "angelegt": r["created_at"],
             "zustand": "gesperrt" if r["disabled"] else "abgelaufen" if r["expires_at"] and r["expires_at"] <= now
             else "aktiv"} for r in rows]


# ------------------------------------------------------------------ Anmeldung
def _failures(c, bucket: str) -> int:
    return c.execute("SELECT count(*) AS n FROM rate_events WHERE bucket = %s AND at > now() - make_interval(secs => %s)",
                     (bucket, FAIL_WINDOW_S)).fetchone()["n"]


def _too_many() -> ApiError:
    return ApiError(429, "rate_limited", "Zu viele Versuche. Bitte in 15 Minuten erneut versuchen.")


def _used() -> ApiError:
    return ApiError(403, "code_benutzt", "Dieser Code wurde schon benutzt – er gilt nur einmal.")


def zuruecksetzen(c, code_hash: str) -> dict:
    """Code wieder freigeben: reines Testkonto dazu löschen (hat es zusätzlich E-Mail oder andere Anmeldung: nur den Code
    lösen), Code entsperren. Rückgabe: {"geloescht": n, "geloest": n}."""
    rows = c.execute("""SELECT i.user_id, u.email IS NULL AND NOT EXISTS (SELECT 1 FROM identities j
                               WHERE j.user_id = i.user_id AND j.provider <> %s) AS rein
                        FROM identities i JOIN users u ON u.id = i.user_id
                        WHERE i.provider = %s AND i.subject = %s""", (PROVIDER, PROVIDER, code_hash)).fetchall()
    for r in rows:
        if r["rein"]:
            accounts.delete_user(c, r["user_id"])
    c.execute("DELETE FROM identities WHERE provider = %s AND subject = %s", (PROVIDER, code_hash))
    c.execute("UPDATE codes SET disabled = false WHERE hash = %s", (code_hash,))
    n = sum(1 for r in rows if r["rein"])
    return {"geloescht": n, "geloest": len(rows) - n}


def _invalid() -> ApiError:
    return ApiError(401, "code_ungueltig", "Dieser Code ist ungültig. Bitte prüfe die Schreibweise.")


class CodeIn(BaseModel):
    code: str = ""


@router.post("/konto/code/anmelden")
def anmelden(body: CodeIn, request: Request):
    check_csrf(request)
    norm = normalize(body.code[:200])
    b_ip, b_all = f"code-fehl-ip:{client_ip(request)}", "code-fehl-alle"
    with db.conn() as c:  # eigene Transaktion: Fehlversuche zählen auch, wenn die Anmeldung scheitert
        blocked = _failures(c, b_ip) >= FAIL_LIMIT_IP or _failures(c, b_all) >= FAIL_LIMIT_ALL
        if not blocked:
            blocked = not rate_ok(c, f"code-ip:{client_ip(request)}", TRY_LIMIT_IP, 3600)
    if blocked:
        raise _too_many()
    err = raw = None
    with db.conn() as c:
        row = find_code(c, norm, lock=True) if 4 <= len(norm) <= 64 else None
        if not row:
            err = _invalid()
        elif row["disabled"] or (row["expires_at"] and row["expires_at"] <= dt.datetime.now(dt.UTC)):
            err = ApiError(403, "code_gesperrt", "Dieser Code ist gesperrt oder abgelaufen.")
        else:
            ident = c.execute("SELECT user_id FROM identities WHERE provider = %s AND subject = %s",
                              (PROVIDER, row["hash"])).fetchone()
            neu = not ident
            if ident and guessable(row):
                err = _used()  # Namens-Code: nur einmal
            elif ident:
                uid = ident["user_id"]
            else:
                uid = new_id()
                # Namens-Code JONAS → Konto „Jonas“; sonst Notiz „Testkonto NAME“ bzw. „Testkonto“
                name = norm.capitalize()[:40] if guessable(row) else kontoname(row["note"])
                c.execute("INSERT INTO users(id, email, email_verified, name) VALUES (%s, NULL, false, %s)",
                          (uid, name))
                c.execute("INSERT INTO identities(provider, subject, user_id, email) VALUES (%s, %s, %s, NULL)",
                          (PROVIDER, row["hash"], uid))
                # Benutzername gleich mit: Namens-Code JONAS → „jonas“, sonst aus dem Kontonamen
                benutzername.vergeben(c, uid, name, norm.lower() if guessable(row) else None, namens_code=guessable(row))
            if not err:
                raw = create_session(c, uid, request.headers.get("user-agent", ""))
                u = c.execute("SELECT id, email, name FROM users WHERE id = %s", (uid,)).fetchone()
                user = {"id": u["id"], "email": u["email"], "name": u["name"],
                        "anbieter": accounts.providers_of(c, uid), **rollen(u)}
    if err:
        with db.conn() as c:
            c.execute("INSERT INTO rate_events(bucket) VALUES (%s), (%s)", (b_ip, b_all))
        raise err
    return login_response(request, raw, {"user": user, "neu": neu})
