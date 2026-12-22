"""Konto mit E-Mail + Passwort: ohne weitere Einrichtung verfügbar (kein Postfach, kein Google/Apple nötig).

Passwörter liegen nur als scrypt-Hash vor (n=2^15, r=8, p=1, 16 Byte Salz; Format scrypt$n$r$p$salz$hash).
Anmelden antwortet gleich (und gleich schnell), ob es die Adresse gibt oder nicht – ohne Konto wird gegen einen
Platzhalter-Hash geprüft. Grenzen: Fehlversuche je Adresse (10 in 15 Min.) und je IP (20 in 15 Min.), neue Konten je
IP (10 pro Stunde). Zurücksetzen per E-Mail-Code (Mechanik wie beim E-Mail-Code) nur mit eingetragenem Postfach.

Die Adresse eines neuen Passwort-Kontos gilt als unbestätigt, bis jemand sie per Code (Anmeldung oder Zurücksetzen),
Google oder Apple bestätigt (siehe accounts.py).
"""
from __future__ import annotations

import base64
import functools
import hashlib
import hmac
import logging
import re
import secrets
import unicodedata

from fastapi import APIRouter, BackgroundTasks, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import accounts, benutzername, crypto, db, mail
from .config import settings
from .email_login import verify_code
from .security import (ApiError, check_csrf, client_ip, create_session, login_response, new_id, rate_ok, require_user,
                       session_raw)

log = logging.getLogger("strivon")
router = APIRouter()

PROVIDER = "passwort"
MIN_LEN, MAX_LEN = 8, 200
SCRYPT_N, SCRYPT_R, SCRYPT_P = 2**15, 8, 1
FAIL_WINDOW_S = 900
FAIL_LIMIT_EMAIL, FAIL_LIMIT_IP = 10, 20


# ------------------------------------------------------------------ Hash
def _b64(b: bytes) -> str:
    return base64.b64encode(b).decode()


def _kdf(password: str, salt: bytes, n: int, r: int, p: int, dklen: int = 32) -> bytes:
    # Speicherbedarf ≈ 128·r·n (32 MiB bei den Standardwerten) – OpenSSLs Vorgabe von 32 MiB reicht dafür nicht
    return hashlib.scrypt(password.encode(), salt=salt, n=n, r=r, p=p, dklen=dklen,
                          maxmem=max(64 * 1024 * 1024, 256 * r * n))


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${_b64(salt)}${_b64(_kdf(password, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P))}"


def _parse(stored: str | None) -> tuple[int, int, int, bytes, bytes] | None:
    try:
        scheme, n, r, p, salt, dk = (stored or "").split("$")
        if scheme != "scrypt":
            return None
        return int(n), int(r), int(p), base64.b64decode(salt, validate=True), base64.b64decode(dk, validate=True)
    except ValueError:
        return None


@functools.cache
def _placeholder() -> tuple[int, int, int, bytes, bytes]:
    return _parse(hash_password(secrets.token_hex(16)))  # type: ignore[return-value]


def verify_password(password: str, stored: str | None) -> bool:
    """Rechnet immer genau einen Hash (ohne gespeicherten gegen den Platzhalter): gleiche Zeit mit und ohne Konto."""
    parsed = _parse(stored)
    n, r, p, salt, dk = parsed or _placeholder()
    ok = hmac.compare_digest(_kdf(password, salt, n, r, p, len(dk)), dk)
    return ok and parsed is not None


def needs_rehash(stored: str) -> bool:
    parsed = _parse(stored)
    return parsed is None or parsed[:3] != (SCRYPT_N, SCRYPT_R, SCRYPT_P)


def _norm(raw: str | None) -> str:
    # Gleiche Zeichen sollen auf jedem Gerät gleich gelten (z. B. „ä“ als ein oder zwei Codepunkte)
    return unicodedata.normalize("NFKC", raw or "")


def checked_password(raw: str | None) -> str:
    pw = _norm(raw)
    if len(pw) < MIN_LEN or not pw.strip():
        raise ApiError(400, "passwort_schwach", f"Das Passwort braucht mindestens {MIN_LEN} Zeichen.")
    if len(pw) > MAX_LEN:
        raise ApiError(400, "passwort_schwach", f"Das Passwort darf höchstens {MAX_LEN} Zeichen haben.")
    return pw


# ------------------------------------------------------------------ Hilfen
def _set_password(c, user_id: str, email: str, pw_hash: str) -> None:
    c.execute("UPDATE users SET password_hash = %s WHERE id = %s", (pw_hash, user_id))
    c.execute("""INSERT INTO identities(provider, subject, user_id, email) VALUES (%s, %s, %s, %s)
                 ON CONFLICT (provider, subject) DO UPDATE SET email = excluded.email""",
              (PROVIDER, user_id, user_id, email))


def _failures(c, bucket: str) -> int:
    return c.execute("SELECT count(*) AS n FROM rate_events WHERE bucket = %s AND at > now() - make_interval(secs => %s)",
                     (bucket, FAIL_WINDOW_S)).fetchone()["n"]


