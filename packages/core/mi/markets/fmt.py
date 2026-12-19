"""Deutsche Zahlenformatierung für deterministische Texte."""
from __future__ import annotations

from datetime import date, datetime


def num_de(v: float | None, digits: int = 2) -> str:
    if v is None:
        return "–"
    s = f"{v:,.{digits}f}"
    return s.replace(",", "§").replace(".", ",").replace("§", ".")


def pct_de(v: float | None, digits: int = 2, signed: bool = True) -> str:
    if v is None:
        return "–"
    sign = "+" if signed and v > 0 else ("−" if v < 0 else "")
    return f"{sign}{num_de(abs(v), digits)} %"


def date_de(d: date | datetime | str | None) -> str:
    if d is None:
        return "–"
    if isinstance(d, str):
        try:
            d = date.fromisoformat(d[:10])
        except ValueError:
            return d
    return d.strftime("%d.%m.%Y")
