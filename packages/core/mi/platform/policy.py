"""Sicherheitsrichtlinien der Plattform (Kap. 18)."""
from __future__ import annotations

import os
from datetime import timedelta
from importlib import metadata

from ..config import get_settings

MAX_FAILED_BEFORE_LOCK = 5
BASE_LOCK = timedelta(minutes=1)
MAX_LOCK = timedelta(hours=24)
PENDING_MFA_MINUTES = 5

# Pfade, die ohne eingerichtete Zwei-Faktor-Anmeldung erreichbar bleiben
TWO_FA_EXEMPT_PREFIXES = ("/v1/auth/", "/v1/me/", "/v1/system/health")
TWO_FA_EXEMPT_EXACT = ("/v1/me",)


PRIVILEGED_ROLES = ("owner", "admin")
ROLE_USER = "user"
ROLES = ("owner", "admin", "user")


def is_privileged_role(role: str | None) -> bool:
    """Eigentümer/Admin: volle Funktionen inkl. Ideen, Rankings, KI und Verwaltung."""
    return role in PRIVILEGED_ROLES


def _env_flag(name: str, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() not in {"0", "false", "no", "off", "nein"}


def private_mode() -> bool:
    """Env PRIVATE_MODE (Standard: an): private Seite, Zugang nur mit Börsenpass. Bei jedem Aufruf gelesen."""
    return _env_flag("PRIVATE_MODE", bool(get_settings().PRIVATE_MODE))


def registration_open() -> bool:
    """Env REGISTRATION_OPEN (Standard: an; im privaten Modus immer zu). Wird bei jedem Aufruf gelesen."""
    if private_mode():
        return False
    return _env_flag("REGISTRATION_OPEN", bool(get_settings().REGISTRATION_OPEN))


def dev_mail_to_log() -> bool:
    """In Entwicklung/Test dürfen Bestätigungslinks ohne SMTP ins Log (nie in Produktion)."""
    return (os.environ.get("APP_ENV") or get_settings().APP_ENV or "").lower() in {"development", "dev", "test"}


def require_2fa() -> bool:
    """2FA-Pflicht (Env REQUIRE_2FA, Standard: an). Wird bei jedem Aufruf gelesen."""
    return os.environ.get("REQUIRE_2FA", "true").strip().lower() not in {"0", "false", "no", "off", "nein"}


def lock_duration(lock_count: int) -> timedelta:
    """Wachsende Sperrdauer: 1, 2, 4, 8 … Minuten, höchstens 24 Stunden."""
    d = BASE_LOCK * (2 ** max(0, lock_count))
    return min(d, MAX_LOCK)


def app_version() -> str:
    try:
        return metadata.version("market-intelligence")
    except metadata.PackageNotFoundError:  # pragma: no cover
        return "dev"


def app_info(require_setup: bool) -> dict:
    from .accounts import registration_status
    from .legal import legal_complete

    st = get_settings()
    reg = registration_status()
    return {"name": st.APP_NAME, "version": app_version(), "demo_mode": bool(st.DEMO_MODE),
            "require_2fa_setup": require_setup, "registration_open": reg["open"],
            "registration_reason": reg["reason"], "legal_complete": legal_complete(),
            "private": private_mode()}
