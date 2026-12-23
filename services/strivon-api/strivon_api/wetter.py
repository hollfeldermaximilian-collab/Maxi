"""Wetter-Tipp: stündliche Vorhersage über Open-Meteo, damit die App das beste Zeitfenster fürs Draußen-Training findet.

Datenschutz: Die App schickt ihre Position schon auf ~1 km gerundet (2 Nachkommastellen); der Server rundet noch einmal
und fragt Open-Meteo nur mit diesen gerundeten Koordinaten – so landet die Position nicht direkt beim Anbieter und nie
genau. Koordinaten und Ortsnamen werden weder gespeichert noch protokolliert (nur ein kurzer Zwischenspeicher im
Arbeitsspeicher, 30 Minuten, damit nicht jede Anfrage beim Anbieter landet). Das Rate-Limit zählt je Konto, ohne Ort.

Quelle: Open-Meteo.com, Wetterdaten unter CC BY 4.0 – die App zeigt „Wetterdaten: Open-Meteo.com“. Kein Schlüssel nötig.
"""
from __future__ import annotations

import math
import threading
import time
from collections import OrderedDict

import requests
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from . import db
from .security import ApiError, check_csrf, rate_ok, require_user

router = APIRouter()

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search"
HOURLY = ("temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,"
          "wind_speed_10m,wind_gusts_10m,is_day,uv_index")
USER_AGENT = "STRIVON/1.0 (self-hosted)"
SOURCE = "Open-Meteo.com"
LICENSE = "CC BY 4.0"
SOURCE_URL = "https://open-meteo.com/"
TTL_S = 30 * 60
GEO_TTL_S = 24 * 3600
CACHE_MAX = 512
LIMIT_USER = (60, 3600)
LIMIT_GEO = (30, 3600)

_lock = threading.Lock()
_cache: OrderedDict[tuple, tuple[float, dict]] = OrderedDict()


def runden(v: float) -> float:
    """Auf 2 Nachkommastellen (~1,1 km Breite) runden."""
    return round(round(float(v), 2), 2)


def _cache_get(key: tuple, ttl: int):
    with _lock:
        hit = _cache.get(key)
        if hit and time.monotonic() - hit[0] < ttl:
            _cache.move_to_end(key)
            return hit[1]
        if hit:
            _cache.pop(key, None)
    return None


def _cache_put(key: tuple, value: dict) -> None:
    with _lock:
        _cache[key] = (time.monotonic(), value)
        _cache.move_to_end(key)
        while len(_cache) > CACHE_MAX:
            _cache.popitem(last=False)


def cache_leeren() -> None:
    with _lock:
        _cache.clear()


def _num(v, lo: float, hi: float):
    if isinstance(v, bool) or v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) and lo <= f <= hi else None


def normalisieren(body: dict) -> dict:
    """Open-Meteo-Antwort → {zeitzone, stunden: [{zeit, temp, gefuehlt, regen_prob, regen_mm, code, wind, boeen, tag, uv}]}.
    Fehlende Werte bleiben null; nichts wird geschätzt."""
    h = body.get("hourly") or {}
    zeiten = h.get("time") or []
    if not isinstance(zeiten, list) or not zeiten:
        raise ApiError(503, "unavailable", "Der Wetterdienst hat keine Vorhersage geliefert.")

    def col(name):
        v = h.get(name)
        return v if isinstance(v, list) else []
    t, ft, pp, pr = col("temperature_2m"), col("apparent_temperature"), col("precipitation_probability"), col("precipitation")
    wc, ws, wg, day, uv = col("weather_code"), col("wind_speed_10m"), col("wind_gusts_10m"), col("is_day"), col("uv_index")

    def at(lst, i, lo, hi):
        return _num(lst[i], lo, hi) if i < len(lst) else None
    stunden = []
    for i, z in enumerate(zeiten[:72]):
        if not isinstance(z, str) or len(z) < 13:
            continue
        code = at(wc, i, 0, 99)
        tag = at(day, i, 0, 1)
        stunden.append({
            "zeit": z[:16], "temp": at(t, i, -80, 60), "gefuehlt": at(ft, i, -90, 70), "regen_prob": at(pp, i, 0, 100),
            "regen_mm": at(pr, i, 0, 500), "code": int(code) if code is not None else None, "wind": at(ws, i, 0, 400),
            "boeen": at(wg, i, 0, 500), "tag": bool(tag) if tag is not None else None, "uv": at(uv, i, 0, 20)})
    return {"zeitzone": str(body.get("timezone") or "")[:64] or None, "stunden": stunden}


