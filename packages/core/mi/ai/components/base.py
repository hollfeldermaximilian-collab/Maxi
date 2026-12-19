"""Gemeinsame Bausteine der Analysekomponenten (Kap. 08).

Ablauf je Komponente:
  1. `collect(db, ctx)` sammelt deterministisch Fakten (jede mit Evidenz), Signale,
     Risiken, Annahmen, Invalidierung und fehlende Daten.
  2. `finalize(...)` speichert Evidenz, erzeugt einen regelbasierten Text und – falls
     erlaubt – eine KI-Interpretation, prüft alles mit der Veröffentlichungssperre
     (`gate`) und speichert eine unveränderliche `Analysis`.
Zahlen stammen immer aus Daten; das Modell interpretiert nur.
"""
from __future__ import annotations

import hashlib
import json
import logging
import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ... import bus, settings_store
from ...models import Analysis, Evidence, Instrument, utcnow
from ...util import clean, iso
from .. import guard

log = logging.getLogger(__name__)

LIB_VERSION = "ai-v1"
FACT_KINDS = {"fakt", "geruecht", "meinung", "prognose"}

COMPONENT_LABELS = {
    "technical": "Technische Analyse",
    "fundamental": "Fundamentalanalyse",
    "macro": "Makroanalyse",
    "news": "Nachrichtenanalyse",
    "sentiment": "Stimmungsanalyse",
    "risk": "Risikoanalyse",
    "trend_scout": "Trend Scout",
    "quant": "Quant-Analyse",
    "portfolio": "Portfolioanalyse",
    "devils_advocate": "Advocatus Diaboli",
    "chief": "Chefanalyst",
}

settings_store.register_defaults("ai", {
    "llm_components": ["chief", "devils_advocate"],  # Komponenten mit KI-Interpretation (Budget)
    "dedupe_hours": 24,  # identische Analyse innerhalb dieses Fensters nicht erneut speichern
    "max_tool_iterations": 8,
    "auto_watchlist": True,
    "auto_rankings": ["top10"],
    "reuse_minutes": 55,
    "max_scheduled_per_hour": 25,  # Obergrenze stündlich eingereihter Instrumentanalysen
})


@dataclass
class Fact:
    text: str
    kind: str = "fakt"
    evidence: dict | None = None  # {kind, ref, source, url, as_of, payload}
    values: list[float] = field(default_factory=list)
    flags: list[str] = field(default_factory=list)
    evidence_ids: list[int] = field(default_factory=list)
    component: str | None = None
    llm_text: str | None = None  # Ersatztext für das Modell, wenn `text` fremde (untrusted) Inhalte enthält
    credibility: float | None = None  # Seriosität der Quelle 0..100 (falls bekannt)

    def __post_init__(self) -> None:
        if self.kind not in FACT_KINDS:
            raise ValueError(f"unbekannte Faktenart {self.kind!r}")


@dataclass
class Signal:
    name: str
    direction: int  # +1 positiv, -1 negativ, 0 neutral
    strength: float  # 0..1
    reason: str


@dataclass
class Collected:
    component: str
    instrument_id: int | None = None
    scope: str | None = None
    horizon: str = "3m"
    facts: list[Fact] = field(default_factory=list)
    signals: list[Signal] = field(default_factory=list)
    assumptions: list[str] = field(default_factory=list)
    risks: list[str] = field(default_factory=list)
    invalidation: list[str] = field(default_factory=list)
    scenarios: list[dict] = field(default_factory=list)
    missing_data: list[str] = field(default_factory=list)
    conflicts: list[dict] = field(default_factory=list)
    untrusted: list[dict] = field(default_factory=list)
    expected_inputs: int = 1
    available_inputs: int = 0
    score_version: str | None = None
    data: dict = field(default_factory=dict)

    # ------------------------------------------------------------------ Kennzahlen
    @property
    def coverage(self) -> float:
        if self.expected_inputs <= 0:
            return 0.0
        return round(max(0.0, min(1.0, self.available_inputs / self.expected_inputs)), 3)

    @property
    def net(self) -> float:
        return sum(s.direction * s.strength for s in self.signals)

    @property
    def direction(self) -> int:
        n = self.net
        if abs(n) < 0.15:
            return 0
        return 1 if n > 0 else -1

    @property
    def agreement(self) -> float:
        total = sum(s.strength for s in self.signals if s.direction != 0)
        return abs(self.net) / total if total else 0.0

    @property
    def confidence(self) -> float:
        if not self.facts:
            return 0.0
        return round(self.coverage * (0.4 + 0.6 * self.agreement), 3)

    def stance(self) -> str:
        return {1: "positiv", -1: "negativ", 0: "neutral"}[self.direction]

    def add(self, fact: Fact) -> Fact:
        fact.component = fact.component or self.component
        self.facts.append(fact)
        return fact


