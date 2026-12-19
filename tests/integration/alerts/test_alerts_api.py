"""API F-ALERTS: /v1/alerts (Pflichtpfad POST), Feed, Einstellungen, Push, /v1/watchlists."""
from __future__ import annotations

import pytest
from mi.db import session_scope
from mi.models import Alert, AlertDelivery, AlertRule, PushSubscription
from sqlalchemy import select


@pytest.fixture()
def inst_id(engine, ah):
    with session_scope() as s:
        inst = ah.instrument(s, "SAP.DE", name="SAP SE")
        ah.quote(s, inst, 100.0, ref=98.0)
        return inst.id


def _raise(n=1, **kw):
    from mi.alerts.notify import raise_alert

    ids = []
    with session_scope() as s:
        for i in range(n):
            a = raise_alert(s, category=kw.get("category", "markt"), kind="price_cross", title=f"Alarm {i}",
                            message="m", dedupe_key=f"api:{kw.get('category', 'markt')}:{i}",
                            priority=kw.get("priority", "normal"), instrument_id=kw.get("instrument_id"),
                            user_id=kw.get("user_id"), rule_id=kw.get("rule_id"),
                            data={"observation": {"data_time": "2026-12-18T10:00:00Z", "freshness": "schluss",
                                                  "details": {"sources": [{"label": "Q", "url": "https://q.example"}]}}})
            ids.append(a.id)
    return ids


def test_requires_login(anon):
    assert anon.get("/v1/alerts").status_code == 401
    assert anon.get("/v1/watchlists").status_code == 401


def test_create_rule_mandatory_path(client, inst_id):
    r = client.post("/v1/alerts", json={"kind": "price_cross", "instrument_id": inst_id, "threshold": 110,
                                        "direction": "above", "hysteresis": 1, "cooldown_minutes": 30,
                                        "priority": "hoch", "channels": ["email"]})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["kind"] == "price_cross" and body["threshold"] == 110 and body["channels"] == ["intern", "email"]
    assert body["observation"]["ok"] is True and body["observation"]["value"] == 100.0
    rid = body["id"]

    # per Ticker
    r2 = client.post("/v1/alerts", json={"kind": "pct_move", "ticker": "SAP.DE", "threshold": 4})
    assert r2.status_code == 201

    rules = client.get("/v1/alerts/rules", params={"instrument_id": inst_id}).json()["items"]
    assert {x["id"] for x in rules} >= {rid}

    upd = client.put(f"/v1/alerts/rules/{rid}", json={"threshold": 120, "active": False})
    assert upd.status_code == 200 and upd.json()["threshold"] == 120 and upd.json()["active"] is False
    with session_scope() as s:
        assert s.get(AlertRule, rid).state == {}

    assert client.get(f"/v1/alerts/rules/{rid}").json()["recent_alerts"] == []
    assert client.post(f"/v1/alerts/rules/{rid}/check").json()["ok"] is True
    assert client.delete(f"/v1/alerts/rules/{rid}").status_code == 204
    assert client.get(f"/v1/alerts/rules/{rid}").status_code == 404


@pytest.mark.parametrize("payload,code", [
    ({"kind": "price_cross", "threshold": -5}, 422),
    ({"kind": "erfunden", "threshold": 5}, 422),
    ({"kind": "price_cross", "threshold": 5, "channels": ["fax"]}, 422),
])
def test_create_rule_validation(client, inst_id, payload, code):
    r = client.post("/v1/alerts", json={"instrument_id": inst_id, **payload})
    assert r.status_code == code
    assert r.json()["error"]["code"] == "validierung"


def test_create_rule_unknown_instrument(client):
    assert client.post("/v1/alerts", json={"kind": "price_cross", "ticker": "NIX", "threshold": 1}).status_code == 404


def test_rule_meta(client):
    m = client.get("/v1/alerts/rules/meta").json()
    assert "price_cross" in m["kinds"] and m["channels"] == ["intern", "email", "push"]