def _too_many() -> ApiError:
    return ApiError(429, "zu_viele_versuche", "Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.")


def _taken() -> ApiError:
    return ApiError(409, "email_vergeben", "Für diese Adresse gibt es schon ein Konto – bitte anmelden.")


def _logged_in(request: Request, raw: str) -> JSONResponse:
    # Web: Sitzungs-Cookie; iOS-App: Sitzung im JSON (`sitzung`), die App schickt sie als Bearer
    return login_response(request, raw)


def _reset_enabled() -> None:
    s = settings()
    if not (s.configured and s.smtp):
        raise ApiError(503, "unavailable", "Passwort zurücksetzen per E-Mail ist auf diesem Server nicht eingerichtet.")


# ------------------------------------------------------------------ Endpunkte
class RegisterIn(BaseModel):
    email: str = Field(max_length=320)
    passwort: str = Field(max_length=4096)
    name: str | None = Field(default=None, max_length=500)


class LoginIn(BaseModel):
    email: str = Field(max_length=320)
    passwort: str = Field(max_length=4096)


class ChangeIn(BaseModel):
    alt: str | None = Field(default=None, max_length=4096)
    neu: str = Field(max_length=4096)


class ForgotIn(BaseModel):
    email: str = Field(max_length=320)


class ResetIn(BaseModel):
    email: str = Field(max_length=320)
    code: str = Field(max_length=12)
    neu: str = Field(max_length=4096)


@router.post("/konto/registrieren")
def registrieren(body: RegisterIn, request: Request):
    check_csrf(request)
    email = accounts.checked_email(body.email)
    pw = checked_password(body.passwort)
    name = (body.name or "").strip()[:120] or None
    err: ApiError | None = None
    with db.conn() as c:  # Zählung bleibt gespeichert, Fehler erst nach dem Commit
        if not rate_ok(c, f"registrieren-ip:{client_ip(request)}", 10, 3600):
            err = ApiError(429, "rate_limited", "Zu viele neue Konten von diesem Anschluss. Bitte später erneut versuchen.")
        elif c.execute("SELECT 1 FROM users WHERE email = %s", (email,)).fetchone():
            err = _taken()
        else:
            try:
                accounts.sperre_pruefen(c, email)
            except ApiError as e:
                err = e
    if err:
        raise err
    pw_hash = hash_password(pw)
    raw = None
    with db.conn() as c:
        uid = new_id()
        row = c.execute("""INSERT INTO users(id, email, email_verified, name, password_hash) VALUES (%s, %s, false, %s, %s)
                           ON CONFLICT (email) DO NOTHING RETURNING id""", (uid, email, name, pw_hash)).fetchone()
        if row:
            _set_password(c, uid, email, pw_hash)
            benutzername.vergeben(c, uid, name)
            raw = create_session(c, uid, request.headers.get("user-agent", ""))
    if raw is None:  # gleichzeitig angelegt
        raise _taken()
    return _logged_in(request, raw)


@router.post("/konto/passwort/anmelden")
def anmelden(body: LoginIn, request: Request):
    check_csrf(request)
    email = accounts.normalize_email(body.email) or ""
    pw = _norm(body.passwort)
    b_mail, b_ip = f"pw-fehl-mail:{email}", f"pw-fehl-ip:{client_ip(request)}"
    with db.conn() as c:
        blocked = _failures(c, b_mail) >= FAIL_LIMIT_EMAIL or _failures(c, b_ip) >= FAIL_LIMIT_IP
        row = None if blocked else c.execute("SELECT id, password_hash FROM users WHERE email = %s", (email,)).fetchone()
    if blocked:
        raise _too_many()
    stored = row["password_hash"] if row else None
    ok = verify_password(pw, stored)  # außerhalb der Transaktion: hält keine Verbindung während des Rechnens
    raw = None
    with db.conn() as c:
        if ok:
            c.execute("DELETE FROM rate_events WHERE bucket = %s", (b_mail,))
            if needs_rehash(stored):
                c.execute("UPDATE users SET password_hash = %s WHERE id = %s", (hash_password(pw), row["id"]))
            raw = create_session(c, row["id"], request.headers.get("user-agent", ""))
        else:
            c.execute("INSERT INTO rate_events(bucket) VALUES (%s), (%s)", (b_mail, b_ip))
    if not ok:
        # 400 statt 401: die App liest 401 als „Sitzung abgelaufen“
        raise ApiError(400, "falsche_daten", "E-Mail oder Passwort stimmt nicht.")
    return _logged_in(request, raw)


