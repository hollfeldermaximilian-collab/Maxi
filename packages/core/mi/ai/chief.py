"""Chefanalyst (Kap. 08): führt die Komponenten zusammen und zeigt Konflikte, statt zu mitteln.

`analyze_instrument(db, iid)` – Einzelwert; `analyze_market(db)` – KI-Marktanalyse.
Szenarien (Bull/Basis/Bär) sind modellierte Renditebänder aus der historischen
Volatilität; Wahrscheinlichkeiten werden ohne validierte Kalibrierung NICHT angegeben.
"""
from __future__ import annotations

import math
from dataclasses import replace

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..data import read
from ..models import Analysis, Instrument
from ..util import iso
from .components import collect as collect_component
from .components import devils
from .components.base import COMPONENT_LABELS, Collected, Fact, Signal, de, finalize, inst_label, pct

INSTRUMENT_COMPONENTS = ["technical", "fundamental", "quant", "risk", "news", "sentiment", "macro", "trend_scout",
                         "portfolio"]
MARKET_COMPONENTS = ["macro", "news", "sentiment", "trend_scout"]
HORIZON_YEARS = {"1m": 1 / 12, "3m": 0.25, "6m": 0.5, "1y": 1.0}


def _component_signal(o: Collected) -> Signal:
    top = sorted(o.signals, key=lambda s: -s.strength)
    reason = top[0].reason if top else "keine Signale"
    strength = round(max(0.2, o.agreement), 2) if o.direction else 0.3
    return Signal(COMPONENT_LABELS.get(o.component, o.component), o.direction, strength, f"{o.stance()} ({reason})")


def find_conflicts(results: list[Collected]) -> list[dict]:
    conflicts = []
    active = [r for r in results if r.facts and r.direction != 0]
    for i, a in enumerate(active):
        for b in active[i + 1:]:
            if a.direction * b.direction < 0:
                pa = a if a.direction > 0 else b
                ne = b if pa is a else a
                conflicts.append({
                    "type": "komponenten",
                    "components": [pa.component, ne.component],
                    "text": f"{COMPONENT_LABELS[pa.component]} positiv vs. {COMPONENT_LABELS[ne.component]} negativ",
                    "positive": [s.reason for s in pa.signals if s.direction > 0][:2],
                    "negative": [s.reason for s in ne.signals if s.direction < 0][:2],
                })
    for r in results:  # Quellen-Konflikte (seriös vs. Meinung) durchreichen
        conflicts.extend(x for x in r.conflicts if x not in conflicts)
    return conflicts


def scenarios(stats: dict | None, horizon: str, pos: list[str], neg: list[str]) -> tuple[list[dict], list[str]]:
    if not stats or stats.get("vol_60d") is None or stats.get("last_close") is None:
        return [], ["Szenarien (keine Volatilitätsdaten)"]
    years = HORIZON_YEARS.get(horizon, 0.25)
    sigma = stats["vol_60d"] * math.sqrt(years)  # in Prozentpunkten
    price = stats["last_close"]
    bands = {"Bull": (0.5 * sigma, 1.5 * sigma), "Basis": (-0.5 * sigma, 0.5 * sigma), "Bär": (-1.5 * sigma, -0.5 * sigma)}
    out = []
    for name, (lo, hi) in bands.items():
        lo, hi = round(lo, 1), round(hi, 1)
        assumptions = {"Bull": pos[:3] or ["Positive Signale setzen sich durch"],
                       "Basis": ["Keine wesentliche Änderung der Datenlage"],
                       "Bär": neg[:3] or ["Risiken materialisieren sich"]}[name]
        out.append({
            "name": name, "horizon": horizon, "return_band_pct": [lo, hi],
            "price_range": [round(price * (1 + lo / 100), 2), round(price * (1 + hi / 100), 2)],
            "assumptions": assumptions, "probability": None,
            "probability_note": "nicht kalibriert – keine Wahrscheinlichkeit angegeben",
            "method": f"±σ-Bänder aus historischer 60-Tage-Volatilität ({de(stats['vol_60d'], 1)} % p. a.)",
        })
    return out, []


def _merge(c: Collected, results: list[Collected], per_component: int = 3) -> None:
    for r in results:
        for f in r.facts[:per_component]:
            c.add(replace(f, flags=list(f.flags)))
        c.untrusted.extend(d for d in r.untrusted if d not in c.untrusted)
        c.missing_data.extend(f"{COMPONENT_LABELS.get(r.component, r.component)}: {m}" for m in r.missing_data[:2])


