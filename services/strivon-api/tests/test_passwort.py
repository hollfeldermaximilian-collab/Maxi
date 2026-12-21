"""Konto mit E-Mail + Passwort: Registrieren, Anmelden, Ändern, Zurücksetzen, Grenzen, Status."""
import pytest
from fastapi.testclient import TestClient

from conftest import CSRF, ORIGIN, login_email

PW = "richtig-geheim-1"
FALSCH_MELDUNG = "E-Mail oder Passwort stimmt nicht."


def registrieren(client, email="anna@example.org", passwort=PW, **kw):
    return client.post("/konto/registrieren", json={"email": email, "passwort": passwort, **kw}, headers=CSRF)


def anmelden(client, email, passwort):
    return client.post("/konto/passwort/anmelden", json={"email": email, "passwort": passwort}, headers=CSRF)


def neuer_client(app, client):
    c = TestClient(app, base_url=ORIGIN)
    c.mails = client.mails
    return c


def user_row(email):
    from strivon_api import db
    with db.conn() as c:
        return c.execute("SELECT id, email_verified, password_hash FROM users WHERE email = %s", (email,)).fetchone()


# ------------------------------------------------------------------ Status, Einstellungen
def test_status_felder(client, settings_patch):
    s = client.get("/konto/status").json()
    assert s["providers"]["passwort"] is True and s["passwort_reset"] is True
    # Ohne Google, Apple und Postfach: Konten trotzdem verfügbar (mit Passwort), nur ohne „Passwort vergessen“
    settings_patch(google_client_id="", apple_client_id="", smtp_host="")
    s = client.get("/konto/status").json()
    assert s["verfuegbar"] is True
    assert s["providers"] == {"google": False, "apple": False, "email": False, "passwort": True,
                              "code": True}
    assert s["passwort_reset"] is False


