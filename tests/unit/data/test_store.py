"""Normalisierung, Validierung, Quarantäne, Splits, Tickerwechsel, Revisionen (F-DATA)."""
from __future__ import annotations

from datetime import date, datetime, timedelta

import pytest

NOW = datetime(2026, 12, 18, 18, 0)  # Freitag, nach US-Handelsschluss (UTC naiv)


@pytest.fixture()
def inst(db):
    from mi.models import Instrument, Venue

    db.add(Venue(mic="XNAS", name="Nasdaq", timezone="America/New_York", open_time="09:30", close_time="16:00"))
    db.flush()
    i = Instrument(ticker="TSTF", name="Testfirma", asset_class="stock", mic="XNAS", currency="USD", meta={})
    db.add(i)
    db.flush()
    return i


def q(price, minutes=0, **kw):
    return {"price": price, "event_time": NOW - timedelta(minutes=minutes), "currency": "USD", **kw}


def bar(d: date, close: float, **kw):
    return {"ts": datetime(d.year, d.month, d.day), "open": close, "high": close * 1.01, "low": close * 0.99,
            "close": close, "volume": 1000, **kw}


def open_quarantine(db, iid):
    from mi.models import Quarantine
    from sqlalchemy import select

    return list(db.scalars(select(Quarantine).where(Quarantine.instrument_id == iid, Quarantine.resolved_at.is_(None))))


# ------------------------------------------------------------------ Kurse
def test_late_tick_never_overwrites_newer(db, inst):
    from mi.data import store

    assert store.upsert_quote(db, inst, q(100.0, 1), "finnhub", now=NOW, publish=False)["status"] == "ok"
    res = store.upsert_quote(db, inst, q(99.0, 10), "finnhub", now=NOW, publish=False)
    assert res["status"] == "late" and res["quote"].price == 100.0
    assert store.upsert_quote(db, inst, q(100.0, 1), "finnhub", now=NOW, publish=False)["status"] == "unchanged"


def test_contradictory_price_goes_to_quarantine(db, inst):
    from mi.data import store

    store.upsert_quote(db, inst, q(100.0, 2), "finnhub", now=NOW, publish=False)
    res = store.upsert_quote(db, inst, q(110.0, 1), "fmp", now=NOW, publish=False)
    assert res["status"] == "conflict" and res["quote"].price == 100.0  # keine Analyse auf Konfliktwerten
    assert any(f.startswith("konflikt") for f in res["quote"].quality_flags)
    rows = open_quarantine(db, inst.id)
    assert len(rows) == 1 and rows[0].reason.startswith("konflikt")
    # innerhalb der Toleranz (2 %) kein Konflikt
    assert store.upsert_quote(db, inst, q(100.5, 0), "fmp", now=NOW, publish=False)["status"] == "ok"


def test_outlier_and_invalid_quotes_are_quarantined(db, inst):
    from mi.data import store

    store.upsert_quote(db, inst, q(100.0, 30), "finnhub", now=NOW, publish=False)
    assert store.upsert_quote(db, inst, q(300.0, 1), "finnhub", now=NOW, publish=False)["status"] == "quarantined"
    fut = {"price": 101.0, "event_time": NOW + timedelta(hours=2), "currency": "USD"}
    assert store.upsert_quote(db, inst, fut, "finnhub", now=NOW, publish=False)["status"] == "quarantined"
    assert store.upsert_quote(db, inst, q(-1.0), "finnhub", now=NOW, publish=False)["status"] == "quarantined"
    assert store.upsert_quote(db, inst, q(101.0, currency="EUR"), "finnhub", now=NOW,
                              publish=False)["status"] == "quarantined"  # Währung passt nicht
    assert len(open_quarantine(db, inst.id)) == 4


def test_unofficial_source_does_not_override_licensed(db, inst):
    from mi.data import store

    store.upsert_quote(db, inst, q(100.0, 3), "finnhub", now=NOW, publish=False)
    res = store.upsert_quote(db, inst, q(100.2, 1), "yahoo_public", now=NOW, publish=False)
    assert res["status"] == "lower_priority" and res["quote"].provider == "finnhub"


def test_minor_currency_units_are_normalized():
    from mi.data.normalize import normalize_quote

    n = normalize_quote({"price": 2450.0, "currency": "GBp", "day_high": 2500.0, "event_time": NOW})
    assert n["price"] == pytest.approx(24.5) and n["currency"] == "GBP" and n["day_high"] == pytest.approx(25.0)
    assert "untereinheit_umgerechnet" in n["quality_flags"]


