"""Lizenz-Schranke für die öffentliche Anzeige (Sharevane online).

Grundsatz: Werte dürfen Besuchern und registrierten Nutzern nur gezeigt werden, wenn die
Quelle die öffentliche Anzeige erlaubt. Inoffizielle Quellen (z. B. Yahoo, Lizenz
"unofficial") und Tarife für private Nutzung bleiben dem Eigentümer vorbehalten.

* `PUBLIC_DISPLAY_DEFAULT` – Anbieter, deren Bedingungen öffentliche Anzeige mit Quellenangabe
  erlauben. Ergänzbar per Env `PUBLIC_DISPLAY_PROVIDERS` (Komma-Liste, z. B. nach Abschluss
  eines Business-Tarifs: "twelvedata"). Entfernen per Env `PUBLIC_DISPLAY_DENY`.
* Demo-Daten (Lizenz "demo") sind synthetisch und dürfen immer gezeigt werden.
* Eigentümer/Admin sehen alles (private Nutzung).
"""
from __future__ import annotations

import os

PRIVILEGED_ROLES = frozenset({"owner", "admin"})

# Konservativ: nur Behörden-/Zentralbankdaten. Weitere Anbieter erst nach Prüfung der Bedingungen.
PUBLIC_DISPLAY_DEFAULT = frozenset({"ecb", "bundesbank", "sec", "synthetic"})


def _env_set(name: str) -> set[str]:
    raw = os.environ.get(name, "")
    return {p.strip().lower() for p in raw.split(",") if p.strip()}


def public_providers() -> frozenset[str]:
    """Anbieter, deren Daten öffentlich angezeigt werden dürfen (bei jedem Aufruf gelesen)."""
    return frozenset((set(PUBLIC_DISPLAY_DEFAULT) | _env_set("PUBLIC_DISPLAY_PROVIDERS")) - _env_set("PUBLIC_DISPLAY_DENY"))


def is_privileged(role: str | None) -> bool:
    return role in PRIVILEGED_ROLES


def can_view(role: str | None, provider: str | None, license: str | None = None) -> bool:
    """Darf ein Nutzer mit `role` (None = Besucher) einen Wert dieser Quelle sehen?"""
    if is_privileged(role):
        return True
    if license == "demo":
        return True
    if license == "unofficial" or not provider:
        return False
    return provider.lower() in public_providers()
