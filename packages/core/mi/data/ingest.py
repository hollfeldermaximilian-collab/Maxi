"""Abruf-Logik: Anbieterauswahl (Priorität + Entitlement + Konfiguration), Ausweichquellen und Speicherung.

* Es werden nur Anbieter verwendet, die aktiv UND konfiguriert sind und das Segment laut Entitlement abdecken.
* Ausweichen auf die nächste Quelle nur bei gleicher Semantik (gleiche Datenart); die Lizenz des tatsächlich
  verwendeten Anbieters wird gespeichert und angezeigt (z. B. "inoffiziell").
* Ohne passende Quelle passiert nichts – der Kurs bleibt "keine_quelle" (es wird nichts erfunden).
* Anbieterfehler erzeugen einen Datenalarm (dedupliziert) und werden pro Anbieter gezählt.
"""
from __future__ import annotations

import logging
from collections import defaultdict
from collections.abc import Callable
from datetime import date, datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import AppSetting, Bar, CompanyProfile, Fundamental, Instrument, Quote
from ..providers import registry
from ..providers.base import CircuitOpen, Disabled, NotConfigured, ProviderError
from ..util import utcnow
from . import licensing, read, store
from .calendar import expected_sessions, market_state, session_close_utc
from .normalize import currency_factor
from .settings import cfg

log = logging.getLogger(__name__)

SPLIT_ADJUSTED = {"yahoo_public": True, "twelvedata": True, "fmp": True, "finnhub": True, "polygon": False,
                  "alphavantage": False, "coingecko": False, "ecb": False}


class Outcome:
    """Sammelt Ergebnisse eines Laufs (für Job-Rückgabe und Admin-Anzeige)."""

    def __init__(self):
        self.counts: dict[str, int] = defaultdict(int)
        self.errors: dict[str, str] = {}
        self.not_configured: dict[str, str] = {}
        self.providers_used: set[str] = set()

    def add(self, key: str, n: int = 1) -> None:
        self.counts[key] += n

    def as_dict(self) -> dict:
        return {"counts": dict(self.counts), "errors": self.errors, "not_configured": self.not_configured,
                "providers": sorted(self.providers_used)}


def _provider_error(db: Session, out: Outcome, provider: str, exc: Exception) -> None:
    if isinstance(exc, (NotConfigured, Disabled)):
        out.not_configured[provider] = str(exc)
        return
    out.errors[provider] = str(exc)[:300]
    if isinstance(exc, CircuitOpen):
        return
    if isinstance(exc, ProviderError) and exc.status in (404, 400):
        return  # Symbol unbekannt – kein Anbieterausfall
    try:
        from ..alerts.notify import raise_alert

        with db.begin_nested():
            raise_alert(db, category="daten", kind="anbieter_fehler", title=f"Datenquelle {provider}: Abruf fehlgeschlagen",
                        message=f"{exc}. Es werden die letzten gültigen Werte mit Alter angezeigt; "
                                "Ausweichquellen werden nur bei gleicher Semantik genutzt.",
                        dedupe_key=f"provider_error:{provider}", priority="normal", data={"provider": provider})
    except Exception as e:  # noqa: BLE001
        log.debug("Alarm nicht möglich: %s", e)


# ============================================================== Auswahl
def candidates(kind: str, inst: Instrument, data_type: str) -> list[str]:
    """Aktive, konfigurierte, abdeckende Anbieter in Prioritätsreihenfolge."""
    pr = cfg().get(f"{kind}_priority") or {}
    if isinstance(pr, dict):
        seg = registry.segment(inst.asset_class, store.region_key(inst))
        lst = pr.get(seg) or pr.get("default") or []
        if inst.asset_class in ("stock", "etf") and seg not in pr:
            lst = pr.get("default") or []
    else:
        lst = list(pr)
    out = []
    for p in lst:
        if p not in registry.PROVIDERS or not registry.active(p):
            continue
        if not registry.covers(p, inst.asset_class, store.region_key(inst), data_type):
            continue
        out.append(p)
    return out


def symbol(db: Session, inst: Instrument, provider: str) -> str | None:
    """Anbietersymbol: gespeichertes Symbol (zeitabhängig) oder Ableitung aus dem Ticker."""
    s = read.provider_symbol(db, inst.id, provider)
    if s:
        return s
    reg = store.region_key(inst)
    ac = inst.asset_class
    if provider == "yahoo_public":
        return inst.ticker
    if provider == "coingecko":
        return None
    mod = _module(provider)
    fn = getattr(mod, "symbol_for", None) if mod else None
    if fn is None:
        return None
    try:
        return fn(inst.ticker, ac, reg, inst.mic)
    except TypeError:
        return fn(inst.ticker, ac, reg)


