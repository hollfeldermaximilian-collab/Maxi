"""Kausale Indikatoren für Strategien/Screener.

Bevorzugt wird die versionierte Bibliothek `mi.analytics.technical` (F-INSTRUMENT).
Fehlt sie (oder eine Funktion), greifen die hier enthaltenen, rein kausalen
Referenzimplementierungen (nur Vergangenheitswerte, keine zentrierten Fenster).
Die verwendete Quelle wird je Lauf protokolliert (`lib_signature()`), damit
Ergebnisse reproduzierbar und Änderungen der Bibliothek nachvollziehbar sind.
"""
from __future__ import annotations

import importlib

import numpy as np
import pandas as pd

LOCAL_VERSION = "strategy-ind-1"


def _tech():
    try:
        return importlib.import_module("mi.analytics.technical")
    except Exception:  # Modul entsteht parallel / fehlerhaft -> lokale Referenz
        return None


def lib_signature() -> str:
    mod = _tech()
    if mod is None:
        return f"lokal:{LOCAL_VERSION}"
    ver = getattr(mod, "LIB_VERSION", None) or getattr(mod, "__version__", None) or "unbekannt"
    return f"mi.analytics.technical:{ver}+lokal:{LOCAL_VERSION}"


def _ext(name: str):
    mod = _tech()
    fn = getattr(mod, name, None) if mod is not None else None
    return fn if callable(fn) else None


# --------------------------------------------------------------------------- lokale Referenzen
def sma_local(close: pd.Series, n: int) -> pd.Series:
    return close.rolling(n, min_periods=n).mean()


def ema_local(close: pd.Series, n: int) -> pd.Series:
    return close.ewm(span=n, adjust=False, min_periods=n).mean()


def rsi_local(close: pd.Series, n: int = 14) -> pd.Series:
    """RSI nach Wilder (Glättung alpha = 1/n, Start mit einfachem Mittel der ersten n Differenzen)."""
    delta = close.diff()
    gain = delta.clip(lower=0.0)
    loss = -delta.clip(upper=0.0)
    vals = np.full(len(close), np.nan)
    g = gain.to_numpy()
    lo = loss.to_numpy()
    if len(close) > n:
        avg_g = np.nanmean(g[1:n + 1])
        avg_l = np.nanmean(lo[1:n + 1])
        for i in range(n, len(close)):
            if i > n:
                avg_g = (avg_g * (n - 1) + g[i]) / n
                avg_l = (avg_l * (n - 1) + lo[i]) / n
            if avg_l == 0:
                vals[i] = 100.0 if avg_g > 0 else 50.0
            else:
                rs = avg_g / avg_l
                vals[i] = 100.0 - 100.0 / (1.0 + rs)
    return pd.Series(vals, index=close.index)


def macd_local(close: pd.Series, fast: int = 12, slow: int = 26, signal: int = 9) -> pd.DataFrame:
    m = ema_local(close, fast) - ema_local(close, slow)
    s = m.ewm(span=signal, adjust=False, min_periods=signal).mean()
    return pd.DataFrame({"macd": m, "signal": s, "hist": m - s})


def bollinger_local(close: pd.Series, n: int = 20, k: float = 2.0) -> pd.DataFrame:
    mid = sma_local(close, n)
    sd = close.rolling(n, min_periods=n).std(ddof=0)
    return pd.DataFrame({"mid": mid, "upper": mid + k * sd, "lower": mid - k * sd})


def atr_local(df: pd.DataFrame, n: int = 14) -> pd.Series:
    prev = df["close"].shift(1)
    tr = pd.concat([df["high"] - df["low"], (df["high"] - prev).abs(), (df["low"] - prev).abs()], axis=1).max(axis=1)
    return tr.ewm(alpha=1.0 / n, adjust=False, min_periods=n).mean()


# --------------------------------------------------------------------------- öffentliche API
def _try(name: str, *args, **kwargs):
    fn = _ext(name)
    if fn is None:
        return None
    try:
        return fn(*args, **kwargs)
    except Exception:
        return None


def sma(close: pd.Series, n: int) -> pd.Series:
    out = _try("sma", close, n)
    return out if isinstance(out, pd.Series) else sma_local(close, n)


def ema(close: pd.Series, n: int) -> pd.Series:
    out = _try("ema", close, n)
    return out if isinstance(out, pd.Series) else ema_local(close, n)


def rsi(close: pd.Series, n: int = 14) -> pd.Series:
    out = _try("rsi", close, n)
    return out if isinstance(out, pd.Series) else rsi_local(close, n)


def macd(close: pd.Series, fast: int = 12, slow: int = 26, signal: int = 9) -> pd.DataFrame:
    out = _try("macd", close, fast, slow, signal)
    if isinstance(out, pd.DataFrame) and {"macd", "signal", "hist"} <= set(out.columns):
        return out
    return macd_local(close, fast, slow, signal)


def bollinger(close: pd.Series, n: int = 20, k: float = 2.0) -> pd.DataFrame:
    out = _try("bollinger", close, n, k)
    if isinstance(out, pd.DataFrame) and {"mid", "upper", "lower"} <= set(out.columns):
        return out
    return bollinger_local(close, n, k)


def atr(df: pd.DataFrame, n: int = 14) -> pd.Series:
    out = _try("atr", df, n)
    return out if isinstance(out, pd.Series) else atr_local(df, n)


def momentum(close: pd.Series, n: int) -> pd.Series:
    """Rendite über n Perioden in Prozent (kausal)."""
    return (close / close.shift(n) - 1.0) * 100.0


def highest(close: pd.Series, n: int) -> pd.Series:
    return close.rolling(n, min_periods=n).max()


def lowest(close: pd.Series, n: int) -> pd.Series:
    return close.rolling(n, min_periods=n).min()


def volatility(close: pd.Series, n: int = 252) -> pd.Series:
    """Annualisierte Volatilität der Tagesrenditen in Prozent."""
    r = close.pct_change()
    return r.rolling(n, min_periods=max(20, n // 2)).std(ddof=1) * np.sqrt(252) * 100.0


def drawdown_from_high(close: pd.Series, n: int = 252) -> pd.Series:
    hi = close.rolling(n, min_periods=1).max()
    return (close / hi - 1.0) * 100.0
