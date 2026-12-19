"""Gemeinsame FastAPI-Abhängigkeiten (Vertrag, Kap. 18).

    from mi_api.deps import get_db, current_user, require_admin, require_owner, rate_limit

* `current_user` schützt JEDE Route außer /v1/auth/login, /v1/auth/totp, /v1/system/health.
  Es prüft Sitzungscookie (HttpOnly), Ablauf/Leerlauf, abgeschlossene 2FA und bei
  zustandsändernden Methoden (POST/PUT/PATCH/DELETE) das CSRF-Token
  (Header X-CSRF-Token == Sitzungs-csrf_token, Double-Submit über Cookie mi_csrf).
* Router binden Schutz global ein: `router = APIRouter(dependencies=[Depends(current_user)])`.
* 2FA-Pflicht (Env REQUIRE_2FA, Standard an) gilt nur für Eigentümer/Admin: Solange kein TOTP
  eingerichtet ist, lehnt `current_user` alle Pfade außer /v1/auth/*, /v1/me* und
  /v1/system/health mit `zweiter_faktor_einrichten` ab. Für registrierte Nutzer ist 2FA optional.
* Öffentliche Leserouten nutzen `optional_user` (Besucher = None). Persönliche Daten speichern
  erfordert `require_verified` (angemeldet + E-Mail bestätigt). Eigentümerbereiche (Ideen, Top 10,
  Rankings, KI, Berichte, Admin) verlangen `require_admin`/`require_owner`.
"""
from __future__ import annotations

import hmac
import threading
import time
from collections import defaultdict
from collections.abc import Callable

from fastapi import Depends, Request
from mi.db import get_db  # noqa: F401  (re-export)
from mi.models import User
from mi.platform.access_codes import is_guest, session_allowed
from mi.platform.policy import (
    TWO_FA_EXEMPT_EXACT,
    TWO_FA_EXEMPT_PREFIXES,
    is_privileged_role,
    private_mode,
    require_2fa,
)
from mi.platform.security import CSRF_HEADER, SESSION_COOKIE, resolve_session
from sqlalchemy.orm import Session

from .errors import ApiError

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def client_ip(request: Request) -> str | None:
    # Hinter dem Reverse Proxy (Caddy) setzt dieser X-Forwarded-For; nur erster Eintrag zählt.
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()[:64]
    return request.client.host if request.client else None


def current_session(request: Request, db: Session = Depends(get_db)):
    token = request.cookies.get(SESSION_COOKIE)
    sess = resolve_session(db, token)
    if sess is None:
        raise ApiError(401, "nicht_angemeldet", "Anmeldung erforderlich")
    if not sess.mfa_passed:
        raise ApiError(401, "zweiter_faktor", "Zweiter Faktor erforderlich")
    if request.method not in SAFE_METHODS:
        sent = request.headers.get(CSRF_HEADER, "")
        if not sent or not hmac.compare_digest(sent, sess.csrf_token):
            raise ApiError(403, "csrf", "CSRF-Prüfung fehlgeschlagen")
    db.commit()  # last_seen/idle-Verlängerung sichern
    return sess


def current_user(request: Request, sess=Depends(current_session), db: Session = Depends(get_db)) -> User:
    user = db.get(User, sess.user_id)
    if user is None or not session_allowed(db, user):
        raise ApiError(401, "nicht_angemeldet", "Anmeldung erforderlich")
    path = request.url.path
    exempt = path in TWO_FA_EXEMPT_EXACT or path.startswith(TWO_FA_EXEMPT_PREFIXES)
    if require_2fa() and is_privileged_role(user.role) and not user.totp_enabled and not exempt:
        raise ApiError(403, "zweiter_faktor_einrichten",
                       "Bitte zuerst die Zwei-Faktor-Anmeldung einrichten (Einstellungen › Sicherheit)")
    request.state.user_id = user.id
    request.state.session_id = sess.id
    return user


