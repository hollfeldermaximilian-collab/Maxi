"""Anmeldung mit Google und Apple (OpenID Connect, Authorization-Code-Flow).

Ablauf: /konto/anmelden/<anbieter> legt einen einmaligen Anmeldevorgang an (state, nonce, bei Google PKCE),
merkt sich state zusätzlich in einem Cookie und leitet zum Anbieter weiter. Der Rückweg prüft Cookie == state,
löst den Vorgang ein (nur einmal, höchstens 10 Minuten alt), tauscht den Code serverseitig gegen ein ID-Token und
prüft dessen Signatur gegen die öffentlichen Schlüssel des Anbieters (JWKS), Aussteller, Empfänger, Ablauf und nonce.

Apple: Rückweg per form_post (Cross-Site-POST) – deshalb ist das state-Cookie SameSite=None. PKCE wird von Apple
nicht dokumentiert und daher nicht benutzt; state + nonce + geheimes Client-Secret (ES256-JWT) schützen den Ablauf.
"""
from __future__ import annotations

import hmac
import json
import threading
import time
import urllib.parse

import jwt
import requests
from fastapi import APIRouter, Request
from fastapi.responses import RedirectResponse
from starlette.concurrency import run_in_threadpool

from . import accounts, crypto, db
from .config import settings
from .security import ApiError, client_ip, cookie_name, create_session, host_of, origin_of, rate_ok, set_session_cookie

router = APIRouter()

FLOW_TTL_S = 600
STATE_COOKIE = "anmeldung"

PROVIDERS = {
    "google": {
        "authorize": "https://accounts.google.com/o/oauth2/v2/auth",
        "token": "https://oauth2.googleapis.com/token",
        "jwks": "https://www.googleapis.com/oauth2/v3/certs",
        "issuers": ("https://accounts.google.com", "accounts.google.com"),
        "algs": ["RS256"],
    },
    "apple": {
        "authorize": "https://appleid.apple.com/auth/authorize",
        "token": "https://appleid.apple.com/auth/token",
        "jwks": "https://appleid.apple.com/auth/keys",
        "issuers": ("https://appleid.apple.com",),
        "algs": ["RS256"],
    },
}


# ------------------------------------------------------------------ HTTP (in Tests ersetzbar)
def http_post_form(url: str, data: dict) -> dict:
    r = requests.post(url, data=data, headers={"Accept": "application/json"}, timeout=15)
    try:
        body = r.json()
    except ValueError:
        body = {}
    if r.status_code != 200:
        raise ApiError(502, "anbieter", "Der Anmeldedienst hat die Anmeldung abgelehnt.", detail=str(body.get("error", r.status_code)))
    return body


def http_get_json(url: str) -> dict:
    r = requests.get(url, headers={"Accept": "application/json"}, timeout=15)
    r.raise_for_status()
    return r.json()


# ------------------------------------------------------------------ JWKS mit Zwischenspeicher
_jwks: dict[str, tuple[float, dict]] = {}
_jwks_lock = threading.Lock()


def _signing_key(provider: str, token: str):
    url = PROVIDERS[provider]["jwks"]
    try:
        kid = jwt.get_unverified_header(token).get("kid")
    except jwt.PyJWTError as e:
        raise ApiError(400, "token", "Ungültige Antwort des Anmeldedienstes.") from e
    for force in (False, True):
        with _jwks_lock:
            cached = _jwks.get(url)
            fresh = cached and time.time() - cached[0] < 3600
            # Unbekannte Schlüssel-ID: höchstens alle 60 s neu laden (Schlüsselwechsel beim Anbieter)
            if not fresh or (force and time.time() - cached[0] > 60):
                try:
                    _jwks[url] = (time.time(), http_get_json(url))
                except (requests.RequestException, ValueError) as e:
                    if not cached:
                        raise ApiError(502, "anbieter", "Schlüssel des Anmeldedienstes nicht erreichbar.") from e
            keyset = _jwks[url][1]
        for k in keyset.get("keys", []):
            if k.get("kid") == kid:
                return jwt.PyJWK(k).key
    raise ApiError(400, "token", "Unbekannter Signaturschlüssel des Anmeldedienstes.")


