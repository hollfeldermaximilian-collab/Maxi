"""Anmeldung per E-Mail-Code: 6 Ziffern, 10 Minuten gültig, höchstens 5 Versuche, nur als Prüfsumme gespeichert.

Antwort auf /start ist immer gleich (ob es ein Konto gibt, verrät der Server nicht). Mengenbegrenzung je Adresse
(3 Codes in 15 min, 10 am Tag) und je IP (10 Codes pro Stunde, 30 Prüfversuche pro Stunde).
"""
from __future__ import annotations

import hmac
import re
import secrets

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import accounts, crypto, db, mail
from .config import settings
from .security import ApiError, check_csrf, client_ip, create_session, rate_ok, set_session_cookie

router = APIRouter()

CODE_TTL_S = 600
MAX_ATTEMPTS = 5


class StartIn(BaseModel):
    email: str = Field(max_length=320)


class CheckIn(BaseModel):
    email: str = Field(max_length=320)
    code: str = Field(max_length=12)


def _enabled() -> None:
    s = settings()
    if not (s.configured and s.email):
        raise ApiError(503, "unavailable", "Anmeldung per E-Mail ist auf diesem Server nicht eingerichtet.")


def verify_code(c, table: str, purpose: str, email: str, code: str) -> ApiError | None:
    """Prüft einen 6-stelligen Code aus `table` (email_codes/password_codes) und verbraucht ihn bei Erfolg.
    None = richtig. Fehlversuche werden gezählt; nach MAX_ATTEMPTS oder Ablauf ist der Code verworfen."""
    row = c.execute(f"""SELECT code_hash, attempts, created_at > now() - make_interval(secs => %s) AS fresh
                        FROM {table} WHERE email = %s FOR UPDATE""", (CODE_TTL_S, email)).fetchone()
    if not row or not row["fresh"]:
        c.execute(f"DELETE FROM {table} WHERE email = %s", (email,))
        return ApiError(400, "abgelaufen", "Der Code ist abgelaufen oder wurde nicht angefordert. "
                                           "Bitte einen neuen anfordern.")
    if len(code) != 6 or not hmac.compare_digest(bytes(row["code_hash"]), crypto.digest(purpose, email, code)):
        attempts = row["attempts"] + 1
        if attempts >= MAX_ATTEMPTS:
            c.execute(f"DELETE FROM {table} WHERE email = %s", (email,))
            return ApiError(400, "zu_viele_versuche", "Zu viele falsche Versuche. Bitte einen neuen Code anfordern.")
        c.execute(f"UPDATE {table} SET attempts = %s WHERE email = %s", (attempts, email))
        return ApiError(400, "falscher_code", "Der Code stimmt nicht.", rest=MAX_ATTEMPTS - attempts)
    c.execute(f"DELETE FROM {table} WHERE email = %s", (email,))
    return None


@router.post("/konto/email/start")
def start(body: StartIn, request: Request):
    check_csrf(request)
    _enabled()
    email = accounts.checked_email(body.email)
    ip = client_ip(request)
    with db.conn() as c:
        if not rate_ok(c, f"mail-ip:{ip}", 10, 3600):
            raise ApiError(429, "rate_limited", "Zu viele Codes angefordert. Bitte in einer Stunde erneut versuchen.")
        if not (rate_ok(c, f"mail-15:{email}", 3, 900) and rate_ok(c, f"mail-tag:{email}", 10, 86400)):
            raise ApiError(429, "rate_limited", "Für diese Adresse wurden gerade zu viele Codes angefordert. "
                                                "Bitte in ein paar Minuten erneut versuchen.")
        code = f"{secrets.randbelow(10**6):06d}"
        c.execute("""INSERT INTO email_codes(email, code_hash) VALUES (%s, %s)
                     ON CONFLICT (email) DO UPDATE SET code_hash = excluded.code_hash, created_at = now(), attempts = 0""",
                  (email, crypto.digest("email-code", email, code)))
    try:
        mail.send_code(email, code)
    except mail.MailError as e:
        with db.conn() as c:
            c.execute("DELETE FROM email_codes WHERE email = %s", (email,))
        raise ApiError(502, "mail", "Die E-Mail konnte gerade nicht gesendet werden. Bitte später erneut versuchen.") from e
    return {"ok": True, "gueltig_min": CODE_TTL_S // 60}


@router.post("/konto/email/pruefen")
def check(body: CheckIn, request: Request):
    check_csrf(request)
    _enabled()
    email = accounts.checked_email(body.email)
    code = re.sub(r"\D", "", body.code)
    err: ApiError | None = None
    raw = None
    # Fehler erst nach dem Commit melden: Fehlversuche und gelöschte Codes müssen gespeichert bleiben
    with db.conn() as c:
        if not rate_ok(c, f"pruef-ip:{client_ip(request)}", 30, 3600):
            err = ApiError(429, "rate_limited", "Zu viele Versuche. Bitte später erneut versuchen.")
        else:
            err = verify_code(c, "email_codes", "email-code", email, code)
            if err is None:
                uid = accounts.user_for_identity(c, "email", email, email, True, None)
                raw = create_session(c, uid, request.headers.get("user-agent", ""))
    if err:
        raise err
    resp = JSONResponse({"ok": True}, headers={"Cache-Control": "no-store"})
    set_session_cookie(resp, raw)
    return resp
