"""Private Seite mit Börsenpass (PRIVATE_MODE): ohne Code kein Zugang, jeder Code genau einmal,
Gerät gemerkt, nur der Inhaber vergibt und sperrt Codes, Gäste sehen alle Daten (auch Yahoo)."""
from __future__ import annotations

import re
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from mi.db import session_scope
from mi.models import User, UserSession, utcnow
from mi.models_platform import AccessCode
from mi.platform import access_codes
from mi.platform.security import SESSION_COOKIE
from mi.testing import make_bars, make_instrument, make_quote, make_user

CODE_RE = re.compile(r"^MPI-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$")


@pytest.fixture(autouse=True)
def _private(monkeypatch):
    monkeypatch.setenv("PRIVATE_MODE", "true")


def _new_client() -> TestClient:
    from mi_api.main import create_app

    return TestClient(create_app())


def _free_codes(client) -> list[dict]:
    r = client.get("/v1/access-codes")
    assert r.status_code == 200, r.text
    return [c for c in r.json()["items"] if c["status"] == "frei"]


def _redeem(code: str) -> tuple[TestClient, dict]:
    c = _new_client()
    r = c.post("/v1/auth/code", json={"code": code})
    if r.status_code == 200:
        c.headers["X-CSRF-Token"] = r.json()["csrf_token"]
    return c, r


# --------------------------------------------------------------------------- Codes
def test_code_format_and_normalize():
    body = "7K3Q9XWD2HFA"
    assert access_codes.format_code(body) == "MPI-7K3Q-9XWD-2HFA"
    for raw in ("MPI-7K3Q-9XWD-2HFA", "mpi 7k3q 9xwd 2hfa", "7K3Q-9XWD-2HFA", " 7k3q9xwd2hfa "):
        assert access_codes.normalize(raw) == body
    assert access_codes.normalize("MPI-OOOO-IIII-LLLL") == "000011111111"  # verwechselbare Zeichen
    for bad in ("", "MPI-7K3Q-9XWD", "MPI-7K3Q-9XWD-2HFU", "x" * 40, None):
        assert access_codes.normalize(bad) is None


def test_start_codes_once_random_and_owner_only(client, anon):
    items = _free_codes(client)
    assert len(items) == 10
    codes = [c["code"] for c in items]
    assert all(CODE_RE.match(c) for c in codes) and len(set(codes)) == 10
    assert len(_free_codes(client)) == 10  # kein zweites Mal angelegt
    with session_scope() as s:  # nur Hash + verschlüsselt gespeichert, nie im Klartext
        for row in s.query(AccessCode):
            assert row.code_enc and codes[0] not in row.code_enc and len(row.code_hash) == 64
    assert anon.get("/v1/access-codes").status_code == 401
    r = client.post("/v1/access-codes", json={"count": 3, "label": "Jonas"})
    assert r.status_code == 200 and len(r.json()["items"]) == 3
    assert all(c["label"] == "Jonas" for c in r.json()["items"])
    assert client.post("/v1/access-codes", json={"count": 99}).status_code == 422


# --------------------------------------------------------------------------- ohne Code gefangen
def test_without_code_everything_is_closed(anon):
    with session_scope() as s:
        make_instrument(s, "SAP.DE", name="SAP")
    for path in ("/v1/instruments", "/v1/markets/overview", "/v1/search?q=SAP", "/v1/news", "/v1/macro/series",
                 "/v1/stream/quotes?ids=1", "/v1/stream/data-status", "/v1/watchlists"):
        r = anon.get(path)
        assert r.status_code == 401, path
        assert r.json()["error"]["code"] == "nicht_angemeldet"
    assert anon.get("/v1/system/health").status_code == 200
    s = anon.get("/v1/auth/session").json()
    assert s["authenticated"] is False and s["app"]["private"] is True
    reg = anon.get("/v1/auth/registration").json()
    assert reg["open"] is False and "Börsenpass" in reg["reason"]
    r = anon.post("/v1/auth/register", json={"username": "fremd", "email": "f@example.com",
                                              "password": "Sehr-Sicheres-Passwort-1", "accept_terms": True,
                                              "accept_privacy": True})
    assert r.status_code in (403, 422)


def test_wrong_code_rejected_and_rate_limited(anon):
    r = anon.post("/v1/auth/code", json={"code": "MPI-AAAA-BBBB-CCCC"})
    assert r.status_code == 401 and r.json()["error"]["code"] == "code_ungueltig"
    codes = [anon.post("/v1/auth/code", json={"code": "falsch"}).status_code for _ in range(6)]
    assert 429 in codes


