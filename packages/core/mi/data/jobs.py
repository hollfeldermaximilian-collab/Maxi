"""Abrufjobs des Datenbereichs (Kap. 04/17). Alle Jobs sind idempotent.

Kein Live-Status ohne Quelle: Ohne aktiven, konfigurierten Anbieter tun die Jobs nichts
(Rückgabe `no_source`/`not_configured`), die Oberfläche zeigt dann "keine_quelle".
Im Demo-Modus pausieren alle Abrufe echter Quellen; nur `data.demo_tick` läuft.
"""
from __future__ import annotations

from datetime import datetime, timedelta

from sqlalchemy import select

from ..jobs import Cron, Every, JobContext, OnEvent, enqueue, job
from ..models import Instrument, Quote
from ..providers import registry
from ..providers.base import usage
from ..util import utcnow
from . import demo, ingest, read, store
from .calendar import market_state
from .settings import cfg, demo_mode
from .universe import ensure_instruments

CORE_CLASSES = ("index", "fx", "commodity", "rate", "volatility")


def _real(db) -> list[Instrument]:
    insts = [i for i in read.instruments(db) if not (i.meta or {}).get("demo")]
    if not insts and not demo_mode():  # Erststart: Stamm anlegen, bevor abgerufen wird
        ensure_instruments(db)
        insts = [i for i in read.instruments(db) if not (i.meta or {}).get("demo")]
    return insts


def _skip_demo() -> dict | None:
    return {"skipped": "demo_mode"} if demo_mode() else None


def _notify_alerts(ctx: JobContext, res: dict | None) -> dict | None:
    """Wunsch F-ALERTS: nach neuen Kursen Alarmauswertung ereignisgesteuert einreihen (je Lauf idempotent)."""
    ids = store.pop_updated_quotes(ctx.db)
    if ids:
        job_ = enqueue(ctx.db, "alerts.evaluate_instruments", {"instrument_ids": ids},
                       idem_key=f"alerts.evaluate_instruments:{ctx.name}:{getattr(ctx, 'job_id', None)}:"
                                f"{utcnow().strftime('%Y-%m-%dT%H:%M:%S')}")
        if isinstance(res, dict):
            res["alerts_job"] = job_.id if job_ is not None else None
    return res


@job("data.seed_universe", queue="io", schedule=Cron("15 5 * * *", tz="Europe/Berlin"), timeout=600,
     description="Instrumentenstamm, Handelsplätze und Feiertage (2 Jahre) anlegen/aktualisieren")
def seed_universe(ctx: JobContext, payload: dict) -> dict:
    res = ensure_instruments(ctx.db)
    if demo_mode():
        res["demo"] = demo.ensure(ctx.db)
    else:
        res["demo_deactivated"] = demo.deactivate(ctx.db)
    return res


@job("data.quotes_core", queue="market", schedule=Every(seconds=30, setting="quotes_core"), timeout=120,
     max_attempts=2, priority=2, provider=None, cost_category="daten",
     description="Kurse: Indizes, Devisen, Rohstoffe, Renditen, Volatilität")
def quotes_core(ctx: JobContext, payload: dict) -> dict:
    if (s := _skip_demo()):
        return s
    insts = [i for i in _real(ctx.db) if i.asset_class in CORE_CLASSES]
    return _notify_alerts(ctx, ingest.refresh_quotes(ctx.db, insts))


@job("data.quotes_universe", queue="market", schedule=Every(seconds=180, setting="quotes_universe"), timeout=240,
     max_attempts=2, priority=3, cost_category="daten",
     description="Kurse der Aktien/ETFs des Universums (rotierend, innerhalb der Anbieterlimits)")
def quotes_universe(ctx: JobContext, payload: dict) -> dict:
    if (s := _skip_demo()):
        return s
    db = ctx.db
    now = utcnow()
    insts = [i for i in _real(db) if i.asset_class in ("stock", "etf", "fund")]
    # nur Instrumente, deren Markt offen ist oder deren Schlusskurs noch fehlt
    due = []
    quotes = {q.instrument_id: q for q in db.scalars(select(Quote))}
    for i in insts:
        ms = market_state(store.calendar_mic(i), now)
        q = quotes.get(i.id)
        if ms.is_open or q is None or q.event_time is None or (
                ms.last_close_utc and q.event_time < ms.last_close_utc - timedelta(minutes=1)):
            due.append(i)
    n = int(payload.get("batch") or cfg().get("universe_quote_batch") or 40)
    batch = ingest.pick_batch(db, due, ingest.quote_age_key(db), n, kind="quote", data_type=registry.QUOTES,
                              yahoo_n=ingest.YAHOO_QUOTE_BATCH) if due else []
    res = _notify_alerts(ctx, ingest.refresh_quotes(db, batch, now=now))
    res["due"] = len(due)
    return res


