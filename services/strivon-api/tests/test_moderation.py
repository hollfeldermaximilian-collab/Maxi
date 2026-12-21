"""App-Store-Richtlinie 1.2: Wortfilter (nur ganze Wörter, nur neue Texte) und Konten sperren (löschen + keine
Neuanmeldung über Passwort-Registrierung, E-Mail-Code, Google/Apple im Web und in der App, Testcode)."""
import hashlib
import time
import urllib.parse

import jwt
import pytest

from conftest import CSRF, login_email
from test_auth import APPLE_ID_KEY, google_token, providers, start  # noqa: F401 – providers ist eine Fixture
from test_chat import befreunden, leute  # noqa: F401 – leute ist eine Fixture

NATIVE = {"x-strivon": "1", "origin": "capacitor://localhost"}


# ------------------------------------------------------------------ Wortfilter
@pytest.mark.parametrize("text", [
    "du arschloch", "FICK DICH", "Halt die Fresse!", "fuck you", "sieg heil", "Hurensohn.", "a$$hole", "f1ck",
    "fiiiiick", "Schlaaampe", "nutttte", "ARSCH-LOCH ist ok aber Arschloch nicht", "@wichser", "fotze_99",
])
def test_filter_trifft(text):
    from strivon_api import wortfilter
    assert wortfilter.anstoessig(text), text


@pytest.mark.parametrize("text", [
    "Scunthorpe", "Klassenarbeit", "Passau", "as soon as", "Schwanzflosse", "Fickelscheid", "Spastik behandeln",
    "Nuten fräsen", "Bass", "classic", "Ruderzug 455 m", "Satz 3 x 12 @ 80 kg", "Hitze", "Muskelkater 😅",
    "Pornoindustrie-Doku", "Schlampig ausgeführt", "", None,
])
def test_filter_laesst_normale_texte(text):
    from strivon_api import wortfilter
    assert not wortfilter.anstoessig(text), text


def test_filter_prueft_nur_neue_texte():
    from strivon_api import wortfilter
    alt = {"items": [{"id": "p1", "text": "du arschloch"}]}
    wortfilter.neue_texte_pruefen(alt, {"items": [{"id": "p2", "text": "Gutes Training!"}, *alt["items"]]})
    with pytest.raises(Exception) as e:
        wortfilter.neue_texte_pruefen(alt, {"items": [{"id": "p3", "text": "fick dich"}, *alt["items"]]})
    assert e.value.status == 422 and e.value.code == "inhalt_unzulaessig"
    # Kennungen, Zeiten und Routen werden nie geprüft
    wortfilter.neue_texte_pruefen(None, {"items": [{"id": "fotze", "route": "M455 L455", "at": "porn"}]})


def test_community_lehnt_anstoessiges_ab(client):
    a = login_email(client, "a@example.org")
    put = lambda coll, doc: client.put(f"/konto/gemeinsam/{coll}/{a}", json=doc, headers=CSRF)  # noqa: E731
    r = put("profiles", {"uid": a, "display_name": "Wichser", "handle": "anna"})
    assert r.status_code == 422 and r.json()["code"] == "inhalt_unzulaessig" and "Community-Regeln" in r.json()["message"]
    assert put("profiles", {"uid": a, "display_name": "Anna", "handle": "hurensohn_1"}).status_code == 422
    assert put("profiles", {"uid": a, "display_name": "Anna", "handle": "anna"}).status_code == 200
    for coll, doc in (("posts", {"items": [{"id": "p1", "type": "text", "text": "Fick dich"}]}),
                      ("comments", {"items": [{"id": "c1", "text": "du bitch"}]}),
                      ("challenges", {"items": [{"id": "x", "title": "Porno-Challenge"}]}),
                      ("sharedplans", {"items": [{"id": "s", "plan": {"days": [{"title": "Arschloch-Tag"}]}}]})):
        r = put(coll, doc)
        assert r.status_code == 422 and r.json()["code"] == "inhalt_unzulaessig", coll
    assert put("posts", {"items": [{"id": "p1", "type": "text", "text": "Neuer Rekord beim Kreuzheben!"}]}).status_code == 200
    # Reaktionen, Freundeslisten usw. werden nicht geprüft
    assert put("social", {"friends": [], "blocked": [], "notiz": "arschloch"}).status_code == 200
    assert client.get(f"/konto/gemeinsam/posts/{a}").json()["data"]["items"][0]["text"] == "Neuer Rekord beim Kreuzheben!"


