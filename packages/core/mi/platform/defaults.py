"""Standardwerte des Bereichs Plattform (registriert im Settings-Store)."""
from __future__ import annotations

from .. import settings_store

LEGAL_DEFAULTS = {
    # Vom Betreiber auszufüllen – es werden keine Angaben erfunden.
    "operator_name": "",
    "address": "",
    "email": "",
    "phone": "",
    "responsible": "",
    "note": "",
}

if "legal" not in settings_store.DEFAULTS:
    settings_store.register_defaults("legal", LEGAL_DEFAULTS)
