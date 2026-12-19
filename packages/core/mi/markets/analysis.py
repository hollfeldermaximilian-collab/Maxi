"""Deterministische Marktanalyse (Kap. 08/17): Fakten mit Evidenz, alle 15 Minuten.

Die Zahlen stammen ausschließlich aus der Datenbank (Kurse, Breite, Rotation). F-AI kann
später eine Interpretation ergänzen; diese Analyse ist als "regelbasiert" gekennzeichnet.
"""
from __future__ import annotations

import hashlib
import json
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import bus
from ..models import Analysis, Evidence, utcnow
from .breadth import breadth
from .fmt import date_de, num_de, pct_de
from .movers import movers
from .overview import overview
from .rotation import rotation

MODEL_VERSION = "deterministisch:markets-v1"
USABLE = {"live", "verzoegert", "schluss", "demo"}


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
    """Sammelt Fakten (ohne DB-Schreibzugriff). Rückgabe enthält auch Evidenz-Rohdaten."""
    ov = overview(db, now)
    facts: list[dict] = []
    missing, stale = [], []
    usable_rows = []
    for r in ov["headline"]:
        st = (r.get("freshness") or {}).get("status")
        name = r.get("display_name") or r.get("name")
        if not r.get("configured") or st == "keine_quelle" or r.get("price") is None:
            missing.append(f"{name}: keine Kursquelle")
            continue
        if st == "veraltet":
            stale.append(f"{name}: Daten veraltet ({r['freshness'].get('label')})")
            continue
        if r.get("change_pct") is None:
            missing.append(f"{name}: Referenzschluss fehlt")
            continue
        usable_rows.append(r)
        facts.append({
            "kind": "fakt",
            "text": f"{name} {num_de(r['price'])} ({pct_de(r['change_pct'])} ggü. Schluss vom {date_de(r.get('reference_date'))})",
            "evidence": {"kind": "quote", "ref": f"quote:{r['instrument_id']}", "source": r["freshness"].get("provider"),
                         "as_of": r["freshness"].get("event_time"),
                         "payload": {"instrument_id": r["instrument_id"], "price": r["price"],
                                     "reference_close": r.get("reference_close"),
                                     "reference_date": r.get("reference_date"), "change_pct": r["change_pct"],
                                     "freshness": r["freshness"]["status"]}},
        })
    for v in ov.get("volatility", []):
        if v.get("price") is not None and v["freshness"]["status"] in USABLE:
            facts.append({"kind": "fakt", "text": f"{v['name']} bei {num_de(v['price'])} ({pct_de(v.get('change_pct'))})",
                          "evidence": {"kind": "quote", "ref": f"quote:{v['instrument_id']}",
                                       "source": v["freshness"].get("provider"), "as_of": v["freshness"].get("event_time"),
                                       "payload": {"instrument_id": v["instrument_id"], "price": v["price"],
                                                   "change_pct": v.get("change_pct")}}})
    for uni in ("DAX", "S&P 500"):
        b = breadth(db, uni, now=now)
        if b["with_quote"]:
            txt = f"Marktbreite {uni}: {b['advancers']} Steiger, {b['decliners']} Fallende"
            if b["pct_above_sma200"] is not None:
                txt += f"; {num_de(b['pct_above_sma200'], 0)} % über SMA200 (n={b['n_sma200']})"
            facts.append({"kind": "fakt", "text": txt,
                          "evidence": {"kind": "calc", "ref": f"breadth:{uni}", "source": "berechnet (markets-v1)",
                                       "as_of": now, "payload": {k: b[k] for k in ("advancers", "decliners", "unchanged",
                                                                                   "pct_above_sma50", "pct_above_sma200",
                                                                                   "n_sma200", "with_quote")}}})
    rot = rotation(db, None, now=now)
    if rot["items"]:
        lead, lag = rot["items"][0], rot["items"][-1]
        facts.append({"kind": "fakt",
                      "text": f"Relativ stärkster Sektor: {lead['sector']} (RS-Ratio {num_de(lead['rs_ratio'], 1)}, "
                              f"{lead['quadrant_label']}); schwächster: {lag['sector']} (RS-Ratio {num_de(lag['rs_ratio'], 1)})",
                      "evidence": {"kind": "calc", "ref": "rotation:alle", "source": "berechnet (markets-v1)", "as_of": now,
                                   "payload": {"leader": {k: lead[k] for k in ("sector", "rs_ratio", "rs_momentum")},
                                               "laggard": {k: lag[k] for k in ("sector", "rs_ratio", "rs_momentum")}}}})
    mv = movers(db, None, now=now, limit=3)
    for label, key in (("Stärkster Wert", "gainers"), ("Schwächster Wert", "losers")):
        if mv[key]:
            m = mv[key][0]
            facts.append({"kind": "fakt", "text": f"{label} (liquide Aktien): {m['name']} {pct_de(m['change_pct'])}",
                          "evidence": {"kind": "quote", "ref": f"quote:{m['instrument_id']}",
                                       "source": m["freshness"].get("provider"), "as_of": m["freshness"].get("event_time"),
                                       "payload": {"instrument_id": m["instrument_id"], "change_pct": m["change_pct"],
                                                   "turnover_eur": m.get("turnover_eur")}}})
    up = sum(1 for r in usable_rows if r["change_pct"] > 0)
    down = sum(1 for r in usable_rows if r["change_pct"] < 0)
    n = len(usable_rows)
    if n:
        avg = sum(r["change_pct"] for r in usable_rows) / n
        tone = "überwiegend fester" if up > down else ("überwiegend schwächer" if down > up else "uneinheitlich")
        thesis = (f"Leitindizes {tone}: {up} von {n} mit aktuellen Daten im Plus, {down} im Minus "
                  f"(Durchschnitt {pct_de(avg)}). Regelbasierte Zusammenfassung ohne Prognose.")
    else:
        thesis = None
    total = len(ov["headline"])
    return {"facts": facts, "missing": missing + stale, "thesis": thesis, "coverage": n / total if total else 0.0,
            "confidence": (n / (n + len(stale))) if (n + len(stale)) else 0.0, "usable": n}


