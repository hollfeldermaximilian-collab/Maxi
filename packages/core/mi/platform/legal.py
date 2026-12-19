"""Anbieterkennzeichnung (Impressum) – Angaben kommen ausschließlich vom Betreiber.

Quelle je Feld: Einstellung "legal" (Oberfläche, Vorrang) sonst Umgebungsvariable:

    operator_name ← IMPRESSUM_NAME          address ← IMPRESSUM_ANSCHRIFT
    email         ← IMPRESSUM_EMAIL         phone   ← IMPRESSUM_TELEFON
    responsible   ← IMPRESSUM_VERANTWORTLICH

Es werden keine Angaben erfunden. Fehlen Pflichtangaben, meldet `legal_complete()` False:
Die Oberfläche zeigt Admins eine Warnung, der API-Start protokolliert in Produktion einen Fehler.
"""
from __future__ import annotations

import logging
import os

from .. import settings_store
from ..config import get_settings
from . import defaults as _defaults  # noqa: F401  (registriert "legal")

log = logging.getLogger("mi.platform.legal")

ENV_MAP = {
    "operator_name": "IMPRESSUM_NAME",
    "address": "IMPRESSUM_ANSCHRIFT",
    "email": "IMPRESSUM_EMAIL",
    "phone": "IMPRESSUM_TELEFON",
    "responsible": "IMPRESSUM_VERANTWORTLICH",
}
# § 5 DDG: Name, ladungsfähige Anschrift, E-Mail (schnelle elektronische Kontaktaufnahme)
REQUIRED = ("operator_name", "address", "email")
LABELS = {"operator_name": "Name des Anbieters", "address": "Ladungsfähige Anschrift", "email": "E-Mail-Adresse",
          "phone": "Telefon", "responsible": "Verantwortlich nach § 18 Abs. 2 MStV"}


def _env(name: str) -> str:
    val = os.environ.get(name)
    if val is None:
        val = getattr(get_settings(), name, None)
    return (val or "").strip()


def operator() -> dict:
    """Angaben für das Impressum (Einstellung vor Umgebung), immer als Text."""
    stored = settings_store.get("legal") or {}
    out = {}
    for key in _defaults.LEGAL_DEFAULTS:
        v = str(stored.get(key) or "").strip()
        if not v and key in ENV_MAP:
            v = _env(ENV_MAP[key])
        out[key] = v
    return out


def missing() -> list[str]:
    data = operator()
    return [k for k in REQUIRED if not data.get(k)]


def legal_complete() -> bool:
    try:
        return not missing()
    except Exception:  # pragma: no cover - Einstellungen nicht lesbar (z. B. ohne Datenbank)
        return False


def startup_check() -> list[str]:
    """Beim API-Start: fehlende Pflichtangaben protokollieren (Produktion: Fehler, sonst Hinweis)."""
    try:
        miss = missing()
    except Exception:  # pragma: no cover
        return []
    if miss:
        labels = ", ".join(LABELS[k] for k in miss)
        if (get_settings().APP_ENV or "").lower() == "production":
            log.error("Impressum unvollständig (%s) – vor der Veröffentlichung IMPRESSUM_* setzen "
                      "oder in Einstellungen › Rechtliches eintragen", labels)
        else:
            log.info("Impressum unvollständig (%s)", labels)
    return miss
