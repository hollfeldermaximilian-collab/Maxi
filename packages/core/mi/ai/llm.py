"""LLM-Schnittstelle (Kap. 08) – VERTRAG. Eigentümer F-AI implementiert die Interna.

Grundsätze:
* Zahlen werden deterministisch berechnet; das Modell interpretiert nur.
* Nicht vertrauenswürdige Inhalte (News, Dokumente, Nutzerdaten Dritter) werden
  ausschließlich über `untrusted` übergeben, als Daten markiert und NIEMALS als
  Anweisung behandelt.
* Jeder Aufruf protokolliert Modell, Prompt-Version, Kosten, Latenz (ohne Geheimnisse)
  und prüft vorab das Budget (mi.platform.budget, Kategorie "ki").
* Ohne Schlüssel / bei Budgetgrenze / bei deaktivierter KI liefert die Funktion
  `ok=False` mit Grund – Aufrufer müssen dann deterministisch weiterarbeiten.

    from mi.ai.llm import structured, available
    res = structured(db, task="news.classify", prompt_version="news-v1", system=..., user=...,
                     schema={...JSON-Schema...}, untrusted=[{"id": "news:12", "text": "..."}])
    if res.ok: res.data  # validiertes Dict gemäß Schema
"""
from __future__ import annotations

from dataclasses import dataclass, field

from sqlalchemy.orm import Session


@dataclass
class LLMResult:
    ok: bool
    data: dict | None = None
    text: str | None = None
    model: str | None = None
    prompt_version: str | None = None
    cost_usd: float = 0.0
    latency_ms: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    error: str | None = None  # nicht_konfiguriert | deaktiviert | budget | verweigert | ungueltig | fehler
    meta: dict = field(default_factory=dict)


def available(db: Session) -> tuple[bool, str | None]:
    """(True, None) wenn KI nutzbar ist, sonst (False, Grund)."""
    return False, "nicht_konfiguriert"


def structured(
    db: Session,
    *,
    task: str,
    prompt_version: str,
    system: str,
    user: str,
    schema: dict,
    untrusted: list[dict] | None = None,
    effort: str = "low",
    max_tokens: int = 2000,
    expensive: bool = False,
) -> LLMResult:
    """Strukturierte Antwort gemäß JSON-Schema. Platzhalter bis F-AI implementiert."""
    return LLMResult(ok=False, error="nicht_konfiguriert", prompt_version=prompt_version)
