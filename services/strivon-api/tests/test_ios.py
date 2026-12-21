"""iOS-App: Bearer-Sitzung, CORS/CSRF für capacitor://localhost, Anmeldung aus der App, APNs und Health-Import mit
normaler Sitzung."""
import datetime as dt
import hashlib
import json
import time
import urllib.parse

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa

from conftest import CSRF, ORIGIN, login_email
from test_push import KREATIN, PLAN

APP = "capacitor://localhost"
NATIVE = {"x-strivon": "1", "origin": APP}
PW = "sicheres-passwort-2026"


def bearer(raw: str, **extra) -> dict:
    return {"authorization": f"Bearer {raw}", **extra}


def register_app(client, email="app@example.org") -> str:
    r = client.post("/konto/registrieren", json={"email": email, "passwort": PW}, headers=NATIVE)
    assert r.status_code == 200, r.text
    assert "set-cookie" not in r.headers
    return r.json()["sitzung"]


# ------------------------------------------------------------------ Sitzung, CORS, CSRF
def test_bearer_sitzung_wie_cookie(client):
    raw = register_app(client)
    assert not client.cookies  # die App bekommt keinen Cookie
    st = client.get("/konto/status", headers=bearer(raw)).json()
    assert st["user"]["email"] == "app@example.org"
    # Bearer ohne Cookie: kein CSRF nötig (auch ohne X-Strivon/Origin)
    doc = {"id": "x", "value": 1, "updated_at": "2026-12-01T10:00:00.000Z"}
    assert client.put("/konto/daten/meta/x", json=doc, headers=bearer(raw)).status_code == 200
    assert client.get("/konto/status", headers=bearer("falsch")).json()["user"] is None
    assert client.get("/konto/status", headers=bearer("stv_" + "a" * 43)).json()["user"] is None  # Health-Schlüssel
    r = client.post("/konto/abmelden", json={}, headers=bearer(raw))
    assert r.status_code == 200
    assert client.get("/konto/status", headers=bearer(raw)).json()["user"] is None


def test_login_aus_der_app_liefert_sitzung(client):
    register_app(client, "b@example.org")
    r = client.post("/konto/passwort/anmelden", json={"email": "b@example.org", "passwort": PW}, headers=NATIVE)
    assert r.status_code == 200 and r.json()["sitzung"] and "set-cookie" not in r.headers
    # X-Strivon-Client: ios… zählt auch als App (z. B. bei Origin der eigenen Seite)
    r = client.post("/konto/passwort/anmelden", json={"email": "b@example.org", "passwort": PW},
                    headers={**CSRF, "x-strivon-client": "ios/1.0"})
    assert r.json()["sitzung"] and "set-cookie" not in r.headers
    # Web: Cookie wie bisher, keine Sitzung im JSON
    r = client.post("/konto/passwort/anmelden", json={"email": "b@example.org", "passwort": PW}, headers=CSRF)
    assert "sitzung" not in r.json() and "__Host-strivon-sitzung=" in r.headers["set-cookie"]
    # E-Mail-Code aus der App
    client.cookies.clear()
    assert client.post("/konto/email/start", json={"email": "c@example.org"}, headers=NATIVE).status_code == 200
    code = client.mails[-1][1].split()[0]
    r = client.post("/konto/email/pruefen", json={"email": "c@example.org", "code": code}, headers=NATIVE)
    raw = r.json()["sitzung"]
    assert client.get("/konto/status", headers=bearer(raw)).json()["user"]["email"] == "c@example.org"


def test_cors_vorabpruefung(client):
    r = client.options("/konto/daten/meta/x", headers={"origin": APP, "access-control-request-method": "PUT",
                                                       "access-control-request-headers": "authorization, content-type"})
    assert r.status_code == 204
    assert r.headers["access-control-allow-origin"] == APP and "Origin" in r.headers["vary"]
    assert r.headers["access-control-allow-methods"] == "GET, POST, PUT, PATCH, DELETE"
    assert r.headers["access-control-allow-headers"] == "authorization, content-type, x-strivon, x-strivon-client"
    assert "access-control-allow-credentials" not in r.headers
    assert r.headers["cross-origin-resource-policy"] == "cross-origin"
    # Vorabprüfung wird vor der Host-Prüfung beantwortet
    r = client.options("/konto/status", headers={"origin": APP, "access-control-request-method": "GET", "host": "x.test"})
    assert r.status_code == 204
    # andere Herkunft: kein CORS
    r = client.options("/konto/status", headers={"origin": "https://boese.example", "access-control-request-method": "GET"})
    assert "access-control-allow-origin" not in r.headers
    r = client.get("/konto/status", headers={"origin": APP})
    assert r.headers["access-control-allow-origin"] == APP and r.headers["cross-origin-resource-policy"] == "cross-origin"
    r = client.get("/konto/status", headers={"origin": ORIGIN})
    assert "access-control-allow-origin" not in r.headers and r.headers["cross-origin-resource-policy"] == "same-origin"


