import pytest
from fastapi.testclient import TestClient

from conftest import CSRF, ORIGIN, login_email


def doc(id, ts, **kw):
    return {"id": id, "updated_at": ts, "rev": 1, **kw}


def test_nur_angemeldet(client):
    assert client.get("/konto/daten/meta").status_code == 401
    assert client.put("/konto/daten/meta/x", json={}, headers=CSRF).status_code == 401


def test_speichern_lesen_und_konflikt(client):
    login_email(client, "a@example.org")
    r = client.put("/konto/daten/sessions/s1", json=doc("s1", "2026-12-01T10:00:00.000Z", title="Push"), headers=CSRF)
    assert r.json()["behalten"] == "neu"
    # Älterer Stand von einem anderen Gerät verliert
    r = client.put("/konto/daten/sessions/s1", json=doc("s1", "2026-12-01T09:00:00.000Z", title="alt"), headers=CSRF)
    assert r.json()["behalten"] == "server"
    r = client.put("/konto/daten/sessions/s1", json=doc("s1", "2026-12-01T11:00:00.000Z", title="Pull"), headers=CSRF)
    assert r.json()["behalten"] == "neu"
    lst = client.get("/konto/daten/sessions").json()
    assert [d["data"]["title"] for d in lst["docs"]] == ["Pull"] and lst["docs"][0]["id"] == "s1" and lst["seq"] > 0
    one = client.get("/konto/daten/sessions/s1").json()
    assert one["exists"] and one["data"]["title"] == "Pull"
    assert client.get("/konto/daten/sessions/nix").json() == {"exists": False, "data": None}


def test_loeschen_verhindert_wiederbelebung(client):
    from strivon_api import billing, db
    uid = login_email(client, "a@example.org")
    with db.conn() as c:
        billing.grant(c, uid, "lifetime", "betreiber")  # Ernährung schreiben gehört zu Premium
    client.put("/konto/daten/foodlog/f1", json=doc("f1", "2026-12-01T10:00:00.000Z"), headers=CSRF)
    assert client.delete("/konto/daten/foodlog/f1", headers=CSRF).json()["ok"]
    assert client.get("/konto/daten/foodlog").json()["docs"] == []
    r = client.put("/konto/daten/foodlog/f1", json=doc("f1", "2026-12-01T10:00:00.000Z"), headers=CSRF)
    assert r.json()["behalten"] == "server"
    assert client.get("/konto/daten/foodlog").json()["docs"] == []
    # Bewusst neu angelegt (neuer Zeitstempel) → wieder da
    client.put("/konto/daten/foodlog/f1", json=doc("f1", "2099-01-01T00:00:00.000Z"), headers=CSRF)
    assert len(client.get("/konto/daten/foodlog").json()["docs"]) == 1


def test_aenderungen_seit(client):
    login_email(client, "a@example.org")
    seq0 = client.get("/konto/daten").json()["seq"]
    client.put("/konto/daten/meta/plan", json=doc("plan", "2026-12-01T10:00:00.000Z", value={"days": []}), headers=CSRF)
    client.put("/konto/daten/metrics/2026-12-01", json=doc("2026-12-01", "2026-12-01T10:00:00.000Z", steps=5), headers=CSRF)
    client.delete("/konto/daten/meta/plan", headers=CSRF)
    ch = client.get("/konto/daten", params={"seit": seq0}).json()
    assert [(c["coll"], c["id"], c["data"] is None) for c in ch["changes"]] == [("metrics", "2026-12-01", False), ("meta", "plan", True)]
    assert ch["mehr"] is False
    assert client.get("/konto/daten", params={"seit": ch["seq"]}).json()["changes"] == []


def test_getrennte_personen(client, app):
    login_email(client, "a@example.org")
    client.put("/konto/daten/meta/geheim", json=doc("geheim", "2026-12-01T10:00:00.000Z", value=42), headers=CSRF)
    other = TestClient(app, base_url=ORIGIN)
    other.mails = client.mails
    login_email(other, "b@example.org")
    assert other.get("/konto/daten/meta").json()["docs"] == []
    assert other.get("/konto/daten", params={"seit": 0}).json()["changes"] == []


