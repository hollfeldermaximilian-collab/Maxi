"""Freunde-Suche: Name (Mitglieder: Anzeigename/Kurzname, sonst nur Vorname), auffindbar, Status, Anfragen."""
from conftest import CSRF, ORIGIN, login_email
from fastapi.testclient import TestClient


def second(app, client, email):
    c = TestClient(app, base_url=ORIGIN)
    c.mails = client.mails
    return c, login_email(c, email)


def name_setzen(uid, name):
    """Wie ein Konto, das mit diesem Namen angelegt wurde (Benutzername neu aus dem Namen)."""
    from strivon_api import benutzername, db
    with db.conn() as c:
        c.execute("UPDATE users SET name = %s, benutzername = NULL WHERE id = %s", (name, uid))
        benutzername.vergeben(c, uid)


def ohne_namens_codes():
    from strivon_api import db
    with db.conn() as c:
        c.execute("TRUNCATE codes, code_uses CASCADE")


def suchen(client, q):
    return client.post("/konto/freunde/suche", json={"q": q}, headers=CSRF)


def test_suche_findet_vorname_und_mitglieder(client, app):
    ohne_namens_codes()
    me = login_email(client, "maxi@example.org")
    j_client, jonas = second(app, client, "jonas@example.org")
    name_setzen(jonas, "Jonas Beispielmann")
    _, benni = second(app, client, "benni@example.org")
    name_setzen(benni, "Benni")
    _, test = second(app, client, "test@example.org")
    name_setzen(test, "Testkonto")
    a_client, anna = second(app, client, "anna@example.org")
    a_client.put(f"/konto/gemeinsam/profiles/{anna}", json={"uid": anna, "display_name": "Anna Läuft", "handle": "anna_l"},
                 headers=CSRF)

    r = suchen(client, "jon").json()["treffer"]
    assert r == [{"id": jonas, "name": "Jonas", "handle": "jonas", "avatar_v": None, "mitglied": False, "status": "neu"}]
    assert suchen(client, "Beispiel").json()["treffer"] == []  # Nicht-Mitglieder nur per Vorname, Nachname nie
    assert [t["id"] for t in suchen(client, "BENNI").json()["treffer"]] == [benni]
    assert suchen(client, "testk").json()["treffer"] == []  # Platzhalter-Namen nicht auflisten
    # Mitglieder: Anzeigename (auch Wortanfang, ohne Akzente) und Kurzname
    # Beitritt: der Kurzname wird zum Benutzernamen (das Profil zieht mit)
    assert a_client.post("/konto/benutzername", json={"name": "anna_l"}, headers=CSRF).json()["benutzername"] == "anna_l"
    for q in ("anna", "lauft", "@anna_l"):
        t = suchen(client, q).json()["treffer"]
        assert [x["id"] for x in t] == [anna] and t[0]["mitglied"] and t[0]["handle"] == "anna_l"
    assert a_client.post("/konto/benutzername", json={"name": "anna.laeuft"}, headers=CSRF).status_code == 200
    assert client.get(f"/konto/gemeinsam/profiles/{anna}").json()["data"]["handle"] == "anna.laeuft"
    assert "maxi@example.org" not in suchen(client, "ma").text  # keine E-Mail-Adressen, nicht die eigene Person
    # Zu kurz, CSRF
    assert suchen(client, "j").json()["code"] == "zu_kurz"
    assert client.post("/konto/freunde/suche", json={"q": "jonas"}).status_code == 403
    assert TestClient(app, base_url=ORIGIN).post("/konto/freunde/suche", json={"q": "jonas"},
                                                 headers=CSRF).status_code == 401

    # Auffindbar aus → nicht mehr gefunden; Status zeigt die Einstellung
    assert j_client.get("/konto/status").json()["user"]["auffindbar"] is True
    assert j_client.post("/konto/freunde/auffindbar", json={"an": False}, headers=CSRF).json()["auffindbar"] is False
    assert j_client.get("/konto/status").json()["user"]["auffindbar"] is False
    assert suchen(client, "jonas").json()["treffer"] == []
    assert j_client.get("/konto/export").json()["konto"]["auffindbar"] is False
    j_client.post("/konto/freunde/auffindbar", json={"an": True}, headers=CSRF)
    assert me


