"""Admin-Panel: Zugriff nur für STRIVON_ADMIN_EMAILS, Kennzahlen, gekürzte Adressen, Aktivität je Tag."""
import datetime as dt
from zoneinfo import ZoneInfo

from conftest import CSRF, ORIGIN, login_email
from fastapi.testclient import TestClient

PW = "richtig-geheim-1"
ADMIN = "chef@beispiel.de"


def neuer_client(app, client):
    c = TestClient(app, base_url=ORIGIN)
    c.mails = client.mails
    return c


def registrieren(c, email, name=None):
    r = c.post("/konto/registrieren", json={"email": email, "passwort": PW, "name": name}, headers=CSRF)
    assert r.status_code == 200, r.text
    return c.get("/konto/status").json()["user"]["id"]


def test_maskiert():
    from strivon_api.admin import maskiert
    assert maskiert("max@beispiel.de") == "m***@beispiel.de"
    assert maskiert("a@b.beispiel.de") == "a***@b.beispiel.de"
    assert maskiert(None) is None and maskiert("") is None and maskiert("kein-at") is None


def test_kein_zugriff_ohne_login_oder_admin(client, app, settings_patch):
    settings_patch(admins=(ADMIN,))
    r = client.get("/konto/admin/uebersicht")
    assert r.status_code == 401 and r.json()["code"] == "session_expired"
    login_email(client, "nutzer@beispiel.de")
    r = client.get("/konto/admin/uebersicht")
    assert r.status_code == 403 and r.json()["code"] == "kein_admin"
    assert "admin" not in client.get("/konto/status").json()["user"]
    # Moderation allein reicht nicht
    settings_patch(admins=(ADMIN,), moderators=("nutzer@beispiel.de",))
    assert client.get("/konto/admin/uebersicht").status_code == 403


def test_uebersicht_zahlen(client, app, settings_patch):
    from strivon_api import db
    settings_patch(admins=(ADMIN,))
    anna_c = neuer_client(app, client)
    anna = registrieren(anna_c, "anna@beispiel.de", "Anna")
    posts = {"items": [{"id": "p1", "text": "Lauf"}, {"id": "p2", "text": "Kraft"}]}
    assert anna_c.put(f"/konto/gemeinsam/posts/{anna}", json=posts, headers=CSRF).json() == {"ok": True}
    with db.conn() as c:
        c.execute("""INSERT INTO push_subs(endpoint, user_id, uhrzeit, zeitzone, art)
                     VALUES ('apns:abc', %s, '08:00', 'Europe/Berlin', 'apns')""", (anna,))
        c.execute("INSERT INTO connections(user_id, provider, tokens) VALUES (%s, 'strava', '\\x00')", (anna,))
    login_email(client, "Chef@Beispiel.de")  # Groß/Klein egal
    st = client.get("/konto/status").json()["user"]
    assert st["admin"] is True and st["moderator"] is False

    r = client.get("/konto/admin/uebersicht")
    assert r.status_code == 200, r.text
    assert r.headers["cache-control"] == "no-store"
    d = r.json()
    assert d["konten"] == {"gesamt": 2, "neu_heute": 2, "neu_7t": 2, "neu_30t": 2}
    assert d["aktiv"] == {"jetzt": 2, "heute": 2, "7t": 2, "30t": 2}
    assert d["anmeldewege"] == {"passwort": 1, "apple": 0, "google": 0, "email_code": 1, "testcode": 0}
    heute = dt.datetime.now(ZoneInfo("Europe/Berlin")).date()
    assert len(d["verlauf"]) == 30
    assert d["verlauf"][-1] == {"tag": heute.isoformat(), "neu": 2, "aktiv": 2}
    assert d["verlauf"][0]["tag"] == (heute - dt.timedelta(days=29)).isoformat()
    assert d["verlauf"][0]["aktiv"] is None  # vor Beginn der Zählung: kein Wert statt einer erfundenen 0
    f = d["funktionen"]
    assert f["push_geraete"] == 1 and f["verbindungen"] == {"strava": 1} and f["freunde_beitraege"] == 2
    assert f["chat_meldungen_offen"] == 0 and f["gesperrt"] == 0 and f["health_import"] == 0
    assert [x["email"] for x in d["letzte"]] == ["c***@beispiel.de", "a***@beispiel.de"]
    a = d["letzte"][1]
    assert a["name"] == "Anna" and a["weg"] == "Passwort" and a["erstellt"] and a["zuletzt_aktiv"]
    assert "anna@beispiel.de" not in r.text and anna not in r.text  # keine vollen Adressen, keine Konto-IDs
    assert d["server"]["schema"] >= db.AKTIV_TAGE_VERSION and dt.datetime.fromisoformat(d["stand"])


def test_aktivitaet_einmal_je_tag_und_hoechstens_alle_10_minuten(client, app):
    from strivon_api import db
    uid = login_email(client, "nutzer@beispiel.de")
    with db.conn() as c:
        c.execute("UPDATE users SET last_active_at = now() - interval '2 days' WHERE id = %s", (uid,))
        c.execute("TRUNCATE aktiv_tage")
    client.get("/konto/status")  # erster Besuch heute: zählt
    with db.conn() as c:
        erst = c.execute("SELECT last_active_at FROM users WHERE id = %s", (uid,)).fetchone()["last_active_at"]
        assert dt.datetime.now(dt.UTC) - erst < dt.timedelta(minutes=1)
    for _ in range(3):
        client.get("/konto/status")  # innerhalb von 10 Minuten: kein weiterer Schreibzugriff, keine weitere Zählung
    with db.conn() as c:
        assert c.execute("SELECT last_active_at FROM users WHERE id = %s", (uid,)).fetchone()["last_active_at"] == erst
        assert [r["anzahl"] for r in c.execute("SELECT anzahl FROM aktiv_tage").fetchall()] == [1]
        # Nach 10 Minuten am selben Tag: Zeit nachziehen, aber nicht noch einmal zählen
        c.execute("UPDATE users SET last_active_at = now() - interval '11 minutes' WHERE id = %s "
                  "AND (now() - interval '11 minutes') AT TIME ZONE 'Europe/Berlin' >= date_trunc('day', now() AT TIME ZONE 'Europe/Berlin')",
                  (uid,))
    client.get("/konto/status")
    with db.conn() as c:
        assert c.execute("SELECT anzahl FROM aktiv_tage").fetchone()["anzahl"] == 1
        assert c.execute("SELECT last_active_at FROM users WHERE id = %s", (uid,)).fetchone()["last_active_at"] >= erst
