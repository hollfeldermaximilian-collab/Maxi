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
    # Beide befreundet → weiter gefunden, mit Status „freund“ (statt „niemand“); keine offene Anfrage
    j_client.put(f"/konto/gemeinsam/social/{jonas}", json={"uid": jonas, "friends": [me], "blocked": []}, headers=CSRF)
    assert [(x["id"], x["status"]) for x in suchen(client, "jonas").json()["treffer"]] == [(jonas, "freund")]
    assert [(x["id"], x["status"]) for x in suchen(j_client, "maxi").json()["treffer"]] == [(me, "freund")]
    assert j_client.get("/konto/freunde/anfragen").json()["anzahl"] == 0
    # Blockiert (in beide Richtungen) → nicht sichtbar
    j_client.put(f"/konto/gemeinsam/social/{jonas}", json={"uid": jonas, "friends": [], "blocked": [me]}, headers=CSRF)
    assert suchen(client, "jonas").json()["treffer"] == []
    assert suchen(j_client, "maxi").json()["treffer"] == []


def test_unscharfe_suche_laut_tippfehler_teilwort(client, app):
    """„Benny“ findet „Benni“, „Holly“ findet „Holli“, Tippfehler und Teilwörter auch – genaue Treffer zuerst."""
    from strivon_api.freunde import abstand, laut, passt
    ohne_namens_codes()
    me = login_email(client, "maxi@example.org")
    _, benni = second(app, client, "benni@example.org")
    name_setzen(benni, "Benni")
    _, holli = second(app, client, "holli@example.org")
    name_setzen(holli, "Holli")
    _, niklas = second(app, client, "niklas@example.org")
    name_setzen(niklas, "Niklas")
    _, jonas = second(app, client, "jonas@example.org")
    name_setzen(jonas, "Jonas")
    m_client, mia = second(app, client, "mia@example.org")
    m_client.put(f"/konto/gemeinsam/profiles/{mia}", json={"uid": mia, "display_name": "Mia Meyer", "handle": "mia_m"},
                 headers=CSRF)
    ids = lambda q: [t["id"] for t in suchen(client, q).json()["treffer"]]  # noqa: E731
    assert ids("Benny") == [benni] and ids("BENNY") == [benni] and ids("@benni") == [benni]
    assert ids("Holly") == [holli] and ids("hollie") == [holli]
    assert ids("Nicklas") == [niklas] and ids("Niklsa") == [niklas]  # Lautregel ck, vertauschte Buchstaben
    assert ids("Jnoas") == [jonas] and ids("Johnas") == [jonas]  # Tippfehler
    assert ids("nas") == [jonas]  # Teilwort mitten im Namen
    assert ids("Maier") == [mia] and ids("mia_m") == [mia] and ids("meyer") == [mia]
    assert ids("xyz") == [] and ids("Jonathan") == []  # nicht zu großzügig
    # Rangfolge: genau vor Anfang vor Lautgleich/Tippfehler
    _, jona = second(app, client, "jona@example.org")
    name_setzen(jona, "Jona")
    assert ids("jona")[:2] == [jona, jonas]
    # Hilfen
    assert laut("benny") == laut("benni") == "beni" and laut("meyer") == laut("maier") and laut("philipp") == "filip"
    assert abstand("jonas", "jnoas", 1) == 1 and abstand("jonas", "benni", 1) == 2 and abstand("", "ab", 2) == 2
    assert passt("ma", "Jonas", "jonas") == 0 and passt("jo", "Jonas") == 5  # kurze Suchen nur am Anfang
    assert me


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
    from strivon_api import community, crypto
    with db.conn() as c:  # Profil aus der Zeit vor den Benutzernamen (selbst gewählter Kurzname)
        c.execute("INSERT INTO shared(coll, owner_id, body) VALUES ('profiles', %s, %s)",
                  (b, crypto.encrypt_json({"uid": b, "display_name": "Bea", "handle": "bea_rennt"},
                                          community._aad("profiles", b))))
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


