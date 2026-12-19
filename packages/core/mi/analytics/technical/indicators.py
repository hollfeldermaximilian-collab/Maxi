"""Indikatoren (Kap. 07) – reine Funktionen auf pandas-Serien/DataFrames.

Konventionen
* Eingaben: `close` als pd.Series, OHLCV als DataFrame mit Spalten open, high, low, close, volume.
* Ausgaben haben denselben Index; Werte in der Aufwärmphase sind NaN (nie 0).
* EMA wird – wie in der Fachliteratur (TA-Lib, Wilder) – mit dem einfachen
  Durchschnitt der ersten n Werte initialisiert.
"""
from __future__ import annotations

import numpy as np
import pandas as pd


def _s(x) -> pd.Series:
    return x if isinstance(x, pd.Series) else pd.Series(x, dtype=float)


def sma(close: pd.Series, n: int = 20) -> pd.Series:
    close = _s(close).astype(float)
    return close.rolling(n, min_periods=n).mean()


def _seeded_smoothing(values: np.ndarray, n: int, alpha: float) -> np.ndarray:
    """Rekursive Glättung y_t = y_{t-1} + alpha*(x_t - y_{t-1}), Start = Mittel der ersten n gültigen Werte."""
    out = np.full(len(values), np.nan)
    valid = np.where(~np.isnan(values))[0]
    if len(valid) < n:
        return out
    start = valid[0]
    # benötigt n zusammenhängende Werte ab dem ersten gültigen
    window = values[start:start + n]
    if np.isnan(window).any():
        return out
    prev = float(window.mean())
    out[start + n - 1] = prev
    for i in range(start + n, len(values)):
        x = values[i]
        if np.isnan(x):
            out[i] = prev
            continue
        prev = prev + alpha * (x - prev)
        out[i] = prev
    return out


def ema(close: pd.Series, n: int = 20) -> pd.Series:
    close = _s(close).astype(float)
    return pd.Series(_seeded_smoothing(close.to_numpy(), n, 2.0 / (n + 1)), index=close.index)


def wilder(values: pd.Series, n: int) -> pd.Series:
    """Wilder-Glättung (RMA): alpha = 1/n, Start = einfacher Mittelwert."""
    values = _s(values).astype(float)
    return pd.Series(_seeded_smoothing(values.to_numpy(), n, 1.0 / n), index=values.index)


def rsi(close: pd.Series, n: int = 14) -> pd.Series:
    """Relative Strength Index nach Wilder."""
    close = _s(close).astype(float)
    delta = close.diff()
    gain = delta.clip(lower=0)
    loss = (-delta).clip(lower=0)
    # erster Wert (diff NaN) wird übersprungen
    avg_gain = wilder(gain.iloc[1:], n).reindex(close.index)
    avg_loss = wilder(loss.iloc[1:], n).reindex(close.index)
    rs = avg_gain / avg_loss
    out = 100.0 - 100.0 / (1.0 + rs)
    out = out.where(avg_loss != 0, np.where(avg_gain > 0, 100.0, 50.0))
    out[avg_gain.isna()] = np.nan
    return out


def macd(close: pd.Series, fast: int = 12, slow: int = 26, signal: int = 9) -> pd.DataFrame:
    close = _s(close).astype(float)
    line = ema(close, fast) - ema(close, slow)
    sig = ema(line, signal)
    return pd.DataFrame({"macd": line, "signal": sig, "hist": line - sig}, index=close.index)


def bollinger(close: pd.Series, n: int = 20, k: float = 2.0) -> pd.DataFrame:
    """Bollinger-Bänder mit Populations-Standardabweichung (wie bei John Bollinger)."""
    close = _s(close).astype(float)
    mid = sma(close, n)
    sd = close.rolling(n, min_periods=n).std(ddof=0)
    upper, lower = mid + k * sd, mid - k * sd
    width = (upper - lower) / mid
    pct_b = (close - lower) / (upper - lower)
    return pd.DataFrame({"mid": mid, "upper": upper, "lower": lower, "width": width, "pct_b": pct_b},
                        index=close.index)


def true_range(df: pd.DataFrame) -> pd.Series:
    h, lo, c = df["high"].astype(float), df["low"].astype(float), df["close"].astype(float)
    pc = c.shift(1)
    tr = pd.concat([h - lo, (h - pc).abs(), (lo - pc).abs()], axis=1).max(axis=1, skipna=True)
    tr.iloc[0] = h.iloc[0] - lo.iloc[0] if len(tr) else np.nan
    return tr


def atr(df: pd.DataFrame, n: int = 14) -> pd.Series:
    """Average True Range nach Wilder."""
    return wilder(true_range(df), n)


def momentum(close: pd.Series, n: int = 10) -> pd.Series:
    """Rate of Change in Prozent: (C_t / C_{t-n} − 1) · 100."""
    close = _s(close).astype(float)
    return (close / close.shift(n) - 1.0) * 100.0


def vwap(df: pd.DataFrame, session: pd.Series | None = None) -> pd.Series:
    """VWAP je Handelssitzung (nur Intraday). `session` ordnet jeder Kerze ihren Handelstag zu;
    ohne Angabe wird das UTC-Datum verwendet."""
    if df.empty:
        return pd.Series(dtype=float)
    tp = (df["high"].astype(float) + df["low"].astype(float) + df["close"].astype(float)) / 3.0
    vol = df["volume"].astype(float).fillna(0.0)
    keys = session if session is not None else pd.Series(pd.DatetimeIndex(df.index).date, index=df.index)
    pv = (tp * vol).groupby(keys.values).cumsum()
    cv = vol.groupby(keys.values).cumsum()
    out = pv / cv.replace(0, np.nan)
    out.index = df.index
    return out


def stdev_returns(close: pd.Series, n: int = 20) -> pd.Series:
    return np.log(_s(close).astype(float)).diff().rolling(n, min_periods=n).std()


def warmup_bars(indicator: str, params: dict) -> int:
    """Anzahl Kerzen, ab der ein Indikator als eingeschwungen gilt (Wilder/EMA: ~3·n)."""
    if indicator == "rsi":
        return 3 * int(params.get("rsi_period", 14)) + 1
    if indicator == "macd":
        return 3 * int(params.get("macd_slow", 26)) + int(params.get("macd_signal", 9))
    if indicator == "atr":
        return 3 * int(params.get("atr_period", 14))
    if indicator == "bollinger":
        return int(params.get("bb_period", 20))
    if indicator.startswith("sma"):
        return int(indicator[3:] or params.get("sma_period", 20))
    if indicator.startswith("ema"):
        return 3 * int(indicator[3:] or 20)
    return 1
