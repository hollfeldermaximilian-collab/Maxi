import json
import time
import urllib.parse

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from conftest import APPLE_KEY, CSRF, HOST, ORIGIN, login_email

GOOGLE_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
APPLE_ID_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


def jwk(key, kid):
    d = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key()))
    return {**d, "kid": kid, "alg": "RS256", "use": "sig"}


JWKS = {
    "https://www.googleapis.com/oauth2/v3/certs": {"keys": [jwk(GOOGLE_KEY, "g1")]},
    "https://appleid.apple.com/auth/keys": {"keys": [jwk(APPLE_ID_KEY, "a1")]},
}


@pytest.fixture()
def providers(monkeypatch):
    from strivon_api import oidc
    oidc._jwks.clear()
    calls = {"post": [], "token": None}

    def post(url, data):
        calls["post"].append((url, data))
        return {"id_token": calls["token"]}
    monkeypatch.setattr(oidc, "http_post_form", post)
    monkeypatch.setattr(oidc, "http_get_json", lambda url: JWKS[url])
    return calls


def start(client, provider):
    r = client.get(f"/konto/anmelden/{provider}", follow_redirects=False)
    assert r.status_code == 302, r.text
    q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(r.headers["location"]).query))
    return q


def google_token(n, **over):
    now = int(time.time())
    claims = {"iss": "https://accounts.google.com", "aud": "google-client.apps.googleusercontent.com", "sub": "g-123",
              "email": "Anna@Example.org", "email_verified": True, "name": "Anna", "nonce": n, "iat": now, "exp": now + 600}
    claims.update(over)
    return jwt.encode(claims, GOOGLE_KEY, algorithm="RS256", headers={"kid": "g1"})


def test_status_ohne_anmeldung(client):
    s = client.get("/konto/status").json()
    assert s["verfuegbar"] is True
    assert s["providers"] == {"google": True, "apple": True, "email": True, "passwort": True,
                              "code": True}  # mitgelieferte Start-Codes
    assert s["passwort_reset"] is True
    assert s["ki"] is True and s["community"] is True and s["health_import"] is True
    assert s["push"]["vapid_public_key"] and len(s["push"]["vapid_public_key"]) > 80
    assert s["user"] is None


def test_fremder_host_abgelehnt(client):
    r = client.get("/konto/status", headers={"host": "boese.example"})
    assert r.status_code == 421 and r.json()["code"] == "host"