def optional_user(request: Request, db: Session = Depends(get_db)) -> User | None:
    """Für öffentlich lesbare Routen: angemeldeter Nutzer oder None (Besucher ohne Konto).

    Wirft nie 401. Eine Sitzung zählt nur mit abgeschlossenem zweiten Faktor. Nur für
    lesende Methoden gedacht – zustandsändernde Routen verlangen weiterhin `current_user`
    (inkl. CSRF-Prüfung).
    """
    sess = resolve_session(db, request.cookies.get(SESSION_COOKIE))
    if sess is None or not sess.mfa_passed:
        return None
    user = db.get(User, sess.user_id)
    if user is None or not session_allowed(db, user):
        return None
    db.commit()  # last_seen/idle-Verlängerung sichern
    request.state.user_id = user.id
    request.state.session_id = sess.id
    return user


def optional_user_csrf(request: Request, db: Session = Depends(get_db)) -> User | None:
    """Für öffentliche, nicht speichernde POST-Berechnungen (Screener, DCF-Rechner): Besucher
    ohne Sitzung dürfen rechnen; bei vorhandener Sitzung wird das CSRF-Token geprüft, damit
    keine fremde Seite im Namen eines angemeldeten Kontos anfragt."""
    sess = resolve_session(db, request.cookies.get(SESSION_COOKIE))
    if sess is None or not sess.mfa_passed:
        return None
    if request.method not in SAFE_METHODS:
        sent = request.headers.get(CSRF_HEADER, "")
        if not sent or not hmac.compare_digest(sent, sess.csrf_token):
            raise ApiError(403, "csrf", "CSRF-Prüfung fehlgeschlagen")
    user = db.get(User, sess.user_id)
    if user is None or not session_allowed(db, user):
        return None
    db.commit()
    request.state.user_id = user.id
    request.state.session_id = sess.id
    return user


def require_verified(user: User = Depends(current_user), db: Session = Depends(get_db)) -> User:
    """Persönliche Daten speichern: angemeldet UND E-Mail-Adresse bestätigt (Gäste der privaten Seite
    haben keine E-Mail-Adresse – sie hat der Inhaber per Börsenpass eingeladen)."""
    if is_privileged_role(user.role) or (private_mode() and is_guest(db, user)):
        return user
    if user.email_verified_at is None:
        raise ApiError(403, "email_unbestaetigt",
                       "Bitte zuerst die E-Mail-Adresse bestätigen (Link in der Willkommens-E-Mail)")
    return user


def require_verified_writes(request: Request, user: User = Depends(current_user),
                            db: Session = Depends(get_db)) -> User:
    """Router-Abhängigkeit für persönliche Bereiche: Lesen mit jeder Sitzung, Speichern
    (POST/PUT/PATCH/DELETE) nur mit bestätigter E-Mail-Adresse."""
    if request.method not in SAFE_METHODS:
        return require_verified(user, db)
    return user


def require_role(*roles: str) -> Callable[[User], User]:
    def dep(user: User = Depends(current_user)) -> User:
        if user.role not in roles:
            raise ApiError(403, "verboten", "Keine Berechtigung")
        return user

    return dep


require_owner = require_role("owner")
require_admin = require_role("owner", "admin")


class _Limiter:
    def __init__(self) -> None:
        self._hits: dict[str, list[float]] = defaultdict(list)
        self._lock = threading.Lock()

    def hit(self, key: str, limit: int, window: float) -> bool:
        now = time.monotonic()
        with self._lock:
            arr = [t for t in self._hits[key] if now - t < window]
            allowed = len(arr) < limit
            if allowed:
                arr.append(now)
            self._hits[key] = arr
            return allowed

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


limiter = _Limiter()


def rate_limit(name: str, limit: int, window_seconds: float = 60.0):
    """Abhängigkeit: begrenzt Anfragen je IP und Name (z. B. Login 10/min)."""

    def dep(request: Request) -> None:
        key = f"{name}:{client_ip(request)}"
        if not limiter.hit(key, limit, window_seconds):
            raise ApiError(429, "zu_viele_anfragen", "Zu viele Anfragen – bitte kurz warten")

    return dep
