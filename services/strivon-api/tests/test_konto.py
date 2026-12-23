from conftest import CSRF, login_email


def test_export_und_loeschen(client):
    from strivon_api import db
    uid = login_email(client, "a@example.org")
    with db.conn() as c:  # Freischaltung aus der Premium-Zeit: bleibt gespeichert, steht im Export, wirkt nicht mehr
        c.execute("INSERT INTO entitlements(user_id, source, plan) VALUES (%s, 'code', 'code-lifetime')", (uid,))
    client.put("/konto/daten/meta/plan", json={"id": "plan", "value": {"days": []}, "updated_at": "2026-12-01T10:00:00.000Z"}, headers=CSRF)
    client.put(f"/konto/gemeinsam/profiles/{uid}", json={"display_name": "Anna"}, headers=CSRF)
    client.post("/konto/health/token", headers=CSRF)
    r = client.get("/konto/export")
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"]
    ex = r.json()
    assert ex["konto"]["email"] == "a@example.org" and ex["daten"]["meta"][0]["id"] == "plan"
    assert ex["gemeinsam"]["profiles"]["display_name"] == "Anna" and ex["health_token"]["created_at"]
    assert ex["fruehere_freischaltungen"]["berechtigungen"][0]["plan"] == "code-lifetime"
    assert ex["chats"] == {"chats": [], "nachrichten": [], "einmal_fotos_gesendet": 0, "profilbild": None,
                           "medien": {"sprachnachrichten_gesendet": 0, "fotos_behalten": [], "sticker": [], "gifs": [], "plaene": []}}
    assert "token_hash" not in r.text
    assert client.request("DELETE", "/konto", json={}, headers=CSRF).json()["code"] == "bestaetigung"
    assert client.request("DELETE", "/konto", json={"bestaetigt": True}, headers=CSRF).json()["ok"]
    assert client.get("/konto/status").json()["user"] is None
    with db.conn() as c:
        for t in ("users", "identities", "sessions", "docs", "shared", "health_tokens", "ki_usage", "entitlements"):
            assert c.execute(f"SELECT count(*) AS n FROM {t}").fetchone()["n"] == 0, t


def test_gesund_und_sicherheitskoepfe(client):
    r = client.get("/konto/gesund", headers={"host": "localhost:8000"})
    assert r.json() == {"ok": True, "konten": True, "datenbank": True}
    r = client.get("/konto/status")
    assert r.headers["cache-control"] == "no-store" and r.headers["x-content-type-options"] == "nosniff"
    assert "frame-ancestors 'none'" in r.headers["content-security-policy"]
    assert client.get("/konto/gibtsnicht").json()["code"] == "nicht_gefunden"


def test_rolle_hat_keinen_zugriff_auf_finanzdaten(client, pg):
    import psycopg
    from strivon_api import db
    env = pg["env"]
    with psycopg.connect(host="127.0.0.1", port=pg["port"], user="postgres", dbname="mi", autocommit=True) as su:
        su.execute("CREATE TABLE IF NOT EXISTS public.konten_finanz (id int)")
    with db.conn() as c:
        assert c.execute("SELECT rolsuper FROM pg_roles WHERE rolname = current_user").fetchone()["rolsuper"] is False
        try:
            c.execute("SELECT * FROM public.konten_finanz")
            raise AssertionError("Zugriff hätte verweigert werden müssen")
        except psycopg.errors.InsufficientPrivilege:
            pass
    assert env


def test_cli_status(client, capsys):
    from strivon_api import cli
    assert cli.main(["status"]) == 0
    out = capsys.readouterr().out
    assert '"konten": true' in out and "sk-test" not in out and "google-geheim" not in out
