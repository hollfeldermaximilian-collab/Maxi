"""Branchenfaktor für den Score (Kap. 09): `sector_factor(db, iid) -> FactorScore | None`.

Methode: Gleichgewichteter Sektorindex der Region des Werts ggü. dem gleichgewichteten
Regionsuniversum über ~3 Monate (63 Handelstage) plus relative Stärke (RS-Ratio).
Score = 0,7 · (50 + 50·tanh(Überrendite/15 Pp.)) + 0,3 · (50 + 50·tanh((RS-Ratio−100)/5)).
Fehlen Sektor, Kurse oder genügend Sektormitglieder, ist das Ergebnis None (keine Ersatzbewertung).
"""
from __future__ import annotations

import math
import time
from datetime import datetime, timedelta

from sqlalchemy.orm import Session

from ..data import read
from ..models import Instrument, utcnow
from ..scoring.types import FactorScore
from .config import cfg
from .fmt import num_de, pct_de
from .rotation import _equal_weight_index

_CACHE: dict[tuple, tuple[float, dict]] = {}
_TTL = 600.0


def clear_cache() -> None:
    _CACHE.clear()


def _sector_stats(db: Session, region: str | None, now: datetime) -> dict:
    key = (str(db.get_bind().url), region, now.date())
    hit = _CACHE.get(key)
    if hit and time.monotonic() - hit[0] < _TTL:
        return hit[1]
    c = cfg()
    window = int(c.get("sector_factor_window", 63))
    rs_window = int(c.get("rotation_window", 50))
    min_members = int(c.get("rotation_min_members", 3))
    members = [m for m in read.instruments(db, asset_class="stock") if m.sector and (region is None or m.region == region)]
    stats: dict = {"sectors": {}, "window": window}
    if members:
        closes = read.daily_closes(db, [m.id for m in members], start=now - timedelta(days=400), adjusted=True)
        if not closes.empty and len(closes) > window:
            import pandas as pd

            closes.index = pd.DatetimeIndex(closes.index).normalize()
            closes = closes.groupby(level=0).last().sort_index()
            bench = _equal_weight_index(closes)
            groups: dict[str, list[int]] = {}
            for m in members:
                if m.id in closes.columns:
                    groups.setdefault(m.sector, []).append(m.id)
            for sector, ids in groups.items():
                if len(ids) < min_members:
                    continue
                s = _equal_weight_index(closes[ids])
                if len(s) <= window:
                    continue
                sec_ret = float(s.iloc[-1] / s.iloc[-1 - window] - 1) * 100
                bench_ret = float(bench.iloc[-1] / bench.iloc[-1 - window] - 1) * 100
                rs = (s / bench).dropna()
                rs_ratio = float(100 * rs.iloc[-1] / rs.tail(rs_window).mean()) if len(rs) >= rs_window else None
                stats["sectors"][sector] = {"members": len(ids), "sector_return": sec_ret, "bench_return": bench_ret,
                                            "excess": sec_ret - bench_ret, "rs_ratio": rs_ratio,
                                            "as_of": closes.index[-1].to_pydatetime()}
            stats["universe_size"] = len(closes.columns)
    _CACHE[key] = (time.monotonic(), stats)
    return stats


def sector_factor(db: Session, iid: int, now: datetime | None = None) -> FactorScore | None:
    now = now or utcnow()
    inst = db.get(Instrument, iid)
    if inst is None or inst.asset_class != "stock" or not inst.sector:
        return None
    stats = _sector_stats(db, inst.region, now) if inst.region else None
    if not stats or inst.sector not in stats["sectors"]:
        stats = _sector_stats(db, None, now)
    st = stats["sectors"].get(inst.sector)
    if st is None:
        return None
    s1 = 50 + 50 * math.tanh(st["excess"] / 15.0)
    s2 = 50 + 50 * math.tanh((st["rs_ratio"] - 100) / 5.0) if st["rs_ratio"] is not None else s1
    score = max(0.0, min(100.0, 0.7 * s1 + 0.3 * s2))
    region = f" ({inst.region})" if inst.region else ""
    reason = (f"Sektor {inst.sector}{region} {pct_de(st['sector_return'], 1)} über {stats['window']} Handelstage "
              f"vs. Vergleichsuniversum {pct_de(st['bench_return'], 1)} (Differenz {num_de(st['excess'], 1)} Pp.)")
    if st["rs_ratio"] is not None:
        reason += f"; RS-Ratio {num_de(st['rs_ratio'], 1)}"
    metrics = [
        {"name": "sektor_rendite", "value": st["sector_return"], "unit": "%", "source": "berechnet", "as_of": st["as_of"],
         "period": f"{stats['window']}T"},
        {"name": "universum_rendite", "value": st["bench_return"], "unit": "%", "source": "berechnet", "as_of": st["as_of"],
         "period": f"{stats['window']}T"},
        {"name": "ueberrendite", "value": st["excess"], "unit": "Pp", "source": "berechnet", "as_of": st["as_of"]},
        {"name": "rs_ratio", "value": st["rs_ratio"], "unit": None, "source": "berechnet", "as_of": st["as_of"]},
        {"name": "sektormitglieder", "value": st["members"], "unit": None, "source": "Instrumentenstamm"},
    ]
    return FactorScore(score=round(score, 2), reason=reason, metrics=metrics,
                       confidence=round(min(1.0, st["members"] / 10.0), 2), as_of=st["as_of"])
