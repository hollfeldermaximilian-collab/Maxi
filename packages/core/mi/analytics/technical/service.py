"""Technik-Dienste: Snapshot, Einstiegsstatus, Faktor-Score, Chart-Overlays, Signalpersistenz."""
from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone

import numpy as np
import pandas as pd
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ...data import read
from ...models import Signal, utcnow
from ...scoring.types import FactorScore
from ...util import clean
from ..fmt import de, pc  # noqa: F401
from . import levels, timeframes
from .params import LIB_VERSION, resolve
from .signals import compute_indicators, detect

LOOKBACK = {"1m": timedelta(days=4), "5m": timedelta(days=20), "15m": timedelta(days=45),
            "1h": timedelta(days=120), "4h": timedelta(days=365), "1d": timedelta(days=1000),
            "1w": timedelta(days=365 * 12), "1mo": None}

ENTRY_LABELS = {
    "attraktiv": "Attraktiv",
    "ruecksetzer_abwarten": "Rücksetzer abwarten",
    "bestaetigung_abwarten": "Bestätigung abwarten",
    "beobachten": "Beobachten",
    "keine_gelegenheit": "Keine Gelegenheit",
}
BULLISH_CONFIRM = {"macd_cross_up", "rsi_exit_oversold", "divergence_bull", "golden_cross", "breakout_resistance",
                   "pattern:double_bottom", "pattern:inverse_head_shoulders"}
BEARISH_CONFIRM = {"macd_cross_down", "rsi_exit_overbought", "divergence_bear", "death_cross", "breakdown_support",
                   "pattern:double_top", "pattern:head_shoulders"}


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _f(x) -> float | None:
    try:
        v = float(x)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(v) or math.isinf(v) else v


def _mic(inst) -> str | None:
    if inst is None:
        return None
    if inst.asset_class == "crypto":
        return "CRYPTO"
    if inst.asset_class == "fx":
        return "FX"
    return inst.mic


def _session_keys(df: pd.DataFrame, mic: str | None) -> pd.Series:
    """Handelstag je Kerze (lokale Börsenzeit) für den Sitzungs-VWAP."""
    tzname = "UTC"
    cal = timeframes._calendar_for(mic)
    if cal is not None:
        tzname = str(cal.tz)
    idx = pd.DatetimeIndex(df.index).tz_localize("UTC").tz_convert(tzname)
    return pd.Series(idx.date, index=df.index)


def _last_complete(df: pd.DataFrame) -> int | None:
    comp = np.where(df["complete"].astype(bool).to_numpy())[0]
    return int(comp[-1]) if len(comp) else None


def trend_state(close: float, s20, s50, s200, s50_prev) -> dict:
    slope = None if s50 is None or s50_prev is None else (s50 - s50_prev)
    if s200 is not None and s50 is not None:
        if close > s200 and s50 >= s200:
            d = "aufwaerts"
        elif close < s200 and s50 < s200:
            d = "abwaerts"
        else:
            d = "seitwaerts"
    elif s50 is not None and slope is not None:
        d = "aufwaerts" if close > s50 and slope > 0 else ("abwaerts" if close < s50 and slope < 0 else "seitwaerts")
    else:
        d = "unbekannt"
    texts = {"aufwaerts": "Aufwärtstrend", "abwaerts": "Abwärtstrend", "seitwaerts": "Seitwärts/uneinheitlich",
             "unbekannt": "Trend nicht bestimmbar (zu wenig Historie)"}
    return {"direction": d, "label": texts[d], "sma50_slope": slope}


