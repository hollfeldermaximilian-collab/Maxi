"""EZB Data Portal (data-api.ecb.europa.eu) – SDMX-CSV ohne Schlüssel.

`series("EXR/D.USD.EUR.SP00.A")` → [{ref_date, value, vintage, key}]
Die Euro-Referenzkurse (EXR) sind **Tagesfixings um 14:15 MEZ**, keine handelbaren Kurse:
Sie werden ausschließlich als Referenzkurs (flag "referenzkurs") verwendet.
"""
from __future__ import annotations

import csv
import io
import re
from datetime import date, datetime, time, timezone
from zoneinfo import ZoneInfo

from ..util import num, utcnow
from .base import HttpProvider, ProviderError

NAME = "ecb"
BASE = "https://data-api.ecb.europa.eu/service/data"
FIXING_TIME = time(14, 15)
_CET = ZoneInfo("Europe/Berlin")


class Ecb(HttpProvider):
    name = NAME
    per_minute = 30.0
    timeout = 30.0


client = Ecb()

_Q = re.compile(r"^(\d{4})-Q([1-4])$")
_S = re.compile(r"^(\d{4})-S([12])$")
_M = re.compile(r"^(\d{4})-(\d{2})$")
_W = re.compile(r"^(\d{4})-W(\d{2})$")


def period_to_date(p: str) -> date | None:
    """SDMX-Zeitperiode → Stichtag (Periodenende für M/Q/S/A, wie bei FRED: Periodenbeginn).

    Wir verwenden konsistent den **Periodenbeginn** (FRED-Konvention), damit Reihen beider
    Quellen vergleichbar sind.
    """
    p = (p or "").strip()
    try:
        if len(p) == 10:
            return date.fromisoformat(p)
        if m := _M.match(p):
            return date(int(m[1]), int(m[2]), 1)
        if m := _Q.match(p):
            return date(int(m[1]), (int(m[2]) - 1) * 3 + 1, 1)
        if m := _S.match(p):
            return date(int(m[1]), 1 if m[2] == "1" else 7, 1)
        if m := _W.match(p):
            return date.fromisocalendar(int(m[1]), int(m[2]), 1)
        if len(p) == 4 and p.isdigit():
            return date(int(p), 1, 1)
    except ValueError:
        return None
    return None


def parse_csv(text: str, vintage: date | None = None) -> list[dict]:
    vintage = vintage or utcnow().date()
    out = []
    for row in csv.DictReader(io.StringIO(text)):
        d = period_to_date(row.get("TIME_PERIOD", ""))
        v = num(row.get("OBS_VALUE"))
        if d is None or v is None:
            continue
        out.append({"ref_date": d, "value": v, "vintage": vintage, "vintage_kind": "abruf",
                    "key": row.get("KEY"), "title": row.get("TITLE") or row.get("TITLE_COMPL"),
                    "unit": row.get("UNIT"), "decimals": row.get("DECIMALS")})
    out.sort(key=lambda r: r["ref_date"])
    return out


def series(flow_key: str, start: str | None = None, last_n: int | None = None) -> list[dict]:
    """`flow_key` = "FLOW/KEY", z. B. "EXR/D.USD.EUR.SP00.A" oder "FM/B.U2.EUR.4F.KR.MRR_FR.LEV"."""
    if "/" not in flow_key:
        raise ProviderError(NAME, f"Ungültiger Reihenschlüssel '{flow_key}' (erwartet FLOW/KEY)")
    params: dict = {"format": "csvdata"}
    if start:
        params["startPeriod"] = start
    if last_n:
        params["lastNObservations"] = int(last_n)
    return parse_csv(client.get(f"{BASE}/{flow_key}", params, expect="text"))


# ---------------------------------------------------------------- Referenzkurse

REF_CURRENCIES = ("USD", "GBP", "JPY", "CHF", "CNY", "HKD", "INR", "CAD", "AUD", "SEK", "NOK", "DKK", "PLN", "CZK", "HUF")


def parse_fx_csv(text: str) -> dict[str, list[dict]]:
    """EXR-CSV mit mehreren Währungen → {"EURUSD": [{ref_date, value, event_time}], …}.

    Der EZB-Kurs ist „Einheiten Fremdwährung je 1 EUR“ = Ticker EURxxx.
    """
    out: dict[str, list[dict]] = {}
    for row in csv.DictReader(io.StringIO(text)):
        cur = row.get("CURRENCY")
        d = period_to_date(row.get("TIME_PERIOD", ""))
        v = num(row.get("OBS_VALUE"))
        if not cur or d is None or v is None or v <= 0:
            continue
        ev = datetime.combine(d, FIXING_TIME, _CET).astimezone(timezone.utc).replace(tzinfo=None)
        out.setdefault(f"EUR{cur}", []).append({"ref_date": d, "value": v, "event_time": ev})
    for rows in out.values():
        rows.sort(key=lambda r: r["ref_date"])
    return out


def reference_rates(currencies: tuple[str, ...] = REF_CURRENCIES, last_n: int = 5, start: str | None = None) -> dict[str, list[dict]]:
    key = f"EXR/D.{'+'.join(currencies)}.EUR.SP00.A"
    params: dict = {"format": "csvdata"}
    if start:
        params["startPeriod"] = start
    else:
        params["lastNObservations"] = last_n
    return parse_fx_csv(client.get(f"{BASE}/{key}", params, expect="text"))