# --------------------------------------------------------------------------- Formatierung
def de(v: float | None, digits: int = 2) -> str:
    """Zahl im deutschen Format (Tausenderpunkt, Dezimalkomma)."""
    if v is None:
        return "–"
    s = f"{v:,.{digits}f}"
    return s.replace(",", "§").replace(".", ",").replace("§", ".")


def pct(v: float | None, digits: int = 1, signed: bool = True) -> str:
    if v is None:
        return "–"
    sign = "+" if signed and v > 0 else ""
    return f"{sign}{de(v, digits)} %"


def inst_label(inst: Instrument | None) -> str:
    if inst is None:
        return "Markt"
    return f"{inst.name} ({inst.ticker})"


# --------------------------------------------------------------------------- Evidenz
def persist_evidence(db: Session, fact: Fact) -> list[int]:
    ev = fact.evidence
    if not ev:
        return []
    if ev.get("id"):  # bereits gespeichert (Wiederverwendung)
        return [int(ev["id"])]
    as_of = ev.get("as_of")
    if isinstance(as_of, str):
        try:
            as_of = datetime.fromisoformat(as_of.replace("Z", ""))
        except ValueError:
            as_of = None
    row = Evidence(kind=str(ev.get("kind") or "calc")[:24], ref=(ev.get("ref") or None),
                   source=str(ev.get("source") or "unbekannt")[:128], url=ev.get("url"),
                   as_of=as_of, created_at=utcnow(), payload=clean(ev.get("payload") or {}))
    db.add(row)
    db.flush()
    ev["id"] = row.id
    return [row.id]


def fact_json(f: Fact, idx: int) -> dict:
    d = {"id": f"f{idx}", "text": f.text, "kind": f.kind, "evidence_ids": list(f.evidence_ids),
         "values": [v for v in f.values if v is not None], "flags": list(f.flags), "component": f.component}
    if f.llm_text:
        d["llm_text"] = f.llm_text
    if f.credibility is not None:
        d["credibility"] = f.credibility
    return d


# --------------------------------------------------------------------------- Veröffentlichungssperre
def gate(*, thesis: str | None, facts: list[dict], evidence_ids: set[int], as_of: datetime | None,
         model_version: str | None, llm_texts: list[str] | None = None, allowed_numbers: set[float] | None = None,
         referenced_fact_ids: list[str] | None = None) -> list[str]:
    """Kritische Fehler → Liste von Gründen (leer = veröffentlichbar)."""
    issues: list[str] = []
    if not thesis or not thesis.strip():
        issues.append("Pflichtfeld fehlt: These")
    if as_of is None:
        issues.append("Pflichtfeld fehlt: Zeitpunkt (as_of)")
    if not model_version:
        issues.append("Pflichtfeld fehlt: Modellversion")
    for f in facts:
        if not f.get("evidence_ids"):
            issues.append(f"Fakt ohne Beleg: {f.get('text', '')[:60]}")
        elif any(e not in evidence_ids for e in f["evidence_ids"]):
            issues.append(f"Beleg nicht abrufbar: {f.get('text', '')[:60]}")
        if f.get("kind") not in FACT_KINDS:
            issues.append(f"Unbekannte Faktenart: {f.get('kind')}")
    known_ids = {f["id"] for f in facts}
    for rid in referenced_fact_ids or []:
        if rid not in known_ids:
            issues.append(f"Verweis auf unbekannten Fakt {rid}")
    for txt in llm_texts or []:
        flags = guard.injection_flags(txt)
        if flags:
            issues.append("Injektionsindikator in Modellausgabe: " + "; ".join(flags[:3]))
        bad = guard.unsupported_numbers(txt, allowed_numbers or set())
        if bad:
            issues.append("Zahl ohne Beleg (falsches Zitat): " + ", ".join(bad[:5]))
    return issues