def analyze_instrument(db: Session, instrument_id: int, horizon: str = "3m") -> Analysis:
    inst = read.instrument(db, instrument_id)
    if inst is None:
        raise ValueError("Instrument nicht gefunden")
    subject = inst_label(inst)
    results: list[Collected] = []
    analyses: dict[str, Analysis] = {}
    for comp in INSTRUMENT_COMPONENTS:
        r = collect_component(db, comp, inst)
        if not r.data.get("applicable", True):
            continue
        results.append(r)
        analyses[comp] = finalize(db, r, subject=subject, prompt_version=f"{comp}-v1")
    dv = devils.collect(results, inst.id, None)
    analyses["devils_advocate"] = finalize(db, dv, subject=subject, thesis=dv.data.get("thesis"),
                                           prompt_version="devils-v1")
    return _chief(db, inst, results, analyses, dv, subject, horizon)


def _chief(db: Session, inst: Instrument | None, results: list[Collected], analyses: dict[str, Analysis],
           dv: Collected | None, subject: str, horizon: str) -> Analysis:
    c = Collected("chief", instrument_id=inst.id if inst else None, scope=None if inst else "market", horizon=horizon,
                  expected_inputs=len(results))
    with_data = [r for r in results if r.facts]
    c.available_inputs = len(with_data)
    for r in results:
        if r.facts:
            c.signals.append(_component_signal(r))
    _merge(c, with_data)
    c.conflicts = find_conflicts(results)
    pos = [f"{COMPONENT_LABELS[r.component]}: {s.reason}" for r in with_data for s in r.signals if s.direction > 0]
    neg = [f"{COMPONENT_LABELS[r.component]}: {s.reason}" for r in with_data for s in r.signals if s.direction < 0]
    stats = next((r.data.get("price_stats") for r in results if r.data.get("price_stats")), None)
    if inst is not None:
        sc, miss = scenarios(stats, horizon, pos, neg)
        c.scenarios = sc
        c.missing_data.extend(miss)
        if sc:
            c.assumptions.append("Szenario-Bänder: Normalverteilungsannahme auf Basis historischer Volatilität; "
                                 "keine Prognose der Eintrittswahrscheinlichkeit.")
    for r in with_data:
        c.risks.extend(x for x in r.risks if x not in c.risks)
        c.invalidation.extend(x for x in r.invalidation if x not in c.invalidation)
        c.score_version = c.score_version or r.score_version
    if dv is not None:
        c.data["devils_advocate"] = dv.data.get("counterarguments", [])[:6]
    c.invalidation.append("Neue Daten widersprechen den tragenden Fakten dieser Analyse.")
    c.data["components"] = [
        {"component": r.component, "label": COMPONENT_LABELS[r.component], "stance": r.stance(),
         "direction": r.direction, "coverage": r.coverage, "confidence": r.confidence,
         "analysis_id": analyses[r.component].id if r.component in analyses else None,
         "analysis_status": analyses[r.component].status if r.component in analyses else None}
        for r in results
    ]
    if dv is not None and "devils_advocate" in analyses:
        c.data["devils_advocate_analysis_id"] = analyses["devils_advocate"].id
    thesis = _thesis(c, results, subject)
    return finalize(db, c, subject=subject, thesis=thesis, prompt_version="chief-v1")


def _thesis(c: Collected, results: list[Collected], subject: str) -> str:
    stances = ", ".join(f"{COMPONENT_LABELS[r.component]} {r.stance()}" for r in results if r.facts)
    parts = [f"Chefanalyst (regelbasiert) für {subject}: {stances or 'keine auswertbaren Komponenten'}."]
    if c.conflicts:
        parts.append("Widersprüche werden nicht gemittelt: " + "; ".join(x["text"] for x in c.conflicts[:3]) + ".")
    else:
        parts.append(f"Die Komponenten zeigen kein widersprüchliches Bild (Gesamttendenz {c.stance()}).")
    parts.append(f"Datenabdeckung {de(c.coverage * 100, 0)} %, Konfidenz {de(c.confidence * 100, 0)} %.")
    if c.missing_data:
        parts.append("Unsicherheit durch fehlende Daten: " + ", ".join(c.missing_data[:3]) + ".")
    return " ".join(parts)


