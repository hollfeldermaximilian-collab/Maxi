"""Öffentlicher Live-Stream: Besucher, Lizenz-Schranke, Grenzen, gemeinsamer Verteiler (Hub)."""
import asyncio
import json

from mi import bus
from mi.data.live_access import Viewer
from mi.db import session_scope
from mi.testing import make_instrument, make_quote
from mi_api.routers.stream import hub_stream
from mi_api.streamhub import StreamHub, Subscriber


def _events(text: str) -> list[dict]:
    out = []
    for block in text.strip().split("\n\n"):
        ev = {"event": "message"}
        for line in block.splitlines():
            if line.startswith(":") or line.startswith("retry:"):
                continue
            k, _, v = line.partition(": ")
            ev[k] = v
        if "data" in ev:
            ev["data"] = json.loads(ev["data"])
            out.append(ev)
    return out


def _two_quotes():
    with session_scope() as s:
        a = make_instrument(s, "DEMO-A")  # synthetisch (Lizenz demo) → öffentlich sichtbar
        make_quote(s, a, 50.0, 49.0)
        b = make_instrument(s, "SAP.DE")
        make_quote(s, b, 100.0, 99.0, provider="yahoo_public", license="unofficial")  # nur Eigentümer
        return a.id, b.id


def test_visitor_gets_public_channels_and_redacted_unlicensed_quotes(anon, monkeypatch):
    monkeypatch.delenv("PUBLIC_DISPLAY_PROVIDERS", raising=False)
    a, b = _two_quotes()
    r = anon.get(f"/v1/stream?channels=quotes,alerts,system,portfolio&ids={a},{b}&once=true")
    assert r.status_code == 200
    snap = _events(r.text)[0]
    assert snap["event"] == "snapshot"
    data = snap["data"]
    assert data["channels"] == ["quotes", "system"] and data["viewer"] == "besucher"
    assert data["quotes"][str(a)]["price"] == 50.0
    red = data["quotes"][str(b)]
    assert red["restricted"] is True and red["price"] is None and red["freshness"]["status"] == "nicht_lizenziert"
    assert data["data_status"]["status"] == "unbekannt"
    seq0 = data["seq"]
    with session_scope() as s:
        q_ok = bus.publish(s, "quotes", {"instrument_id": a, "price": 51.0,
                                         "freshness": {"provider": "synthetic", "license": "demo"}})
        q_red = bus.publish(s, "quotes", {"instrument_id": b, "price": 101.0,
                                          "freshness": {"provider": "yahoo_public", "license": "unofficial"}})
        bus.publish(s, "alerts", {"id": 1, "title": "privat"})
        bus.publish(s, "alerts", {"id": 2, "title": "fremd", "user_id": 99})
        bus.publish(s, "system", {"type": "bericht"})
        pub = bus.publish(s, "system", {"type": "daten_status", "audience": "public", "status": "ok"})
    r = anon.get(f"/v1/stream?channels=quotes,alerts,system&ids={a},{b}&once=true&since={seq0}")
    evs = _events(r.text)
    assert [int(e["id"]) for e in evs] == [q_ok, q_red, pub]
    red_ev = evs[1]["data"]["data"]  # unlizenziert: nur geschwärzt, Wert wird nie übertragen
    assert red_ev["restricted"] is True and red_ev["price"] is None and "101" not in r.text
    assert red_ev["freshness"]["status"] == "nicht_lizenziert"


def test_snapshot_carries_sse_id_for_native_resume(anon):
    """Bricht die Verbindung vor dem ersten Ereignis ab, setzt der Browser per Last-Event-ID am Snapshot fort."""
    with session_scope() as s:
        head = bus.publish(s, "system", {"type": "bericht"})
    snap = _events(anon.get("/v1/stream?channels=system&once=true").text)[0]
    assert snap["event"] == "snapshot" and snap["id"] == str(head) and snap["data"]["seq"] == head
    with session_scope() as s:
        nxt = bus.publish(s, "system", {"type": "daten_status", "audience": "public", "status": "ok"})
    r = anon.get("/v1/stream?channels=system&once=true", headers={"Last-Event-ID": str(head)})
    assert [int(e["id"]) for e in _events(r.text)] == [nxt]


