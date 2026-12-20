"""STRIVON Premium: Codes (einmalig), Berechtigungen, 402-Sperre, Stripe (mit Fakes), Status."""
import datetime as dt
import hashlib
import hmac
import json
import re
import time

import pytest
from fastapi.testclient import TestClient

from conftest import CSRF, ORIGIN, login_email

STRIPE = dict(stripe_secret_key="sk_test_abc", stripe_webhook_secret="whsec_test", stripe_price_monat="price_m",
              stripe_price_jahr="price_j", stripe_price_lifetime="price_l")


@pytest.fixture()
def codes(client):
    """Leere Code-Tabelle je Test; gibt eine Hilfe zum Anlegen zurück."""
    from strivon_api import billing, db
    with db.conn() as c:
        c.execute("TRUNCATE codes, code_uses, entitlements CASCADE")

    def make(kind="monat", n=1):
        with db.conn() as c:
            return billing.create_codes(c, kind, n)
    yield make


def second(app, client, email):
    c = TestClient(app, base_url=ORIGIN)
    c.mails = client.mails
    return c, login_email(c, email)


def food(id="f1"):
    return {"id": id, "updated_at": "2026-12-01T10:00:00.000Z", "rev": 1, "kcal": 500}


def abo(client):
    return client.get("/konto/status").json()["abo"]


def set_until(uid, until):
    from strivon_api import db
    with db.conn() as c:
        c.execute("UPDATE entitlements SET until = %s WHERE user_id = %s", (until, uid))


# ------------------------------------------------------------------ Codes
def test_normalisierung_und_hash():
    from strivon_api import billing
    assert billing.normalize("strv-35tr muf2") == "STRV35TRMUF2"
    assert billing.normalize(" niklas ") == "NIKLAS"
    assert billing.code_hash("Ni-k las") == hashlib.sha256(b"NIKLAS").hexdigest()
    for _ in range(50):
        code = billing.new_code()
        assert re.fullmatch(r"STRV-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}", code), code


def test_neue_codes_nur_als_hash(client, codes):
    from strivon_api import db
    neu = codes("lifetime", 3)
    assert len(set(neu)) == 3
    with db.conn() as c:
        rows = c.execute("SELECT * FROM codes").fetchall()
    assert len(rows) == 3 and all(r["max_uses"] == 1 and r["uses"] == 0 and r["kind"] == "lifetime" for r in rows)
    text = json.dumps([{k: str(v) for k, v in r.items()} for r in rows])
    assert not any(code.replace("-", "") in text.replace("-", "") for code in neu)  # kein Klartext gespeichert


def test_startcodes_idempotent(client, codes, tmp_path):
    from strivon_api import billing, db
    seed = tmp_path / "seed.json"
    seed.write_text(json.dumps({"version": 1, "codes": [
        {"hash": billing.code_hash("TESTNAME"), "art": "lifetime", "max": 1, "notiz": "Name-Code"},
        {"hash": billing.code_hash("STRV-AAAA-BBBB"), "art": "monat", "max": 1, "notiz": "Start-Code"},
        {"hash": "kaputt", "art": "monat"}, {"hash": billing.code_hash("X"), "art": "jahr"}]}))
    with db.conn() as c:
        assert billing.load_seed(c, seed) == 2
        assert billing.load_seed(c, seed) == 0
    uid = login_email(client, "a@example.org")
    r = client.post("/konto/code", json={"code": "testname"}, headers=CSRF)
    assert r.status_code == 200 and r.json()["abo"]["lifetime"] is True
    with db.conn() as c:
        assert billing.load_seed(c, seed) == 0  # erneutes Laden setzt Nutzungen nie zurück
        assert c.execute("SELECT uses FROM codes WHERE hash = %s", (billing.code_hash("TESTNAME"),)).fetchone()["uses"] == 1
        assert c.execute("SELECT user_id FROM code_uses").fetchone()["user_id"] == uid


def test_mitgelieferte_startcodes_lesbar(client, codes):
    from strivon_api import billing, db
    data = json.loads(billing.SEED_FILE.read_text())
    assert data["codes"] and all(re.fullmatch(r"[0-9a-f]{64}", e["hash"]) for e in data["codes"])
    with db.conn() as c:
        assert billing.load_seed(c) == len({e["hash"] for e in data["codes"]})
        assert billing.load_seed(c) == 0