def entry_status(df: pd.DataFrame, iv: dict, p: dict, lv: dict, sigs: list[dict]) -> dict:
    """Regelbasierte Einstiegs-Einordnung auf der letzten ABGESCHLOSSENEN Kerze."""
    j = _last_complete(df)
    reasons: list[str] = []
    if j is None or j < 30:
        return {"status": "beobachten", "label": ENTRY_LABELS["beobachten"],
                "reasons": ["Zu wenig abgeschlossene Kerzen für eine belastbare Einordnung."], "data_sufficient": False}
    c = float(df["close"].iloc[j])
    g = lambda key: _f(iv[key].iloc[j]) if key in iv else None  # noqa: E731
    s20, s50, s200 = g("sma20"), g("sma50"), g("sma200")
    s50_prev = _f(iv["sma50"].iloc[j - 10]) if j >= 10 and "sma50" in iv else None
    r = _f(iv["rsi"].iloc[j])
    h = _f(iv["macd"]["hist"].iloc[j])
    h_prev = _f(iv["macd"]["hist"].iloc[j - 1]) if j >= 1 else None
    a = _f(iv["atr"].iloc[j]) if len(iv["atr"]) > j else None
    upper = _f(iv["bb"]["upper"].iloc[j])
    tr = trend_state(c, s20, s50, s200, s50_prev)
    if r is None or s50 is None:
        return {"status": "beobachten", "label": ENTRY_LABELS["beobachten"],
                "reasons": ["Indikatoren noch in der Aufwärmphase."], "data_sufficient": False}
    last_ts = df.index[j]
    recent = [s for s in sigs if s["bar_ts"] <= last_ts and s["bar_ts"] >= df.index[max(0, j - 5)]]
    bull_conf = [s for s in recent if s["kind"] in BULLISH_CONFIRM and s["status"] == "bestaetigt"]
    bear_conf = [s for s in recent if s["kind"] in BEARISH_CONFIRM and s["status"] == "bestaetigt"]
    provisional_bull = [s for s in sigs if s["status"] == "provisorisch" and s["direction"] > 0
                        and s["bar_ts"] >= df.index[max(0, j - 5)]]
    extended = (r >= float(p["rsi_overbought"])) or (upper is not None and c > upper) or \
               (a and s20 is not None and (c - s20) / a > 2.5)
    res = lv.get("resistance") or []
    sup = lv.get("support") or []
    near_res = bool(res and a and 0 <= res[0]["price"] - c <= 0.5 * a)
    near_sup = bool(sup and a and 0 <= c - sup[0]["price"] <= 1.0 * a)
    reasons.append(f"{tr['label']} (Schluss {de(c, 2)}" + (f", SMA 50 {de(s50, 2)}" if s50 else "") +
                   (f", SMA 200 {de(s200, 2)}" if s200 else "") + ").")
    reasons.append(f"RSI {de(r, 1)}; MACD-Histogramm {de(h, 3, sign=True)}" if h is not None else f"RSI {de(r, 1)}")
    up, down = tr["direction"] == "aufwaerts", tr["direction"] == "abwaerts"
    breakout = any(s["kind"] == "breakout_resistance" for s in bull_conf)
    if up and extended:
        status = "ruecksetzer_abwarten"
        reasons.append("Kurs kurzfristig überdehnt (RSI hoch bzw. über oberem Band/weit über SMA 20) – "
                       "Rücksetzer in Richtung Unterstützung abwarten.")
    elif up and near_res and not breakout:
        status = "bestaetigung_abwarten"
        reasons.append(f"Kurs testet Widerstand bei {de(res[0]['price'], 2)} – Ausbruch auf Schlusskursbasis abwarten.")
    elif up and h is not None and (h > 0 or (h_prev is not None and h > h_prev)) and 40 <= r < float(p["rsi_overbought"]):
        status = "attraktiv"
        reasons.append("Trend intakt, Momentum positiv, nicht überdehnt.")
        if sup:
            reasons.append(f"Nächste Unterstützung {de(sup[0]['price'], 2)} als Orientierung für das Risiko.")
    elif up:
        status = "bestaetigung_abwarten" if not near_sup else "attraktiv"
        reasons.append("Rücksetzer im Aufwärtstrend nahe Unterstützung." if near_sup else
                       "Rücksetzer im Aufwärtstrend – Wiederanstieg des Momentums abwarten.")
    elif down and (bull_conf or provisional_bull or
                   (r < float(p["rsi_oversold"]) and h is not None and h_prev is not None and h > h_prev)):
        status = "bestaetigung_abwarten"
        reasons.append("Mögliche Bodenbildung im Abwärtstrend (Umkehrsignal bzw. überverkauft bei nachlassendem "
                       "Abwärtsmomentum) – Trendwende ist nicht bestätigt.")
    elif down:
        status = "keine_gelegenheit"
        reasons.append("Abwärtstrend ohne Umkehrsignal.")
    elif breakout:
        status = "attraktiv"
        reasons.append("Bestätigter Ausbruch über einen Widerstand aus einer Seitwärtsphase.")
    elif bear_conf:
        status = "keine_gelegenheit"
        reasons.append("Bärische Signale in einer Seitwärtsphase.")
    else:
        status = "beobachten"
        reasons.append("Kein eindeutiges Bild – beobachten.")
    if not bool(df["complete"].iloc[-1]):
        reasons.append("Die laufende Kerze ist noch nicht abgeschlossen und wurde nicht berücksichtigt.")
    return {"status": status, "label": ENTRY_LABELS[status], "reasons": reasons, "data_sufficient": True,
            "trend": tr}


