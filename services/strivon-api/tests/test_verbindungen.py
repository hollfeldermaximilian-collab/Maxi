"""Verbundene Apps: OAuth-Ablauf, Token-Erneuerung, Zuordnung der Daten je Anbieter, Trennen (alles ohne Netz)."""
import datetime as dt
import time
import urllib.parse

import pytest
from conftest import CSRF, login_email
from test_ios import bearer, register_app

APPS = ("strava", "polar", "whoop", "oura", "fitbit", "withings")


class FakeHttp:
    """Ersetzt integrations.http: Antworten je (Methode, URL), der Reihe nach (die letzte wiederholt sich)."""

    def __init__(self):
        self.routes: dict[tuple[str, str], list] = {}
        self.prefixes: list[tuple[str, str, tuple]] = []
        self.calls: list[dict] = []

    def on(self, method, url, *responses):
        self.routes[(method, url)] = list(responses)
        return self

    def prefix(self, method, start, response):
        """Für Adressen mit Datum darin (z. B. …/sleep/date/2026-01-01/2026-03-31.json)."""
        self.prefixes.append((method, start, response))

    def __call__(self, method, url, *, params=None, data=None, json_body=None, headers=None, auth=None):
        self.calls.append({"method": method, "url": url, "params": params, "data": data, "json": json_body,
                           "headers": headers or {}, "auth": auth})
        seq = self.routes.get((method, url))
        if not seq:
            for m, start, response in self.prefixes:
                if m == method and url.startswith(start):
                    return response
            return 404, {"error": "not found"}
        r = seq.pop(0) if len(seq) > 1 else seq[0]
        return r(params, data) if callable(r) else r

    def urls(self, method=None):
        return [c["url"] for c in self.calls if method in (None, c["method"])]


@pytest.fixture()
def apps(monkeypatch):
    for a in APPS:
        monkeypatch.setenv(f"STRIVON_{a.upper()}_CLIENT_ID", f"{a}-id")
        monkeypatch.setenv(f"STRIVON_{a.upper()}_CLIENT_SECRET", f"{a}-geheim")
    fake = FakeHttp()
    from strivon_api import integrations
    monkeypatch.setattr(integrations, "http", fake)
    return fake