def _module(provider: str):
    import importlib

    try:
        return importlib.import_module(f"mi.providers.{provider}")
    except ModuleNotFoundError:
        return None


# ============================================================== Kurse
def _eod_fix(inst: Instrument, q: dict) -> dict:
    """Tagesendwerte: Ereigniszeit = Sitzungsschluss des Handelstags (nicht Kerzenbeginn)."""
    if q.get("eod_only") and q.get("event_time") is not None:
        close = session_close_utc(store.calendar_mic(inst), q["event_time"].date())
        if close is not None:
            q["event_time"] = close
            q["reference_date"] = None
    return q


def _fetch_quotes(db: Session, provider: str, insts: list[Instrument]) -> dict[int, dict]:
    """Holt Kurse für mehrere Instrumente eines Anbieters (Batch, wo möglich)."""
    syms = {i.id: symbol(db, i, provider) for i in insts}
    syms = {k: v for k, v in syms.items() if v}
    out: dict[int, dict] = {}
    if not syms:
        return out
    if provider == "yahoo_public":
        from ..providers import yahoo_public as y

        res = y.spark(list(syms.values()), range_="1d", interval="5m")
        for iid, s in syms.items():
            r = res.get(s)
            if r and r.get("price") is not None and r.get("quote_time") is not None:
                out[iid] = {"price": r["price"], "reference_close": r.get("prev_close"), "change": r.get("change"),
                            "change_pct": r.get("change_pct"), "day_high": r.get("day_high"),
                            "day_low": r.get("day_low"), "volume": r.get("volume"), "high_52w": r.get("high_52w"),
                            "low_52w": r.get("low_52w"), "currency": r.get("currency"), "event_time": r["quote_time"],
                            "market_state": {"open": "open", "pre": "pre", "post": "post", "closed": "closed"}.get(
                                r.get("market_state") or "")}
        return out
    if provider == "fmp":
        from ..providers import fmp

        res = fmp.batch_quotes(list(syms.values()))
        for iid, s in syms.items():
            if res.get(s):
                out[iid] = res[s]
        return out
    mod = _module(provider)
    for iid, s in syms.items():
        if provider == "polygon":
            q = mod.prev_close(s)
        else:
            q = mod.quote(s)
        if q:
            out[iid] = q
    return out


def refresh_quotes(db: Session, insts: list[Instrument], *, now: datetime | None = None,
                   skip_closed_with_close: bool = True) -> dict:
    """Aktualisiert Kurse; pro Instrument erster passender Anbieter, bei Fehlern Ausweichen auf den nächsten."""
    now = now or utcnow()
    out = Outcome()
    todo: list[Instrument] = []
    for inst in insts:
        if inst.asset_class == "crypto":
            continue  # eigener Job (CoinGecko-Batch)
        if skip_closed_with_close:
            q = db.get(Quote, inst.id)
            ms = market_state(store.calendar_mic(inst), now)
            if (q is not None and q.event_time and not ms.is_open and ms.last_close_utc
                    and q.event_time >= ms.last_close_utc - timedelta(minutes=1) and q.provider):
                out.add("skipped_closed")
                continue
        todo.append(inst)
    remaining = {i.id: i for i in todo}
    attempts: dict[int, list[str]] = {i.id: candidates("quote", i, registry.QUOTES) for i in todo}
    for c in attempts.values():
        if not c:
            out.add("no_source")
    rnd = 0
    while remaining and rnd < 4:
        groups: dict[str, list[Instrument]] = defaultdict(list)
        for iid, inst in list(remaining.items()):
            c = attempts.get(iid) or []
            if len(c) <= rnd:
                remaining.pop(iid)
                continue
            groups[c[rnd]].append(inst)
        for provider, group in groups.items():
            try:
                got = _fetch_quotes(db, provider, group)
            except Exception as exc:  # noqa: BLE001 – Anbieterfehler → nächste Runde mit Ausweichquelle
                _provider_error(db, out, provider, exc)
                continue
            out.providers_used.add(provider)
            for inst in group:
                q = got.get(inst.id)
                if not q:
                    continue
                res = store.upsert_quote(db, inst, _eod_fix(inst, dict(q)), provider, now=now)
                out.add(res["status"])
                remaining.pop(inst.id, None)
        rnd += 1
    return out.as_dict()