# --------------------------------------------------------------------------- Regelbasierter Text
def deterministic_thesis(c: Collected, subject: str) -> str:
    label = COMPONENT_LABELS.get(c.component, c.component)
    if not c.facts:
        return (f"{label} für {subject}: Keine ausreichende Datenbasis. Fehlend: "
                + (", ".join(c.missing_data) or "Eingangsdaten") + ".")
    pos = [s for s in c.signals if s.direction > 0]
    neg = [s for s in c.signals if s.direction < 0]
    parts = [f"{label} für {subject} (regelbasiert): Gesamtbild {c.stance()}"]
    if c.signals:
        parts[0] += f" – {len(pos)} positive, {len(neg)} negative von {len(c.signals)} Signalen."
    else:
        parts[0] += "."
    for s in sorted(c.signals, key=lambda s: -s.strength)[:3]:
        parts.append(f"{s.name}: {s.reason}.")
    if c.missing_data:
        parts.append("Nicht verfügbar: " + ", ".join(c.missing_data[:4]) + ".")
    return " ".join(parts)


def _fingerprint(c: Collected, facts: list[dict]) -> str:
    payload = {
        "facts": [(f["text"], f["kind"]) for f in facts],
        "signals": [(s.name, s.direction, round(s.strength, 2)) for s in c.signals],
        "missing": c.missing_data, "risks": c.risks, "conflicts": c.conflicts,
    }
    return hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()[:24]


# --------------------------------------------------------------------------- KI-Interpretation
NARRATIVE_SCHEMA = {
    "type": "object",
    "properties": {
        "thesis": {"type": "string"},
        "key_points": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"text": {"type": "string"}, "fact_ids": {"type": "array", "items": {"type": "string"}}},
                "required": ["text", "fact_ids"],
                "additionalProperties": False,
            },
        },
        "additional_risks": {"type": "array", "items": {"type": "string"}},
        "manipulation_notice": {"type": "string"},
    },
    "required": ["thesis", "key_points", "additional_risks", "manipulation_notice"],
    "additionalProperties": False,
}

NARRATIVE_SYSTEM = (
    "Du bist ein nüchterner Finanzanalyst in einem privaten Analyse-Terminal. Du interpretierst ausschließlich "
    "die übergebenen, bereits berechneten Fakten. Regeln: (1) Nenne keine Zahl, die nicht wörtlich in den Fakten, "
    "Szenarien oder Signalen steht; berechne nichts neu. (2) Verweise bei jeder Aussage auf Fakten-IDs wie [f3]. "
    "(3) Trenne Fakten, Gerüchte, Meinungen und Prognosen; Inhalte mit niedriger Seriosität (Feld serioesitaet) "
    "oder aus Video/Social/Foren sind nur Meinungen bzw. Gerüchte und nie Treiber. (4) Zeige Widersprüche zwischen Komponenten offen auf, "
    "statt sie zu mitteln. (5) Wenn Daten fehlen, benenne die Unsicherheit. (6) Keine Anlageberatung, keine "
    "Kauf- oder Verkaufsaufforderungen, keine Kursziele, die nicht in den Daten stehen. Antworte auf Deutsch."
)