def iso(t: dt.datetime) -> str:
    return t.astimezone(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


NOW = dt.datetime.now(dt.UTC).replace(microsecond=0)
T1 = NOW - dt.timedelta(days=2, hours=3)
T2 = NOW - dt.timedelta(days=1, hours=5)


def connect(client, app, code="code123"):
    r = client.get(f"/konto/verbindungen/{app}/verbinden", follow_redirects=False)
    assert r.status_code == 302, r.text
    loc = urllib.parse.urlsplit(r.headers["location"])
    q = dict(urllib.parse.parse_qsl(loc.query))
    r = client.get(f"/konto/verbindungen/{app}/rueckruf", params={"code": code, "state": q["state"]}, follow_redirects=False)
    assert r.status_code == 303
    return loc, q, r.headers["location"]


def docs(client, coll):
    return {d["id"]: d["data"] for d in client.get(f"/konto/daten/{coll}").json()["docs"]}


def overview(client):
    return {a["id"]: a for a in client.get("/konto/verbindungen").json()["anbieter"]}


# ------------------------------------------------------------------ Strava: ganzer Ablauf
def strava_activity(i, start, **over):
    a = {"id": i, "name": f"Lauf {i}", "sport_type": "Run", "type": "Run", "start_date": iso(start),
         "start_date_local": (start + dt.timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%SZ"), "moving_time": 1800,
         "elapsed_time": 1900, "distance": 5012.4, "total_elevation_gain": 42.0, "average_heartrate": 151.3,
         "max_heartrate": 178}
    a.update(over)
    return a


def setup_strava(apps, activities, token=None):
    token = token or {"access_token": "acc1", "refresh_token": "ref1", "expires_at": time.time() + 3600,
                      "athlete": {"id": 777}}
    apps.on("POST", "https://www.strava.com/oauth/token", (200, token))
    apps.on("GET", "https://www.strava.com/api/v3/athlete/activities", (200, activities))
    apps.on("POST", "https://www.strava.com/oauth/deauthorize", (200, {}))


def test_uebersicht_ohne_einrichtung(client):
    login_email(client, "a@example.org")
    ov = overview(client)
    assert set(ov) == set(APPS)
    assert not any(a["eingerichtet"] or a["verbunden"] for a in ov.values())
    # Clients bekommen nur „eingerichtet ja/nein“ – keine Betreiber-Befehle, keine Domain des Betreibers
    raw = client.get("/konto/verbindungen").text
    assert "befehl" not in raw and "malinpaulainvestieren" not in raw and "hinweis" not in raw
    r = client.get("/konto/verbindungen/strava/verbinden", follow_redirects=False)
    assert r.headers["location"] == "/#verbindungen/fehler-nicht-eingerichtet-strava"
    assert client.get("/konto/status").json()["verbindungen"] == []


def test_nur_angemeldet(client, apps):
    assert client.get("/konto/verbindungen").status_code == 401
    r = client.get("/konto/verbindungen/strava/verbinden", follow_redirects=False)
    assert r.headers["location"] == "/#verbindungen/fehler-anmelden-strava"


def test_strava_verbinden_und_abrufen(client, apps):
    uid = login_email(client, "a@example.org")
    assert client.get("/konto/status").json()["verbindungen"] == list(APPS)
    setup_strava(apps, [strava_activity(1, T1), strava_activity(2, T2, sport_type="GravelRide", name="Kies")])
    loc, q, back = connect(client, "strava")
    assert loc.netloc == "www.strava.com" and q["client_id"] == "strava-id" and q["scope"] == "read,activity:read_all"
    assert q["redirect_uri"] == "https://strivon.test/konto/verbindungen/strava/rueckruf"
    assert back == "/#verbindungen/ok-strava"
    tok_call = next(c for c in apps.calls if c["url"].endswith("/oauth/token"))
    assert tok_call["data"]["client_secret"] == "strava-geheim" and tok_call["data"]["code"] == "code123"
    acts = docs(client, "activities")
    a = acts["strava_1"]
    assert a["sport"] == "run" and a["distance_m"] == 5012 and a["duration_sec"] == 1800 and a["source"] == "Strava"
    assert a["stats"] == {"avg_hr": 151, "max_hr": 178, "elev_gain_m": 42, "moving_sec": 1800, "elapsed_sec": 1900}
    assert a["date"] == (T1 + dt.timedelta(hours=1)).strftime("%Y-%m-%d") and a["title"] == "Lauf 1"
    assert acts["strava_2"]["sport"] == "bike"
    ov = overview(client)["strava"]
    assert ov["verbunden"] and ov["letzter_abruf"] and ov["fehler"] is None and ov["ergebnis"]["neu"] == 2
    # Tokens liegen nur verschlüsselt in der Datenbank
    from strivon_api import db
    with db.conn() as c:
        row = c.execute("SELECT tokens, external_id FROM connections WHERE user_id = %s", (uid,)).fetchone()
    assert b"acc1" not in bytes(row["tokens"]) and row["external_id"] == "777"
    # Nochmal abrufen: nichts doppelt
    r = client.post("/konto/verbindungen/strava/abrufen", headers=CSRF)
    assert r.status_code == 200 and r.json()["neu"] == 0 and r.json()["bekannt"] == 2
    # Export nennt die Verbindung, aber nie Tokens
    ex = client.get("/konto/export").json()
    assert ex["verbindungen"][0]["provider"] == "strava" and "tokens" not in ex["verbindungen"][0]


def test_doppelte_und_geloeschte_trainings(client, apps):
    login_email(client, "a@example.org")
    # Dasselbe Training kam schon über Apple Health (Start 30 s daneben)
    client.put("/konto/daten/activities/hk-1", headers=CSRF,
               json={"id": "hk-1", "sport": "run", "start": iso(T1 + dt.timedelta(seconds=30)), "updated_at": "2026-01-01T00:00:00.000Z"})
    setup_strava(apps, [strava_activity(1, T1), strava_activity(2, T2)])
    connect(client, "strava")
    acts = docs(client, "activities")
    assert "strava_1" not in acts and "strava_2" in acts
    # Von Hand gelöscht → kommt nicht wieder
    assert client.delete("/konto/daten/activities/strava_2", headers=CSRF).status_code == 200
    r = client.post("/konto/verbindungen/strava/abrufen", headers=CSRF).json()
    assert r["neu"] == 0 and "strava_2" not in docs(client, "activities")


def test_token_erneuern_und_entzogen(client, apps):
    uid = login_email(client, "a@example.org")
    setup_strava(apps, [], token={"access_token": "alt", "refresh_token": "r-alt", "expires_at": time.time() - 10,
                                  "athlete": {"id": 1}})
    connect(client, "strava")  # erster Abruf erneuert sofort (abgelaufen)
    refreshes = [c for c in apps.calls if c["url"].endswith("/oauth/token") and c["data"]["grant_type"] == "refresh_token"]
    assert refreshes and refreshes[0]["data"]["refresh_token"] == "r-alt"
    # 401 beim Abruf → einmal erneuern und wiederholen
    apps.on("POST", "https://www.strava.com/oauth/token",
            (200, {"access_token": "neu2", "refresh_token": "r-neu2", "expires_at": time.time() + 3600}))
    apps.on("GET", "https://www.strava.com/api/v3/athlete/activities", (401, {"message": "Authorization Error"}),
            (200, [strava_activity(5, T2)]))
    assert client.post("/konto/verbindungen/strava/abrufen", headers=CSRF).json()["neu"] == 1
    gets = [c for c in apps.calls if c["method"] == "GET"]
    assert gets[-1]["headers"]["Authorization"] == "Bearer neu2"
    from strivon_api import db, integrations
    with db.conn() as c:
        row = c.execute("SELECT tokens FROM connections WHERE user_id = %s", (uid,)).fetchone()
    assert integrations.load_tokens(row, uid, "strava").refresh == "r-neu2"
    # Zugriff bei Strava entzogen: Erneuern scheitert → ehrlich „getrennt“
    apps.on("GET", "https://www.strava.com/api/v3/athlete/activities", (401, {}))
    apps.on("POST", "https://www.strava.com/oauth/token", (400, {"error": "invalid_grant"}))
    r = client.post("/konto/verbindungen/strava/abrufen", headers=CSRF)
    assert r.status_code == 502 and r.json()["code"] == "getrennt"
    assert overview(client)["strava"]["fehler"] == "getrennt"


def test_vorgang_nur_einmal_und_nur_fuer_dieselbe_person(client, apps):
    login_email(client, "a@example.org")
    setup_strava(apps, [])
    r = client.get("/konto/verbindungen/strava/verbinden", follow_redirects=False)
    state = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(r.headers["location"]).query))["state"]
    # Andere Person (anderer Browser) löst den Rückweg ein → abgelehnt
    client.cookies.clear()
    login_email(client, "b@example.org")
    r = client.get("/konto/verbindungen/strava/rueckruf", params={"code": "x", "state": state}, follow_redirects=False)
    assert r.headers["location"] == "/#verbindungen/fehler-sitzung-strava"
    r = client.get("/konto/verbindungen/strava/rueckruf", params={"code": "x", "state": state}, follow_redirects=False)
    assert r.headers["location"] == "/#verbindungen/fehler-abgelaufen-strava"
    r = client.get("/konto/verbindungen/strava/rueckruf", params={"error": "access_denied", "state": state},
                   follow_redirects=False)
    assert r.headers["location"] == "/#verbindungen/fehler-abgebrochen-strava"
    assert not overview(client)["strava"]["verbunden"]


