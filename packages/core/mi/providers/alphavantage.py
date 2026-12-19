"""Alpha Vantage (https://www.alphavantage.co) – Tageskurse, Unternehmensübersicht, FX.

Schlüssel: ALPHAVANTAGE_API_KEY. Free-Tarif: 25 Anfragen/Tag → nur als Ergänzung.
Rate-Limit-Hinweise kommen als HTTP 200 mit "Note"/"Information" → als 429 behandelt.
"""
from __future__ import annotations

from datetime import date, datetime

from ..util import num
from .base import HttpProvider, ProviderError, RateLimited

BASE = "https://www.alphavantage.co/query"
NAME = "alphavantage"

# Börsensuffixe von Alpha Vantage
_SUFFIX = {"XETR": ".DEX", "XFRA": ".FRK", "XLON": ".LON", "XPAR": ".PAR", "XAMS": ".AMS", "XSWX": ".SWX",
           "XMIL": ".MIL", "XMAD": ".MCE", "XBRU": ".BRU", "XTSE": ".TRT"}


class AlphaVantage(HttpProvider):
    name = NAME
    per_minute = 5.0
    key_secret = "ALPHAVANTAGE_API_KEY"

    def check_payload(self, data) -> None:
        if isinstance(data, dict):
            msg = data.get("Note") or data.get("Information")
            if msg and ("rate limit" in msg.lower() or "call frequency" in msg.lower() or "premium" in msg.lower()):
                if "premium" in msg.lower():
                    raise ProviderError(NAME, "Endpunkt nur im Premium-Tarif", 403)
                raise RateLimited(NAME, "Tages-/Minutenlimit erreicht")
            if data.get("Error Message"):
                raise ProviderError(NAME, "Symbol/Parameter ungültig", 400)

    def call(self, params: dict):
        key = self.require_key()
        return self.get(BASE, {**params, "apikey": key})


client = AlphaVantage()


def symbol_for(ticker: str, asset_class: str | None, region: str | None, mic: str | None = None) -> str | None:
    if asset_class not in ("stock", "etf"):
        return None
    if region == "US":
        return ticker.replace("-", ".")
    if mic in _SUFFIX:
        base = ticker.split(".")[0]
        return base + _SUFFIX[mic]
    return None


def parse_global_quote(d: dict) -> dict | None:
    g = (d or {}).get("Global Quote") or {}
    price = num(g.get("05. price"))
    if not price:
        return None
    day = g.get("07. latest trading day")
    return {
        "price": price, "open": num(g.get("02. open")), "day_high": num(g.get("03. high")),
        "day_low": num(g.get("04. low")), "volume": num(g.get("06. volume")),
        "reference_close": num(g.get("08. previous close")),
        # Nur Handelstag bekannt, keine Uhrzeit → Tagesendwert (Ereigniszeit = Tagesbeginn, Status "Schluss")
        "event_time": datetime.fromisoformat(day) if day else None, "eod_only": True,
    }


def parse_daily(d: dict) -> list[dict]:
    ts = (d or {}).get("Time Series (Daily)") or (d or {}).get("Time Series FX (Daily)") or {}
    out = []
    for day, v in ts.items():
        c = num(v.get("4. close"))
        if c is None:
            continue
        adj = num(v.get("5. adjusted close"))
        out.append({
            "ts": datetime.fromisoformat(day), "open": num(v.get("1. open")), "high": num(v.get("2. high")),
            "low": num(v.get("3. low")), "close": c, "adj_close": adj,
            "volume": num(v.get("6. volume") if adj is not None else v.get("5. volume")),
            "dividend": num(v.get("7. dividend amount")), "split": num(v.get("8. split coefficient")),
        })
    out.sort(key=lambda b: b["ts"])
    return out


_OVERVIEW_MAP = {
    "MarketCapitalization": ("market_cap", "currency"), "PERatio": ("pe_ttm", "ratio"),
    "PriceToBookRatio": ("pb", "ratio"), "PriceToSalesRatioTTM": ("ps", "ratio"),
    "EVToEBITDA": ("ev_ebitda", "ratio"), "EPS": ("eps_diluted", "currency"), "Beta": ("beta", "ratio"),
    "RevenueTTM": ("revenue", "currency"), "EBITDA": ("ebitda", "currency"),
    "GrossProfitTTM": ("gross_profit", "currency"), "SharesOutstanding": ("shares_outstanding", "shares"),
    "DividendPerShare": ("dividends_per_share", "currency"),
}
_OVERVIEW_PCT = {"ProfitMargin": "net_margin", "OperatingMarginTTM": "operating_margin",
                 "ReturnOnEquityTTM": "roe", "DividendYield": "dividend_yield",
                 "QuarterlyRevenueGrowthYOY": "revenue_growth_yoy", "QuarterlyEarningsGrowthYOY": "eps_growth_yoy"}


def parse_overview(d: dict) -> tuple[dict | None, list[dict]]:
    if not d or not d.get("Symbol"):
        return None, []
    ccy = d.get("Currency")
    prof = {"name": d.get("Name"), "description": d.get("Description"), "country": d.get("Country"),
            "currency": ccy, "exchange": d.get("Exchange"), "sector": d.get("Sector"), "industry": d.get("Industry"),
            "website": d.get("OfficialSite")}
    period_end = d.get("LatestQuarter")
    pe = date.fromisoformat(period_end) if period_end else None
    rows = []
    for key, (name, unit) in _OVERVIEW_MAP.items():
        v = num(d.get(key))
        if v is None:
            continue
        rows.append({"metric": name, "period": "TTM", "period_end": pe, "value": v,
                     "unit": ccy if unit == "currency" else unit, "filed_at": None,
                     "source_ref": f"alphavantage:OVERVIEW:{key}"})
    for key, name in _OVERVIEW_PCT.items():
        v = num(d.get(key))
        if v is None:
            continue
        rows.append({"metric": name, "period": "TTM", "period_end": pe, "value": v * 100.0, "unit": "pct",
                     "filed_at": None, "source_ref": f"alphavantage:OVERVIEW:{key}"})
    return prof, rows


def quote(symbol: str) -> dict | None:
    q = parse_global_quote(client.call({"function": "GLOBAL_QUOTE", "symbol": symbol}))
    if q:
        q["symbol"] = symbol
    return q


def daily(symbol: str, full: bool = False) -> list[dict]:
    return parse_daily(client.call({"function": "TIME_SERIES_DAILY", "symbol": symbol,
                                    "outputsize": "full" if full else "compact"}))


def fx_daily(from_ccy: str, to_ccy: str, full: bool = False) -> list[dict]:
    return parse_daily(client.call({"function": "FX_DAILY", "from_symbol": from_ccy, "to_symbol": to_ccy,
                                    "outputsize": "full" if full else "compact"}))


def overview(symbol: str) -> tuple[dict | None, list[dict]]:
    return parse_overview(client.call({"function": "OVERVIEW", "symbol": symbol}))