def test_owner_sees_unofficial_quotes(client):
    a, b = _two_quotes()
    data = _events(client.get(f"/v1/stream?channels=quotes&ids={a},{b}&once=true").text)[0]["data"]
    assert data["viewer"] == "eigentuemer" and data["quotes"][str(b)]["price"] == 100.0


def test_catch_up_keeps_only_newest_quote_per_instrument(client):
    a, _ = _two_quotes()
    seq0 = _events(client.get(f"/v1/stream?channels=quotes,alerts&ids={a}&once=true").text)[0]["data"]["seq"]
    with session_scope() as s:
        bus.publish(s, "quotes", {"instrument_id": a, "price": 1.0})
        al = bus.publish(s, "alerts", {"id": 1})
        last = bus.publish(s, "quotes", {"instrument_id": a, "price": 3.0})
    evs = _events(client.get(f"/v1/stream?channels=quotes,alerts&ids={a}&once=true&since={seq0}").text)
    assert [int(e["id"]) for e in evs] == [al, last] and evs[1]["data"]["data"]["price"] == 3.0


def test_rest_quotes_and_data_status_public(anon, monkeypatch):
    monkeypatch.delenv("PUBLIC_DISPLAY_PROVIDERS", raising=False)
    a, b = _two_quotes()
    r = anon.get(f"/v1/stream/quotes?ids={a},{b}")
    assert r.status_code == 200
    q = r.json()["quotes"]
    assert q[str(a)]["price"] == 50.0 and q[str(b)]["restricted"] is True
    assert anon.get("/v1/stream/data-status").json()["status"] == "unbekannt"
    assert anon.get("/v1/stream/status").status_code == 401


def test_status_admin_only(client):
    r = client.get("/v1/stream/status")
    assert r.status_code == 200 and "hub" in r.json() and "data_health" in r.json()


def test_connection_limits(anon, monkeypatch):
    monkeypatch.setenv("STREAM_MAX_PER_IP", "0")
    r = anon.get("/v1/stream?channels=quotes")
    assert r.status_code == 429 and r.json()["error"]["code"] == "zu_viele_verbindungen"
    monkeypatch.setenv("STREAM_MAX_PER_IP", "5")
    monkeypatch.setenv("STREAM_MAX_CONNECTIONS", "0")
    assert anon.get("/v1/stream?channels=quotes").status_code == 503


def test_unknown_channel_still_rejected_for_visitors(anon):
    assert anon.get("/v1/stream?channels=geheim&once=true").status_code == 422


# ------------------------------------------------------------------ gemeinsamer Verteiler
async def _collect(gen, n_events: int, timeout: float = 5.0) -> list[dict]:
    got: list[dict] = []
    buf = ""

    async def run():
        nonlocal buf
        async for chunk in gen:
            buf += chunk
            got[:] = _events(buf)
            if len(got) >= n_events:
                return

    await asyncio.wait_for(run(), timeout)
    return got


def test_hub_delivers_live_events_to_many_subscribers(engine):
    a, _ = _two_quotes()

    async def scenario():
        hub = StreamHub(poll_seconds=0.02)
        viewers = [Viewer(), Viewer(user_id=1, role="owner")]
        subs = [Subscriber(viewer=v, channels={"quotes", "system", "alerts"} if v.privileged else {"quotes", "system"},
                           ids={a}, ip="10.0.0.1") for v in viewers]
        gens = [hub_stream(None, hub, v, s, [a], None) for v, s in zip(viewers, subs, strict=True)]
        firsts = [await g.__anext__() for g in gens]  # Registrierung + Snapshot
        assert all("event: snapshot" in f for f in firsts)
        assert hub.snapshot_stats()["subscribers"] == 2 and hub.by_ip["10.0.0.1"] == 2

        def publish():
            with session_scope() as s:
                bus.publish(s, "quotes", {"instrument_id": a, "price": 52.0})
                bus.publish(s, "alerts", {"id": 5})

        await asyncio.to_thread(publish)
        visitor = await _collect(gens[0], 1)
        owner = await _collect(gens[1], 2)
        assert [e["data"]["channel"] for e in visitor] == ["quotes"]
        assert [e["data"]["channel"] for e in owner] == ["quotes", "alerts"]
        for g in gens:
            await g.aclose()
        assert hub.snapshot_stats()["subscribers"] == 0 and not hub.by_ip
        assert hub.stats["polls"] >= 1 and hub.stats["errors"] == 0
        if hub._task:
            hub._task.cancel()

    asyncio.run(scenario())


