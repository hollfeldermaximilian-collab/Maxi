"""Twelve Data WebSocket (Echtzeit-Preise) – nicht live getestet, gegen Doku-Beispiele geprüft.

Protokoll (twelvedata.com/docs#websocket):
* URL: wss://ws.twelvedata.com/v1/quotes/price?apikey=KEY
* Abo:   {"action": "subscribe",   "params": {"symbols": "AAPL,EUR/USD,SAP:XETR"}}
* Ende:  {"action": "unsubscribe", "params": {"symbols": "..."}}
* Heartbeat: {"action": "heartbeat"} etwa alle 10 s (sonst trennt der Server)
* Antworten: {"event": "subscribe-status", "status": "ok", "success": [...], "fails": [...]}
             {"event": "price", "symbol": "AAPL", "currency": "USD", "exchange": "NASDAQ", "mic_code": "XNAS",
              "type": "Common Stock", "timestamp": 1700000000, "price": 189.5, "day_volume": 123, "bid":…, "ask":…}
             {"event": "heartbeat", "status": "ok"}
WebSocket-Zugang und Symbolanzahl hängen vom Tarif ab (WS-Credits). Verzögerung lt. Entitlement.
"""
from __future__ import annotations

from ..twelvedata import symbol_for as rest_symbol_for
from .base import ParseResult, StreamAdapter, Tick, fnum, from_unix, loads

URL = "wss://ws.twelvedata.com/v1/quotes/price"


class TwelveDataStream(StreamAdapter):
    provider = "twelvedata"
    label = "Twelve Data (WebSocket)"
    heartbeat_seconds = 10.0
    max_symbols = 500

    def __init__(self, api_key: str):
        self.api_key = api_key

    def url(self) -> str:
        return f"{URL}?apikey={self.api_key}"

    def subscribe_messages(self, symbols: list[str]) -> list[dict]:
        return [{"action": "subscribe", "params": {"symbols": ",".join(chunk)}} for chunk in _chunks(symbols, 100)]

    def unsubscribe_messages(self, symbols: list[str]) -> list[dict]:
        return [{"action": "unsubscribe", "params": {"symbols": ",".join(chunk)}} for chunk in _chunks(symbols, 100)]

    def heartbeat_message(self) -> dict:
        return {"action": "heartbeat"}

    def symbol_for(self, ticker, asset_class, region, mic):
        return rest_symbol_for(ticker, asset_class, region, mic)

    def parse(self, raw) -> ParseResult:
        res = ParseResult()
        data = loads(raw)
        items = data if isinstance(data, list) else [data]
        for d in items:
            if not isinstance(d, dict):
                continue
            ev = d.get("event")
            if ev == "price":
                price = fnum(d.get("price"))
                et = from_unix(d.get("timestamp"))
                sym = d.get("symbol")
                if price is None or price <= 0 or et is None or not sym:
                    res.control.append(("error", "ungueltiger_preis"))
                    continue
                res.ticks.append(Tick(symbol=str(sym), price=price, event_time=et,
                                      exchange=d.get("mic_code") or d.get("exchange"), currency=d.get("currency"),
                                      day_volume=fnum(d.get("day_volume")), bid=fnum(d.get("bid")),
                                      ask=fnum(d.get("ask"))))
            elif ev == "subscribe-status":
                ok = [s.get("symbol") for s in d.get("success") or [] if isinstance(s, dict)]
                fails = [s.get("symbol") for s in d.get("fails") or [] if isinstance(s, dict)]
                if ok:
                    res.control.append(("subscribed", ",".join(str(x) for x in ok)))
                if fails or d.get("status") == "error":
                    res.control.append(("subscribe_failed", ",".join(str(x) for x in fails) or "abo_fehler"))
            elif ev == "heartbeat":
                if d.get("status") not in (None, "ok"):
                    res.control.append(("error", "heartbeat"))
            elif d.get("status") == "error" or ev == "error":
                msg = str(d.get("message") or "fehler")[:200]
                kind = "auth_failed" if any(w in msg.lower() for w in ("api key", "apikey", "unauthor")) else "error"
                res.control.append((kind, msg))
        return res

    @staticmethod
    def resolve(tick: Tick, subscribed: dict[str, int]) -> int | None:
        """Ordnet ein Preis-Ereignis dem abonnierten Symbol zu (SAP:XETR kommt als symbol SAP, mic XETR)."""
        if tick.symbol in subscribed:
            return subscribed[tick.symbol]
        if tick.exchange and f"{tick.symbol}:{tick.exchange}" in subscribed:
            return subscribed[f"{tick.symbol}:{tick.exchange}"]
        cands = [iid for s, iid in subscribed.items() if s.split(":", 1)[0] == tick.symbol]
        return cands[0] if len(cands) == 1 else None


def _chunks(items: list[str], n: int):
    for i in range(0, len(items), n):
        yield items[i:i + n]