def test_csrf_fuer_die_app(client):
    ok = client.post("/konto/email/start", json={"email": "d@example.org"}, headers=NATIVE)
    assert ok.status_code == 200
    for h in ({"x-strivon": "1", "origin": "capacitor://boese"}, {"origin": APP}, {"x-strivon": "1", "origin": "ionic://x"}):
        r = client.post("/konto/email/start", json={"email": "d@example.org"}, headers=h)
        assert r.status_code == 403 and r.json()["code"] == "csrf", h
    assert client.post("/konto/email/start", json={"email": "d2@example.org"},
                       headers={"x-strivon": "1", "origin": "ionic://localhost"}).status_code == 200


def test_status_fuer_die_app(client):
    st = client.get("/konto/status").json()
    assert st["ios"] == {"bundle_id": "de.strivon.app", "apple_anmeldung": True}
    assert "abo" not in st and "bezahlung" not in st
    assert st["push"]["apns"] is False


# ------------------------------------------------------------------ Anmeldung aus der App (Einmal-Code, Apple nativ)
GOOGLE_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
APPLE_ID_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


def _jwk(key, kid):
    return {**json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(key.public_key())), "kid": kid, "alg": "RS256", "use": "sig"}


JWKS = {"https://www.googleapis.com/oauth2/v3/certs": {"keys": [_jwk(GOOGLE_KEY, "g1")]},
        "https://appleid.apple.com/auth/keys": {"keys": [_jwk(APPLE_ID_KEY, "a1")]}}


@pytest.fixture()
def providers(monkeypatch):
    from strivon_api import oidc
    oidc._jwks.clear()
    calls = {"token": None}
    monkeypatch.setattr(oidc, "http_post_form", lambda url, data: {"id_token": calls["token"]})
    monkeypatch.setattr(oidc, "http_get_json", lambda url: JWKS[url])
    return calls


