"""Marktdaten-Eingaben für Regime und Stimmungsradar (nur über mi.data.read)."""
from __future__ import annotations

from datetime import timedelta

import numpy as np
import pandas as pd
from sqlalchemy.orm import Session

from ..data import read
from ..models import Instrument, utcnow


def find_instrument(db: Session, tickers: list[str]) -> Instrument | None:
    for t in tickers or []:
        inst = read.instrument(db, t)
        if inst is not None:
            return inst
    return None


def closes(db: Session, inst: Instrument | None, days: int = 420) -> pd.Series:
    if inst is None:
        return pd.Series(dtype=float)
    df = read.bars(db, inst.id, "1d", start=utcnow() - timedelta(days=days), adjusted=True)
    if df.empty:
        return pd.Series(dtype=float)
    s = df["close"].dropna()
    return s[~s.index.duplicated(keep="last")]


def percentile_of_last(values: pd.Series, window: int = 252) -> float | None:
    v = values.dropna().iloc[-window:]
    if len(v) < 20:
        return None
    last = v.iloc[-1]
    return float((v <= last).mean() * 100)


def ret(s: pd.Series, n: int) -> float | None:
    s = s.dropna()
    if len(s) <= n or s.iloc[-n - 1] == 0:
        return None
    return float(s.iloc[-1] / s.iloc[-n - 1] - 1)


def sma_gap(s: pd.Series, n: int) -> float | None:
    s = s.dropna()
    if len(s) < n:
        return None
    ma = s.iloc[-n:].mean()
    return float(s.iloc[-1] / ma - 1) if ma else None


def drawdown(s: pd.Series, n: int = 252) -> float | None:
    s = s.dropna().iloc[-n:]
    if len(s) < 20:
        return None
    return float(s.iloc[-1] / s.max() - 1)


def min_drawdown(s: pd.Series, n: int = 126) -> float | None:
    """Tiefster Abstand zum gleitenden Hoch (252 T.) innerhalb der letzten n Tage."""
    s = s.dropna()
    if len(s) < 40:
        return None
    dd = s / s.rolling(252, min_periods=20).max() - 1
    return float(dd.iloc[-n:].min())


def realized_vol(s: pd.Series, n: int = 20) -> float | None:
    r = np.log(s.dropna()).diff().dropna().iloc[-n:]
    if len(r) < n:
        return None
    return float(r.std(ddof=1) * np.sqrt(252))


def breadth(db: Session, memberships: list[str], max_members: int = 600) -> dict | None:
    """Anteil der Indexmitglieder über SMA50/SMA200, Steiger/Fallende (letzter Handelstag)."""
    ids: list[int] = []
    for m in memberships or []:
        ids += [i.id for i in read.instruments(db, membership=m, asset_class="stock")]
    ids = sorted(set(ids))[:max_members]
    if not ids:
        return None
    wide = read.daily_closes(db, ids, start=utcnow() - timedelta(days=420))
    if wide.empty:
        return None
    wide = wide.sort_index()
    usable = [c for c in wide.columns if wide[c].dropna().shape[0] >= 60]
    if len(usable) < 5:
        return None
    w = wide[usable].ffill(limit=3)
    last = w.iloc[-1]
    prev = w.iloc[-2]
    sma50 = w.rolling(50, min_periods=50).mean()
    sma200 = w.rolling(200, min_periods=200).mean()
    above50_series = (w > sma50).where(sma50.notna()).mean(axis=1, skipna=True)
    valid200 = sma200.iloc[-1].notna()
    adv = int(((last > prev) & last.notna() & prev.notna()).sum())
    dec = int(((last < prev) & last.notna() & prev.notna()).sum())
    return {
        "members": len(usable),
        "memberships": memberships,
        "pct_above_sma50": float((last > sma50.iloc[-1])[sma50.iloc[-1].notna()].mean() * 100)
        if sma50.iloc[-1].notna().any() else None,
        "pct_above_sma200": float((last[valid200] > sma200.iloc[-1][valid200]).mean() * 100)
        if valid200.any() else None,
        "advancers": adv,
        "decliners": dec,
        "pct50_series": above50_series.dropna(),
        "as_of": w.index[-1].to_pydatetime(),
    }