# ============================================================== Krypto
def refresh_crypto(db: Session, *, now: datetime | None = None) -> dict:
    """CoinGecko-Top-N (Kurse, Marktkapitalisierung, Volumen) + Globalwerte → AppSetting data:crypto_global."""
    from ..providers import coingecko
    from .universe import ensure_crypto

    now = now or utcnow()
    out = Outcome()
    if not registry.active("coingecko"):
        ok, reason = registry.configured("coingecko")
        out.not_configured["coingecko"] = reason or "deaktiviert"
        return out.as_dict()
    c = cfg()
    vs = str(c.get("crypto_vs") or "eur").lower()
    try:
        coins = coingecko.markets(vs, int(c.get("crypto_top_n") or 20))
    except Exception as exc:  # noqa: BLE001
        _provider_error(db, out, "coingecko", exc)
        return out.as_dict()
    out.providers_used.add("coingecko")
    insts = {i.ticker: i for i in ensure_crypto(db, coins, vs.upper())}
    for coin in coins:
        inst = insts.get(f"{coin['symbol']}-{vs.upper()}")
        if inst is None:
            continue
        q = {k: coin.get(k) for k in ("price", "change", "change_pct", "reference_close", "day_high", "day_low",
                                      "volume", "market_cap", "event_time")}
        q["currency"] = vs.upper()
        q["market_state"] = "open"
        res = store.upsert_quote(db, inst, q, "coingecko", now=now)
        out.add(res["status"])
        meta = dict(inst.meta or {})
        meta.update(rank=coin.get("rank"), change_7d=coin.get("change_7d"), change_30d=coin.get("change_30d"),
                    change_1y=coin.get("change_1y"), circulating_supply=coin.get("circulating_supply"),
                    max_supply=coin.get("max_supply"), ath=coin.get("ath"), as_of=now.isoformat())
        inst.meta = meta
    try:
        raw = coingecko.global_raw()
        if raw:
            store_crypto_global(db, raw, now)
            out.add("global")
    except Exception as exc:  # noqa: BLE001
        _provider_error(db, out, "coingecko", exc)
    return out.as_dict()


CRYPTO_GLOBAL_KEY = "data:crypto_global"


def store_crypto_global(db: Session, raw: dict, now: datetime | None = None) -> None:
    now = now or utcnow()
    from ..util import from_ts, num

    caps = raw.get("total_market_cap") or {}
    vols = raw.get("total_volume") or {}
    pct = raw.get("market_cap_percentage") or {}
    value = {
        "data": raw,  # Rohform (F-MARKETS normalisiert beide Formen)
        "total_market_cap_eur": num(caps.get("eur")), "total_volume_eur": num(vols.get("eur")),
        "btc_dominance": num(pct.get("btc")), "eth_dominance": num(pct.get("eth")),
        "provider": "coingecko", "license": registry.license_for("coingecko"),
        "event_time": (from_ts(raw.get("updated_at")) or now).isoformat(), "received_at": now.isoformat(),
        "attribution": "Data provided by CoinGecko",
    }
    row = db.get(AppSetting, CRYPTO_GLOBAL_KEY)
    if row is None:
        db.add(AppSetting(key=CRYPTO_GLOBAL_KEY, value=value))
    else:
        row.value = value
    db.flush()