def test_trennen_mit_und_ohne_loeschen(client, apps):
    login_email(client, "a@example.org")
    setup_strava(apps, [strava_activity(1, T1)])
    connect(client, "strava")
    r = client.request("DELETE", "/konto/verbindungen/strava", headers=CSRF).json()
    assert r["ok"] and r["beim_anbieter_beendet"] and r["geloescht"] is None
    assert "https://www.strava.com/oauth/deauthorize" in apps.urls("POST")
    assert "strava_1" in docs(client, "activities") and not overview(client)["strava"]["verbunden"]
    connect(client, "strava")
    r = client.request("DELETE", "/konto/verbindungen/strava?loeschen=1", headers=CSRF).json()
    assert r["geloescht"]["trainings"] == 1 and "strava_1" not in docs(client, "activities")


# ------------------------------------------------------------------ iOS-App: Verbinden ohne Webseite
def native_start(client, raw, app="strava"):
    r = client.post(f"/konto/verbindungen/{app}/nativ", headers=bearer(raw))
    assert r.status_code == 200, r.text
    loc = urllib.parse.urlsplit(r.json()["url"])
    q = dict(urllib.parse.parse_qsl(loc.query))
    assert q["state"].startswith("n.")
    return loc, q


def app_back(r):
    assert r.status_code == 303
    back = urllib.parse.urlsplit(r.headers["location"])
    assert (back.scheme, back.netloc) == ("strivon", "verbindung")
    return dict(urllib.parse.parse_qsl(back.query))


