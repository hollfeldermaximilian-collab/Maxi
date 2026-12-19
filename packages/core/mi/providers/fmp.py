"""Financial Modeling Prep (https://financialmodelingprep.com) – Kurse, Abschlüsse, Kalender.

Schlüssel: FMP_API_KEY. Nutzt die „stable“-Endpunkte. Parser tolerieren ältere Feldnamen.
"""
from __future__ import annotations

from datetime import date, datetime

from ..util import from_ts, num
from .base import HttpProvider, ProviderError, RateLimited

BASE = "https://financialmodelingprep.com/stable"
NAME = "fmp"


class FMP(HttpProvider):
    name = NAME
    per_minute = 20.0
    key_secret = "FMP_API_KEY"

    def check_payload(self, data) -> None:
        if isinstance(data, dict) and data.get("Error Message"):
            msg = str(data["Error Message"]).lower()
            if "limit" in msg:
                raise RateLimited(NAME, "Tageslimit erreicht")
            if "premium" in msg or "subscription" in msg or "special endpoint" in msg:
                raise ProviderError(NAME, "Endpunkt/Symbol nicht im Tarif enthalten", 403)
            raise ProviderError(NAME, "Anfrage abgelehnt", 400)

    def call(self, path: str, params: dict | None = None):
        key = self.require_key()
        return self.get(f"{BASE}{path}", {**(params or {}), "apikey": key})


client = FMP()


def symbol_for(ticker: str, asset_class: str | None, region: str | None, mic: str | None = None) -> str | None:
    if asset_class == "fx" and len(ticker) == 6:
        return ticker
    if asset_class == "crypto" and "-" in ticker:
        b, q = ticker.split("-", 1)
        return f"{b}{q}"
    if asset_class in ("index", "volatility"):
        return ticker if ticker.startswith("^") else None
    if asset_class in ("stock", "etf"):
        return ticker.replace("-", ".") if region == "US" else ticker
    return None


def _d(v) -> date | None:
    if not v:
        return None
    try:
        return date.fromisoformat(str(v)[:10])
    except ValueError:
        return None


def parse_quote(rows) -> dict | None:
    r = rows[0] if isinstance(rows, list) and rows else (rows if isinstance(rows, dict) else None)
    if not r or num(r.get("price")) is None:
        return None
    return {
        "symbol": r.get("symbol"), "name": r.get("name"), "price": num(r.get("price")),
        "reference_close": num(r.get("previousClose")), "open": num(r.get("open")),
        "day_high": num(r.get("dayHigh")), "day_low": num(r.get("dayLow")), "volume": num(r.get("volume")),
        "avg_volume_20d": None, "market_cap": num(r.get("marketCap")), "high_52w": num(r.get("yearHigh")),
        "low_52w": num(r.get("yearLow")), "event_time": from_ts(r.get("timestamp")),
        "exchange": r.get("exchange"),
    }


def parse_eod(rows) -> list[dict]:
    if isinstance(rows, dict):  # ältere Form {"historical": [...]}
        rows = rows.get("historical") or []
    out = []
    for r in rows or []:
        c = num(r.get("close"))
        d = _d(r.get("date"))
        if c is None or d is None:
            continue
        out.append({"ts": datetime(d.year, d.month, d.day), "open": num(r.get("open")), "high": num(r.get("high")),
                    "low": num(r.get("low")), "close": c, "adj_close": num(r.get("adjClose")),
                    "volume": num(r.get("volume"))})
    out.sort(key=lambda b: b["ts"])
    return out


def parse_profile(rows) -> dict | None:
    r = rows[0] if isinstance(rows, list) and rows else None
    if not r:
        return None
    return {"name": r.get("companyName"), "isin": r.get("isin"), "cusip": r.get("cusip"), "cik": r.get("cik"),
            "currency": r.get("currency"), "exchange": r.get("exchange") or r.get("exchangeShortName"),
            "sector": r.get("sector"), "industry": r.get("industry"), "country": r.get("country"),
            "description": r.get("description"), "website": r.get("website"),
            "employees": int(num(r.get("fullTimeEmployees")) or 0) or None, "ceo": r.get("ceo"),
            "ipo": r.get("ipoDate"), "market_cap": num(r.get("marketCap") or r.get("mktCap")),
            "beta": num(r.get("beta")), "is_etf": r.get("isEtf"), "is_actively_trading": r.get("isActivelyTrading")}


# FMP-Feld -> (Kennzahl, Einheitstyp)
_INCOME = {"revenue": "revenue", "grossProfit": "gross_profit", "operatingIncome": "operating_income",
           "ebitda": "ebitda", "netIncome": "net_income", "eps": "eps_basic", "epsDiluted": "eps_diluted",
           "epsdiluted": "eps_diluted", "weightedAverageShsOutDil": "shares_diluted",
           "incomeBeforeTax": "pretax_income", "incomeTaxExpense": "income_tax", "interestExpense": "interest_expense",
           "depreciationAndAmortization": "depreciation"}
