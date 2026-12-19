"""Finnhub (https://finnhub.io) – US-Aktienkurse, Profile, Kennzahlen, News, Kalender, Insider.

Schlüssel: FINNHUB_API_KEY. Parser sind reine Funktionen (`parse_*`) und ohne Netz testbar.
Alle Zeitstempel naive UTC. Fehlende Werte bleiben `None` (keine stillen Nullen).
"""
from __future__ import annotations

from datetime import date, datetime

from ..util import from_ts, num
from .base import HttpProvider, ProviderError

BASE = "https://finnhub.io/api/v1"
NAME = "finnhub"


class Finnhub(HttpProvider):
    name = NAME
    per_minute = 55.0
    key_secret = "FINNHUB_API_KEY"

    def headers(self) -> dict[str, str]:
        key = self.api_key()
        return {"X-Finnhub-Token": key} if key else {}

    def call(self, path: str, params: dict | None = None):
        self.require_key()
        return self.get(f"{BASE}{path}", params or {})


client = Finnhub()


# --------------------------------------------------------------------------- Symbolzuordnung
def symbol_for(ticker: str, asset_class: str | None, region: str | None) -> str | None:
    """Finnhub-Free deckt US-Aktien/ETFs ab; andere Märkte nur mit Bezahltarif (dann Suffix-Ticker)."""
    if asset_class not in ("stock", "etf"):
        return None
    if region == "US":
        return ticker.replace("-", ".")  # BRK-B -> BRK.B
    return None


# --------------------------------------------------------------------------- Parser
def parse_quote(d: dict) -> dict | None:
    """/quote → normierter Kurs. Unbekannte Symbole liefern c=0,t=0 → None."""
    if not d or not num(d.get("c")) or not d.get("t"):
        return None
    price = num(d.get("c"))
    prev = num(d.get("pc")) or None
    return {
        "price": price, "reference_close": prev, "open": num(d.get("o")) or None,
        "day_high": num(d.get("h")) or None, "day_low": num(d.get("l")) or None,
        "event_time": from_ts(d.get("t")),
    }


def parse_candles(d: dict) -> list[dict]:
    if not d or d.get("s") != "ok":
        return []
    out = []
    for i, t in enumerate(d.get("t") or []):
        c = num((d.get("c") or [None])[i] if i < len(d.get("c") or []) else None)
        if c is None:
            continue
        out.append({"ts": from_ts(t), "open": num(d["o"][i]), "high": num(d["h"][i]), "low": num(d["l"][i]),
                    "close": c, "adj_close": None, "volume": num(d["v"][i]) if d.get("v") else None})
    return out


def parse_profile(d: dict) -> dict | None:
    if not d or not d.get("name"):
        return None
    mc = num(d.get("marketCapitalization"))
    so = num(d.get("shareOutstanding"))
    return {
        "name": d.get("name"), "country": d.get("country"), "currency": d.get("currency"),
        "exchange": d.get("exchange"), "industry": d.get("finnhubIndustry"), "ipo": d.get("ipo"),
        "website": d.get("weburl"), "logo": d.get("logo"), "isin": d.get("isin"),
        "market_cap": mc * 1e6 if mc is not None else None,  # Finnhub: Millionen
        "shares_outstanding": so * 1e6 if so is not None else None,
        "ticker": d.get("ticker"),
    }


# Finnhub-Kennzahl -> (unser Name, Einheit, Faktor)
_METRIC_MAP = {
    "peTTM": ("pe_ttm", "ratio", 1.0),
    "pbAnnual": ("pb", "ratio", 1.0),
    "psTTM": ("ps", "ratio", 1.0),
    "roeTTM": ("roe", "pct", 1.0),
    "roiTTM": ("roic", "pct", 1.0),
    "grossMarginTTM": ("gross_margin", "pct", 1.0),
    "operatingMarginTTM": ("operating_margin", "pct", 1.0),
    "netProfitMarginTTM": ("net_margin", "pct", 1.0),
    "revenueGrowthTTMYoy": ("revenue_growth_yoy", "pct", 1.0),
    "epsGrowthTTMYoy": ("eps_growth_yoy", "pct", 1.0),
    "dividendYieldIndicatedAnnual": ("dividend_yield", "pct", 1.0),
    "payoutRatioTTM": ("payout_ratio", "pct", 1.0),
    "beta": ("beta", "ratio", 1.0),
    "epsTTM": ("eps_diluted", "currency", 1.0),
    "currentRatioQuarterly": ("current_ratio", "ratio", 1.0),
    "totalDebt/totalEquityQuarterly": ("debt_to_equity", "ratio", 1.0),
    "marketCapitalization": ("market_cap", "currency", 1e6),
}