def test_nativ_verbinden_ohne_webseite(client, apps):
    raw = register_app(client)
    setup_strava(apps, [strava_activity(5, T1)])
    loc, q = native_start(client, raw)
    assert loc.netloc == "www.strava.com" and q["redirect_uri"] == "https://strivon.test/konto/verbindungen/strava/rueckruf"
    # Rückruf im Browser der App: nichts wird eingelöst, state und Code gehen zurück in die App
    back = app_back(client.get("/konto/verbindungen/strava/rueckruf", params={"code": "c-nativ", "state": q["state"]},
                               follow_redirects=False))
    assert back == {"app": "strava", "state": q["state"], "code": "c-nativ"}
    assert not any(c["url"].endswith("/oauth/token") for c in apps.calls)
    ov = {a["id"]: a for a in client.get("/konto/verbindungen", headers=bearer(raw)).json()["anbieter"]}
    assert not ov["strava"]["verbunden"]
    # Eine andere Sitzung kann den Vorgang nicht übernehmen (und er ist danach verbraucht)
    other = register_app(client, "andere@example.org")
    r = client.post("/konto/verbindungen/strava/nativ/abschliessen", json={"state": back["state"], "code": back["code"]},
                    headers=bearer(other))
    assert r.status_code == 403 and r.json()["code"] == "sitzung"
    r = client.post("/konto/verbindungen/strava/nativ/abschliessen", json={"state": back["state"], "code": back["code"]},
                    headers=bearer(raw))
    assert r.status_code == 400 and r.json()["code"] == "abgelaufen"
    # Neuer Vorgang, diesmal von der richtigen Sitzung abgeschlossen
    _, q = native_start(client, raw)
    back = app_back(client.get("/konto/verbindungen/strava/rueckruf", params={"code": "c2", "state": q["state"]},
                               follow_redirects=False))
    r = client.post("/konto/verbindungen/strava/nativ/abschliessen", json={"state": back["state"], "code": back["code"]},
                    headers=bearer(raw))
    assert r.status_code == 200 and r.json() == {"ok": True}
    tok_call = [c for c in apps.calls if c["url"].endswith("/oauth/token")][-1]
    assert tok_call["data"]["code"] == "c2" and tok_call["data"]["client_secret"] == "strava-geheim"
    ov = {a["id"]: a for a in client.get("/konto/verbindungen", headers=bearer(raw)).json()["anbieter"]}
    assert ov["strava"]["verbunden"]
    acts = {d["id"] for d in client.get("/konto/daten/activities", headers=bearer(raw)).json()["docs"]}
    assert "strava_5" in acts


def test_nativ_abbruch_fehler_und_web_vorgang(client, apps):
    raw = register_app(client)
    _, q = native_start(client, raw, "oura")
    back = app_back(client.get("/konto/verbindungen/oura/rueckruf", params={"error": "access_denied", "state": q["state"]},
                               follow_redirects=False))
    assert back == {"app": "oura", "fehler": "abgebrochen"}
    # Abbruch ohne state (kein Cookie im Browser der App) → ebenfalls zurück in die App
    back = app_back(client.get("/konto/verbindungen/oura/rueckruf", params={"error": "server_error"}, follow_redirects=False))
    assert back == {"app": "oura", "fehler": "anbieter"}
    # Ein Web-Vorgang (ohne Kennzeichen der App) lässt sich nicht über die App einlösen
    r = client.post("/konto/verbindungen/oura/nativ/abschliessen", json={"state": "x" * 32, "code": "c"}, headers=bearer(raw))
    assert r.status_code == 403 and r.json()["code"] == "sitzung"
    assert client.post("/konto/verbindungen/oura/nativ", headers=CSRF).status_code == 401
    assert client.post("/konto/verbindungen/nix/nativ", headers=bearer(raw)).status_code == 404


def test_nativ_nicht_eingerichtet(client):
    raw = register_app(client)
    r = client.post("/konto/verbindungen/fitbit/nativ", headers=bearer(raw))
    assert r.status_code == 409 and r.json()["code"] == "nicht-eingerichtet"