def verify_id_token(provider: str, token: str, client_id: str, nonce: str) -> dict:
    p = PROVIDERS[provider]
    key = _signing_key(provider, token)
    try:
        claims = jwt.decode(token, key, algorithms=p["algs"], audience=client_id, issuer=list(p["issuers"]),
                            options={"require": ["exp", "iat", "iss", "aud", "sub"]}, leeway=60)
    except jwt.PyJWTError as e:
        raise ApiError(400, "token", "Anmeldung konnte nicht bestätigt werden.", detail=type(e).__name__) from e
    if not hmac.compare_digest(str(claims.get("nonce") or ""), nonce):
        raise ApiError(400, "token", "Anmeldung konnte nicht bestätigt werden (nonce).")
    return claims


def _truthy(v) -> bool:
    return v is True or str(v).lower() == "true"


# ------------------------------------------------------------------ Apple Client-Secret
def apple_client_secret() -> str:
    s = settings()
    now = int(time.time())
    return jwt.encode({"iss": s.apple_team_id, "iat": now, "exp": now + 300, "aud": "https://appleid.apple.com",
                       "sub": s.apple_client_id}, s.apple_private_key, algorithm="ES256", headers={"kid": s.apple_key_id})


# ------------------------------------------------------------------ Hilfen
def _redirect_uri(request: Request, provider: str) -> str:
    return f"{origin_of(request)}/konto/anmelden/{provider}/zurueck"


def _done(ok: bool, code: str = "") -> RedirectResponse:
    # Zurück in die App; die App liest den Hinweis aus dem Fragment und fragt /konto/status ab
    target = "/#konto=angemeldet" if ok else f"/#konto=fehler-{urllib.parse.quote(code or 'unbekannt')}"
    return RedirectResponse(target, status_code=303, headers={"Cache-Control": "no-store"})


def _state_cookie_kwargs() -> dict:
    return dict(path="/", secure=settings().cookie_secure, httponly=True,
                samesite="none" if settings().cookie_secure else "lax")


def _enabled(provider: str) -> bool:
    s = settings()
    return s.configured and (s.google if provider == "google" else s.apple)


# ------------------------------------------------------------------ Start
@router.get("/konto/anmelden/{provider}")
def start(provider: str, request: Request):
    if provider not in PROVIDERS:
        raise ApiError(404, "unbekannt", "Unbekannter Anmeldeweg.")
    if not _enabled(provider):
        raise ApiError(503, "unavailable", "Diese Anmeldung ist auf diesem Server nicht eingerichtet.")
    host = host_of(request)
    with db.conn() as c:
        if not rate_ok(c, f"login-ip:{client_ip(request)}", 30, 3600):
            raise ApiError(429, "rate_limited", "Zu viele Anmeldeversuche. Bitte später erneut versuchen.")
        c.execute("DELETE FROM login_flows WHERE created_at < now() - interval '1 hour'")
        state, nonce = crypto.token(24), crypto.token(24)
        verifier, challenge = crypto.pkce_pair()
        c.execute("INSERT INTO login_flows(state_hash, provider, verifier, nonce, host) VALUES (%s, %s, %s, %s, %s)",
                  (crypto.digest("anmeldung", state), provider, verifier, nonce, host))
    s = settings()
    p = PROVIDERS[provider]
    if provider == "google":
        params = {"client_id": s.google_client_id, "redirect_uri": _redirect_uri(request, provider), "response_type": "code",
                  "scope": "openid email profile", "state": state, "nonce": nonce, "code_challenge": challenge,
                  "code_challenge_method": "S256", "prompt": "select_account"}
    else:
        params = {"client_id": s.apple_client_id, "redirect_uri": _redirect_uri(request, provider), "response_type": "code",
                  "response_mode": "form_post", "scope": "name email", "state": state, "nonce": nonce}
    resp = RedirectResponse(f"{p['authorize']}?{urllib.parse.urlencode(params)}", status_code=302,
                            headers={"Cache-Control": "no-store"})
    resp.set_cookie(cookie_name(STATE_COOKIE), state, max_age=FLOW_TTL_S, **_state_cookie_kwargs())
    return resp


