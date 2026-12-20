from fastapi.testclient import TestClient

from conftest import CSRF, ORIGIN, login_email as _login_email


def login_email(client, email):
    """Freunde/Community gehören zu Premium: Testkonten bekommen es vom Betreiber."""
    from strivon_api import billing, db
    uid = _login_email(client, email)
    with db.conn() as c:
        billing.grant(c, uid, "lifetime", "betreiber")
    return uid


def second(app, client, email):
    c = TestClient(app, base_url=ORIGIN)
    c.mails = client.mails
    uid = login_email(c, email)
    return c, uid


def test_eigene_dokumente_lesen_schreiben(client, app):
    a = login_email(client, "a@example.org")
    r = client.put(f"/konto/gemeinsam/profiles/{a}", json={"uid": a, "display_name": "Anna", "handle": "anna"}, headers=CSRF)
    assert r.json() == {"ok": True}
    b_client, b = second(app, client, "b@example.org")
    docs = b_client.get("/konto/gemeinsam/profiles").json()["docs"]
    assert docs == [{"id": a, "data": {"uid": a, "display_name": "Anna", "handle": "anna"}}]
    assert b_client.get(f"/konto/gemeinsam/profiles/{a}").json()["exists"] is True
    # Fremde Dokumente nicht schreiben oder löschen
    r = b_client.put(f"/konto/gemeinsam/profiles/{a}", json={"display_name": "Hack"}, headers=CSRF)
    assert r.status_code == 403 and "permission" in r.json()["code"]
    assert b_client.delete(f"/konto/gemeinsam/profiles/{a}", headers=CSRF).status_code == 403
    # Eigene Inhalte löschen
    assert client.delete(f"/konto/gemeinsam/profiles/{a}", headers=CSRF).json()["ok"]
    assert b_client.get("/konto/gemeinsam/profiles").json()["docs"] == []


def test_meldungen_nur_fuer_moderation(client, app):
    a = login_email(client, "a@example.org")
    client.put(f"/konto/gemeinsam/reports/{a}", json={"items": [{"target": "x/p1", "reason": "Spam"}]}, headers=CSRF)
    b_client, b = second(app, client, "b@example.org")
    b_client.put(f"/konto/gemeinsam/reports/{b}", json={"items": [{"target": "y/p2"}]}, headers=CSRF)
    assert [d["id"] for d in b_client.get("/konto/gemeinsam/reports").json()["docs"]] == [b]
    assert b_client.get(f"/konto/gemeinsam/reports/{a}").json()["exists"] is False
    m_client, m = second(app, client, "mod@example.org")
    assert m_client.get("/konto/status").json()["user"]["moderator"] is True
    assert sorted(d["id"] for d in m_client.get("/konto/gemeinsam/reports").json()["docs"]) == sorted([a, b])


def test_moderation_darf_nur_entfernen(client, app):
    a = login_email(client, "a@example.org")
    posts = {"uid": a, "items": [{"id": "p1", "text": "hallo"}, {"id": "p2", "text": "spam"}], "updated_at": "2026-12-01T10:00:00.000Z"}
    client.put(f"/konto/gemeinsam/posts/{a}", json=posts, headers=CSRF)
    m_client, _ = second(app, client, "mod@example.org")
    changed = {**posts, "items": [{"id": "p1", "text": "geändert"}], "updated_at": "2026-12-02T10:00:00.000Z"}
    assert m_client.put(f"/konto/gemeinsam/posts/{a}", json=changed, headers=CSRF).status_code == 403
    added = {**posts, "items": [*posts["items"], {"id": "p3"}]}
    assert m_client.put(f"/konto/gemeinsam/posts/{a}", json=added, headers=CSRF).status_code == 403
    removed = {**posts, "items": [posts["items"][0]], "updated_at": "2026-12-02T10:00:00.000Z"}
    assert m_client.put(f"/konto/gemeinsam/posts/{a}", json=removed, headers=CSRF).status_code == 200
    assert client.get(f"/konto/gemeinsam/posts/{a}").json()["data"]["items"] == [{"id": "p1", "text": "hallo"}]
    # Nur Beiträge, keine anderen Bereiche; Löschen fremder Dokumente erlaubt
    assert m_client.put(f"/konto/gemeinsam/profiles/{a}", json={}, headers=CSRF).status_code == 403
    assert m_client.delete(f"/konto/gemeinsam/posts/{a}", headers=CSRF).status_code == 200


def test_unbekannter_bereich_und_groesse(client):
    a = login_email(client, "a@example.org")
    assert client.get("/konto/gemeinsam/geheim").status_code == 404
    r = client.put(f"/konto/gemeinsam/posts/{a}", json={"items": ["x" * 300_000]}, headers=CSRF)
    assert r.status_code == 413