def test_updated_quotes_are_reported_for_alerts(db, inst):
    from mi.data import store

    store.upsert_quote(db, inst, q(100.0, 1), "finnhub", now=NOW, publish=False)
    assert store.pop_updated_quotes(db) == [inst.id]
    assert store.pop_updated_quotes(db) == []
    store.upsert_quote(db, inst, q(99.0, 5), "finnhub", now=NOW, publish=False)  # verspätet → kein Ereignis
    assert store.pop_updated_quotes(db) == []


# ------------------------------------------------------------------ Kerzen / Splits
def test_split_recomputes_adjusted_close_and_reprocesses_quarantine(db, inst):
    from mi.data import store
    from mi.models import Bar
    from sqlalchemy import select

    d = [date(2026, 12, 14), date(2026, 12, 15), date(2026, 12, 16), date(2026, 12, 17)]
    store.upsert_bars(db, inst, [bar(d[0], 400.0), bar(d[1], 404.0)], "1d", "polygon", now=NOW)
    # Split noch unbekannt → Kurssprung -75 % ist ein Ausreißer
    store.upsert_bars(db, inst, [bar(d[2], 101.0), bar(d[3], 102.0)], "1d", "polygon", now=NOW)
    assert open_quarantine(db, inst.id)
    # Kapitalmaßnahme 4:1 bekannt → Quarantäne wird neu geprüft, adj_close neu berechnet
    store.upsert_corporate_actions(db, inst, [{"kind": "split", "ex_date": d[2], "value": 4.0}], "polygon", now=NOW)
    bars = {b.ts.date(): b for b in db.scalars(select(Bar).where(Bar.instrument_id == inst.id, Bar.interval == "1d"))}
    assert set(bars) == set(d)
    assert bars[d[0]].close == 400.0  # unbereinigt für Ausführung
    assert bars[d[0]].adj_close == pytest.approx(100.0)  # bereinigt für Renditen
    assert bars[d[3]].adj_close == pytest.approx(102.0)
    assert not open_quarantine(db, inst.id)


def test_bar_revision_same_provider(db, inst):
    from mi.data import store
    from mi.models import Bar

    d = date(2026, 12, 16)
    store.upsert_bars(db, inst, [bar(d, 100.0)], "1d", "polygon", now=NOW)
    store.upsert_bars(db, inst, [bar(d, 100.4)], "1d", "polygon", now=NOW)
    b = db.get(Bar, (inst.id, "1d", datetime(2026, 12, 16)))
    assert b.close == 100.4 and b.revision == 1 and "revidiert" in b.quality_flags


def test_bars_validation_rejects_broken_rows(db, inst):
    from mi.data import store
    from mi.models import Bar
    from sqlalchemy import func, select

    bad = [bar(date(2026, 12, 15), 100.0, high=90.0),  # High < Close
           {"ts": datetime(2027, 1, 5), "open": 1.0, "high": 1.0, "low": 1.0, "close": 1.0}]  # Zukunft
    store.upsert_bars(db, inst, bad, "1d", "polygon", now=NOW)
    assert db.scalar(select(func.count()).select_from(Bar).where(Bar.instrument_id == inst.id)) == 0
    assert len(open_quarantine(db, inst.id)) >= 1


# ------------------------------------------------------------------ Tickerwechsel
def test_ticker_change_sets_symbol_validity(db, inst):
    from mi.data import read, store

    store.set_provider_symbol(db, inst, "finnhub", "TSTF")
    store.rename_symbol(db, inst, "finnhub", "NEWT", date(2026, 12, 1), new_ticker="NEWT")
    assert read.by_provider_symbol(db, "finnhub", "TSTF", on=date(2026, 11, 30)).id == inst.id
    assert read.by_provider_symbol(db, "finnhub", "TSTF", on=date(2026, 12, 2)) is None
    assert read.by_provider_symbol(db, "finnhub", "NEWT", on=date(2026, 12, 2)).id == inst.id
    assert inst.ticker == "NEWT" and inst.meta["previous_tickers"][0]["ticker"] == "TSTF"


