"""Massive (ehem. Polygon.io) WebSocket – nicht live getestet, gegen Doku-Beispiele geprüft.

Protokoll (massive.com/docs/websocket):
* Cluster je Anlageklasse: stocks, forex, crypto. Aktien verzögert (15 min) unter
  wss://delayed.massive.com/stocks, Echtzeit unter wss://socket.massive.com/<cluster>.
* Anmeldung: {"action": "auth", "params": "KEY"} → [{"ev":"status","status":"auth_success",...}]
* Abo:       {"action": "subscribe", "params": "A.AAPL,A.MSFT"}   (A = Sekunden-Aggregate)
             Devisen: "C.EUR/USD" (Geld/Brief), Krypto: "XT.BTC-USD" (Trades)
* Nachrichten kommen als JSON-Array:
  Aktien A  {"ev":"A","sym":"AAPL","v":…,"av":…,"op":…,"vw":…,"o":…,"c":…,"h":…,"l":…,"a":…,"s":ms,"e":ms}
  Devisen C {"ev":"C","p":"EUR/USD","a":ask,"b":bid,"t":ms}
  Krypto XT {"ev":"XT","pair":"BTC-USD","p":price,"s":size,"t":ms}
Kurs bei Devisen = Mitte aus Geld und Brief (gekennzeichnet). Tarif/Lizenz bestimmt die Verfügbarkeit.
"""
from __future__ import annotations

from .base import ParseResult, StreamAdapter, Tick, fnum, from_unix, loads

DELAYED = "wss://delayed.massive.com"
REALTIME = "wss://socket.massive.com"
CLUSTERS = ("stocks", "forex", "crypto")


def cluster_for(asset_class: str | None) -> str | None:
    if asset_class in ("stock", "etf"):
        return "stocks"
    if asset_class == "fx":
        return "forex"
    if asset_class == "crypto":
        return "crypto"
    return None


class MassiveStream(StreamAdapter):
    provider = "polygon"
    label = "Massive (WebSocket)"
    needs_auth_ack = True
    max_symbols = 1000

    def __init__(self, api_key: str, cluster: str = "stocks", realtime: bool = False):
        if cluster not in CLUSTERS:
            raise ValueError(f"unbekannter Cluster {cluster!r}")
        self.api_key = api_key
        self.cluster = cluster
        self.realtime = realtime or cluster != "stocks"  # verzögert gibt es nur für Aktien
        self.label = f"Massive {cluster} ({'Echtzeit' if self.realtime else '15 min verzögert'})"

    def url(self) -> str:
        return f"{REALTIME if self.realtime else DELAYED}/{self.cluster}"

    def auth_messages(self) -> list[dict]:
        return [{"action": "auth", "params": self.api_key}]

    def _channel(self, symbol: str) -> str:
        return {"stocks": "A", "forex": "C", "crypto": "XT"}[self.cluster] + "." + symbol

    def subscribe_messages(self, symbols: list[str]) -> list[dict]:
        return [{"action": "subscribe", "params": ",".join(self._channel(s) for s in symbols[i:i + 200])}
                for i in range(0, len(symbols), 200)]

    def unsubscribe_messages(self, symbols: list[str]) -> list[dict]:
        return [{"action": "unsubscribe", "params": ",".join(self._channel(s) for s in symbols[i:i + 200])}
                for i in range(0, len(symbols), 200)]

    def delay_minutes(self, asset_class, region) -> int | None:
        return 0 if self.realtime else 15

    def symbol_for(self, ticker, asset_class, region, mic):
        if cluster_for(asset_class) != self.cluster:
            return None
        if self.cluster == "stocks":
            return ticker.replace("-", ".") if region == "US" else None
        if self.cluster == "forex":
            return f"{ticker[:3]}/{ticker[3:]}" if len(ticker) == 6 else None
        return ticker if "-" in ticker else None

    def parse(self, raw) -> ParseResult:
        res = ParseResult()
        data = loads(raw)
        items = data if isinstance(data, list) else [data]
        for d in items:
            if not isinstance(d, dict):
                continue
            ev = d.get("ev")
            if ev == "status":
                st = str(d.get("status") or "")
                msg = str(d.get("message") or "")[:200]
                if st == "auth_success":
                    res.control.append(("auth_ok", msg))
                elif st in ("auth_failed", "auth_timeout"):
                    res.control.append(("auth_failed", msg or st))
                elif st == "success" and msg.startswith("subscribed"):
                    res.control.append(("subscribed", msg))
                elif st == "error":
                    res.control.append(("error", msg))
                else:
                    res.control.append(("info", st))
            elif ev in ("A", "AM"):
                c = fnum(d.get("c"))
                et = from_unix(d.get("e") or d.get("s"), ms=True)
                if c is None or c <= 0 or et is None or not d.get("sym"):
                    continue
                res.ticks.append(Tick(symbol=str(d["sym"]), price=c, event_time=et, high=fnum(d.get("h")),
                                      low=fnum(d.get("l")), first=fnum(d.get("o")), size=fnum(d.get("v")),
                                      day_volume=fnum(d.get("av")), open_day=fnum(d.get("op"))))
            elif ev == "C":
                a, b = fnum(d.get("a")), fnum(d.get("b"))
                et = from_unix(d.get("t"), ms=True)
                if a is None or b is None or a <= 0 or b <= 0 or et is None or not d.get("p"):
                    continue
                res.ticks.append(Tick(symbol=str(d["p"]), price=(a + b) / 2.0, event_time=et, bid=b, ask=a,
                                      flags=("geldbrief_mitte",)))
            elif ev == "XT":
                p = fnum(d.get("p"))
                et = from_unix(d.get("t"), ms=True)
                if p is None or p <= 0 or et is None or not d.get("pair"):
                    continue
                res.ticks.append(Tick(symbol=str(d["pair"]), price=p, event_time=et, size=fnum(d.get("s"))))
        return res
