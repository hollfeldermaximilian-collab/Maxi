"""Yahoo Finance – ausschließlich öffentlich zugängliche Chart-/Such-Endpunkte.

Hinweis: Es handelt sich um inoffizielle Schnittstellen ohne Authentifizierung (chart, spark, search und die
Zeitreihen der Geschäftszahlen „fundamentals-timeseries“ – alle ohne Anmeldung, Cookie oder Crumb abrufbar).
Sie werden nur für die private, nicht-kommerzielle Nutzung eingesetzt, sind in
den Einstellungen abschaltbar und werden niemals über zugriffsgeschützte
Endpunkte (Crumb/Cookie) umgangen. Die Kurse sind je nach Börse verzögert; die
Oberfläche zeigt stets den Kurszeitpunkt der Börse an.

Opt-in: nur aktiv, wenn `providers.yahoo_public` eingeschaltet ist (Standard: aus). Alle Daten tragen
die Lizenz "unofficial" und werden in der Oberfläche als inoffiziell gekennzeichnet; bei Konflikt mit
einer lizenzierten Quelle gewinnt immer die lizenzierte.
"""
from __future__ import annotations

import logging
import threading
import time
from datetime import date, datetime, timedelta, timezone
from typing import Any

from curl_cffi import requests as cr

from ..util import from_ts, num
from .base import Disabled, ProviderError, RateLimited, RateLimiter, _retry_after, with_retries

log = logging.getLogger("providers.yahoo")

NAME = "yahoo_public"
LICENSE = "unofficial"
BASE = "https://query1.finance.yahoo.com"
SPARK_BATCH = 20

_limiter = RateLimiter(per_minute=90, burst=10)
_local = threading.local()


def _session() -> cr.Session:
    s = getattr(_local, "session", None)
    if s is None:
        s = cr.Session(impersonate="chrome", timeout=20)
        _local.session = s
    return s


def enabled() -> bool:
    try:
        from .. import settings_store

        return settings_store.provider_enabled(NAME)
    except Exception:  # noqa: BLE001
        return False


def _get(path: str, params: dict[str, Any]) -> dict:
    if not enabled():
        raise Disabled(NAME)

    def call():
        _limiter.acquire()
        r = _session().get(BASE + path, params=params)
        if r.status_code == 429:
            raise RateLimited(NAME, retry_after=_retry_after(r.headers))
        if r.status_code >= 500:
            raise ProviderError(NAME, f"HTTP {r.status_code}", r.status_code, retryable=True)
        if r.status_code == 404:
            raise ProviderError(NAME, "Symbol nicht gefunden", 404)
        if r.status_code >= 400:
            raise ProviderError(NAME, f"HTTP {r.status_code}", r.status_code)
        try:
            return r.json()
        except ValueError as exc:
            raise ProviderError(NAME, "ungültige Antwort", retryable=True) from exc

    return with_retries(NAME, call)


def _market_state(meta: dict, now: datetime | None = None) -> str | None:
    ctp = meta.get("currentTradingPeriod") or {}
    ts = time.time() if now is None else now.replace(tzinfo=timezone.utc).timestamp()
    try:
        reg = ctp.get("regular") or {}
        if reg.get("start") and reg.get("end"):
            if reg["start"] <= ts < reg["end"]:
                return "open"
            pre = ctp.get("pre") or {}
            post = ctp.get("post") or {}
            if pre.get("start") and pre["start"] <= ts < pre.get("end", 0):
                return "pre"
            if post.get("start") and post["start"] <= ts < post.get("end", 0):
                return "post"
            return "closed"
    except TypeError:
        return None
    return None


def _range_value(v: Any, price: float | None) -> float | None:
    """Spannenwerte (Tageshoch/-tief, 52 Wochen): Yahoo liefert bei Zinsindizes (^TNX, ^IRX …) 0.0 als
    Platzhalter. Ein exakter Nullwert bei von null verschiedenem Kurs gilt deshalb als "nicht geliefert"."""
    x = num(v)
    if x == 0.0 and price is not None and price != 0.0:
        return None
    return x