def _load(db: Session, iid: int, tf: str, now: datetime, extra: timedelta | None = None):
    inst = read.instrument(db, iid)
    look = LOOKBACK.get(tf)
    start = None if look is None else now - look - (extra or timedelta(0))
    return inst, timeframes.load(db, iid, tf, start=start, mic=_mic(inst), now=now)


def snapshot(db: Session, iid: int, timeframe: str = "1d", params: dict | None = None,
             now: datetime | None = None) -> dict:
    """Technischer Gesamtbefund (Kap. 07). Wirft ValueError bei ungültigen Parametern."""
    tf = timeframes.normalize(timeframe)
    p = resolve(params)
    now = now or _now()
    inst, loaded = _load(db, iid, tf, now)
    base = {"instrument_id": iid, "timeframe": tf, "lib_version": LIB_VERSION, "params": p,
            "source_interval": loaded.source_interval, "aggregated": loaded.aggregated, "note": loaded.note,
            "disclaimer": "Regelbasierte technische Einordnung – keine Anlageberatung."}
    df = loaded.df
    if inst is None:
        return {**base, "available": False, "reason": "Instrument unbekannt"}
    if df.empty:
        return {**base, "available": False, "reason": loaded.note or "Keine Kursdaten vorhanden"}
    intraday = tf in timeframes.INTRADAY
    iv = compute_indicators(df, p, intraday=intraday, session=_session_keys(df, _mic(inst)) if intraday else None)
    sigs = detect(df, p, iv, scan=10)
    j = _last_complete(df)
    comp = df.iloc[: (j + 1)] if j is not None else df.iloc[:0]
    k = int(p["swing_k"])
    lv = levels.support_resistance(comp, k=k) if len(comp) else {"support": [], "resistance": []}
    entry = entry_status(df, iv, p, lv, sigs)
    last = len(df) - 1

    def val(series, i):
        return _f(series.iloc[i]) if i is not None and len(series) > i else None

    def latest_at(i):
        if i is None:
            return None
        out = {"ts": df.index[i], "close": _f(df["close"].iloc[i]), "rsi": val(iv["rsi"], i),
               "macd": val(iv["macd"]["macd"], i), "macd_signal": val(iv["macd"]["signal"], i),
               "macd_hist": val(iv["macd"]["hist"], i), "bb_upper": val(iv["bb"]["upper"], i),
               "bb_mid": val(iv["bb"]["mid"], i), "bb_lower": val(iv["bb"]["lower"], i),
               "bb_pct_b": val(iv["bb"]["pct_b"], i), "bb_width": val(iv["bb"]["width"], i),
               "atr": val(iv["atr"], i), "momentum": val(iv["momentum"], i)}
        if out["atr"] and out["close"]:
            out["atr_pct"] = out["atr"] / out["close"] * 100
        for key in iv:
            if key.startswith(("sma", "ema")) or key == "vwap":
                out[key] = val(iv[key], i)
        return out

    from .indicators import warmup_bars
    n_complete = (j + 1) if j is not None else 0
    warm = {name: n_complete >= warmup_bars(name, p) for name in ("rsi", "macd", "atr", "bollinger")}
    warm["sma200"] = n_complete >= 200
    result = {
        **base,
        "available": True,
        "instrument": {"id": inst.id, "ticker": inst.ticker, "name": inst.name, "asset_class": inst.asset_class},
        "bars": len(df),
        "as_of": df.index[j] if j is not None else None,
        "last_bar_complete": bool(df["complete"].iloc[-1]),
        "latest": latest_at(j),
        "current": latest_at(last) if last != j else None,
        "warmed_up": warm,
        "trend": entry.get("trend"),
        "levels": lv,
        "fibonacci": levels.fibonacci(comp, k=k) if len(comp) else None,
        "trendlines": levels.trendlines(comp, k=k) if len(comp) else [],
        "volume_profile": levels.volume_profile(comp.iloc[-500:], tf if tf != "4h" else "4h"),
        "signals": sorted(sigs, key=lambda s: s["bar_ts"], reverse=True),
        "entry": {k2: v for k2, v in entry.items() if k2 != "trend"},
    }
    # Kompatibilitätsfelder für Verbraucher (F-RANKING Ideen, F-AI, F-PORTFOLIO Journal)
    result["entry_status"] = entry.get("status")
    result["indicators"] = result["latest"] or {}
    result["support_resistance"] = ([{"kind": "support", **x} for x in lv.get("support", [])]
                                    + [{"kind": "resistance", **x} for x in lv.get("resistance", [])])
    return clean(result)