_BALANCE = {"totalAssets": "total_assets", "totalLiabilities": "total_liabilities",
            "totalStockholdersEquity": "total_equity", "cashAndCashEquivalents": "cash", "totalDebt": "total_debt",
            "netDebt": "net_debt"}
_CASHFLOW = {"operatingCashFlow": "operating_cash_flow", "capitalExpenditure": "capex", "freeCashFlow": "fcf",
             "dividendsPaid": "dividends_paid"}


def parse_statement(rows, mapping: dict[str, str], period_kind: str = "annual") -> list[dict]:
    out = []
    for r in rows or []:
        pe = _d(r.get("date"))
        ccy = r.get("reportedCurrency")
        fy = r.get("fiscalYear") or r.get("calendarYear") or (pe.year if pe else None)
        per = r.get("period") or ("FY" if period_kind == "annual" else None)
        period = f"FY{fy}" if per == "FY" else (f"{per}-{fy}" if per else None)
        if period is None:
            continue
        filed = r.get("filingDate") or r.get("fillingDate") or r.get("acceptedDate")
        filed_at = None
        if filed:
            try:
                filed_at = datetime.fromisoformat(str(filed).replace(" ", "T")[:19])
            except ValueError:
                filed_at = None
        for key, metric in mapping.items():
            if key not in r:
                continue
            v = num(r.get(key))
            if v is None:
                continue
            if metric in ("capex", "dividends_paid"):
                v = abs(v)  # Konvention: Ausgaben als positiver Betrag
            unit = "shares" if metric.startswith("shares") else ccy
            out.append({"metric": metric, "period": period, "period_end": pe, "value": v, "unit": unit,
                        "filed_at": filed_at, "source_ref": f"fmp:{key}:{r.get('date')}"})
    return out


def parse_calendar(rows, kind: str) -> list[dict]:
    out = []
    for r in rows or []:
        d = r.get("date") or r.get("paymentDate")
        if not r.get("symbol") or not d:
            continue
        item = {"symbol": r["symbol"], "date": str(d)[:10], "kind": kind, "provider": NAME}
        if kind == "earnings":
            item.update(eps_estimate=num(r.get("epsEstimated")), eps_actual=num(r.get("epsActual") or r.get("eps")),
                        revenue_estimate=num(r.get("revenueEstimated")),
                        revenue_actual=num(r.get("revenueActual") or r.get("revenue")),
                        hour=r.get("time") or None)
        elif kind == "dividend":
            item.update(amount=num(r.get("dividend") or r.get("adjDividend")), record_date=r.get("recordDate"),
                        payment_date=r.get("paymentDate"), declaration_date=r.get("declarationDate"),
                        frequency=r.get("frequency"))
        elif kind == "split":
            item.update(numerator=num(r.get("numerator")), denominator=num(r.get("denominator")))
        out.append(item)
    return out


def quote(symbol: str) -> dict | None:
    return parse_quote(client.call("/quote", {"symbol": symbol}))


def batch_quotes(symbols: list[str]) -> dict[str, dict]:
    rows = client.call("/batch-quote", {"symbols": ",".join(symbols)})
    out = {}
    for r in rows or []:
        q = parse_quote([r])
        if q and q.get("symbol"):
            out[q["symbol"]] = q
    return out


def eod(symbol: str, from_date: date | None = None, to_date: date | None = None) -> list[dict]:
    params = {"symbol": symbol}
    if from_date:
        params["from"] = str(from_date)
    if to_date:
        params["to"] = str(to_date)
    return parse_eod(client.call("/historical-price-eod/full", params))


def profile(symbol: str) -> dict | None:
    return parse_profile(client.call("/profile", {"symbol": symbol}))


def statements(symbol: str, period: str = "annual", limit: int = 5) -> list[dict]:
    rows: list[dict] = []
    for path, mapping in (("/income-statement", _INCOME), ("/balance-sheet-statement", _BALANCE),
                          ("/cash-flow-statement", _CASHFLOW)):
        data = client.call(path, {"symbol": symbol, "period": period, "limit": limit})
        rows.extend(parse_statement(data, mapping, period))
    return rows


def earnings_calendar(from_date: date | str, to_date: date | str) -> list[dict]:
    return parse_calendar(client.call("/earnings-calendar", {"from": str(from_date), "to": str(to_date)}), "earnings")


def dividend_calendar(from_date: date | str, to_date: date | str) -> list[dict]:
    return parse_calendar(client.call("/dividends-calendar", {"from": str(from_date), "to": str(to_date)}), "dividend")


def split_calendar(from_date: date | str, to_date: date | str) -> list[dict]:
    return parse_calendar(client.call("/splits-calendar", {"from": str(from_date), "to": str(to_date)}), "split")


def search(query: str) -> list[dict]:
    rows = client.call("/search-symbol", {"query": query, "limit": 20})
    return [{"symbol": r.get("symbol"), "name": r.get("name"), "exchange": r.get("exchange"),
             "currency": r.get("currency"), "type": "", "provider": NAME} for r in rows or [] if r.get("symbol")]
