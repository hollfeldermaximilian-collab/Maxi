import datetime as dt

import pytest

from conftest import CSRF, login_email


def today():
    from zoneinfo import ZoneInfo
    return dt.datetime.now(ZoneInfo("Europe/Berlin")).date()


@pytest.fixture()
def token(client):
    login_email(client, "a@example.org")
    r = client.post("/konto/health/token", headers=CSRF)
    assert r.status_code == 200
    return r.json()["token"]


def post(client, token, body):
    return client.post("/konto/health", json=body, headers={"authorization": f"Bearer {token}"})


def test_token_verwalten(client, token):
    assert token.startswith("stv_")
    st = client.get("/konto/health/token").json()
    assert st["aktiv"] is True and st["zuletzt_benutzt"] is None
    assert post(client, "stv_falsch", {"schritte": 1}).status_code == 401
    r = client.post("/konto/health", json={"schritte": 1})  # Cookie ohne CSRF-Kopf: abgelehnt (Sitzung nur mit CSRF)
    assert r.status_code == 403 and r.json()["code"] == "csrf"
    assert client.request("DELETE", "/konto/health/token", headers=CSRF).json()["ok"]
    assert post(client, token, {"schritte": 1}).status_code == 401


def test_werte_aus_kurzbefehl(client, token):
    d = today().isoformat()
    r = post(client, token, {"datum": d, "schritte": ["4.210", "3.000"], "schlaf_h": "7,5", "ruhepuls": "52 bpm",
                             "hrv": [40, 50], "gewicht": "81,4 kg", "koerperfett": 0.184, "muskelmasse": "36,2"})
    assert r.status_code == 200, r.text
    assert r.json()["werte"]["uebernommen"] == ["body_fat_pct", "hrv", "muscle_kg", "rhr", "sleep_min", "steps", "weight"]
    m = client.get(f"/konto/daten/metrics/{d}").json()["data"]
    assert (m["steps"], m["sleep_min"], m["rhr"], m["hrv"], m["weight"], m["body_fat_pct"], m["muscle_kg"]) == \
        (7210, 450, 52, 45, 81.4, 18.4, 36.2)
    assert m["date"] == d and m["source"] == "health" and m["import"]["quelle"] == "Apple Health"
    assert client.get("/konto/health/token").json()["zuletzt_benutzt"]


def test_handeintrag_gewinnt(client, token):
    d = today().isoformat()
    client.put(f"/konto/daten/metrics/{d}", json={"id": d, "date": d, "weight": 80.0, "sleep_min": 400, "source": "manuell",
                                                   "updated_at": "2026-01-01T00:00:00.000Z"}, headers=CSRF)
    r = post(client, token, {"datum": d, "gewicht": 81.0, "schritte": 9000, "schlaf_min": 400})
    assert r.json()["werte"]["behalten"] == ["weight"]
    m = client.get(f"/konto/daten/metrics/{d}").json()["data"]
    assert m["weight"] == 80.0 and m["steps"] == 9000 and m["source"] == "manuell"
    # Späterer Import aktualisiert eigene Importwerte (Schritte steigen über den Tag)
    post(client, token, {"datum": d, "schritte": 12000})
    assert client.get(f"/konto/daten/metrics/{d}").json()["data"]["steps"] == 12000


def test_trainings_ohne_duplikate(client, token):
    client.put("/konto/daten/activities/act1", json={"id": "act1", "sport": "run", "start": "2026-12-19T07:00:00.000Z",
                                                     "updated_at": "2026-12-19T08:00:00.000Z"}, headers=CSRF)
    body = {"datum": today().isoformat(), "trainings": [
        {"art": "Laufen", "start": "2026-12-19T08:01:00+01:00", "dauer_min": 30, "distanz_km": "5,2", "puls": 150},
        {"art": "Traditionelles Krafttraining", "start": "2026-12-19 18:00", "ende": "2026-12-19 19:05", "kcal": "420"},
        {"art": "Yoga", "start": "kaputt", "dauer_min": 20},
    ]}
    r = post(client, token, body).json()
    assert r["trainings"] == {"neu": 1, "doppelt": 1, "verknuepft": 0}
    assert any("übersprungen" in h for h in r["hinweise"])
    acts = {d["id"]: d["data"] for d in client.get("/konto/daten/activities").json()["docs"]}
    new = next(a for k, a in acts.items() if k.startswith("hk-"))
    assert new["sport"] == "strength" and new["duration_sec"] == 3900 and new["stats"] == {"kcal": 420}
    assert new["start"] == "2026-12-19T17:00:00.000Z" and new["date"] == "2026-12-19" and new["source"] == "Apple Health"
    assert post(client, token, body).json()["trainings"] == {"neu": 0, "doppelt": 2, "verknuepft": 0}


@pytest.mark.parametrize("body,code", [
    ({}, "leer"),
    ({"schritte": "viele"}, "leer"),
    ({"datum": "2020-01-01", "schritte": 5}, "datum"),
    ({"trainings": "x"}, "trainings"),
])
def test_ungueltig(client, token, body, code):
    r = post(client, token, body)
    assert r.status_code == 400 and r.json()["code"] == code


def test_grenzen_werden_eingehalten(client, token):
    r = post(client, token, {"schritte": 5000, "ruhepuls": 400, "gewicht": "3"})
    assert r.json()["werte"]["uebernommen"] == ["steps"]
    assert any("rhr" in h for h in r.json()["hinweise"])


@pytest.mark.parametrize("name,sport", [
    ("Laufen", "run"), ("Outdoor Run", "run"), ("Radfahren", "bike"), ("Indoor Cycling", "bike"), ("Schwimmen", "swim"),
    ("Gehen", "walk"), ("Wandern", "walk"), ("Rudern", "row"), ("Hochintensives Intervalltraining", "hiit"),
    ("Yoga", "yoga"), ("Pilates", "mobility"), ("Traditionelles Krafttraining", "strength"),
    ("Functional Strength Training", "strength"), ("Fußball", "team"), ("Treppensteigen", "other"),
])
def test_sportarten(name, sport):
    from strivon_api.health import sport_of
    assert sport_of(name) == sport
