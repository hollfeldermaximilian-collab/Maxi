import datetime as dt
from types import SimpleNamespace

import pytest

from conftest import CSRF, login_email

SUB = {"endpoint": "https://fcm.googleapis.com/fcm/send/abc", "keys": {"p256dh": "BOr" + "A" * 84, "auth": "x" * 22}}


def put_meta(client, key, value):
    r = client.put(f"/konto/daten/meta/{key}", json={"id": key, "value": value, "updated_at": "2026-12-01T10:00:00.000Z"}, headers=CSRF)
    assert r.status_code == 200


PLAN = {"days": [{"id": "d0", "weekday": 0, "title": "Oberkörper", "est_min": 50, "exercises": [{}, {}, {}, {}]},
                 {"id": "d2", "weekday": 2, "title": "Beine", "est_min": 45, "exercises": [{}, {}]}]}


@pytest.fixture()
def sent(monkeypatch):
    from strivon_api import push
    out = []
    monkeypatch.setattr(push, "deliver", lambda sub, payload: out.append((sub["endpoint"], payload)) or True)
    return out


def test_abo_speichern_und_pruefen(client):
    login_email(client, "a@example.org")
    r = client.post("/konto/push", json={"subscription": SUB, "uhrzeit": "07:30", "zeitzone": "Europe/Berlin"}, headers=CSRF)
    assert r.json() == {"ok": True}
    st = client.get("/konto/push").json()
    assert st["vapid_public_key"] and st["abos"][0]["uhrzeit"] == "07:30"
    bad = {**SUB, "endpoint": "https://intern.example/push"}
    assert client.post("/konto/push", json={"subscription": bad}, headers=CSRF).json()["code"] == "push_dienst"
    assert client.post("/konto/push", json={"subscription": {**SUB, "endpoint": "http://fcm.googleapis.com/x"}}, headers=CSRF).status_code == 400
    assert client.post("/konto/push", json={"subscription": SUB, "uhrzeit": "25:00"}, headers=CSRF).json()["code"] == "uhrzeit"
    assert client.post("/konto/push", json={"subscription": SUB, "zeitzone": "Mars/Base"}, headers=CSRF).json()["code"] == "zeitzone"
    assert client.request("DELETE", "/konto/push", json={"endpoint": SUB["endpoint"]}, headers=CSRF).json()["ok"]
    assert client.get("/konto/push").json()["abos"] == []


def test_planer_sendet_plan_des_tages_einmal(client, sent, settings_patch):
    from strivon_api import push
    settings_patch(ki_key="")  # ohne KI: feste Vorlage
    login_email(client, "a@example.org")
    put_meta(client, "plan", PLAN)
    put_meta(client, "schedule", {"times": {"0": "18:00"}, "place": "Studio Mitte"})
    client.post("/konto/push", json={"subscription": SUB, "uhrzeit": "07:30", "zeitzone": "Europe/Berlin"}, headers=CSRF)
    monday = dt.datetime(2026, 12, 21, 6, 0, tzinfo=dt.UTC)  # 07:00 in Berlin
    assert push.run_once(monday) == 0
    assert push.run_once(monday + dt.timedelta(minutes=31)) == 1  # 07:31
    ep, payload = sent[0]
    assert payload["title"] == "Heute: Oberkörper"
    assert payload["body"] == "4 Übungen · ca. 50 min · um 18:00 · Studio Mitte. Viel Erfolg!"
    assert payload["url"] and payload["tag"] == "strivon-coach"
    assert push.run_once(monday + dt.timedelta(hours=1)) == 0  # nur einmal am Tag
    assert push.run_once(monday + dt.timedelta(days=1, minutes=31)) == 1  # Dienstag: Ruhetag
    assert sent[1][1]["title"] == "Dienstag: Erholung"


def test_planer_verschoben_und_ohne_plan(client, sent, settings_patch):
    from strivon_api import push
    settings_patch(ki_key="")
    login_email(client, "a@example.org")
    client.post("/konto/push", json={"subscription": SUB, "uhrzeit": "08:00", "zeitzone": "Europe/Berlin"}, headers=CSRF)
    push.run_once(dt.datetime(2026, 12, 21, 7, 5, tzinfo=dt.UTC))
    assert "Noch kein Trainingsplan" in sent[0][1]["body"]
    put_meta(client, "plan", PLAN)
    put_meta(client, "overrides", {"2026-12-22": {"day_id": "d0", "from": "2026-12-21", "time": "19:15"}})
    push.run_once(dt.datetime(2026, 12, 22, 7, 5, tzinfo=dt.UTC))
    assert sent[1][1]["title"] == "Heute: Oberkörper" and "um 19:15" in sent[1][1]["body"]


def test_planer_mit_ki(client, sent, monkeypatch):
    from strivon_api import ki, push
    calls = []

    def create(**kw):
        calls.append(kw)
        return SimpleNamespace(stop_reason="end_turn", model="claude-opus-5-5",
                               content=[SimpleNamespace(type="text", text="Oberkörper heute – du schaffst das!")],
                               usage=SimpleNamespace(input_tokens=100, output_tokens=20, server_tool_use=None))
    monkeypatch.setattr(ki, "_client", SimpleNamespace(beta=SimpleNamespace(messages=SimpleNamespace(create=create))))
    login_email(client, "a@example.org")
    put_meta(client, "plan", PLAN)
    client.post("/konto/push", json={"subscription": SUB, "uhrzeit": "07:30", "zeitzone": "Europe/Berlin"}, headers=CSRF)
    push.run_once(dt.datetime(2026, 12, 21, 6, 45, tzinfo=dt.UTC))
    assert sent[0][1]["body"] == "Oberkörper heute – du schaffst das!"
    assert calls[0]["output_config"] == {"effort": "low"} and "Oberkörper" in calls[0]["messages"][0]["content"]


def test_zustellung_entfernt_abgelaufene_abos(client, monkeypatch):
    from pywebpush import WebPushException
    from strivon_api import db, push
    login_email(client, "a@example.org")
    client.post("/konto/push", json={"subscription": SUB}, headers=CSRF)
    seen = {}

    def fake_webpush(info, data, vapid_private_key, vapid_claims, ttl, timeout):
        seen.update(info=info, claims=vapid_claims, key=vapid_private_key)
        raise WebPushException("weg", response=SimpleNamespace(status_code=410))
    monkeypatch.setattr("pywebpush.webpush", fake_webpush)
    with db.conn() as c:
        sub = c.execute("SELECT * FROM push_subs").fetchone()
    assert push.deliver(sub, {"title": "t", "body": "b"}) is False
    assert seen["claims"] == {"sub": "mailto:kontakt@strivon.test"} and seen["info"]["endpoint"] == SUB["endpoint"]
    with db.conn() as c:
        assert c.execute("SELECT count(*) AS n FROM push_subs").fetchone()["n"] == 0


def test_testnachricht(client, sent):
    login_email(client, "a@example.org")
    client.post("/konto/push", json={"subscription": SUB}, headers=CSRF)
    r = client.post("/konto/push/test", json={"endpoint": SUB["endpoint"]}, headers=CSRF)
    assert r.json() == {"ok": True} and sent[0][1]["title"].startswith("Test: ")


def test_vapid_bleibt_und_neu(client):
    from strivon_api import push
    k1 = client.get("/konto/status").json()["push"]["vapid_public_key"]
    assert client.get("/konto/status").json()["push"]["vapid_public_key"] == k1
    k2 = push.vapid(regenerate=True)["public_key"]
    assert k2 != k1 and client.get("/konto/status").json()["push"]["vapid_public_key"] == k2