def test_code_genau_einmal(client, app, codes):
    (code,) = codes("monat")
    login_email(client, "a@example.org")
    r = client.post("/konto/code", json={"code": code.lower().replace("-", " ")}, headers=CSRF)
    assert r.status_code == 200, r.text
    bis = dt.datetime.fromisoformat(r.json()["abo"]["bis"].replace("Z", "+00:00"))
    assert 27 <= (bis - dt.datetime.now(dt.UTC)).days <= 31 and r.json()["abo"]["plan"] == "code-monat"
    r = client.post("/konto/code", json={"code": code}, headers=CSRF)
    assert r.status_code == 409 and r.json()["code"] == "code_verbraucht"
    b_client, _ = second(app, client, "b@example.org")
    r = b_client.post("/konto/code", json={"code": code}, headers=CSRF)
    assert r.status_code == 409 and r.json()["code"] == "code_verbraucht"
    assert abo(b_client)["premium"] is False


def test_monat_verlaengert_ab_ende_lifetime_schlaegt_alles(client, codes):
    from strivon_api import billing, db
    m1, m2 = codes("monat", 2)
    (life,) = codes("lifetime")
    login_email(client, "a@example.org")
    bis1 = client.post("/konto/code", json={"code": m1}, headers=CSRF).json()["abo"]["bis"]
    bis2 = client.post("/konto/code", json={"code": m2}, headers=CSRF).json()["abo"]["bis"]
    d1 = dt.datetime.fromisoformat(bis1.replace("Z", "+00:00"))
    assert dt.datetime.fromisoformat(bis2.replace("Z", "+00:00")) == billing.plus_month(d1)
    r = client.post("/konto/code", json={"code": life}, headers=CSRF).json()
    assert r["abo"]["lifetime"] is True and r["abo"]["bis"] is None
    (m3,) = codes("monat")
    r = client.post("/konto/code", json={"code": m3}, headers=CSRF)
    assert r.status_code == 409 and r.json()["code"] == "schon_lifetime"
    with db.conn() as c:  # bleibt unverbraucht
        assert c.execute("SELECT uses FROM codes WHERE hash = %s", (billing.code_hash(m3),)).fetchone()["uses"] == 0


def test_monatsrechnung():
    from strivon_api import billing
    t = dt.datetime(2026, 1, 31, 12, tzinfo=dt.UTC)
    assert billing.plus_month(t) == dt.datetime(2026, 2, 28, 12, tzinfo=dt.UTC)
    assert billing.plus_month(dt.datetime(2026, 12, 5, tzinfo=dt.UTC)) == dt.datetime(2027, 1, 5, tzinfo=dt.UTC)


def test_ungueltig_abgelaufen_gesperrt_und_grenze(client, codes):
    from strivon_api import billing, db
    alt, gesperrt = codes("monat", 2)
    with db.conn() as c:
        c.execute("UPDATE codes SET expires_at = now() - interval '1 day' WHERE hash = %s", (billing.code_hash(alt),))
        c.execute("UPDATE codes SET disabled = true WHERE hash = %s", (billing.code_hash(gesperrt),))
    login_email(client, "a@example.org")
    assert client.post("/konto/code", json={"code": "STRV-FALS-CH22"}, headers=CSRF).json()["code"] == "code_ungueltig"
    assert client.post("/konto/code", json={"code": alt}, headers=CSRF).json()["code"] == "code_abgelaufen"
    assert client.post("/konto/code", json={"code": gesperrt}, headers=CSRF).json()["code"] == "code_ungueltig"
    assert client.post("/konto/code", json={"code": 5}, headers=CSRF).json()["code"] == "code_ungueltig"
    assert client.post("/konto/code", json={"code": "x"}, headers={}).status_code == 403  # CSRF
    for _ in range(7):  # 3 Fehlversuche oben + 7 = 10 je Stunde erlaubt
        client.post("/konto/code", json={"code": "STRV-NOPE-NOPE"}, headers=CSRF)
    r = client.post("/konto/code", json={"code": "STRV-NOPE-NOPE"}, headers=CSRF)
    assert r.status_code == 429 and r.json()["code"] == "zu_viele"