@job("data.quotes_refresh", queue="market", schedule=OnEvent("Kurse für bestimmte Instrumente sofort"),
     timeout=120, max_attempts=2, priority=1, cost_category="daten",
     description="Sofortaktualisierung (payload instrument_ids), z. B. für Watchlist/Portfolio")
def quotes_refresh(ctx: JobContext, payload: dict) -> dict:
    if (s := _skip_demo()):
        return s
    ids = [int(x) for x in (payload.get("instrument_ids") or [])][:200]
    insts = [i for i in (ctx.db.get(Instrument, x) for x in ids) if i is not None and not (i.meta or {}).get("demo")]
    res = ingest.refresh_quotes(ctx.db, [i for i in insts if i.asset_class != "crypto"], skip_closed_with_close=False)
    if any(i.asset_class == "crypto" for i in insts):
        res["crypto"] = ingest.refresh_crypto(ctx.db)
    return _notify_alerts(ctx, res)


@job("data.crypto", queue="market", schedule=Every(seconds=30, setting="crypto"), timeout=90, max_attempts=2,
     priority=2, provider="coingecko", description="Krypto-Kurse (CoinGecko Top N) und Gesamtmarkt")
def crypto(ctx: JobContext, payload: dict) -> dict:
    if (s := _skip_demo()):
        return s
    return _notify_alerts(ctx, ingest.refresh_crypto(ctx.db))


@job("data.daily_bars", queue="io", schedule=Every(seconds=3600, setting="daily_bars"), timeout=900,
     max_attempts=3, priority=5, cost_category="daten",
     description="Tageskerzen: Backfill und inkrementell (rotierend), Lückenprüfung")
def daily_bars(ctx: JobContext, payload: dict) -> dict:
    if (s := _skip_demo()):
        return s
    db = ctx.db
    insts = _real(db)
    key = ingest.bars_age_key(db)
    without = sum(1 for i in insts if key(i) == datetime.min)  # noch ohne Historie → größerer Stapel
    n = int(payload.get("batch") or (60 if without > 25 else 25))
    # Yahoo-Kerzen: beim Erststart große Stapel, damit Charts und 52-Wochen-Werte nicht erst nach Stunden da sind
    batch = ingest.pick_batch(db, insts, key, n, kind="bars", data_type=registry.BARS_DAILY,
                              yahoo_n=ingest.YAHOO_BARS_BATCH if without > 25 else n) if insts else []
    out: dict = {"instruments": 0, "counts": {}, "errors": {}, "gaps": {}}
    for inst in batch:
        res = ingest.update_daily_bars(db, inst)
        ctx.heartbeat()
        out["instruments"] += 1
        for k, v in res["counts"].items():
            if k == "gaps":
                if v:
                    out["gaps"][inst.ticker] = v
                continue
            out["counts"][k] = out["counts"].get(k, 0) + v
        out["errors"].update(res["errors"])
    for inst in batch:
        store.refresh_derived(db, inst)
    return out


@job("data.backfill_instrument", queue="io", schedule=OnEvent("Backfill eines Instruments"), timeout=900,
     max_attempts=3, priority=4, cost_category="daten",
     description="Historie eines Instruments laden (payload instrument_id, years)")
def backfill_instrument(ctx: JobContext, payload: dict) -> dict:
    if (s := _skip_demo()):
        return s
    inst = ctx.db.get(Instrument, int(payload["instrument_id"]))
    if inst is None:
        return {"error": "Instrument nicht gefunden"}
    years = int(payload.get("years") or cfg().get("backfill_years") or 5)
    start = utcnow().date() - timedelta(days=365 * years)
    res = ingest.update_daily_bars(ctx.db, inst, start=start)
    res["corporate_actions"] = ingest.update_corporate_actions(ctx.db, inst)
    if inst.asset_class == "stock":
        res["fundamentals"] = ingest.update_fundamentals(ctx.db, inst)
    res["quote"] = ingest.refresh_quotes(ctx.db, [inst], skip_closed_with_close=False) \
        if inst.asset_class != "crypto" else ingest.refresh_crypto(ctx.db)
    store.refresh_derived(ctx.db, inst)
    return _notify_alerts(ctx, res)