def _get(url: str, params: dict) -> dict:
    try:
        r = requests.get(url, params=params, headers={"User-Agent": USER_AGENT, "Accept": "application/json"}, timeout=10)
    except requests.RequestException as e:
        raise ApiError(503, "unavailable", "Der Wetterdienst ist gerade nicht erreichbar.") from e
    if r.status_code != 200:
        raise ApiError(503, "unavailable", "Der Wetterdienst ist gerade nicht erreichbar.")
    try:
        body = r.json()
    except ValueError as e:
        raise ApiError(503, "unavailable", "Der Wetterdienst hat unlesbar geantwortet.") from e
    if not isinstance(body, dict) or body.get("error"):
        raise ApiError(503, "unavailable", "Der Wetterdienst hat die Anfrage abgelehnt.")
    return body


def vorhersage(lat: float, lon: float) -> dict:
    key = ("f", lat, lon)
    hit = _cache_get(key, TTL_S)
    if hit:
        return hit
    body = _get(FORECAST_URL, {"latitude": f"{lat:.2f}", "longitude": f"{lon:.2f}", "hourly": HOURLY,
                               "timezone": "auto", "forecast_days": 2, "wind_speed_unit": "kmh"})
    out = {**normalisieren(body), "abgerufen": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
    _cache_put(key, out)
    return out


def orte(name: str) -> list[dict]:
    key = ("g", name.lower())
    hit = _cache_get(key, GEO_TTL_S)
    if hit is not None:
        return hit["orte"]
    body = _get(GEOCODE_URL, {"name": name, "count": 6, "language": "de", "format": "json"})
    out = []
    for r in body.get("results") or []:
        lat, lon = _num(r.get("latitude"), -90, 90), _num(r.get("longitude"), -180, 180)
        nm = str(r.get("name") or "").strip()[:80]
        if lat is None or lon is None or not nm:
            continue
        teile = [x for x in (str(r.get("admin1") or "").strip()[:60], str(r.get("country") or "").strip()[:60]) if x and x != nm]
        out.append({"name": nm, "zusatz": ", ".join(teile) or None, "lat": runden(lat), "lon": runden(lon)})
    _cache_put(key, {"orte": out[:6]})
    return out[:6]


class WetterIn(BaseModel):
    lat: float
    lon: float


class OrtIn(BaseModel):
    name: str


def _limit(request: Request, bucket: str, limit: tuple[int, int]) -> None:
    check_csrf(request)
    user = require_user(request)
    with db.conn() as c:
        ok = rate_ok(c, f"{bucket}:{user['id']}", *limit)
    if not ok:
        raise ApiError(429, "rate_limited", "Zu viele Wetter-Abfragen. Bitte später erneut versuchen.")


@router.post("/konto/wetter")
def wetter(body: WetterIn, request: Request):
    """POST statt GET, damit die (gerundete) Position nicht in Zugriffsprotokollen von Proxy/Server landet."""
    if not (-90 <= body.lat <= 90 and -180 <= body.lon <= 180) or not (math.isfinite(body.lat) and math.isfinite(body.lon)):
        raise ApiError(400, "ort", "Ungültige Position.")
    _limit(request, "wetter", LIMIT_USER)
    lat, lon = runden(body.lat), runden(body.lon)
    out = {**vorhersage(lat, lon), "lat": lat, "lon": lon, "quelle": SOURCE, "lizenz": LICENSE, "quelle_url": SOURCE_URL}
    return JSONResponse(out, headers={"Cache-Control": "no-store"})


@router.post("/konto/wetter/orte")
def wetter_orte(body: OrtIn, request: Request):
    name = " ".join(str(body.name or "").split())[:80]
    if len(name) < 2:
        raise ApiError(400, "name", "Bitte mindestens zwei Buchstaben eingeben.")
    _limit(request, "wetter-orte", LIMIT_GEO)
    return JSONResponse({"orte": orte(name), "quelle": SOURCE, "lizenz": LICENSE}, headers={"Cache-Control": "no-store"})
