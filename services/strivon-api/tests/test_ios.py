"""iOS-App: Bearer-Sitzung, CORS/CSRF für capacitor://localhost, Anmeldung aus der App, APNs, Käufe über Apple
(StoreKit 2, mit eigener Test-CA statt Apple Root CA – G3) und Health-Import mit normaler Sitzung."""
import base64
import datetime as dt
import hashlib
import json
import time
import urllib.parse
import uuid

import jwt
import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from cryptography.x509.oid import NameOID

from conftest import CSRF, ORIGIN, login_email
from test_push import KREATIN, PLAN, _premium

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
    assert r.headers["access-control-allow-methods"] == "GET, POST, PUT, DELETE"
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
    assert st["ios"] == {"bundle_id": "de.strivon.app", "apple_anmeldung": True, "iap": True}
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
    # Erinnerung (Nahrungsergänzung, Premium) geht ebenfalls ans iPhone
    _premium("app@example.org")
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


# ------------------------------------------------------------------ Käufe über Apple (Test-CA statt Apple Root CA – G3)
def _name(cn):
    return x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, cn)])


def _cert(subject, issuer, pub, signer, *, ca, oid=None, days=(-30, 365)):
    now = dt.datetime.now(dt.UTC)
    b = (x509.CertificateBuilder().subject_name(_name(subject)).issuer_name(_name(issuer)).public_key(pub)
         .serial_number(x509.random_serial_number()).not_valid_before(now + dt.timedelta(days=days[0]))
         .not_valid_after(now + dt.timedelta(days=days[1]))
         .add_extension(x509.BasicConstraints(ca=ca, path_length=None), critical=True))
    if oid:
        b = b.add_extension(x509.UnrecognizedExtension(x509.ObjectIdentifier(oid), b"\x05\x00"), critical=False)
    return b.sign(signer, hashes.SHA256())


def make_ca(name="Test Root CA", leaf_oid="1.2.840.113635.100.6.11.1", inter_oid="1.2.840.113635.100.6.2.1"):
    rk, ik, lk = (ec.generate_private_key(ec.SECP256R1()) for _ in range(3))
    root = _cert(name, name, rk.public_key(), rk, ca=True)
    inter = _cert("Test WWDR", name, ik.public_key(), rk, ca=True, oid=inter_oid)
    leaf = _cert("Test App Store", "Test WWDR", lk.public_key(), ik, ca=False, oid=leaf_oid)
    x5c = [base64.b64encode(c.public_bytes(serialization.Encoding.DER)).decode() for c in (leaf, inter, root)]
    return {"root": root, "key": lk, "x5c": x5c}


CA = make_ca()


def sign(payload, ca=CA):
    return jwt.encode({"signedDate": int(time.time() * 1000), **payload}, ca["key"], algorithm="ES256",
                      headers={"x5c": ca["x5c"]})


def ms(days=0.0):
    return int((time.time() + days * 86400) * 1000)


def tx(user_token, tid="1000", otid="1000", product="strivon_premium_monat", env="Sandbox", **over):
    t = {"transactionId": tid, "originalTransactionId": otid, "bundleId": "de.strivon.app", "productId": product,
         "purchaseDate": ms(-1), "expiresDate": ms(29), "type": "Auto-Renewable Subscription", "environment": env,
         "appAccountToken": user_token, "inAppOwnershipType": "PURCHASED"}
    t.update(over)
    return {k: v for k, v in t.items() if v is not None}


def note(typ, transaction, renewal=None, ca=CA):
    data = {"bundleId": "de.strivon.app", "environment": transaction.get("environment", "Sandbox"),
            "signedTransactionInfo": sign(transaction, ca)}
    if renewal is not None:
        data["signedRenewalInfo"] = sign(renewal, ca)
    return {"signedPayload": sign({"notificationType": typ, "notificationUUID": str(uuid.uuid4()), "data": data,
                                   "version": "2.0"}, ca)}


@pytest.fixture()
def test_ca(monkeypatch):
    from strivon_api import appstore
    monkeypatch.setattr(appstore, "ROOTS", [CA["root"]])
    return CA


