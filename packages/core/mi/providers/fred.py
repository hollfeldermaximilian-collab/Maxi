"""FRED / ALFRED (Federal Reserve Bank of St. Louis) – Makrozeitreihen mit Datenständen.

* Ohne Schlüssel: `fredgraph.csv` (aktueller Datenstand). Vintage = Abrufdatum (UTC),
  `vintage_kind="abruf"` – historische Datenstände sind so NICHT rekonstruierbar.
* Mit FRED_API_KEY: API inkl. ALFRED-Vintages (`realtime_start` = Datenstand),
  `vintage_kind="alfred"`.
Fehlende Werte (".") werden ausgelassen, nicht als 0 gespeichert.
"""
from __future__ import annotations

import csv
import io
import threading
import time
from datetime import date

from ..util import num, utcnow
from .base import HttpProvider, NotConfigured

NAME = "fred"
GRAPH = "https://fred.stlouisfed.org/graph/fredgraph.csv"
API = "https://api.stlouisfed.org/fred"
# fredgraph.csv (ohne Schlüssel) sperrt schnelle Abruffolgen vorübergehend (HTTP 403 vom CDN). Deshalb
# mindestens GRAPH_SPACING Sekunden zwischen zwei Abrufen; gescheiterte Reihen holt `macro.ingest_pending` nach.
GRAPH_SPACING = 4.0
_graph_lock = threading.Lock()
_graph_last = [0.0]


class Fred(HttpProvider):
    name = NAME
    per_minute = 60.0
    key_secret = "FRED_API_KEY"


client = Fred()


def _d(v: str) -> date | None:
    try:
        return date.fromisoformat(v[:10])
    except (ValueError, TypeError):
        return None


def parse_graph_csv(text: str, series_id: str, vintage: date | None = None) -> list[dict]:
    """fredgraph.csv: Kopfzeile 'observation_date,<ID>' (früher 'DATE,<ID>')."""
    vintage = vintage or utcnow().date()
    reader = csv.reader(io.StringIO(text))
    header = next(reader, None)
    if not header or len(header) < 2:
        return []
    col = header.index(series_id) if series_id in header else 1
    out = []
    for row in reader:
        if len(row) <= col:
            continue
        d, v = _d(row[0]), num(row[col]) if row[col] not in (".", "") else None
        if d is None or v is None:
            continue
        out.append({"ref_date": d, "value": v, "vintage": vintage, "vintage_kind": "abruf", "series_id": series_id})
    return out


def parse_observations(d: dict, series_id: str) -> list[dict]:
    """API /series/observations (realtime_start..realtime_end) → eine Zeile je (Datum, Datenstand)."""
    out = []
    for o in (d or {}).get("observations") or []:
        v = o.get("value")
        if v in (".", None, ""):
            continue
        val, rd, vin = num(v), _d(o.get("date", "")), _d(o.get("realtime_start", ""))
        if val is None or rd is None or vin is None:
            continue
        out.append({"ref_date": rd, "value": val, "vintage": vin, "vintage_kind": "alfred", "series_id": series_id})
    return out


def parse_series_info(d: dict) -> dict | None:
    s = ((d or {}).get("seriess") or [None])[0]
    if not s:
        return None
    return {"series_id": s.get("id"), "title": s.get("title"), "units": s.get("units"),
            "frequency": s.get("frequency_short") or s.get("frequency"), "seasonal_adjustment": s.get("seasonal_adjustment_short"),
            "last_updated": s.get("last_updated"), "observation_start": s.get("observation_start"),
            "observation_end": s.get("observation_end"), "notes": s.get("notes")}


def series(series_id: str, *, vintages: bool = False, start: date | None = None) -> list[dict]:
    """Beobachtungen einer Reihe. `vintages=True` (nur mit Schlüssel) liefert alle Datenstände."""
    key = client.api_key()
    if key:
        params = {"series_id": series_id, "api_key": key, "file_type": "json"}
        if vintages:
            params.update(realtime_start="1776-07-04", realtime_end="9999-12-31")
        if start:
            params["observation_start"] = str(start)
        return parse_observations(client.get(f"{API}/series/observations", params), series_id)
    if vintages:
        raise NotConfigured(NAME, "FRED_API_KEY für historische Datenstände (ALFRED)")
    params = {"id": series_id}
    if start:
        params["cosd"] = str(start)
    with _graph_lock:
        wait = GRAPH_SPACING - (time.monotonic() - _graph_last[0])
        if wait > 0:
            time.sleep(wait)
        try:
            text = client.get(GRAPH, params, expect="text")
        finally:
            _graph_last[0] = time.monotonic()
    return parse_graph_csv(text, series_id)


def series_info(series_id: str) -> dict | None:
    key = client.api_key()
    if not key:
        return None  # Metadaten nur über die API; ohne Schlüssel kennt der Aufrufer Titel/Einheit aus dem Katalog
    return parse_series_info(client.get(f"{API}/series", {"series_id": series_id, "api_key": key, "file_type": "json"}))


def release_dates(release_id: int, start: date | None = None) -> list[dict]:
    """Veröffentlichungstermine einer Release (nur mit Schlüssel)."""
    key = client.api_key()
    if not key:
        raise NotConfigured(NAME, "FRED_API_KEY für Veröffentlichungstermine")
    params = {"release_id": release_id, "api_key": key, "file_type": "json", "include_release_dates_with_no_data": "true"}
    if start:
        params["realtime_start"] = str(start)
    d = client.get(f"{API}/release/dates", params)
    return [{"release_id": r.get("release_id"), "date": r.get("date")} for r in (d or {}).get("release_dates") or []]
