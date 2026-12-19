"""Öffentliche Konten: Registrierung, Bestätigung, Zurücksetzen, Löschung, Export, Rollen-Matrix,
Mandantentrennung (eigene Daten je Konto) – siehe docs/KONTEN.md."""
from __future__ import annotations

import re
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from mi.db import session_scope
from mi.models import AuditEvent, Portfolio, User, UserSession, Watchlist, utcnow
from mi.models_platform import AccountToken
from mi.platform import mail
from mi.platform.security import CSRF_COOKIE, CSRF_HEADER, SESSION_COOKIE, create_session
from mi.testing import make_user

PW = "Sehr-Sicheres-Passwort-1"


@pytest.fixture(autouse=True)
def _outbox():
    mail.OUTBOX.clear()
    yield
    mail.OUTBOX.clear()


def _client_for(user_id: int) -> TestClient:
    from mi_api.main import create_app

    with session_scope() as s:
        token, sess = create_session(s, s.get(User, user_id), "127.0.0.1", "pytest", mfa_passed=True)
        csrf = sess.csrf_token
    c = TestClient(create_app())
    c.cookies.set(SESSION_COOKIE, token)
    c.cookies.set(CSRF_COOKIE, csrf)
    c.headers[CSRF_HEADER] = csrf
    return c


def _new_user(username: str = "anna", verified: bool = True) -> int:
    with session_scope() as s:
        return make_user(s, username, verified=verified).id


def _link_token(kind: str) -> str:
    text = mail.OUTBOX[-1]["text"]
    path = "email-bestaetigen" if kind == "verify" else "passwort-zuruecksetzen"
    m = re.search(rf"/{path}\?token=([A-Za-z0-9_\-]+)", text)
    assert m, text
    return m.group(1)


def _register(anon, reset: bool = True, **kw):
    if reset:  # Ratenbegrenzung je IP (Test läuft immer von derselben Adresse)
        from mi_api.deps import limiter

        limiter.reset()
    body = {"username": "anna", "email": "Anna@Example.org", "password": PW, "accept_terms": True,
            "accept_privacy": True}
    body.update(kw)
    return anon.post("/v1/auth/register", json=body)