def run_market_analysis(db: Session, now: datetime | None = None) -> dict:
    now = now or utcnow()
    res = build_facts(db, now)
    if res["usable"] == 0:
        return {"created": False, "reason": "Keine aktuellen Indexdaten – keine Marktanalyse veröffentlicht",
                "missing": res["missing"]}
    digest = hashlib.sha256(json.dumps([f["text"] for f in res["facts"]] + res["missing"], ensure_ascii=False)
                            .encode()).hexdigest()
    prev = latest(db)
    if prev is not None and (prev.data or {}).get("facts_hash") == digest:
        return {"created": False, "reason": "Unverändert", "analysis_id": prev.id}
    facts_out, ev_ids = [], []
    for f in res["facts"]:
        e = f["evidence"]
        as_of = e.get("as_of")
        if isinstance(as_of, str):
            try:
                as_of = datetime.fromisoformat(as_of.rstrip("Z"))
            except ValueError:
                as_of = None
        eid = _evidence(db, e["kind"], e["ref"], e.get("source") or "unbekannt", as_of, _jsonable(e["payload"]))
        ev_ids.append(eid)
        facts_out.append({"text": f["text"], "kind": f["kind"], "evidence_ids": [eid]})
    a = Analysis(component="market", scope="market", as_of=now, horizon="1d", thesis=res["thesis"],
                 facts=facts_out, evidence_ids=ev_ids,
                 assumptions=["Referenz: Schluss der vorherigen Handelssitzung des jeweiligen Handelsplatzes"],
                 scenarios=[], risks=[], invalidation=[], conflicts=[], missing_data=res["missing"],
                 confidence=round(res["confidence"], 3), coverage=round(res["coverage"], 3),
                 model_version=MODEL_VERSION, status="veroeffentlicht",
                 data={"facts_hash": digest, "method": "regelbasiert", "generator": "F-MARKETS"})
    db.add(a)
    db.flush()
    bus.publish(db, "analyses", {"id": a.id, "component": "market", "scope": "market", "as_of": now})
    return {"created": True, "analysis_id": a.id, "facts": len(facts_out)}


def _jsonable(obj):
    from ..util import clean

    return clean(obj)


def analysis_view(db: Session, a: Analysis | None) -> dict | None:
    if a is None:
        return None
    evs = {e.id: e for e in db.scalars(select(Evidence).where(Evidence.id.in_(a.evidence_ids or [])))}
    facts = []
    for f in a.facts or []:
        facts.append({**f, "evidence": [{"id": e.id, "kind": e.kind, "ref": e.ref, "source": e.source,
                                          "as_of": e.as_of} for i in f.get("evidence_ids", [])
                                         if (e := evs.get(i)) is not None]})
    return {"id": a.id, "component": a.component, "as_of": a.as_of, "thesis": a.thesis, "facts": facts,
            "missing_data": a.missing_data, "coverage": a.coverage, "confidence": a.confidence,
            "model_version": a.model_version, "status": a.status, "assumptions": a.assumptions,
            "method": (a.data or {}).get("method")}