def _quote_from_meta(meta: dict, closes: list | None = None) -> dict:
    price = num(meta.get("regularMarketPrice"))
    prev = num(meta.get("chartPreviousClose")) if meta.get("range") in ("1d", None) else None
    if prev is None:
        prev = num(meta.get("previousClose"))
    change = (price - prev) if price is not None and prev is not None else None
    change_pct = (change / prev * 100.0) if change is not None and prev else None
    return {
        "symbol": meta.get("symbol"),
        "name": meta.get("longName") or meta.get("shortName"),
        "currency": meta.get("currency"),
        "exchange": meta.get("fullExchangeName") or meta.get("exchangeName"),
        "instrument_type": meta.get("instrumentType"),
        "price": price,
        "prev_close": prev,
        "change": change,
        "change_pct": change_pct,
        "day_high": _range_value(meta.get("regularMarketDayHigh"), price),
        "day_low": _range_value(meta.get("regularMarketDayLow"), price),
        "volume": num(meta.get("regularMarketVolume")),
        "high_52w": _range_value(meta.get("fiftyTwoWeekHigh"), price),
        "low_52w": _range_value(meta.get("fiftyTwoWeekLow"), price),
        "quote_time": from_ts(meta.get("regularMarketTime")),
        "market_state": _market_state(meta),
        "timezone": meta.get("exchangeTimezoneName"),
        "source": NAME,
        "license": LICENSE,
    }


def parse_spark(data: dict) -> dict[str, dict]:
    out: dict[str, dict] = {}
    for item in ((data or {}).get("spark") or {}).get("result") or []:
        sym = item.get("symbol")
        resp = (item.get("response") or [None])[0]
        if not sym or not resp:
            continue
        meta = resp.get("meta") or {}
        q = _quote_from_meta(meta)
        ts = resp.get("timestamp") or []
        closes = ((resp.get("indicators") or {}).get("quote") or [{}])[0].get("close") or []
        q["intraday"] = [(from_ts(t), num(c)) for t, c in zip(ts, closes, strict=False) if num(c) is not None]
        q["symbol"] = sym
        out[sym] = q
    return out


def spark(symbols: list[str], range_: str = "1d", interval: str = "5m") -> dict[str, dict]:
    """Kursübersicht für bis zu 20 Symbole je Anfrage, inkl. Intraday-Schlusskursen."""
    out: dict[str, dict] = {}
    failed: ProviderError | None = None
    for i in range(0, len(symbols), SPARK_BATCH):
        batch = symbols[i:i + SPARK_BATCH]
        try:
            data = _get("/v7/finance/spark", {"symbols": ",".join(batch), "range": range_, "interval": interval})
        except Disabled:
            raise
        except ProviderError as exc:
            log.warning("spark-Batch fehlgeschlagen: %s", exc)
            failed = exc
            continue
        out.update(parse_spark(data))
    if failed is not None and not out:
        raise failed  # nichts geholt: Fehler sichtbar machen (Anbieterstatus, `malinpaulainvestieren kurse`)
    return out


def probe(symbol: str = "AAPL") -> dict[str, Any]:
    """Prüft, ob dieser Server Kurse von Yahoo bekommt (ein Symbol, eine Anfrage). Für die Betriebsdiagnose."""
    if not enabled():
        return {"ok": False, "status": None, "message": "Yahoo ist in den Einstellungen ausgeschaltet"}
    try:
        data = _get("/v7/finance/spark", {"symbols": symbol, "range": "1d", "interval": "5m"})
    except ProviderError as exc:
        return {"ok": False, "status": exc.status, "message": exc.message}
    except Exception as exc:  # noqa: BLE001 – Netzfehler (DNS, Zeitüberschreitung, TLS) verständlich melden
        return {"ok": False, "status": None, "message": f"{type(exc).__name__}: {str(exc)[:160]}"}
    row = parse_spark(data).get(symbol) or {}
    if row.get("price") is None:
        return {"ok": False, "status": 200, "message": "Antwort ohne Kurs"}
    return {"ok": True, "status": 200, "message": "ok", "price": row["price"], "currency": row.get("currency"),
            "quote_time": row.get("quote_time")}