# ------------------------------------------------------------------ Tageswerte: Handeintrag bleibt, Löschen räumt auf
def test_oura_werte_und_handeintrag(client, apps):
    login_email(client, "a@example.org")
    d1 = (NOW - dt.timedelta(days=2)).date().isoformat()
    d2 = (NOW - dt.timedelta(days=1)).date().isoformat()
    client.put(f"/konto/daten/metrics/{d1}", headers=CSRF,
               json={"id": d1, "date": d1, "rhr": 49, "source": "manuell", "updated_at": "2026-01-01T00:00:00.000Z"})
    apps.on("POST", "https://api.ouraring.com/oauth/token",
            (200, {"access_token": "o1", "refresh_token": "or1", "expires_in": 86400}))
    apps.on("GET", "https://api.ouraring.com/v2/usercollection/personal_info", (200, {"id": "oura-user"}))
    apps.on("GET", "https://api.ouraring.com/v2/usercollection/sleep", (200, {"data": [
        {"day": d1, "type": "long_sleep", "total_sleep_duration": 27000, "average_hrv": 61, "lowest_heart_rate": 52},
        {"day": d1, "type": "sleep", "total_sleep_duration": 1200, "average_hrv": 20, "lowest_heart_rate": 70},
        {"day": d2, "type": "long_sleep", "total_sleep_duration": 25200, "average_hrv": 55, "lowest_heart_rate": 54}],
        "next_token": None}))
    apps.on("GET", "https://api.ouraring.com/v2/usercollection/daily_activity", (200, {"data": [{"day": d2, "steps": 8432}]}))
    apps.on("GET", "https://api.ouraring.com/v2/usercollection/workout", (200, {"data": [
        {"id": "w1", "activity": "cycling", "start_datetime": iso(T1), "end_datetime": iso(T1 + dt.timedelta(minutes=45)),
         "distance": 15000, "calories": 410}]}))
    apps.on("GET", "https://api.ouraring.com/oauth/revoke", (200, {}))
    loc, q, back = connect(client, "oura")
    assert q["scope"] == "personal daily heartrate workout" and back == "/#verbindungen/ok-oura"
    m = docs(client, "metrics")
    assert m[d1]["rhr"] == 49 and m[d1]["sleep_min"] == 450 and m[d1]["hrv"] == 61  # Handeintrag bleibt
    assert m[d2] == {**m[d2], "sleep_min": 420, "hrv": 55, "rhr": 54, "steps": 8432}
    assert m[d2]["imports"]["oura"]["quelle"] == "Oura" and m[d2]["source"] == "Oura"
    a = docs(client, "activities")["oura_w1"]
    assert a["sport"] == "bike" and a["duration_sec"] == 2700 and a["stats"]["kcal"] == 410
    # Neuer Wert von Oura überschreibt den alten importierten Wert, nicht aber den Handeintrag
    apps.on("GET", "https://api.ouraring.com/v2/usercollection/sleep", (200, {"data": [
        {"day": d2, "type": "long_sleep", "total_sleep_duration": 25800, "average_hrv": 57, "lowest_heart_rate": 53}]}))
    client.post("/konto/verbindungen/oura/abrufen", headers=CSRF)
    m = docs(client, "metrics")
    assert m[d2]["sleep_min"] == 430 and m[d1]["rhr"] == 49
    r = client.request("DELETE", "/konto/verbindungen/oura?loeschen=1", headers=CSRF).json()
    assert r["beim_anbieter_beendet"] and r["geloescht"]["tage"] == 2
    m = docs(client, "metrics")
    assert m[d1]["rhr"] == 49 and "sleep_min" not in m[d1] and "steps" not in m[d2] and "imports" not in m[d2]


