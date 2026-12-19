"""Deterministische Gesamtmarkt-Analyse (Kap. 08/17): Fakten mit Quellen, alle 15 Minuten.

Bereiche: Aktien & Indizes, ETFs & Fonds, Zinsen & Anleihen, Inflation & Konjunktur, Devisen,
Krypto, Nachrichtenlage (Bausteine in `mi.markets.sections`). Die Zahlen stammen ausschließlich aus
der Datenbank; jeder Fakt nennt seine Quellen (Anbieter, Datenzeit, Verweis). Die Analyse ist als
"regelbasiert" gekennzeichnet und enthält keine Prognose.

Lizenz-Schranke: `analysis_view` zeigt je Betrachter nur Fakten, deren Quellen er sehen darf
(Besucher: EZB, Bundesbank, SEC, gemeinfreie FRED-Reihen, Nachrichtentitel; lizenzierte Kurse nur mit
öffentlichem Anzeigerecht). Ausgeblendete Angaben werden gezählt und benannt, nie still verschwiegen.
"""
from __future__ import annotations

import hashlib
import json
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import bus
from ..data import licensing, provider_info
from ..models import Analysis, Evidence, utcnow
from .sections import BUILDERS, SECTION_TITLES, SECTIONS, Section

MODEL_VERSION = "deterministisch:markets-v2"


def _evidence(db: Session, kind: str, ref: str, source: str, as_of, payload: dict) -> int:
    ev = Evidence(kind=kind, ref=ref, source=source or "unbekannt", as_of=as_of, payload=payload)
    db.add(ev)
    db.flush()
    return ev.id


def latest(db: Session) -> Analysis | None:
    return db.scalar(select(Analysis).where(Analysis.component == "market", Analysis.scope == "market",
                                            Analysis.status == "veroeffentlicht")
                     .order_by(Analysis.as_of.desc(), Analysis.id.desc()).limit(1))


def build_facts(db: Session, now: datetime) -> dict:
    """Sammelt die Fakten aller Bereiche (ohne DB-Schreibzugriff), jeweils mit Quellen."""
    secs: list[Section] = []
    for key, _title in SECTIONS:
        try:
            secs.append(BUILDERS[key](db, now))
        except Exception as exc:  # ein Bereich darf die Analyse nicht verhindern
            sec = Section(key)
            sec.missing.append(f"{SECTION_TITLES[key]}: Auswertung fehlgeschlagen ({type(exc).__name__})")
            secs.append(sec)
    facts = [f for sec in secs for f in sec.facts]
    missing = [m for sec in secs for m in sec.missing]
    with_data = [sec for sec in secs if sec.facts]
    thesis = " ".join(f"{SECTION_TITLES[sec.key]}: {sec.summary}" for sec in secs if sec.summary) or None
    return {"facts": facts, "missing": missing, "thesis": thesis, "sections": secs,
            "coverage": len(with_data) / len(secs) if secs else 0.0,
            "confidence": (len(facts) / (len(facts) + len(missing))) if (facts or missing) else 0.0,
            "usable": len(facts)}


