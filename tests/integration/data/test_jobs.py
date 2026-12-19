"""Ingest-Jobs Ende-zu-Ende mit gefälschten Anbieterantworten (kein Netzwerk)."""
from __future__ import annotations

from datetime import datetime, timedelta

from mi.util import utcnow


class Ctx:
    def __init__(self, db, name):
        self.db, self.name, self.job_id, self.attempt = db, name, 1, 1

    def heartbeat(self):
        pass

    def log(self, msg, **fields):
        pass


def _coins(now: datetime):
    from mi.providers.coingecko import parse_markets

    return parse_markets([
        {"id": "bitcoin", "symbol": "btc", "name": "Bitcoin", "current_price": 90000.0, "price_change_24h": 900.0,
         "market_cap": 1.8e12, "market_cap_rank": 1, "total_volume": 3e10, "high_24h": 91000, "low_24h": 88000,
         "last_updated": (now - timedelta(seconds=20)).strftime("%Y-%m-%dT%H:%M:%S.000Z")},
        {"id": "tether", "symbol": "usdt", "name": "Tether", "current_price": 0.95, "price_change_24h": 0.0,
         "market_cap": 1.5e11, "market_cap_rank": 3, "total_volume": 5e10,
         "last_updated": (now - timedelta(seconds=20)).strftime("%Y-%m-%dT%H:%M:%S.000Z")}])


def test_crypto_job_stores_quotes_global_and_triggers_alerts(db, monkeypatch):
    from mi.data import jobs, read
    from mi.models import Job, Quote
    from mi.providers import coingecko
    from sqlalchemy import select

    now = utcnow()
    monkeypatch.setattr(coingecko, "markets", lambda vs="eur", per_page=50, ids=None: _coins(now))
    monkeypatch.setattr(coingecko, "global_raw", lambda: {
        "total_market_cap": {"eur": 3.0e12}, "total_volume": {"eur": 9.0e10},
        "market_cap_percentage": {"btc": 57.0, "eth": 11.0}, "market_cap_change_percentage_24h_usd": 1.2,
        "updated_at": int(now.timestamp()) - 30})
    res = jobs.crypto(Ctx(db, "data.crypto"), {})
    assert res.get("alerts_job")
    btc = read.instrument(db, "BTC-EUR")
    assert btc is not None and btc.asset_class == "crypto"
    quote = db.get(Quote, btc.id)
    assert quote.price == 90000.0 and quote.provider == "coingecko" and quote.market_cap == 1.8e12
    assert read.instrument(db, "USDT-EUR").meta.get("category") == "Stablecoin"
    g = read.crypto_global(db)
    assert g["total_market_cap_eur"] == 3.0e12 and g["btc_dominance"] == 57.0
    alert_job = db.scalar(select(Job).where(Job.name == "alerts.evaluate_instruments"))
    assert btc.id in alert_job.payload["instrument_ids"]


def test_jobs_without_sources_claim_nothing(db):
    """Ohne Schlüssel und ohne Yahoo-Freigabe: kein Kurs, kein Live-Status."""
    from mi.data import jobs
    from mi.models import Quote
    from sqlalchemy import func, select

    res = jobs.quotes_core(Ctx(db, "data.quotes_core"), {})
    assert db.scalar(select(func.count()).select_from(Quote)) == 0
    assert "alerts_job" not in (res or {})


def test_demo_mode_pauses_real_jobs(db):
    from mi import settings_store
    from mi.data import jobs
    from mi.data.settings import cfg

    c = cfg()
    c["demo_mode"] = True
    settings_store.put("data", c)
    assert jobs.quotes_core(Ctx(db, "data.quotes_core"), {}) == {"skipped": "demo_mode"}
    res = jobs.demo_tick(Ctx(db, "data.demo_tick"), {})
    assert res["ticks"] >= 1 and res.get("alerts_job")
