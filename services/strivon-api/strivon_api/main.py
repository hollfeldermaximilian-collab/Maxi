"""STRIVON-Konten: FastAPI-Dienst hinter Caddy unter /konto/* (siehe docs/STRIVON.md)."""
from __future__ import annotations

import contextlib
import datetime as dt
import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import (accounts, appstore, billing, community, crypto, data, db, email_login, health, integrations, ki, oidc,
               passwort, produkt, push)
from .config import settings
from .security import (NATIVE_ORIGINS, ApiError, check_csrf, clear_session_cookie, current_user, host_of, is_moderator,
                       require_user, session_raw)

log = logging.getLogger("strivon")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


@contextlib.asynccontextmanager
async def lifespan(app: FastAPI):
    scheduler = None
    s = settings()
    if s.configured:
        try:
            db.migrate()
            billing.startup()  # Start-Codes (nur Hashes) idempotent übernehmen
            if s.push_enabled:
                push.vapid()
            if s.scheduler and s.push_enabled:
                scheduler = push.Scheduler()
                scheduler.start()
            if s.scheduler:
                integrations.start_background()  # verbundene Apps alle 6 h abrufen (nur wenn welche eingerichtet sind)
        except Exception:  # noqa: BLE001 – Dienst startet trotzdem, /konto/gesund meldet den Fehler
            log.exception("Start der Datenbank fehlgeschlagen")
    else:
        log.warning("STRIVON-Konten nicht eingerichtet (STRIVON_DATABASE_URL/STRIVON_DATA_SECRET fehlen)")
    yield
    if scheduler:
        scheduler.stop()
    integrations.stop_background()
    db.close()


app = FastAPI(title="STRIVON-Konten", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)


@app.exception_handler(ApiError)
async def api_error(_: Request, e: ApiError):
    return e.response()


@app.exception_handler(RequestValidationError)
async def validation_error(_: Request, e: RequestValidationError):
    return ApiError(400, "eingabe", "Ungültige Eingabe.").response()


@app.exception_handler(StarletteHTTPException)
async def http_error(_: Request, e: StarletteHTTPException):
    code = {404: "nicht_gefunden", 405: "methode"}.get(e.status_code, "fehler")
    return ApiError(e.status_code, code, "Nicht gefunden." if e.status_code == 404 else "Anfrage nicht möglich.").response()


@app.exception_handler(Exception)
async def unexpected(_: Request, e: Exception):
    log.exception("Unerwarteter Fehler")
    return ApiError(500, "server", "Interner Fehler. Bitte später erneut versuchen.").response()


CORS_METHODS = "GET, POST, PUT, DELETE"
CORS_HEADERS = "authorization, content-type, x-strivon, x-strivon-client"


def _cors(resp, origin: str) -> None:
    """Nur für die iOS-App (feste Origin, keine Cookies): Antworten dürfen von dort gelesen werden."""
    resp.headers["Access-Control-Allow-Origin"] = origin
    resp.headers["Access-Control-Expose-Headers"] = "Content-Disposition"
    vary = resp.headers.get("Vary")
    resp.headers["Vary"] = f"{vary}, Origin" if vary and "origin" not in vary.lower() else (vary or "Origin")


