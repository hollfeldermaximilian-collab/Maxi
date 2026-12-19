import time

import pyotp

from mi.db import session_scope
from mi.models import AuditEvent, User



def test_login_ok_sets_secure_cookies(login, anon):
    r = login()
    assert r.status_code == 200
    body = r.json()
    assert body["authenticated"] is True and body["user"]["username"] == "owner"
    set_cookie = ";".join(r.headers.get_list("set-cookie"))
    assert "mi_session=" in set_cookie and "HttpOnly" in set_cookie and "SameSite=strict" in set_cookie.replace("Strict", "strict")
    assert anon.get("/v1/me").status_code == 200
    s = anon.get("/v1/auth/session").json()
    assert s["authenticated"] and s["app"]["name"]


def test_wrong_password_and_lockout(login):
    for _ in range(4):
        assert login(password="falsch").status_code == 401
    r = login(password="falsch")
    assert r.status_code == 423 and r.json()["error"]["code"] == "gesperrt"
    # Auch das richtige Passwort wird während der Sperre abgelehnt
    assert login().status_code == 423
    with session_scope() as s:
        actions = [a.action for a in s.query(AuditEvent).all()]
    assert actions.count("login.fail") == 5 and "login.locked" in actions


def test_unknown_user_same_error(login):
    r = login(username="niemand")
    assert r.status_code == 401 and r.json()["error"]["code"] == "anmeldung_fehlgeschlagen"


def test_login_rate_limit(login):
    codes = [login(username=f"x{i}", password="falsch").status_code for i in range(11)]
    assert codes[-1] == 429 and codes[:10].count(401) == 10


def test_csrf_required_for_mutations(login, anon):
    login()
    token = anon.headers.pop("X-CSRF-Token")
    r = anon.put("/v1/me/prefs", json={"theme": "light"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "csrf"
    anon.headers["X-CSRF-Token"] = "falsch"
    assert anon.put("/v1/me/prefs", json={"theme": "light"}).status_code == 403
    anon.headers["X-CSRF-Token"] = token
    assert anon.put("/v1/me/prefs", json={"theme": "light"}).status_code == 200


def test_logout_revokes_session(login, anon):
    login()
    assert anon.post("/v1/auth/logout").status_code == 200
    assert anon.get("/v1/me").status_code == 401


def test_totp_flow_with_replay_protection(login, anon, enable_totp):
    login()
    secret, codes = enable_totp(anon)
    assert len(codes) == 10
    anon.post("/v1/auth/logout")
    anon.cookies.clear()
    r = login()
    assert r.status_code == 200 and r.json()["mfa_required"] is True and r.json()["authenticated"] is False
    # Ohne zweiten Faktor kein Zugriff
    assert anon.get("/v1/me").json()["error"]["code"] == "zweiter_faktor"
    # Der bei der Einrichtung verwendete Code ist verbraucht -> nächster Zeitschritt
    next_code = pyotp.TOTP(secret).at(time.time() + 30)
    r = anon.post("/v1/auth/totp", json={"code": next_code})
    assert r.status_code == 200, r.text
    assert r.json()["authenticated"] is True
    anon.headers["X-CSRF-Token"] = r.json()["csrf_token"]  # Sitzung wurde rotiert
    assert anon.get("/v1/me").status_code == 200
    # Replay desselben Codes in neuer Anmeldung schlägt fehl
    anon.post("/v1/auth/logout")
    anon.cookies.clear()
    login()
    assert anon.post("/v1/auth/totp", json={"code": next_code}).status_code == 401


def test_recovery_code_single_use(login, anon, enable_totp):
    login()
    _, codes = enable_totp(anon)
    anon.post("/v1/auth/logout")
    anon.cookies.clear()
    login()
    r = anon.post("/v1/auth/totp", json={"recovery_code": codes[0]})
    assert r.status_code == 200 and r.json()["recovery_codes_remaining"] == 9
    anon.post("/v1/auth/logout")
    anon.cookies.clear()
    login()
    assert anon.post("/v1/auth/totp", json={"recovery_code": codes[0]}).status_code == 401


def test_totp_secret_stored_encrypted(login, anon, enable_totp):
    login()
    secret, _ = enable_totp(anon)
    with session_scope() as s:
        u = s.query(User).one()
        assert u.totp_enabled and u.totp_secret and secret not in u.totp_secret


def test_password_change_revokes_other_sessions(login, anon, client, password):
    # `client` ist eine zweite, bereits bestehende Sitzung desselben Eigentümers
    login()
    r = anon.post("/v1/auth/password", json={"current_password": password, "new_password": "Neues-Passwort-2026!"})
    assert r.status_code == 200 and r.json()["sessions_revoked"] >= 1
    assert client.get("/v1/me").status_code == 401
    assert anon.get("/v1/me").status_code == 200
    weak = anon.post("/v1/auth/password", json={"current_password": "Neues-Passwort-2026!", "new_password": "kurz"})
    assert weak.status_code == 422


def test_require_2fa_blocks_until_setup(login, anon, monkeypatch, client, enable_totp):
    monkeypatch.setenv("REQUIRE_2FA", "true")
    login()
    s = anon.get("/v1/auth/session").json()
    assert s["app"]["require_2fa_setup"] is True
    assert anon.get("/v1/me").status_code == 200  # ausgenommen
    r = anon.get("/v1/settings")
    assert r.status_code == 403 and r.json()["error"]["code"] == "zweiter_faktor_einrichten"
    enable_totp(anon)
    assert anon.get("/v1/settings").status_code == 200


def test_sessions_list_and_revoke(client):
    items = client.get("/v1/auth/sessions").json()["items"]
    assert len(items) == 1 and items[0]["current"]
    r = client.delete(f"/v1/auth/sessions/{items[0]['id']}")
    assert r.status_code == 200
    assert client.get("/v1/me").status_code == 401