@job("data.intraday_bars", queue="market", schedule=Every(seconds=300, setting="intraday_bars"), timeout=240,
     max_attempts=2, priority=4, market_hours="any", cost_category="daten",
     description="Intraday-Kerzen für Leitindizes und markierte Instrumente während der Handelszeit")
def intraday_bars(ctx: JobContext, payload: dict) -> dict:
    if (s := _skip_demo()):
        return s
    db = ctx.db
    now = utcnow()
    insts = [i for i in _real(db) if ((i.meta or {}).get("headline") or (i.meta or {}).get("intraday"))
             and market_state(store.calendar_mic(i), now).is_open]
    out = {"instruments": 0, "inserted": 0, "errors": {}}
    for inst in insts[:30]:
        res = ingest.update_intraday(db, inst, now=now)
        out["instruments"] += 1
        out["inserted"] += res["counts"].get("inserted", 0)
        out["errors"].update(res["errors"])
        ctx.heartbeat()
    return out


@job("data.fundamentals", queue="io", schedule=Every(seconds=150, setting="fundamentals"), timeout=600,
     max_attempts=2, priority=6, cost_category="daten",
     description="Fundamentaldaten und Profile rotierend (SEC, FMP, Finnhub, Alpha Vantage, Yahoo)")
def fundamentals(ctx: JobContext, payload: dict) -> dict:
    if (s := _skip_demo()):
        return s
    db = ctx.db
    insts = [i for i in _real(db) if i.asset_class == "stock"]
    n = int(payload.get("batch") or cfg().get("fundamentals_batch") or 10)
    key = ingest.fundamentals_age_key()
    yahoo, rest = ingest.split_yahoo_first(insts, "fundamentals", registry.FUNDAMENTALS)
    stale = utcnow() - ingest.YAHOO_FUNDAMENTALS_EVERY
    yahoo = [i for i in yahoo if key(i) < stale]  # Yahoo-Werte: großer Stapel, aber nicht öfter als ~1×/Tag
    batch = (ingest.rotate(db, rest, key, n) if rest else []) + (
        ingest.rotate(db, yahoo, key, max(n, ingest.YAHOO_FUNDAMENTALS_BATCH)) if yahoo else [])
    out = {"instruments": 0, "counts": {}, "errors": {}, "not_configured": {}}
    for inst in batch:
        res = ingest.update_fundamentals(db, inst)
        out["instruments"] += 1
        for k, v in res["counts"].items():
            out["counts"][k] = out["counts"].get(k, 0) + v
        out["errors"].update(res["errors"])
        out["not_configured"].update(res["not_configured"])
        ctx.heartbeat()
    return out


@job("data.corporate_actions", queue="io", schedule=Cron("40 6 * * *", tz="Europe/Berlin"), timeout=900,
     max_attempts=2, priority=6, cost_category="daten",
     description="Dividenden/Splits (rotierend); Split → adj_close neu, Quarantäne neu prüfen")
def corporate_actions(ctx: JobContext, payload: dict) -> dict:
    if (s := _skip_demo()):
        return s
    db = ctx.db
    insts = [i for i in _real(db) if i.asset_class in ("stock", "etf")]
    n = int(payload.get("batch") or 60)
    key = ingest.bars_age_key(db)
    out = {"instruments": 0, "counts": {}, "errors": {}}
    for inst in ingest.rotate(db, insts, key, n):
        res = ingest.update_corporate_actions(db, inst)
        out["instruments"] += 1
        for k, v in res["counts"].items():
            out["counts"][k] = out["counts"].get(k, 0) + v
        out["errors"].update(res["errors"])
        ctx.heartbeat()
    return out


@job("data.fx_reference", queue="io", schedule=Every(seconds=3600), timeout=120,
     max_attempts=3, priority=5, provider="ecb",
     description="EZB-Referenzkurse (Tagesfixing 14:15 MEZ, Veröffentlichung ca. 16:00 MEZ; stündlich geprüft, "
                 "Kreuzkurse daraus berechnet)")
def fx_reference(ctx: JobContext, payload: dict) -> dict:
    if (s := _skip_demo()):
        return s
    return _notify_alerts(ctx, ingest.update_fx_reference(ctx.db, last_n=int(payload.get("last_n") or 5),
                                                           start=payload.get("start")))


@job("data.rates_reference", queue="io", schedule=Every(seconds=3600), timeout=120, max_attempts=2, priority=6,
     description="US-Renditen als Tageswerte der Fed (H.15, gemeinfrei) – nur ohne aktive Marktquelle")
