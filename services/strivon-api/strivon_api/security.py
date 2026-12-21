"""Fehlerformat, Herkunftsprüfung (CSRF), Sitzungen und Mengenbegrenzung.

Web: Sitzung im Cookie (HttpOnly, SameSite=Lax); ändernde Anfragen brauchen den Header X-Strivon: 1 und die eigene
Origin. iOS-App (Capacitor, Origin capacitor://localhost): Sitzung als `Authorization: Bearer <sitzung>` (gleiche
Tabelle), weil die App von einer fremden Herkunft aus anfragt (CORS, ohne Cookies). Bearer ohne Cookie ist nicht für
CSRF anfällig – ein Browser schickt diesen Header nie von selbst mit."""
from __future__ import annotations

import datetime as dt
import secrets

from fastapi import Request
from fastapi.responses import JSONResponse

from . import crypto, db
from .config import settings

CSRF_HEADER = "x-strivon"
# Herkunft der iOS-App (Capacitor bzw. älteres Ionic). Webseiten können diese Origin nicht senden.
NATIVE_ORIGINS = ("capacitor://localhost", "ionic://localhost")
CLIENT_HEADER = "x-strivon-client"


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, **extra):
        super().__init__(message)
        self.status, self.code, self.message, self.extra = status, code, message, extra

    def response(self) -> JSONResponse:
        return JSONResponse({"code": self.code, "message": self.message, **self.extra}, status_code=self.status,
                            headers={"Cache-Control": "no-store"})


def now() -> dt.datetime:
    return dt.datetime.now(dt.UTC)


def cookie_name(kind: str = "sitzung") -> str:
    # __Host-: nur über https, nur für genau diesen Host, Pfad / – kann von keiner Subdomain überschrieben werden
    return f"__Host-strivon-{kind}" if settings().cookie_secure else f"strivon-{kind}"


def host_of(request: Request) -> str:
    host = (request.headers.get("host") or "").strip().lower()
    allowed = settings().hosts
    name = host.split(":")[0]
    if not host or (allowed and name not in allowed):
        raise ApiError(421, "host", "Diese Adresse ist für STRIVON-Konten nicht freigegeben.")
    return host


def origin_of(request: Request) -> str:
    scheme = "https" if settings().cookie_secure else request.url.scheme
    return f"{scheme}://{host_of(request)}"


def is_native(request: Request) -> bool:
    """Anfrage aus der iOS-App (Origin der App oder eigener Client-Header)."""
    return (request.headers.get("origin") in NATIVE_ORIGINS
            or (request.headers.get(CLIENT_HEADER) or "").lower().startswith("ios"))


def bearer_session(request: Request) -> str | None:
    """Rohe Sitzung aus `Authorization: Bearer …` (nicht die Health-Schlüssel `stv_…`)."""
    auth = request.headers.get("authorization") or ""
    if not auth[:7].lower() == "bearer ":
        return None
    raw = auth[7:].strip()
    if not raw or raw.startswith("stv_") or len(raw) > 200:
        return None
    return raw


def session_raw(request: Request) -> str | None:
    """Sitzung dieser Anfrage: Cookie (Web) oder Bearer (App)."""
    return request.cookies.get(cookie_name()) or bearer_session(request)


def check_csrf(request: Request) -> None:
    """Ändernde Anfragen nur von der eigenen Seite: eigener Header (erzwingt CORS-Vorabprüfung, die nur für die App
    erlaubt wird) und Origin muss exakt der eigenen Adresse bzw. der App entsprechen. Anfragen nur mit Bearer-Sitzung
    (ohne Cookie) sind nicht CSRF-gefährdet."""
    if bearer_session(request) and not request.cookies.get(cookie_name()):
        return
    if request.headers.get(CSRF_HEADER) != "1":
        raise ApiError(403, "csrf", "Anfrage abgelehnt (fehlende Kennung).")
    origin = request.headers.get("origin")
    if origin in NATIVE_ORIGINS:
        return
    if origin != origin_of(request):
        raise ApiError(403, "csrf", "Anfrage abgelehnt (fremde Herkunft).")


def client_ip(request: Request) -> str:
    return (request.client.host if request.client else "") or "?"


def rate_ok(c, bucket: str, limit: int, window_s: int) -> bool:
    """Zählt Ereignisse je Bucket im Zeitfenster; True = erlaubt (und gezählt)."""
    row = c.execute("SELECT count(*) AS n FROM rate_events WHERE bucket = %s AND at > now() - make_interval(secs => %s)",
                    (bucket, window_s)).fetchone()
    if row["n"] >= limit:
        return False
    c.execute("INSERT INTO rate_events(bucket) VALUES (%s)", (bucket,))
    return True


# ---------------------------------------------------------------- Sitzungen
TZ = "Europe/Berlin"  # Tagesgrenze für Kennzahlen (Admin-Panel)
AKTIV_TAKT = dt.timedelta(minutes=10)


