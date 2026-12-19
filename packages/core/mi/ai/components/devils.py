"""Advocatus Diaboli – sucht gezielt Gegenargumente zur vorherrschenden Sicht.

Erzeugt keine neuen Zahlen: Gegenargumente stützen sich ausschließlich auf Signale,
Risiken und Fakten der anderen Komponenten (gleiche Evidenz).
"""
from __future__ import annotations

from dataclasses import replace

from .base import COMPONENT_LABELS, Collected


def collect(others: list[Collected], instrument_id: int | None, scope: str | None) -> Collected:
    c = Collected("devils_advocate", instrument_id=instrument_id, scope=scope, horizon="3m",
                  expected_inputs=max(1, len(others)))
    active = [o for o in others if o.facts and o.data.get("applicable", True)]
    c.available_inputs = len(active)
    consensus = sum(o.direction for o in active)
    stance = "positive" if consensus > 0 else ("negative" if consensus < 0 else "neutrale")
    counter: list[str] = []
    used_components: set[str] = set()
    for o in active:
        for s in o.signals:
            if (consensus >= 0 and s.direction < 0) or (consensus < 0 and s.direction > 0):
                counter.append(f"{COMPONENT_LABELS.get(o.component, o.component)} – {s.name}: {s.reason}")
                used_components.add(o.component)
    for o in active:
        for r in o.risks:
            if consensus >= 0 and r not in counter:
                counter.append(f"{COMPONENT_LABELS.get(o.component, o.component)}: {r}")
                used_components.add(o.component)
    gaps = [m for o in others for m in o.missing_data]
    if gaps:
        counter.append("Datenlücken schwächen jede Schlussfolgerung: " + ", ".join(gaps[:5]))
    if consensus > 0:
        counter.append("Positive Signale können bereits im Kurs eingepreist sein; Momentum kann abrupt drehen.")
    elif consensus < 0:
        counter.append("Negative Sicht kann übertrieben sein – Rückschläge sind oft bereits eingepreist.")
    # Belegende Fakten der betroffenen Komponenten übernehmen (gleiche Evidenz)
    for o in active:
        if o.component in used_components:
            for f in o.facts[:2]:
                c.add(replace(f, flags=list(f.flags)))
    c.risks = counter[:12]
    c.data["consensus"] = consensus
    c.data["counterarguments"] = counter[:12]
    c.data["challenged_stance"] = stance
    c.data["thesis"] = (
        f"Advocatus Diaboli (regelbasiert): Gegen die vorherrschend {stance} Sicht sprechen "
        f"{len(counter)} Punkte. " + (" ".join(f"({i + 1}) {t}." for i, t in enumerate(counter[:4])) if counter
                                     else "Keine belastbaren Gegenargumente aus den Daten ableitbar.")
    )
    for o in active:
        c.invalidation.extend(x for x in o.invalidation if x not in c.invalidation)
    return c
