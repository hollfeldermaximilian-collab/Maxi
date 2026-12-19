"""Sicherheits-Middleware (Kap. 18): Header, Request-IDs, Zugriffslog ohne Geheimnisse.

Reine ASGI-Middleware (puffert keine Streams – wichtig für SSE).

Lizenz-Schranke: Vor jeder Anfrage wird die Rolle des Betrachters bestimmt (Sitzungscookie →
Rolle, sonst "besucher") und für `mi.data.licensing` gesetzt. Lesefunktionen entfernen damit
Werte aus Quellen ohne öffentliches Anzeigerecht, ohne dass jeder Router daran denken muss.

Private Seite (PRIVATE_MODE, Standard): Ohne zugelassene Sitzung (Inhaber/Admin oder Gast mit gültigem
Börsenpass) antwortet die API auf alles außer /v1/auth/* und /v1/system/health mit 401. Gäste lesen
mit der Lizenzrolle "mitglied" (alle Daten, keine Eigentümerfunktionen).
"""
from __future__ import annotations

import logging
import re
import time
import uuid

from fastapi import FastAPI
from mi.config import get_settings
from mi.data.licensing import data_role, reset_viewer_role, set_viewer_role
from mi.platform.policy import private_mode
from starlette.concurrency import run_in_threadpool

log = logging.getLogger("mi_api.access")

SESSION_COOKIE_NAME = "mi_session"
# Von FastAPI selbst bereitgestellte Doku-Routen – nur mit gültiger Sitzung
PROTECTED_DOC_PATHS = ("/v1/docs", "/v1/openapi.json")
# Privater Modus: ohne Sitzung erreichbar (Code einlösen, Inhaber-Anmeldung, Impressum-Angaben, Healthcheck)
PRIVATE_OPEN_PREFIXES = ("/v1/auth/",)
PRIVATE_OPEN_EXACT = ("/v1/system/health",)
_REQ_ID_RE = re.compile(r"^[A-Za-z0-9._-]{8,64}$")
API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
# Swagger-UI (nur angemeldet erreichbar) lädt Skripte vom CDN
DOCS_CSP = ("default-src 'none'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
            "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; img-src 'self' data: https://fastapi.tiangolo.com; "
            "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")


class SecurityMiddleware:
    def __init__(self, app, secure: bool) -> None:
        self.app = app
        self.secure = secure

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = dict((k.decode("latin-1").lower(), v.decode("latin-1")) for k, v in scope.get("headers", []))
        rid = headers.get("x-request-id", "")
        if not _REQ_ID_RE.match(rid):
            rid = uuid.uuid4().hex
        scope.setdefault("state", {})["request_id"] = rid
        path = scope.get("path", "")
        method = scope.get("method", "")
        started = time.perf_counter()
        status_holder = {"status": 0}
        cookie = headers.get("cookie", "")
        role = await run_in_threadpool(_session_role, cookie) if SESSION_COOKIE_NAME in cookie else None
        if path.startswith(PROTECTED_DOC_PATHS) and role is None:
            await _deny(send, rid)
            return
        private = private_mode()
        if private and role is None and not (path in PRIVATE_OPEN_EXACT or path.startswith(PRIVATE_OPEN_PREFIXES)):
            await _deny(send, rid)
            return

        async def send_wrapper(message):
            if message["type"] == "http.response.start":
                status_holder["status"] = message["status"]
                raw = list(message.get("headers", []))
                present = {k.decode("latin-1").lower() for k, _ in raw}

                def add(name: str, value: str) -> None:
                    if name.lower() not in present:
                        raw.append((name.encode("latin-1"), value.encode("latin-1")))

                add("X-Request-ID", rid)
                add("X-Content-Type-Options", "nosniff")
                add("X-Frame-Options", "DENY")
                add("Referrer-Policy", "no-referrer")
                add("X-Robots-Tag", "noindex, nofollow, noarchive")
                add("Cross-Origin-Opener-Policy", "same-origin")
                add("Cross-Origin-Resource-Policy", "same-origin")
                add("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()")
                add("Content-Security-Policy", DOCS_CSP if path.startswith("/v1/docs") else API_CSP)
                add("Cache-Control", "no-store")
                if self.secure:
                    add("Strict-Transport-Security", "max-age=63072000; includeSubDomains")
                message = {**message, "headers": raw}
                # Zugriffslog: nur Methode, Pfad (ohne Query), Status, Dauer, Request-ID – nie Cookies/Header/Bodies
                log.info("%s %s %s %.1fms rid=%s", method, path, message["status"],
                         (time.perf_counter() - started) * 1000, rid)
            await send(message)

        token = set_viewer_role(data_role(role, private))
        try:
            await self.app(scope, receive, send_wrapper)
        finally:
            reset_viewer_role(token)


def _session_role(cookie_header: str) -> str | None:
    """Rolle der Sitzung im Cookie (nur mit abgeschlossenem zweiten Faktor und – privat – nur für
    Inhaber/Admin bzw. Gäste mit gültigem Börsenpass), sonst None."""
    from http.cookies import SimpleCookie

    from mi.db import session_scope
    from mi.models import User
    from mi.platform.access_codes import session_allowed
    from mi.platform.security import SESSION_COOKIE, resolve_session

    try:
        jar = SimpleCookie()
        jar.load(cookie_header)
        token = jar[SESSION_COOKIE].value if SESSION_COOKIE in jar else None
    except Exception:
        return None
    if not token:
        return None
    try:
        with session_scope() as db:
            sess = resolve_session(db, token, touch=False)
            if sess is None or not sess.mfa_passed:
                return None
            user = db.get(User, sess.user_id)
            if user is None or not session_allowed(db, user):
                return None
            return user.role
    except Exception:  # Datenbank nicht erreichbar → wie Besucher behandeln (nie mehr Rechte)
        return None


async def _deny(send, rid: str) -> None:
    body = b'{"error":{"code":"nicht_angemeldet","message":"Anmeldung erforderlich","details":null}}'
    await send({"type": "http.response.start", "status": 401, "headers": [
        (b"content-type", b"application/json"), (b"content-length", str(len(body)).encode()),
        (b"x-request-id", rid.encode()), (b"cache-control", b"no-store"), (b"x-content-type-options", b"nosniff"),
        (b"x-robots-tag", b"noindex, nofollow, noarchive")]})
    await send({"type": "http.response.body", "body": body})


def install(app: FastAPI) -> None:
    app.add_middleware(SecurityMiddleware, secure=get_settings().cookie_secure)