# ============================================================== Tageskerzen
def _fetch_daily(db: Session, provider: str, inst: Instrument, start: date,
                 end: date) -> tuple[list[dict], list[dict], str | None]:
    """→ (Kerzen, Kapitalmaßnahmen, gelieferte Währung oder None)."""
    s = symbol(db, inst, provider)
    if not s:
        return [], [], None
    if provider == "yahoo_public":
        from ..providers import yahoo_public as y

        days = (end - start).days
        if inst.asset_class == "fx" and days <= FX_HOURLY_MAX_DAYS:
            rng_h = "5d" if days <= 4 else "1mo" if days <= 29 else "3mo" if days <= 89 else "6mo" if days <= 179 \
                else "1y"
            res = y.chart(s, range_=rng_h, interval="1h", events=False)
            return fx_daily_from_hourly(res.get("bars") or []), [], (res.get("meta") or {}).get("currency")
        rng = "5d" if days <= 5 else "1mo" if days <= 30 else "6mo" if days <= 180 else "1y" if days <= 366 else \
            "2y" if days <= 731 else "5y" if days <= 1830 else "10y" if days <= 3660 else "max"
        res = y.chart(s, range_=rng, interval="1d", events=True)
        ccy = (res.get("meta") or {}).get("currency")
        res["bars"] = yahoo_daily_dates(res.get("bars") or [], (res.get("meta") or {}).get("exchangeTimezoneName"))
        if inst.asset_class == "fx":
            # Historie aus Tageskerzen (Schluss = Folgeeröffnung), jüngster Monat exakt aus Stundenkerzen
            # (die letzte Tageskerze hat keine Folgekerze und trüge sonst den Kurs vom Tagesbeginn als Schluss).
            merged = {b["ts"]: b for b in fx_close_from_next_open(res["bars"])}
            try:
                recent = y.chart(s, range_="1mo", interval="1h", events=False).get("bars") or []
                merged.update({b["ts"]: b for b in fx_daily_from_hourly(recent)})
            except Exception as exc:  # noqa: BLE001 – ohne Stundenkerzen bleibt die Tagesreihe
                log.info("Devisen-Stundenkerzen %s nicht verfügbar: %s", s, exc)
            res["bars"] = [merged[k] for k in sorted(merged)]
        major, factor = currency_factor(ccy)
        actions = [{"kind": "dividend", "ex_date": d["date"].date(), "value": d["amount"] / factor,
                    "currency": major} for d in res.get("dividends") or []
                   if d.get("date") and d.get("amount")]
        actions += [{"kind": "split", "ex_date": sp["date"].date(), "value": sp["ratio"],
                     "details": {"text": sp.get("text")}} for sp in res.get("splits") or []
                    if sp.get("date") and sp.get("ratio")]
        return res.get("bars") or [], actions, ccy
    if provider == "polygon":
        from ..providers import polygon

        return polygon.daily_aggs(s, start, end, adjusted=False), [], None
    if provider == "fmp":
        from ..providers import fmp

        return fmp.eod(s, start, end), [], None
    if provider == "twelvedata":
        from ..providers import twelvedata

        n = min(5000, max(5, int((end - start).days * 0.72) + 5))
        return twelvedata.time_series(s, "1d", n), [], None
    if provider == "alphavantage":
        from ..providers import alphavantage

        full = (end - start).days > 140
        if inst.asset_class == "fx":
            return alphavantage.fx_daily(inst.ticker[:3], inst.ticker[3:], full), [], None
        return alphavantage.daily(s, full), [], None
    if provider == "finnhub":
        from ..providers import finnhub

        return finnhub.candles(s, datetime.combine(start, datetime.min.time()),
                               datetime.combine(end, datetime.min.time()) + timedelta(days=1)), [], None
    if provider == "coingecko":
        from ..providers import coingecko

        # ≥ 91 Tage → Tagesauflösung. Punkte um 00:00 UTC sind der Schluss des Vortags.
        # Die öffentliche/Demo-API liefert höchstens 365 Tage ("max" → HTTP 401); längere Historie nur mit Pro-Tarif.
        days = min(365, max(91, (utcnow().date() - start).days + 1))
        pts = coingecko.market_chart(s, days, inst.currency.lower() if inst.currency else "eur")
        for p in pts:
            t = p["ts"]
            if t.hour == 0 and t.minute == 0 and t.second == 0:
                p["ts"] = t - timedelta(days=1)
            else:
                p["complete"] = False
        return pts, [], None
    return [], [], None


# ============================================================== Tageskerzen: Anbieter-Eigenheiten
FX_DAY_CUT_UTC = 22  # Devisen-Handelstag endet 22:00 UTC (New-York-Schluss, wie calendar.session_close_utc("FX"))
FX_HOURLY_MAX_DAYS = 365  # bis hierhin Devisen-Tageskerzen aus Stundenkerzen (Yahoo: 1h höchstens ~730 Tage)


def yahoo_daily_dates(bars: list[dict], exchange_tz: str | None) -> list[dict]:
    """Yahoo-Tageskerzen tragen den Sitzungsbeginn in der Börsenzeitzone *des Anbieters* als Zeitstempel
    (Futures: 00:00 New York = 05:00 UTC). Das Handelsdatum muss in dieser Zeitzone bestimmt werden –
    in der Zeitzone des Handelsplatzes (CME: Chicago) läge 00:00 New York auf dem Vortag."""
    if not exchange_tz:
        return bars
    try:
        z = ZoneInfo(exchange_tz)
    except Exception:  # noqa: BLE001 – unbekannte Zeitzone: Anbieterwerte unverändert
        return bars
    out = []
    for b in bars:
        t = b.get("ts")
        if t is None:
            continue
        aware = t if t.tzinfo is not None else t.replace(tzinfo=timezone.utc)
        d = aware.astimezone(z).date()
        out.append({**b, "ts": datetime(d.year, d.month, d.day)})
    return out