def _unix(ts) -> int:
    return int(pd.Timestamp(ts).tz_localize("UTC").timestamp()) if pd.Timestamp(ts).tzinfo is None \
        else int(pd.Timestamp(ts).timestamp())


def overlays(db: Session, iid: int, timeframe: str = "1d", params: dict | None = None,
             start: datetime | None = None, end: datetime | None = None, now: datetime | None = None) -> dict:
    """Indikator-Zeitreihen für den Chart (inkl. Vorlauf für die Aufwärmphase)."""
    tf = timeframes.normalize(timeframe)
    p = resolve(params)
    now = now or _now()
    inst = read.instrument(db, iid)
    warm = timedelta(days=0)
    if start is not None:
        step = {"1m": 1, "5m": 5, "15m": 15, "1h": 60, "4h": 240}.get(tf)
        n_warm = max(250, 3 * int(p["macd_slow"]) + int(p["macd_signal"]))
        warm = timedelta(minutes=step * n_warm * 2) if step else timedelta(days=int(n_warm * 1.6) * (7 if tf == "1w" else 30 if tf == "1mo" else 1))
    loaded = timeframes.load(db, iid, tf, start=(start - warm) if start else None, end=end, mic=_mic(inst), now=now)
    df = loaded.df
    if df.empty:
        return {"timeframe": tf, "available": False, "series": {}}
    intraday = tf in timeframes.INTRADAY
    iv = compute_indicators(df, p, intraday=intraday, session=_session_keys(df, _mic(inst)) if intraday else None)
    mask = df.index >= start if start is not None else np.ones(len(df), dtype=bool)
    times = [_unix(t) for t in df.index[mask]]

    def line(s: pd.Series):
        return [{"time": t, "value": _f(v)} for t, v in zip(times, s[mask], strict=False) if _f(v) is not None]

    series: dict = {k: line(v) for k, v in iv.items() if isinstance(v, pd.Series) and (k.startswith(("sma", "ema")) or k in ("rsi", "atr", "momentum", "vwap"))}
    bb = iv["bb"][mask]
    series["bollinger"] = [{"time": t, "upper": _f(u), "mid": _f(m), "lower": _f(lo)}
                           for t, u, m, lo in zip(times, bb["upper"], bb["mid"], bb["lower"], strict=False) if _f(m) is not None]
    md = iv["macd"][mask]
    series["macd"] = [{"time": t, "macd": _f(a), "signal": _f(b), "hist": _f(c)}
                      for t, a, b, c in zip(times, md["macd"], md["signal"], md["hist"], strict=False) if _f(a) is not None]
    return clean({"timeframe": tf, "available": True, "lib_version": LIB_VERSION, "params": p, "series": series})


