"""Deutsche Zahlendarstellung für deterministische Begründungstexte (1.234,56 / 7,4 %)."""
from __future__ import annotations

import math


def de(x, d: int = 2, sign: bool = False) -> str:
    if x is None:
        return "–"
    try:
        v = float(x)
    except (TypeError, ValueError):
        return str(x)
    if math.isnan(v) or math.isinf(v):
        return "–"
    s = f"{v:{'+' if sign else ''},.{d}f}"
    return s.replace(",", "\x00").replace(".", ",").replace("\x00", ".")


def pc(frac, d: int = 1, sign: bool = False) -> str:
    """Dezimalbruch als Prozent: 0.074 → „7,4 %“."""
    return "–" if frac is None else f"{de(float(frac) * 100.0, d, sign)} %"