class _P:
    """Mitglied mit eigenem Client und Community-Profil."""

    def __init__(self, app, client, name):
        self.c, self.id = second(app, client, f"{name.lower()}@example.org")
        self.name = name
        assert self.c.put(f"/konto/gemeinsam/profiles/{self.id}", json={"uid": self.id, "display_name": name},
                          headers=CSRF).status_code == 200

    def social(self, friends=(), blocked=()):
        assert self.c.put(f"/konto/gemeinsam/social/{self.id}", json={"uid": self.id, "friends": [f.id for f in friends],
                                                                       "blocked": [b.id for b in blocked]},
                          headers=CSRF).status_code == 200

    def vorschlaege(self):
        r = self.c.get("/konto/freunde/vorschlaege")
        assert r.status_code == 200, r.text
        return r.json()["vorschlaege"]


def test_vorschlaege_vielleicht_kennst_du(client, app):
    from strivon_api import db
    ohne_namens_codes()
    login_email(client, "start@example.org")
    me, anna, ben, cem, dora, emil, frida, gabi, hugo = (_P(app, client, n) for n in (
        "Maxi", "Anna", "Ben", "Cem", "Dora", "Emil", "Frida", "Gabi", "Hugo"))
    # Neu, noch ohne Freunde: die neuesten Mitglieder (ohne mich)
    v = me.vorschlaege()
    assert v and all(x["grund"] == "neu" for x in v) and me.id not in [x["id"] for x in v]
    # Maxi ↔ Anna befreundet; Annas Freunde: Ben, Emil (von Maxi blockiert), Frida (nicht auffindbar)
    me.social(friends=[anna], blocked=[emil])
    anna.social(friends=[me, ben, emil, frida])
    ben.social(friends=[anna])
    emil.social(friends=[anna])
    frida.social(friends=[anna])
    frida.c.post("/konto/freunde/auffindbar", json={"an": False}, headers=CSRF)
    # Gabi hat Maxi schon angefragt (steht unter „Anfragen“, nicht hier)
    gabi.social(friends=[me])
    # Cem: gemeinsamer Gruppenchat; Dora: dieselbe Challenge; Hugo: nichts Gemeinsames
    with db.conn() as c:
        c.execute("INSERT INTO chats(id, art) VALUES ('c_testgruppe', 'gruppe')")
        for u in (me, anna, cem):
            c.execute("INSERT INTO chat_mitglieder(chat_id, user_id) VALUES ('c_testgruppe', %s)", (u.id,))
    for p in (me, dora):
        assert p.c.put(f"/konto/gemeinsam/chparts/{p.id}", json={"uid": p.id, "joined": {f"{dora.id}/ch1": {"progress": 1}}},
                       headers=CSRF).status_code == 200
    v = me.vorschlaege()
    assert [(x["id"], x["grund"]) for x in v] == [(ben.id, "freunde"), (cem.id, "gruppe"), (dora.id, "challenge")]
    assert v[0]["gemeinsam"] == 1 and v[0]["gemeinsam_namen"] == ["Anna"] and v[0]["status"] == "neu"
    assert "gemeinsam" not in v[1] and all("@" not in str(x.get("handle")) for x in v)
    # Blockiert in die andere Richtung: Ben blockiert Maxi → nicht mehr vorgeschlagen
    ben.social(friends=[anna], blocked=[me])
    assert ben.id not in [x["id"] for x in me.vorschlaege()]
    # Schon angefragt → nicht mehr vorgeschlagen; ohne Anmeldung 401
    me.social(friends=[anna, cem], blocked=[emil])
    assert cem.id not in [x["id"] for x in me.vorschlaege()]
    assert TestClient(app, base_url=ORIGIN).get("/konto/freunde/vorschlaege").status_code == 401
    assert hugo.id not in [x["id"] for x in me.vorschlaege()]


def test_suche_ignoriert_at_zeichen(client, app):
    ohne_namens_codes()
    login_email(client, "maxi@example.org")
    _, jonas = second(app, client, "jonas@example.org")
    name_setzen(jonas, "Jonas")
    for q in ("jonas", "@jonas", "@@jonas", "jo@nas"):
        assert [t["id"] for t in suchen(client, q).json()["treffer"]] == [jonas], q


def profil(client, aktion="auto"):
    return client.post("/konto/freunde/profil", json={"aktion": aktion}, headers=CSRF)


