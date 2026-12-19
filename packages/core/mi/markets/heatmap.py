"""Heatmap (Kap. 03): Größe nach Marktkapitalisierung oder wählbarem Gewicht, Farbe nach Rendite."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy.orm import Session

from ..data import read
from ..models import utcnow
from ..util import num
from .common import (
    UNUSABLE_STATUS,
    has_bad_flags,
    history_start,
    load_quotes,
    period_return,
    row_view,
    turnover_eur,
    universe_members,
)

WEIGHTS = {"market_cap": "Marktkapitalisierung", "equal": "Gleichgewichtet", "turnover": "Ø-Tagesumsatz (EUR)"}
PERIODS = ("1d", "1w", "1m", "3m", "ytd", "1y")


def heatmap(db: Session, universe: str | None = "DAX", period: str = "1d", weight: str = "market_cap",
            now: datetime | None = None, asset_class: str = "stock") -> dict:
    if period not in PERIODS:
        raise ValueError(f"Unbekannter Zeitraum {period!r}")
    if weight not in WEIGHTS:
        raise ValueError(f"Unbekannte Gewichtung {weight!r}")
    now = now or utcnow()
    members = universe_members(db, universe, asset_class)
    quotes = load_quotes(db, members)
    start = history_start([period], now)
    items, excluded = [], []
    for inst in members:
        q = quotes.get(inst.id)
        view = row_view(db, inst, q, now)
        status = view["freshness"]["status"]
        if q is None or status in UNUSABLE_STATUS:
            excluded.append({"instrument_id": inst.id, "ticker": inst.ticker, "name": inst.name,
                             "reason": "Kein Kurs vorhanden"})
            continue
        if has_bad_flags(q.quality_flags):
            excluded.append({"instrument_id": inst.id, "ticker": inst.ticker, "name": inst.name,
                             "reason": "Daten in Prüfung (Qualitätsmarke)"})
            continue
        bars = None
        if period != "1d" or weight == "turnover":
            bars = read.bars(db, inst.id, "1d", start=start, adjusted=True)
        if period == "1d":
            ret = view.get("change_pct")
        else:
            ret = period_return(bars["close"] if bars is not None and not bars.empty else None, period, now,
                                view.get("price"))
        if ret is None:
            excluded.append({"instrument_id": inst.id, "ticker": inst.ticker, "name": inst.name,
                             "reason": "Rendite für den Zeitraum nicht berechenbar (Historie fehlt)"})
            continue
        if weight == "market_cap":
            size = num(q.market_cap)
            if size is None or size <= 0:
                excluded.append({"instrument_id": inst.id, "ticker": inst.ticker, "name": inst.name,
                                 "reason": "Marktkapitalisierung fehlt"})
                continue
        elif weight == "turnover":
            size = turnover_eur(db, inst, q, bars["volume"] if bars is not None and not bars.empty else None)
            if size is None or size <= 0:
                excluded.append({"instrument_id": inst.id, "ticker": inst.ticker, "name": inst.name,
                                 "reason": "Umsatz nicht bestimmbar"})
                continue
        else:
            size = 1.0
        items.append({
            "instrument_id": inst.id, "ticker": inst.ticker, "name": inst.name, "sector": inst.sector or "Ohne Sektor",
            "size": size, "return_pct": ret, "price": view.get("price"), "currency": view.get("currency"),
            "freshness": view["freshness"], "stale": view["freshness"]["status"] == "veraltet",
        })
    sectors: dict[str, dict] = {}
    for it in items:
        s = sectors.setdefault(it["sector"], {"sector": it["sector"], "size": 0.0, "weighted": 0.0, "count": 0,
                                              "items": []})
        s["size"] += it["size"]
        s["weighted"] += it["size"] * it["return_pct"]
        s["count"] += 1
        s["items"].append(it)
    sector_list = []
    for s in sectors.values():
        s["return_pct"] = s["weighted"] / s["size"] if s["size"] else None
        s.pop("weighted")
        s["items"].sort(key=lambda x: -x["size"])
        sector_list.append(s)
    sector_list.sort(key=lambda x: -x["size"])
    total = sum(i["size"] for i in items)
    return {
        "universe": universe, "period": period, "weight": weight, "weight_label": WEIGHTS[weight], "as_of": now,
        "total_size": total,
        "return_pct": (sum(i["size"] * i["return_pct"] for i in items) / total) if total else None,
        "sectors": sector_list, "items": sorted(items, key=lambda x: -x["size"]), "excluded": excluded,
        "members": len(members),
    }