# ------------------------------------------------------------------ Sperre ohne Premium (402)
def test_ernaehrung_und_community_nur_mit_premium(client, codes):
    uid = login_email(client, "a@example.org")
    assert abo(client) == {**abo(client), "premium": False, "plan": None}
    for coll in ("foodlog", "foods", "recipes"):
        r = client.put(f"/konto/daten/{coll}/x1", json=food("x1"), headers=CSRF)
        assert r.status_code == 402 and r.json()["code"] == "premium_noetig", coll
    assert client.put("/konto/daten/sessions/s1", json=food("s1"), headers=CSRF).status_code == 200  # Training frei
    assert client.get("/konto/daten/foodlog").status_code == 200
    r = client.get("/konto/gemeinsam/posts")
    assert r.status_code == 402 and r.json()["code"] == "premium_noetig"
    assert client.put(f"/konto/gemeinsam/profiles/{uid}", json={}, headers=CSRF).status_code == 402
    assert client.delete(f"/konto/gemeinsam/profiles/{uid}", headers=CSRF).status_code == 200  # eigenes löschen geht
    (code,) = codes("monat")
    assert client.post("/konto/code", json={"code": code}, headers=CSRF).status_code == 200
    assert client.put("/konto/daten/foodlog/f1", json=food(), headers=CSRF).status_code == 200
    assert client.get("/konto/gemeinsam/posts").status_code == 200
    # Abgelaufen: keine neuen Einträge, alte bleiben lesbar und exportierbar, Löschen geht
    set_until(uid, dt.datetime.now(dt.UTC) - dt.timedelta(minutes=1))
    assert abo(client)["premium"] is False
    assert client.put("/konto/daten/foodlog/f2", json=food("f2"), headers=CSRF).status_code == 402
    assert [d["id"] for d in client.get("/konto/daten/foodlog").json()["docs"]] == ["f1"]
    assert client.get("/konto/export").json()["daten"]["foodlog"][0]["id"] == "f1"
    assert client.delete("/konto/daten/foodlog/f1", headers=CSRF).status_code == 200


def test_status_und_abo(client, codes):
    s = client.get("/konto/status").json()
    assert s["abo"] is None
    assert s["bezahlung"] == {"verfuegbar": False, "preise": {"monat": 9.99, "jahr": 84.0, "lifetime": 199.99},
                              "waehrung": "EUR", "inkl_mwst": True}
    assert client.get("/konto/abo").status_code == 401
    login_email(client, "a@example.org")
    r = client.get("/konto/abo").json()
    assert r["abo"]["premium"] is False and r["abo"]["quelle"] is None and r["bezahlung"]["verfuegbar"] is False


# ------------------------------------------------------------------ Kaufen (Beta: aus) und Stripe
def test_kaufen_in_der_beta_aus(client, settings_patch, codes):
    login_email(client, "a@example.org")
    r = client.post("/konto/abo/kaufen", json={"plan": "monat", "zustimmung": True}, headers=CSRF)
    assert r.status_code == 503 and r.json()["code"] == "verkauf_aus" and "nichts abgebucht" in r.json()["message"]
    settings_patch(**STRIPE)  # Stripe eingerichtet, aber Verkauf aus → weiterhin aus
    assert client.post("/konto/abo/kaufen", json={"plan": "monat", "zustimmung": True}, headers=CSRF).json()["code"] == "verkauf_aus"
    assert client.get("/konto/status").json()["bezahlung"]["verfuegbar"] is False
    r = client.post("/konto/abo/verwalten", headers=CSRF)
    assert r.status_code == 404 and r.json()["code"] == "kein_abo"


@pytest.fixture()
def stripe_fake(monkeypatch):
    from strivon_api import billing
    calls, subs = [], {}

    def http(method, url, *, data=None, headers=None):
        assert headers["Authorization"] == "Bearer sk_test_abc"
        calls.append((method, url.removeprefix(billing.STRIPE_API), dict(data or {})))
        path = url.removeprefix(billing.STRIPE_API)
        if path == "/checkout/sessions":
            return 200, {"id": "cs_1", "url": "https://checkout.stripe.com/c/pay/cs_1"}
        if path == "/billing_portal/sessions":
            return 200, {"url": "https://billing.stripe.com/p/session/x"}
        if path.startswith("/subscriptions/"):
            sid = path.split("/")[2]
            if method == "POST":
                subs[sid]["cancel_at_period_end"] = True
            return (200, subs[sid]) if sid in subs else (404, {"error": {"message": "nicht da"}})
        return 404, None
    monkeypatch.setattr(billing, "http", http)
    return calls, subs


def sign(payload: bytes, secret="whsec_test", t=None):
    t = int(time.time()) if t is None else t
    return f"t={t},v1={hmac.new(secret.encode(), f'{t}.'.encode() + payload, hashlib.sha256).hexdigest()}"


def hook(client, event, sig=None):
    raw = json.dumps(event).encode()
    return client.post("/konto/abo/webhook", content=raw, headers={"stripe-signature": sig or sign(raw),
                                                                   "content-type": "application/json"})