def test_google_ablauf(client, providers):
    q = start(client, "google")
    assert q["code_challenge_method"] == "S256" and q["redirect_uri"] == f"{ORIGIN}/konto/anmelden/google/zurueck"
    assert q["scope"] == "openid email profile" and q["nonce"] and q["state"]
    providers["token"] = google_token(q["nonce"])
    r = client.get("/konto/anmelden/google/zurueck", params={"code": "abc", "state": q["state"]}, follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/#konto=angemeldet"
    url, data = providers["post"][0]
    assert url == "https://oauth2.googleapis.com/token" and data["code"] == "abc" and len(data["code_verifier"]) > 40
    set_cookie = r.headers.get_list("set-cookie")
    sess = next(c for c in set_cookie if c.startswith("__Host-strivon-sitzung="))
    assert "HttpOnly" in sess and "Secure" in sess and "SameSite=lax" in sess and "Path=/" in sess
    user = client.get("/konto/status").json()["user"]
    assert user["email"] == "anna@example.org" and user["name"] == "Anna" and user["anbieter"] == ["google"]
    # state ist nur einmal gültig
    r = client.get("/konto/anmelden/google/zurueck", params={"code": "abc", "state": q["state"]}, follow_redirects=False)
    assert "fehler" in r.headers["location"]


@pytest.mark.parametrize("over,expect", [
    ({"nonce": "falsch"}, "token"),
    ({"aud": "andere-app"}, "token"),
    ({"iss": "https://evil.example"}, "token"),
    ({"exp": int(time.time()) - 3600}, "token"),
])
def test_google_token_pruefung(client, providers, over, expect):
    q = start(client, "google")
    providers["token"] = google_token(q["nonce"], **over)
    r = client.get("/konto/anmelden/google/zurueck", params={"code": "abc", "state": q["state"]}, follow_redirects=False)
    assert r.headers["location"] == f"/#konto=fehler-{expect}"
    assert client.get("/konto/status").json()["user"] is None


def test_google_fremd_signiert(client, providers):
    q = start(client, "google")
    other = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    now = int(time.time())
    providers["token"] = jwt.encode({"iss": "https://accounts.google.com", "aud": "google-client.apps.googleusercontent.com",
                                     "sub": "x", "nonce": q["nonce"], "iat": now, "exp": now + 60}, other,
                                    algorithm="RS256", headers={"kid": "g1"})
    r = client.get("/konto/anmelden/google/zurueck", params={"code": "abc", "state": q["state"]}, follow_redirects=False)
    assert r.headers["location"] == "/#konto=fehler-token"


def test_google_state_muss_zum_cookie_passen(client, providers):
    q = start(client, "google")
    client.cookies.clear()
    providers["token"] = google_token(q["nonce"])
    r = client.get("/konto/anmelden/google/zurueck", params={"code": "abc", "state": q["state"]}, follow_redirects=False)
    assert r.headers["location"] == "/#konto=fehler-sitzung"


def test_google_abgebrochen(client, providers):
    start(client, "google")
    r = client.get("/konto/anmelden/google/zurueck", params={"error": "access_denied"}, follow_redirects=False)
    assert r.headers["location"] == "/#konto=fehler-abgebrochen"


def test_apple_ablauf_und_verknuepfung(client, providers):
    uid = login_email(client, "anna@example.org")
    client.post("/konto/abmelden", headers=CSRF)
    assert client.get("/konto/status").json()["user"] is None
    q = start(client, "apple")
    assert q["response_mode"] == "form_post" and q["scope"] == "name email"
    state_cookie = [c for c in client.cookies.jar if c.name == "__Host-strivon-anmeldung"][0]
    assert state_cookie.secure
    now = int(time.time())
    providers["token"] = jwt.encode({"iss": "https://appleid.apple.com", "aud": "de.strivon.web", "sub": "apple-001",
                                     "email": "anna@example.org", "email_verified": "true", "nonce": q["nonce"],
                                     "iat": now, "exp": now + 600}, APPLE_ID_KEY, algorithm="RS256", headers={"kid": "a1"})
    form = {"code": "c1", "state": q["state"], "user": json.dumps({"name": {"firstName": "Anna", "lastName": "B"}})}
    # Cross-Site-POST von Apple: ohne CSRF-Header, mit fremder Herkunft
    r = client.post("/konto/anmelden/apple/zurueck", data=form, headers={"origin": "https://appleid.apple.com"},
                    follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/#konto=angemeldet"
    url, data = providers["post"][0]
    assert url == "https://appleid.apple.com/auth/token" and "code_verifier" not in data
    secret = jwt.decode(data["client_secret"], APPLE_KEY.public_key(), algorithms=["ES256"], audience="https://appleid.apple.com")
    assert secret["iss"] == "TEAM123456" and secret["sub"] == "de.strivon.web"
    assert jwt.get_unverified_header(data["client_secret"])["kid"] == "KEY1234567"
    user = client.get("/konto/status").json()["user"]
    assert user["id"] == uid  # gleiche bestätigte E-Mail → dasselbe Konto
    assert user["anbieter"] == ["apple", "email"]


def apple_token(n, sub="apple-002", email="ben@example.org"):
    now = int(time.time())
    return jwt.encode({"iss": "https://appleid.apple.com", "aud": "de.strivon.web", "sub": sub, "email": email,
                       "email_verified": "true", "nonce": n, "iat": now, "exp": now + 600},
                      APPLE_ID_KEY, algorithm="RS256", headers={"kid": "a1"})


def ziel_cookie(r):
    return next((c for c in r.headers.get_list("set-cookie") if c.startswith("__Host-strivon-anmeldung-ziel=")), "")


def test_web_rueckweg_finanzseite_google(client, providers):
    # Finanz-Seite: die Web-App liegt unter /strivon/ – nach Google muss man genau dorthin zurück
    r = client.get("/konto/anmelden/google", params={"zurueck": "/strivon/"}, follow_redirects=False)
    assert r.status_code == 302
    c = ziel_cookie(r)
    assert c.startswith("__Host-strivon-anmeldung-ziel=/strivon/;") or c.startswith('__Host-strivon-anmeldung-ziel="/strivon/";')
    assert "HttpOnly" in c and "Secure" in c and "SameSite=none" in c and "Path=/" in c
    q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(r.headers["location"]).query))
    providers["token"] = google_token(q["nonce"])
    r = client.get("/konto/anmelden/google/zurueck", params={"code": "abc", "state": q["state"]}, follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/strivon/#konto=angemeldet"
    assert "Max-Age=0" in ziel_cookie(r) or "expires=" in ziel_cookie(r).lower()  # Rückweg-Cookie wird gelöscht
    assert client.get("/konto/status").json()["user"]["anbieter"] == ["google"]


def test_web_rueckweg_apple_form_post(client, providers):
    # Apple im Browser: Rückweg als Cross-Site-POST; state- und Rückweg-Cookie müssen SameSite=None sein
    r = client.get("/konto/anmelden/apple", params={"zurueck": "/strivon/index.html"}, follow_redirects=False)
    q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(r.headers["location"]).query))
    assert q["redirect_uri"] == f"{ORIGIN}/konto/anmelden/apple/zurueck" and q["client_id"] == "de.strivon.web"
    assert q["response_mode"] == "form_post"
    sets = r.headers.get_list("set-cookie")
    for name in ("__Host-strivon-anmeldung=", "__Host-strivon-anmeldung-ziel="):
        c = next(x for x in sets if x.startswith(name))
        assert "SameSite=none" in c and "Secure" in c and "HttpOnly" in c
    providers["token"] = apple_token(q["nonce"])
    r = client.post("/konto/anmelden/apple/zurueck", data={"code": "c1", "state": q["state"]},
                    headers={"origin": "https://appleid.apple.com"}, follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/strivon/#konto=angemeldet"
    user = client.get("/konto/status").json()["user"]
    assert user["email"] == "ben@example.org" and user["anbieter"] == ["apple"]


def test_web_rueckweg_apple_abgebrochen(client, providers):
    client.get("/konto/anmelden/apple", params={"zurueck": "/strivon/"}, follow_redirects=False)
    r = client.post("/konto/anmelden/apple/zurueck", data={"error": "user_cancelled_authorize"},
                    headers={"origin": "https://appleid.apple.com"}, follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/strivon/#konto=fehler-abgebrochen"
    assert client.get("/konto/status").json()["user"] is None


@pytest.mark.parametrize("zurueck", ["https://boese.example/", "//boese.example/", "/strivon/../x", "/anderes/",
                                     "/strivon/#x", "javascript:alert(1)", ""])
def test_web_rueckweg_nur_feste_pfade(client, providers, zurueck):
    r = client.get("/konto/anmelden/google", params={"zurueck": zurueck}, follow_redirects=False)
    q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(r.headers["location"]).query))
    providers["token"] = google_token(q["nonce"])
    r = client.get("/konto/anmelden/google/zurueck", params={"code": "abc", "state": q["state"]}, follow_redirects=False)
    assert r.headers["location"] == "/#konto=angemeldet"


