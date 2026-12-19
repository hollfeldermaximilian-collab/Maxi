"""Zeitgewichtete Rendite: Ein-/Auszahlungen verzerren den Benchmarkvergleich nicht."""
from datetime import datetime, timedelta
from decimal import Decimal as Dec

import numpy as np
import pytest

from mi.models import Portfolio, Transaction, utcnow
from mi.portfolio import performance, service
from mi.testing import make_bars, make_instrument, make_owner, make_quote


def _bday(d: datetime, back: int) -> datetime:
    """`back` Werktage vor d (d selbst ist ein Werktag)."""
    while d.weekday() >= 5:
        d -= timedelta(days=1)
    n = 0
    while n < back:
        d -= timedelta(days=1)
        if d.weekday() < 5:
            n += 1
    return d


@pytest.fixture()
def market(db):
    u = make_owner(db)
    etf = make_instrument(db, "BENCH.DE", asset_class="etf")
    end = _bday(utcnow().replace(hour=0, minute=0, second=0, microsecond=0), 0)  # letzter Werktag
    rng = np.random.default_rng(5)
    closes = list(100 * np.exp(np.cumsum(rng.normal(0.0005, 0.012, 120))))
    bars = make_bars(db, etf, closes=closes, end=end)
    make_quote(db, etf, closes[-1], closes[-2])
    px = {b.ts.date(): b.close for b in bars}
    return u, etf, px, end


def _tx(db, p, kind, when, inst=None, qty=None, price=None, amount=None):
    db.add(Transaction(portfolio_id=p.id, instrument_id=inst.id if inst else None, kind=kind, executed_at=when,
                       quantity=qty or Dec(0), price=price or Dec(0), amount=amount, fees=Dec(0), taxes=Dec(0),
                       currency="EUR", fx_rate=Dec(1), source="manuell"))


def _invest(db, p, etf, px, when, amount):
    price = Dec(repr(px[when.date()]))
    _tx(db, p, "deposit", when, amount=Dec(amount))
    _tx(db, p, "buy", when, etf, qty=Dec(amount) / price, price=price)


def test_cashflows_do_not_distort_benchmark(db, market):
    u, etf, px, end = market
    d0, d1, d2 = _bday(end, 70), _bday(end, 40), _bday(end, 15)
    single = Portfolio(user_id=u.id, name="Einmal", kind="real", base_currency="EUR", benchmark_instrument_id=etf.id)
    multi = Portfolio(user_id=u.id, name="Sparplan", kind="real", base_currency="EUR", benchmark_instrument_id=etf.id)
    db.add_all([single, multi])
    db.flush()
    _invest(db, single, etf, px, d0, "10000")
    _invest(db, multi, etf, px, d0, "1000")
    _invest(db, multi, etf, px, d1, "50000")  # große Zuzahlung
    # Teilverkauf und Auszahlung
    price2 = Dec(repr(px[d2.date()]))
    q = Dec("100")
    _tx(db, multi, "sell", d2, etf, qty=q, price=price2)
    _tx(db, multi, "withdrawal", d2, amount=q * price2)
    db.flush()
    bench_total = px[max(px)] / px[d0.date()] - 1
    for pf in (single, multi):
        res = performance.performance(db, pf, "max")
        assert res["twr_total"] == pytest.approx(bench_total, abs=1e-9)
        assert res["benchmark_total"] == pytest.approx(bench_total, abs=1e-9)
        assert res["excess"] == pytest.approx(0.0, abs=1e-9)
    # Geldgewichtete Sicht reagiert dagegen auf den Zeitpunkt der Zahlungen
    s_inv = performance.daily_values(db, multi)["series"][-1]["invested"]
    assert s_inv == pytest.approx(51000 - float(q * price2))


def test_value_matches_summary_and_range(db, market):
    u, etf, px, end = market
    p = Portfolio(user_id=u.id, name="P", kind="real", base_currency="EUR")
    db.add(p)
    db.flush()
    _invest(db, p, etf, px, _bday(end, 50), "5000")
    db.flush()
    summ, rows, _ = service.summary(db, p)
    perf = performance.performance(db, p, "1m", benchmark_id=etf.id)
    assert perf["series"][-1]["value"] == pytest.approx(float(summ["value"]), rel=1e-9)
    assert perf["series"][0]["twr"] == 0.0  # Zeitraum rebasiert
    assert perf["benchmark"]["series"][0]["return"] == 0.0


def test_empty_portfolio(db, market):
    u, *_ = market
    p = Portfolio(user_id=u.id, name="Leer", kind="real", base_currency="EUR")
    db.add(p)
    db.flush()
    res = performance.performance(db, p)
    assert res["twr_total"] is None and res["series"] == []