def test_status_anfrage_freund_blockiert(client, app):
    me = login_email(client, "maxi@example.org")
    client.put(f"/konto/gemeinsam/profiles/{me}", json={"uid": me, "display_name": "Maxi", "handle": "maxi"}, headers=CSRF)
    j_client, jonas = second(app, client, "jonas@example.org")
    name_setzen(jonas, "Jonas")
    # Jonas ist noch kein Mitglied: Anfrage von Maxi → für Maxi „angefragt“, Jonas sieht die Anfrage vor dem Beitritt
    client.put(f"/konto/gemeinsam/social/{me}", json={"uid": me, "friends": [jonas], "blocked": []}, headers=CSRF)
    assert suchen(client, "jonas").json()["treffer"][0]["status"] == "angefragt"
    assert j_client.get("/konto/freunde/anfragen").json() == {"anzahl": 1, "namen": ["Maxi"]}
    t = suchen(j_client, "maxi").json()["treffer"]
    assert [x["id"] for x in t] == [me] and t[0]["status"] == "anfrage"
    # Beide befreundet → kein Treffer mehr, keine offene Anfrage
    j_client.put(f"/konto/gemeinsam/social/{jonas}", json={"uid": jonas, "friends": [me], "blocked": []}, headers=CSRF)
    assert suchen(client, "jonas").json()["treffer"] == []
    assert j_client.get("/konto/freunde/anfragen").json()["anzahl"] == 0
    # Blockiert (in beide Richtungen) → nicht sichtbar
    j_client.put(f"/konto/gemeinsam/social/{jonas}", json={"uid": jonas, "friends": [], "blocked": [me]}, headers=CSRF)
    assert suchen(client, "jonas").json()["treffer"] == []
    assert suchen(j_client, "maxi").json()["treffer"] == []


def test_mengenbegrenzung(client, app, monkeypatch):
    login_email(client, "maxi@example.org")
    monkeypatch.setattr("strivon_api.freunde.SUCHE_LIMIT", 3)
    assert all(suchen(client, "xy").status_code == 200 for _ in range(3))
    r = suchen(client, "xy")
    assert r.status_code == 429 and r.json()["code"] == "rate_limited"


def test_benutzernamen_automatisch_eindeutig_und_aenderbar(client, app):
    from strivon_api import benutzername as bn
    from strivon_api import codes, db
    assert bn.basis("Jürgen Müller") == "juergen" and bn.basis("  ") == "" and bn.basis("Zoë") == "zoe"
    assert bn.gueltig("max.mustermann") and bn.gueltig("a_1") and not bn.gueltig(".max") and not bn.gueltig("ab")
    assert not bn.gueltig("admin") and not bn.gueltig("max..x") and not bn.gueltig("x" * 21)
    with db.conn() as c:
        c.execute("TRUNCATE codes, code_uses CASCADE")
        c.execute("INSERT INTO codes(hash, kind, note) VALUES (%s, 'lifetime', 'Name-Code')", (codes.code_hash("JONAS"),))
    # Registrieren mit Vornamen: Benutzername gleich dabei; Doppelte zählen hoch; Namens-Code-Namen bleiben frei
    r = client.post("/konto/registrieren", json={"email": "m1@example.org", "passwort": "richtig-geheim-1", "name": "Max"},
                    headers=CSRF)
    assert r.status_code == 200 and client.get("/konto/status").json()["user"]["benutzername"] == "max"
    c2 = TestClient(app, base_url=ORIGIN)
    c2.post("/konto/registrieren", json={"email": "m2@example.org", "passwort": "richtig-geheim-1", "name": "Max Zwei"},
            headers=CSRF)
    assert c2.get("/konto/status").json()["user"]["benutzername"] == "max2"
    c3 = TestClient(app, base_url=ORIGIN)
    c3.post("/konto/registrieren", json={"email": "j@example.org", "passwort": "richtig-geheim-1", "name": "Jonas"},
            headers=CSRF)
    assert c3.get("/konto/status").json()["user"]["benutzername"] == "jonas2"  # „jonas“ gehört dem Code JONAS
    c4 = TestClient(app, base_url=ORIGIN)
    body = c4.post("/konto/code/anmelden", json={"code": "jonas"}, headers=CSRF).json()
    assert c4.get("/konto/status").json()["user"]["benutzername"] == "jonas"
    # Gefunden per Benutzername (genau zuerst)
    t = suchen(client, "jonas").json()["treffer"]
    assert [x["handle"] for x in t][:2] == ["jonas", "jonas2"] and t[0]["id"] == body["user"]["id"]
    assert [x["handle"] for x in suchen(client, "max2").json()["treffer"]] == ["max2"]
    # Ändern: gültig, frei, kein fremder Namens-Code
    nd = lambda cl, n: cl.post("/konto/benutzername", json={"name": n}, headers=CSRF)  # noqa: E731
    assert nd(client, "Max.Power").json() == {"ok": True, "benutzername": "max.power"}
    assert client.get("/konto/status").json()["user"]["benutzername"] == "max.power"
    assert nd(c2, "max.power").json()["code"] == "benutzername_vergeben"
    assert nd(c2, "jonas").json()["code"] == "benutzername_vergeben"
    assert nd(c2, "a").json()["code"] == "benutzername_ungueltig"
    assert nd(c2, "max").json()["benutzername"] == "max"  # wieder frei geworden
    assert client.post("/konto/benutzername", json={"name": "maxi"}).status_code == 403  # CSRF