def test_kaufen_mit_stripe(client, settings_patch, stripe_fake, codes):
    calls, _ = stripe_fake
    settings_patch(**STRIPE, verkauf=True)
    uid = login_email(client, "a@example.org")
    assert client.get("/konto/status").json()["bezahlung"]["verfuegbar"] is True
    r = client.post("/konto/abo/kaufen", json={"plan": "jahr"}, headers=CSRF)
    assert r.status_code == 400 and r.json()["code"] == "zustimmung_fehlt"
    assert client.post("/konto/abo/kaufen", json={"plan": "woche", "zustimmung": True}, headers=CSRF).json()["code"] == "plan"
    r = client.post("/konto/abo/kaufen", json={"plan": "jahr", "zustimmung": True}, headers=CSRF)
    assert r.json() == {"url": "https://checkout.stripe.com/c/pay/cs_1"}
    _, path, data = calls[-1]
    assert path == "/checkout/sessions" and data["mode"] == "subscription" and data["line_items[0][price]"] == "price_j"
    assert data["success_url"] == f"{ORIGIN}/#premium=ok" and data["cancel_url"] == f"{ORIGIN}/#premium=abbruch"
    assert data["metadata[user_id]"] == uid and data["subscription_data[metadata][user_id]"] == uid
    assert data["metadata[sofortbeginn_zugestimmt]"] and data["customer_email"] == "a@example.org"
    client.post("/konto/abo/kaufen", json={"plan": "lifetime", "zustimmung": True}, headers=CSRF)
    data = calls[-1][2]
    assert data["mode"] == "payment" and data["line_items[0][price]"] == "price_l" and data["customer_creation"] == "always"


def test_webhook_signatur(client, settings_patch, stripe_fake, codes):
    settings_patch(**STRIPE)
    ev = {"type": "checkout.session.completed", "data": {"object": {}}}
    raw = json.dumps(ev).encode()
    assert hook(client, ev, sign(raw, "whsec_falsch")).json()["code"] == "signatur"
    assert hook(client, ev, sign(raw, t=int(time.time()) - 600)).json()["code"] == "signatur"
    assert hook(client, ev, "t=1,v2=abc").status_code == 400
    assert hook(client, {"type": "egal", "data": {"object": {}}}).json() == {"ok": True, "ergebnis": "ignoriert"}


def test_webhook_lifetime_und_abo(client, app, settings_patch, stripe_fake, codes):
    _, subs = stripe_fake
    settings_patch(**STRIPE, verkauf=True)
    uid = login_email(client, "a@example.org")
    # Abo Monat: Ereignisse in beliebiger Reihenfolge, das Abo wird jeweils frisch abgerufen
    end = int(time.time()) + 30 * 86400
    subs["sub_1"] = {"id": "sub_1", "customer": "cus_1", "status": "active", "metadata": {"user_id": uid},
                     "items": {"data": [{"price": {"id": "price_m"}, "current_period_end": end}]}}
    r = hook(client, {"type": "invoice.paid", "data": {"object": {
        "parent": {"subscription_details": {"subscription": "sub_1"}}}}})
    assert r.json()["ergebnis"] == "active"
    a = abo(client)
    assert a["premium"] and a["plan"] == "monat" and a["quelle"] == "stripe" and a["abo_laeuft"] and a["verwaltbar"]
    assert client.put("/konto/daten/foodlog/f1", json=food(), headers=CSRF).status_code == 200
    hook(client, {"type": "checkout.session.completed", "data": {"object": {
        "mode": "subscription", "subscription": "sub_1", "client_reference_id": uid}}})
    # Monats-Code während eines laufenden Abos: bleibt unverbraucht
    (code,) = codes("monat")
    assert client.post("/konto/code", json={"code": code}, headers=CSRF).json()["code"] == "abo_laeuft"
    # Kundenportal (Kündigungsbutton)
    assert client.post("/konto/abo/verwalten", headers=CSRF).json()["url"].startswith("https://billing.stripe.com/")
    assert client.post("/konto/abo/kaufen", json={"plan": "jahr", "zustimmung": True}, headers=CSRF).json()["code"] == "abo_laeuft"
    # Gekündigt zum Periodenende, dann beendet
    subs["sub_1"]["cancel_at_period_end"] = True
    hook(client, {"type": "customer.subscription.updated", "data": {"object": {"id": "sub_1"}}})
    assert abo(client)["kuendigt_zum"] and abo(client)["abo_laeuft"] is False and abo(client)["premium"]
    subs["sub_1"]["status"] = "canceled"
    hook(client, {"type": "customer.subscription.deleted", "data": {"object": {"id": "sub_1"}}})
    assert abo(client)["premium"] is False
    assert client.put("/konto/daten/foodlog/f2", json=food("f2"), headers=CSRF).status_code == 402
    # Lifetime als Einmalzahlung; spätere Abo-Ereignisse ändern nichts mehr
    r = hook(client, {"type": "checkout.session.completed", "data": {"object": {
        "mode": "payment", "payment_status": "paid", "customer": "cus_1", "metadata": {"user_id": uid}}}})
    assert r.json()["ergebnis"] == "lifetime"
    assert abo(client)["lifetime"] is True
    hook(client, {"type": "customer.subscription.deleted", "data": {"object": {"id": "sub_1"}}})
    assert abo(client)["lifetime"] is True
    assert client.post("/konto/abo/kaufen", json={"plan": "lifetime", "zustimmung": True}, headers=CSRF).json()["code"] == "schon_lifetime"
    # Noch nicht bezahlt (z. B. SEPA) → nichts freigeschaltet
    b_client, b = second(app, client, "b@example.org")
    r = hook(client, {"type": "checkout.session.completed", "data": {"object": {
        "mode": "payment", "payment_status": "unpaid", "metadata": {"user_id": b}}}})
    assert r.json()["ergebnis"] == "offen" and abo(b_client)["premium"] is False


