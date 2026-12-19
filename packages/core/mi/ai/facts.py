"""Deterministische Faktenquellen für die Analysekomponenten.

Bevorzugt werden die Funktionen der Fachbereiche (Verträge §5). Fehlen sie, werden
einfache, dokumentierte Kennzahlen direkt aus validierten Tageskerzen berechnet
(nur abgeschlossene Kerzen, keine Zukunftsdaten).
"""
from __future__ import annotations

import math
from datetime import datetime, timedelta

import numpy as np
import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..data import read
from ..models import Bar, Instrument, News, utcnow
from ..util import iso, num


def _rsi_wilder(close: pd.Series, n: int = 14) -> float | None:
    if len(close) <= n:
        return None
    delta = close.diff().dropna()
    gain = delta.clip(lower=0.0)
    loss = -delta.clip(upper=0.0)
    avg_g = gain.iloc[:n].mean()
    avg_l = loss.iloc[:n].mean()
    for g, lo in zip(gain.iloc[n:], loss.iloc[n:], strict=False):
        avg_g = (avg_g * (n - 1) + g) / n
        avg_l = (avg_l * (n - 1) + lo) / n
    if avg_l == 0:
        return 100.0
    rs = avg_g / avg_l
    return float(100 - 100 / (1 + rs))


def bar_provider(db: Session, iid: int, ts: datetime) -> str | None:
    return db.scalar(select(Bar.provider).where(Bar.instrument_id == iid, Bar.interval == "1d", Bar.ts == ts))


def price_stats(db: Session, iid: int, lookback_days: int = 800) -> dict | None:
    """Kennzahlen aus abgeschlossenen, bereinigten Tageskerzen. None ohne Daten."""
    df = read.bars(db, iid, "1d", start=utcnow() - timedelta(days=lookback_days), adjusted=True, complete_only=True)
    if df.empty or df["close"].dropna().empty:
        return None
    close = df["close"].dropna()
    last_ts = close.index[-1].to_pydatetime()
    out: dict = {"n": len(close), "last_ts": last_ts, "last_close": float(close.iloc[-1]),
                 "provider": bar_provider(db, iid, last_ts)}

    def ret(days: int) -> float | None:
        if len(close) <= days:
            return None
        return float(close.iloc[-1] / close.iloc[-1 - days] - 1) * 100

    out["ret_1m"], out["ret_3m"], out["ret_1y"] = ret(21), ret(63), ret(252)
    out["sma50"] = float(close.iloc[-50:].mean()) if len(close) >= 50 else None
    out["sma200"] = float(close.iloc[-200:].mean()) if len(close) >= 200 else None
    out["rsi14"] = _rsi_wilder(close, 14)
    rets = np.log(close).diff().dropna()
    out["vol_60d"] = float(rets.iloc[-60:].std() * math.sqrt(252) * 100) if len(rets) >= 60 else None
    window = close.iloc[-252:]
    dd = (window / window.cummax() - 1).min() if len(window) > 1 else None
    out["max_dd_1y"] = float(dd * 100) if dd is not None else None
    out["high_52w"] = float(window.max())
    out["low_52w"] = float(window.min())
    if len(close) > 252:
        m12 = close.iloc[-22] / close.iloc[-253] - 1
        out["mom_12_1"] = float(m12 * 100)
    else:
        out["mom_12_1"] = None
    for k, v in list(out.items()):
        if isinstance(v, float):
            out[k] = num(v)
    return out


def bars_evidence(iid: int, stats: dict, label: str) -> dict:
    return {"kind": "bar", "ref": f"bars:{iid}:1d:{iso(stats['last_ts'])}",
            "source": stats.get("provider") or "Kursdatenbank", "as_of": stats["last_ts"],
            "payload": {"label": label, **{k: v for k, v in stats.items() if k not in ("last_ts",)}}}


def quote_evidence(inst: Instrument, qv: dict) -> dict | None:
    fr = qv.get("freshness") or {}
    if fr.get("status") in (None, "keine_quelle"):
        return None
    return {"kind": "quote", "ref": f"quote:{inst.id}:{fr.get('event_time')}",
            "source": fr.get("provider") or "unbekannt", "as_of": fr.get("event_time"),
            "payload": {"price": qv.get("price"), "change_pct": qv.get("change_pct"),
                        "reference_close": qv.get("reference_close"), "currency": qv.get("currency"),
                        "freshness": fr.get("status"), "license": fr.get("license")}}


def recent_news(db: Session, instrument_id: int | None, days: int = 14, limit: int = 8) -> list[News]:
    since = utcnow() - timedelta(days=days)
    q = select(News).where(News.published_at >= since).order_by(News.published_at.desc()).limit(600)
    rows = list(db.scalars(q))
    if instrument_id is not None:
        rows = [n for n in rows if instrument_id in (n.instrument_ids or [])]

    def key(n: News):
        return ((n.relevance or 0.0), n.published_at or datetime.min)

    rows.sort(key=key, reverse=True)
    return rows[:limit]


def credibility(n: News) -> float | None:
    """Seriosität (0–100), falls F-NEWS sie liefert (Spalte oder relevance_factors)."""
    v = getattr(n, "credibility", None)
    if v is None:
        v = (n.relevance_factors or {}).get("credibility")
    v = num(v)
    if v is not None and 0 <= v <= 1:
        v = v * 100.0  # Skala 0..1 → 0..100
    return v


def credibility_label(n: News) -> str | None:
    lab = getattr(n, "credibility_label", None) or (n.relevance_factors or {}).get("credibility_label")
    if lab:
        return str(lab)
    v = credibility(n)
    if v is None:
        return "unbekannt"
    return "hoch" if v >= 70 else ("mittel" if v >= 40 else "niedrig")


OPINION_MEDIA = {"video", "social", "forum", "podcast"}
OPINION_PROVIDERS = {"youtube", "reddit", "podcast", "x", "twitter", "forum", "social"}


def media_type(n: News) -> str | None:
    return getattr(n, "media_type", None) or (n.relevance_factors or {}).get("media_type")


def is_opinion_media(n: News) -> bool:
    """Social/Video/Forum/Podcast-Inhalte gelten nur als Meinung bzw. Gerücht (Nachtrag §10)."""
    return (media_type(n) or "").lower() in OPINION_MEDIA or (n.provider or "").lower() in OPINION_PROVIDERS


def min_credibility_for_signals() -> float:
    from .. import settings_store

    cfg = settings_store.get("credibility") or {}
    v = num(cfg.get("min_score_for_signals")) if isinstance(cfg, dict) else None
    if v is not None and 0 < v <= 1:
        v *= 100.0
    return 40.0 if v is None else v
