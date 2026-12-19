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
    st = get_settings()
    return {"name": st.APP_NAME, "version": app_version(), "demo_mode": bool(st.DEMO_MODE),
            "require_2fa_setup": require_setup}
