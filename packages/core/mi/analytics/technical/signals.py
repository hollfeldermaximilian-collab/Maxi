"""Signalerkennung (Kap. 07).

Status je Signal:
* `provisorisch`  – auf einer noch laufenden (unvollständigen) Kerze; nie als bestätigt verwenden.
* `aufwaermphase` – Indikator noch nicht eingeschwungen (zu wenig Historie).
* `bestaetigt`    – auf abgeschlossener Kerze mit ausreichender Historie.
Alle Berechnungen sind kausal: das Signal auf Kerze i nutzt nur Daten bis einschließlich i.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from ..fmt import de, pc  # noqa: F401
from . import indicators as ind
from . import levels, patterns

KIND_LABELS = {
    "rsi_oversold": "RSI überverkauft",
    "rsi_overbought": "RSI überkauft",
    "rsi_exit_oversold": "RSI verlässt überverkauften Bereich",
    "rsi_exit_overbought": "RSI verlässt überkauften Bereich",
    "macd_cross_up": "MACD kreuzt Signallinie nach oben",
    "macd_cross_down": "MACD kreuzt Signallinie nach unten",
    "golden_cross": "Golden Cross (SMA 50 über SMA 200)",
    "death_cross": "Death Cross (SMA 50 unter SMA 200)",
    "bb_break_upper": "Schluss über oberem Bollinger-Band",
    "bb_break_lower": "Schluss unter unterem Bollinger-Band",
    "bb_squeeze": "Bollinger-Squeeze (geringe Bandbreite)",
    "breakout_resistance": "Ausbruch über Widerstand",
    "breakdown_support": "Bruch der Unterstützung",
    "divergence_bull": "Bullische RSI-Divergenz (Kandidat)",
    "divergence_bear": "Bärische RSI-Divergenz (Kandidat)",
    "pattern:double_top": "Doppeltop (Kandidat)",
    "pattern:double_bottom": "Doppelboden (Kandidat)",
    "pattern:head_shoulders": "Kopf-Schulter (Kandidat)",
    "pattern:inverse_head_shoulders": "Inverse Kopf-Schulter (Kandidat)",
}


def compute_indicators(df: pd.DataFrame, p: dict, intraday: bool = False, session: pd.Series | None = None) -> dict:
    c = df["close"].astype(float)
    out: dict = {
        "rsi": ind.rsi(c, p["rsi_period"]),
        "macd": ind.macd(c, p["macd_fast"], p["macd_slow"], p["macd_signal"]),
        "bb": ind.bollinger(c, p["bb_period"], p["bb_k"]),
        "atr": ind.atr(df, p["atr_period"]) if len(df) else pd.Series(dtype=float),
        "momentum": ind.momentum(c, p["momentum_period"]),
    }
    for n in p["sma_periods"]:
        out[f"sma{n}"] = ind.sma(c, n)
    for n in p["ema_periods"]:
        out[f"ema{n}"] = ind.ema(c, n)
    if 50 not in p["sma_periods"]:
        out["sma50"] = ind.sma(c, 50)
    if 200 not in p["sma_periods"]:
        out["sma200"] = ind.sma(c, 200)
    if intraday and "volume" in df:
        out["vwap"] = ind.vwap(df, session)
    return out


def _status(df: pd.DataFrame, i: int, warmup: int) -> str:
    if not bool(df["complete"].iloc[i]):
        return "provisorisch"
    if i + 1 < warmup:
        return "aufwaermphase"
    return "bestaetigt"


def _cross_up(a: pd.Series, b: pd.Series | float, i: int) -> bool:
    bp = b if isinstance(b, float) else b.iloc[i - 1]
    bc = b if isinstance(b, float) else b.iloc[i]
    ap, ac = a.iloc[i - 1], a.iloc[i]
    if any(pd.isna(x) for x in (ap, ac, bp, bc)):
        return False
    return ap <= bp and ac > bc


def _cross_down(a: pd.Series, b: pd.Series | float, i: int) -> bool:
    bp = b if isinstance(b, float) else b.iloc[i - 1]
    bc = b if isinstance(b, float) else b.iloc[i]
    ap, ac = a.iloc[i - 1], a.iloc[i]
    if any(pd.isna(x) for x in (ap, ac, bp, bc)):
        return False
    return ap >= bp and ac < bc


def detect(df: pd.DataFrame, p: dict, ind_values: dict | None = None, scan: int = 5,
           include_patterns: bool = True) -> list[dict]:
    """Signale auf den letzten `scan` Kerzen."""
    n = len(df)
    if n < 3:
        return []
    iv = ind_values or compute_indicators(df, p)
    rsi, macd, bb, atr = iv["rsi"], iv["macd"], iv["bb"], iv["atr"]
    sma50, sma200 = iv.get("sma50"), iv.get("sma200")
    close = df["close"].astype(float)
    wu = {
        "rsi": ind.warmup_bars("rsi", p), "macd": ind.warmup_bars("macd", p),
        "bb": ind.warmup_bars("bollinger", p), "sma200": 200, "atr": ind.warmup_bars("atr", p),
    }
    out: list[dict] = []

    def add(i: int, kind: str, direction: int, strength: float, warmup: int, explanation: str, **details):
        out.append({
            "kind": kind, "label": KIND_LABELS.get(kind, kind), "direction": direction,
            "strength": round(float(max(0.05, min(1.0, strength))), 3),
            "status": _status(df, i, warmup), "bar_ts": df.index[i], "explanation": explanation,
            "details": details,
        })

    lo_os, hi_ob = float(p["rsi_oversold"]), float(p["rsi_overbought"])
    for i in range(max(1, n - scan), n):
        r = rsi.iloc[i]
        if _cross_down(rsi, lo_os, i):
            add(i, "rsi_oversold", 1, (lo_os - r) / lo_os + 0.4, wu["rsi"],
                f"RSI({p['rsi_period']}) fällt auf {de(r, 1)} unter {lo_os:g} – überverkauft; Erholung möglich, keine Bestätigung.",
                rsi=r)
        if _cross_up(rsi, hi_ob, i):
            add(i, "rsi_overbought", -1, (r - hi_ob) / (100 - hi_ob) + 0.4, wu["rsi"],
                f"RSI({p['rsi_period']}) steigt auf {de(r, 1)} über {hi_ob:g} – überkauft; Rücksetzergefahr.", rsi=r)
        if _cross_up(rsi, lo_os, i):
            add(i, "rsi_exit_oversold", 1, 0.5, wu["rsi"],
                f"RSI kehrt mit {de(r, 1)} über {lo_os:g} zurück – mögliche Bodenbildung.", rsi=r)
        if _cross_down(rsi, hi_ob, i):
            add(i, "rsi_exit_overbought", -1, 0.5, wu["rsi"],
                f"RSI fällt mit {de(r, 1)} unter {hi_ob:g} zurück – nachlassendes Momentum.", rsi=r)
        a = atr.iloc[i] if len(atr) > i and not pd.isna(atr.iloc[i]) else None
        if _cross_up(macd["macd"], macd["signal"], i):
            h = macd["hist"].iloc[i]
            add(i, "macd_cross_up", 1, 0.4 + (abs(h) / a if a else 0.2), wu["macd"],
                "MACD-Linie kreuzt die Signallinie von unten – Momentum dreht nach oben.", hist=h)
        if _cross_down(macd["macd"], macd["signal"], i):
            h = macd["hist"].iloc[i]
            add(i, "macd_cross_down", -1, 0.4 + (abs(h) / a if a else 0.2), wu["macd"],
                "MACD-Linie kreuzt die Signallinie von oben – Momentum dreht nach unten.", hist=h)
        if sma50 is not None and sma200 is not None:
            if _cross_up(sma50, sma200, i):
                add(i, "golden_cross", 1, 0.7, wu["sma200"], "SMA 50 kreuzt SMA 200 von unten (Golden Cross).")
            if _cross_down(sma50, sma200, i):
                add(i, "death_cross", -1, 0.7, wu["sma200"], "SMA 50 kreuzt SMA 200 von oben (Death Cross).")
        if _cross_up(close, bb["upper"], i):
            add(i, "bb_break_upper", 1, 0.45, wu["bb"],
                "Schlusskurs über dem oberen Bollinger-Band – starke Bewegung, aber kurzfristig gedehnt.")
        if _cross_down(close, bb["lower"], i):
            add(i, "bb_break_lower", -1, 0.45, wu["bb"],
                "Schlusskurs unter dem unteren Bollinger-Band – starker Abgabedruck, kurzfristig gedehnt.")
        w = bb["width"]
        if i >= 120 and not pd.isna(w.iloc[i]):
            win = w.iloc[i - 119:i + 1]
            prev_min = w.iloc[i - 120:i].min()
            if w.iloc[i] <= win.min() and not (w.iloc[i - 1] <= prev_min):
                add(i, "bb_squeeze", 0, 0.4, max(wu["bb"], 120),
                    "Bollinger-Bandbreite auf 120-Kerzen-Tief – Ausbruch in beide Richtungen möglich.",
                    width=w.iloc[i])
        # Ausbrüche über/unter Niveaus, die NUR aus Daten vor Kerze i bestimmt wurden (kausal)
        if i >= 30:
            past = df.iloc[:i]
            lv = levels.support_resistance(past, k=int(p["swing_k"]))
            for res in lv["resistance"][:1]:
                if close.iloc[i - 1] <= res["price"] < close.iloc[i]:
                    add(i, "breakout_resistance", 1, 0.45 + 0.1 * min(res["touches"], 4), 30,
                        f"Schluss über Widerstand {de(res['price'], 2)} ({res['touches']} Berührungen).",
                        level=res["price"], touches=res["touches"])
            for sup in lv["support"][:1]:
                if close.iloc[i - 1] >= sup["price"] > close.iloc[i]:
                    add(i, "breakdown_support", -1, 0.45 + 0.1 * min(sup["touches"], 4), 30,
                        f"Schluss unter Unterstützung {de(sup['price'], 2)} ({sup['touches']} Berührungen).",
                        level=sup["price"], touches=sup["touches"])
    out.extend(divergences(df, rsi, p, wu["rsi"], scan=scan))
    if include_patterns:
        complete = df[df["complete"].astype(bool)]
        for pat in patterns.detect(complete, k=int(p["swing_k"])):
            ts = pat.pop("ts")
            i = df.index.get_loc(ts)
            status = "bestaetigt" if pat.get("confirmed_break") else "provisorisch"  # nur abgeschlossene Kerzen
            out.append({"kind": pat["kind"], "label": KIND_LABELS.get(pat["kind"], pat["kind"]),
                        "direction": pat["direction"], "strength": pat["confidence"],
                        "status": status if i + 1 >= 4 * int(p["swing_k"]) else "aufwaermphase",
                        "bar_ts": ts, "explanation": pat["explanation"],
                        "details": {k: v for k, v in pat.items() if k not in ("kind", "direction", "explanation")}})
    return out


def divergences(df: pd.DataFrame, rsi: pd.Series, p: dict, warmup: int, lookback: int = 80,
                scan: int = 5) -> list[dict]:
    """RSI-Divergenzen zwischen aufeinanderfolgenden bestätigten Swings (Kandidaten).

    Zeitstempel ist die Kerze, an der der zweite Swing bestätigt ist (Swing + k) – vorher ist die
    Divergenz nicht bekannt (kein Lookahead). Gemeldet werden Bestätigungen in den letzten `scan` Kerzen.
    """
    k = int(p["swing_k"])
    n = len(df)
    first = max(0, n - scan - k - lookback - k)
    sub = df.iloc[first:]
    sw = levels.swings(sub, k)
    out = []
    for kind_sw, kind, direction in (("low", "divergence_bull", 1), ("high", "divergence_bear", -1)):
        pts = [s for s in sw if s["kind"] == kind_sw]
        for a, b in zip(pts, pts[1:], strict=False):
            ia, ib = a["i"] + first, b["i"] + first
            c = ib + k
            if c < n - scan or c >= n or ib - ia > lookback:
                continue
            ra, rb = rsi.iloc[ia], rsi.iloc[ib]
            if np.isnan(ra) or np.isnan(rb):
                continue
            if direction > 0 and b["price"] < a["price"] and rb > ra:
                text = (f"Tieferes Kurstief ({de(b['price'], 2)} < {de(a['price'], 2)}) bei höherem RSI "
                        f"({de(rb, 1)} > {de(ra, 1)}) – nachlassender Verkaufsdruck (Kandidat).")
            elif direction < 0 and b["price"] > a["price"] and rb < ra:
                text = (f"Höheres Kurshoch ({de(b['price'], 2)} > {de(a['price'], 2)}) bei tieferem RSI "
                        f"({de(rb, 1)} < {de(ra, 1)}) – nachlassende Kaufkraft (Kandidat).")
            else:
                continue
            out.append({"kind": kind, "label": KIND_LABELS[kind], "direction": direction, "strength": 0.5,
                        "status": _status(df, c, max(warmup, ib + 1)), "bar_ts": df.index[c], "explanation": text,
                        "details": {"candidate": True, "swing_ts": df.index[ib], "previous_swing_ts": df.index[ia]}})
    return out