def fx_daily_from_hourly(hourly: list[dict], now: datetime | None = None) -> list[dict]:
    """Devisen-Tageskerzen aus Stundenkerzen (Handelstag D = [D-1 22:00, D 22:00) UTC, nur Mo–Fr).

    Grund: Yahoo-Tageskerzen für Devisen haben als "Schluss" den Kurs vom Tagesbeginn (00:00 London) –
    nachgewiesen gegen Stundenkerzen und EZB-Referenzkurse (docs/DATENABGLEICH.md)."""
    now = now or utcnow()
    days: dict[date, dict] = {}
    for b in sorted((x for x in hourly if x.get("ts") is not None and x.get("close") is not None),
                    key=lambda x: x["ts"]):
        t = b["ts"].astimezone(timezone.utc).replace(tzinfo=None) if b["ts"].tzinfo else b["ts"]
        d = (t + timedelta(hours=24 - FX_DAY_CUT_UTC)).date()
        if d.weekday() >= 5:
            continue  # Wochenende: keine Devisensitzung (vereinzelte Nachzügler-Ticks)
        hi = b.get("high") if b.get("high") is not None else b["close"]
        lo = b.get("low") if b.get("low") is not None else b["close"]
        op = b.get("open") if b.get("open") is not None else b["close"]
        g = days.get(d)
        if g is None:
            days[d] = {"ts": datetime(d.year, d.month, d.day), "open": op, "high": max(hi, op, b["close"]),
                       "low": min(lo, op, b["close"]), "close": b["close"], "adj_close": None, "volume": None}
        else:
            g["high"] = max(g["high"], hi, b["close"])
            g["low"] = min(g["low"], lo, b["close"])
            g["close"] = b["close"]
    out = []
    for d in sorted(days):
        bar = days[d]
        cut = datetime(d.year, d.month, d.day, FX_DAY_CUT_UTC)
        if cut > now:
            bar["complete"] = False
        out.append(bar)
    return out


def fx_close_from_next_open(bars: list[dict]) -> list[dict]:
    """Ältere Devisen-Historie (nur Tageskerzen verfügbar): Schluss von D = Eröffnung der Folgekerze
    (= Kurs um 00:00 London, ≈ New-York-Schluss von D); Wochenend-Kerzen dienen nur als Folgekerze."""
    rows = sorted((b for b in bars if b.get("ts") is not None), key=lambda x: x["ts"])
    out = []
    for i, b in enumerate(rows):
        if b["ts"].weekday() >= 5:
            continue
        nxt = rows[i + 1] if i + 1 < len(rows) else None
        x = dict(b)
        if nxt is not None and nxt.get("open") is not None:
            x["close"] = nxt["open"]
            x["adj_close"] = None
        # Hoch/Tief der Anbieterkerze umfassen Eröffnung/Schluss nicht immer (Zeitpunkte verschieden):
        # Spanne auf die tatsächlich gehandelten Kurse dieser Kerze erweitern.
        vals = [v for v in (x.get("open"), x.get("high"), x.get("low"), x.get("close")) if v is not None]
        if vals:
            x["high"], x["low"] = max(vals), min(vals)
        out.append(x)
    return out


def update_daily_bars(db: Session, inst: Instrument, *, start: date | None = None, end: date | None = None,
                      now: datetime | None = None) -> dict:
    """Backfill (ohne Bestand) bzw. inkrementell ab der letzten Kerze; danach Lückenprüfung."""
    now = now or utcnow()
    out = Outcome()
    last = db.scalar(select(func.max(Bar.ts)).where(Bar.instrument_id == inst.id, Bar.interval == "1d"))
    if start is None:
        start = (last.date() - timedelta(days=7)) if last else (now.date() - timedelta(days=365 * int(cfg().get("backfill_years") or 5)))
    end = end or now.date()
    provs = candidates("bars", inst, registry.BARS_DAILY)
    if inst.asset_class == "crypto" and registry.active("coingecko") and "coingecko" not in provs:
        provs.insert(0, "coingecko")
    if not provs:
        out.add("no_source")
        return out.as_dict()
    for provider in provs:
        try:
            bars, actions, ccy = _fetch_daily(db, provider, inst, start, end)
        except Exception as exc:  # noqa: BLE001
            _provider_error(db, out, provider, exc)
            continue
        if not bars and not actions:
            continue
        out.providers_used.add(provider)
        bars = [b for b in bars if b.get("ts") is not None and start <= b["ts"].date() <= end + timedelta(days=1)]
        if actions:
            st = store.upsert_corporate_actions(db, inst, actions, provider)
            out.add("actions_inserted", st.get("inserted", 0))
        st = store.upsert_bars(db, inst, bars, "1d", provider, split_adjusted=SPLIT_ADJUSTED.get(provider, False),
                               currency=ccy)
        for k in ("inserted", "updated", "revised", "unchanged", "quarantined", "conflicts"):
            out.add(k, st[k])
        break
    out.counts["gaps"] = len(detect_gaps(db, inst, days=90, now=now))
    return out.as_dict()


def detect_gaps(db: Session, inst: Instrument, days: int = 90, now: datetime | None = None) -> list[date]:
    """Erwartete Handelstage ohne Tageskerze (nur innerhalb des vorhandenen Bestands)."""
    now = now or utcnow()
    have = [t.date() for t in db.scalars(select(Bar.ts).where(
        Bar.instrument_id == inst.id, Bar.interval == "1d", Bar.ts >= datetime.combine(
            now.date() - timedelta(days=days), datetime.min.time())))]
    if len(have) < 2:
        return []
    first, last = min(have), max(have)
    exp = expected_sessions(store.calendar_mic(inst), first, last)
    s = set(have)
    return [d for d in exp if d not in s]