@app.middleware("http")
async def guard(request: Request, call_next):
    path = request.url.path
    origin = request.headers.get("origin")
    native = origin in NATIVE_ORIGINS
    if native and request.method == "OPTIONS" and request.headers.get("access-control-request-method"):
        # CORS-Vorabprüfung der App: ohne Host-/Konfig-Prüfung beantworten (die eigentliche Anfrage wird geprüft)
        pre = Response(status_code=204, headers={"Access-Control-Allow-Methods": CORS_METHODS,
                                                 "Access-Control-Allow-Headers": CORS_HEADERS,
                                                 "Access-Control-Max-Age": "600", "Cache-Control": "no-store"})
        _cors(pre, origin)
        pre.headers["X-Content-Type-Options"] = "nosniff"
        pre.headers["Cross-Origin-Resource-Policy"] = "cross-origin"
        return pre
    if path != "/konto/gesund":
        try:
            host_of(request)
            if path != "/konto/status" and not settings().configured:
                raise ApiError(503, "unavailable", "Konten sind auf diesem Server noch nicht eingerichtet.")
        except ApiError as e:
            resp = e.response()
        else:
            resp = await call_next(request)
    else:
        resp = await call_next(request)
    resp.headers.setdefault("Cache-Control", "no-store")
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["Referrer-Policy"] = "same-origin"
    resp.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
    resp.headers["Cross-Origin-Resource-Policy"] = "cross-origin" if native else "same-origin"
    if native:
        _cors(resp, origin)
    return resp


# ------------------------------------------------------------------ Status, Gesundheit
@app.get("/konto/gesund")
def gesund():
    s = settings()
    if not s.configured:
        return {"ok": True, "konten": False}
    try:
        with db.conn() as c:
            c.execute("SELECT 1 FROM users LIMIT 1")
    except Exception:  # noqa: BLE001
        return JSONResponse({"ok": False, "konten": True, "datenbank": False}, status_code=503)
    return {"ok": True, "konten": True, "datenbank": True}


@app.get("/konto/status")
def status(request: Request):
    s = settings()
    user = abo = None
    if s.configured:
        try:
            u = current_user(request)
        except Exception:  # noqa: BLE001
            log.exception("Status: Datenbank nicht erreichbar")
            return JSONResponse({"verfuegbar": False, "providers": {"google": False, "apple": False, "email": False,
                                                                     "passwort": False},
                                 "passwort_reset": False, "ki": False, "push": {"vapid_public_key": None}, "community": False,
                                 "health_import": False, "user": None, "abo": None,
                                 "ios": {"bundle_id": s.ios_bundle_id, "apple_anmeldung": False, "iap": False},
                                 "bezahlung": {**billing.bezahlung(), "verfuegbar": False}, "fehler": "datenbank"})
        if u:
            with db.conn() as c:
                user = {"id": u["id"], "email": u["email"], "name": u["name"],
                        "anbieter": accounts.providers_of(c, u["id"]), "moderator": is_moderator(u)}
                abo = billing.state(c, u["id"])
    return {
        "verfuegbar": s.configured,
        "providers": {"google": s.configured and s.google, "apple": s.configured and s.apple, "email": s.configured and s.email,
                      "passwort": s.configured},  # E-Mail + Passwort braucht keine Einrichtung
        "passwort_reset": s.configured and s.smtp,  # „Passwort vergessen“ nur mit Postfach
        "ki": s.configured and s.ki,
        "push": {"vapid_public_key": push.public_key(), "apns": s.configured and s.push_enabled and s.apns},
        "community": s.configured and s.community_enabled,
        "health_import": s.configured and s.health_import_enabled,
        "verbindungen": integrations.configured() if s.configured else [],  # vom Betreiber eingerichtete Apps
        # Fertiger Kurzbefehl für Apple Health (iCloud-Link), sonst zeigt die App die Bauanleitung
        "health_kurzbefehl_url": (s.health_shortcut_url or None) if s.configured and s.health_import_enabled else None,
        "user": user,
        "abo": abo,  # STRIVON Premium der angemeldeten Person (premium, plan, bis, quelle)
        "bezahlung": billing.bezahlung(),  # verfuegbar = Verkauf an UND Stripe eingerichtet (Beta: aus)
        # iOS-App: Bundle-ID, „Mit Apple anmelden“ in der App, Käufe über Apple (StoreKit 2) prüfbar
        "ios": {"bundle_id": s.ios_bundle_id, "apple_anmeldung": s.configured and bool(s.ios_bundle_id),
                "iap": s.configured and s.apple_iap},
    }