def aktivitaet(c, user_id: str) -> None:
    """Letzte Aktivität des Kontos setzen; beim ersten Mal an einem Tag die Tageszahl aktiver Konten erhöhen
    (gespeichert wird je Tag nur die Anzahl, nicht wer aktiv war)."""
    neu = c.execute("""UPDATE users SET last_active_at = now() WHERE id = %s AND (last_active_at IS NULL
                       OR (last_active_at AT TIME ZONE %s)::date < (now() AT TIME ZONE %s)::date)
                       RETURNING id""", (user_id, TZ, TZ)).fetchone()
    if neu:
        c.execute("""INSERT INTO aktiv_tage(tag, anzahl) VALUES ((now() AT TIME ZONE %s)::date, 1)
                     ON CONFLICT (tag) DO UPDATE SET anzahl = aktiv_tage.anzahl + 1""", (TZ,))
    else:
        c.execute("UPDATE users SET last_active_at = now() WHERE id = %s", (user_id,))


def create_session(c, user_id: str, agent: str = "") -> str:
    raw = crypto.token(32)
    exp = now() + dt.timedelta(days=settings().session_days)
    c.execute("INSERT INTO sessions(token_hash, user_id, expires_at, agent) VALUES (%s, %s, %s, %s)",
              (crypto.digest("sitzung", raw), user_id, exp, (agent or "")[:200]))
    c.execute("UPDATE users SET last_login_at = now() WHERE id = %s", (user_id,))
    aktivitaet(c, user_id)
    return raw


def set_session_cookie(response, raw: str) -> None:
    response.set_cookie(cookie_name(), raw, max_age=settings().session_days * 86400, path="/",
                        secure=settings().cookie_secure, httponly=True, samesite="lax")


def login_response(request: Request, raw: str, extra: dict | None = None):
    """Antwort nach erfolgreicher Anmeldung: Web bekommt das Cookie, die App die Sitzung im JSON (`sitzung`)."""
    body = {"ok": True, **(extra or {})}
    if is_native(request):
        return JSONResponse({**body, "sitzung": raw}, headers={"Cache-Control": "no-store"})
    resp = JSONResponse(body, headers={"Cache-Control": "no-store"})
    set_session_cookie(resp, raw)
    return resp


def clear_session_cookie(response) -> None:
    response.delete_cookie(cookie_name(), path="/", secure=settings().cookie_secure, httponly=True, samesite="lax")


def current_user(request: Request) -> dict | None:
    if hasattr(request.state, "user"):
        return request.state.user
    raw = session_raw(request)
    user = None
    if raw and settings().configured:
        h = crypto.digest("sitzung", raw)
        with db.conn() as c:
            row = c.execute("""SELECT u.id, u.email, u.name, u.last_active_at, s.last_seen_at, s.expires_at,
                               (u.last_active_at AT TIME ZONE %s)::date < (now() AT TIME ZONE %s)::date AS neuer_tag
                               FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = %s""",
                            (TZ, TZ, h)).fetchone()
            if row and row["expires_at"] > now():
                # Gleitende Gültigkeit: wer die App benutzt, bleibt angemeldet (höchstens alle 10 min schreiben)
                if now() - row["last_seen_at"] > AKTIV_TAKT:
                    c.execute("UPDATE sessions SET last_seen_at = now(), expires_at = %s WHERE token_hash = %s",
                              (now() + dt.timedelta(days=settings().session_days), h))
                # Letzte Aktivität fürs Admin-Panel: ebenso höchstens alle 10 min (und beim ersten Mal am Tag)
                if row["last_active_at"] is None or row["neuer_tag"] or now() - row["last_active_at"] > AKTIV_TAKT:
                    aktivitaet(c, row["id"])
                user = {"id": row["id"], "email": row["email"], "name": row["name"]}
            elif row:
                c.execute("DELETE FROM sessions WHERE token_hash = %s", (h,))
    request.state.user = user
    return user


def require_user(request: Request) -> dict:
    user = current_user(request)
    if not user:
        raise ApiError(401, "session_expired", "Bitte anmelden.")
    return user


def is_moderator(user: dict | None) -> bool:
    return bool(user and user.get("email") and user["email"].lower() in settings().moderators)


def is_admin(user: dict | None) -> bool:
    """Admin-Panel: Konto mit einer Adresse aus STRIVON_ADMIN_EMAILS (CLI: strivon admin E-MAIL)."""
    return bool(user and user.get("email") and user["email"].lower() in settings().admins)


def rollen(user: dict | None) -> dict:
    """Rollen für die Konto-Antworten: moderator immer, admin nur wenn zutreffend."""
    out = {"moderator": is_moderator(user)}
    if is_admin(user):
        out["admin"] = True
    return out


def new_id() -> str:
    return "u_" + secrets.token_hex(12)