def update_intraday(db: Session, inst: Instrument, *, now: datetime | None = None) -> dict:
    now = now or utcnow()
    out = Outcome()
    interval = str(cfg().get("intraday_interval") or "5m")
    for provider in candidates("intraday", inst, registry.BARS_INTRADAY):
        s = symbol(db, inst, provider)
        if not s:
            continue
        try:
            if provider == "yahoo_public":
                from ..providers import yahoo_public as y

                res = y.chart(s, range_=f"{int(cfg().get('intraday_days') or 5)}d", interval=interval, events=False)
                bars, ccy = res.get("bars") or [], (res.get("meta") or {}).get("currency")
            elif provider == "twelvedata":
                from ..providers import twelvedata

                bars, ccy = twelvedata.time_series(s, interval, 300), None
            else:
                continue
        except Exception as exc:  # noqa: BLE001
            _provider_error(db, out, provider, exc)
            continue
        step = {"1m": 1, "5m": 5, "15m": 15, "30m": 30, "1h": 60}.get(interval, 5)
        for b in bars:  # letzte Kerze ist noch offen
            b["complete"] = b["ts"] + timedelta(minutes=step) <= now
        st = store.upsert_bars(db, inst, bars, interval, provider, split_adjusted=SPLIT_ADJUSTED.get(provider, False),
                               currency=ccy)
        out.providers_used.add(provider)
        for k in ("inserted", "updated", "revised", "quarantined"):
            out.add(k, st[k])
        break
    return out.as_dict()


# ============================================================== Fundamentaldaten / Profile / Maßnahmen
def update_fundamentals(db: Session, inst: Instrument, *, now: datetime | None = None) -> dict:
    now = now or utcnow()
    out = Outcome()
    region = store.region_key(inst)
    for provider in cfg().get("fundamentals_priority") or []:
        if provider not in registry.PROVIDERS or not registry.active(provider):
            continue
        if not registry.covers(provider, inst.asset_class, region, registry.FUNDAMENTALS):
            continue
        try:
            rows, prof = _fetch_fundamentals(db, provider, inst)
        except Exception as exc:  # noqa: BLE001
            _provider_error(db, out, provider, exc)
            continue
        if prof:
            store.upsert_profile(db, inst, prof, provider, now=now)
        if rows:
            st = store.upsert_fundamentals(db, inst, rows, provider, now=now)
            out.providers_used.add(provider)
            for k, v in st.items():
                out.add(k, v)
    meta = dict(inst.meta or {})
    meta["fundamentals_checked_at"] = now.isoformat()
    inst.meta = meta
    store.refresh_derived(db, inst)
    return out.as_dict()


def _fetch_fundamentals(db: Session, provider: str, inst: Instrument) -> tuple[list[dict], dict | None]:
    if provider == "sec":
        from ..providers import sec

        if store.region_key(inst) != "US" or inst.asset_class != "stock":
            return [], None
        cik = (inst.meta or {}).get("cik") or sec.cik_for(inst.ticker)
        if not cik:
            return [], None
        if not (inst.meta or {}).get("cik"):
            inst.meta = {**(inst.meta or {}), "cik": int(cik)}
        return sec.company_facts(cik)["rows"], None
    s = symbol(db, inst, provider)
    if not s:
        return [], None
    if provider == "fmp":
        from ..providers import fmp

        rows = []
        for period in ("annual", "quarter"):
            rows += fmp.statements(s, period, 8 if period == "quarter" else 5)
        return rows, fmp.profile(s)
    if provider == "finnhub":
        from ..providers import finnhub

        prof = finnhub.profile(s)
        rows = finnhub.basic_financials(s, (prof or {}).get("currency") or inst.currency)
        if prof and prof.get("shares_outstanding"):
            rows.append({"metric": "shares_outstanding", "period": "LATEST", "period_end": utcnow().date(),
                         "value": prof["shares_outstanding"], "unit": "shares", "filed_at": None,
                         "source_ref": "finnhub:profile2:shareOutstanding"})
        return rows, prof
    if provider == "alphavantage":
        from ..providers import alphavantage

        prof, rows = alphavantage.overview(s)
        return rows, prof
    if provider == "yahoo_public":
        from ..providers import yahoo_public as y

        return (y.fundamentals(s) if inst.asset_class == "stock" else []), None
    return [], None