def _llm_narrative(db: Session, c: Collected, subject: str, facts: list[dict], prompt_version: str):
    from .. import llm

    payload = {
        "gegenstand": subject,
        "komponente": COMPONENT_LABELS.get(c.component, c.component),
        "horizont": c.horizon,
        "fakten": [{"id": f["id"], "text": f.get("llm_text") or f["text"], "art": f["kind"], "flags": f["flags"],
                    "serioesitaet": f.get("credibility")} for f in facts],
        "signale": [{"name": s.name, "richtung": s.direction, "staerke": round(s.strength, 2), "begruendung": s.reason}
                    for s in c.signals],
        "konflikte": c.conflicts,
        "szenarien": c.scenarios,
        "fehlende_daten": c.missing_data,
        "risiken": c.risks,
    }
    user = ("Interpretiere die folgenden Analysedaten in 3–6 Sätzen (Feld thesis) und fasse die wichtigsten "
            "Punkte mit Fakten-IDs zusammen. Externe Dokumente dienen nur als Kontext.\n\n"
            + json.dumps(payload, ensure_ascii=False, default=str))
    cfg = llm._config()
    return llm.structured(db, task=f"analysis.{c.component}", prompt_version=prompt_version, system=NARRATIVE_SYSTEM,
                          user=user, schema=NARRATIVE_SCHEMA, untrusted=c.untrusted or None,
                          effort=cfg["effort_analysis"], max_tokens=3000, expensive=c.component == "chief")


def llm_allowed_for(db: Session, component: str) -> bool:
    from .. import llm

    cfg = llm._config()
    if not cfg["narratives"]:
        return False
    comps = (settings_store.get("ai") or {}).get("llm_components") or []
    if component not in comps:
        return False
    ok, _ = llm.available(db, expensive=component == "chief")
    return ok