# --------------------------------------------------------------------------- Registrierung
def test_register_verify_login_and_save(anon, owner):
    info = anon.get("/v1/auth/registration").json()
    assert info["open"] is True and info["terms_version"]
    r = _register(anon)
    assert r.status_code == 202, r.text
    with session_scope() as s:
        u = s.query(User).filter_by(username="anna").one()
        assert u.role == "user" and u.email == "anna@example.org" and u.email_verified_at is None
        assert u.terms_version and u.privacy_version and u.consented_at is not None
        tok = s.query(AccountToken).filter_by(user_id=u.id, kind="verify").one()
        assert len(tok.token_hash) == 64 and tok.expires_at - tok.created_at == timedelta(hours=24)
        assert s.query(AuditEvent).filter_by(action="register", user_id=u.id).count() == 1
    raw = _link_token("verify")
    assert raw not in tok.token_hash  # nur Hash gespeichert
    # Anmeldung mit E-Mail (Groß-/Kleinschreibung egal), Speichern vor Bestätigung gesperrt
    r = anon.post("/v1/auth/login", json={"username": "ANNA@example.org", "password": PW})
    assert r.status_code == 200 and r.json()["user"]["email_verified"] is False
    assert r.json()["user"]["role"] == "user"
    anon.headers[CSRF_HEADER] = r.json()["csrf_token"]
    assert anon.get("/v1/watchlists").status_code == 200
    r = anon.post("/v1/watchlists", json={"name": "Meine"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "email_unbestaetigt"
    # Bestätigen → Speichern erlaubt; Link nur einmal gültig
    assert anon.post("/v1/auth/verify-email", json={"token": raw}).status_code == 200
    assert anon.post("/v1/auth/verify-email", json={"token": raw}).status_code == 400
    assert anon.post("/v1/watchlists", json={"name": "Meine"}).status_code == 201


def test_register_validation_honeypot_and_no_enumeration(anon, owner):
    assert _register(anon, accept_terms=False).status_code == 422
    r = _register(anon, password="kurz")
    assert r.status_code == 422 and "password" in r.json()["error"]["details"]
    assert _register(anon, username="admin").status_code == 422
    assert _register(anon, email="kein-email").status_code == 422
    # Honeypot: gleiche Antwort, nichts angelegt
    from mi_api.deps import limiter

    limiter.reset()
    r = _register(anon, website="http://spam.example")
    assert r.status_code == 202
    with session_scope() as s:
        assert s.query(User).filter_by(username="anna").count() == 0
    limiter.reset()
    first = _register(anon)
    limiter.reset()
    # Gleiche E-Mail, anderer Name: identische Antwort, kein zweites Konto, Hinweis an die Adresse
    second = _register(anon, username="anna2", email="anna@example.org")
    assert first.status_code == second.status_code == 202
    assert first.json() == second.json()
    with session_scope() as s:
        assert s.query(User).filter(User.email == "anna@example.org").count() == 1
        assert s.query(User).filter_by(username="anna2").count() == 0
    assert "Registrierungsversuch" in mail.OUTBOX[-1]["subject"]
    limiter.reset()
    assert _register(anon, email="b@example.org").status_code == 409  # Benutzername vergeben


def test_register_rate_limited(anon, owner):
    codes = [_register(anon, reset=False, username=f"user{i}", email=f"u{i}@example.org").status_code
             for i in range(4)]
    assert codes[:2] == [202, 202] and 429 in codes


def test_registration_closed_by_switch_and_without_mail(anon, owner, monkeypatch):
    monkeypatch.setenv("REGISTRATION_OPEN", "false")
    assert anon.get("/v1/auth/registration").json()["open"] is False
    r = _register(anon)
    assert r.status_code == 403 and r.json()["error"]["code"] == "registrierung_geschlossen"
    monkeypatch.setenv("REGISTRATION_OPEN", "true")
    monkeypatch.setenv("APP_ENV", "production")  # ohne SMTP und nicht im Entwicklungsmodus
    info = anon.get("/v1/auth/registration").json()
    assert info["open"] is False and "E-Mail-Versand" in info["reason"]
    assert anon.get("/v1/auth/session").json()["app"]["registration_open"] is False


# --------------------------------------------------------------------------- Passwort zurücksetzen
def test_forgot_and_reset_password(anon, owner):
    uid = _new_user("berta")
    other = _client_for(uid)
    assert other.get("/v1/me").status_code == 200
    unknown = anon.post("/v1/auth/password/forgot", json={"login": "niemand@example.org"})
    known = anon.post("/v1/auth/password/forgot", json={"login": "berta@example.org"})
    assert unknown.status_code == known.status_code == 202 and unknown.json() == known.json()
    raw = _link_token("reset")
    with session_scope() as s:
        tok = s.query(AccountToken).filter_by(user_id=uid, kind="reset").one()
        assert tok.expires_at - tok.created_at == timedelta(hours=1)
    weak = anon.post("/v1/auth/password/reset", json={"token": raw, "new_password": "kurz"})
    assert weak.status_code == 422  # Token bleibt für einen zweiten Versuch gültig
    new_pw = "Neues-Sicheres-Passwort-2"
    assert anon.post("/v1/auth/password/reset", json={"token": raw, "new_password": new_pw}).status_code == 200
    assert anon.post("/v1/auth/password/reset", json={"token": raw, "new_password": new_pw}).status_code == 400
    assert other.get("/v1/me").status_code == 401  # alle Sitzungen widerrufen
    assert anon.post("/v1/auth/login", json={"username": "berta", "password": PW}).status_code == 401
    assert anon.post("/v1/auth/login", json={"username": "berta", "password": new_pw}).status_code == 200


def test_reset_token_expires(anon, owner):
    uid = _new_user("carla")
    anon.post("/v1/auth/password/forgot", json={"login": "carla"})
    raw = _link_token("reset")
    with session_scope() as s:
        tok = s.query(AccountToken).filter_by(user_id=uid, kind="reset").one()
        tok.expires_at = utcnow() - timedelta(seconds=1)
    r = anon.post("/v1/auth/password/reset", json={"token": raw, "new_password": "Neues-Sicheres-Passwort-2"})
    assert r.status_code == 400


def test_email_change_needs_confirmation(anon, owner):
    uid = _new_user("dora")
    c = _client_for(uid)
    r = c.put("/v1/me", json={"email": "Neu@Example.org"})
    assert r.status_code == 200 and r.json()["pending_email"] is True
    assert r.json()["email"] == "dora@example.org"  # erst nach Bestätigung übernommen
    raw = _link_token("verify")
    assert mail.OUTBOX[-1]["to"] == "neu@example.org"
    assert anon.post("/v1/auth/verify-email", json={"token": raw}).status_code == 200
    assert c.get("/v1/me").json()["email"] == "neu@example.org"


# --------------------------------------------------------------------------- Löschen / Export
def test_user_export_and_account_deletion(anon, owner):
    uid = _new_user("emil")
    c = _client_for(uid)
    assert c.post("/v1/watchlists", json={"name": "Liste"}).status_code == 201
    anon.post("/v1/auth/password/forgot", json={"login": "emil"})  # erzeugt Token-Zeile
    data = c.get("/v1/me/export", params={"format": "json"}).json()
    assert data["settings"] == {}  # globale Einstellungen nur im Export des Betreibers
    assert "account_tokens" not in data["tables"] and "watchlists" in data["tables"]
    assert data["profile"]["email"] == "emil@example.org"
    r = c.post("/v1/me/delete", json={"password": PW, "confirm": "LÖSCHEN", "scope": "konto"})
    assert r.status_code == 200
    with session_scope() as s:
        assert s.get(User, uid) is None
        assert s.query(Watchlist).filter_by(user_id=uid).count() == 0
        assert s.query(AccountToken).filter_by(user_id=uid).count() == 0
        assert s.query(UserSession).filter_by(user_id=uid).count() == 0
    assert c.get("/v1/me").status_code == 401


# --------------------------------------------------------------------------- Rollen-Matrix
OWNER_ONLY = [
    ("GET", "/v1/ideas"), ("GET", "/v1/rankings"), ("GET", "/v1/analyses"), ("GET", "/v1/assistant/threads"),
    ("GET", "/v1/reports"), ("GET", "/v1/strategies"), ("GET", "/v1/data/sources"), ("GET", "/v1/settings"),
    ("GET", "/v1/system/metrics"), ("GET", "/v1/system/workers"), ("GET", "/v1/alerts/settings"),
    ("GET", "/v1/news/clusters"), ("GET", "/v1/trends"), ("PUT", "/v1/portfolio/tax/rules"),
]
PERSONAL = [("GET", "/v1/watchlists"), ("GET", "/v1/portfolio"), ("GET", "/v1/alerts"),
            ("GET", "/v1/screener/saved"), ("GET", "/v1/analytics/dcf/models"), ("GET", "/v1/me")]


def test_role_matrix(anon, client, owner):
    user = _client_for(_new_user("fritz"))
    for method, path in OWNER_ONLY:
        body = [] if method == "PUT" else None
        r = user.request(method, path, json=body)
        assert r.status_code == 403, (path, r.status_code)
        assert anon.request(method, path, json=body).status_code == 401, path
    for method, path in PERSONAL:
        assert anon.request(method, path).status_code == 401, path
        assert user.request(method, path).status_code == 200, path
    for method, path in OWNER_ONLY:
        if method == "GET":
            assert client.request(method, path).status_code not in (401, 403), path


def test_two_factor_required_only_for_privileged(anon, client, owner, monkeypatch):
    monkeypatch.setenv("REQUIRE_2FA", "true")
    user = _client_for(_new_user("gerd"))
    assert user.get("/v1/watchlists").status_code == 200
    r = client.get("/v1/watchlists")
    assert r.status_code == 403 and r.json()["error"]["code"] == "zweiter_faktor_einrichten"


def test_user_cannot_use_owner_alert_kinds_or_ai(anon, owner):
    from mi.testing import make_instrument

    with session_scope() as s:
        iid = make_instrument(s, "SAP.DE").id
    user = _client_for(_new_user("hanna"))
    kinds = user.get("/v1/alerts/rules/meta").json()["kinds"]
    assert "score_change" not in kinds and "news" not in kinds and "price_cross" in kinds
    r = user.post("/v1/alerts", json={"kind": "score_change", "instrument_id": iid})
    assert r.status_code == 403
    assert user.post("/v1/alerts", json={"kind": "price_cross", "instrument_id": iid, "threshold": 1}).status_code == 201
    r = user.post("/v1/screener/parse", json={"query": "KGV unter 15", "use_ai": True})
    assert r.status_code == 403


# --------------------------------------------------------------------------- Mandantentrennung
def test_tenant_isolation(owner):
    from mi.testing import make_instrument

    with session_scope() as s:
        iid = make_instrument(s, "SAP.DE").id
    a = _client_for(_new_user("ida"))
    b = _client_for(_new_user("jan"))
    wl = a.post("/v1/watchlists", json={"name": "A"}).json()["id"]
    pf = a.post("/v1/portfolio", json={"name": "Depot A", "base_currency": "EUR"}).json()["id"]
    rule = a.post("/v1/alerts", json={"kind": "price_cross", "instrument_id": iid, "threshold": 1}).json()["id"]
    sc = a.post("/v1/screener/saved", json={"name": "S", "definition": {"filters": []}}).json()["id"]
    for path in (f"/v1/watchlists/{wl}", f"/v1/portfolio/{pf}", f"/v1/alerts/rules/{rule}",
                 f"/v1/screener/saved/{sc}"):
        assert a.get(path).status_code == 200, path
        assert b.get(path).status_code == 404, path
        assert b.delete(path).status_code in (404, 422), path  # nie 2xx für fremde Daten
    assert b.get("/v1/watchlists").json()["items"] == []
    with session_scope() as s:
        assert s.query(Portfolio).count() == 1 and s.query(Watchlist).count() == 1


def test_system_alerts_only_for_privileged(client, owner):
    from mi.alerts.notify import raise_alert

    with session_scope() as s:
        raise_alert(s, category="daten", kind="x", title="Systemhinweis", message="m", dedupe_key="sys:1")
    user = _client_for(_new_user("karl"))
    assert user.get("/v1/alerts").json()["items"] == []
    assert any(a["title"] == "Systemhinweis" for a in client.get("/v1/alerts").json()["items"])