# ------------------------------------------------------------------ übrige Anbieter: Ablauf und Zuordnung
def test_polar(client, apps):
    login_email(client, "a@example.org")
    apps.on("POST", "https://polarremote.com/v2/oauth2/token",
            (200, {"access_token": "p1", "token_type": "bearer", "expires_in": 315359999, "x_user_id": 4242}))
    apps.on("POST", "https://www.polaraccesslink.com/v3/users", (409, {}))
    local = (T1 + dt.timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M:%S")
    apps.on("GET", "https://www.polaraccesslink.com/v3/exercises", (200, [
        {"id": "ex1", "start_time": local, "start_time_utc_offset": 120, "duration": "PT1H2M3S", "distance": 10234.5,
         "heart_rate": {"average": 145, "maximum": 181}, "calories": 712, "sport": "RUNNING", "detailed_sport_info": "RUNNING"}]))
    day = (NOW - dt.timedelta(days=1)).date().isoformat()
    apps.on("GET", "https://www.polaraccesslink.com/v3/users/sleep", (200, {"nights": [
        {"date": day, "light_sleep": 14400, "deep_sleep": 5400, "rem_sleep": 6000, "unrecognized_sleep_stage": 600}]}))
    apps.on("GET", "https://www.polaraccesslink.com/v3/users/nightly-recharge",
            (200, {"recharges": [{"date": day, "heart_rate_variability_avg": 48}]}))
    apps.on("DELETE", "https://www.polaraccesslink.com/v3/users/4242", (204, None))
    loc, q, back = connect(client, "polar")
    assert back == "/#verbindungen/ok-polar" and q["scope"] == "accesslink.read_all"
    tok = next(c for c in apps.calls if c["url"] == "https://polarremote.com/v2/oauth2/token")
    assert tok["auth"] == ("polar-id", "polar-geheim") and "client_secret" not in tok["data"]
    a = docs(client, "activities")["polar_ex1"]
    assert a["start"] == T1.strftime("%Y-%m-%dT%H:%M:%S.000Z") and a["duration_sec"] == 3723 and a["sport"] == "run"
    assert a["stats"] == {"avg_hr": 145, "max_hr": 181, "kcal": 712}
    assert docs(client, "metrics")[day]["sleep_min"] == 440 and docs(client, "metrics")[day]["hrv"] == 48
    assert client.request("DELETE", "/konto/verbindungen/polar", headers=CSRF).json()["beim_anbieter_beendet"]


def test_whoop(client, apps):
    login_email(client, "a@example.org")
    apps.on("POST", "https://api.prod.whoop.com/oauth/oauth2/token",
            (200, {"access_token": "w1", "refresh_token": "wr1", "expires_in": 3600}))
    apps.on("GET", "https://api.prod.whoop.com/developer/v2/user/profile/basic", (200, {"user_id": 99}))
    apps.on("GET", "https://api.prod.whoop.com/developer/v2/activity/workout",
            (200, {"records": [{"id": "a-1", "start": iso(T1), "end": iso(T1 + dt.timedelta(minutes=50)), "sport_name": "weightlifting",
                                "score": {"average_heart_rate": 120, "max_heart_rate": 160, "kilojoule": 1255.2}}],
                   "next_token": "seite2"}),
            (200, {"records": [{"id": "a-2", "start": iso(T2), "end": iso(T2 + dt.timedelta(minutes=30)), "sport_name": "running",
                                "score": {"distance_meter": 6000}}], "next_token": None}))
    apps.on("GET", "https://api.prod.whoop.com/developer/v2/activity/sleep", (200, {"records": [
        {"start": "2026-01-01T22:00:00Z", "end": iso(NOW - dt.timedelta(days=1)), "timezone_offset": "+01:00", "nap": False,
         "score": {"stage_summary": {"total_light_sleep_time_milli": 12_000_000, "total_slow_wave_sleep_time_milli": 6_000_000,
                                     "total_rem_sleep_time_milli": 6_000_000}}},
        {"start": "x", "end": iso(NOW), "nap": True, "score": {}}]}))
    apps.on("GET", "https://api.prod.whoop.com/developer/v2/recovery", (200, {"records": [
        {"created_at": iso(NOW - dt.timedelta(days=1)), "timezone_offset": "+01:00", "score_state": "SCORED",
         "score": {"resting_heart_rate": 51, "hrv_rmssd_milli": 72.4}}]}))
    apps.on("DELETE", "https://api.prod.whoop.com/developer/v2/user/access", (204, None))
    connect(client, "whoop")
    acts = docs(client, "activities")
    assert acts["whoop_a-1"]["sport"] == "strength" and acts["whoop_a-1"]["stats"]["kcal"] == 300
    assert acts["whoop_a-2"]["sport"] == "run" and acts["whoop_a-2"]["distance_m"] == 6000
    second = [c for c in apps.calls if c["url"].endswith("/activity/workout")][1]
    assert second["params"]["nextToken"] == "seite2"
    day = ((NOW - dt.timedelta(days=1)) + dt.timedelta(hours=1)).date().isoformat()
    m = docs(client, "metrics")[day]
    assert m["sleep_min"] == 400 and m["rhr"] == 51 and m["hrv"] == 72
    # Erneuern schickt scope=offline mit (WHOOP verlangt das)
    from strivon_api import integrations
    tok = integrations.PROVIDERS["whoop"].refresh({"client_id": "whoop-id", "client_secret": "whoop-geheim"},
                                                  integrations.Tokens("w1", "wr1", time.time()))
    assert tok.access == "w1" and apps.calls[-1]["data"]["scope"] == "offline"


def test_fitbit_pkce_und_werte(client, apps):
    login_email(client, "a@example.org")
    apps.on("POST", "https://api.fitbit.com/oauth2/token",
            (200, {"access_token": "f1", "refresh_token": "fr1", "expires_in": 28800, "user_id": "ABC12"}))
    apps.on("GET", "https://api.fitbit.com/1/user/-/activities/list.json", (200, {"activities": [
        {"logId": 555, "activityName": "Walk", "startTime": (T1 + dt.timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%S.000+01:00"),
         "activeDuration": 2_400_000, "distance": 3.2, "distanceUnit": "Kilometer", "averageHeartRate": 101, "calories": 180}],
        "pagination": {"next": ""}}))
    day = (NOW - dt.timedelta(days=1)).date().isoformat()
    base = "https://api.fitbit.com"
    apps.prefix("GET", f"{base}/1.2/user/-/sleep/date/", (200, {"sleep": [
        {"dateOfSleep": day, "minutesAsleep": 412, "isMainSleep": True},
        {"dateOfSleep": day, "minutesAsleep": 40, "isMainSleep": False}]}))
    apps.prefix("GET", f"{base}/1/user/-/activities/heart/date/", (200, {"activities-heart": [
        {"dateTime": day, "value": {"restingHeartRate": 57}}, {"dateTime": "2026-01-01", "value": {}}]}))
    apps.prefix("GET", f"{base}/1/user/-/activities/steps/date/", (200, {"activities-steps": [{"dateTime": day, "value": "9021"}]}))
    apps.prefix("GET", f"{base}/1/user/-/hrv/date/", (200, {"hrv": [{"dateTime": day, "value": {"dailyRmssd": 38.6}}]}))
    apps.prefix("GET", f"{base}/1/user/-/body/log/weight/date/", (200, {"weight": [{"date": day, "weight": 78.4, "fat": 18.2}]}))
    loc, q, back = connect(client, "fitbit")
    assert back == "/#verbindungen/ok-fitbit"
    assert q["code_challenge_method"] == "S256" and len(q["code_challenge"]) >= 43
    tok = next(c for c in apps.calls if c["url"] == "https://api.fitbit.com/oauth2/token")
    assert tok["auth"] == ("fitbit-id", "fitbit-geheim") and len(tok["data"]["code_verifier"]) >= 43
    a = docs(client, "activities")["fitbit_555"]
    assert a["sport"] == "walk" and a["distance_m"] == 3200 and a["duration_sec"] == 2400 and a["start"] == T1.strftime("%Y-%m-%dT%H:%M:%S.000Z")
    m = docs(client, "metrics")[day]
    assert (m["sleep_min"], m["rhr"], m["steps"], m["hrv"], m["weight"], m["body_fat_pct"]) == (412, 57, 9021, 39, 78.4, 18.2)
    data_calls = [c for c in apps.calls if "/date/" in c["url"]]
    assert all(c["headers"].get("Accept-Language") == "de_DE" and c["headers"]["Authorization"] == "Bearer f1" for c in data_calls)


def test_withings_fehler_im_inhalt(client, apps):
    login_email(client, "a@example.org")
    apps.on("POST", "https://wbsapi.withings.net/v2/oauth2",
            (200, {"status": 0, "body": {"userid": 31, "access_token": "wi1", "refresh_token": "wir1", "expires_in": 10800,
                                          "scope": "user.metrics"}}))
    t = int((NOW - dt.timedelta(days=1)).timestamp())
    day = (NOW - dt.timedelta(days=1)).astimezone(__import__("zoneinfo").ZoneInfo("Europe/Berlin")).date().isoformat()

    def measure(params, data):
        if data["action"] == "getmeas":
            return 200, {"status": 0, "body": {"measuregrps": [{"date": t, "measures": [
                {"value": 78450, "type": 1, "unit": -3}, {"value": 191, "type": 6, "unit": -1},
                {"value": 6120, "type": 76, "unit": -2}]}], "more": 0}}
        return 200, {"status": 0, "body": {}}

    def v2measure(params, data):
        if data["action"] == "getactivity":
            return 200, {"status": 0, "body": {"activities": [{"date": day, "steps": 10450}], "more": False}}
        return 200, {"status": 0, "body": {"series": [{"id": 7, "category": 2, "startdate": int(T1.timestamp()),
                                                        "enddate": int(T1.timestamp()) + 1500,
                                                        "data": {"distance": 4200, "hr_average": 150, "calories": 300}}]}}
    apps.on("POST", "https://wbsapi.withings.net/measure", measure)
    apps.on("POST", "https://wbsapi.withings.net/v2/measure", v2measure)
    apps.on("POST", "https://wbsapi.withings.net/v2/sleep",
            (200, {"status": 0, "body": {"series": [{"date": day, "data": {"total_sleep_time": 26400, "hr_min": 50}}]}}))
    loc, q, back = connect(client, "withings")
    assert back == "/#verbindungen/ok-withings" and q["scope"] == "user.info,user.metrics,user.activity"
    tok = next(c for c in apps.calls if c["url"] == "https://wbsapi.withings.net/v2/oauth2")
    assert tok["data"]["action"] == "requesttoken" and tok["data"]["client_secret"] == "withings-geheim"
    m = docs(client, "metrics")[day]
    assert (m["weight"], m["body_fat_pct"], m["muscle_kg"], m["steps"], m["sleep_min"], m["rhr"]) == (78.5, 19.1, 61.2, 10450, 440, 50)
    a = docs(client, "activities")["withings_7"]
    assert a["sport"] == "run" and a["duration_sec"] == 1500 and a["distance_m"] == 4200
    # Withings meldet Fehler mit HTTP 200 und status ≠ 0: abgelaufenes Token → erneuern → wiederholen
    apps.on("POST", "https://wbsapi.withings.net/measure", (200, {"status": 401, "error": "invalid_token"}), measure)
    apps.on("POST", "https://wbsapi.withings.net/v2/oauth2",
            (200, {"status": 0, "body": {"userid": 31, "access_token": "wi2", "refresh_token": "wir2", "expires_in": 10800}}))
    assert client.post("/konto/verbindungen/withings/abrufen", headers=CSRF).status_code == 200
    assert any(c["data"] and c["data"].get("grant_type") == "refresh_token" for c in apps.calls)


# ------------------------------------------------------------------ Hintergrund und Grenzen
def test_hintergrund_ruft_faellige_ab(client, apps):
    uid = login_email(client, "a@example.org")
    setup_strava(apps, [strava_activity(1, T1)])
    connect(client, "strava")
    from strivon_api import db, integrations
    assert integrations.sync_due() == 0  # gerade erst abgerufen
    with db.conn() as c:
        c.execute("UPDATE connections SET last_try_at = now() - interval '7 hours' WHERE user_id = %s", (uid,))
    assert integrations.sync_due() == 1
    # Beim Öffnen der App (auto) nur, wenn der letzte Versuch über eine Stunde her ist
    n = len(apps.calls)
    assert client.post("/konto/verbindungen/abrufen?auto=1", headers=CSRF).json()["ergebnis"] == {}
    assert len(apps.calls) == n
    r = client.post("/konto/verbindungen/abrufen", headers=CSRF).json()
    assert r["ergebnis"]["strava"]["ok"] is True


def test_konto_loeschen_entfernt_verbindungen(client, apps):
    uid = login_email(client, "a@example.org")
    setup_strava(apps, [])
    connect(client, "strava")
    assert client.request("DELETE", "/konto", json={"bestaetigt": True}, headers=CSRF).status_code == 200
    from strivon_api import db
    with db.conn() as c:
        assert c.execute("SELECT count(*) AS n FROM connections WHERE user_id = %s", (uid,)).fetchone()["n"] == 0


def test_zuordnung_hilfen():
    from strivon_api import integrations as i
    assert i._iso_duration("PT1H2M3.5S") == 3723.5 and i._iso_duration("PT45M") == 2700 and i._iso_duration("x") is None
    assert i.sport_of("Indoor Cycling") == "bike" and i.sport_of("Functional Strength Training") == "strength"
    assert i.sport_of("Trail Run") == "run" and i.sport_of("Tischtennis") == "team" and i.sport_of("Bogenschießen") == "other"
    assert i.activity("x", "run", "2026-01-01T10:00:00Z", 30) is None  # unter 1 Minute
    out = {}
    i.put_metric(out, "2026-01-01", "rhr", 500)  # unplausibel → weg
    i.put_metric(out, "2026-01-01", "weight", "78.46")
    assert out == {"2026-01-01": {"weight": 78.5}}