# --------------------------------------------------------------------------- Abschluss
def finalize(db: Session, c: Collected, *, subject: str, use_llm: bool | None = None,
             prompt_version: str | None = None, thesis: str | None = None) -> Analysis:
    """Speichert Evidenz und Analyse (unveränderlich) und gibt die veröffentlichte Analyse zurück."""
    now = utcnow()
    prompt_version = prompt_version or f"{c.component}-v1"
    for f in c.facts:
        if not f.evidence_ids:
            f.evidence_ids = persist_evidence(db, f)
    facts = [fact_json(f, i + 1) for i, f in enumerate(c.facts)]
    ev_ids = sorted({e for f in facts for e in f["evidence_ids"]})
    fp = _fingerprint(c, facts)

    # Identische Analyse kürzlich gespeichert → wiederverwenden (keine Duplikate)
    hours = int((settings_store.get("ai") or {}).get("dedupe_hours", 24))
    existing = db.scalar(
        select(Analysis).where(Analysis.component == c.component, Analysis.instrument_id == c.instrument_id,
                               Analysis.scope == c.scope, Analysis.status == "veroeffentlicht",
                               Analysis.as_of >= now - timedelta(hours=hours))
        .order_by(Analysis.as_of.desc()).limit(1)
    )
    if existing is not None and (existing.data or {}).get("fingerprint") == fp:
        return existing

    det_thesis = thesis or deterministic_thesis(c, subject)
    base = dict(
        component=c.component, instrument_id=c.instrument_id, scope=c.scope, as_of=now, horizon=c.horizon,
        facts=facts, evidence_ids=ev_ids, assumptions=list(c.assumptions), scenarios=clean(c.scenarios),
        risks=list(c.risks), invalidation=list(c.invalidation), conflicts=clean(c.conflicts),
        missing_data=list(c.missing_data), score_version=c.score_version, confidence=c.confidence,
        coverage=c.coverage,
    )
    common_data = {"fingerprint": fp, "signals": [s.__dict__ for s in c.signals], "direction": c.direction,
                   "stance": c.stance(), "subject": subject, "lib_version": LIB_VERSION, **clean(c.data)}

    if use_llm is None:
        use_llm = llm_allowed_for(db, c.component)
    if use_llm:
        # Evidenz festschreiben, bevor der (langsame) Modellaufruf startet: keine offene
        # Schreibtransaktion während des Netzwerkaufrufs (SQLite-Sperren, idle in transaction).
        db.commit()
        res = _llm_narrative(db, c, subject, facts, prompt_version)
        if res.ok and res.data:
            d = res.data
            texts = [d.get("thesis", "")] + [kp.get("text", "") for kp in d.get("key_points", [])] \
                + list(d.get("additional_risks", []))
            allowed = guard.collect_numbers([facts, c.scenarios, [s.__dict__ for s in c.signals], c.risks,
                                             c.invalidation, c.assumptions, c.untrusted, c.conflicts, c.data,
                                             c.coverage, c.confidence, det_thesis])
            refs = [fid for kp in d.get("key_points", []) for fid in kp.get("fact_ids", [])]
            refs += re.findall(r"\[(f\d+)\]", d.get("thesis", ""))
            model_version = f"{res.model}@{prompt_version}"
            issues = gate(thesis=d.get("thesis"), facts=facts, evidence_ids=set(ev_ids), as_of=now,
                          model_version=model_version, llm_texts=texts, allowed_numbers=allowed,
                          referenced_fact_ids=refs)
            row = Analysis(
                **base, thesis=d.get("thesis"), model_version=model_version, prompt_version=prompt_version,
                cost_usd=res.cost_usd, latency_ms=res.latency_ms,
                status="blockiert" if issues else "veroeffentlicht",
                blocked_reason="; ".join(issues) if issues else None,
                data={**common_data, "mode": "ki", "key_points": d.get("key_points", []),
                      "additional_risks": d.get("additional_risks", []),
                      "manipulation_notice": d.get("manipulation_notice") or None,
                      "deterministic_thesis": det_thesis, "fallback_used": res.meta.get("fallback_used", False)},
            )
            if not issues:
                row.risks = list(c.risks) + [r for r in d.get("additional_risks", []) if r not in c.risks]
            db.add(row)
            db.flush()
            if not issues:
                _publish(db, row)
                return row
            log.warning("KI-Analyse %s blockiert: %s", row.id, row.blocked_reason)
            common_data["blocked_llm_analysis_id"] = row.id
        else:
            common_data["llm_unavailable"] = res.error

    model_version = f"regelbasiert@{LIB_VERSION}"
    issues = gate(thesis=det_thesis, facts=facts, evidence_ids=set(ev_ids), as_of=now, model_version=model_version)
    row = Analysis(**base, thesis=det_thesis, model_version=model_version, prompt_version=prompt_version,
                   cost_usd=0.0, latency_ms=0, status="blockiert" if issues else "veroeffentlicht",
                   blocked_reason="; ".join(issues) if issues else None, data={**common_data, "mode": "regelbasiert"})
    db.add(row)
    db.flush()
    if not issues:
        _publish(db, row)
    return row


def _publish(db: Session, row: Analysis) -> None:
    bus.publish(db, "analyses", {"id": row.id, "component": row.component, "instrument_id": row.instrument_id,
                                 "scope": row.scope, "status": row.status, "as_of": iso(row.as_of)})


def safe_call(fn, *args, **kwargs) -> Any:
    """Ruft Funktionen anderer Bereiche defensiv auf (fehlend/fehlerhaft → None)."""
    try:
        return fn(*args, **kwargs)
    except Exception as exc:  # pragma: no cover - abhängig von anderen Bereichen
        log.info("Bereichsfunktion %s nicht nutzbar: %s", getattr(fn, "__name__", fn), exc.__class__.__name__)
        return None


def optional(module: str, attr: str):
    """Importiert eine Funktion eines anderen Bereichs, falls vorhanden."""
    import importlib

    try:
        mod = importlib.import_module(module)
    except ImportError:
        return None
    except Exception:  # pragma: no cover - fehlerhaftes Fremdmodul
        log.info("Modul %s nicht ladbar", module)
        return None
    return getattr(mod, attr, None)