def test_chat_lehnt_anstoessiges_ab(leute):  # noqa: F811
    a, b, c = leute
    befreunden(a, b, c)
    chat = a.post("/konto/freunde/chats", json={"mitglieder": [b.id]}).json()["chat"]
    r = a.text(chat["id"], "du Spast")
    assert r.status_code == 422 and r.json()["code"] == "inhalt_unzulaessig"
    assert a.text(chat["id"], "Morgen 7 Uhr Training?").status_code == 200
    assert [m.get("text") for m in b.msgs(chat["id"])] == ["Morgen 7 Uhr Training?"]
    r = a.post("/konto/freunde/chats", json={"mitglieder": [b.id, c.id], "name": "Schwuchtel-Gruppe"})
    assert r.status_code == 422 and r.json()["code"] == "inhalt_unzulaessig"
    g = a.post("/konto/freunde/chats", json={"mitglieder": [b.id, c.id], "name": "Laufgruppe"}).json()["chat"]
    r = a.c.patch(f"/konto/freunde/chats/{g['id']}", json={"name": "Nutten"}, headers=CSRF)
    assert r.status_code == 422 and r.json()["code"] == "inhalt_unzulaessig"


# ------------------------------------------------------------------ Konten sperren
def _google(client, providers, sub, email, nativ=False):  # noqa: F811
    r = client.get("/konto/anmelden/google", params={"nativ": 1} if nativ else {}, follow_redirects=False)
    q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(r.headers["location"]).query))
    providers["token"] = google_token(q["nonce"], sub=sub, email=email)
    r = client.get("/konto/anmelden/google/zurueck", params={"code": "abc", "state": q["state"]}, follow_redirects=False)
    return r.headers["location"]


def _apple_nativ(client, sub, email):
    nonce = "zufall-12345678"
    now = int(time.time())
    token = jwt.encode({"iss": "https://appleid.apple.com", "aud": "de.strivon.app", "sub": sub, "email": email,
                        "email_verified": "true", "nonce": hashlib.sha256(nonce.encode()).hexdigest(), "iat": now,
                        "exp": now + 600}, APPLE_ID_KEY, algorithm="RS256", headers={"kid": "a1"})
    return client.post("/konto/anmelden/apple/nativ", json={"identity_token": token, "nonce": nonce}, headers=NATIVE)


def _apple_web(client, providers, sub, email):  # noqa: F811
    q = start(client, "apple")
    now = int(time.time())
    providers["token"] = jwt.encode({"iss": "https://appleid.apple.com", "aud": "de.strivon.web", "sub": sub,
                                     "email": email, "email_verified": "true", "nonce": q["nonce"], "iat": now,
                                     "exp": now + 600}, APPLE_ID_KEY, algorithm="RS256", headers={"kid": "a1"})
    r = client.post("/konto/anmelden/apple/zurueck", data={"code": "c1", "state": q["state"]}, follow_redirects=False)
    return r.headers["location"]


def _email_code(client, email):
    assert client.post("/konto/email/start", json={"email": email}, headers=CSRF).status_code == 200
    code = next(m for m in reversed(client.mails) if m[0] == email)[1].split()[0]
    return client.post("/konto/email/pruefen", json={"email": email, "code": code}, headers=CSRF)


