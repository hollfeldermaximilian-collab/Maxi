"""Kostenlos + Testzugänge per Code: Anmeldung mit Code (neues Testkonto, danach immer dasselbe), Fehler, Sperre,
Mengenbegrenzung, Sitzung für die iOS-App, keine Premium-Reste in Status und API, CLI."""
import hashlib
import json
import re

import pytest
from fastapi.testclient import TestClient

from conftest import CSRF, ORIGIN, login_email

APP = {"x-strivon": "1", "origin": "capacitor://localhost"}


@pytest.fixture()
def codes(client):
    """Leere Code-Tabelle je Test; gibt eine Hilfe zum Anlegen zurück."""
    from strivon_api import codes as mod, db
    with db.conn() as c:
        c.execute("TRUNCATE codes, code_uses, entitlements CASCADE")

    def make(n=1, note=None):
        with db.conn() as c:
            return mod.create_codes(c, n, note)
    yield make


def anmelden(client, code, headers=CSRF):
    return client.post("/konto/code/anmelden", json={"code": code}, headers=headers)


def test_normalisierung_und_neue_codes():
    from strivon_api import codes
    assert codes.normalize("strv-7kqp 2wxe") == "STRV7KQP2WXE"
    assert codes.normalize(" niklas ") == "NIKLAS"
    assert codes.code_hash("Ni-k las") == hashlib.sha256(b"NIKLAS").hexdigest()
    for _ in range(50):
        assert re.fullmatch(r"STRV-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}", codes.new_code())


def test_neue_codes_nur_als_hash(client, codes):
    from strivon_api import db
    neu = codes(3, "Freunde")
    assert len(set(neu)) == 3
    with db.conn() as c:
        rows = c.execute("SELECT * FROM codes").fetchall()
    text = json.dumps([{k: str(v) for k, v in r.items()} for r in rows])
    assert len(rows) == 3 and not any(code.replace("-", "") in text.replace("-", "") for code in neu)


def test_startcodes_idempotent_und_mitgeliefert(client, codes, tmp_path):
    from strivon_api import codes as mod, db
    seed = tmp_path / "seed.json"
    seed.write_text(json.dumps({"version": 1, "codes": [
        {"hash": mod.code_hash("TESTNAME"), "art": "lifetime", "notiz": "Name-Code"},
        {"hash": mod.code_hash("STRV-AAAA-BBBB"), "art": "monat", "notiz": "Start-Code"}, {"hash": "kaputt"}]}))
    with db.conn() as c:
        assert mod.load_seed(c, seed) == 2 and mod.load_seed(c, seed) == 0
        data = json.loads(mod.SEED_FILE.read_text())
        assert all(re.fullmatch(r"[0-9a-f]{64}", e["hash"]) for e in data["codes"])
        assert mod.load_seed(c) == len({e["hash"] for e in data["codes"]})
        liste = {r["notiz"]: r for r in mod.listing(c)}
    assert liste["Name-Code"]["erratbar"] is True and liste["Start-Code"]["erratbar"] is False


def test_code_legt_testkonto_an_und_meldet_immer_dasselbe_an(client, app, codes):
    from strivon_api import db
    (code,) = codes()
    assert client.get("/konto/status").json()["providers"]["code"] is True
    r = anmelden(client, code.lower().replace("-", " "))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ok"] and body["neu"] is True and body["user"]["name"] == "Testkonto" and body["user"]["email"] is None
    assert body["user"]["anbieter"] == ["code"] and "sitzung" not in body
    uid = body["user"]["id"]
    assert client.get("/konto/status").json()["user"]["id"] == uid  # Cookie gesetzt
    # Daten speichern (alles frei, auch Ernährung)
    r = client.put("/konto/daten/foodlog/f1", json={"id": "f1", "updated_at": "2026-12-01T10:00:00.000Z", "kcal": 500},
                   headers=CSRF)
    assert r.status_code == 200
    # Anderes Gerät, ohne Bindestriche, ohne „STRV“ → dasselbe Konto
    other = TestClient(app, base_url=ORIGIN)
    r = anmelden(other, code.replace("-", "")[4:])
    assert r.status_code == 200 and r.json()["neu"] is False and r.json()["user"]["id"] == uid
    assert len(other.get("/konto/daten/foodlog").json()["docs"]) == 1
    with db.conn() as c:
        assert c.execute("SELECT count(*) AS n FROM users").fetchone()["n"] == 1
    # Konto gelöscht → der Code legt beim nächsten Mal ein neues an
    assert client.request("DELETE", "/konto", json={"bestaetigt": True}, headers=CSRF).json()["ok"]
    r = anmelden(other, code)
    assert r.json()["neu"] is True and r.json()["user"]["id"] != uid