def test_verschluesselt_gespeichert(client):
    from strivon_api import db
    login_email(client, "a@example.org")
    client.put("/konto/daten/meta/n", json=doc("n", "2026-12-01T10:00:00.000Z", value="Klartext-Notiz"), headers=CSRF)
    with db.conn() as c:
        raw = bytes(c.execute("SELECT body FROM docs WHERE doc_id = 'n'").fetchone()["body"])
    assert b"Klartext" not in raw and raw[:1] == b"\x01"


@pytest.mark.parametrize("path,status,code", [
    ("/konto/daten/unbekannt/x", 404, "sammlung"),
    ("/konto/daten/meta/b%20se", 400, "id"),
])
def test_ungueltige_pfade(client, path, status, code):
    login_email(client, "a@example.org")
    r = client.put(path, json={"a": 1}, headers=CSRF)
    assert r.status_code == status and r.json()["code"] == code


def test_groessen(client, settings_patch):
    login_email(client, "a@example.org")
    r = client.put("/konto/daten/meta/gross", json=doc("gross", "2026-12-01T10:00:00.000Z", value="x" * 1_100_000), headers=CSRF)
    assert r.status_code == 413
    assert client.put("/konto/daten/meta/liste", json=[1, 2], headers=CSRF).json()["code"] == "json"
    settings_patch(user_quota_bytes=2000)
    assert client.put("/konto/daten/meta/a", json=doc("a", "2026-12-01T10:00:00.000Z", value="x" * 1500), headers=CSRF).status_code == 200
    r = client.put("/konto/daten/meta/b", json=doc("b", "2026-12-01T10:00:00.000Z", value="x" * 1500), headers=CSRF)
    assert r.status_code == 413 and r.json()["code"] == "speicher_voll"
    # Ersetzen desselben Dokuments zählt nur einmal
    assert client.put("/konto/daten/meta/a", json=doc("a", "2026-12-02T10:00:00.000Z", value="y" * 1500), headers=CSRF).status_code == 200


def test_fotos_und_eigene_uebungen(client):
    """Fortschrittsfotos und eigene Übungen: privat, verschlüsselt, im Export und beim Löschen dabei."""
    import base64
    from strivon_api import db
    uid = login_email(client, "a@example.org")
    jpeg = base64.b64encode(b"\xff\xd8\xff\xe0" + b"\x00" * 600_000).decode()  # ≈ 800 KB als Base64
    foto = doc("p1", "2026-12-01T10:00:00.000Z", date="2026-12-01", mime="image/jpeg", data=jpeg)
    assert client.put("/konto/daten/photos/p1", json=foto, headers=CSRF).json()["behalten"] == "neu"
    uebung = doc("ex1", "2026-12-01T10:00:00.000Z", name="Einbeinige Kniebeuge", category="Beine", kg=20, sets=3, reps=10)
    assert client.put("/konto/daten/myexercises/ex1", json=uebung, headers=CSRF).json()["behalten"] == "neu"
    assert client.get("/konto/daten/photos").json()["docs"][0]["data"]["data"] == jpeg
    assert client.get("/konto/daten/myexercises/ex1").json()["data"]["name"] == "Einbeinige Kniebeuge"
    with db.conn() as c:
        raw = bytes(c.execute("SELECT body FROM docs WHERE doc_id = 'ex1'").fetchone()["body"])
    assert b"Kniebeuge" not in raw
    ex = client.get("/konto/export").json()
    assert ex["daten"]["photos"][0]["mime"] == "image/jpeg" and ex["daten"]["myexercises"][0]["kg"] == 20
    # Zu groß (über 1 MB) wird abgelehnt
    gross = doc("p2", "2026-12-01T10:00:00.000Z", data="A" * 1_050_000)
    assert client.put("/konto/daten/photos/p2", json=gross, headers=CSRF).json()["code"] == "zu_gross"
    # Fremde sehen nichts
    other = TestClient(client.app, base_url=ORIGIN)
    other.mails = client.mails
    login_email(other, "b@example.org")
    assert other.get("/konto/daten/photos").json()["docs"] == []
    assert other.get("/konto/daten/myexercises").json()["docs"] == []
    assert client.request("DELETE", "/konto", json={"bestaetigt": True}, headers=CSRF).json()["ok"]
    with db.conn() as c:
        assert c.execute("SELECT count(*) AS n FROM docs WHERE user_id = %s", (uid,)).fetchone()["n"] == 0
