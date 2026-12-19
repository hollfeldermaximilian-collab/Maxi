"""Top-Bewegungen mit Mindestliquidität (Kap. 03).

Berücksichtigt nur Werte mit aktuellem bzw. regulärem Schlusskurs (nicht veraltet, keine
Qualitätsmarken) und einem Ø-Tagesumsatz (20 Tage, in EUR) über der Mindestliquidität.
Werte ohne bestimmbaren Umsatz werden ausgeschlossen und benannt – nicht geschätzt.
"""
from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from ..data import read
from ..models import utcnow
from .common import has_bad_flags, load_quotes, row_view, turnover_eur, universe_members
from .config import cfg

USABLE = {"live", "verzoegert", "schluss", "demo"}


def movers(db: Session, universe: str | None = None, min_turnover_eur: float | None = None, limit: int | None = None,
           now: datetime | None = None, asset_class: str = "stock") -> dict:
    now = now or utcnow()
    c = cfg()
    min_t = float(c.get("movers_min_turnover_eur", 1_000_000) if min_turnover_eur is None else min_turnover_eur)
    limit = int(limit or c.get("movers_limit", 10))
    members = universe_members(db, universe, asset_class)
    quotes = load_quotes(db, members)
    rows, excluded = [], {"veraltet_oder_ohne_kurs": 0, "illiquide": 0, "umsatz_unbekannt": 0, "qualitaet": 0}
    for inst in members:
        q = quotes.get(inst.id)
        view = row_view(db, inst, q, now)
        if q is None or view["freshness"]["status"] not in USABLE or view.get("change_pct") is None:
            excluded["veraltet_oder_ohne_kurs"] += 1
            continue
        if has_bad_flags(q.quality_flags):
            excluded["qualitaet"] += 1
            continue
        vols = None
        if q.avg_volume_20d is None:
            df = read.bars(db, inst.id, "1d", start=now - timedelta(days=45), adjusted=False, complete_only=True)
            vols = df["volume"] if not df.empty else None
        t = turnover_eur(db, inst, q, vols)
        if t is None:
            excluded["umsatz_unbekannt"] += 1
            continue
        if t < min_t:
            excluded["illiquide"] += 1
            continue
        view["turnover_eur"] = t
        rows.append(view)
    gainers = sorted([r for r in rows if r["change_pct"] > 0], key=lambda r: -r["change_pct"])[:limit]
    losers = sorted([r for r in rows if r["change_pct"] < 0], key=lambda r: r["change_pct"])[:limit]
    active = sorted(rows, key=lambda r: -(r["turnover_eur"] or 0))[:limit]
    return {"universe": universe or "alle", "as_of": now, "min_turnover_eur": min_t, "limit": limit,
            "gainers": gainers, "losers": losers, "most_active": active, "eligible": len(rows),
            "members": len(members), "excluded": excluded}