def test_feed_filters_unread_and_detail(client, owner, inst_id):
    _raise(3, user_id=owner, instrument_id=inst_id)
    _raise(1, category="daten", priority="niedrig")
    feed = client.get("/v1/alerts").json()
    assert feed["total"] == 4 and feed["items"][0]["deliveries"][0]["channel"] == "intern"
    assert client.get("/v1/alerts", params={"category": "daten"}).json()["total"] == 1
    assert client.get("/v1/alerts", params={"priority": "niedrig"}).json()["total"] == 1
    assert client.get("/v1/alerts", params={"category": "quatsch"}).status_code == 422
    page = client.get("/v1/alerts", params={"limit": 2}).json()
    assert len(page["items"]) == 2 and page["next_cursor"]

    cnt = client.get("/v1/alerts/unread-count").json()
    assert cnt["count"] == 4 and cnt["by_priority"]["niedrig"] == 1

    aid = [x for x in feed["items"] if x["instrument_id"] == inst_id][0]["id"]
    detail = client.get(f"/v1/alerts/{aid}").json()
    assert detail["data"]["observation"]["data_time"] == "2026-12-18T10:00:00Z"
    assert detail["deliveries"][0]["status"] == "gesendet" and detail["ticker"] == "SAP.DE"
    assert client.post(f"/v1/alerts/{aid}/read").json()["read_at"]
    assert client.get("/v1/alerts/unread-count").json()["count"] == 3
    assert client.get("/v1/alerts", params={"unread": True}).json()["total"] == 3
    assert client.post(f"/v1/alerts/{aid}/read", params={"unread": True}).json()["read_at"] is None
    assert client.post("/v1/alerts/read-all").json()["updated"] == 4
    assert client.get("/v1/alerts/unread-count").json()["count"] == 0
    assert client.get("/v1/alerts/999999").status_code == 404


def test_settings_roundtrip_and_validation(client):
    s = client.get("/v1/alerts/settings").json()
    assert s["delivery"]["email"]["enabled"] is False and "channels" in s
    r = client.put("/v1/alerts/settings", json={"delivery": {
        "email": {"enabled": True, "to": "ich@example.org", "min_priority": "hoch", "smtp_host": "smtp.example.org",
                  "smtp_port": "587", "smtp_from": "mi@example.org"},
        "quiet_hours": {"enabled": True, "start": "22:30", "end": "06:45"},
    }, "early_warning": {"index_drop_pct": 2.5}})
    assert r.status_code == 200, r.text
    b = r.json()
    assert b["delivery"]["email"]["smtp_port"] == 587 and b["delivery"]["quiet_hours"]["start"] == "22:30"
    assert b["early_warning"]["index_drop_pct"] == 2.5
    assert b["channels"]["email"]["ready"] is True and b["channels"]["email"]["password_set"] is False
    for bad in ({"delivery": {"quiet_hours": {"start": "25:00"}}},
                {"delivery": {"email": {"min_priority": "egal"}}},
                {"delivery": {"email": {"to": "keine-adresse"}}},
                {"delivery": {"quiet_hours": {"timezone": "Mars/Olymp"}}},
                {"delivery": {"email": {"geheim": 1}}},
                {"early_warning": {"index_drop_pct": 99}}):
        assert client.put("/v1/alerts/settings", json=bad).status_code == 422, bad


def test_test_message_and_retry(client):
    r = client.post("/v1/alerts/test", json={"channels": ["intern", "email"]})
    assert r.status_code == 200
    st = {d["channel"]: d["status"] for d in r.json()["deliveries"]}
    assert st == {"intern": "gesendet", "email": "unterdrueckt"}  # E-Mail ist standardmäßig aus
    email_id = [d["id"] for d in r.json()["deliveries"] if d["channel"] == "email"][0]
    rr = client.post(f"/v1/alerts/deliveries/{email_id}/retry")
    assert rr.status_code == 200 and rr.json()["status"] == "fehler"  # nicht konfiguriert -> dauerhaft
    intern_id = [d["id"] for d in r.json()["deliveries"] if d["channel"] == "intern"][0]
    assert client.post(f"/v1/alerts/deliveries/{intern_id}/retry").status_code == 409


def test_push_key_and_subscription(client):
    k = client.get("/v1/alerts/push/public-key").json()["public_key"]
    assert k and client.get("/v1/alerts/push/public-key").json()["public_key"] == k
    s = client.get("/v1/alerts/settings").json()
    assert s["vapid_public_key"] == k and "VAPID_PRIVATE" not in str(s)
    sub = {"endpoint": "https://push.example.org/abc123", "keys": {"p256dh": "B" * 87, "auth": "a" * 22}}
    assert client.post("/v1/alerts/push/subscription", json=sub).status_code == 201
    assert client.post("/v1/alerts/push/subscription", json=sub).json()["subscriptions"] == 1
    bad = {**sub, "endpoint": "http://unsicher.example.org/x"}
    assert client.post("/v1/alerts/push/subscription", json=bad).status_code == 422
    assert client.request("DELETE", "/v1/alerts/push/subscription", json={"endpoint": sub["endpoint"]}).json()["ok"]
    with session_scope() as s:
        assert s.scalar(select(PushSubscription)) is None