def test_email_code_automatisch_mit_postfach(monkeypatch):
    from strivon_api import config
    for k in ("STRIVON_EMAIL_LOGIN", "STRIVON_SMTP_HOST", "STRIVON_SMTP_FROM"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("SMTP_HOST", "smtp.finanz.test")
    monkeypatch.setenv("SMTP_FROM", "noreply@finanz.test")
    assert config.load().email is True  # Postfach der Finanzseite, nichts eingestellt → an
    monkeypatch.setenv("STRIVON_EMAIL_LOGIN", "auto")
    assert config.load().email is True
    monkeypatch.setenv("STRIVON_EMAIL_LOGIN", "aus")  # malinpaulainvestieren strivon anmeldung email --aus
    assert config.load().email is False and config.load().smtp is True
    monkeypatch.setenv("STRIVON_EMAIL_LOGIN", "an")
    monkeypatch.delenv("SMTP_HOST")
    assert config.load().email is False  # ohne Postfach geht es nicht


# ------------------------------------------------------------------ Registrieren
def test_registrieren(client):
    r = registrieren(client, email="  Anna@Example.ORG ", name=" Anna ")
    assert r.status_code == 200 and r.json() == {"ok": True}
    sess = next(c for c in r.headers.get_list("set-cookie") if c.startswith("__Host-strivon-sitzung="))
    assert "HttpOnly" in sess and "Secure" in sess
    user = client.get("/konto/status").json()["user"]
    assert user["email"] == "anna@example.org" and user["name"] == "Anna" and user["anbieter"] == ["passwort"]
    row = user_row("anna@example.org")
    assert row["email_verified"] is False
    parts = row["password_hash"].split("$")
    assert parts[:4] == ["scrypt", "32768", "8", "1"] and len(parts) == 6 and PW not in row["password_hash"]
    ex = client.get("/konto/export").text
    assert "scrypt$" not in ex and PW not in ex


def test_doppelte_adresse(client, app):
    assert registrieren(client).status_code == 200
    r = registrieren(neuer_client(app, client), email="ANNA@example.org", passwort="anderes-passwort")
    assert r.status_code == 409
    assert r.json() == {"code": "email_vergeben", "message": "Für diese Adresse gibt es schon ein Konto – bitte anmelden."}
    # auch wenn das Konto per E-Mail-Code entstanden ist
    login_email(neuer_client(app, client), "ben@example.org")
    assert registrieren(neuer_client(app, client), email="ben@example.org").json()["code"] == "email_vergeben"


@pytest.mark.parametrize("email,passwort,code", [
    ("anna@example.org", "kurz", "passwort_schwach"),
    ("anna@example.org", "        ", "passwort_schwach"),
    ("anna@example.org", "x" * 201, "passwort_schwach"),
    ("keine-adresse", PW, "email"),
])
def test_ungueltige_eingaben(client, email, passwort, code):
    r = registrieren(client, email=email, passwort=passwort)
    assert r.status_code == 400 and r.json()["code"] == code
    assert user_row("anna@example.org") is None


def test_registrieren_csrf_und_mengenbegrenzung(client):
    assert client.post("/konto/registrieren", json={"email": "a@example.org", "passwort": PW}).status_code == 403
    assert registrieren(client, email="a@example.org", passwort="x" * 200).status_code == 200
    for _ in range(9):
        assert registrieren(client, email="a@example.org").status_code == 409
    r = registrieren(client, email="b@example.org")
    assert r.status_code == 429 and r.json()["code"] == "rate_limited"


# ------------------------------------------------------------------ Anmelden
def test_anmelden_richtig_und_falsch(client):
    registrieren(client)
    client.post("/konto/abmelden", headers=CSRF)
    assert client.get("/konto/status").json()["user"] is None
    falsch = anmelden(client, "anna@example.org", "falsches-passwort")
    unbekannt = anmelden(client, "niemand@example.org", PW)
    for r in (falsch, unbekannt):
        assert r.status_code == 400 and r.json() == {"code": "falsche_daten", "message": FALSCH_MELDUNG}
        assert not [c for c in r.headers.get_list("set-cookie") if c.startswith("__Host-strivon-sitzung=")]
    assert client.get("/konto/status").json()["user"] is None
    r = anmelden(client, " ANNA@example.org", PW)
    assert r.status_code == 200 and r.json() == {"ok": True}
    assert client.get("/konto/status").json()["user"]["email"] == "anna@example.org"


def test_anmelden_ohne_passwort_konto(client, app):
    """Konto per E-Mail-Code (ohne Passwort): gleiche Antwort wie bei falschem Passwort."""
    login_email(client, "c@example.org")
    r = anmelden(neuer_client(app, client), "c@example.org", PW)
    assert r.status_code == 400 and r.json()["code"] == "falsche_daten"


def test_anmelden_mengenbegrenzung_je_adresse(client):
    from strivon_api import db
    registrieren(client)
    for _ in range(10):
        assert anmelden(client, "anna@example.org", "falsches-passwort").json()["code"] == "falsche_daten"
    r = anmelden(client, "anna@example.org", PW)  # auch das richtige Passwort muss warten
    assert r.status_code == 429 and r.json()["code"] == "zu_viele_versuche"
    with db.conn() as c:
        c.execute("UPDATE rate_events SET at = now() - interval '16 minutes' WHERE bucket LIKE 'pw-fehl-%%'")
    assert anmelden(client, "anna@example.org", PW).status_code == 200


def test_anmelden_mengenbegrenzung_je_ip(client):
    for i in range(20):
        assert anmelden(client, f"x{i}@example.org", "falsches-passwort").json()["code"] == "falsche_daten"
    r = anmelden(client, "y@example.org", "falsches-passwort")
    assert r.status_code == 429 and r.json()["code"] == "zu_viele_versuche"


# ------------------------------------------------------------------ Ändern
def test_aendern_mit_altem_passwort(client, app):
    registrieren(client)
    zweites = neuer_client(app, client)
    assert anmelden(zweites, "anna@example.org", PW).status_code == 200
    r = client.post("/konto/passwort/aendern", json={"neu": "neues-passwort-2"}, headers=CSRF)
    assert r.status_code == 400 and r.json()["code"] == "altes_passwort"
    r = client.post("/konto/passwort/aendern", json={"alt": "falsch-falsch", "neu": "neues-passwort-2"}, headers=CSRF)
    assert r.status_code == 400 and r.json()["code"] == "altes_passwort"
    r = client.post("/konto/passwort/aendern", json={"alt": PW, "neu": "kurz"}, headers=CSRF)
    assert r.json()["code"] == "passwort_schwach"
    r = client.post("/konto/passwort/aendern", json={"alt": PW, "neu": "neues-passwort-2"}, headers=CSRF)
    assert r.status_code == 200 and r.json() == {"ok": True}
    assert client.get("/konto/status").json()["user"] is not None  # diese Sitzung bleibt
    assert zweites.get("/konto/status").json()["user"] is None  # andere enden
    assert anmelden(zweites, "anna@example.org", PW).json()["code"] == "falsche_daten"
    assert anmelden(zweites, "anna@example.org", "neues-passwort-2").status_code == 200


def test_aendern_ohne_bisheriges_passwort(client, app):
    uid = login_email(client, "d@example.org")
    assert client.post("/konto/passwort/aendern", json={"neu": "erstes-passwort"}).status_code == 403  # CSRF
    r = client.post("/konto/passwort/aendern", json={"neu": "erstes-passwort"}, headers=CSRF)
    assert r.status_code == 200
    assert client.get("/konto/status").json()["user"]["anbieter"] == ["email", "passwort"]
    other = neuer_client(app, client)
    assert anmelden(other, "d@example.org", "erstes-passwort").status_code == 200
    assert other.get("/konto/status").json()["user"]["id"] == uid
    assert user_row("d@example.org")["email_verified"] is True


def test_aendern_nur_angemeldet(client):
    r = client.post("/konto/passwort/aendern", json={"neu": "erstes-passwort"}, headers=CSRF)
    assert r.status_code == 401 and r.json()["code"] == "session_expired"


# ------------------------------------------------------------------ Vergessen / Zurücksetzen
def test_vergessen_ohne_postfach(client, settings_patch):
    registrieren(client)
    settings_patch(smtp_host="")
    r = client.post("/konto/passwort/vergessen", json={"email": "anna@example.org"}, headers=CSRF)
    assert r.status_code == 503 and r.json()["code"] == "unavailable"
    r = client.post("/konto/passwort/zuruecksetzen", json={"email": "anna@example.org", "code": "123456",
                                                           "neu": "neues-passwort-2"}, headers=CSRF)
    assert r.status_code == 503 and r.json()["code"] == "unavailable"
    assert client.mails == []


def test_vergessen_und_zuruecksetzen(client, app):
    registrieren(client)
    zweites = neuer_client(app, client)
    anmelden(zweites, "anna@example.org", PW)
    # Unbekannte Adresse: gleiche Antwort, aber keine Mail
    r = client.post("/konto/passwort/vergessen", json={"email": "niemand@example.org"}, headers=CSRF)
    assert r.status_code == 200 and r.json() == {"ok": True} and client.mails == []
    r = client.post("/konto/passwort/vergessen", json={"email": " Anna@Example.org"}, headers=CSRF)
    assert r.status_code == 200 and r.json() == {"ok": True}
    to, subject, text = client.mails[-1]
    code = subject.split()[0]
    assert to == "anna@example.org" and len(code) == 6 and code in text and "Passwort" in subject

    neu = "ganz-neues-passwort"
    fremd = neuer_client(app, client)
    wrong = "000000" if code != "000000" else "111111"
    r = fremd.post("/konto/passwort/zuruecksetzen", json={"email": "anna@example.org", "code": wrong, "neu": neu}, headers=CSRF)
    assert r.status_code == 400 and r.json()["code"] == "falscher_code" and r.json()["rest"] == 4
    r = fremd.post("/konto/passwort/zuruecksetzen", json={"email": "anna@example.org", "code": code, "neu": "kurz"}, headers=CSRF)
    assert r.json()["code"] == "passwort_schwach"
    r = fremd.post("/konto/passwort/zuruecksetzen", json={"email": "anna@example.org", "code": f"{code[:3]} {code[3:]}",
                                                          "neu": neu}, headers=CSRF)
    assert r.status_code == 200 and r.json() == {"ok": True}
    assert fremd.get("/konto/status").json()["user"]["email"] == "anna@example.org"
    # Alle anderen Sitzungen sind beendet, die Adresse gilt jetzt als bestätigt
    assert client.get("/konto/status").json()["user"] is None and zweites.get("/konto/status").json()["user"] is None
    assert user_row("anna@example.org")["email_verified"] is True
    assert anmelden(client, "anna@example.org", PW).json()["code"] == "falsche_daten"
    assert anmelden(client, "anna@example.org", neu).status_code == 200
    # Code ist verbraucht
    r = fremd.post("/konto/passwort/zuruecksetzen", json={"email": "anna@example.org", "code": code, "neu": neu}, headers=CSRF)
    assert r.json()["code"] == "abgelaufen"


def test_zuruecksetzen_hoechstens_fuenf_versuche(client):
    login_email(client, "e@example.org")  # Konto ohne Passwort: Zurücksetzen setzt eins
    client.post("/konto/passwort/vergessen", json={"email": "e@example.org"}, headers=CSRF)
    code = client.mails[-1][1].split()[0]
    wrong = "123456" if code != "123456" else "654321"
    body = {"email": "e@example.org", "code": wrong, "neu": "neues-passwort-2"}
    codes = [client.post("/konto/passwort/zuruecksetzen", json=body, headers=CSRF).json()["code"] for _ in range(5)]
    assert codes == ["falscher_code"] * 4 + ["zu_viele_versuche"]
    r = client.post("/konto/passwort/zuruecksetzen", json={**body, "code": code}, headers=CSRF)
    assert r.json()["code"] == "abgelaufen"


def test_vergessen_mengenbegrenzung(client):
    registrieren(client)
    for _ in range(3):
        assert client.post("/konto/passwort/vergessen", json={"email": "anna@example.org"}, headers=CSRF).status_code == 200
    r = client.post("/konto/passwort/vergessen", json={"email": "anna@example.org"}, headers=CSRF)
    assert r.status_code == 429 and r.json()["code"] == "rate_limited"
    assert len(client.mails) == 3


def test_versandfehler_verraet_nichts(client, monkeypatch):
    from strivon_api import db, mail
    registrieren(client)

    def boom(*a):
        raise mail.MailError("SMTPAuthenticationError")
    monkeypatch.setattr(mail, "send", boom)
    r = client.post("/konto/passwort/vergessen", json={"email": "anna@example.org"}, headers=CSRF)
    assert r.status_code == 200 and r.json() == {"ok": True}
    with db.conn() as c:
        assert c.execute("SELECT count(*) AS n FROM password_codes").fetchone()["n"] == 0


# ------------------------------------------------------------------ Verknüpfung mit dem E-Mail-Code
def test_email_code_landet_im_passwort_konto(client, app):
    registrieren(client, email="f@example.org")
    uid = client.get("/konto/status").json()["user"]["id"]
    other = neuer_client(app, client)
    assert login_email(other, "F@example.org") == uid  # dasselbe Konto
    assert user_row("f@example.org")["email_verified"] is True
    # Wer das Passwort gesetzt hat, ist unbekannt (Konto mit fremder Adresse vorab angelegt?): es wird verworfen,
    # die Sitzung der Registrierung endet; ein neues Passwort lässt sich ohne das alte setzen.
    assert client.get("/konto/status").json()["user"] is None
    assert anmelden(client, "f@example.org", PW).json()["code"] == "falsche_daten"
    assert other.get("/konto/status").json()["user"]["anbieter"] == ["email"]
    assert other.post("/konto/passwort/aendern", json={"neu": "eigenes-passwort"}, headers=CSRF).status_code == 200
    assert anmelden(client, "f@example.org", "eigenes-passwort").status_code == 200


def test_konto_loeschen_mit_passwort(client):
    from strivon_api import db
    registrieren(client)
    client.post("/konto/passwort/vergessen", json={"email": "anna@example.org"}, headers=CSRF)
    assert client.request("DELETE", "/konto", json={"bestaetigt": True}, headers=CSRF).json()["ok"]
    with db.conn() as c:
        for t in ("users", "identities", "sessions", "password_codes"):
            assert c.execute(f"SELECT count(*) AS n FROM {t}").fetchone()["n"] == 0, t
    assert anmelden(client, "anna@example.org", PW).json()["code"] == "falsche_daten"
    assert registrieren(client).status_code == 200  # Adresse wieder frei