def test_einmal_code_fuer_die_app(client, providers):
    r = client.get("/konto/anmelden/google", params={"nativ": 1}, follow_redirects=False)
    assert r.status_code == 302
    q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(r.headers["location"]).query))
    now = int(time.time())
    providers["token"] = jwt.encode({"iss": "https://accounts.google.com", "aud": "google-client.apps.googleusercontent.com",
                                     "sub": "g-app", "email": "g@example.org", "email_verified": True, "nonce": q["nonce"],
                                     "iat": now, "exp": now + 600}, GOOGLE_KEY, algorithm="RS256", headers={"kid": "g1"})
    r = client.get("/konto/anmelden/google/zurueck", params={"code": "abc", "state": q["state"]}, follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"].startswith("strivon://anmeldung?code=")
    assert not any(c.startswith("__Host-strivon-sitzung=") for c in r.headers.get_list("set-cookie"))
    code = urllib.parse.parse_qs(urllib.parse.urlsplit(r.headers["location"]).query)["code"][0]
    client.cookies.clear()
    r = client.post("/konto/anmelden/nativ", json={"code": code}, headers=NATIVE)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ok"] and body["user"]["email"] == "g@example.org" and body["sitzung"]
    assert client.get("/konto/status", headers=bearer(body["sitzung"])).json()["user"]["id"] == body["user"]["id"]
    # nur einmal einlösbar
    r = client.post("/konto/anmelden/nativ", json={"code": code}, headers=NATIVE)
    assert r.status_code == 400 and r.json()["code"] == "code_ungueltig"


def test_einmal_code_laeuft_ab_und_fehler_zurueck_in_die_app(client, providers):
    from strivon_api import crypto, db
    uid = login_email(client, "e@example.org")
    with db.conn() as c:
        c.execute("INSERT INTO native_codes(code_hash, user_id, created_at) VALUES (%s, %s, now() - interval '61 seconds')",
                  (crypto.digest("app-code", "alt-code-123"), uid))
    r = client.post("/konto/anmelden/nativ", json={"code": "alt-code-123"}, headers=NATIVE)
    assert r.status_code == 400 and r.json()["code"] == "code_ungueltig"
    client.get("/konto/anmelden/google", params={"nativ": 1}, follow_redirects=False)
    r = client.get("/konto/anmelden/google/zurueck", params={"error": "access_denied", "state": "x"}, follow_redirects=False)
    assert r.headers["location"].startswith("strivon://anmeldung?fehler=")


def apple_identity(nonce_raw, **over):
    now = int(time.time())
    claims = {"iss": "https://appleid.apple.com", "aud": "de.strivon.app", "sub": "apple-app-1", "email": "f@example.org",
              "email_verified": "true", "nonce": hashlib.sha256(nonce_raw.encode()).hexdigest(), "iat": now,
              "exp": now + 600}
    claims.update(over)
    return jwt.encode(claims, APPLE_ID_KEY, algorithm="RS256", headers={"kid": "a1"})


def test_apple_nativ(client, providers):
    nonce = "zufall-12345678"
    r = client.post("/konto/anmelden/apple/nativ", json={"identity_token": apple_identity(nonce), "nonce": nonce,
                                                         "name": "Fiona  F."}, headers=NATIVE)
    assert r.status_code == 200, r.text
    b = r.json()
    assert b["ok"] and b["neu"] is True and b["sitzung"] and b["user"]["email"] == "f@example.org"
    assert b["user"]["name"] == "Fiona F."
    r = client.post("/konto/anmelden/apple/nativ", json={"identity_token": apple_identity(nonce), "nonce": nonce},
                    headers=NATIVE)
    assert r.json()["neu"] is False and r.json()["user"]["id"] == b["user"]["id"]
    for token, n in ((apple_identity(nonce, aud="de.strivon.web"), nonce),  # Web-Client-ID statt Bundle-ID
                     (apple_identity(nonce), "anderer-nonce-1"),
                     (apple_identity(nonce, nonce=nonce), nonce),  # Rohwert statt SHA-256
                     (apple_identity(nonce, iss="https://boese.example"), nonce),
                     (apple_identity(nonce, exp=int(time.time()) - 3600), nonce)):
        r = client.post("/konto/anmelden/apple/nativ", json={"identity_token": token, "nonce": n}, headers=NATIVE)
        assert r.status_code == 400 and r.json()["code"] == "token"


# ------------------------------------------------------------------ APNs
APNS_KEY = ec.generate_private_key(ec.SECP256R1())
APNS_PEM = APNS_KEY.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                  serialization.NoEncryption()).decode()
TOKEN = "ab" * 32


@pytest.fixture()
def apns_on(settings_patch, monkeypatch):
    from strivon_api import apns
    settings_patch(apns_key_id="KEYAPNS123", apns_team_id="TEAM123456", apns_private_key=APNS_PEM, ki_key="")
    apns.reset_token()
    calls = {"answers": [], "sent": []}

    def post(url, headers, body):
        calls["sent"].append((url, headers, json.loads(body)))
        return calls["answers"].pop(0) if calls["answers"] else (200, {})
    monkeypatch.setattr(apns, "http_post", post)
    yield calls
    apns.reset_token()


def test_apns_aus_ohne_schluessel(client):
    raw = register_app(client)
    r = client.post("/konto/push", json={"apns_token": TOKEN}, headers=bearer(raw))
    assert r.status_code == 503 and r.json()["code"] == "apns_aus"
    assert client.get("/konto/push", headers=bearer(raw)).json()["apns"] is False