# ------------------------------------------------------------------ Rückweg
def _finish(request: Request, provider: str, code: str | None, state: str | None, error: str | None,
            apple_user: str | None = None) -> RedirectResponse:
    cookie_state = request.cookies.get(cookie_name(STATE_COOKIE)) or ""

    def fail(reason: str) -> RedirectResponse:
        r = _done(False, reason)
        r.delete_cookie(cookie_name(STATE_COOKIE), **_state_cookie_kwargs())
        return r

    if error:
        return fail("abgebrochen" if error in ("access_denied", "user_cancelled_authorize") else "anbieter")
    if not code or not state or not cookie_state or not hmac.compare_digest(cookie_state, state):
        return fail("sitzung")
    if not _enabled(provider):
        return fail("nicht-eingerichtet")
    with db.conn() as c:
        flow = c.execute("""DELETE FROM login_flows WHERE state_hash = %s AND provider = %s
                            RETURNING verifier, nonce, host, created_at > now() - make_interval(secs => %s) AS fresh""",
                         (crypto.digest("anmeldung", state), provider, FLOW_TTL_S)).fetchone()
    if not flow or not flow["fresh"]:
        return fail("abgelaufen")
    if flow["host"] != host_of(request):
        return fail("sitzung")
    s = settings()
    try:
        if provider == "google":
            tok = http_post_form(PROVIDERS["google"]["token"], {
                "grant_type": "authorization_code", "code": code, "client_id": s.google_client_id,
                "client_secret": s.google_client_secret, "redirect_uri": _redirect_uri(request, provider),
                "code_verifier": flow["verifier"]})
            client_id = s.google_client_id
        else:
            tok = http_post_form(PROVIDERS["apple"]["token"], {
                "grant_type": "authorization_code", "code": code, "client_id": s.apple_client_id,
                "client_secret": apple_client_secret(), "redirect_uri": _redirect_uri(request, provider)})
            client_id = s.apple_client_id
        id_token = tok.get("id_token")
        if not id_token:
            return fail("anbieter")
        claims = verify_id_token(provider, id_token, client_id, flow["nonce"])
    except ApiError as e:
        return fail(e.code)
    except requests.RequestException:
        return fail("anbieter")

    name = claims.get("name")
    if provider == "apple" and apple_user:
        # Apple schickt den Namen nur beim allerersten Mal als Formularfeld "user"
        try:
            n = json.loads(apple_user).get("name") or {}
            name = " ".join(x for x in (n.get("firstName"), n.get("lastName")) if x) or None
        except (ValueError, AttributeError):
            name = None
    with db.conn() as c:
        uid = accounts.user_for_identity(c, provider, str(claims["sub"]), claims.get("email"),
                                         _truthy(claims.get("email_verified")), name)
        raw = create_session(c, uid, request.headers.get("user-agent", ""))
    resp = _done(True)
    resp.delete_cookie(cookie_name(STATE_COOKIE), **_state_cookie_kwargs())
    set_session_cookie(resp, raw)
    return resp


@router.get("/konto/anmelden/google/zurueck")
def google_back(request: Request, code: str | None = None, state: str | None = None, error: str | None = None):
    return _finish(request, "google", code, state, error)


@router.post("/konto/anmelden/apple/zurueck")
async def apple_back(request: Request):
    # Kein CSRF-Header möglich (Apple sendet das Formular); geschützt über state-Cookie + einmaligen Vorgang.
    # Apple sendet application/x-www-form-urlencoded – ohne Zusatzbibliothek auslesen, Größe begrenzt.
    body = await request.body()
    if len(body) > 64 * 1024:
        raise ApiError(413, "zu_gross", "Anfrage zu groß.")
    form = urllib.parse.parse_qs(body.decode("utf-8", "replace"), keep_blank_values=False)
    get = lambda k: (form.get(k) or [None])[0]  # noqa: E731
    return await run_in_threadpool(_finish, request, "apple", get("code"), get("state"), get("error"), get("user"))
