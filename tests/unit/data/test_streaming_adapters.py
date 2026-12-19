"""Stream-Adapter gegen dokumentierte Beispielnachrichten (nicht live getestet)."""
import json
from datetime import datetime
from pathlib import Path

from mi.providers.streaming.base import Tick, sanitize
from mi.providers.streaming.demo import DemoTicker
from mi.providers.streaming.massive_ws import MassiveStream
from mi.providers.streaming.twelvedata_ws import TwelveDataStream

FIX = Path(__file__).resolve().parents[2] / "fixtures" / "streaming"


def _lines(name):
    return [ln for ln in (FIX / name).read_text().splitlines() if ln.strip()]


def test_twelvedata_messages_and_parse():
    ad = TwelveDataStream("geheim123")
    assert ad.url().endswith("apikey=geheim123")
    assert ad.subscribe_messages(["AAPL", "SAP:XETR"]) == [
        {"action": "subscribe", "params": {"symbols": "AAPL,SAP:XETR"}}]
    assert ad.heartbeat_message() == {"action": "heartbeat"}
    assert len(ad.subscribe_messages([f"S{i}" for i in range(250)])) == 3
    res = [ad.parse(x) for x in _lines("twelvedata_ws.jsonl")]
    assert ("subscribed", "AAPL,SAP") in res[0].control and ("subscribe_failed", "NIX") in res[0].control
    aapl = res[1].ticks[0]
    assert aapl.symbol == "AAPL" and aapl.price == 201.25 and aapl.event_time == datetime(2026, 12, 16, 14, 35)
    assert aapl.day_volume == 1523400 and aapl.exchange == "XNAS"
    sap = res[2].ticks[0]
    assert sap.bid == 212.35 and sap.ask == 212.45 and sap.currency == "EUR"
    assert res[3].ticks[0].symbol == "EUR/USD"
    assert res[4].ticks[0].currency == "GBp"
    assert not res[5].ticks and not res[5].control
    assert res[6].control[0][0] == "auth_failed"
    assert ad.parse("kein json").ticks == [] and ad.parse('{"event":"price","symbol":"X","price":-1}').control


def test_twelvedata_resolves_exchange_suffix():
    subs = {"AAPL": 1, "SAP:XETR": 2, "EUR/USD": 3}
    t = Tick(symbol="SAP", price=1.0, event_time=datetime(2026, 12, 16), exchange="XETR")
    assert TwelveDataStream.resolve(t, subs) == 2
    assert TwelveDataStream.resolve(Tick(symbol="SAP", price=1.0, event_time=datetime(2026, 12, 16)), subs) == 2
    assert TwelveDataStream.resolve(Tick(symbol="AAPL", price=1.0, event_time=datetime(2026, 12, 16)), subs) == 1
    assert TwelveDataStream.resolve(Tick(symbol="MSFT", price=1.0, event_time=datetime(2026, 12, 16)), subs) is None


def test_massive_messages_and_parse():
    st = MassiveStream("k3y", "stocks")
    assert st.url() == "wss://delayed.massive.com/stocks" and st.delay_minutes("stock", "US") == 15
    assert MassiveStream("k3y", "stocks", realtime=True).url() == "wss://socket.massive.com/stocks"
    assert MassiveStream("k3y", "forex").url() == "wss://socket.massive.com/forex"
    assert st.auth_messages() == [{"action": "auth", "params": "k3y"}] and st.needs_auth_ack
    assert st.subscribe_messages(["AAPL", "BRK.B"]) == [{"action": "subscribe", "params": "A.AAPL,A.BRK.B"}]
    assert st.symbol_for("BRK-B", "stock", "US", "XNYS") == "BRK.B" and st.symbol_for("SAP.DE", "stock", "DE", "XETR") is None
    fx, cr = MassiveStream("k", "forex"), MassiveStream("k", "crypto")
    assert fx.symbol_for("EURUSD", "fx", None, None) == "EUR/USD" and fx.subscribe_messages(["EUR/USD"])[0]["params"] == "C.EUR/USD"
    assert cr.symbol_for("BTC-USD", "crypto", None, None) == "BTC-USD" and cr.subscribe_messages(["BTC-USD"])[0]["params"] == "XT.BTC-USD"
    res = [st.parse(x) for x in _lines("massive_ws.jsonl")]
    assert res[0].control == [("info", "connected")]
    assert res[1].control[0][0] == "auth_ok" and res[2].control[0][0] == "subscribed"
    a = res[3].ticks[0]
    assert (a.symbol, a.price, a.high, a.low, a.first, a.size, a.day_volume, a.open_day) == (
        "AAPL", 201.3, 201.35, 201.05, 201.1, 2300, 15234000, 199.8)
    assert a.event_time == datetime(2026, 12, 16, 14, 35)
    c = res[4].ticks[0]
    assert c.symbol == "EUR/USD" and abs(c.price - 1.1712) < 1e-9 and c.bid == 1.1711 and "geldbrief_mitte" in c.flags
    x = res[5].ticks[0]
    assert x.symbol == "BTC-USD" and x.price == 87250.5 and x.event_time == datetime(2026, 12, 16, 10, 30, 2)
    assert res[6].control[0][0] == "auth_failed"


def test_secrets_never_in_messages():
    msg = "InvalidStatus: wss://ws.twelvedata.com/v1/quotes/price?apikey=geheim123 HTTP 401"
    assert "geheim123" not in sanitize(msg, "geheim123")
    assert json.dumps(TwelveDataStream("geheim123").subscribe_messages(["AAPL"])).find("geheim") == -1


def test_demo_ticker_is_synthetic_random_walk():
    d = DemoTicker(seed=1)
    now = datetime(2026, 12, 16, 10)
    t1 = d.step({"DEMO-A": (100.0, "stock")}, now)[0]
    t2 = d.step({"DEMO-A": (100.0, "stock")}, now)[0]
    assert "demo" in t1.flags and 95 < t1.price < 105 and t2.price != 100.0 and d.provider == "synthetic"