def run_market_analysis(db: Session, now: datetime | None = None) -> dict:
    now = now or utcnow()
    res = build_facts(db, now)
    if res["usable"] == 0:
        return {"created": False, "reason": "Keine aktuellen Daten – keine Marktanalyse veröffentlicht",
                "missing": res["missing"]}
    digest = hashlib.sha256(json.dumps([f["text"] for f in res["facts"]] + res["missing"], ensure_ascii=False)
                            .encode()).hexdigest()
    prev = latest(db)
    if prev is not None and (prev.data or {}).get("facts_hash") == digest:
        return {"created": False, "reason": "Unverändert", "analysis_id": prev.id}
    facts_out, ev_ids = [], []
    for f in res["facts"]:
        srcs = _jsonable(f["sources"])
        main = f["sources"][0] if f["sources"] else {}
        source_label = ", ".join(sorted({str(x.get("provider") or "unbekannt") for x in f["sources"]})) or "unbekannt"
        if f.get("derived"):
            source_label = f"berechnet aus {source_label}"
        eid = _evidence(db, "calc" if f.get("derived") else (main.get("kind") or "quote"),
                        main.get("ref") or f"section:{f['section']}", source_label, _as_dt(main.get("as_of")),
                        _jsonable({**f.get("payload", {}), "sources": srcs}))
        ev_ids.append(eid)
        facts_out.append({"text": f["text"], "kind": f["kind"], "section": f["section"],
                          "derived": bool(f.get("derived")), "sources": srcs, "evidence_ids": [eid]})
    sections = {sec.key: {"summary": sec.summary, "sources": _jsonable(sec.summary_sources),
                          "derived": sec.summary_derived, "missing": sec.missing}
                for sec in res["sections"]}
    a = Analysis(component="market", scope="market", as_of=now, horizon="1d", thesis=res["thesis"],
                 facts=facts_out, evidence_ids=ev_ids,
                 assumptions=["Kursveränderungen: gegenüber dem Schluss der vorherigen Handelssitzung des "
                              "jeweiligen Handelsplatzes",
                              "Makrodaten: jüngster veröffentlichter Wert der Originalquelle (Bezugsperiode angegeben)"],
                 scenarios=[], risks=[], invalidation=[], conflicts=[], missing_data=res["missing"],
                 confidence=round(res["confidence"], 3), coverage=round(res["coverage"], 3),
                 model_version=MODEL_VERSION, status="veroeffentlicht",
                 data={"facts_hash": digest, "method": "regelbasiert", "generator": "F-MARKETS",
                       "sections": sections})
    db.add(a)
    db.flush()
    bus.publish(db, "analyses", {"id": a.id, "component": "market", "scope": "market", "as_of": now})
    return {"created": True, "analysis_id": a.id, "facts": len(facts_out)}


def _as_dt(v):
    if isinstance(v, str):
        try:
            return datetime.fromisoformat(v.rstrip("Z"))
        except ValueError:
            return None
    return v


# --------------------------------------------------------------------------- Anzeige je Betrachter
def _source_visible(s: dict) -> bool:
    kind = s.get("kind")
    if kind == "news":  # Titel, Quelle, Zeit und Link sind für alle sichtbar (wie auf der Nachrichtenseite)
        return True
    if kind == "macro":
        return licensing.macro_viewable(s.get("provider"), s.get("license") or "public")
    return licensing.viewer_can(s.get("provider"), s.get("license"))


def _derived_ok(sources: list[dict]) -> bool:
    """Berechnungen aus lizenzierten Kursdaten brauchen das "Derived Data"-Recht."""
    if licensing.viewer_sees_all_data():
        return True
    for s in sources:
        if s.get("kind") != "quote" or s.get("license") in ("demo", licensing.PUBLIC_DOMAIN):
            continue
        if (s.get("provider") or "").lower() not in licensing.PUBLIC_DISPLAY_DEFAULT and not licensing.derived_public():
            return False
    return True


def visible(sources: list[dict], derived: bool) -> bool:
    if not sources:
        return licensing.viewer_sees_all_data()
    if not all(_source_visible(s) for s in sources):
        return False
    return _derived_ok(sources) if derived else True


def _source_out(s: dict) -> dict:
    p = s.get("provider")
    return {"kind": s.get("kind"), "provider": p, "provider_name": provider_info.name(p),
            "label": s.get("label"), "as_of": s.get("as_of"), "url": s.get("url") or provider_info.homepage(p),
            "attribution": licensing.attribution(p)}