def test_app_bekommt_sitzung(client, codes):
    (code,) = codes()
    r = anmelden(client, code, headers=APP)
    assert r.status_code == 200 and r.json()["sitzung"]
    assert "set-cookie" not in r.headers
    me = client.get("/konto/status", headers={"authorization": f"Bearer {r.json()['sitzung']}"}).json()["user"]
    assert me["id"] == r.json()["user"]["id"]


def test_falsch_gesperrt_und_csrf(client, codes):
    from strivon_api import codes as mod, db
    (code,) = codes()
    r = anmelden(client, "STRV-ZZZZ-ZZZZ")
    assert r.status_code == 401 and r.json()["code"] == "code_ungueltig"
    assert anmelden(client, "x").json()["code"] == "code_ungueltig"
    assert client.post("/konto/code/anmelden", json={"code": code}).status_code == 403  # ohne CSRF-Kennung
    with db.conn() as c:
        c.execute("UPDATE codes SET disabled = true WHERE hash = %s", (mod.code_hash(code),))
    r = anmelden(client, code)
    assert r.status_code == 403 and r.json()["code"] == "code_gesperrt"
    with db.conn() as c:
        c.execute("UPDATE codes SET disabled = false, expires_at = now() - interval '1 day'")
    assert anmelden(client, code).json()["code"] == "code_gesperrt"
    with db.conn() as c:
        c.execute("TRUNCATE codes CASCADE")
    assert client.get("/konto/status").json()["providers"]["code"] is False


def test_mengenbegrenzung(client, codes):
    (code,) = codes()
    for i in range(5):
        assert anmelden(client, f"STRV-ZZZZ-ZZZ{i + 2}").status_code == 401
    r = anmelden(client, code)  # auch ein richtiger Code wartet jetzt
    assert r.status_code == 429 and r.json()["code"] == "rate_limited"


def test_keine_premium_reste(client, codes):
    st = client.get("/konto/status").json()
    assert not ({"abo", "bezahlung"} & set(st)) and "iap" not in st["ios"]
    login_email(client, "a@example.org")
    for path in ("/konto/code", "/konto/abo/kaufen", "/konto/abo/apple", "/konto/abo/webhook"):
        assert client.post(path, json={}, headers=CSRF).status_code in (404, 405), path
    assert client.get("/konto/abo").status_code == 404
    # Ernährung und Community ohne Freischaltung
    uid = client.get("/konto/status").json()["user"]["id"]
    assert client.put("/konto/daten/recipes/r1", json={"id": "r1", "updated_at": "2026-12-01T10:00:00.000Z"},
                      headers=CSRF).status_code == 200
    assert client.put(f"/konto/gemeinsam/profiles/{uid}", json={"display_name": "A"}, headers=CSRF).json() == {"ok": True}