# --------------------------------------------------------------------------- Einlösen
def test_redeem_once_device_remembered(client):
    code = _free_codes(client)[0]
    client.patch(f"/v1/access-codes/{code['id']}", json={"label": "Jonas"})
    guest, r = _redeem(code["code"].lower().replace("-", " "))  # Schreibweise egal
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["authenticated"] is True
    assert body["user"]["guest"] is True and body["user"]["display_name"] == "Jonas"
    assert body["user"]["role"] == "user"
    set_cookie = r.headers.get("set-cookie", "")
    assert "HttpOnly" in set_cookie and "Max-Age=31536000" in set_cookie  # 365 Tage gemerkt
    # Gerät kommt ohne erneute Eingabe hinein
    assert guest.get("/v1/instruments").status_code == 200
    assert guest.get("/v1/auth/session").json()["user"]["guest"] is True
    # Derselbe Code ein zweites Mal – egal von welchem Gerät – geht nicht
    other, r2 = _redeem(code["code"])
    assert r2.status_code == 401
    assert other.get("/v1/instruments").status_code == 401
    # Klartext ist nach dem Einlösen gelöscht; Inhaber sieht Status und Gerät
    listed = {c["id"]: c for c in client.get("/v1/access-codes").json()["items"]}
    used = listed[code["id"]]
    assert used["status"] == "eingeloest" and used["code"] is None and used["device"]["active"] is True
    with session_scope() as s:
        assert s.get(AccessCode, code["id"]).code_enc is None


def test_guest_session_slides_and_survives_pause(client):
    code = _free_codes(client)[0]
    guest, _ = _redeem(code["code"])
    with session_scope() as s:  # 30 Tage Pause: Leerlauf-Ablauf darf nicht greifen
        sess = s.query(UserSession).join(User, User.id == UserSession.user_id).filter(User.username.like("gast-%")).one()
        sess.last_seen_at = utcnow() - timedelta(days=30)
        sess.idle_expires_at = utcnow() + timedelta(days=300)
        old_exp = sess.expires_at
    assert guest.get("/v1/auth/session").json()["authenticated"] is True
    with session_scope() as s:
        sess = s.query(UserSession).join(User, User.id == UserSession.user_id).filter(User.username.like("gast-%")).one()
        assert sess.expires_at >= old_exp  # gleitend verlängert


def test_revoke_kicks_device_immediately(client):
    code = _free_codes(client)[0]
    guest, _ = _redeem(code["code"])
    assert guest.get("/v1/instruments").status_code == 200
    r = client.post(f"/v1/access-codes/{code['id']}/revoke")
    assert r.status_code == 200 and r.json()["status"] == "gesperrt" and r.json()["sessions_ended"] == 1
    assert guest.get("/v1/instruments").status_code == 401
    assert guest.get("/v1/auth/session").json()["authenticated"] is False
    # Ein freier, gesperrter Code lässt sich nicht mehr einlösen
    free = _free_codes(client)[0]
    client.post(f"/v1/access-codes/{free['id']}/revoke")
    assert _redeem(free["code"])[1].status_code == 401


def test_guest_has_no_owner_functions(client):
    guest, _ = _redeem(_free_codes(client)[0]["code"])
    assert guest.get("/v1/access-codes").status_code == 403
    assert guest.post("/v1/access-codes", json={"count": 1}).status_code == 403
    assert guest.get("/v1/admin/overview").status_code in (403, 404)
    # persönliche Bereiche funktionieren ohne E-Mail-Adresse
    r = guest.post("/v1/watchlists", json={"name": "Meine Liste"})
    assert r.status_code in (200, 201), r.text


def test_guest_sees_yahoo_values(client):
    with session_scope() as s:
        inst = make_instrument(s, "YHO.DE", name="Yahoo-Wert")
        make_quote(s, inst, 123.45, 120.0, provider="yahoo_public", license="unofficial")
        for b in make_bars(s, inst, 30):
            b.provider, b.license = "yahoo_public", "unofficial"
        iid = inst.id
    guest, _ = _redeem(_free_codes(client)[0]["code"])
    q = guest.get(f"/v1/instruments/{iid}").json()["quote"]
    assert q["price"] == pytest.approx(123.45)
    assert guest.get(f"/v1/instruments/{iid}/bars", params={"range": "3M"}).json()["items"]
    live = guest.get("/v1/stream/quotes", params={"ids": str(iid)}).json()["quotes"][str(iid)]
    assert live["price"] == pytest.approx(123.45)


