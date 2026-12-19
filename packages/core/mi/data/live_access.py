"""Zugriffsregeln für den Live-Stream (malinpaulainvestieren öffentlich).

Drei Betrachter-Klassen:
* Besucher (role None) – nur öffentliche Kanäle; Kurse nur aus Quellen mit Anzeigelizenz.
* Mitglied (registrierter Nutzer, z. B. role "user"/"viewer") – zusätzlich eigene private Kanäle.
* Eigentümer/Admin – alles (private Nutzung, auch inoffizielle Quellen).

Private Kanäle (alerts, portfolio, jobs) werden nach `data.user_id` gefiltert; Ereignisse ohne
user_id gehören dem Eigentümer (Altbestand, Systemalarme). System-Ereignisse sind nur öffentlich,
wenn sie `audience: "public"` tragen (z. B. Datenstatus), sonst Eigentümer/Admin.
Kurse ohne Anzeigelizenz werden für Nicht-Privilegierte geschwärzt (Snapshot, REST und Ereignis;
`freshness.status = "nicht_lizenziert"`, `restricted: true`) – nie erfunden.
"""
from __future__ import annotations

from dataclasses import dataclass

from . import licensing
from .licensing import can_view, is_privileged, sees_all_data

PUBLIC_CHANNELS = frozenset({"quotes", "system"})
MEMBER_CHANNELS = PUBLIC_CHANNELS | {"news", "alerts", "portfolio", "jobs"}
PRIVATE_CHANNELS = frozenset({"alerts", "portfolio", "jobs"})
# rankings/analyses: Top 10, Ideen, KI – nur Eigentümer (Entscheidung des Eigentümers)

# Gleicher Vertrag wie mi.data.licensing (Fork A): STATUS/LABEL für gesperrte Werte.
RESTRICTED_STATUS = getattr(licensing, "STATUS", "nicht_lizenziert")
RESTRICTED_LABEL = getattr(licensing, "LABEL", "Nur mit lizenzierter Datenquelle verfügbar")
RESTRICTED_HINT = "Für diese Datenquelle liegt keine Lizenz zur öffentlichen Anzeige vor."


@dataclass(frozen=True)
class Viewer:
    user_id: int | None = None
    role: str | None = None  # None = Besucher ohne Konto

    @property
    def privileged(self) -> bool:
        return is_privileged(self.role)

    @property
    def full_data(self) -> bool:
        """Alle Kurswerte ohne Lizenz-Schranke (Inhaber bzw. Gast der privaten Seite)."""
        return sees_all_data(self.role)

    @property
    def member(self) -> bool:
        return self.user_id is not None

    @property
    def kind(self) -> str:
        return "eigentuemer" if self.privileged else ("mitglied" if self.member else "besucher")


def allowed_channels(viewer: Viewer, requested: set[str]) -> set[str]:
    """Erlaubte Teilmenge der angefragten Kanäle (nicht erlaubte werden still ausgelassen)."""
    if viewer.privileged:
        return set(requested)
    allowed = MEMBER_CHANNELS if viewer.member else PUBLIC_CHANNELS
    return {c for c in requested if c in allowed}


def system_audience(payload: dict | None) -> str:
    aud = (payload or {}).get("audience")
    return aud if aud in ("public", "members") else "owner"


def event_visible(viewer: Viewer, channel: str, payload: dict | None) -> bool:
    """Darf das (nicht-Kurs-)Ereignis an diesen Betrachter gehen? Kanalfreigabe vorausgesetzt."""
    payload = payload or {}
    if channel in PRIVATE_CHANNELS:
        uid = payload.get("user_id")
        if uid is None:
            return viewer.privileged
        try:
            return viewer.user_id is not None and int(uid) == int(viewer.user_id)
        except (TypeError, ValueError):
            return False
    if channel == "system":
        aud = system_audience(payload)
        if aud == "public":
            return True
        if aud == "members":
            return viewer.member
        return viewer.privileged
    return True


def quote_source(view: dict | None) -> tuple[str | None, str | None]:
    fr = (view or {}).get("freshness") or {}
    return fr.get("provider"), fr.get("license")


def quote_visible(role: str | None, view: dict | None) -> bool:
    provider, lic = quote_source(view)
    if provider is None:  # „keine Quelle“ verrät nichts – darf als Zustand angezeigt werden
        return True
    return can_view(role, provider, lic)


_VALUE_FIELDS = ("price", "reference_close", "change", "change_pct", "open", "day_high", "day_low", "volume",
                 "avg_volume_20d", "market_cap", "high_52w", "low_52w", "bid", "ask", "market_state", "reference_date")


def redact_quote(view: dict) -> dict:
    """Kurs ohne Anzeigelizenz: Stammdaten bleiben, alle Werte entfallen, Status erklärt warum."""
    keep = ("instrument_id", "ticker", "name", "asset_class", "mic", "currency")
    out = {k: view.get(k) for k in keep}
    for f in _VALUE_FIELDS:
        out[f] = None
    out["seq"] = view.get("seq")
    out["quality_flags"] = []
    out["restricted"] = True
    out["freshness"] = {"status": RESTRICTED_STATUS, "label": RESTRICTED_LABEL, "provider": None, "license": None,
                        "event_time": None, "received_at": None, "delay_minutes": None, "age_seconds": None,
                        "unofficial": False, "market_state": None, "hint": RESTRICTED_HINT}
    return out


def redact_payload(view: dict, role: str | None) -> dict:
    """Kurs (Ereignis, Snapshot, REST) für einen Betrachter mit `role`: Original oder geschwärzt.

    Nutzt `mi.data.licensing.redact_quote_payload` (Fork A), sobald vorhanden, damit Live-Stream und
    REST dieselbe Schranke haben; ergänzt `restricted`, `seq` und leere Werte, damit die Oberfläche
    einen gesperrten Kurs nie mit einem älteren Wert füllt.
    TODO(merge): Nach Zusammenführung mit Fork A ist nur noch der Zweig mit redact_quote_payload aktiv;
    die eigene Fallback-Schwärzung (`redact_quote`) kann dann entfallen.
    """
    central = getattr(licensing, "redact_quote_payload", None)
    if central is None:
        return view if quote_visible(role, view) else redact_quote(view)
    out = central(view, role)
    if out is view:
        return view
    out = dict(out or {})
    for f in _VALUE_FIELDS:
        out.setdefault(f, None)
    out.setdefault("quality_flags", [])
    out["seq"] = view.get("seq")
    out["restricted"] = True
    fr = dict(out.get("freshness") or {})
    fr.setdefault("hint", RESTRICTED_HINT)
    out["freshness"] = fr
    return out


def quote_for(role: str | None, view: dict) -> dict:
    """Kursdarstellung für einen Betrachter (Snapshot/REST): Original oder geschwärzt."""
    return redact_payload(view, role)