def test_lifetime_code_kuendigt_laufendes_abo(client, settings_patch, stripe_fake, codes):
    calls, subs = stripe_fake
    settings_patch(**STRIPE)
    uid = login_email(client, "a@example.org")
    subs["sub_2"] = {"id": "sub_2", "customer": "cus_2", "status": "active", "metadata": {"user_id": uid},
                     "current_period_end": int(time.time()) + 86400, "items": {"data": [{"price": {"id": "price_j"}}]}}
    hook(client, {"type": "customer.subscription.updated", "data": {"object": {"id": "sub_2"}}})
    assert abo(client)["plan"] == "jahr"
    (life,) = codes("lifetime")
    r = client.post("/konto/code", json={"code": life}, headers=CSRF).json()
    assert r["abo"]["lifetime"] and "gekündigt" in r["hinweis"]
    assert ("POST", "/subscriptions/sub_2", {"cancel_at_period_end": "true"}) in calls


def test_konto_loeschen_beendet_abo(client, settings_patch, stripe_fake, codes):
    from strivon_api import db
    calls, subs = stripe_fake
    settings_patch(**STRIPE)
    uid = login_email(client, "a@example.org")
    subs["sub_3"] = {"id": "sub_3", "customer": "cus_3", "status": "active", "metadata": {"user_id": uid},
                     "current_period_end": int(time.time()) + 86400, "items": {"data": []}}
    hook(client, {"type": "customer.subscription.updated", "data": {"object": {"id": "sub_3"}}})
    assert client.request("DELETE", "/konto", json={"bestaetigt": True}, headers=CSRF).json()["ok"]
    assert ("DELETE", "/subscriptions/sub_3", {}) in calls
    with db.conn() as c:
        assert c.execute("SELECT count(*) AS n FROM entitlements").fetchone()["n"] == 0


# ------------------------------------------------------------------ Kommandozeile
def test_cli_codes_und_premium(client, codes, capsys):
    from strivon_api import cli
    assert cli.main(["code", "neu", "lifetime", "2", "für", "Benni"]) == 0
    neu = capsys.readouterr().out.split()
    assert len(neu) == 2 and all(re.fullmatch(r"STRV-\w{4}-\w{4}", c) for c in neu)
    assert cli.main(["code", "liste"]) == 0
    liste = capsys.readouterr().out
    assert neu[0][:9] in liste and "für Benni" in liste and neu[0] not in liste and "frei" in liste
    assert cli.main(["code", "sperren", neu[0][:9]]) in (0, 1)  # Kennung kann (selten) doppelt sein
    assert cli.main(["code", "sperren", neu[1]]) == 0
    capsys.readouterr()
    login_email(client, "a@example.org")
    assert client.post("/konto/code", json={"code": neu[1]}, headers=CSRF).json()["code"] == "code_ungueltig"
    assert cli.main(["premium", "A@example.org", "monat"]) == 0
    assert "Premium bis" in capsys.readouterr().out and abo(client)["quelle"] == "betreiber"
    assert cli.main(["premium", "a@example.org", "lifetime"]) == 0 and abo(client)["lifetime"]
    assert cli.main(["premium", "a@example.org", "aus"]) == 0 and abo(client)["premium"] is False
    assert cli.main(["premium", "nie@example.org", "monat"]) == 1
    assert cli.main(["code", "neu", "jahr"]) == 2
    assert cli.main(["bezahlung"]) == 0 and '"webhook_pfad": "/konto/abo/webhook"' in capsys.readouterr().out