def test_web_rueckweg_gefaelschtes_cookie(client, providers):
    q = start(client, "google")
    client.cookies.set("__Host-strivon-anmeldung-ziel", "https://boese.example/", domain=urllib.parse.urlsplit(ORIGIN).hostname)
    providers["token"] = google_token(q["nonce"])
    r = client.get("/konto/anmelden/google/zurueck", params={"code": "abc", "state": q["state"]}, follow_redirects=False)
    assert r.headers["location"] == "/#konto=angemeldet"


def test_unbestaetigte_email_wird_nicht_verknuepft(client, providers):
    uid = login_email(client, "anna@example.org")
    client.post("/konto/abmelden", headers=CSRF)
    q = start(client, "google")
    providers["token"] = google_token(q["nonce"], email_verified=False, sub="g-999")
    client.get("/konto/anmelden/google/zurueck", params={"code": "abc", "state": q["state"]}, follow_redirects=False)
    user = client.get("/konto/status").json()["user"]
    assert user["id"] != uid and user["email"] is None


# ------------------------------------------------------------------ E-Mail-Code
def test_email_code_ablauf(client):
    r = client.post("/konto/email/start", json={"email": "Ben@Example.org"}, headers=CSRF)
    assert r.json() == {"ok": True, "gueltig_min": 10}
    to, subject, text = client.mails[-1]
    code = subject.split()[0]
    assert to == "ben@example.org" and len(code) == 6 and code in text
    r = client.post("/konto/email/pruefen", json={"email": "ben@example.org", "code": "000000" if code != "000000" else "111111"}, headers=CSRF)
    assert r.status_code == 400 and r.json()["code"] == "falscher_code" and r.json()["rest"] == 4
    r = client.post("/konto/email/pruefen", json={"email": "ben@example.org", "code": f"{code[:3]} {code[3:]}"}, headers=CSRF)
    assert r.status_code == 200
    assert client.get("/konto/status").json()["user"]["email"] == "ben@example.org"
    # Code ist verbraucht
    r = client.post("/konto/email/pruefen", json={"email": "ben@example.org", "code": code}, headers=CSRF)
    assert r.json()["code"] == "abgelaufen"


