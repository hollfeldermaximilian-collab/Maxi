"""Lizenz-Schranke für die öffentliche Anzeige (malinpaulainvestieren online).

Grundsatz: Werte dürfen Besuchern und registrierten Nutzern nur gezeigt werden, wenn die
Quelle die öffentliche Anzeige erlaubt. Inoffizielle Quellen (z. B. Yahoo, Lizenz
"unofficial") und Tarife für private Nutzung bleiben dem Eigentümer vorbehalten.

* `PUBLIC_DISPLAY_DEFAULT` – Anbieter, deren Bedingungen öffentliche Anzeige mit Quellenangabe
  erlauben (Begründung je Anbieter in docs/KONTEN.md, Abschnitt „Lizenz-Schranke“). Ergänzbar per
  Env `PUBLIC_DISPLAY_PROVIDERS` (Komma-Liste, z. B. nach Abschluss eines Business-Tarifs:
  "twelvedata"). Entfernen per Env `PUBLIC_DISPLAY_DENY`.
* Demo-Daten (Lizenz "demo") sind synthetisch und dürfen immer gezeigt werden.
* Eigentümer/Admin sehen alles (private Nutzung). Ohne Anfragekontext (Worker, CLI, Tests der
  Fachlogik) gilt die Rolle "system" – Berechnungen sehen alle Daten; nur die Auslieferung an
  Besucher/Nutzer wird beschränkt.

Die Rolle der laufenden Anfrage setzt die Sicherheits-Middleware der API (`viewer_context`).
Lesefunktionen in `mi.data.read` fragen sie über `viewer_can()` ab.
"""
from __future__ import annotations

import os
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar

PRIVILEGED_ROLES = frozenset({"owner", "admin", "system"})
VISITOR = "besucher"
SYSTEM = "system"
# Privater Modus: eingeladener Gast (Börsenpass). Sieht – wie der Inhaber bei privater Nutzung – alle
# Daten, hat aber KEINE Eigentümerfunktionen (Ideen, Rankings, KI, Verwaltung bleiben `viewer_privileged`).
MEMBER = "mitglied"

# Status für Werte, die der Betrachter mangels Lizenz nicht sehen darf (Vertrag mit dem Frontend)
STATUS = "nicht_lizenziert"
LABEL = "Nur mit lizenzierter Datenquelle verfügbar"

# Nur Quellen, deren Bedingungen öffentliche Anzeige mit Quellenangabe erlauben: EZB, Bundesbank, SEC EDGAR
# (gemeinfreie US-Behördendaten), CoinGecko (kostenloser Zugang: Anzeige NUR mit sichtbarer Angabe „Data provided
# by CoinGecko“ samt Link; gilt für eine nicht-kommerzielle Seite – wer mit der Seite Geld verdient, braucht einen
# CoinGecko-Bezahltarif oder sperrt sie mit PUBLIC_DISPLAY_DENY=coingecko) sowie synthetische Demo-Daten.
# FRED ist NICHT pauschal enthalten (Urheberrechte Dritter je Reihe) – gemeinfreie Reihen werden je Reihe
# freigegeben (`macro_viewable`) bzw. als Lizenz PUBLIC_DOMAIN gespeichert.
PUBLIC_DISPLAY_DEFAULT = frozenset({"ecb", "bundesbank", "sec", "coingecko", "synthetic"})
# Lizenzwert für Werte, die selbst gemeinfrei sind (z. B. US-Renditen der Fed, H.15) – unabhängig vom Verteiler
PUBLIC_DOMAIN = "public_domain"

ATTRIBUTION = {
    "ecb": "Quelle: Europäische Zentralbank (EZB), ECB Data Portal",
    "bundesbank": "Quelle: Deutsche Bundesbank",
    "sec": "Quelle: U.S. Securities and Exchange Commission (SEC EDGAR)",
    "synthetic": "Synthetische Demo-Daten",
    "fred": "Quelle: FRED®, Federal Reserve Bank of St. Louis (Originalquelle je Reihe)",
    "coingecko": "Data provided by CoinGecko (coingecko.com)",
}

_viewer_role: ContextVar[str] = ContextVar("mi_viewer_role", default=SYSTEM)


def _env_set(name: str) -> set[str]:
    raw = os.environ.get(name, "")
    return {p.strip().lower() for p in raw.split(",") if p.strip()}


def public_providers() -> frozenset[str]:
    """Anbieter, deren Daten öffentlich angezeigt werden dürfen (bei jedem Aufruf gelesen)."""
    return frozenset((set(PUBLIC_DISPLAY_DEFAULT) | _env_set("PUBLIC_DISPLAY_PROVIDERS")) - _env_set("PUBLIC_DISPLAY_DENY"))


def is_privileged(role: str | None) -> bool:
    return role in PRIVILEGED_ROLES


def sees_all_data(role: str | None) -> bool:
    """Alle Werte sehen (privat): Inhaber/Admin/System und eingeladene Gäste der privaten Seite."""
    return is_privileged(role) or role == MEMBER


def data_role(role: str | None, private: bool) -> str | None:
    """Rolle für die Lizenz-Schranke: Im privaten Modus wird jede zugelassene Sitzung ohne
    Verwaltungsrechte zum Gast (MEMBER) – die Seite ist dann nicht öffentlich."""
    if role and private and not is_privileged(role):
        return MEMBER
    return role


