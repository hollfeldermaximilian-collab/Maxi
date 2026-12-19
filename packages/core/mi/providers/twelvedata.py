"""Twelve Data (https://twelvedata.com) – Kurse/Zeitreihen für Aktien, ETFs, Indizes, FX, Krypto.

Schlüssel: TWELVEDATA_API_KEY. Fehler kommen teils als HTTP 200 mit {"status":"error","code":429}.
"""
from __future__ import annotations

from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from ..util import from_ts, num
from .base import HttpProvider, ProviderError, RateLimited

BASE = "https://api.twelvedata.com"
NAME = "twelvedata"

INTERVALS = {"1m": "1min", "5m": "5min", "15m": "15min", "1h": "1h", "4h": "4h", "1d": "1day", "1wk": "1week",
             "1mo": "1month"}


class TwelveData(HttpProvider):
    name = NAME
    per_minute = 8.0
    key_secret = "TWELVEDATA_API_KEY"

    def check_payload(self, data) -> None:
        if isinstance(data, dict) and data.get("status") == "error":
            code = data.get("code")
            if code == 429:
                raise RateLimited(NAME, "Credit-Limit erreicht")
            if code in (401, 403):
                raise ProviderError(NAME, "Zugriff verweigert – Schlüssel/Tarif prüfen", code)
            raise ProviderError(NAME, f"Fehler {code}: Symbol/Tarif prüfen", code if isinstance(code, int) else 400)

    def call(self, path: str, params: dict):
        key = self.require_key()
        return self.get(f"{BASE}{path}", {**params, "apikey": key})


client = TwelveData()


def symbol_for(ticker: str, asset_class: str | None, region: str | None, mic: str | None = None) -> str | None:
    """Rückgabe im Format SYMBOL oder SYMBOL:MIC (Twelve Data akzeptiert mic_code-Suffix)."""
    if asset_class == "fx" and len(ticker) == 6:
        return f"{ticker[:3]}/{ticker[3:]}"
    if asset_class == "crypto" and "-" in ticker:
        base, quote_ = ticker.split("-", 1)
        return f"{base}/{quote_}"
    if asset_class in ("stock", "etf"):
        if region == "US":
            return ticker.replace("-", ".")
        if mic:
            return f"{ticker.split('.')[0]}:{mic}"
    return None


def _parse_dt(value: str | None, tz: str | None) -> datetime | None:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(value)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=ZoneInfo(tz) if tz else timezone.utc)
    return dt.astimezone(timezone.utc).replace(tzinfo=None)


def parse_quote(d: dict) -> dict | None:
    if not d or d.get("status") == "error" or num(d.get("close")) is None:
        return None
    fw = d.get("fifty_two_week") or {}
    ts = from_ts(d.get("last_quote_at") or d.get("timestamp"))
    return {
        "symbol": d.get("symbol"), "name": d.get("name"), "currency": d.get("currency"),
        "price": num(d.get("close")), "open": num(d.get("open")), "day_high": num(d.get("high")),
        "day_low": num(d.get("low")), "volume": num(d.get("volume")),
        "reference_close": num(d.get("previous_close")), "high_52w": num(fw.get("high")),
        "low_52w": num(fw.get("low")), "event_time": ts,
        "market_state": "open" if d.get("is_market_open") else "closed",
        "mic": d.get("mic_code"),
    }


def parse_time_series(d: dict) -> list[dict]:
    if not d or d.get("status") == "error":
        return []
    tz = (d.get("meta") or {}).get("exchange_timezone")
    interval = (d.get("meta") or {}).get("interval")
    out = []
    for v in d.get("values") or []:
        c = num(v.get("close"))
        if c is None:
            continue
        raw = v.get("datetime")
        # Tageskerzen: Datum ohne Uhrzeit → 00:00 UTC des Handelstags (Kerzenbeginn-Konvention)
        ts = datetime.fromisoformat(raw) if interval in ("1day", "1week", "1month") and raw and len(raw) == 10 \
            else _parse_dt(raw, tz)
        out.append({"ts": ts, "open": num(v.get("open")), "high": num(v.get("high")), "low": num(v.get("low")),
                    "close": c, "adj_close": None, "volume": num(v.get("volume"))})
    out.sort(key=lambda b: b["ts"])
    return out


def quote(symbol: str) -> dict | None:
    return parse_quote(client.call("/quote", {"symbol": symbol}))


def time_series(symbol: str, interval: str = "1d", outputsize: int = 500) -> list[dict]:
    return parse_time_series(client.call("/time_series", {"symbol": symbol, "interval": INTERVALS.get(interval, interval),
                                                          "outputsize": outputsize, "order": "ASC"}))


def search(query: str) -> list[dict]:
    d = client.call("/symbol_search", {"symbol": query, "outputsize": 20})
    return [{"symbol": r.get("symbol"), "name": r.get("instrument_name"), "exchange": r.get("exchange"),
             "mic": r.get("mic_code"), "currency": r.get("currency"), "type": (r.get("instrument_type") or "").lower(),
             "country": r.get("country"), "provider": NAME}
            for r in (d or {}).get("data") or [] if r.get("symbol")]
