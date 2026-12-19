"""Versionierte Standardparameter der Technik-Bibliothek (editierbar, mit Grenzen)."""
from __future__ import annotations

LIB_VERSION = "ta-1.0.0"

DEFAULT_PARAMS: dict = {
    "rsi_period": 14,
    "rsi_oversold": 30.0,
    "rsi_overbought": 70.0,
    "macd_fast": 12,
    "macd_slow": 26,
    "macd_signal": 9,
    "bb_period": 20,
    "bb_k": 2.0,
    "atr_period": 14,
    "sma_periods": [20, 50, 200],
    "ema_periods": [12, 26],
    "momentum_period": 10,
    "swing_k": 5,
}

BOUNDS: dict[str, tuple[float, float]] = {
    "rsi_period": (2, 100), "rsi_oversold": (1, 50), "rsi_overbought": (50, 99),
    "macd_fast": (2, 100), "macd_slow": (3, 200), "macd_signal": (2, 100),
    "bb_period": (2, 200), "bb_k": (0.5, 5.0), "atr_period": (2, 100), "momentum_period": (1, 400),
    "swing_k": (2, 20),
}


def resolve(overrides: dict | None = None) -> dict:
    """Übernimmt Nutzerparameter innerhalb der Grenzen; unbekannte Schlüssel → Fehler."""
    p = {k: (list(v) if isinstance(v, list) else v) for k, v in DEFAULT_PARAMS.items()}
    for k, v in (overrides or {}).items():
        if v is None:
            continue
        if k not in DEFAULT_PARAMS:
            raise ValueError(f"Unbekannter Parameter {k!r}")
        if k in ("sma_periods", "ema_periods"):
            vals = v if isinstance(v, list) else [x for x in str(v).split(",") if x.strip()]
            periods = sorted({int(x) for x in vals})
            if not periods or any(not 2 <= x <= 400 for x in periods) or len(periods) > 6:
                raise ValueError(f"{k}: 1–6 Perioden zwischen 2 und 400")
            p[k] = periods
            continue
        lo, hi = BOUNDS[k]
        num = float(v)
        if not lo <= num <= hi:
            raise ValueError(f"{k} muss zwischen {lo:g} und {hi:g} liegen")
        p[k] = num if isinstance(DEFAULT_PARAMS[k], float) else int(num)
    if p["macd_fast"] >= p["macd_slow"]:
        raise ValueError("macd_fast muss kleiner als macd_slow sein")
    if p["rsi_oversold"] >= p["rsi_overbought"]:
        raise ValueError("rsi_oversold muss kleiner als rsi_overbought sein")
    return p