def update_corporate_actions(db: Session, inst: Instrument) -> dict:
    out = Outcome()
    for provider in candidates("corporate_actions", inst, registry.CORP_ACTIONS):
        s = symbol(db, inst, provider)
        if not s:
            continue
        try:
            if provider == "polygon":
                from ..providers import polygon

                actions = polygon.splits(s) + polygon.dividends(s)
            elif provider == "yahoo_public":
                _bars, actions, _ccy = _fetch_daily(db, provider, inst, utcnow().date() - timedelta(days=730),
                                                    utcnow().date())
            elif provider == "fmp":
                continue  # FMP-Kalender werden marktweit über data.calendar abgerufen (F-MACRO)
            else:
                continue
        except Exception as exc:  # noqa: BLE001
            _provider_error(db, out, provider, exc)
            continue
        st = store.upsert_corporate_actions(db, inst, actions, provider)
        out.providers_used.add(provider)
        for k, v in st.items():
            out.add(k, v)
        break
    return out.as_dict()


# ============================================================== EZB-Referenzkurse
def update_fx_reference(db: Session, *, last_n: int = 5, start: str | None = None, now: datetime | None = None) -> dict:
    """EZB-Referenzkurse (14:15 MEZ) als Tageskerzen mit Flag "referenzkurs" und – nur wenn keine
    Marktquelle für das Paar aktiv ist – als Kurs (Tagesendwert, Status "Schlusskurs")."""
    from ..providers import ecb

    now = now or utcnow()
    out = Outcome()
    if not registry.active("ecb"):
        out.not_configured["ecb"] = "deaktiviert"
        return out.as_dict()
    try:
        rates = ecb.reference_rates(last_n=last_n, start=start)
    except Exception as exc:  # noqa: BLE001
        _provider_error(db, out, "ecb", exc)
        return out.as_dict()
    out.providers_used.add("ecb")
    flags_for: dict[str, tuple[str, ...]] = {t: ("referenzkurs",) for t in rates}
    known = {t for (t,) in db.execute(select(Instrument.ticker).where(Instrument.asset_class == "fx")).all()}
    for ticker in sorted(known - set(rates)):
        crossed = cross_reference_rates(ticker, rates)
        if crossed:
            rates[ticker] = crossed
            flags_for[ticker] = ("referenzkurs", "berechnet")
    for ticker, rows in rates.items():
        inst = db.scalar(select(Instrument).where(Instrument.ticker == ticker, Instrument.asset_class == "fx"))
        if inst is None or not rows:
            continue
        flags = flags_for.get(ticker, ("referenzkurs",))
        market_sources = [p for p in candidates("quote", inst, registry.QUOTES) if p != "ecb"]
        bars = [{"ts": datetime(r["ref_date"].year, r["ref_date"].month, r["ref_date"].day), "open": None,
                 "high": None, "low": None, "close": r["value"], "adj_close": None, "volume": None} for r in rows]
        if not market_sources:
            st = store.upsert_bars(db, inst, bars, "1d", "ecb", extra_flags=flags)
            out.add("bars_inserted", st["inserted"])
            last = rows[-1]
            prev = rows[-2]["value"] if len(rows) > 1 else None
            q = {"price": last["value"], "reference_close": prev, "event_time": last["event_time"],
                 "reference_date": rows[-2]["ref_date"] if len(rows) > 1 else None, "currency": inst.currency,
                 "market_state": "closed", "eod_only": True, "quality_flags": list(flags)}
            res = store.upsert_quote(db, inst, q, "ecb", now=now, delay_minutes=None)
            out.add(res["status"])
        else:
            out.add("skipped_market_source")
    return out.as_dict()


def cross_reference_rates(ticker: str, rates: dict[str, list[dict]]) -> list[dict] | None:
    """Kreuzkurs aus zwei EZB-Referenzkursen, z. B. USDJPY = EURJPY / EURUSD (gleicher Fixing-Tag).

    Die EZB veröffentlicht nur Kurse gegen den Euro; Kreuzkurse werden daraus berechnet und als
    "berechnet" gekennzeichnet."""
    if len(ticker) != 6 or not ticker.isalpha():
        return None
    base, quote = ticker[:3].upper(), ticker[3:].upper()
    if "EUR" in (base, quote):
        return None
    a, b = rates.get(f"EUR{base}"), rates.get(f"EUR{quote}")
    if not a or not b:
        return None
    by_day = {r["ref_date"]: r for r in a}
    out = []
    for r in b:
        ra = by_day.get(r["ref_date"])
        if ra and ra["value"]:
            out.append({"ref_date": r["ref_date"], "value": round(r["value"] / ra["value"], 6),
                        "event_time": r["event_time"]})
    return out or None


# ============================================================== US-Renditen aus amtlichen Tageswerten
# Board of Governors H.15 (über FRED, gemeinfrei). Nur wenn keine Marktquelle für das Instrument aktiv ist.
RATE_SERIES = {"^IRX": "FRED:DGS3MO", "^FVX": "FRED:DGS5", "^TNX": "FRED:DGS10", "^TYX": "FRED:DGS30"}