def can_view(role: str | None, provider: str | None, license: str | None = None) -> bool:
    """Darf ein Nutzer mit `role` (None/"besucher" = ohne Konto) einen Wert dieser Quelle sehen?"""
    if sees_all_data(role):
        return True
    if license in ("demo", PUBLIC_DOMAIN):
        return True
    if license == "unofficial" or not provider:
        return False
    return provider.lower() in public_providers()


# --------------------------------------------------------------------------- Anfragekontext
def viewer_role() -> str:
    """Rolle der laufenden Anfrage ("owner", "admin", "user", "besucher") bzw. "system" ohne Anfrage."""
    return _viewer_role.get()


def viewer_privileged() -> bool:
    """Eigentümer/Admin (bzw. System): Eigentümerfunktionen wie Scores, Rankings, KI."""
    return is_privileged(viewer_role())


def viewer_sees_all_data() -> bool:
    """Alle Datenwerte ohne Lizenz-Schranke (Inhaber und Gäste der privaten Seite)."""
    return sees_all_data(viewer_role())


def viewer_can(provider: str | None, license: str | None = None) -> bool:
    return can_view(viewer_role(), provider, license)


def set_viewer_role(role: str | None):
    """Setzt die Rolle (None = Besucher) und gibt das Token für `reset_viewer_role` zurück."""
    return _viewer_role.set(role or VISITOR)


def reset_viewer_role(token) -> None:
    _viewer_role.reset(token)


@contextmanager
def viewer_context(role: str | None) -> Iterator[None]:
    """Kontext für Tests/Hilfsfunktionen: `with viewer_context(None): …` liest als Besucher."""
    tok = set_viewer_role(role)
    try:
        yield
    finally:
        reset_viewer_role(tok)


def allowed_providers_filter() -> frozenset[str] | None:
    """None = keine Einschränkung (privilegiert); sonst Menge erlaubter Anbieter (plus Demo-Lizenz)."""
    if viewer_sees_all_data():
        return None
    return public_providers()


def attribution(provider: str | None) -> str | None:
    return ATTRIBUTION.get((provider or "").lower())


# --------------------------------------------------------------------------- Hilfen für Lesefunktionen
def locked_freshness(provider: str | None = None, license: str | None = None) -> dict:
    """Aktualitätsobjekt für gesperrte Werte – keine Zeitangaben, kein Live-Anspruch."""
    return {"provider": provider, "license": license, "event_time": None, "received_at": None,
            "delay_minutes": None, "age_seconds": None, "unofficial": license == "unofficial",
            "status": STATUS, "label": LABEL, "market_state": None}


def redact_quote(q):
    """Gibt den Kurs zurück, wenn der Betrachter ihn sehen darf, sonst einen leeren,
    NICHT an die Sitzung gebundenen Platzhalter (nur instrument_id/provider/license/currency).

    So bleiben Listen vollständig (Instrument sichtbar), Werte aber leer; `quote_view` meldet
    für den Platzhalter den Status "nicht_lizenziert"."""
    if q is None or viewer_can(q.provider, q.license):
        return q
    from ..models import Quote

    ph = Quote(instrument_id=q.instrument_id, provider=q.provider, license=q.license, currency=q.currency)
    ph.__dict__["_mi_locked"] = True
    return ph


def is_locked(obj) -> bool:
    return bool(getattr(obj, "__dict__", {}).get("_mi_locked"))


def macro_viewable(provider: str | None, series_license: str | None = "public", notes: str | None = None) -> bool:
    """Makroreihe für den Betrachter sichtbar? FRED wird je Reihe entschieden: nur gemeinfreie
    Reihen (Katalog-Lizenz "public" und kein Urheberrechtsvermerk in den FRED-Notizen)."""
    if viewer_sees_all_data():
        return True
    p = (provider or "").lower()
    if p == "fred":
        if "fred" in _env_set("PUBLIC_DISPLAY_DENY"):
            return False
        if series_license != "public":
            return False
        return "copyright" not in (notes or "").lower()
    if series_license not in (None, "public"):
        return False
    return viewer_can(p, "public")


def derived_public() -> bool:
    """Abgeleitete Modelle aus Kursdaten (Marktregime, Stimmungsindex, Marktanalyse) öffentlich zeigen?

    Viele Datenlizenzen trennen Anzeige- und "Derived Data"-Rechte. Standard: aus; der Betreiber
    schaltet es mit PUBLIC_DISPLAY_DERIVED=true frei, wenn der Kursdatenvertrag das erlaubt."""
    if viewer_sees_all_data():
        return True
    return os.environ.get("PUBLIC_DISPLAY_DERIVED", "").strip().lower() in {"1", "true", "yes", "ja", "on"}


def locked_block(what: str) -> dict:
    """Einheitliche Antwort für gesperrte, abgeleitete Blöcke."""
    return {"status": STATUS, "label": LABEL, "reason": f"{what}: {LABEL}"}


def redact_quote_payload(payload: dict, role: str | None) -> dict | None:
    """Für die Live-Verteilung (SSE): Kursereignis für einen Empfänger mit `role` filtern.

    Gibt das Ereignis unverändert zurück, wenn der Empfänger die Quelle sehen darf, sonst eine
    leere Fassung mit Status "nicht_lizenziert" (Instrument bleibt erkennbar, Werte nicht)."""
    fr = payload.get("freshness") or {}
    if can_view(role, fr.get("provider"), fr.get("license")):
        return payload
    keep = {k: payload.get(k) for k in ("instrument_id", "ticker", "name", "asset_class", "mic", "currency")}
    return {**keep, "freshness": locked_freshness(fr.get("provider"), fr.get("license"))}