# --------------------------------------------------------------------------- Watchlists
def test_watchlist_crud_with_quotes(client, inst_id):
    r = client.post("/v1/watchlists", json={"name": "Kernwerte", "description": "DAX-Favoriten",
                                            "options": {"notify_news": True}})
    assert r.status_code == 201, r.text
    wl = r.json()
    wid = wl["id"]
    assert wl["options"]["notify_news"] is True

    it = client.post(f"/v1/watchlists/{wid}/items", json={"ticker": "SAP.DE", "target_price": 120, "note": "Cloud"})
    assert it.status_code == 201, it.text
    d = it.json()
    item = d["items"][0]
    assert item["quote"]["price"] == 100.0 and item["quote"]["freshness"]["status"] == "schluss"
    assert item["target_price"] == 120 and item["note"] == "Cloud"
    roles = {r["params"]["role"] for r in item["rules"]}
    assert roles == {"target", "news"}
    assert client.post(f"/v1/watchlists/{wid}/items", json={"instrument_id": inst_id}).status_code == 409

    lst = client.get("/v1/watchlists").json()
    assert lst["items"][0]["item_count"] == 1
    assert client.get(f"/v1/watchlists/containing/{inst_id}").json()["items"][0]["watchlist_id"] == wid

    # verwaltete Regel: nicht direkt löschbar, aber deaktivierbar
    rid = [r["id"] for r in item["rules"] if r["params"]["role"] == "target"][0]
    assert client.delete(f"/v1/alerts/rules/{rid}").status_code == 409
    assert client.put(f"/v1/alerts/rules/{rid}", json={"threshold": 1}).status_code == 409
    assert client.put(f"/v1/alerts/rules/{rid}", json={"active": False}).json()["active"] is False

    upd = client.put(f"/v1/watchlists/{wid}/items/{item['id']}", json={"target_price": None})
    assert upd.status_code == 200
    assert {r["params"]["role"] for r in upd.json()["items"][0]["rules"]} == {"news"}

    ren = client.put(f"/v1/watchlists/{wid}", json={"name": "Neu", "options": {"notify_news": False}})
    assert ren.json()["name"] == "Neu" and ren.json()["items"][0]["rules"] == []

    assert client.delete(f"/v1/watchlists/{wid}/items/{item['id']}").status_code == 204
    assert client.delete(f"/v1/watchlists/{wid}").status_code == 204
    assert client.get(f"/v1/watchlists/{wid}").status_code == 404
    with session_scope() as s:
        assert s.scalar(select(AlertRule)) is None


def test_watchlist_validation(client):
    assert client.post("/v1/watchlists", json={"name": ""}).status_code == 422
    wid = client.post("/v1/watchlists", json={"name": "A"}).json()["id"]
    assert client.post(f"/v1/watchlists/{wid}/items", json={"ticker": "GIBTSNICHT"}).status_code == 404
    assert client.put(f"/v1/watchlists/{wid}", json={"options": {"earnings_reminder_days": 99}}).status_code == 422


def test_rule_alert_traceable_end_to_end(client, inst_id, ah):
    """Regel anlegen -> Kurs kreuzt -> Job wertet aus -> Alarm mit Regel, Werten, Datenzeit, Zustellungen."""
    from mi.alerts import engine

    rid = client.post("/v1/alerts", json={"kind": "price_cross", "instrument_id": inst_id, "threshold": 105,
                                          "direction": "above"}).json()["id"]
    with session_scope() as s:
        engine.evaluate_all(s)
    with session_scope() as s:
        from mi.models import Instrument

        ah.quote(s, s.get(Instrument, inst_id), 106.0, ref=98.0)
    with session_scope() as s:
        assert engine.evaluate_all(s)["alerts"] == 1
    feed = client.get("/v1/alerts", params={"kind": "price_cross"}).json()["items"]
    det = client.get(f"/v1/alerts/{feed[0]['id']}").json()
    assert det["rule"]["id"] == rid and det["data"]["observation"]["value"] == 106.0
    assert det["data"]["observation"]["provider"] == "testquelle" and det["data_time"]
    with session_scope() as s:
        assert s.scalar(select(AlertDelivery).where(AlertDelivery.alert_id == det["id"])).status == "gesendet"
        assert s.scalar(select(Alert).where(Alert.category == "daten")) is None
