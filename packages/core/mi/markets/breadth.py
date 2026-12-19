"""Marktbreite je Index-Mitgliedschaft (Kap. 03).

Kennzahlen: Steiger/Fallende/Unverändert (ggü. Referenzschluss), Anteil über SMA50/SMA200,
neue 52-Wochen-Hochs/-Tiefs, Advance/Decline-Linie (kumulierte Differenz aus Tagesschlüssen).
Jede Kennzahl nennt die Anzahl der Werte mit ausreichender Datenlage.
"""
from __future__ import annotations

from datetime import datetime, timedelta

import pandas as pd
from sqlalchemy.orm import Session

from ..data import read
from ..models import utcnow
from ..util import num
from .common import UNUSABLE_STATUS, has_bad_flags, load_quotes, row_view, universe_members

UNCHANGED_EPS = 0.0001  # Prozentpunkte


def breadth(db: Session, universe: str | None = "DAX", ad_days: int = 60, now: datetime | None = None) -> dict:
    now = now or utcnow()
    members = universe_members(db, universe, "stock")
    quotes = load_quotes(db, members)
    adv = dec = unch = 0
    priced = 0
    above50 = n50 = above200 = n200 = 0
    highs = lows = n52 = 0
    closes: dict[int, pd.Series] = {}
    start = now - timedelta(days=420)
    for inst in members:
        q = quotes.get(inst.id)
        view = row_view(db, inst, q, now)
        usable = q is not None and view["freshness"]["status"] not in UNUSABLE_STATUS and not has_bad_flags(q.quality_flags)
        chg = view.get("change_pct") if usable else None
        if chg is not None:
            priced += 1
            if chg > UNCHANGED_EPS:
                adv += 1
            elif chg < -UNCHANGED_EPS:
                dec += 1
            else:
                unch += 1
        df = read.bars(db, inst.id, "1d", start=start, adjusted=True, complete_only=True)
        if df.empty:
            continue
        c = df["close"].dropna()
        closes[inst.id] = c
        price = num(view.get("price")) if usable else None
        last = price if price is not None else num(c.iloc[-1])
        if last is None:
            continue
        if len(c) >= 50:
            n50 += 1
            above50 += int(last > float(c.tail(50).mean()))
        if len(c) >= 200:
            n200 += 1
            above200 += int(last > float(c.tail(200).mean()))
        if len(c) >= 240:  # ~52 Wochen Handelstage
            window = df.tail(252)
            hi = num(window["high"].max()) if window["high"].notna().any() else num(window["close"].max())
            lo = num(window["low"].min()) if window["low"].notna().any() else num(window["close"].min())
            n52 += 1
            if hi is not None and last >= hi:
                highs += 1
            if lo is not None and last <= lo:
                lows += 1
    ad_line = advance_decline_line(closes, ad_days)
    return {
        "universe": universe, "as_of": now, "members": len(members),
        "advancers": adv, "decliners": dec, "unchanged": unch, "with_quote": priced,
        "advance_ratio": (adv / priced) if priced else None,
        "pct_above_sma50": (above50 / n50 * 100.0) if n50 else None, "n_sma50": n50,
        "pct_above_sma200": (above200 / n200 * 100.0) if n200 else None, "n_sma200": n200,
        "new_highs": highs if n52 else None, "new_lows": lows if n52 else None, "n_52w": n52,
        "ad_line": ad_line,
    }


def advance_decline_line(closes: dict[int, pd.Series], days: int = 60) -> list[dict]:
    """Kumulierte (Steiger − Fallende) je Handelstag; nur Tage, an denen ein Wert Daten für Vortag und Tag hat."""
    if not closes:
        return []
    wide = pd.DataFrame(closes).sort_index()
    wide.index = pd.DatetimeIndex(wide.index).normalize()
    wide = wide.groupby(level=0).last()
    rets = wide.pct_change(fill_method=None)
    rets = rets.iloc[1:]
    out, cum = [], 0
    for ts, row in rets.tail(days).iterrows():
        valid = row.dropna()
        if valid.empty:
            continue
        a = int((valid > 0).sum())
        d = int((valid < 0).sum())
        cum += a - d
        out.append({"date": ts.date(), "advancers": a, "decliners": d, "value": cum, "n": int(len(valid))})
    return out