def test_sperren_loescht_konto_und_blockiert_alle_wege(client, providers, capsys):  # noqa: F811
    from strivon_api import cli, db
    assert _google(client, providers, "g-boese", "boese@example.org") == "/#konto=angemeldet"
    uid = client.get("/konto/status").json()["user"]["id"]
    assert client.put(f"/konto/gemeinsam/profiles/{uid}", json={"display_name": "Bö"}, headers=CSRF).status_code == 200
    assert _apple_nativ(client, "apple-boese", "boese@example.org").json()["user"]["id"] == uid  # gleiche Adresse

    assert cli.main(["konto", "sperren", uid, "Beleidigungen", "im", "Chat"]) == 0
    out = capsys.readouterr().out
    assert "1 Konto/Konten gelöscht" in out and "Kennung S" in out
    assert client.get("/konto/status").json()["user"] is None  # Sitzung weg
    with db.conn() as c:
        assert not c.execute("SELECT 1 FROM users WHERE id = %s", (uid,)).fetchone()
        assert not c.execute("SELECT 1 FROM shared WHERE owner_id = %s", (uid,)).fetchone()
        rows = c.execute("SELECT merkmal, art, grund FROM sperren").fetchall()
    assert {r["art"] for r in rows} == {"email", "identitaet"} and rows[0]["grund"] == "Beleidigungen im Chat"
    assert not any(b"boese" in bytes(r["merkmal"]) for r in rows)  # nur Prüfsummen

    # Google im Web: gleiche Kennung mit neuer Adresse, und neue Kennung mit gesperrter Adresse
    assert _google(client, providers, "g-boese", "neu@example.org") == "/#konto=fehler-konto-gesperrt"
    assert _google(client, providers, "g-anders", "Boese@Example.org") == "/#konto=fehler-konto-gesperrt"
    # Google in der App
    assert _google(client, providers, "g-boese", "x@example.org", nativ=True) == "strivon://anmeldung?fehler=konto-gesperrt"
    # Apple in der App und im Web
    r = _apple_nativ(client, "apple-boese", "privat@privaterelay.appleid.com")
    assert r.status_code == 403 and r.json()["code"] == "konto_gesperrt"
    assert _apple_web(client, providers, "apple-x", "boese@example.org") == "/#konto=fehler-konto-gesperrt"
    # E-Mail-Code und Registrierung mit Passwort
    r = _email_code(client, "boese@example.org")
    assert r.status_code == 403 and r.json()["code"] == "konto_gesperrt"
    r = client.post("/konto/registrieren", json={"email": "BOESE@example.org", "passwort": "sicheres-passwort-1"},
                    headers=CSRF)
    assert r.status_code == 403 and r.json()["code"] == "konto_gesperrt"
    with db.conn() as c:
        assert c.execute("SELECT count(*) AS n FROM users").fetchone()["n"] == 0  # nichts neu angelegt

    # Andere sind nicht betroffen
    assert _google(client, providers, "g-nett", "nett@example.org") == "/#konto=angemeldet"

    # Liste und Aufheben
    assert cli.main(["konto", "gesperrt"]) == 0
    out = capsys.readouterr().out
    assert "1 Sperre(n)" in out and "Beleidigungen im Chat" in out and "boese" not in out
    assert cli.main(["konto", "entsperren", "boese@example.org"]) == 0
    assert _email_code(client, "boese@example.org").status_code == 200
    assert cli.main(["konto", "entsperren", "boese@example.org"]) == 1  # schon aufgehoben


def test_sperren_per_adresse_ohne_konto_und_fehler(client, capsys):
    from strivon_api import cli
    assert cli.main(["konto", "sperren", "Spam@Example.org"]) == 0
    assert "Adresse trotzdem gesperrt" in capsys.readouterr().out
    assert _email_code(client, "spam@example.org").json()["code"] == "konto_gesperrt"
    assert cli.main(["konto", "sperren", "spam@example.org"]) == 0
    assert "War bereits gesperrt" in capsys.readouterr().out
    assert cli.main(["konto", "sperren", "u_gibtsnicht"]) == 1
    assert cli.main(["konto", "sperren"]) == 2 and "konto sperren" in capsys.readouterr().out  # Hilfe
    assert cli.main(["konto", "gesperrt"]) == 0
    kennung = capsys.readouterr().out.split()[0]
    assert cli.main(["konto", "entsperren", kennung.lower()]) == 0
    assert _email_code(client, "spam@example.org").status_code == 200


def test_sperren_mit_email_loescht_alle_konten_dieser_adresse(client, capsys):
    from strivon_api import cli, db
    uid = login_email(client, "doppelt@example.org")
    assert cli.main(["konto", "sperren", "doppelt@example.org", "Spam"]) == 0
    assert "1 Konto/Konten gelöscht" in capsys.readouterr().out
    with db.conn() as c:
        assert not c.execute("SELECT 1 FROM users WHERE id = %s", (uid,)).fetchone()


def test_sperren_testkonto_sperrt_auch_den_code(client, capsys):
    from strivon_api import cli, codes, db
    with db.conn() as c:
        c.execute("TRUNCATE codes, code_uses, entitlements CASCADE")
        code = codes.create_codes(c, 1, "Test")[0]
    r = client.post("/konto/code/anmelden", json={"code": code}, headers=CSRF)
    uid = r.json()["user"]["id"]
    assert cli.main(["konto", "sperren", uid]) == 0
    assert "1 Testcode(s) gesperrt" in capsys.readouterr().out
    r = client.post("/konto/code/anmelden", json={"code": code}, headers=CSRF)
    assert r.status_code == 403 and r.json()["code"] == "code_gesperrt"
    with db.conn() as c:
        assert c.execute("SELECT count(*) AS n FROM users").fetchone()["n"] == 0