def chart(symbol: str, range_: str = "1y", interval: str = "1d", events: bool = True) -> dict:
    """Historische OHLCV-Daten (inkl. adjustierter Schlusskurse, Dividenden, Splits)."""
    params = {"range": range_, "interval": interval, "includePrePost": "false"}
    if events:
        params["events"] = "div,split"
    return parse_chart(_get(f"/v8/finance/chart/{symbol}", params))


def parse_chart(data: dict) -> dict:
    chart_ = (data or {}).get("chart") or {}
    if chart_.get("error"):
        raise ProviderError(NAME, str(chart_["error"].get("description") or chart_["error"]))
    res = (chart_.get("result") or [None])[0]
    if not res:
        raise ProviderError(NAME, "keine Daten")
    meta = res.get("meta") or {}
    ts = res.get("timestamp") or []
    q = ((res.get("indicators") or {}).get("quote") or [{}])[0]
    adj = ((res.get("indicators") or {}).get("adjclose") or [{}])[0].get("adjclose")
    bars = []
    for i, t in enumerate(ts):
        c = num((q.get("close") or [None] * len(ts))[i])
        if c is None:
            continue
        bars.append({
            "ts": from_ts(t),
            "open": num((q.get("open") or [None] * len(ts))[i]),
            "high": num((q.get("high") or [None] * len(ts))[i]),
            "low": num((q.get("low") or [None] * len(ts))[i]),
            "close": c,
            "adj_close": num(adj[i]) if adj and i < len(adj) else None,
            "volume": num((q.get("volume") or [None] * len(ts))[i]),
        })
    ev = res.get("events") or {}
    dividends = [{"date": from_ts(v.get("date")), "amount": num(v.get("amount"))} for v in (ev.get("dividends") or {}).values()]
    splits = [{"date": from_ts(v.get("date")), "ratio": (num(v.get("numerator")) or 0) / (num(v.get("denominator")) or 1),
               "text": v.get("splitRatio")} for v in (ev.get("splits") or {}).values()]
    quote = _quote_from_meta(meta)
    return {"meta": meta, "quote": quote, "bars": bars, "dividends": dividends, "splits": splits}


# ------------------------------------------------------------------ Geschäftszahlen (Zeitreihen)
# Öffentlicher Endpunkt ohne Crumb/Cookie: Jahres- und Quartalswerte aus den Abschlüssen. Yahoo-Typ (ohne
# Präfix annual/quarterly) → kanonische Kennzahl (mi.data.metrics). Ausgaben werden positiv gespeichert.
# Reihenfolge = Vorrang, falls Yahoo für dieselbe Kennzahl mehrere Felder liefert (TotalRevenue/EBITDA gibt Yahoo
# ohne Anmeldung derzeit leer zurück – dann gelten OperatingRevenue/NormalizedEBITDA).
TS_TYPES: dict[str, str] = {
    "TotalRevenue": "revenue", "OperatingRevenue": "revenue", "GrossProfit": "gross_profit",
    "OperatingIncome": "operating_income", "EBITDA": "ebitda", "NormalizedEBITDA": "ebitda",
    "NetIncomeCommonStockholders": "net_income", "PretaxIncome": "pretax_income", "TaxProvision": "income_tax",
    "InterestExpense": "interest_expense", "ReconciledDepreciation": "depreciation",
    "OrdinarySharesNumber": "shares_outstanding", "TotalAssets": "total_assets",
    "TotalLiabilitiesNetMinorityInterest": "total_liabilities", "StockholdersEquity": "total_equity",
    "CashAndCashEquivalents": "cash", "TotalDebt": "total_debt", "LongTermDebt": "long_term_debt",
    "NetDebt": "net_debt", "OperatingCashFlow": "operating_cash_flow", "CapitalExpenditure": "capex",
    "FreeCashFlow": "fcf", "CashDividendsPaid": "dividends_paid",
}
_RANK = {t: i for i, t in enumerate(TS_TYPES)}
POSITIVE = {"capex", "dividends_paid"}
TS_YEARS = 6


def _month_end_ref(d: date) -> date:
    """52/53-Wochen-Geschäftsjahre enden oft in den ersten Tagen eines Monats – zählt zum Vormonat."""
    return d - timedelta(days=7) if d.day <= 7 else d


