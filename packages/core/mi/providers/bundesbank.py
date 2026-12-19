"""Deutsche Bundesbank – SDMX-REST (api.statistiken.bundesbank.de), ohne Schlüssel.

`series("BBSIS/D.I.ZAR.ZI.EUR.S1311.B.A604.R10XX.R.A.A._Z._Z.A")` → [{ref_date, value, vintage}]
Der Host ist in dieser Umgebung nicht freigeschaltet → Tests nur mit Fixtures.
"""
from __future__ import annotations

import csv
import io

from ..util import num, utcnow
from .base import HttpProvider, ProviderError
from .ecb import period_to_date

NAME = "bundesbank"
BASE = "https://api.statistiken.bundesbank.de/rest/data"


class Bundesbank(HttpProvider):
    name = NAME
    per_minute = 30.0
    timeout = 30.0

    def headers(self) -> dict:
        return {**super().headers(), "Accept": "application/vnd.sdmx.data+csv;version=1.0.0"}


client = Bundesbank()


def parse_csv(text: str, vintage=None) -> list[dict]:
    """SDMX-CSV (Spalten TIME_PERIOD, OBS_VALUE; Trennzeichen , oder ;)."""
    vintage = vintage or utcnow().date()
    sample = text[:2000]
    delim = ";" if sample.count(";") > sample.count(",") else ","
    out = []
    for row in csv.DictReader(io.StringIO(text), delimiter=delim):
        d = period_to_date(row.get("TIME_PERIOD", ""))
        raw = (row.get("OBS_VALUE") or "").replace(",", ".") if delim == ";" else row.get("OBS_VALUE")
        v = num(raw)
        if d is None or v is None:
            continue
        out.append({"ref_date": d, "value": v, "vintage": vintage, "vintage_kind": "abruf",
                    "key": row.get("KEY") or row.get("BBK_ID")})
    out.sort(key=lambda r: r["ref_date"])
    return out


def series(key: str, start: str | None = None) -> list[dict]:
    """`key` = "FLOW/SERIENSCHLÜSSEL" (z. B. "BBSIS/D.I.ZAR.ZI.EUR.S1311.B.A604.R10XX.R.A.A._Z._Z.A")."""
    if "/" not in key:
        raise ProviderError(NAME, f"Ungültiger Reihenschlüssel '{key}' (erwartet FLOW/KEY)")
    flow, k = key.split("/", 1)
    params = {"format": "csv"}
    if start:
        params["startPeriod"] = start
    return parse_csv(client.get(f"{BASE}/{flow}/{k}", params, expect="text"))
