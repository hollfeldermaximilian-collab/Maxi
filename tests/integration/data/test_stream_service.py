"""Stream-Dienst Ende-zu-Ende gegen einen lokalen WebSocket-Server im Twelve-Data-Protokoll.

Prüft: Verbindung, Abo, Heartbeat, Ticks → Kurs + Ereignis im Sekundentakt, Wiederverbindung nach
Abbruch, Lease (nur eine aktive Instanz), Status ohne Schlüssel. Kein Netzwerkzugriff nach außen.
"""
import asyncio
import json
import time

import websockets
from mi import bus
from mi.data.live import InstMeta
from mi.db import session_scope
from mi.models import Quote, StreamEvent
from mi.providers.streaming.twelvedata_ws import TwelveDataStream
from mi.testing import make_instrument
from mi.util import utcnow
from mi_worker.stream_service import ConnPlan, Plan, StreamService, build_plan, load_status


def _btc():
    with session_scope() as s:
        inst = make_instrument(s, "BTC-USD", asset_class="crypto", mic=None, currency="USD")
        return inst.id


def test_end_to_end_ticks_reconnect_and_status(engine):
    iid = _btc()
    seen: list[dict] = []
    connections = {"n": 0}

    errors: list[str] = []

    async def handler(ws):
        try:
            await _handle(ws)
        except websockets.ConnectionClosed:
            pass
        except Exception as exc:  # noqa: BLE001 – im Test sichtbar machen
            errors.append(repr(exc))
            raise

    async def _handle(ws):
        connections["n"] += 1
        async for msg in ws:
            d = json.loads(msg)
            seen.append(d)
            if d.get("action") == "subscribe":
                await ws.send(json.dumps({"event": "subscribe-status", "status": "ok",
                                          "success": [{"symbol": "BTC/USD"}], "fails": []}))
                ts = int(time.time())
                for i in range(5):
                    await ws.send(json.dumps({"event": "price", "symbol": "BTC/USD", "timestamp": ts,
                                              "price": 87000 + i, "currency": "USD"}))
                if connections["n"] == 1:
                    await asyncio.sleep(0.6)
                    await ws.close()  # Abbruch → Dienst muss neu verbinden
                    return

    async def scenario():
        server = await websockets.serve(handler, "127.0.0.1", 0)
        port = server.sockets[0].getsockname()[1]

        class LocalTD(TwelveDataStream):
            heartbeat_seconds = 0.2

            def url(self):
                return f"ws://127.0.0.1:{port}/v1/quotes/price?apikey={self.api_key}"

        def builder(db, now):
            plan = Plan(kind="anbieter", provider="twelvedata", license="commercial")
            plan.conns.append(ConnPlan(key="twelvedata", adapter=LocalTD("geheim-xyz"), symbols={"BTC/USD": iid}))
            plan.meta[iid] = InstMeta(asset_class="crypto", cal_mic="CRYPTO", currency="USD", delay_minutes=0)
            return plan

        svc = StreamService(flush_seconds=0.2, plan_builder=builder)
        seq0 = await asyncio.to_thread(lambda: _latest())
        task = asyncio.create_task(svc.main())
        try:
            deadline = time.monotonic() + 8
            while time.monotonic() < deadline:
                await asyncio.sleep(0.2)
                beat = any(d.get("action") == "heartbeat" for d in seen)
                if connections["n"] >= 2 and beat and await asyncio.to_thread(_price, iid) == 87004:
                    break
            assert await asyncio.to_thread(_price, iid) == 87004
            assert connections["n"] >= 2, "keine Wiederverbindung"
            assert sum(1 for d in seen if d.get("action") == "subscribe") >= 2
            assert any(d.get("action") == "heartbeat" for d in seen)
            n_events = await asyncio.to_thread(_quote_events, seq0)
            assert 1 <= n_events <= 4  # 5+5 Ticks, aber höchstens ein Ereignis je Flush
            svc._write_status()
            st = await asyncio.to_thread(_status)
            assert st["leader"] and st["provider"] == "twelvedata" and st["connections"][0]["reconnects"] >= 1
            assert "geheim-xyz" not in json.dumps(st)
            assert not errors, errors
        finally:
            svc._stop.set()
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
            server.close()
            await server.wait_closed()

    asyncio.run(scenario())


def _latest():
    with session_scope() as s:
        return bus.latest_seq(s)


def _price(iid):
    with session_scope() as s:
        q = s.get(Quote, iid)
        return q.price if q else None


def _quote_events(seq0):
    with session_scope() as s:
        return s.query(StreamEvent).filter(StreamEvent.seq > seq0, StreamEvent.channel == "quotes").count()


def _status():
    with session_scope() as s:
        return load_status(s)


def test_only_one_leader(engine):
    a, b = StreamService(), StreamService()
    assert a._lease() and not b._lease() and a._lease()
    a._release()
    assert b._lease()


def test_plan_without_keys_is_idle_and_demo_is_synthetic(engine, monkeypatch):
    with session_scope() as s:
        plan = build_plan(s, utcnow(), secret=lambda name: None, settings={"stream_provider": "auto"})
        assert plan.kind == "kein_schluessel" and not plan.conns
        plan = build_plan(s, utcnow(), secret=lambda name: "k", settings={"stream_provider": "aus"})
        assert plan.kind == "aus"
    from mi.data import demo

    monkeypatch.setattr("mi.data.settings.demo_mode", lambda: True)
    with session_scope() as s:
        demo.ensure(s, days=5)
        demo.tick(s)
    with session_scope() as s:
        plan = build_plan(s, utcnow(), secret=lambda name: None, settings={"stream_max_symbols": 3})
        assert plan.kind == "demo" and plan.provider == "synthetic" and plan.license == "demo"
        assert 0 < len(plan.conns[0].symbols) <= 3 and all(k.startswith("DEMO-") for k in plan.conns[0].symbols)


def test_plan_twelvedata_only_open_markets(engine):
    with session_scope() as s:
        make_instrument(s, "BTC-USD", asset_class="crypto", mic=None, currency="USD")
        make_instrument(s, "EURUSD", asset_class="fx", mic=None, currency="USD")
        make_instrument(s, "SAP.DE", mic="XETR")
    from datetime import datetime

    sat = datetime(2026, 12, 19, 12)  # Samstag: nur Krypto offen
    with session_scope() as s:
        plan = build_plan(s, sat, secret=lambda n: "k" if n == "TWELVEDATA_API_KEY" else None,
                          settings={"stream_provider": "auto", "stream_max_symbols": 10})
        assert plan.kind == "anbieter" and set(plan.conns[0].symbols) == {"BTC/USD"}
    wed = datetime(2026, 12, 16, 10)
    with session_scope() as s:
        plan = build_plan(s, wed, secret=lambda n: "k" if n == "TWELVEDATA_API_KEY" else None,
                          settings={"stream_provider": "auto", "stream_max_symbols": 10})
        assert set(plan.conns[0].symbols) == {"BTC/USD", "EUR/USD", "SAP:XETR"}
        plan = build_plan(s, wed, secret=lambda n: "k" if n == "POLYGON_API_KEY" else None,
                          settings={"stream_provider": "auto", "stream_max_symbols": 10})
        keys = {c.key for c in plan.conns}
        assert keys == {"massive:forex", "massive:crypto"}  # SAP.DE gibt es bei Massive nicht