def rates_reference(ctx: JobContext, payload: dict) -> dict:
    if (s := _skip_demo()):
        return s
    return ingest.update_rates_reference(ctx.db)


@job("data.enrich_profiles", queue="io", schedule=Every(seconds=21600), timeout=900, max_attempts=2, priority=7,
     cost_category="daten", description="Profile/ISIN für Instrumente ohne Profil ergänzen")
def enrich_profiles(ctx: JobContext, payload: dict) -> dict:
    if (s := _skip_demo()):
        return s
    db = ctx.db
    have = ingest.has_profile(db)
    todo = [i for i in _real(db) if i.asset_class == "stock" and i.id not in have][: int(payload.get("batch") or 20)]
    out = {"instruments": 0, "errors": {}}
    for inst in todo:
        res = ingest.update_fundamentals(db, inst)
        out["instruments"] += 1
        out["errors"].update(res["errors"])
        ctx.heartbeat()
    return out


@job("data.quality_check", queue="io", schedule=Every(seconds=3600), timeout=600, max_attempts=1, priority=8,
     description="Datenqualität: Lücken, veraltete Kurse, abgeleitete Werte (Ø-Volumen, Marktkapitalisierung)")
def quality_check(ctx: JobContext, payload: dict) -> dict:
    db = ctx.db
    now = utcnow()
    gaps: dict[str, int] = {}
    stale: list[str] = []
    for inst in _real(db):
        g = ingest.detect_gaps(db, inst, days=60, now=now)
        if len(g) >= 3:
            gaps[inst.ticker] = len(g)
        store.refresh_derived(db, inst)
        q = db.get(Quote, inst.id)
        if q is not None and q.event_time is not None:
            fr = read.quote_view(q, inst)["freshness"]
            if fr["status"] == "veraltet" and market_state(store.calendar_mic(inst), now).is_open:
                stale.append(inst.ticker)
    if gaps or stale:
        try:
            from ..alerts.notify import raise_alert

            raise_alert(db, category="daten", kind="datenqualitaet", title="Datenqualität: Lücken oder veraltete Kurse",
                        message=(f"{len(gaps)} Instrumente mit ≥3 fehlenden Handelstagen (60 Tage), "
                                 f"{len(stale)} veraltete Kurse bei geöffnetem Markt."),
                        dedupe_key="data_quality", priority="niedrig",
                        data={"gaps": dict(list(gaps.items())[:50]), "stale": stale[:50]})
        except Exception:  # noqa: BLE001,S110 – Alarm optional
            pass
    return {"gaps": len(gaps), "stale": len(stale), "open_quarantine": store.open_quarantine_count(db)}


@job("data.usage_flush", queue="default", schedule=Every(seconds=60), timeout=60, max_attempts=1, priority=9,
     description="API-Nutzungszähler der Anbieter speichern (api_usage)")
def usage_flush(ctx: JobContext, payload: dict) -> dict:
    return {"rows": usage.flush()}


@job("data.demo_tick", queue="market", schedule=Every(seconds=30, setting="quotes_core"), timeout=60,
     max_attempts=1, priority=3, description="Demo-Modus: synthetische Kurse (nur Demo-Instrumente)")
def demo_tick(ctx: JobContext, payload: dict) -> dict:
    if not demo_mode():
        return {"skipped": "kein_demo_modus"}
    if not demo.demo_instruments(ctx.db):
        demo.ensure(ctx.db)
    return _notify_alerts(ctx, {"ticks": demo.tick(ctx.db)})


@job("data.staleness_watch", queue="default", schedule=Every(seconds=60), timeout=60, max_attempts=1, priority=2,
     description="Veraltet-Wächter: Kurse je Markt prüfen, Hinweis an Besucher, Datenalarm an Admin")
def staleness_watch(ctx: JobContext, payload: dict) -> dict:
    from . import watchdog

    st = watchdog.run(ctx.db)
    return {"status": st["status"], "groups": len(st["groups"]), "changed": st["changed"],
            "gestoert": [g["group"] for g in st["groups"] if g["status"] != "ok"]}


def request_backfill(db, instrument_id: int, years: int | None = None):
    """Reiht einen Backfill ein (idempotent je Tag und Instrument)."""
    key = f"data.backfill_instrument:{instrument_id}:{utcnow().date().isoformat()}"
    return enqueue(db, "data.backfill_instrument", {"instrument_id": instrument_id, "years": years}, idem_key=key)