# ------------------------------------------------------------------ Konto
class LogoutIn(BaseModel):
    ueberall: bool = False


class DeleteIn(BaseModel):
    bestaetigt: bool = False


@app.post("/konto/abmelden")
def abmelden(request: Request, body: LogoutIn | None = None):
    check_csrf(request)
    raw = session_raw(request)
    user = current_user(request)
    with db.conn() as c:
        if user and body and body.ueberall:
            c.execute("DELETE FROM sessions WHERE user_id = %s", (user["id"],))
        elif raw:
            c.execute("DELETE FROM sessions WHERE token_hash = %s", (crypto.digest("sitzung", raw),))
    resp = JSONResponse({"ok": True})
    clear_session_cookie(resp)
    return resp


@app.delete("/konto")
def konto_loeschen(request: Request, body: DeleteIn):
    check_csrf(request)
    user = require_user(request)
    if not body.bestaetigt:
        raise ApiError(400, "bestaetigung", "Bitte das Löschen bestätigen.")
    with db.conn() as c:
        billing.forget(c, user["id"])  # laufendes Stripe-Abo beenden, Berechtigungen entfernen
        accounts.delete_user(c, user["id"])
    resp = JSONResponse({"ok": True})
    clear_session_cookie(resp)
    return resp


@app.get("/konto/export")
def export(request: Request):
    """Alle über diese Person gespeicherten Daten als JSON (Art. 15/20 DSGVO)."""
    user = require_user(request)
    with db.conn() as c:
        c.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        u = c.execute("SELECT id, email, email_verified, name, created_at, last_login_at FROM users WHERE id = %s",
                      (user["id"],)).fetchone()
        privat = {coll: data.all_docs(c, user["id"], coll) for coll in data.COLLS}
        gemeinsam = {}
        for r in c.execute("SELECT coll, body FROM shared WHERE owner_id = %s", (user["id"],)).fetchall():
            gemeinsam[r["coll"]] = crypto.decrypt_json(r["body"], f"gemeinsam|{r['coll']}|{user['id']}")
        ids = c.execute("SELECT provider, email, created_at FROM identities WHERE user_id = %s", (user["id"],)).fetchall()
        sess = c.execute("SELECT created_at, last_seen_at, expires_at, agent FROM sessions WHERE user_id = %s",
                         (user["id"],)).fetchall()
        subs = c.execute("SELECT art, uhrzeit, zeitzone, aktiv, coach, last_sent, created_at FROM push_subs WHERE user_id = %s",
                         (user["id"],)).fetchall()
        tok = c.execute("SELECT created_at, last_used_at FROM health_tokens WHERE user_id = %s", (user["id"],)).fetchone()
        usage = c.execute("SELECT day, requests, input_tokens, output_tokens, searches FROM ki_usage WHERE user_id = %s ORDER BY day",
                          (user["id"],)).fetchall()
        verbindungen = integrations.export_rows(c, user["id"])
        premium = billing.export(c, user["id"])

    def plain(rows):
        return [{k: (v.isoformat() if isinstance(v, (dt.date, dt.datetime)) else v) for k, v in r.items()} for r in rows]
    payload = {"format": "strivon-export-v1", "erstellt": dt.datetime.now(dt.UTC).isoformat(),
               "konto": plain([u])[0], "anmeldewege": plain(ids), "sitzungen": plain(sess), "push": plain(subs),
               "health_token": plain([tok])[0] if tok else None, "ki_nutzung": plain(usage), "verbindungen": verbindungen,
               "premium": premium,
               "daten": privat, "gemeinsam": gemeinsam}
    name = f"strivon-export-{dt.date.today().isoformat()}.json"
    return JSONResponse(payload, headers={"Content-Disposition": f'attachment; filename="{name}"'})


for r in (oidc.router, email_login.router, passwort.router, data.router, community.router, ki.router, push.router, health.router,
          produkt.router, integrations.router, billing.router, appstore.router):
    app.include_router(r)