def kaufen(client, jws, headers=CSRF):
    return client.post("/konto/abo/apple", json={"jws": jws}, headers=headers)


def test_apple_root_ist_gepinnt():
    from strivon_api import appstore
    root = appstore._load_roots()[0]
    assert root.subject.rfc4514_string() == "C=US,O=Apple Inc.,OU=Apple Certification Authority,CN=Apple Root CA - G3"
    assert hashlib.sha256(root.public_bytes(serialization.Encoding.DER)).hexdigest() == appstore.ROOT_SHA256


def test_apple_abo_kauf_verlaengerung_widerruf(client, test_ca):
    uid = login_email(client, "kauf@example.org")
    a = client.get("/konto/abo").json()["abo"]
    assert a["premium"] is False
    assert a["apple"]["aktiv"] is True and a["apple"]["produkte"] == ["strivon_premium_monat", "strivon_premium_jahr",
                                                                       "strivon_premium_lifetime"]
    tok = a["apple"]["app_account_token"]
    assert tok == str(uuid.uuid5(uuid.UUID("6f1c2d4e-6a59-5b8e-9c1a-5354524956ce"), uid))
    assert client.get("/konto/status").json()["abo"]["apple"]["app_account_token"] == tok
    first = sign(tx(tok))
    r = kaufen(client, first)
    assert r.status_code == 200, r.text
    abo = r.json()["abo"]
    assert abo["premium"] and abo["quelle"] == "apple" and abo["plan"] == "monat" and not abo["lifetime"]
    assert abo["apple"]["premium"] and abo["apple"]["laeuft"]
    bis1 = abo["bis"]
    # Verlängerung (Benachrichtigung von Apple)
    renew = tx(tok, tid="1001", purchaseDate=ms(0), expiresDate=ms(60))
    r = client.post("/konto/abo/apple/benachrichtigung", json=note("DID_RENEW", renew, {"autoRenewStatus": 1,
                                                                                       "originalTransactionId": "1000"}))
    assert r.json() == {"ok": True, "ergebnis": "did_renew"}
    abo = client.get("/konto/abo").json()["abo"]
    assert abo["bis"] > bis1
    # automatische Verlängerung abgeschaltet → kündigt zum Ende
    client.post("/konto/abo/apple/benachrichtigung", json=note("DID_CHANGE_RENEWAL_STATUS", renew, {"autoRenewStatus": 0}))
    abo = client.get("/konto/abo").json()["abo"]
    assert abo["premium"] and abo["apple"]["laeuft"] is False and abo["apple"]["kuendigt_zum"] == abo["bis"]
    # Erstattung → Premium weg; erneut geschickte (ältere oder gleiche) Transaktionen holen es nicht zurück
    r = client.post("/konto/abo/apple/benachrichtigung", json=note("REFUND", {**renew, "revocationDate": ms(0),
                                                                              "revocationReason": 0}))
    assert r.json()["ergebnis"] == "refund"
    assert client.get("/konto/abo").json()["abo"]["premium"] is False
    assert kaufen(client, first).json()["abo"]["premium"] is False
    assert kaufen(client, sign(renew)).json()["abo"]["premium"] is False
    client.post("/konto/abo/apple/benachrichtigung", json=note("REFUND_REVERSED", renew))
    assert client.get("/konto/abo").json()["abo"]["premium"] is True
    # Ablauf
    client.post("/konto/abo/apple/benachrichtigung",
                json=note("EXPIRED", tx(tok, tid="1002", purchaseDate=ms(0.5), expiresDate=ms(-0.1)), {"autoRenewStatus": 0}))
    assert client.get("/konto/abo").json()["abo"]["premium"] is False
    export = client.get("/konto/export").json()
    assert json.dumps(export).count("strivon_premium_monat") >= 1