def test_guest_sees_source_check_and_full_news(client, monkeypatch):
    import hashlib

    from mi.models import News

    with session_scope() as s:
        inst = make_instrument(s, "QCK.DE", name="Quellwerk AG")
        for i, (src, key, mt, score, label) in enumerate([
                ("Reuters", "domain:reuters.com", "agentur", 88.0, "hoch"),
                ("Handelsblatt", "domain:handelsblatt.com", "artikel", 80.0, "hoch"),
                ("Quellwerk AG", "domain:eqs-news.com", "pressemitteilung", 85.0, "hoch")]):
            url = f"https://example.org/q{i}"
            s.add(News(uid=hashlib.sha256(url.encode()).hexdigest(), url=url, title=f"Quellwerk Meldung {i}",
                       source=src, source_key=key, provider="rss", media_type=mt, credibility=score,
                       credibility_label=label, credibility_factors={"factors": []}, published_at=utcnow(),
                       received_at=utcnow(), instrument_ids=[inst.id]))
        iid = inst.id
    guest, _ = _redeem(_free_codes(client)[0]["code"])
    out = guest.get(f"/v1/instruments/{iid}/quellen-check").json()
    assert out["available"] is True and out["verdict"]["level"] == "teilweise"
    assert [x["source"] for x in out["sources"]] == ["Reuters", "Handelsblatt"]
    assert [x["source"] for x in out["company"]] == ["Quellwerk AG"]
    feed = guest.get("/v1/news", params={"instrument_id": iid}).json()["items"]
    assert feed and "credibility" in feed[0] and not feed[0].get("restricted")
    # Öffentliche Seite: ohne Anmeldung kein Quellen-Check mit Bewertungen
    monkeypatch.setenv("PRIVATE_MODE", "false")
    pub = _new_client().get(f"/v1/instruments/{iid}/quellen-check").json()
    assert pub["available"] is False and "sources" not in pub


# --------------------------------------------------------------------------- nur der Inhaber meldet sich an
def test_password_login_only_for_owner(anon):
    with session_scope() as s:
        make_user(s, "altkonto", "alt@example.com")
    r = anon.post("/v1/auth/login", json={"username": "altkonto", "password": "Sehr-Sicheres-Passwort-1"})
    assert r.status_code == 401
    assert anon.get("/v1/instruments").status_code == 401


def test_old_user_session_is_locked_out(anon):
    from mi.platform.security import create_session

    with session_scope() as s:
        u = make_user(s, "altkonto2", "alt2@example.com")
        token, _ = create_session(s, s.get(User, u.id), "127.0.0.1", "pytest", mfa_passed=True)
    c = _new_client()
    c.cookies.set(SESSION_COOKIE, token)
    assert c.get("/v1/instruments").status_code == 401
    assert c.get("/v1/auth/session").json()["authenticated"] is False


def test_owner_login_works(login):
    r = login()
    assert r.status_code == 200 and r.json()["authenticated"] is True


def test_cli_codes(capsys):
    from mi_api.cli import main

    assert main(["codes"]) == 0
    out = capsys.readouterr().out
    assert "10 Start-Codes angelegt" in out and out.count("MPI-") == 10
    assert main(["codes", "--neu", "2", "--name", "Jonas"]) == 0
    out = capsys.readouterr().out
    assert out.count("MPI-") == 12 and "Jonas" in out
    assert main(["codes", "--sperren", "1"]) == 0
    assert "gesperrt" in capsys.readouterr().out


def test_private_mode_closes_every_route(anon):
    """Privat: jede API-Route außer Börsenpass, Inhaber-Anmeldung, Impressum-Angaben und Healthcheck → 401."""
    from fastapi.routing import APIRoute

    failures = []
    for route in anon.app.routes:
        if not isinstance(route, APIRoute) or not route.path.startswith("/v1") or route.path.startswith("/v1/auth/"):
            continue
        if route.path == "/v1/system/health":
            continue
        path = re.sub(r"\{[^}]+\}", "1", route.path)
        for method in sorted(route.methods - {"HEAD", "OPTIONS"}):
            r = anon.request(method, path)
            if r.status_code != 401:
                failures.append(f"{method} {route.path} -> {r.status_code}")
    assert not failures, failures