def test_automatisches_profil_kein_doppel_verlassen_bleibt(client, app):
    from strivon_api import db
    ohne_namens_codes()
    me = login_email(client, "maxi@example.org")
    j_client, jonas = second(app, client, "jonas@example.org")
    name_setzen(jonas, "Jonas Beispielmann")
    # Anlegen: Vorname (nie Nachname) und Konto-Benutzername
    r = profil(j_client).json()
    assert r["neu"] is True and r["verlassen"] is False and r["profil"] == {"display_name": "Jonas", "handle": "jonas"}
    p = client.get(f"/konto/gemeinsam/profiles/{jonas}").json()["data"]
    assert p["display_name"] == "Jonas" and p["handle"] == "jonas" and "Beispielmann" not in str(p) and "@" not in str(p)
    # Idempotent: zweimal (und von zwei Geräten) → ein Profil, kein Doppel, Name bleibt, wie die Person ihn geändert hat
    j_client.put(f"/konto/gemeinsam/profiles/{jonas}", json={**p, "display_name": "Jo"}, headers=CSRF)
    for _ in range(3):
        assert profil(j_client).json()["neu"] is False
    with db.conn() as c:
        assert c.execute("SELECT count(*) AS n FROM shared WHERE coll = 'profiles' AND owner_id = %s",
                         (jonas,)).fetchone()["n"] == 1
    assert client.get(f"/konto/gemeinsam/profiles/{jonas}").json()["data"]["display_name"] == "Jo"
    # Konto ohne Namen: Benutzername als Anzeigename
    _, ohne = second(app, client, "ohne@example.org")
    with db.conn() as c:
        c.execute("UPDATE users SET name = NULL WHERE id = %s", (ohne,))
    o_client = TestClient(app, base_url=ORIGIN)
    o_client.mails = client.mails
    login_email(o_client, "ohne@example.org")
    o = profil(o_client).json()["profil"]
    assert o["display_name"] == o["handle"] and len(o["handle"]) >= 3
    # Verlassen: Profil weg, „auto“ trägt nicht wieder ein (auch nicht nach erneuter Anmeldung)
    assert profil(j_client, "verlassen").json() == {"profil": None, "verlassen": True}
    assert client.get(f"/konto/gemeinsam/profiles/{jonas}").json()["exists"] is False
    assert profil(j_client).json() == {"profil": None, "verlassen": True}
    assert client.get("/konto/gemeinsam/verlassen").status_code in (400, 404)  # Markierung ist nicht abrufbar
    assert client.get(f"/konto/gemeinsam/profiles/{jonas}").json()["exists"] is False
    # Ausdrücklich wieder beitreten
    assert profil(j_client, "beitreten").json()["profil"]["handle"] == "jonas"
    assert profil(j_client).json()["verlassen"] is False
    # Falsche Aktion, CSRF, ohne Anmeldung
    assert j_client.post("/konto/freunde/profil", json={"aktion": "loeschen"}, headers=CSRF).status_code in (400, 422)
    assert j_client.post("/konto/freunde/profil", json={"aktion": "auto"}).status_code == 403
    assert TestClient(app, base_url=ORIGIN).post("/konto/freunde/profil", json={"aktion": "auto"},
                                                 headers=CSRF).status_code == 401
    assert me


