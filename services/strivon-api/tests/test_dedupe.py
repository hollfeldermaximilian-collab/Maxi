"""Ein Training nur einmal: Apple Health (z. B. von Garmin Connect), Strava und STRIVON-Einheiten werden über die
Zeitspanne erkannt und zusammengeführt – egal in welcher Reihenfolge sie ankommen."""
import datetime as dt

import pytest

from conftest import CSRF, login_email
from test_health import post, token  # noqa: F401  (Fixture)
from test_verbindungen import apps, connect, docs, iso, setup_strava, strava_activity  # noqa: F401  (Fixture)

NOW = dt.datetime.now(dt.UTC).replace(microsecond=0)
T0 = NOW - dt.timedelta(days=1, hours=4)


def z(t: dt.datetime) -> str:
    return t.astimezone(dt.UTC).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def put_session(client, sid, start, minutes, **over):
    doc = {"id": sid, "status": "done", "title": "Ganzkörper A", "date": start.date().isoformat(),
           "started_at": z(start), "ended_at": z(start + dt.timedelta(minutes=minutes)), "exercises": [],
           "updated_at": z(NOW - dt.timedelta(hours=1))}
    doc.update(over)
    assert client.put(f"/konto/daten/sessions/{sid}", json=doc, headers=CSRF).status_code == 200


def health_workout(start, minutes, art="Krafttraining", **over):
    w = {"art": art, "start": iso(start), "dauer_min": minutes, "kcal": 412, "quelle": "Connect", "bundle": "com.garmin.connect.mobile"}
    w.update(over)
    return w


# ------------------------------------------------------------------ Regeln
def test_regeln():
    from strivon_api.dedupe import app_name, same_training
    h = dt.timedelta
    a = (T0, T0 + h(minutes=60))
    assert same_training(a, (T0 + h(minutes=25), T0 + h(minutes=85)), "strength", "strength")      # 35 von 60 min
    assert not same_training(a, (T0 + h(minutes=40), T0 + h(minutes=100)), "strength", "strength")  # nur 20 min
    assert not same_training(a, (T0 + h(minutes=20), T0 + h(minutes=80)), "run", "strength")       # 67 % reicht nicht
    assert same_training(a, (T0 + h(minutes=5), T0 + h(minutes=55)), "run", "strength")            # ganz innerhalb
    assert same_training(a, (T0 + h(minutes=8), T0 + h(minutes=70)), "other", "strength")
    assert same_training((T0, None), (T0 + h(seconds=90), T0 + h(minutes=30)))                     # ohne Dauer: Start
    assert not same_training((T0, None), (T0 + h(minutes=5), T0 + h(minutes=30)))
    assert app_name("Connect", "com.garmin.connect.mobile") == "Garmin Connect"
    assert app_name("Connect") == "Garmin Connect"
    assert app_name("Apple Watch von Maxi", "com.apple.health.81D3") == "Apple Watch"
    assert app_name("iPhone von Maxi", "") is None
    assert app_name("Strava", "com.strava.stravaride") == "Strava"
    assert app_name("Meine Lauf-App", "de.example.lauf") == "Meine Lauf-App"


# ------------------------------------------------------------------ Apple Health ↔ STRIVON-Einheit
def test_health_haengt_an_einheit(client, token):  # noqa: F811
    put_session(client, "s1", T0, 62)
    body = {"trainings": [health_workout(T0 + dt.timedelta(minutes=1), 60)]}
    r = post(client, token, body).json()
    assert r["trainings"] == {"neu": 0, "doppelt": 0, "verknuepft": 1}
    assert not [k for k in docs(client, "activities") if k.startswith("hk-")]
    s = client.get("/konto/daten/sessions/s1").json()["data"]
    (e,) = s["extern"]
    assert e["quelle"] == "Garmin Connect" and e["ueber"] == "Apple Health" and e["kcal"] == 412 and e["dauer_sec"] == 3600
    assert s["exercises"] == [] and s["title"] == "Ganzkörper A"
    # nochmal übertragen: nichts doppelt, kein zweiter Eintrag
    post(client, token, body)
    assert len(client.get("/konto/daten/sessions/s1").json()["data"]["extern"]) == 1
    assert not [k for k in docs(client, "activities") if k.startswith("hk-")]


def test_andere_sportart_nur_bei_grosser_ueberschneidung(client, token):  # noqa: F811
    put_session(client, "s1", T0, 60)
    # Lauf beginnt 20 min vor Ende der Einheit: 20 von 30 min = 67 % → eigenes Training
    r = post(client, token, {"trainings": [health_workout(T0 + dt.timedelta(minutes=40), 30, art="Laufen")]}).json()
    assert r["trainings"]["neu"] == 1 and r["trainings"]["verknuepft"] == 0
    assert "extern" not in client.get("/konto/daten/sessions/s1").json()["data"]


