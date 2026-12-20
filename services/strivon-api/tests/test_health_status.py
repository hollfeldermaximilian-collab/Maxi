"""Assistent „Mit Apple Health verbinden“: Status der letzten Übertragung, neue Werte, Schlaf in jeder Einheit,
fertiger Kurzbefehl als iCloud-Link."""
import datetime as dt

import pytest

from conftest import CSRF, login_email


def today():
    from zoneinfo import ZoneInfo
    return dt.datetime.now(ZoneInfo("Europe/Berlin")).date()


@pytest.fixture()
def token(client):
    login_email(client, "h@example.org")
    r = client.post("/konto/health/token", headers=CSRF)
    assert r.status_code == 200
    return r.json()["token"]


def post(client, token, body):
    return client.post("/konto/health", json=body, headers={"authorization": f"Bearer {token}"})


def test_status_braucht_anmeldung(client):
    assert client.get("/konto/health/status").status_code == 401


def test_status_vor_und_nach_uebertragung(client, token):
    st = client.get("/konto/health/status").json()
    assert st["eingeschaltet"] is True and st["aktiv"] is True
    assert st["letzte_uebertragung"] is None and st["werte"] == [] and st["fehler"] is None
    d = today().isoformat()
    r = post(client, token, {"datum": d, "schritte": 8000, "schlaf": "7 Std., 30 Min.", "ruhepuls": 55,
                             "trainings": [{"art": "Laufen", "start": f"{d}T07:00:00+01:00", "dauer_min": 30}]})
    assert r.status_code == 200, r.text
    st = client.get("/konto/health/status").json()
    assert st["letzte_uebertragung"] and st["datum"] == d
    assert st["werte"] == ["rhr", "sleep_min", "steps"] and st["anzahl_trainings"] == 1 and st["trainings_neu"] == 1
    assert st["zuletzt_benutzt"]
    # Der Stand liegt verschlüsselt als meta-Dokument im Konto und synchronisiert auf alle Geräte
    meta = client.get("/konto/daten/meta/health_import").json()["data"]
    assert meta["value"]["werte"] == ["rhr", "sleep_min", "steps"]


def test_fehler_wird_fuer_den_assistenten_gemerkt(client, token):
    assert post(client, token, {"schritte": "viele"}).status_code == 400
    st = client.get("/konto/health/status").json()
    assert st["fehler"]["code"] == "leer" and st["letzte_uebertragung"] is None
    # Erfolgreiche Übertragung löscht den Fehler
    assert post(client, token, {"schritte": 100}).status_code == 200
    st = client.get("/konto/health/status").json()
    assert st["fehler"] is None and st["werte"] == ["steps"]


def test_neue_werte(client, token):
    d = today().isoformat()
    r = post(client, token, {"datum": d, "aktive_energie": ["210 kcal", "305"], "vo2max": "42,7 ml/(kg·min)",
                             "gehstrecke_km": ["3,25", "2,5"]})
    assert r.status_code == 200, r.text
    m = client.get(f"/konto/daten/metrics/{d}").json()["data"]
    assert (m["active_kcal"], m["vo2max"], m["distance_km"]) == (515, 42.7, 5.75)


@pytest.mark.parametrize("raw,minutes", [
    ("7 Std., 12 Min.", 432), ("1 h 30 min", 90), ("7:12", 432), ("25920 s", 432), (["3 h", "4 h 12 min"], 432),
    ([3600, 3600, 18720], 432),   # Sekunden (Summe > 1440)
    ([90, 120, 222], 432),        # Minuten
    (["3,5", "3,7"], 432),        # Stunden
])
def test_schlaf_in_jeder_einheit(raw, minutes):
    from strivon_api.health import sleep_minutes
    assert round(sleep_minutes(raw)) == minutes


def test_schlaf_feld_im_import(client, token):
    d = today().isoformat()
    assert post(client, token, {"datum": d, "schlaf_sek": 27000}).status_code == 200
    assert client.get(f"/konto/daten/metrics/{d}").json()["data"]["sleep_min"] == 450


@pytest.mark.parametrize("raw,ok", [
    ("https://www.icloud.com/shortcuts/0123456789abcdef0123456789abcdef", True),
    ("https://icloud.com/shortcuts/0123456789abcdef0123456789abcdef/", True),
    ("http://www.icloud.com/shortcuts/0123456789abcdef0123456789abcdef", False),
    ("https://evil.example/shortcuts/0123456789abcdef0123456789abcdef", False),
    ("https://www.icloud.com/shortcuts/../x", False),
    ("", False),
])
def test_kurzbefehl_link(raw, ok):
    from strivon_api.config import _shortcut_url
    out = _shortcut_url(raw)
    assert (out == "https://www.icloud.com/shortcuts/0123456789abcdef0123456789abcdef") is ok
    assert ok or out == ""


def test_kurzbefehl_im_status(client, token, settings_patch):
    assert client.get("/konto/status").json()["health_kurzbefehl_url"] is None
    url = "https://www.icloud.com/shortcuts/0123456789abcdef0123456789abcdef"
    settings_patch(health_shortcut_url=url)
    assert client.get("/konto/status").json()["health_kurzbefehl_url"] == url
    assert client.get("/konto/health/status").json()["kurzbefehl_url"] == url
    settings_patch(health_shortcut_url=url, health_import_enabled=False)
    assert client.get("/konto/status").json()["health_kurzbefehl_url"] is None


def test_listen_als_textzeilen_und_dauer_mit_einheit(client, token):
    d = today().isoformat()
    body = {"datum": d, "schritte": "4.210\n3.000", "hrv": "40 ms\n50 ms",
            "trainings": [{"art": "Outdoor Lauf", "start": "20. Dez. 2026 um 07:10", "dauer": "1 Std., 5 Min."}]}
    r = post(client, token, body)
    assert r.status_code == 200, r.text
    m = client.get(f"/konto/daten/metrics/{d}").json()["data"]
    assert m["steps"] == 7210 and m["hrv"] == 45
    acts = [x["data"] for x in client.get("/konto/daten/activities").json()["docs"]]
    run = next(a for a in acts if a["source"] == "Apple Health")
    assert run["sport"] == "run" and run["duration_sec"] == 3900 and run["start"] == "2026-12-20T06:10:00.000Z"
