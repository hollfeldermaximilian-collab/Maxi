"""Beim Abgleich mit echten Marktdaten gefundene und behobene Fehler (docs/DATENABGLEICH.md) – Regressionstests."""
from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

import pytest


# ------------------------------------------------------------------ Devisen: Tagesschluss
def test_fx_daily_from_hourly_uses_22utc_cut_and_skips_weekend():
    from mi.data.ingest import fx_daily_from_hourly

    hourly = []
    t = datetime(2026, 12, 16, 22, 0, tzinfo=timezone.utc)  # Beginn des Devisentags Do 17.12.
    for h in range(24 * 4):
        ts = t + timedelta(hours=h)
        hourly.append({"ts": ts, "open": 1.0 + h / 1000, "high": 1.0 + h / 1000 + 0.0005, "low": 1.0 + h / 1000 - 0.0005,
                       "close": 1.0 + (h + 1) / 1000})
    out = fx_daily_from_hourly(hourly, now=datetime(2026, 12, 19, 13, 30))
    days = [b["ts"].date() for b in out]
    assert days == [date(2026, 12, 17), date(2026, 12, 18)]  # Sa/So-Stunden ignoriert
    thu = out[0]
    assert thu["open"] == pytest.approx(1.0) and thu["close"] == pytest.approx(1.024)  # letzte Stunde vor 22:00 UTC
    assert out[1]["close"] == pytest.approx(1.048) and out[1].get("complete", True) is True
    # laufender Devisentag ist unvollständig
    part = fx_daily_from_hourly(hourly[:30], now=datetime(2026, 12, 18, 4, 0))
    assert part[-1]["complete"] is False


def test_fx_close_from_next_open_repairs_yahoo_daily_close():
    from mi.data.ingest import fx_close_from_next_open

    bars = [
        {"ts": datetime(2026, 12, 17), "open": 1.0700, "high": 1.0750, "low": 1.0690, "close": 1.0701},
        {"ts": datetime(2026, 12, 18), "open": 1.0712, "high": 1.0730, "low": 1.0705, "close": 1.0713},
        {"ts": datetime(2026, 12, 20), "open": 1.0690, "high": 1.0692, "low": 1.0689, "close": 1.0690},  # Sonntag
    ]
    out = fx_close_from_next_open(bars)
    assert [b["ts"].day for b in out] == [17, 18]
    assert out[0]["close"] == 1.0712 and out[1]["close"] == 1.0690  # Schluss = Eröffnung der Folgekerze
    assert out[1]["low"] == 1.0690  # Spanne umfasst den Schluss


def test_yahoo_daily_dates_in_provider_timezone():
    """Futures: Yahoo stempelt 00:00 New York (05:00 UTC); in Chicago-Zeit läge das auf dem Vortag."""
    from mi.data.ingest import yahoo_daily_dates

    bars = [{"ts": datetime(2026, 12, 18, 5, 0, tzinfo=timezone.utc), "close": 90.0}]
    assert yahoo_daily_dates(bars, "America/New_York")[0]["ts"] == datetime(2026, 12, 18)
    assert yahoo_daily_dates(bars, "America/Chicago")[0]["ts"] == datetime(2026, 12, 17)
    assert yahoo_daily_dates(bars, None) == bars


# ------------------------------------------------------------------ Anbieter-Parser
def test_yahoo_zero_placeholder_ranges_are_dropped():
    from mi.providers.yahoo_public import _range_value

    assert _range_value(0.0, 4.95) is None  # ^TNX: Tageshoch 0.0 = nicht geliefert
    assert _range_value(5.01, 4.95) == 5.01
    assert _range_value(0.0, 0.0) == 0.0


def test_coingecko_change_uses_percentage_in_target_currency():
    """Echte Messung BTC/EUR: price_change_24h (USD-basiert umgerechnet) → 7,60 %, Prozentfeld 7,98 %, Yahoo 7,96 %."""
    from mi.providers.coingecko import parse_markets

    row = {"id": "bitcoin", "symbol": "btc", "name": "Bitcoin", "current_price": 44290.0,
           "price_change_24h": 3128.0, "price_change_percentage_24h": 7.6,
           "price_change_percentage_24h_in_currency": 7.98, "last_updated": "2026-12-19T13:27:52.000Z"}
    p = parse_markets([row])[0]
    assert p["change_pct"] == 7.98
    assert p["reference_close"] == pytest.approx(44290.0 / 1.0798)
    assert (p["price"] / p["reference_close"] - 1) * 100 == pytest.approx(7.98)
    assert p["change"] == pytest.approx(44290.0 - 44290.0 / 1.0798)
    # ohne Prozentfeld: Rückfall auf das absolute Feld
    row2 = {**row, "price_change_percentage_24h_in_currency": None, "price_change_percentage_24h": None}
    assert parse_markets([row2])[0]["reference_close"] == pytest.approx(44290.0 - 3128.0)


# ------------------------------------------------------------------ Handelszeiten Cboe-Zinsindizes
def test_cboe_rate_indices_have_own_hours():
    from mi.data.calendar import calendar_mic_for, market_state, session_close_utc

    assert calendar_mic_for("rate", "XCBF") == "XCBF_RATES"
    assert calendar_mic_for("volatility", "XCBF") == "XCBF"
    assert calendar_mic_for("fx", "FX") == "FX" and calendar_mic_for("crypto", None) == "CRYPTO"
    # Yahoo currentTradingPeriod ^TNX am 18.12.2026: 13:20–20:00 UTC
    assert market_state("XCBF_RATES", datetime(2026, 12, 18, 19, 59)).is_open
    assert not market_state("XCBF_RATES", datetime(2026, 12, 18, 20, 30)).is_open
    assert session_close_utc("XCBF_RATES", date(2026, 12, 18)) == datetime(2026, 12, 18, 20, 0)
    assert session_close_utc("XCBF_RATES", date(2026, 12, 24)) == datetime(2026, 12, 24, 19, 0)  # verkürzt


def test_rate_quote_after_close_is_final_not_stale():
    from mi.data import freshness

    fr = freshness.assess(event_time=datetime(2026, 12, 18, 19, 59, 54), provider="yahoo_public",
                          license="unofficial", mic="XCBF_RATES", now=datetime(2026, 12, 19, 13, 30))
    assert fr["status"] == "schluss"
    # mit dem NYSE-Kalender (Schluss 21:00 UTC) galt derselbe Wert als veraltet
    old = freshness.assess(event_time=datetime(2026, 12, 18, 19, 59, 54), provider="yahoo_public",
                           license="unofficial", mic="XNYS", now=datetime(2026, 12, 19, 13, 30))
    assert old["status"] == "veraltet"