def test_email_hoechstens_fuenf_versuche(client):
    client.post("/konto/email/start", json={"email": "c@example.org"}, headers=CSRF)
    code = client.mails[-1][1].split()[0]
    wrong = "123456" if code != "123456" else "654321"
    codes = [client.post("/konto/email/pruefen", json={"email": "c@example.org", "code": wrong}, headers=CSRF).json()["code"]
             for _ in range(5)]
    assert codes == ["falscher_code"] * 4 + ["zu_viele_versuche"]
    r = client.post("/konto/email/pruefen", json={"email": "c@example.org", "code": code}, headers=CSRF)
    assert r.status_code == 400 and r.json()["code"] == "abgelaufen"  # Code wurde verworfen


def test_email_code_laeuft_ab(client):
    from strivon_api import db
    client.post("/konto/email/start", json={"email": "d@example.org"}, headers=CSRF)
    code = client.mails[-1][1].split()[0]
    with db.conn() as c:
        c.execute("UPDATE email_codes SET created_at = now() - interval '11 minutes'")
    r = client.post("/konto/email/pruefen", json={"email": "d@example.org", "code": code}, headers=CSRF)
    assert r.json()["code"] == "abgelaufen"


def test_email_mengenbegrenzung(client):
    for _ in range(3):
        assert client.post("/konto/email/start", json={"email": "e@example.org"}, headers=CSRF).status_code == 200
    r = client.post("/konto/email/start", json={"email": "e@example.org"}, headers=CSRF)
    assert r.status_code == 429 and r.json()["code"] == "rate_limited"
    # Je IP höchstens 10 Codes pro Stunde
    for i in range(7):
        assert client.post("/konto/email/start", json={"email": f"f{i}@example.org"}, headers=CSRF).status_code == 200
    r = client.post("/konto/email/start", json={"email": "g@example.org"}, headers=CSRF)
    assert r.status_code == 429


def test_email_ungueltig_und_versandfehler(client, monkeypatch):
    assert client.post("/konto/email/start", json={"email": "keine-adresse"}, headers=CSRF).json()["code"] == "email"
    from strivon_api import mail

    def boom(*a):
        raise mail.MailError("SMTPAuthenticationError")
    monkeypatch.setattr(mail, "send", boom)
    r = client.post("/konto/email/start", json={"email": "h@example.org"}, headers=CSRF)
    assert r.status_code == 502 and r.json()["code"] == "mail"


# ------------------------------------------------------------------ CSRF
@pytest.mark.parametrize("headers", [{}, {"x-strivon": "1"}, {"x-strivon": "1", "origin": "https://evil.example"},
                                     {"origin": ORIGIN}, {"x-strivon": "1", "origin": f"http://{HOST}"}])
def test_csrf(client, headers):
    r = client.post("/konto/email/start", json={"email": "x@example.org"}, headers=headers)
    assert r.status_code == 403 and r.json()["code"] == "csrf"


def test_csrf_bei_daten_und_abmelden(client):
    login_email(client, "x@example.org")
    assert client.put("/konto/daten/meta/a", json={"id": "a"}).status_code == 403
    assert client.post("/konto/abmelden").status_code == 403
    assert client.request("DELETE", "/konto", json={"bestaetigt": True}).status_code == 403
    assert client.get("/konto/status").json()["user"] is not None


def test_abmelden_ueberall(client, app):
    from fastapi.testclient import TestClient
    login_email(client, "y@example.org")
    other = TestClient(app, base_url=ORIGIN)
    other.cookies = client.cookies
    client.post("/konto/abmelden", json={"ueberall": True}, headers=CSRF)
    assert client.get("/konto/status").json()["user"] is None
    assert other.get("/konto/status").json()["user"] is None


def test_sitzung_abgelaufen(client):
    from strivon_api import db
    login_email(client, "z@example.org")
    with db.conn() as c:
        c.execute("UPDATE sessions SET expires_at = now() - interval '1 minute'")
    assert client.get("/konto/status").json()["user"] is None
    r = client.get("/konto/daten/meta")
    assert r.status_code == 401 and r.json()["code"] == "session_expired"
