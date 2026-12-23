"""Wetter-Tipp (/konto/wetter): gerundete Position, Zwischenspeicher, Rate-Limit, keine Koordinaten im Protokoll.
Open-Meteo ist im Test nicht erreichbar: requests.get wird durch Fixtures ersetzt."""
import logging
from types import SimpleNamespace

import pytest
import requests

from conftest import CSRF, login_email

FORECAST = {
    "latitude": 48.14, "longitude": 11.58, "timezone": "Europe/Berlin",
    "hourly": {
        "time": ["2026-12-23T06:00", "2026-12-23T07:00", "2026-12-23T08:00", "2026-12-23T09:00"],
        "temperature_2m": [1.2, 2.0, 3.5, None],
        "apparent_temperature": [-1.5, -0.4, 1.1, 2.0],
        "precipitation_probability": [80, 40, 10, 5],
        "precipitation": [0.6, 0.1, 0.0, 0.0],
        "weather_code": [61, 3, 1, 0],
        "wind_speed_10m": [18.0, 12.5, 8.0, 6.0],
        "wind_gusts_10m": [35.0, 25.0, 15.0, 12.0],
        "is_day": [0, 0, 1, 1],
        "uv_index": [0, 0, 0.4, 0.9],
    },
}
GEO = {"results": [{"name": "München", "latitude": 48.13743, "longitude": 11.57549, "country": "Deutschland",
                    "admin1": "Bayern"}, {"name": "Kaputt", "latitude": None, "longitude": 3}]}


@pytest.fixture()
def om(monkeypatch):
    from strivon_api import wetter
    wetter.cache_leeren()
    calls = []
    state = {"fail": None}

    def get(url, params, headers, timeout):
        calls.append((url, dict(params), headers))
        if state["fail"]:
            raise state["fail"]
        body = GEO if "geocoding" in url else FORECAST
        return SimpleNamespace(status_code=200, json=lambda: body)
    monkeypatch.setattr(wetter.requests, "get", get)
    yield SimpleNamespace(calls=calls, state=state)
    wetter.cache_leeren()


def test_braucht_anmeldung(client, om):
    r = client.post("/konto/wetter", json={"lat": 48.1, "lon": 11.5}, headers=CSRF)
    assert r.status_code == 401
    assert om.calls == []


def test_vorhersage_gerundet_normalisiert_und_zwischengespeichert(client, om, caplog):
    login_email(client, "maxi@example.org")
    caplog.set_level(logging.DEBUG)
    r = client.post("/konto/wetter", json={"lat": 48.137431, "lon": 11.575492}, headers=CSRF)
    assert r.status_code == 200, r.text
    d = r.json()
    assert r.headers["cache-control"] == "no-store"
    assert (d["lat"], d["lon"]) == (48.14, 11.58)
    assert d["quelle"] == "Open-Meteo.com" and d["lizenz"] == "CC BY 4.0" and d["zeitzone"] == "Europe/Berlin"
    assert d["stunden"][0] == {"zeit": "2026-12-23T06:00", "temp": 1.2, "gefuehlt": -1.5, "regen_prob": 80.0,
                               "regen_mm": 0.6, "code": 61, "wind": 18.0, "boeen": 35.0, "tag": False, "uv": 0.0}
    assert d["stunden"][3]["temp"] is None  # fehlende Werte bleiben null
    url, params, headers = om.calls[0]
    assert url == "https://api.open-meteo.com/v1/forecast"
    assert (params["latitude"], params["longitude"]) == ("48.14", "11.58")  # nie die genaue Position
    assert headers["User-Agent"] == "STRIVON/1.0 (self-hosted)"
    # gleicher ~1-km-Bereich → aus dem Zwischenspeicher, keine zweite Anfrage beim Anbieter
    assert client.post("/konto/wetter", json={"lat": 48.1402, "lon": 11.5751}, headers=CSRF).status_code == 200
    assert len(om.calls) == 1
    # weder genaue noch gerundete Koordinaten im Protokoll
    log = caplog.text
    assert "48.137" not in log and "11.575" not in log and "48.14" not in log


def test_gespeichert_wird_nichts(client, om, app):
    from strivon_api import db
    uid = login_email(client, "maxi@example.org")
    client.post("/konto/wetter", json={"lat": 52.52, "lon": 13.405}, headers=CSRF)
    with db.conn() as c:
        rows = c.execute("SELECT bucket FROM rate_events WHERE bucket LIKE 'wetter%%'").fetchall()
    assert [r["bucket"] for r in rows] == [f"wetter:{uid}"]  # nur das Konto, kein Ort


@pytest.mark.parametrize("body", [{"lat": 91, "lon": 0}, {"lat": 0, "lon": 181}, {"lat": "x", "lon": 1}])
def test_ungueltige_position(client, om, body):
    login_email(client, "maxi@example.org")
    r = client.post("/konto/wetter", json=body, headers=CSRF)
    assert r.status_code in (400, 422)
    assert om.calls == []


def test_csrf_noetig(client, om):
    login_email(client, "maxi@example.org")
    r = client.post("/konto/wetter", json={"lat": 48.1, "lon": 11.5})
    assert r.status_code == 403


def test_anbieter_nicht_erreichbar(client, om):
    login_email(client, "maxi@example.org")
    om.state["fail"] = requests.ConnectionError("weg")
    r = client.post("/konto/wetter", json={"lat": 48.1, "lon": 11.5}, headers=CSRF)
    assert r.status_code == 503 and r.json()["code"] == "unavailable"


def test_rate_limit(client, om, monkeypatch):
    from strivon_api import wetter
    monkeypatch.setattr(wetter, "LIMIT_USER", (2, 3600))
    login_email(client, "maxi@example.org")
    for _ in range(2):
        assert client.post("/konto/wetter", json={"lat": 48.1, "lon": 11.5}, headers=CSRF).status_code == 200
    r = client.post("/konto/wetter", json={"lat": 48.1, "lon": 11.5}, headers=CSRF)
    assert r.status_code == 429 and r.json()["code"] == "rate_limited"


def test_orte_suche(client, om):
    login_email(client, "maxi@example.org")
    r = client.post("/konto/wetter/orte", json={"name": "  München "}, headers=CSRF)
    assert r.status_code == 200, r.text
    assert r.json()["orte"] == [{"name": "München", "zusatz": "Bayern, Deutschland", "lat": 48.14, "lon": 11.58}]
    url, params, _ = om.calls[0]
    assert "geocoding-api.open-meteo.com" in url and params["name"] == "München" and params["language"] == "de"
    assert client.post("/konto/wetter/orte", json={"name": "a"}, headers=CSRF).status_code == 400
