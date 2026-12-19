"""Zusammenstellung der Wirtschaftsseite (Indikatoren je Kategorie, Zinskurven, Regime, Stimmung, Märkte)."""
from __future__ import annotations

from sqlalchemy.orm import Session

from ..data import licensing, read
from ..models import utcnow
from ..util import iso
from . import catalog, regime, sentiment
from . import read as mread


def series_list(db: Session, category: str | None = None, region: str | None = None) -> list[dict]:
    out = []
    for sd in catalog.all_series():
        if category and sd.category != category:
            continue
        if region and sd.region != region:
            continue
        out.append(mread.summary(db, sd))
    return out


def build(db: Session) -> dict:
    groups: dict[str, list] = {}
    for s in series_list(db):
        if s["category"] == "curve":
            continue
        groups.setdefault(s["category"], []).append(s)
    ordered = [{"category": k, "label": catalog.CATEGORIES.get(k, k), "series": groups[k]}
               for k in catalog.CATEGORIES if k in groups]
    markets = []
    for cls in ("commodity", "fx"):
        insts = read.instruments(db, asset_class=cls)[:20]
        qs = read.quotes(db, [i.id for i in insts])
        markets.append({"asset_class": cls, "label": {"commodity": "Rohstoffe", "fx": "Devisen"}[cls],
                        "quotes": [qs[i.id] for i in insts if i.id in qs]})
    if not licensing.derived_public():  # abgeleitet aus Kursdaten → Lizenz-Schranke
        reg = {"regime": None, **licensing.locked_block("Marktregime")}
        sent = {"index": None, **licensing.locked_block("Stimmungsradar")}
    else:
        try:
            with licensing.viewer_context(licensing.SYSTEM):  # Momentaufnahmen nie aus gefilterten Daten
                reg = regime.current(db)
        except Exception as exc:  # pragma: no cover - darf die Seite nicht verhindern
            reg = {"regime": "unbestimmt", "reason": str(exc)[:200]}
        try:
            with licensing.viewer_context(licensing.SYSTEM):
                sent = sentiment.current(db)
        except Exception as exc:  # pragma: no cover
            sent = {"index": None, "reason": str(exc)[:200]}
    counts = {"ok": 0, "keine_daten": 0, "fehler": 0, "nicht_verfuegbar": 0, licensing.STATUS: 0}
    for g in ordered:
        for s in g["series"]:
            counts[s["status"]] = counts.get(s["status"], 0) + 1
    return {
        "groups": ordered,
        "curves": {"US": mread.yield_curve(db, "US"), "EA": mread.yield_curve(db, "EA")},
        "regime": reg,
        "sentiment": sent,
        "markets": markets,
        "status_counts": counts,
        "as_of": iso(utcnow()),
    }