def _market_facts(db: Session, c: Collected) -> None:
    idx = read.instruments(db, asset_class="index")
    idx.sort(key=lambda i: (not (i.meta or {}).get("headline"), i.ticker))
    quotes = read.quotes(db, [i.id for i in idx[:12]])
    ups = downs = 0
    shown = 0
    for i in idx[:12]:
        q = quotes.get(i.id) or {}
        fr = q.get("freshness") or {}
        if q.get("price") is None or fr.get("status") in (None, "keine_quelle"):
            continue
        chg = q.get("change_pct")
        c.add(Fact(f"{i.name}: {de(q['price'])}" + (f" ({pct(chg, 2)})" if chg is not None else "")
                   + f" – {fr.get('label')}", values=[q["price"]] + ([chg] if chg is not None else []),
                   evidence={"kind": "quote", "ref": f"quote:{i.id}:{fr.get('event_time')}",
                             "source": fr.get("provider") or "unbekannt", "as_of": fr.get("event_time"),
                             "payload": {"price": q["price"], "change_pct": chg, "freshness": fr.get("status")}}))
        shown += 1
        if chg is not None:
            ups += chg > 0
            downs += chg < 0
    if shown:
        c.available_inputs += 1
        n = ups + downs
        if n:
            share = ups / n
            c.signals.append(Signal("Indexbreite", 1 if share >= 0.65 else (-1 if share <= 0.35 else 0), 0.5,
                                    f"{ups} von {n} Leitindizes im Plus"))
    else:
        c.missing_data.append("Leitindizes (keine Kursquelle)")
    det = db.scalar(select(Analysis).where(Analysis.component == "market", Analysis.status == "veroeffentlicht")
                    .order_by(Analysis.as_of.desc()).limit(1))
    if det is not None and det.thesis:
        c.available_inputs += 1
        c.add(Fact(f"Marktanalyse (regelbasiert) vom {iso(det.as_of)[:16].replace('T', ' ')} UTC: {det.thesis[:400]}",
                   evidence={"kind": "calc", "ref": f"analysis:{det.id}", "source": "Marktanalyse (F-MARKETS)",
                             "as_of": det.as_of, "payload": {"analysis_id": det.id, "thesis": det.thesis}}))
    else:
        c.missing_data.append("Regelbasierte Marktanalyse (noch nicht erstellt)")


def analyze_market(db: Session) -> Analysis:
    subject = "Gesamtmarkt"
    results: list[Collected] = []
    analyses: dict[str, Analysis] = {}
    for comp in MARKET_COMPONENTS:
        r = collect_component(db, comp, None, "market")
        results.append(r)
        analyses[comp] = finalize(db, r, subject=subject, prompt_version=f"{comp}-v1")
    overview = Collected("chief", scope="market", horizon="1w", expected_inputs=2)
    _market_facts(db, overview)
    c_results = results
    analysis = _chief_market(db, overview, c_results, analyses, subject)
    return analysis


def _chief_market(db: Session, overview: Collected, results: list[Collected], analyses: dict[str, Analysis],
                  subject: str) -> Analysis:
    c = Collected("chief", scope="market", horizon="1w", expected_inputs=overview.expected_inputs + len(results))
    c.available_inputs = overview.available_inputs + sum(1 for r in results if r.facts)
    c.facts.extend(overview.facts)
    c.signals.extend(overview.signals)
    c.missing_data.extend(overview.missing_data)
    for r in results:
        if r.facts:
            c.signals.append(_component_signal(r))
    _merge(c, [r for r in results if r.facts])
    c.conflicts = find_conflicts(results + ([overview] if overview.signals else []))
    for r in results:
        c.risks.extend(x for x in r.risks if x not in c.risks)
    c.data["components"] = [
        {"component": r.component, "label": COMPONENT_LABELS[r.component], "stance": r.stance(),
         "direction": r.direction, "coverage": r.coverage, "analysis_id": analyses[r.component].id}
        for r in results
    ]
    stances = ", ".join(f"{COMPONENT_LABELS[r.component]} {r.stance()}" for r in results if r.facts)
    breadth = next((s.reason for s in overview.signals if s.name == "Indexbreite"), None)
    parts = [f"KI-Marktanalyse (regelbasiert): {breadth + '. ' if breadth else ''}{stances or 'keine Komponenten mit Daten'}."]
    if c.conflicts:
        parts.append("Widersprüche: " + "; ".join(x["text"] for x in c.conflicts[:3]) + ".")
    parts.append(f"Datenabdeckung {de(c.coverage * 100, 0)} %.")
    if c.missing_data:
        parts.append("Fehlend: " + ", ".join(c.missing_data[:3]) + ".")
    return finalize(db, c, subject=subject, thesis=" ".join(parts), prompt_version="market-chief-v1")