def test_handle_ist_immer_der_benutzername(client, app):
    from strivon_api import benutzername as bn
    from strivon_api import community, crypto, db
    from strivon_api.freunde import handles_angleichen
    ohne_namens_codes()
    me = login_email(client, "maxi@example.org")
    name_setzen(me, "Maxi")
    j_client, jonas = second(app, client, "jonas@example.org")
    name_setzen(jonas, "Jonas")
    # Eigenes Profil mit fremdem bzw. abweichendem @Namen speichern → Server setzt den Konto-Benutzernamen
    client.put(f"/konto/gemeinsam/profiles/{me}", json={"uid": me, "display_name": "Maxi", "handle": "jonas"}, headers=CSRF)
    assert client.get(f"/konto/gemeinsam/profiles/{me}").json()["data"]["handle"] == "maxi"
    # Ältere Profile (doppelt/abweichend) gleicht der Start an
    with db.conn() as c:
        c.execute("""INSERT INTO shared(coll, owner_id, body) VALUES ('profiles', %s, %s)
                     ON CONFLICT (coll, owner_id) DO UPDATE SET body = excluded.body""",
                  (jonas, crypto.encrypt_json({"uid": jonas, "display_name": "Jonas", "handle": "maxi"},
                                              community._aad("profiles", jonas))))
        assert handles_angleichen(c) == 1
        assert handles_angleichen(c) == 0
    assert client.get(f"/konto/gemeinsam/profiles/{jonas}").json()["data"]["handle"] == "jonas"
    bn.startup()  # läuft beim Dienststart, ohne Fehler

    def pruefen(cl, name):
        return cl.post("/konto/benutzername/pruefen", json={"name": name}, headers=CSRF).json()
    # Live-Prüfung: vergeben (auch JONAS/@Jonas), frei, eigener, zu kurz/lang, Zeichen
    for n in ("jonas", "JONAS", "@Jonas"):
        r = pruefen(client, n)
        assert r["name"] == "jonas" and r["gueltig"] and not r["frei"] and r["fehler"] == "Schon vergeben."
        assert r["vorschlag"] == "jonas2"
    assert pruefen(client, "jonas_neu") == {"name": "jonas_neu", "gueltig": True, "frei": True, "eigener": False,
                                                 "fehler": None, "vorschlag": None}
    assert pruefen(client, "maxi")["eigener"] is True and pruefen(client, "maxi")["frei"] is True
    assert pruefen(client, "jo")["fehler"] == "Mindestens 3 Zeichen."
    assert pruefen(client, "a" * 21)["fehler"] == "Höchstens 20 Zeichen."
    assert pruefen(client, "jo nas")["fehler"].startswith("Nur a–z, 0–9, Punkt und Unterstrich")
    assert pruefen(client, ".jonas")["fehler"].startswith("Nicht mit Punkt")
    # Ändern: Doppel (auch in Großbuchstaben) abgelehnt mit Vorschlag, 2 Zeichen abgelehnt, @ wird ignoriert
    r = client.post("/konto/benutzername", json={"name": "JONAS"}, headers=CSRF)
    assert r.status_code == 409 and "jonas2" in r.json()["message"]
    r = client.post("/konto/benutzername", json={"name": "ab"}, headers=CSRF)
    assert r.status_code == 400 and "Mindestens 3 Zeichen" in r.json()["message"]
    assert client.post("/konto/benutzername", json={"name": "@Maxi_Neu"}, headers=CSRF).json()["benutzername"] == "maxi_neu"
    assert client.get(f"/konto/gemeinsam/profiles/{me}").json()["data"]["handle"] == "maxi_neu"
    with db.conn() as c:  # eindeutig, auch ohne Rücksicht auf Groß/Klein
        rows = c.execute("SELECT lower(benutzername) AS b, count(*) AS n FROM users WHERE benutzername IS NOT NULL "
                         "GROUP BY 1 HAVING count(*) > 1").fetchall()
        assert rows == []
    assert j_client


def test_spitzname_nur_privat(client, app):
    from strivon_api import db
    me = login_email(client, "maxi@example.org")

    def sp(name):
        return client.post("/konto/freunde/spitzname/pruefen", json={"name": name}, headers=CSRF).json()
    assert sp("  Der   Große  ") == {"ok": True, "name": "Der Große"}
    assert sp("") == {"ok": True, "name": ""}
    assert sp("x" * 31) == {"ok": False, "fehler": "Höchstens 30 Zeichen."}
    from strivon_api import wortfilter
    schlimm = sorted(wortfilter.BEGRIFFE)[0]
    assert wortfilter.anstoessig(schlimm) and sp(f"du {schlimm}")["ok"] is False
    # Die Prüfung speichert nichts – schon gar nicht in einem geteilten Dokument
    with db.conn() as c:
        assert c.execute("SELECT count(*) AS n FROM shared WHERE owner_id = %s", (me,)).fetchone()["n"] == 0
    assert TestClient(app, base_url=ORIGIN).post("/konto/freunde/spitzname/pruefen", json={"name": "x"},
                                                 headers=CSRF).status_code == 401