def persist_signals(db: Session, iid: int, timeframe: str, sigs: list[dict], window_start: datetime | None) -> int:
    """Upsert nach (instrument, timeframe, kind, bar_ts); verworfene provisorische Signale werden entfernt."""
    tf = timeframes.normalize(timeframe)
    seen = set()
    changed = 0
    for s in sigs:
        ts = pd.Timestamp(s["bar_ts"]).to_pydatetime()
        key = (s["kind"], ts)
        if key in seen:
            continue
        seen.add(key)
        row = db.scalar(select(Signal).where(Signal.instrument_id == iid, Signal.timeframe == tf,
                                             Signal.kind == s["kind"], Signal.bar_ts == ts))
        if row is None:
            db.add(Signal(instrument_id=iid, timeframe=tf, kind=s["kind"], direction=int(s["direction"]),
                          strength=float(s["strength"]), status=s["status"], bar_ts=ts, detected_at=utcnow(),
                          explanation=s["explanation"], details=clean(s.get("details") or {}), lib_version=LIB_VERSION))
            changed += 1
        elif row.status != s["status"] and row.status != "bestaetigt":
            row.status = s["status"]
            row.explanation = s["explanation"]
            row.details = clean(s.get("details") or {})
            changed += 1
    if window_start is not None:
        stale = list(db.scalars(select(Signal).where(Signal.instrument_id == iid, Signal.timeframe == tf,
                                                     Signal.status == "provisorisch", Signal.bar_ts >= window_start)))
        for row in stale:
            if (row.kind, row.bar_ts) not in seen:
                db.execute(delete(Signal).where(Signal.id == row.id))
                changed += 1
    db.flush()
    return changed


def run_for_instrument(db: Session, iid: int, timeframes_: list[str], now: datetime | None = None) -> dict:
    """Job-Einheit: Snapshot berechnen, Signale speichern, Snapshot-Cache aktualisieren."""
    from ...models_instrument import TechnicalSnapshot

    now = now or _now()
    out = {}
    for tf in timeframes_:
        snap = snapshot(db, iid, tf, now=now)
        if not snap.get("available"):
            out[tf] = "keine_daten"
            continue
        sigs = snap["signals"]
        for s in sigs:
            s["bar_ts"] = pd.Timestamp(s["bar_ts"].rstrip("Z")).to_pydatetime() if isinstance(s["bar_ts"], str) else s["bar_ts"]
        window = min((s["bar_ts"] for s in sigs), default=None)
        n = persist_signals(db, iid, tf, sigs, window)
        row = db.get(TechnicalSnapshot, (iid, timeframes.normalize(tf)))
        as_of = pd.Timestamp(snap["as_of"].rstrip("Z")).to_pydatetime() if snap.get("as_of") else None
        compact = {k: snap[k] for k in ("latest", "trend", "entry", "levels", "warmed_up", "last_bar_complete")}
        if row is None:
            db.add(TechnicalSnapshot(instrument_id=iid, timeframe=timeframes.normalize(tf), as_of=as_of,
                                     computed_at=utcnow(), lib_version=LIB_VERSION,
                                     entry_status=snap["entry"]["status"], data=compact))
        else:
            row.as_of, row.computed_at, row.lib_version = as_of, utcnow(), LIB_VERSION
            row.entry_status, row.data = snap["entry"]["status"], compact
        out[tf] = n
    db.flush()
    return out


# --------------------------------------------------------------------------- Faktor-Score
def _lin(x: float | None, x0: float, x1: float) -> float | None:
    """Lineare Abbildung x0→0, x1→100 (geklemmt)."""
    if x is None:
        return None
    t = (x - x0) / (x1 - x0)
    return float(max(0.0, min(100.0, t * 100.0)))