def test_apns_registrieren_senden_entfernen(client, apns_on):
    from strivon_api import db, push
    assert client.get("/konto/status").json()["push"]["apns"] is True
    raw = register_app(client)
    assert client.post("/konto/push", json={"apns_token": "xyz"}, headers=bearer(raw)).json()["code"] == "apns_token"
    r = client.post("/konto/push", json={"apns_token": TOKEN.upper(), "sandbox": True, "uhrzeit": "07:30",
                                         "zeitzone": "Europe/Berlin", "aktiv": True, "coach": True}, headers=bearer(raw))
    assert r.json() == {"ok": True, "art": "apns"}
    st = client.get("/konto/push", params={"apns_token": TOKEN}, headers=bearer(raw)).json()
    assert st["apns"] is True and st["geraet"]["art"] == "apns" and st["geraet"]["uhrzeit"] == "07:30"
    put_meta_bearer(client, raw, "plan", PLAN)
    monday = dt.datetime(2026, 12, 21, 6, 31, tzinfo=dt.UTC)  # 07:31 in Berlin
    assert push.run_once(monday) == 1
    url, headers, payload = apns_on["sent"][0]
    assert url == f"https://api.sandbox.push.apple.com/3/device/{TOKEN}"
    assert headers["apns-topic"] == "de.strivon.app" and headers["apns-push-type"] == "alert"
    tok = headers["authorization"].split()[1]
    assert jwt.get_unverified_header(tok)["kid"] == "KEYAPNS123"
    assert jwt.decode(tok, APNS_KEY.public_key(), algorithms=["ES256"])["iss"] == "TEAM123456"
    assert payload["aps"]["alert"]["title"] == "Heute: Oberkörper" and payload["tag"] == "strivon-coach"
    # Erinnerung (Nahrungsergänzung) geht ebenfalls ans iPhone
    put_meta_bearer(client, raw, "supplements", [KREATIN])
    assert push.run_once(dt.datetime(2026, 12, 21, 7, 5, tzinfo=dt.UTC)) == 1  # 08:05 in Berlin
    assert apns_on["sent"][1][2]["aps"]["alert"]["title"] == "Erinnerung: Kreatin"
    assert apns_on["sent"][1][1]["apns-collapse-id"] == "strivon-supp-sp_k"
    # Apple meldet das Gerät als ungültig → entfernt
    apns_on["answers"].append((410, {"reason": "Unregistered"}))
    with db.conn() as c:
        c.execute("UPDATE push_subs SET last_sent = NULL")
    assert push.run_once(monday + dt.timedelta(days=1)) == 1
    assert client.get("/konto/push", headers=bearer(raw)).json()["abos"] == []


def test_apns_abmelden_und_jwt_erneuern(client, apns_on):
    from strivon_api import apns, db
    raw = register_app(client)
    client.post("/konto/push", json={"apns_token": TOKEN}, headers=bearer(raw))
    apns_on["answers"].append((403, {"reason": "ExpiredProviderToken"}))
    assert apns.send(TOKEN, {"title": "t", "body": "b"}).ok
    assert len(apns_on["sent"]) == 2 and apns_on["sent"][0][0].startswith("https://api.push.apple.com/")
    apns_on["answers"].append((400, {"reason": "BadDeviceToken"}))
    assert apns.send(TOKEN, {"title": "t"}).gone
    assert client.request("DELETE", "/konto/push", json={"apns_token": TOKEN}, headers=bearer(raw)).json()["ok"]
    with db.conn() as c:
        assert c.execute("SELECT count(*) AS n FROM push_subs").fetchone()["n"] == 0


def put_meta_bearer(client, raw, key, value):
    r = client.put(f"/konto/daten/meta/{key}", json={"id": key, "value": value, "updated_at": "2026-12-01T10:00:00.000Z"},
                   headers=bearer(raw))
    assert r.status_code == 200, r.text


# ------------------------------------------------------------------ Health-Import mit normaler Sitzung
def test_health_mit_sitzung(client):
    raw = register_app(client, "h@example.org")
    today = dt.date.today()
    r = client.post("/konto/health", json={"schritte": 4321, "quelle": "ios-app"}, headers=bearer(raw))
    assert r.status_code == 200, r.text
    assert r.json()["werte"]["uebernommen"] == ["steps"]
    days = [{"datum": (today - dt.timedelta(days=i)).isoformat(), "schritte": 1000 + i, "schlaf_h": 7} for i in range(3)]
    days.append({"datum": (today - dt.timedelta(days=5)).isoformat()})  # leerer Tag zählt nicht
    r = client.post("/konto/health", json={"tage": days, "quelle": "ios-app"}, headers=bearer(raw))
    assert r.status_code == 200, r.text
    assert len(r.json()["tage"]) == 3
    many = [{"datum": (today - dt.timedelta(days=i)).isoformat(), "schritte": 1} for i in range(15)]
    assert client.post("/konto/health", json={"tage": many}, headers=bearer(raw)).json()["code"] == "tage"
    dup = [{"datum": today.isoformat(), "schritte": 1}, {"datum": today.isoformat(), "schritte": 2}]
    assert client.post("/konto/health", json={"tage": dup}, headers=bearer(raw)).json()["code"] == "tage"
    assert client.post("/konto/health", json={"tage": [{"schritte": 1}]}, headers=bearer(raw)).json()["code"] == "datum"
    # Web-App mit Cookie: mit CSRF erlaubt
    login_email(client, "w@example.org")
    assert client.post("/konto/health", json={"schritte": 10}, headers=CSRF).status_code == 200
    assert client.post("/konto/health", json={"schritte": 10}).status_code == 403
