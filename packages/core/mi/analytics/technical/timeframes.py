"""Multi-Timeframe-Aggregation je Börsenkalender (Kap. 07).

Zeitrahmen (kanonisch): 1m 5m 15m 1h 4h 1d 1w 1mo. Gespeicherte Intervalle in `bars`:
1m 5m 15m 1h 1d 1wk 1mo. Fehlende Zeitrahmen werden aus feineren Kerzen aggregiert:
Intraday-Kerzen werden an der Sitzungseröffnung der jeweiligen Börse verankert
(z. B. NYSE-Stundenkerzen 14:30–15:30 UTC), Wochen/Monate aus Tageskerzen.

Eine aggregierte Kerze ist nur dann `complete`, wenn alle Teilkerzen abgeschlossen sind
UND ihr Zeitraum (gekappt am Sitzungsende) vorbei ist. Kerzen mit Zeitstempel in der
Zukunft werden verworfen.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import numpy as np
import pandas as pd
from sqlalchemy.orm import Session

from ...data import read
from ...data.calendar import CALENDAR_ALIASES, _cal

CANONICAL = ["1m", "5m", "15m", "1h", "4h", "1d", "1w", "1mo"]
ALIASES = {"1D": "1d", "D": "1d", "1W": "1w", "W": "1w", "1wk": "1w", "1M": "1mo", "M": "1mo", "1mon": "1mo",
           "60m": "1h", "1H": "1h", "4H": "4h", "240m": "4h"}
DB_INTERVAL = {"1m": "1m", "5m": "5m", "15m": "15m", "1h": "1h", "1d": "1d", "1w": "1wk", "1mo": "1mo"}
MINUTES = {"1m": 1, "5m": 5, "15m": 15, "1h": 60, "4h": 240}
INTRADAY = set(MINUTES)
SOURCES = {
    "5m": ["1m"], "15m": ["5m", "1m"], "1h": ["15m", "5m", "1m"], "4h": ["1h", "15m", "5m", "1m"],
    "1d": ["1h", "15m", "5m", "1m"], "1w": ["1d"], "1mo": ["1d"],
}
COLS = ["open", "high", "low", "close", "adj_close", "volume", "complete"]


def normalize(tf: str) -> str:
    tf = (tf or "1d").strip()
    tf = ALIASES.get(tf, tf)
    if tf not in CANONICAL:
        raise ValueError(f"Unbekannter Zeitrahmen {tf!r} – erlaubt: {', '.join(CANONICAL)}")
    return tf


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _calendar_for(mic: str | None):
    name = CALENDAR_ALIASES.get((mic or "").upper())
    if not name:
        return None
    try:
        return _cal(name)
    except Exception:
        return None


def _naive(idx) -> pd.DatetimeIndex:
    idx = pd.DatetimeIndex(idx)
    if idx.tz is not None:
        idx = idx.tz_convert("UTC").tz_localize(None)
    return idx


def _sessions(cal, start: datetime, end: datetime) -> pd.DataFrame | None:
    """Sitzungen mit Eröffnung/Schluss (naive UTC) im Bereich."""
    try:
        lo = max(pd.Timestamp(start.date()) - pd.Timedelta(days=7), cal.first_session)
        hi = min(pd.Timestamp(end.date()) + pd.Timedelta(days=7), cal.last_session)
        if lo > hi:
            return None
        sess = cal.sessions_in_range(lo, hi)
        opens = _naive(cal.opens[sess].values if hasattr(cal.opens[sess], "values") else cal.opens[sess])
        closes = _naive(cal.closes[sess].values if hasattr(cal.closes[sess], "values") else cal.closes[sess])
        return pd.DataFrame({"session": pd.DatetimeIndex(sess).tz_localize(None) if pd.DatetimeIndex(sess).tz else sess,
                             "open": opens, "close": closes})
    except Exception:
        return None


def _agg(group: pd.DataFrame) -> pd.Series:
    return pd.Series({
        "open": group["open"].iloc[0] if group["open"].notna().any() else np.nan,
        "high": group["high"].max(),
        "low": group["low"].min(),
        "close": group["close"].iloc[-1],
        "adj_close": group["adj_close"].iloc[-1],
        "volume": group["volume"].sum(min_count=1),
        "complete": bool(group["complete"].all()),
    })


def aggregate(df: pd.DataFrame, tf: str, mic: str | None = None, now: datetime | None = None) -> pd.DataFrame:
    """Aggregiert feinere Kerzen in den Zeitrahmen `tf` (siehe Moduldoku)."""
    now = now or _now()
    if df.empty:
        return df.reindex(columns=COLS)
    df = df.sort_index()
    idx = _naive(df.index)
    cal = _calendar_for(mic)
    sess = _sessions(cal, idx[0].to_pydatetime(), idx[-1].to_pydatetime()) if cal is not None else None
    starts: list[datetime] = []
    ends: list[datetime] = []
    if tf in INTRADAY or tf == "1d":
        dur = timedelta(minutes=MINUTES.get(tf, 0)) if tf in INTRADAY else None
        if sess is not None and len(sess):
            opens = sess["open"].to_numpy(dtype="datetime64[ns]")
            closes = sess["close"].to_numpy(dtype="datetime64[ns]")
            pos = np.searchsorted(opens, idx.to_numpy(dtype="datetime64[ns]"), side="right") - 1
            for ts, p in zip(idx, pos, strict=False):
                if p < 0:
                    starts.append(ts.floor("D"))
                    ends.append(ts.floor("D") + timedelta(days=1))
                    continue
                o = pd.Timestamp(opens[p]).to_pydatetime()
                c = pd.Timestamp(closes[p]).to_pydatetime()
                if dur is None:  # Tageskerze aus Intraday: ganze Sitzung
                    starts.append(o)
                    ends.append(c)
                else:
                    n = int((ts.to_pydatetime() - o) // dur)
                    s = o + n * dur
                    starts.append(s)
                    ends.append(min(s + dur, c))
        else:
            for ts in idx:
                t = ts.to_pydatetime()
                if dur is None:
                    s = datetime(t.year, t.month, t.day)
                    starts.append(s)
                    ends.append(s + timedelta(days=1))
                else:
                    mins = int(dur.total_seconds() // 60)
                    midnight = datetime(t.year, t.month, t.day)
                    n = int((t - midnight).total_seconds() // 60) // mins
                    s = midnight + timedelta(minutes=n * mins)
                    starts.append(s)
                    ends.append(s + dur)
    elif tf in ("1w", "1mo"):
        for ts in idx:
            d = ts.to_pydatetime()
            if tf == "1w":
                s = datetime(d.year, d.month, d.day) - timedelta(days=d.weekday())
                e = s + timedelta(days=7)
            else:
                s = datetime(d.year, d.month, 1)
                e = datetime(d.year + (d.month == 12), d.month % 12 + 1, 1)
            starts.append(s)
            ends.append(e)
        if sess is not None and len(sess):
            # Ende = Schluss der letzten Sitzung im Zeitraum (sonst Kalendergrenze)
            closes = sess.set_index("session")["close"]
            sess_idx = pd.DatetimeIndex(closes.index)
            new_ends = []
            for s, e in zip(starts, ends, strict=False):
                mask = (sess_idx >= pd.Timestamp(s)) & (sess_idx < pd.Timestamp(e))
                new_ends.append(closes[mask].max().to_pydatetime() if mask.any() else e)
            ends = new_ends
    else:
        raise ValueError(tf)
    work = df.reset_index(drop=True).copy()
    work["_start"] = starts
    work["_end"] = ends
    groups = work.groupby("_start", sort=True)
    out = groups.apply(_agg, include_groups=False)
    out_end = groups["_end"].max()
    out.index = pd.DatetimeIndex(out.index, name="ts")
    out["complete"] = out["complete"].astype(bool) & (out_end.reindex(out.index).to_numpy() <= np.datetime64(now))
    for c in ["open", "high", "low", "close", "adj_close", "volume"]:
        out[c] = pd.to_numeric(out[c], errors="coerce")
    return out[COLS]


def enforce_completeness(df: pd.DataFrame, tf: str, mic: str | None = None, now: datetime | None = None) -> pd.DataFrame:
    """Entfernt Zukunftskerzen und markiert noch laufende Kerzen als unvollständig."""
    now = now or _now()
    if df.empty:
        return df
    df = df[df.index <= now].copy()
    if df.empty:
        return df
    if tf in INTRADAY:
        ends = df.index + pd.Timedelta(minutes=MINUTES[tf])
        df["complete"] = df["complete"].astype(bool) & (ends <= now)
    elif tf == "1d":
        last_ts = df.index[-1].to_pydatetime()
        cal = _calendar_for(mic)
        end = None
        if cal is not None:
            try:
                sess = pd.Timestamp(last_ts.date())
                if cal.is_session(sess):
                    end = _naive([cal.session_close(sess)])[0].to_pydatetime()
            except Exception:
                end = None
        if end is None:
            end = datetime(last_ts.year, last_ts.month, last_ts.day) + timedelta(days=1)
        if end > now:
            df.loc[df.index[-1], "complete"] = False
    return df


@dataclass
class Loaded:
    df: pd.DataFrame
    timeframe: str
    source_interval: str | None
    aggregated: bool
    note: str | None = None


def load(db: Session, instrument_id: int, tf: str, start: datetime | None = None, end: datetime | None = None,
         *, adjusted: bool = True, mic: str | None = None, now: datetime | None = None) -> Loaded:
    """Lädt Kerzen im Zeitrahmen `tf` – direkt oder aggregiert aus feineren Intervallen."""
    tf = normalize(tf)
    now = now or _now()
    if mic is None:
        inst = read.instrument(db, instrument_id)
        if inst is not None:
            mic = "CRYPTO" if inst.asset_class == "crypto" else ("FX" if inst.asset_class == "fx" else inst.mic)
    direct = DB_INTERVAL.get(tf)
    if direct:
        df = read.bars(db, instrument_id, direct, start=start, end=end, adjusted=adjusted)
        if not df.empty:
            return Loaded(enforce_completeness(df, tf, mic, now), tf, direct, False)
    for src in SOURCES.get(tf, []):
        fetch_start = start - timedelta(days=7) if start is not None and tf in ("1w", "1mo") else start
        df = read.bars(db, instrument_id, DB_INTERVAL[src], start=fetch_start, end=end, adjusted=adjusted)
        if df.empty:
            continue
        df = enforce_completeness(df, src, mic, now)
        agg = aggregate(df, tf, mic, now)
        if start is not None:
            agg = agg[agg.index >= start - (timedelta(days=31) if tf in ("1w", "1mo") else timedelta(0))]
        return Loaded(agg, tf, DB_INTERVAL[src], True, f"aus {src}-Kerzen aggregiert")
    return Loaded(pd.DataFrame(columns=COLS, index=pd.DatetimeIndex([], name="ts")), tf, None, False,
                  "Keine Kursdaten für diesen Zeitrahmen vorhanden")