def test_cli_codes(client, codes, capsys):
    from strivon_api import cli, codes as mod, db
    assert cli.main(["code", "neu", "2", "Team"]) == 0
    neu = capsys.readouterr().out.split()
    assert len(neu) == 2 and all(re.fullmatch(r"STRV-[A-Z0-9]{4}-[A-Z0-9]{4}", x) for x in neu)
    with db.conn() as c:
        c.execute("INSERT INTO codes(hash, kind, note) VALUES (%s, 'lifetime', 'Name-Code')", (mod.code_hash("NAMEX"),))
    assert anmelden(client, neu[0]).status_code == 200
    assert cli.main(["code", "liste"]) == 0
    out = capsys.readouterr().out
    assert "ERRATBAR" in out and out.count(" ja ") == 1 and neu[0] not in out
    assert cli.main(["code", "sperren", neu[0][:9]]) == 0
    assert client.get("/konto/status").json()["user"] is None  # Sitzungen des Testkontos beendet
    assert anmelden(client, neu[0]).json()["code"] == "code_gesperrt"
    assert cli.main(["code", "neu", "0"]) == 2
    for alt in (["premium", "a@b.de", "lifetime"], ["bezahlung"]):
        assert cli.main(alt) == 2


def test_testkonto_heisst_wie_in_der_notiz(client, app, codes):
    from strivon_api import codes as mod
    (code,) = codes(1, "Testkonto Benny")
    body = anmelden(client, code).json()
    assert body["neu"] is True and body["user"]["name"] == "Benny"
    assert mod.kontoname("Start-Code 3") == "Testkonto" and mod.kontoname(None) == "Testkonto"
    assert mod.kontoname("Testkonto ") == "Testkonto"


def test_namens_code_nur_einmal_und_zuruecksetzen(client, app, codes, capsys):
    from strivon_api import cli, codes as mod, db
    with db.conn() as c:
        c.execute("INSERT INTO codes(hash, kind, note) VALUES (%s, 'lifetime', 'Name-Code')", (mod.code_hash("JONAS"),))
    r = anmelden(client, "jonas")
    assert r.status_code == 200 and r.json()["neu"] is True and r.json()["user"]["name"] == "Jonas"
    uid = r.json()["user"]["id"]
    zweiter = TestClient(app, base_url=ORIGIN)
    r2 = anmelden(zweiter, "JONAS")  # Namens-Code gilt nur einmal: niemand kommt danach in das Konto
    assert r2.status_code == 403 and r2.json()["code"] == "code_benutzt"
    assert client.get("/konto/status").json()["user"]["id"] == uid  # wer schon drin ist, bleibt angemeldet

    assert cli.main(["code", "zuruecksetzen", "Jonas"]) == 0
    assert "1 Testkonto gelöscht" in capsys.readouterr().out
    with db.conn() as c:
        assert not c.execute("SELECT 1 FROM users WHERE id = %s", (uid,)).fetchone()
    r3 = anmelden(zweiter, "JONAS")
    assert r3.status_code == 200 and r3.json()["neu"] is True and r3.json()["user"]["id"] != uid

    # Konto mit eigener E-Mail wird beim Zurücksetzen nicht gelöscht, nur vom Code gelöst
    uid3 = r3.json()["user"]["id"]
    with db.conn() as c:
        c.execute("UPDATE users SET email = 'jonas@example.org' WHERE id = %s", (uid3,))
        c.execute("UPDATE codes SET disabled = true WHERE hash = %s", (mod.code_hash("JONAS"),))
        c.execute(db.MIGRATIONS[11])  # Migration 12: JONAS, NIKLAS, BENNI, HOLLI wieder frei
    with db.conn() as c:
        assert c.execute("SELECT 1 FROM users WHERE id = %s", (uid3,)).fetchone()
        assert not c.execute("SELECT 1 FROM identities WHERE user_id = %s AND provider = 'code'", (uid3,)).fetchone()
    r4 = anmelden(TestClient(app, base_url=ORIGIN), "JONAS")
    assert r4.status_code == 200 and r4.json()["neu"] is True and r4.json()["user"]["id"] not in (uid, uid3)

    # Zufalls-Codes (z. B. für die App-Prüfung) melden weiter immer dasselbe Konto an
    (code,) = codes(1)
    a, b = anmelden(client, code).json(), anmelden(TestClient(app, base_url=ORIGIN), code).json()
    assert a["user"]["id"] == b["user"]["id"]