def test_nur_abgeschlossene_einheiten(client, token):  # noqa: F811
    put_session(client, "s1", T0, 60, status="active")
    r = post(client, token, {"trainings": [health_workout(T0, 60)]}).json()
    assert r["trainings"]["neu"] == 1


# ------------------------------------------------------------------ Apple Health ↔ Strava (dasselbe Garmin-Training)
def test_health_dann_strava(client, apps, token):  # noqa: F811
    login_email(client, "a@example.org")
    post(client, token, {"trainings": [health_workout(T0, 30, art="Laufen", distanz_km="5,0")]})
    hk = [k for k in docs(client, "activities") if k.startswith("hk-")]
    assert len(hk) == 1
    setup_strava(apps, [strava_activity(1, T0 + dt.timedelta(seconds=40))])  # 30 min, Start 40 s später
    connect(client, "strava")
    acts = docs(client, "activities")
    assert "strava_1" not in acts and len(acts) == 1
    a = acts[hk[0]]
    assert a["app"] == "Garmin Connect" and a["stats"]["kcal"] == 412
    assert a["stats"]["avg_hr"] == 151 and a["extern"][0]["quelle"] == "Strava"   # Fehlendes ergänzt
    assert a["distance_m"] == 5000                                                  # Vorhandenes bleibt


def test_strava_dann_health(client, apps, token):  # noqa: F811
    login_email(client, "a@example.org")
    setup_strava(apps, [strava_activity(1, T0)])
    connect(client, "strava")
    r = post(client, token, {"trainings": [health_workout(T0 + dt.timedelta(minutes=3), 31, art="Laufen")]}).json()
    assert r["trainings"] == {"neu": 0, "doppelt": 1, "verknuepft": 0}
    acts = docs(client, "activities")
    assert list(acts) == ["strava_1"]
    assert acts["strava_1"]["stats"]["kcal"] == 412 and acts["strava_1"]["extern"][0]["quelle"] == "Garmin Connect"


def test_strava_haengt_an_einheit(client, apps):  # noqa: F811
    login_email(client, "a@example.org")
    put_session(client, "s1", T0, 45)
    setup_strava(apps, [strava_activity(1, T0 + dt.timedelta(minutes=2), sport_type="WeightTraining", type="WeightTraining",
                                        moving_time=2500, elapsed_time=2600, distance=0)])
    connect(client, "strava")
    assert "strava_1" not in docs(client, "activities")
    assert client.get("/konto/daten/sessions/s1").json()["data"]["extern"][0]["quelle"] == "Strava"
    # erneut abrufen: nicht doppelt anhängen
    client.post("/konto/verbindungen/strava/abrufen", headers=CSRF)
    assert len(client.get("/konto/daten/sessions/s1").json()["data"]["extern"]) == 1


# ------------------------------------------------------------------ Grenzen
def test_geloescht_bleibt_geloescht(client, token):  # noqa: F811
    body = {"trainings": [health_workout(T0, 30, art="Laufen")]}
    post(client, token, body)
    (hk,) = [k for k in docs(client, "activities") if k.startswith("hk-")]
    assert client.delete(f"/konto/daten/activities/{hk}", headers=CSRF).status_code == 200
    assert post(client, token, body).json()["trainings"]["neu"] == 0
    assert not docs(client, "activities")


def test_handeintrag_ohne_uhrzeit_zaehlt_nicht(client, token):  # noqa: F811
    day = T0.astimezone(dt.timezone(dt.timedelta(hours=1))).date().isoformat()
    client.put("/konto/daten/activities/m1", headers=CSRF, json={"id": "m1", "source": "manuell", "sport": "run",
                                                                 "start": f"{day}T12:00:00", "duration_sec": 1800})
    noon = dt.datetime.fromisoformat(f"{day}T12:00:00+01:00")
    r = post(client, token, {"trainings": [health_workout(noon, 30, art="Laufen")]}).json()
    assert r["trainings"]["neu"] == 1


@pytest.mark.parametrize("minutes", [5, 59])
def test_kurz_innerhalb_der_einheit(client, token, minutes):  # noqa: F811
    put_session(client, "s1", T0, 60)
    r = post(client, token, {"trainings": [health_workout(T0 + dt.timedelta(minutes=1), minutes, art="HIIT")]}).json()
    assert r["trainings"]["verknuepft"] == 1