def factor_score(db: Session, iid: int, now: datetime | None = None) -> FactorScore | None:
    """Technik-Faktor 0..100 aus Tageskerzen (nur abgeschlossene Kerzen). None bei < 60 Kerzen."""
    now = now or _now()
    inst, loaded = _load(db, iid, "1d", now)
    df = loaded.df
    if inst is None or df.empty:
        return None
    df = df[df["complete"].astype(bool)]
    if len(df) < 60:
        return None
    p = resolve(None)
    iv = compute_indicators(df, p)
    j = len(df) - 1
    c = float(df["close"].iloc[j])
    s20, s50, s200 = (_f(iv[k].iloc[j]) for k in ("sma20", "sma50", "sma200"))
    s50_prev = _f(iv["sma50"].iloc[j - 20]) if j >= 20 else None
    # Trend
    parts, weights = [], []
    if s200 is not None:
        parts += [100.0 if c > s200 else 0.0, 100.0 if (s50 or 0) > s200 else 0.0]
        weights += [25, 20]
    if s50 is not None:
        parts.append(100.0 if c > s50 else 0.0)
        weights.append(15)
    if s50 is not None and s50_prev is not None:
        parts.append(100.0 if s50 > s50_prev else 0.0)
        weights.append(15)
    if s20 is not None:
        parts.append(100.0 if c > s20 else 0.0)
        weights.append(10)
    win = df["close"].iloc[-252:]
    hi, lo = float(win.max()), float(win.min())
    pos52 = (c - lo) / (hi - lo) * 100 if hi > lo else 50.0
    parts.append(pos52)
    weights.append(15)
    trend = float(np.average(parts, weights=weights))
    # Momentum
    roc63 = (c / float(df["close"].iloc[j - 63]) - 1) * 100 if j >= 63 else None
    roc126 = (c / float(df["close"].iloc[j - 126]) - 1) * 100 if j >= 126 else None
    r = _f(iv["rsi"].iloc[j])
    mparts = [v for v in (_lin(roc63, -20, 30), _lin(roc126, -30, 45)) if v is not None]
    if r is not None:
        rs = 80 if 50 <= r < 65 else 60 if 65 <= r < 75 else 40 if r >= 75 else 55 if r >= 40 else 35 if r >= 30 else 25
        mparts.append(float(rs))
    momentum = float(np.mean(mparts)) if mparts else 50.0
    h = _f(iv["macd"]["hist"].iloc[j])
    hp = _f(iv["macd"]["hist"].iloc[j - 1])
    if h is None or hp is None:
        macd_s = None
    else:
        macd_s = 75.0 if h > 0 and h >= hp else 60.0 if h > 0 else 45.0 if h > hp else 25.0
    comps = [(trend, 0.45), (momentum, 0.35)] + ([(macd_s, 0.20)] if macd_s is not None else [])
    score = sum(v * w for v, w in comps) / sum(w for _, w in comps)
    tr = trend_state(c, s20, s50, s200, s50_prev)
    as_of = df.index[j].to_pydatetime()
    src = "Kurshistorie (Tageskerzen)"
    metrics = [
        {"name": "Schlusskurs", "value": c, "unit": inst.currency, "source": src, "as_of": as_of},
        {"name": "SMA 50", "value": s50, "unit": inst.currency, "source": src, "as_of": as_of},
        {"name": "SMA 200", "value": s200, "unit": inst.currency, "source": src, "as_of": as_of},
        {"name": "RSI 14", "value": r, "unit": None, "source": src, "as_of": as_of},
        {"name": "Momentum 3 M", "value": roc63, "unit": "%", "source": src, "as_of": as_of},
        {"name": "Momentum 6 M", "value": roc126, "unit": "%", "source": src, "as_of": as_of},
        {"name": "Position in 52-Wochen-Spanne", "value": pos52, "unit": "%", "source": src, "as_of": as_of},
        {"name": "MACD-Histogramm", "value": h, "unit": None, "source": src, "as_of": as_of},
    ]
    bits = [tr["label"]]
    if roc63 is not None:
        bits.append(f"Momentum 3 M {de(roc63, 1, sign=True)} %")
    if r is not None:
        bits.append(f"RSI {de(r, 0)}")
    reason = ", ".join(bits) + "."
    return FactorScore(score=round(float(score), 2), reason=reason,
                       metrics=[clean(m) for m in metrics if m["value"] is not None],
                       confidence=round(min(1.0, len(df) / 250), 2), as_of=as_of)