def test_apple_lifetime_und_sandbox_grenze(client, test_ca):
    login_email(client, "life@example.org")
    tok = client.get("/konto/abo").json()["abo"]["apple"]["app_account_token"]
    life = dict(product="strivon_premium_lifetime", expiresDate=None, type="Non-Consumable")
    abo = kaufen(client, sign(tx(tok, tid="2000", otid="2000", **life))).json()["abo"]
    assert abo["premium"] and abo["plan"] == "lifetime" and abo["bis"]  # Sandbox: höchstens 7 Tage
    bis = dt.datetime.fromisoformat(abo["bis"].replace("Z", "+00:00"))
    assert dt.timedelta(days=5) < bis - dt.datetime.now(dt.UTC) < dt.timedelta(days=7)
    abo = kaufen(client, sign(tx(tok, tid="3000", otid="3000", env="Production", **life))).json()["abo"]
    assert abo["premium"] and abo["lifetime"] and abo["bis"] is None
    client.post("/konto/abo/apple/benachrichtigung",
                json=note("REVOKE", tx(tok, tid="3000", otid="3000", env="Production", revocationDate=ms(0), **life)))
    abo = client.get("/konto/abo").json()["abo"]
    assert not abo["lifetime"]  # Sandbox-Kauf gilt noch, Lifetime aus Produktion widerrufen


def test_apple_kauf_pruefungen(client, test_ca, settings_patch, monkeypatch):
    from strivon_api import appstore
    login_email(client, "pruef@example.org")
    tok = client.get("/konto/abo").json()["abo"]["apple"]["app_account_token"]
    r = kaufen(client, sign(tx(tok, bundleId="de.andere.app")))
    assert r.status_code == 400 and r.json()["code"] == "apple_app"
    r = kaufen(client, sign(tx(tok, product="strivon_premium_woche")))
    assert r.json()["code"] == "apple_produkt"
    # fremde Kette (nicht von der gepinnten Wurzel)
    r = kaufen(client, sign(tx(tok), make_ca("Boese Root")))
    assert r.status_code == 400 and r.json()["code"] == "apple_signatur"
    # Zertifikate ohne Apples Kennungen (Kette selbst wäre vertrauenswürdig)
    ohne_blatt, ohne_zwischen = make_ca("Ohne Blatt-OID", leaf_oid=None), make_ca("Ohne WWDR-OID", inter_oid=None)
    monkeypatch.setattr(appstore, "ROOTS", [CA["root"], ohne_blatt["root"], ohne_zwischen["root"]])
    for ca in (ohne_blatt, ohne_zwischen):
        r = kaufen(client, sign(tx(tok), ca))
        assert r.status_code == 400 and r.json()["code"] == "apple_signatur"
    # Zwischenzertifikat einer fremden Wurzel, Wurzel im x5c gefälscht (gepinnte Wurzel angehängt)
    boese = make_ca("Boese Root 2")
    fake = {**boese, "x5c": boese["x5c"][:2] + [CA["x5c"][2]]}
    assert kaufen(client, sign(tx(tok), fake)).json()["code"] == "apple_signatur"
    # abgelaufenes Blattzertifikat
    lk = ec.generate_private_key(ec.SECP256R1())
    ik = ec.generate_private_key(ec.SECP256R1())
    rk = ec.generate_private_key(ec.SECP256R1())
    root = _cert("Alt Root", "Alt Root", rk.public_key(), rk, ca=True, days=(-900, 900))
    inter = _cert("Test WWDR", "Alt Root", ik.public_key(), rk, ca=True, oid="1.2.840.113635.100.6.2.1", days=(-900, 900))
    leaf = _cert("Test App Store", "Test WWDR", lk.public_key(), ik, ca=False, oid="1.2.840.113635.100.6.11.1",
                 days=(-800, -400))
    alt = {"root": root, "key": lk, "x5c": [base64.b64encode(c.public_bytes(serialization.Encoding.DER)).decode()
                                            for c in (leaf, inter, root)]}
    monkeypatch.setattr(appstore, "ROOTS", [CA["root"], root])
    assert kaufen(client, sign(tx(tok), alt)).json()["code"] == "apple_signatur"
    # Inhalt nachträglich verändert
    h, p, s = sign(tx(tok)).split(".")
    fake = base64.urlsafe_b64encode(json.dumps(tx(tok, product="strivon_premium_lifetime")).encode()).decode().rstrip("=")
    assert kaufen(client, f"{h}.{fake}.{s}").json()["code"] == "apple_signatur"
    # x5c ohne Root, aber Zwischenzertifikat von der gepinnten Wurzel: erlaubt; anderes Verfahren: nicht
    two = jwt.encode(tx(tok), CA["key"], algorithm="ES256", headers={"x5c": CA["x5c"][:2]})
    assert kaufen(client, two).status_code == 200
    rs = jwt.encode(tx(tok), "geheim-geheim-geheim-geheim-geheim", algorithm="HS256", headers={"x5c": CA["x5c"]})
    assert kaufen(client, rs).json()["code"] == "apple_signatur"
    # Umgebung eingeschränkt
    settings_patch(apple_iap_umgebung="Production")
    assert kaufen(client, sign(tx(tok, tid="9", otid="9"))).json()["code"] == "apple_umgebung"
    settings_patch(apple_iap_umgebung="aus")
    r = kaufen(client, sign(tx(tok)))
    assert r.status_code == 503 and r.json()["code"] == "apple_aus"
    assert client.get("/konto/abo").json()["abo"]["apple"]["aktiv"] is False
    # ohne Anmeldung
    client.cookies.clear()
    assert kaufen(client, sign(tx(tok))).status_code == 401


