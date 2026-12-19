"""Faktor-Score-Vertrag (Kap. 09) – siehe docs/CONTRACTS.md §5."""
from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime

FACTORS = ["fundamental", "technical", "growth", "valuation", "stability", "sentiment", "sector",
           "risk_quality", "news"]

FACTOR_LABELS = {
    "fundamental": "Fundament", "technical": "Technik", "growth": "Wachstum", "valuation": "Bewertung",
    "stability": "Stabilität", "sentiment": "Stimmung", "sector": "Branche", "risk_quality": "Risikoqualität",
    "news": "Nachrichten",
}

RATINGS = [(85, "sehr_positiv"), (70, "positiv"), (50, "neutral"), (30, "negativ"), (0, "sehr_negativ")]
RATING_LABELS = {"sehr_positiv": "sehr positiv", "positiv": "positiv", "neutral": "neutral",
                 "negativ": "negativ", "sehr_negativ": "sehr negativ"}


def rating_for(score: float | None) -> str | None:
    if score is None:
        return None
    for lo, name in RATINGS:
        if score >= lo:
            return name
    return "sehr_negativ"


@dataclass
class FactorScore:
    score: float  # 0..100, höher = besser (risk_quality: höher = geringeres Risiko)
    reason: str
    metrics: list[dict] = field(default_factory=list)  # [{"name","value","unit","source","as_of","period"}]
    confidence: float = 1.0
    as_of: datetime | None = None

    def __post_init__(self) -> None:
        if not (0.0 <= float(self.score) <= 100.0):
            raise ValueError(f"Score außerhalb 0..100: {self.score}")

    def as_dict(self) -> dict:
        d = asdict(self)
        d["as_of"] = self.as_of.isoformat() + "Z" if self.as_of else None
        return d