def update_rates_reference(db: Session, *, days: int = 400, now: datetime | None = None) -> dict:
    """US-Staatsanleihen-Renditen (Tageswerte der Fed, H.15) als Kurs mit Flag "tageswert" und Tageskerzen."""
    from ..macro import read as macro_read

    now = now or utcnow()
    out = Outcome()
    for ticker, series_id in RATE_SERIES.items():
        inst = db.scalar(select(Instrument).where(Instrument.ticker == ticker, Instrument.asset_class == "rate"))
        if inst is None:
            continue
        if [p for p in candidates("quote", inst, registry.QUOTES) if p != "fred"]:
            out.add("skipped_market_source")
            continue
        hist = macro_read.history(db, series_id, start=now.date() - timedelta(days=days))
        if not hist:
            out.add("keine_daten")
            continue
        out.providers_used.add("fred")
        bars = [{"ts": datetime(d.year, d.month, d.day), "open": None, "high": None, "low": None, "close": v,
                 "adj_close": None, "volume": None} for d, v in hist]
        st = store.upsert_bars(db, inst, bars, "1d", "fred", extra_flags=("tageswert",), license=licensing.PUBLIC_DOMAIN)
        out.add("bars_inserted", st["inserted"])
        (d, v), prev = hist[-1], (hist[-2] if len(hist) > 1 else None)
        q = {"price": v, "reference_close": prev[1] if prev else None, "event_time": datetime(d.year, d.month, d.day),
             "reference_date": prev[0] if prev else None, "currency": inst.currency, "market_state": "closed",
             "eod_only": True, "quality_flags": ["tageswert"]}
        res = store.upsert_quote(db, inst, q, "fred", now=now, delay_minutes=None, license=licensing.PUBLIC_DOMAIN)
        out.add(res["status"])
    return out.as_dict()


# ============================================================== Hilfen für Jobs
def rotate(db: Session, insts: list[Instrument], key: Callable[[Instrument], Any], n: int) -> list[Instrument]:
    return sorted(insts, key=key)[:max(1, n)]


# Yahoo liefert 20 Kurse je Anfrage (spark) und ist auf 90 Anfragen/Minute gedrosselt: Instrumente, deren erste
# Quelle Yahoo ist, brauchen nicht die kleinen Stapel der Anbieter mit Kontingent (z. B. 8 Anfragen/Minute).
YAHOO_QUOTE_BATCH = 400
YAHOO_BARS_BATCH = 150
YAHOO_FUNDAMENTALS_BATCH = 40
YAHOO_FUNDAMENTALS_EVERY = timedelta(hours=20)  # Geschäftszahlen ändern sich quartalsweise – höchstens ~1×/Tag


def split_yahoo_first(insts: list[Instrument], kind: str, data_type: str) -> tuple[list[Instrument], list[Instrument]]:
    """(Instrumente mit Yahoo als erster Quelle, übrige) – für die Stapelgröße der Abrufjobs."""
    first, rest = [], []
    for i in insts:
        (first if candidates(kind, i, data_type)[:1] == ["yahoo_public"] else rest).append(i)
    return first, rest


def pick_batch(db: Session, insts: list[Instrument], key: Callable[[Instrument], Any], n: int, *, kind: str,
               data_type: str, yahoo_n: int) -> list[Instrument]:
    """Stapel für einen Abruflauf: kleine Rotation für Anbieter mit Kontingent, großer Stapel für Yahoo."""
    yahoo, rest = split_yahoo_first(insts, kind, data_type)
    out = rotate(db, rest, key, n) if rest else []
    if yahoo:
        out += rotate(db, yahoo, key, max(n, yahoo_n))
    return out


def quote_age_key(db: Session) -> Callable[[Instrument], Any]:
    rec = {q.instrument_id: (q.received_at or datetime.min) for q in db.scalars(select(Quote))}
    return lambda i: rec.get(i.id, datetime.min)


def bars_age_key(db: Session) -> Callable[[Instrument], Any]:
    last = dict(db.execute(select(Bar.instrument_id, func.max(Bar.received_at)).where(Bar.interval == "1d")
                           .group_by(Bar.instrument_id)).all())
    return lambda i: last.get(i.id) or datetime.min


def fundamentals_age_key() -> Callable[[Instrument], Any]:
    def k(i: Instrument):
        v = (i.meta or {}).get("fundamentals_checked_at")
        try:
            return datetime.fromisoformat(v) if v else datetime.min
        except ValueError:
            return datetime.min
    return k


def has_profile(db: Session) -> set[int]:
    return set(db.scalars(select(CompanyProfile.instrument_id)))


def fundamentals_count(db: Session, iid: int) -> int:
    return int(db.scalar(select(func.count()).select_from(Fundamental).where(Fundamental.instrument_id == iid)) or 0)