# ------------------------------------------------------------------ Fundamentaldaten
def test_missing_metric_stays_missing_and_revisions(db, inst):
    from mi.data import read, store

    rows = [{"metric": "revenue", "period": "FY2025", "value": 100.0, "unit": "USD", "filed_at": datetime(2025, 11, 1)},
            {"metric": "gross_profit", "period": "FY2025", "value": None, "unit": "USD"},
            {"metric": "erfundene_kennzahl", "period": "FY2025", "value": 1.0}]
    st = store.upsert_fundamentals(db, inst, rows, "sec", now=NOW)
    assert st["inserted"] == 1 and st["skipped_missing"] == 1 and st["skipped_unknown"] == 1
    st = store.upsert_fundamentals(db, inst, [{"metric": "revenue", "period": "FY2025", "value": 101.0, "unit": "USD",
                                               "filed_at": datetime(2026, 2, 1)}], "sec", now=NOW)
    assert st["revised"] == 1
    latest = read.latest_fundamentals(db, inst.id)
    assert "gross_profit" not in latest and latest["revenue"]["value"] == 101.0


def test_profile_isin_only_if_valid(db, inst):
    from mi.data import store

    store.upsert_profile(db, inst, {"isin": "US0378331006", "ipo": "1980-12-12", "sector": "Technologie"}, "fmp")
    assert inst.isin is None and inst.sector == "Technologie"
    store.upsert_profile(db, inst, {"isin": "US0378331005"}, "fmp")
    assert inst.isin == "US0378331005"


# ------------------------------------------------------------------ Demo-Trennung
def test_demo_and_real_data_never_mix(db, inst):
    from mi.data import demo, store
    from mi.models import Quote

    with pytest.raises(ValueError):
        store.upsert_quote(db, inst, q(100.0), "synthetic", now=NOW, publish=False)
    demo.ensure(db, days=30)
    d = demo.demo_instruments(db)[0]
    assert d.ticker.startswith("DEMO-") and d.meta["demo"] is True
    with pytest.raises(ValueError):
        store.upsert_quote(db, d, q(100.0), "finnhub", now=NOW, publish=False)
    assert demo.tick(db) >= 1
    assert db.get(Quote, d.id).license == "demo"


# ------------------------------------------------------------------ Kalender / Validierung / Stamm
def test_calendar_phases_holidays_and_close():
    from mi.data.calendar import holidays, session_close_utc, session_phase

    p = session_phase("XETR", datetime(2026, 12, 18, 10, 0))
    assert p["phase"] == "fortlaufend" and p["is_open"] is True and p["quote_state"] == "open"
    assert session_phase("XETR", datetime(2026, 12, 18, 16, 32))["phase"] == "schlussauktion"
    assert session_phase("XETR", datetime(2026, 12, 19, 10, 0))["phase"] == "wochenende"
    assert "2026-12-24" in holidays("XETR", years=1, today=datetime(2026, 12, 1))
    assert session_close_utc("XNYS", date(2026, 12, 24)) == datetime(2026, 12, 24, 18, 0)  # verkürzter Handel
    assert session_close_utc("XETR", date(2026, 12, 24)) is None


def test_isin_check_digit():
    from mi.data.validate import valid_isin

    assert valid_isin("DE0007164600") and valid_isin("US0378331005")
    assert not valid_isin("DE0007164601") and not valid_isin("XX")


def test_universe_is_idempotent_with_market_meta(db):
    from mi.data.universe import ensure_instruments
    from mi.models import Instrument
    from sqlalchemy import func, select

    ensure_instruments(db)
    n = db.scalar(select(func.count()).select_from(Instrument))
    ensure_instruments(db)
    assert db.scalar(select(func.count()).select_from(Instrument)) == n
    rows = {i.ticker: i for i in db.scalars(select(Instrument))}
    assert rows["EURUSD"].asset_class == "fx"
    assert rows["^GDAXI"].meta["index_code"] == "DAX"
    assert rows["GC=F"].meta["category"] == "Edelmetall" and rows["GC=F"].meta.get("unit")
    assert any(i.meta.get("proxy_for") for i in rows.values() if i.asset_class == "etf")


def test_crypto_global_reader(db):
    from mi import settings_store
    from mi.data import read

    assert read.crypto_global(db) is None  # ohne Quelle keine Werte
    settings_store.put("data:crypto_global", {
        "total_market_cap_eur": 3.1e12, "total_volume_eur": 9e10, "btc_dominance": 56.1, "eth_dominance": 11.2,
        "provider": "coingecko", "event_time": "2026-12-19T10:00:00", "received_at": "2026-12-19T10:00:05",
        "data": {"total_market_cap": {"eur": 3.1e12}, "total_volume": {"eur": 9e10},
                 "market_cap_percentage": {"btc": 56.1, "eth": 11.2}}})
    g = read.crypto_global(db)
    assert g["total_market_cap_eur"] == 3.1e12 and g["provider"] == "coingecko"
