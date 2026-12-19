"""Makroanalyse (Komponente „macro“) – Regime-Modell (F-MACRO) und Makroreihen mit Datenstand."""
from __future__ import annotations

import unicodedata

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ...models import Instrument, MacroObservation, MacroSeries
from .base import Collected, Fact, Signal, de, optional, safe_call

POSITIVE_REGIMES = {"bulle", "bull", "erholung", "recovery"}
NEGATIVE_REGIMES = {"bar", "baer", "bear", "rezession", "recession", "liquiditatsstress", "liquiditaetsstress",
                    "blase", "bubble"}
CATEGORIES = ["inflation", "rates", "labor", "growth", "recession", "curve", "confidence"]


def _norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode().lower()
    return s.replace(" ", "").replace("-", "").replace("_", "")


def latest_observations(db: Session, limit: int = 6) -> list[tuple[MacroSeries, MacroObservation]]:
    out = []
    series = list(db.scalars(select(MacroSeries)))
    series.sort(key=lambda s: (CATEGORIES.index(s.category) if s.category in CATEGORIES else 99, s.series_id))
    for s in series:
        last_ref = db.scalar(select(func.max(MacroObservation.ref_date)).where(MacroObservation.series_id == s.series_id))
        if last_ref is None:
            continue
        obs = db.scalar(select(MacroObservation).where(MacroObservation.series_id == s.series_id,
                                                       MacroObservation.ref_date == last_ref)
                        .order_by(MacroObservation.vintage.desc()).limit(1))
        if obs is not None:
            out.append((s, obs))
        if len(out) >= limit:
            break
    return out


def collect(db: Session, inst: Instrument | None = None, scope: str | None = None) -> Collected:
    c = Collected("macro", instrument_id=inst.id if inst else None, scope=scope or (None if inst else "market"),
                  horizon="6m", expected_inputs=2)
    fn = optional("mi.macro.regime", "current")
    reg = safe_call(fn, db) if fn else None
    if isinstance(reg, dict) and reg.get("regime"):
        c.available_inputs += 1
        name = str(reg["regime"])
        probs = reg.get("probabilities") or {}
        p = probs.get(name) if isinstance(probs, dict) else None
        txt = f"Marktregime laut Regelmodell: {name}"
        vals = []
        if isinstance(p, (int, float)):
            pv = p * 100 if p <= 1 else p
            txt += f" (Modellgewicht {de(pv, 0)} %)"
            vals.append(pv)
        if reg.get("uncertainty") is not None:
            txt += f", Unsicherheit: {reg['uncertainty']}"
        c.add(Fact(txt, kind="prognose", values=vals,
                   evidence={"kind": "calc", "ref": f"regime:{reg.get('as_of')}", "source": "Regime-Modell (F-MACRO)",
                             "as_of": reg.get("as_of"), "payload": reg}))
        n = _norm(name)
        d = 1 if n in POSITIVE_REGIMES else (-1 if n in NEGATIVE_REGIMES else 0)
        c.signals.append(Signal("Marktregime", d, 0.6 if d else 0.2, f"Regime {name}"))
        for drv in (reg.get("drivers") or [])[:3]:
            if isinstance(drv, dict) and drv.get("text"):
                c.assumptions.append(f"Regime-Treiber: {drv['text']}")
            elif isinstance(drv, str):
                c.assumptions.append(f"Regime-Treiber: {drv}")
    else:
        c.missing_data.append("Marktregime (Regime-Modell nicht verfügbar)")

    obs = latest_observations(db)
    if obs:
        c.available_inputs += 1
        for s, o in obs:
            unit = f" {s.unit}" if s.unit else ""
            c.add(Fact(f"{s.name}: {de(o.value)}{unit} (Bezugszeitraum {o.ref_date.isoformat()}, Datenstand {o.vintage.isoformat()})",
                       evidence={"kind": "macro", "ref": f"macro:{s.series_id}:{o.ref_date}:{o.vintage}",
                                 "source": o.provider or s.provider, "as_of": o.released_at or o.ref_date,
                                 "payload": {"series_id": s.series_id, "value": o.value, "unit": s.unit,
                                             "ref_date": o.ref_date, "vintage": o.vintage}},
                       values=[o.value]))
    else:
        c.missing_data.append("Makroreihen (noch keine Beobachtungen geladen)")
    c.assumptions.append("Makrodaten mit Bezugszeitraum und Datenstand; Revisionen überschreiben keine Vintages.")
    return c