def test_benutzernamen_nachziehen(client, app):
    from strivon_api import benutzername as bn
    from strivon_api import db
    a = login_email(client, "alt@example.org")
    b_client, b = second(app, client, "alt2@example.org")
    b_client.put(f"/konto/gemeinsam/profiles/{b}", json={"uid": b, "display_name": "Bea", "handle": "bea_rennt"},
                 headers=CSRF)
    with db.conn() as c:
        c.execute("UPDATE users SET benutzername = NULL, name = NULL WHERE id = %s", (a,))
        c.execute("UPDATE users SET benutzername = NULL, name = 'Bea Beispiel' WHERE id = %s", (b,))
    with db.conn() as c:
        assert bn.nachziehen(c) == 2
        namen = {r["id"]: r["benutzername"] for r in c.execute("SELECT id, benutzername FROM users WHERE id = ANY(%s)",
                                                                ([a, b],)).fetchall()}
    assert namen[b] == "bea_rennt"  # Community-Kurzname bleibt
    assert namen[a].startswith("mitglied")  # ohne Namen
    # ohne Namen: nur über den genauen Benutzernamen auffindbar
    assert [t["id"] for t in suchen(b_client, namen[a]).json()["treffer"]] == [a]
    assert a not in [t["id"] for t in suchen(b_client, "mitgl").json()["treffer"]]
    # Namens-Code-Konto bekommt beim Nachziehen den Code-Namen, auch wenn ein älteres Konto genauso heißt
    from strivon_api import codes
    with db.conn() as c:
        c.execute("TRUNCATE codes, code_uses CASCADE")
        c.execute("INSERT INTO codes(hash, kind, note) VALUES (%s, 'lifetime', 'Name-Code')", (codes.code_hash("NIKLAS"),))
    alt_client, alt = second(app, client, "niklas.alt@example.org")
    n_client = TestClient(app, base_url=ORIGIN)
    nik = n_client.post("/konto/code/anmelden", json={"code": "NIKLAS"}, headers=CSRF).json()["user"]["id"]
    with db.conn() as c:
        c.execute("UPDATE users SET benutzername = NULL WHERE id = ANY(%s)", ([alt, nik],))
        c.execute("UPDATE users SET name = 'Niklas Alt' WHERE id = %s", (alt,))
        bn.nachziehen(c)
        namen = {r["id"]: r["benutzername"] for r in c.execute("SELECT id, benutzername FROM users WHERE id = ANY(%s)",
                                                                ([alt, nik],)).fetchall()}
    assert namen == {nik: "niklas", alt: "niklas2"}
