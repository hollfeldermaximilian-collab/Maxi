"""Chartmuster als heuristische KANDIDATEN (Kap. 07) – keine bestätigten Formationen.

Jeder Treffer trägt `candidate: True`, eine Konfidenz 0..1 und eine Beschreibung.
"""
from __future__ import annotations

from ..fmt import de, pc  # noqa: F401

import numpy as np
import pandas as pd

from .levels import swings


def _close(a: float, b: float, tol: float) -> bool:
    return abs(a - b) <= tol * max(abs(a), abs(b))


def _break_index(close: np.ndarray, start: int, neck: float, direction: int) -> int | None:
    """Erste Kerze nach `start`, deren Schluss die Nackenlinie durchbricht (direction −1: darunter, +1: darüber)."""
    for j in range(start + 1, len(close)):
        if (direction < 0 and close[j] < neck) or (direction > 0 and close[j] > neck):
            return j
    return None


def _stamp(sub: pd.DataFrame, swing_i: int, k: int, neck: float, direction: int) -> tuple[pd.Timestamp, bool, pd.Timestamp]:
    """Zeitstempel, ab dem das Muster bekannt ist: Bestätigung des letzten Swings (i+k) bzw. späterer Bruch."""
    close = sub["close"].astype(float).to_numpy()
    known = swing_i + k
    brk = _break_index(close, swing_i, neck, direction)
    at = max(brk, known) if brk is not None else known
    return sub.index[at], brk is not None, sub.index[swing_i]


def double_top_bottom(df: pd.DataFrame, k: int = 5, tol: float = 0.02, lookback: int = 120) -> list[dict]:
    sub = df.iloc[-lookback:]
    sw = swings(sub, k)
    out = []
    highs = [s for s in sw if s["kind"] == "high"]
    lows = [s for s in sw if s["kind"] == "low"]
    if len(highs) >= 2:
        a, b = highs[-2], highs[-1]
        between = [s for s in lows if a["i"] < s["i"] < b["i"]]
        if _close(a["price"], b["price"], tol) and between and b["i"] - a["i"] >= 2 * k:
            neck = min(s["price"] for s in between)
            depth = (min(a["price"], b["price"]) - neck) / neck
            if depth > 0.03:
                ts, broken, formed = _stamp(sub, b["i"], k, neck, -1)
                out.append({"kind": "pattern:double_top", "direction": -1, "candidate": True,
                            "confidence": round(min(0.8, 0.4 + depth * 3), 2),
                            "confirmed_break": broken, "neckline": neck, "formed_at": formed,
                            "ts": ts,
                            "explanation": "Doppeltop-Kandidat: zwei ähnliche Hochs mit Zwischentief "
                                           f"(Nackenlinie {de(neck, 2)}); bestätigt erst bei Schluss unter der Nackenlinie."})
    if len(lows) >= 2:
        a, b = lows[-2], lows[-1]
        between = [s for s in highs if a["i"] < s["i"] < b["i"]]
        if _close(a["price"], b["price"], tol) and between and b["i"] - a["i"] >= 2 * k:
            neck = max(s["price"] for s in between)
            depth = (neck - max(a["price"], b["price"])) / neck
            if depth > 0.03:
                ts, broken, formed = _stamp(sub, b["i"], k, neck, 1)
                out.append({"kind": "pattern:double_bottom", "direction": 1, "candidate": True,
                            "confidence": round(min(0.8, 0.4 + depth * 3), 2),
                            "confirmed_break": broken, "neckline": neck, "formed_at": formed,
                            "ts": ts,
                            "explanation": "Doppelboden-Kandidat: zwei ähnliche Tiefs mit Zwischenhoch "
                                           f"(Nackenlinie {de(neck, 2)}); bestätigt erst bei Schluss über der Nackenlinie."})
    return out


def head_shoulders(df: pd.DataFrame, k: int = 5, tol: float = 0.03, lookback: int = 200) -> list[dict]:
    sub = df.iloc[-lookback:]
    sw = swings(sub, k)
    highs = [s for s in sw if s["kind"] == "high"]
    lows = [s for s in sw if s["kind"] == "low"]
    out = []
    if len(highs) >= 3:
        ls, hd, rs = highs[-3], highs[-2], highs[-1]
        if hd["price"] > ls["price"] and hd["price"] > rs["price"] and _close(ls["price"], rs["price"], tol):
            troughs = [s for s in lows if ls["i"] < s["i"] < rs["i"]]
            if len(troughs) >= 1:
                neck = float(np.mean([t["price"] for t in troughs]))
                ts, broken, formed = _stamp(sub, rs["i"], k, neck, -1)
                out.append({"kind": "pattern:head_shoulders", "direction": -1, "candidate": True,
                            "confidence": 0.45, "neckline": neck, "ts": ts, "formed_at": formed,
                            "confirmed_break": broken,
                            "explanation": "Kopf-Schulter-Kandidat (heuristisch); Bestätigung erst bei Bruch "
                                           f"der Nackenlinie um {de(neck, 2)}."})
    if len(lows) >= 3:
        ls, hd, rs = lows[-3], lows[-2], lows[-1]
        if hd["price"] < ls["price"] and hd["price"] < rs["price"] and _close(ls["price"], rs["price"], tol):
            peaks = [s for s in highs if ls["i"] < s["i"] < rs["i"]]
            if len(peaks) >= 1:
                neck = float(np.mean([p["price"] for p in peaks]))
                ts, broken, formed = _stamp(sub, rs["i"], k, neck, 1)
                out.append({"kind": "pattern:inverse_head_shoulders", "direction": 1, "candidate": True,
                            "confidence": 0.45, "neckline": neck, "ts": ts, "formed_at": formed,
                            "confirmed_break": broken,
                            "explanation": "Inverse Kopf-Schulter-Kandidat (heuristisch); Bestätigung erst bei "
                                           f"Ausbruch über die Nackenlinie um {de(neck, 2)}."})
    return out


def detect(df: pd.DataFrame, k: int = 5) -> list[dict]:
    """Alle Muster-Kandidaten auf abgeschlossenen Kerzen."""
    if len(df) < 4 * k:
        return []
    return double_top_bottom(df, k) + head_shoulders(df, k)