def analysis_view(db: Session, a: Analysis | None) -> dict | None:
    if a is None:
        return None
    sections_meta = (a.data or {}).get("sections")
    if sections_meta is None:  # ältere Analysen ohne Quellen je Fakt: nur mit "Derived Data"-Recht
        if not licensing.derived_public():
            return None
        return _legacy_view(db, a)
    evs = {e.id: e for e in db.scalars(select(Evidence).where(Evidence.id.in_(a.evidence_ids or [])))}
    out_sections, all_sources, hidden_total = [], {}, 0
    for key, title in SECTIONS:
        meta = sections_meta.get(key) or {}
        facts, hidden = [], 0
        for f in a.facts or []:
            if f.get("section") != key:
                continue
            if not visible(f.get("sources") or [], bool(f.get("derived"))):
                hidden += 1
                continue
            srcs = [_source_out(s) for s in f.get("sources") or []]
            facts.append({"text": f["text"], "kind": f.get("kind"), "derived": bool(f.get("derived")),
                          "sources": srcs, "evidence_ids": f.get("evidence_ids", []),
                          "evidence": [{"id": e.id, "kind": e.kind, "ref": e.ref, "source": e.source, "as_of": e.as_of}
                                       for i in f.get("evidence_ids", []) if (e := evs.get(i)) is not None]})
            for s in srcs:
                if s["kind"] == "news":
                    k = ("news", "news")
                    s_all = {**s, "label": "Nachrichtenquellen (Titel, Quelle, Zeit, Link)", "url": None,
                             "provider_name": "Nachrichten-Feeds der Herausgeber"}
                else:
                    k = (s["kind"], s["provider"])
                    s_all = s
                cur = all_sources.get(k)
                if cur is None or (s_all.get("as_of") and (cur.get("as_of") is None or
                                                           str(s_all["as_of"]) > str(cur["as_of"]))):
                    all_sources[k] = {**s_all, "label": s_all["label"] if k[0] == "news" else None}
        hidden_total += hidden
        summary = meta.get("summary")
        if summary and not visible(meta.get("sources") or [], bool(meta.get("derived", True))):
            summary = None
        out_sections.append({
            "key": key, "title": title, "summary": summary, "facts": facts, "hidden": hidden,
            "hidden_reason": (f"{hidden} Angabe(n) beruhen auf Quellen, deren öffentliche Anzeige nicht lizenziert ist."
                              if hidden else None),
            "missing": meta.get("missing") or [],
        })
    thesis = " ".join(f"{s['title']}: {s['summary']}" for s in out_sections if s["summary"]) or None
    flat = [f for s in out_sections for f in s["facts"]]
    return {"id": a.id, "component": a.component, "as_of": a.as_of, "thesis": thesis, "facts": flat,
            "sections": out_sections, "sources": sorted(all_sources.values(), key=lambda s: s["provider_name"]),
            "hidden": hidden_total, "missing_data": a.missing_data, "coverage": a.coverage,
            "confidence": a.confidence, "model_version": a.model_version, "status": a.status,
            "assumptions": a.assumptions, "method": (a.data or {}).get("method")}


def _legacy_view(db: Session, a: Analysis) -> dict:
    evs = {e.id: e for e in db.scalars(select(Evidence).where(Evidence.id.in_(a.evidence_ids or [])))}
    facts = []
    for f in a.facts or []:
        ev = [e for i in f.get("evidence_ids", []) if (e := evs.get(i)) is not None]
        facts.append({**f, "derived": False,
                      "sources": [_source_out({"kind": e.kind, "provider": e.source, "as_of": e.as_of}) for e in ev],
                      "evidence": [{"id": e.id, "kind": e.kind, "ref": e.ref, "source": e.source, "as_of": e.as_of}
                                   for e in ev]})
    return {"id": a.id, "component": a.component, "as_of": a.as_of, "thesis": a.thesis, "facts": facts,
            "sections": [{"key": "aktien", "title": "Aktien & Indizes", "summary": a.thesis, "facts": facts,
                          "hidden": 0, "hidden_reason": None, "missing": a.missing_data or []}],
            "sources": [], "hidden": 0, "missing_data": a.missing_data, "coverage": a.coverage,
            "confidence": a.confidence, "model_version": a.model_version, "status": a.status,
            "assumptions": a.assumptions, "method": (a.data or {}).get("method")}


def _jsonable(obj):
    from ..util import clean

    return clean(obj)