def parse_basic_financials(d: dict, currency: str | None = None) -> list[dict]:
    """/stock/metric?metric=all → Kennzahlen (Periode TTM/LATEST, Anbieterberechnung)."""
    m = (d or {}).get("metric") or {}
    out = []
    for key, (name, unit, factor) in _METRIC_MAP.items():
        v = num(m.get(key))
        if v is None:
            continue
        out.append({"metric": name, "period": "TTM", "period_end": None, "value": v * factor,
                    "unit": currency if unit == "currency" and currency else unit, "filed_at": None,
                    "source_ref": f"finnhub:metric:{key}"})
    return out


def parse_news(rows: list[dict]) -> list[dict]:
    out = []
    for r in rows or []:
        if not r.get("url") or not r.get("headline"):
            continue
        out.append({
            "url": r["url"], "title": r["headline"], "summary": r.get("summary") or None,
            "published_at": from_ts(r.get("datetime")), "source": r.get("source") or "Finnhub",
            "language": "en", "related": [s for s in (r.get("related") or "").split(",") if s],
            "category": r.get("category"), "provider": NAME,
        })
    return out


def parse_earnings_calendar(d: dict) -> list[dict]:
    out = []
    for r in (d or {}).get("earningsCalendar") or []:
        if not r.get("symbol") or not r.get("date"):
            continue
        out.append({
            "symbol": r["symbol"], "date": r["date"], "hour": r.get("hour") or None,  # bmo|amc|dmh
            "eps_estimate": num(r.get("epsEstimate")), "eps_actual": num(r.get("epsActual")),
            "revenue_estimate": num(r.get("revenueEstimate")), "revenue_actual": num(r.get("revenueActual")),
            "quarter": r.get("quarter"), "year": r.get("year"), "provider": NAME,
        })
    return out


def parse_ipo_calendar(d: dict) -> list[dict]:
    out = []
    for r in (d or {}).get("ipoCalendar") or []:
        if not r.get("date") or not r.get("name"):
            continue
        out.append({"symbol": r.get("symbol") or None, "name": r["name"], "date": r["date"],
                    "exchange": r.get("exchange"), "price": r.get("price"), "shares": num(r.get("numberOfShares")),
                    "status": r.get("status"), "provider": NAME})
    return out


def parse_insider(d: dict) -> list[dict]:
    out = []
    for r in (d or {}).get("data") or []:
        out.append({
            "name": r.get("name"), "shares_after": num(r.get("share")), "change": num(r.get("change")),
            "filing_date": r.get("filingDate"), "transaction_date": r.get("transactionDate"),
            "code": r.get("transactionCode"), "price": num(r.get("transactionPrice")), "provider": NAME,
        })
    return out


# --------------------------------------------------------------------------- Öffentliche Funktionen (Vertrag)
def quote(symbol: str) -> dict | None:
    q = parse_quote(client.call("/quote", {"symbol": symbol}))
    if q is not None:
        q["symbol"] = symbol
    return q


def candles(symbol: str, start: datetime, end: datetime, resolution: str = "D") -> list[dict]:
    d = client.call("/stock/candle", {"symbol": symbol, "resolution": resolution,
                                      "from": int(start.timestamp()), "to": int(end.timestamp())})
    return parse_candles(d)


def profile(symbol: str) -> dict | None:
    return parse_profile(client.call("/stock/profile2", {"symbol": symbol}))


def basic_financials(symbol: str, currency: str | None = None) -> list[dict]:
    return parse_basic_financials(client.call("/stock/metric", {"symbol": symbol, "metric": "all"}), currency)


def general_news(category: str = "general") -> list[dict]:
    return parse_news(client.call("/news", {"category": category}))


def company_news(symbol: str, from_date: date | str, to_date: date | str) -> list[dict]:
    return parse_news(client.call("/company-news", {"symbol": symbol, "from": str(from_date), "to": str(to_date)}))


def earnings_calendar(from_date: date | str, to_date: date | str, symbol: str | None = None) -> list[dict]:
    params = {"from": str(from_date), "to": str(to_date)}
    if symbol:
        params["symbol"] = symbol
    return parse_earnings_calendar(client.call("/calendar/earnings", params))


def ipo_calendar(from_date: date | str, to_date: date | str) -> list[dict]:
    return parse_ipo_calendar(client.call("/calendar/ipo", {"from": str(from_date), "to": str(to_date)}))


def insider_transactions(symbol: str) -> list[dict]:
    return parse_insider(client.call("/stock/insider-transactions", {"symbol": symbol}))


def peers(symbol: str) -> list[str]:
    d = client.call("/stock/peers", {"symbol": symbol})
    if not isinstance(d, list):
        raise ProviderError(NAME, "unerwartete Antwort für peers")
    return [s for s in d if isinstance(s, str) and s != symbol]


def search(query: str) -> list[dict]:
    d = client.call("/search", {"q": query})
    out = []
    for r in (d or {}).get("result") or []:
        if not r.get("symbol"):
            continue
        out.append({"symbol": r["symbol"], "name": r.get("description") or r["symbol"],
                    "type": (r.get("type") or "").lower(), "exchange": None, "provider": NAME})
    return out