@router.post("/konto/passwort/aendern")
def aendern(body: ChangeIn, request: Request):
    """Mit Passwort: altes nötig. Ohne (Google, Apple, E-Mail-Code): erstmals setzen. Andere Sitzungen enden."""
    check_csrf(request)
    user = require_user(request)
    neu = checked_password(body.neu)
    bucket = f"pw-alt:{user['id']}"
    with db.conn() as c:
        row = c.execute("SELECT email, password_hash FROM users WHERE id = %s", (user["id"],)).fetchone()
        blocked = bool(row["password_hash"]) and _failures(c, bucket) >= FAIL_LIMIT_EMAIL
    if not row["email"]:
        raise ApiError(400, "keine_email", "Für dieses Konto ist keine E-Mail-Adresse hinterlegt – "
                                           "ein Passwort ließe sich nicht zum Anmelden nutzen.")
    if blocked:
        raise _too_many()
    if row["password_hash"] and not verify_password(_norm(body.alt), row["password_hash"]):
        with db.conn() as c:
            c.execute("INSERT INTO rate_events(bucket) VALUES (%s)", (bucket,))
        raise ApiError(400, "altes_passwort", "Das bisherige Passwort stimmt nicht.")
    pw_hash = hash_password(neu)
    current = crypto.digest("sitzung", session_raw(request) or "")
    with db.conn() as c:
        _set_password(c, user["id"], row["email"], pw_hash)
        c.execute("DELETE FROM sessions WHERE user_id = %s AND token_hash <> %s", (user["id"], current))
        c.execute("DELETE FROM rate_events WHERE bucket = %s", (bucket,))
    return {"ok": True}


def _send_reset(email: str, code: str) -> None:
    try:
        mail.send_reset_code(email, code)
    except mail.MailError as e:
        log.warning("Code zum Zurücksetzen nicht gesendet (%s)", e)
        with db.conn() as c:
            c.execute("DELETE FROM password_codes WHERE email = %s", (email,))


@router.post("/konto/passwort/vergessen")
def vergessen(body: ForgotIn, request: Request, background: BackgroundTasks):
    """Antwortet immer {ok: true}; einen Code bekommt nur eine Adresse mit Konto (Versand nach der Antwort)."""
    check_csrf(request)
    _reset_enabled()
    email = accounts.checked_email(body.email)
    err: ApiError | None = None
    code = None
    with db.conn() as c:
        if not rate_ok(c, f"pwreset-ip:{client_ip(request)}", 10, 3600):
            err = ApiError(429, "rate_limited", "Zu viele Codes angefordert. Bitte in einer Stunde erneut versuchen.")
        elif not (rate_ok(c, f"pwreset-15:{email}", 3, 900) and rate_ok(c, f"pwreset-tag:{email}", 10, 86400)):
            err = ApiError(429, "rate_limited", "Für diese Adresse wurden gerade zu viele Codes angefordert. "
                                                "Bitte in ein paar Minuten erneut versuchen.")
        elif c.execute("SELECT 1 FROM users WHERE email = %s", (email,)).fetchone():
            code = f"{secrets.randbelow(10**6):06d}"
            c.execute("""INSERT INTO password_codes(email, code_hash) VALUES (%s, %s)
                         ON CONFLICT (email) DO UPDATE SET code_hash = excluded.code_hash, created_at = now(), attempts = 0""",
                      (email, crypto.digest("passwort-code", email, code)))
    if err:
        raise err
    if code:
        background.add_task(_send_reset, email, code)
    return {"ok": True}


@router.post("/konto/passwort/zuruecksetzen")
def zuruecksetzen(body: ResetIn, request: Request):
    """Code richtig → neues Passwort, Adresse bestätigt, alle Sitzungen beendet, neue Sitzung für dieses Gerät."""
    check_csrf(request)
    _reset_enabled()
    email = accounts.checked_email(body.email)
    neu = checked_password(body.neu)  # vor der Code-Prüfung: ein zu kurzes Passwort kostet keinen Versuch
    code = re.sub(r"\D", "", body.code)
    err: ApiError | None = None
    raw = None
    with db.conn() as c:
        if not rate_ok(c, f"pwreset-pruef-ip:{client_ip(request)}", 30, 3600):
            err = ApiError(429, "rate_limited", "Zu viele Versuche. Bitte später erneut versuchen.")
        else:
            err = verify_code(c, "password_codes", "passwort-code", email, code)
            user = None if err else c.execute("SELECT id FROM users WHERE email = %s FOR UPDATE", (email,)).fetchone()
            if not err and not user:  # Konto inzwischen gelöscht
                err = ApiError(400, "abgelaufen", "Der Code ist abgelaufen oder wurde nicht angefordert. "
                                                  "Bitte einen neuen anfordern.")
            elif not err:
                uid = user["id"]
                c.execute("UPDATE users SET email_verified = true WHERE id = %s", (uid,))
                _set_password(c, uid, email, hash_password(neu))
                c.execute("DELETE FROM sessions WHERE user_id = %s", (uid,))
                c.execute("DELETE FROM rate_events WHERE bucket = %s", (f"pw-fehl-mail:{email}",))
                raw = create_session(c, uid, request.headers.get("user-agent", ""))
    if err:
        raise err
    return _logged_in(request, raw)