def _quarter_label(d: date, fy_end_month: int) -> str:
    ref = _month_end_ref(d)
    q = ((ref.month - fy_end_month - 1) % 12) // 3 + 1
    fy = ref.year if ref.month <= fy_end_month else ref.year + 1
    return f"Q{q}-{fy}"


def parse_timeseries(data: dict, symbol: str = "") -> list[dict]:
    """Zeilen im Format von mi.data.store.upsert_fundamentals (FY/Quartal, Einheit Währung bzw. "shares")."""
    best: dict[tuple[str, str, date], tuple[int, float, str | None]] = {}  # (kind, metric, Stichtag) → Vorrang
    for res in ((data or {}).get("timeseries") or {}).get("result") or []:
        t = ((res.get("meta") or {}).get("type") or [None])[0]
        if not t:
            continue
        kind = "annual" if t.startswith("annual") else ("quarterly" if t.startswith("quarterly") else None)
        base = t[len(kind):] if kind else ""
        metric = TS_TYPES.get(base)
        if metric is None:
            continue
        for v in res.get(t) or []:
            if not v:
                continue
            val = num((v.get("reportedValue") or {}).get("raw"))
            try:
                d = date.fromisoformat(str(v.get("asOfDate"))[:10])
            except ValueError:
                continue
            if val is None:
                continue
            key = (kind, metric, d)
            if key not in best or _RANK[base] < best[key][0]:
                best[key] = (_RANK[base], abs(val) if metric in POSITIVE else val, v.get("currencyCode"))
    raw = [(k, m, d, val, ccy) for (k, m, d), (_, val, ccy) in best.items()]
    annual_ends = sorted({d for k, _, d, _, _ in raw if k == "annual"})
    fy_end_month = _month_end_ref(annual_ends[-1]).month if annual_ends else 12
    out = []
    for kind, metric, d, val, ccy in raw:
        period = f"FY{d.year}" if kind == "annual" else _quarter_label(d, fy_end_month)
        unit = "shares" if metric.startswith("shares") else (ccy or None)
        out.append({"metric": metric, "period": period, "period_end": d, "value": val, "unit": unit,
                    "filed_at": None, "source_ref": f"yahoo:{kind}{metric}:{symbol}:{d.isoformat()}"})
    return out


def fundamentals(symbol: str, now: datetime | None = None) -> list[dict]:
    """Jahres- und Quartalszahlen eines Unternehmens (eine Anfrage). Leere Liste, wenn Yahoo keine hat."""
    end = int((now or datetime.now(timezone.utc)).timestamp())
    types = ",".join(f"{k}{t}" for k in ("annual", "quarterly") for t in TS_TYPES)
    data = _get(f"/ws/fundamentals-timeseries/v1/finance/timeseries/{symbol}",
                {"type": types, "period1": end - TS_YEARS * 366 * 86400, "period2": end})
    return parse_timeseries(data, symbol)


def search(query: str, quotes: int = 10, news: int = 0) -> dict:
    data = _get("/v1/finance/search", {"q": query, "quotesCount": quotes, "newsCount": news,
                                       "enableFuzzyQuery": "false", "listsCount": 0})
    results = []
    for q in data.get("quotes") or []:
        if not q.get("symbol"):
            continue
        results.append({
            "symbol": q.get("symbol"),
            "name": q.get("longname") or q.get("shortname") or q.get("symbol"),
            "exchange": q.get("exchDisp") or q.get("exchange"),
            "type": (q.get("quoteType") or "").lower(),
            "sector": q.get("sectorDisp") or q.get("sector"),
            "industry": q.get("industryDisp") or q.get("industry"),
        })
    news_items = []
    for n in data.get("news") or []:
        if not n.get("link") or not n.get("title"):
            continue
        news_items.append({
            "title": n.get("title"),
            "url": n.get("link"),
            "source": n.get("publisher"),
            "published_at": from_ts(n.get("providerPublishTime")),
            "related": n.get("relatedTickers") or [],
            "provider": NAME,
        })
    return {"quotes": results, "news": news_items}