def test_hub_redacts_unlicensed_quotes_once_and_filters_private_by_user(engine):
    a, b = _two_quotes()

    async def scenario():
        hub = StreamHub(poll_seconds=0.02)
        member = Viewer(user_id=7, role="user")
        owner = Viewer(user_id=1, role="owner")
        subs = [Subscriber(viewer=v, channels={"quotes", "alerts"}, ids={a, b}) for v in (member, owner)]
        gens = [hub_stream(None, hub, v, s, [a, b], None) for v, s in zip((member, owner), subs, strict=True)]
        for g in gens:
            await g.__anext__()

        def publish(price):
            with session_scope() as s:
                bus.publish(s, "quotes", {"instrument_id": b, "price": price,
                                          "freshness": {"provider": "yahoo_public", "license": "unofficial"}})

        await asyncio.to_thread(publish, 101.0)
        m1 = await _collect(gens[0], 1)
        await asyncio.to_thread(publish, 102.0)  # weiterhin gesperrt → für das Mitglied nichts Neues
        with session_scope() as s:
            bus.publish(s, "alerts", {"id": 1, "user_id": 7, "title": "eigener Alarm"})
            bus.publish(s, "alerts", {"id": 2, "user_id": 8, "title": "fremder Alarm"})
            bus.publish(s, "alerts", {"id": 3, "title": "Systemalarm"})
        m2 = await _collect(gens[0], 1)
        o = await _collect(gens[1], 2)  # Eigentümer las noch nicht: 101 durch 102 ersetzt (neuester Stand)
        assert m1[0]["data"]["data"]["restricted"] is True and m1[0]["data"]["data"]["price"] is None
        assert [(e["data"]["channel"], e["data"]["data"].get("id")) for e in m2] == [("alerts", 1)]
        assert [e["data"]["data"].get("price") for e in o if e["data"]["channel"] == "quotes"] == [102.0]
        # persönliche Alarme anderer Nutzer gehen auch an den Eigentümer nicht; ohne user_id = Eigentümer
        assert [e["data"]["data"]["id"] for e in o if e["data"]["channel"] == "alerts"] == [3]
        for g in gens:
            await g.aclose()
        if hub._task:
            hub._task.cancel()

    asyncio.run(scenario())


def test_hub_reconnect_from_ring_without_db_gap(engine):
    a, _ = _two_quotes()

    async def scenario():
        hub = StreamHub(poll_seconds=0.02)
        sub = Subscriber(viewer=Viewer(user_id=1, role="owner"), channels={"quotes", "alerts"}, ids={a})
        gen = hub_stream(None, hub, sub.viewer, sub, [a], None)
        snap = _events(await gen.__anext__())[0]["data"]
        seq0 = snap["seq"]

        def publish():
            with session_scope() as s:
                return [bus.publish(s, "alerts", {"id": i}) for i in range(3)]

        seqs = await asyncio.to_thread(publish)
        await _collect(gen, 3)
        await gen.aclose()
        # neuer Client mit Last-Event-ID = seq0 → Nachholen aus dem Ring
        sub2 = Subscriber(viewer=sub.viewer, channels={"quotes", "alerts"}, ids={a})
        gen2 = hub_stream(None, hub, sub2.viewer, sub2, [a], seq0)
        first = _events(await gen2.__anext__())
        assert [int(e["id"]) for e in first] == seqs
        await gen2.aclose()
        if hub._task:
            hub._task.cancel()

    asyncio.run(scenario())