def test_apple_kauf_gehoert_zum_konto(client, test_ca):
    login_email(client, "erst@example.org")
    tok_a = client.get("/konto/abo").json()["abo"]["apple"]["app_account_token"]
    assert kaufen(client, sign(tx(tok_a, tid="5", otid="5"))).status_code == 200
    client.cookies.clear()
    login_email(client, "zweit@example.org")
    r = kaufen(client, sign(tx(tok_a, tid="5", otid="5")))
    assert r.status_code == 409 and r.json()["code"] == "apple_fremdes_konto"
    r = kaufen(client, sign(tx(None, tid="5", otid="5")))  # ohne appAccountToken: schon mit Konto A verknüpft
    assert r.status_code == 409
    tok_b = client.get("/konto/abo").json()["abo"]["apple"]["app_account_token"]
    assert tok_b != tok_a
    # Kauf aus der App mit Bearer-Sitzung (ohne Cookie/CSRF)
    client.cookies.clear()
    raw = register_app(client, "drei@example.org")
    tok_c = client.get("/konto/abo", headers=bearer(raw)).json()["abo"]["apple"]["app_account_token"]
    r = kaufen(client, sign(tx(tok_c, tid="6", otid="6")), headers=bearer(raw))
    assert r.status_code == 200 and r.json()["abo"]["premium"]


def test_apple_benachrichtigungen(client, test_ca):
    r = client.post("/konto/abo/apple/benachrichtigung", json={"signedPayload": sign({"notificationType": "TEST"})})
    assert r.json() == {"ok": True, "ergebnis": "test"}
    r = client.post("/konto/abo/apple/benachrichtigung",
                    json=note("SUBSCRIBED", tx(str(uuid.uuid4()), tid="77", otid="77")))
    assert r.json()["ergebnis"] == "unbekannt"
    r = client.post("/konto/abo/apple/benachrichtigung",
                    json={"signedPayload": sign({"notificationType": "TEST"}, make_ca("Boese Root"))})
    assert r.status_code == 400 and r.json()["code"] == "apple_signatur"
    assert client.post("/konto/abo/apple/benachrichtigung", json={}).status_code == 400
    # Kauf in der App noch nicht gemeldet, Apple meldet ihn zuerst: Zuordnung über appAccountToken
    uid = login_email(client, "zuerst@example.org")
    tok = client.get("/konto/abo").json()["abo"]["apple"]["app_account_token"]
    client.cookies.clear()
    r = client.post("/konto/abo/apple/benachrichtigung", json=note("SUBSCRIBED", tx(tok, tid="88", otid="88"),
                                                                   {"autoRenewStatus": 1}))
    assert r.json()["ergebnis"] == "subscribed"
    from strivon_api import billing, db
    with db.conn() as c:
        assert billing.state(c, uid)["premium"] is True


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
