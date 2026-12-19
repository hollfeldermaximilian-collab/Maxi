"""JSON-Ausgabe für Portfolio-APIs (Vertrag: Geldbeträge als Dezimal-Strings).

* Geldbeträge → String mit 2 Nachkommastellen ("1234.56").
* Stückzahlen/Verhältnisse → exakter String ohne überflüssige Nullen ("0.125").
* Kurse/Devisenkurse/Durchschnittskosten → String mit bis zu 6 Nachkommastellen.
* Prozentwerte/Gewichte/Kennzahlen → JSON-Zahl.
"""
from __future__ import annotations

from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from ..util import clean

QTY_KEYS = {"quantity", "split_ratio", "rows_total"}
PRICE_KEYS = {"price", "avg_cost", "fx_rate", "teilfreistellung", "basiszins"}
RATIO_KEYS = {"weight", "pct", "unrealized_pct", "total_gain_pct", "day_change_pct"}


def _qty(d: Decimal) -> str:
    s = format(d.normalize(), "f")
    return "0" if s in ("-0", "") else s


def _price(d: Decimal) -> str:
    q = d.quantize(Decimal("0.000001"), rounding=ROUND_HALF_UP).normalize()
    s = format(q, "f")
    if "." not in s:
        s += ".00"
    elif len(s.split(".")[1]) < 2:
        s += "0"
    return s


def to_json(obj: Any, key: str | None = None) -> Any:
    if isinstance(obj, Decimal):
        if key in QTY_KEYS:
            return _qty(obj)
        if key in PRICE_KEYS:
            return _price(obj)
        if key in RATIO_KEYS:
            return float(obj)
        return str(obj.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))
    if isinstance(obj, dict):
        return {k: to_json(v, k) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [to_json(v, key) for v in obj]
    if isinstance(obj, (datetime, date)):
        return clean(obj)
    return clean(obj)
