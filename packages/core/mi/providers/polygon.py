"""Massive (ehem. Polygon.io) – US-Tagesaggregate, Vortagesschluss, Splits, Dividenden, Tickerdetails.

Schlüssel: POLYGON_API_KEY. Free-Tarif: nur Tagesendwerte, 5 Aufrufe/Minute.
Basis-URL über Einstellung `data.polygon_base_url` änderbar (Umzug auf api.massive.com).
"""
from __future__ import annotations

from datetime import date

from .. import settings_store
from ..util import from_ts, num
from .base import HttpProvider

NAME = "polygon"
DEFAULT_BASE = "https://api.polygon.io"


class Polygon(HttpProvider):
    name = NAME
    per_minute = 5.0
    key_secret = "POLYGON_API_KEY"

    def base(self) -> str:
        try:
            return (settings_store.get("data") or {}).get("polygon_base_url") or DEFAULT_BASE
        except Exception:  # pragma: no cover
            return DEFAULT_BASE

    def headers(self) -> dict[str, str]:
        key = self.api_key()
        return {"Authorization": f"Bearer {key}"} if key else {}

    def call(self, path: str, params: dict | None = None):
        self.require_key()
        return self.get(f"{self.base()}{path}", params or {})


client = Polygon()


def symbol_for(ticker: str, asset_class: str | None, region: str | None, mic: str | None = None) -> str | None:
    if asset_class in ("stock", "etf") and region == "US":
        return ticker.replace("-", ".")
    if asset_class == "fx" and len(ticker) == 6:
        return f"C:{ticker}"
    if asset_class == "crypto" and "-" in ticker:
        b, q = ticker.split("-", 1)
        return f"X:{b}{q}"
    return None


def parse_aggs(d: dict) -> list[dict]:
    out = []
    for r in (d or {}).get("results") or []:
        c = num(r.get("c"))
        if c is None:
            continue
        out.append({"ts": from_ts((r.get("t") or 0) / 1000.0), "open": num(r.get("o")), "high": num(r.get("h")),
                    "low": num(r.get("l")), "close": c, "adj_close": None, "volume": num(r.get("v")),
                    "vwap": num(r.get("vw"))})
    out.sort(key=lambda b: b["ts"])
    return out


def parse_prev(d: dict) -> dict | None:
    bars = parse_aggs(d)
    if not bars:
        return None
    b = bars[-1]
    # Vortagesschluss: Tageskerze (Beginn 00:00 ET → in UTC 04/05:00); Ereigniszeit = Kerzenbeginn
    return {"price": b["close"], "open": b["open"], "day_high": b["high"], "day_low": b["low"],
            "volume": b["volume"], "event_time": b["ts"], "eod_only": True}


def parse_splits(d: dict) -> list[dict]:
    out = []
    for r in (d or {}).get("results") or []:
        sf, st = num(r.get("split_from")), num(r.get("split_to"))
        if not r.get("execution_date") or not sf or not st:
            continue
        out.append({"kind": "split", "ex_date": date.fromisoformat(r["execution_date"]), "value": st / sf,
                    "details": {"split_from": sf, "split_to": st}})
    return out


def parse_dividends(d: dict) -> list[dict]:
    out = []
    for r in (d or {}).get("results") or []:
        amt = num(r.get("cash_amount"))
        if not r.get("ex_dividend_date") or amt is None:
            continue
        out.append({"kind": "dividend", "ex_date": date.fromisoformat(r["ex_dividend_date"]),
                    "pay_date": date.fromisoformat(r["pay_date"]) if r.get("pay_date") else None,
                    "value": amt, "currency": r.get("currency"),
                    "details": {"frequency": r.get("frequency"), "type": r.get("dividend_type")}})
    return out


def parse_ticker_details(d: dict) -> dict | None:
    r = (d or {}).get("results") or {}
    if not r.get("ticker"):
        return None
    return {"name": r.get("name"), "market_cap": num(r.get("market_cap")), "currency": (r.get("currency_name") or "").upper() or None,
            "exchange": r.get("primary_exchange"), "description": r.get("description"),
            "website": r.get("homepage_url"), "employees": r.get("total_employees"), "cik": r.get("cik"),
            "shares_outstanding": num(r.get("share_class_shares_outstanding") or r.get("weighted_shares_outstanding")),
            "sic_description": r.get("sic_description"), "active": r.get("active")}


def daily_aggs(symbol: str, start: date, end: date, adjusted: bool = False) -> list[dict]:
    """Unbereinigte Tageskerzen (adjusted=false) – Bereinigung erfolgt über Corporate Actions."""
    return parse_aggs(client.call(f"/v2/aggs/ticker/{symbol}/range/1/day/{start}/{end}",
                                  {"adjusted": str(adjusted).lower(), "sort": "asc", "limit": 50000}))


def prev_close(symbol: str) -> dict | None:
    q = parse_prev(client.call(f"/v2/aggs/ticker/{symbol}/prev", {"adjusted": "false"}))
    if q:
        q["symbol"] = symbol
    return q


def splits(symbol: str) -> list[dict]:
    return parse_splits(client.call("/v3/reference/splits", {"ticker": symbol, "limit": 100}))


def dividends(symbol: str) -> list[dict]:
    return parse_dividends(client.call("/v3/reference/dividends", {"ticker": symbol, "limit": 100}))


def ticker_details(symbol: str) -> dict | None:
    return parse_ticker_details(client.call(f"/v3/reference/tickers/{symbol}"))
