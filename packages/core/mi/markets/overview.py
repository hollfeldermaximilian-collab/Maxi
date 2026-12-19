"""Leitindizes-Übersicht (Kap. 03)."""
from __future__ import annotations

import re
from datetime import datetime

from sqlalchemy.orm import Session

from ..data import read
from ..data.calendar import market_state
from ..models import Instrument, utcnow
from .common import load_quotes, mic_for, row_view
from .config import HEADLINE_INDICES


def _norm(s: str | None) -> str:
    return re.sub(r"[^A-Z0-9]", "", (s or "").upper())


def match_headline(indices: list[Instrument]) -> dict[str, Instrument]:
    """Ordnet Index-Instrumente den Leitindizes zu (Meta-Code > Ticker > Name). Nur asset_class "index"."""
    out: dict[str, Instrument] = {}
    by_code = {(i.meta or {}).get("index_code"): i for i in indices if (i.meta or {}).get("index_code")}
    by_ticker = {_norm(i.ticker): i for i in indices}
    by_name = {_norm(i.name): i for i in indices}
    for code, name, candidates, _mic in HEADLINE_INDICES:
        inst = by_code.get(code)
        if inst is None:
            for c in candidates:
                inst = by_ticker.get(_norm(c))
                if inst:
                    break
        if inst is None:
            inst = by_name.get(_norm(name))
        if inst is not None and inst.asset_class == "index":
            out[code] = inst
    return out


def overview(db: Session, now: datetime | None = None) -> dict:
    now = now or utcnow()
    indices = read.instruments(db, asset_class="index")
    matched = match_headline(indices)
    quotes = load_quotes(db, indices + read.instruments(db, asset_class="volatility"))
    rows = []
    for code, name, _cands, home_mic in HEADLINE_INDICES:
        inst = matched.get(code)
        if inst is None:
            ms = market_state(home_mic, now)
            rows.append({"code": code, "name": name, "instrument_id": None, "configured": False,
                         "market": ms.as_dict(), "freshness": {"status": "keine_quelle", "label": "Keine Quelle"},
                         "price": None, "change": None, "change_pct": None,
                         "note": "Instrument nicht im Instrumentenstamm"})
            continue
        q = quotes.get(inst.id)
        view = row_view(db, inst, q, now)
        ms = market_state(mic_for(inst) or home_mic, now)
        view.update({"code": code, "display_name": name, "configured": True, "market": ms.as_dict(),
                     "is_index": True})
        rows.append(view)
    matched_ids = {i.id for i in matched.values()}
    others = []
    for inst in indices:
        if inst.id in matched_ids:
            continue
        others.append(row_view(db, inst, quotes.get(inst.id), now))
    vol = [row_view(db, i, quotes.get(i.id), now) for i in read.instruments(db, asset_class="volatility")]
    status_counts: dict[str, int] = {}
    for r in rows:
        st = (r.get("freshness") or {}).get("status", "keine_quelle")
        status_counts[st] = status_counts.get(st, 0) + 1
    return {"as_of": now, "headline": rows, "other_indices": others, "volatility": vol,
            "freshness_summary": status_counts,
            "note": "Indexwerte stammen ausschließlich aus Index-Instrumenten; ETF-Kurse werden nie als Indexwert angezeigt."}
