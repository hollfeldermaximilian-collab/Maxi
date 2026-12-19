from datetime import date, datetime

from mi.markets.common import change_vs_reference, period_return, reference_close
from mi.markets.overview import match_headline, overview
from mi.testing import make_instrument

WED = datetime(2026, 12, 16, 10, 0)  # Xetra offen (11:00 MEZ)


def test_reference_from_provider_preferred(db, quote):
    inst = make_instrument(db, "SAP.DE")
    q = quote(db, inst, 102.0, ref=100.0, event_time=WED, license="licensed", provider="x")
    ref = reference_close(db, inst, q, WED)
    assert ref["value"] == 100.0 and ref["source"] == "anbieter"


def test_reference_from_previous_session_bar(db, daily, quote):
    inst = make_instrument(db, "SAP.DE")
    # Kerzen bis einschließlich Mittwoch (laufende, vollständig markierte Kerze darf nicht Referenz sein)
    daily(db, inst, [90.0, 95.0, 99.0, 101.0], end=date(2026, 12, 16))
    q = quote(db, inst, 103.0, ref=None, event_time=WED, license="licensed", provider="x")
    ref = reference_close(db, inst, q, WED)
    assert ref["value"] == 99.0 and ref["date"] == date(2026, 12, 15) and ref["source"] == "tageskerze"
    chg, pct = change_vs_reference(103.0, ref["value"])
    assert round(chg, 6) == 4.0 and round(pct, 6) == round((103 / 99 - 1) * 100, 6)


def test_reference_skips_holiday(db, daily, quote):
    # Montag 28.12.2026: vorheriger Xetra-Handelstag ist Mittwoch 23.12. (24./25. geschlossen)
    inst = make_instrument(db, "SAP.DE")
    daily(db, inst, [100.0, 101.0], end=date(2026, 12, 23))
    q = quote(db, inst, 104.0, event_time=datetime(2026, 12, 28, 10, 0), license="licensed", provider="x")
    ref = reference_close(db, inst, q, datetime(2026, 12, 28, 10, 0))
    assert ref["value"] == 101.0 and ref["date"] == date(2026, 12, 23)


def test_no_reference_without_data(db):
    inst = make_instrument(db, "SAP.DE")
    ref = reference_close(db, inst, None, WED)
    assert ref["value"] is None
    assert change_vs_reference(100.0, None) == (None, None)


def test_period_return_requires_history():
    import pandas as pd

    idx = pd.DatetimeIndex([datetime(2026, 12, d) for d in (1, 2, 3, 4, 7, 8, 9, 10, 11, 14, 15, 16)])
    s = pd.Series([100.0 + i for i in range(len(idx))], index=idx)
    r = period_return(s, "1w", WED, price_now=120.0)
    base = s[s.index <= datetime(2026, 12, 9, 10, 0)].iloc[-1]
    assert round(r, 6) == round((120.0 / base - 1) * 100, 6)
    assert period_return(s, "1y", WED) is None  # Historie reicht nicht


def test_headline_never_uses_etf_proxy(db):
    make_instrument(db, "EXS1.DE", name="iShares Core DAX", asset_class="etf")
    dax = make_instrument(db, "^GDAXI", name="DAX", asset_class="index", sector=None)
    from mi.data import read

    matched = match_headline(read.instruments(db, asset_class="index"))
    assert matched["DAX"].id == dax.id
    etf_only = match_headline([i for i in read.instruments(db) if i.asset_class == "etf"])
    assert "DAX" not in etf_only


def test_overview_without_source_claims_no_live(db):
    make_instrument(db, "^GDAXI", name="DAX", asset_class="index", sector=None)
    ov = overview(db, WED)
    dax = next(r for r in ov["headline"] if r["code"] == "DAX")
    assert dax["configured"] is True and dax["freshness"]["status"] == "keine_quelle" and dax["price"] is None
    spx = next(r for r in ov["headline"] if r["code"] == "SPX")
    assert spx["configured"] is False and spx["freshness"]["status"] == "keine_quelle"
    assert all(r["freshness"]["status"] != "live" for r in ov["headline"])


def test_overview_stale_and_live_status(db, quote):
    dax = make_instrument(db, "^GDAXI", name="DAX", asset_class="index", sector=None)
    quote(db, dax, 25464.88, ref=25175.51, event_time=datetime(2026, 12, 16, 9, 59, 30), license="licensed",
              provider="x")
    ov = overview(db, WED)
    row = next(r for r in ov["headline"] if r["code"] == "DAX")
    assert row["freshness"]["status"] == "live" and row["market"]["is_open"] is True
    assert round(row["change_pct"], 4) == round((25464.88 / 25175.51 - 1) * 100, 4)
    quote(db, dax, 25464.88, ref=25175.51, event_time=datetime(2026, 12, 16, 7, 0), license="licensed", provider="x")
    row = next(r for r in overview(db, WED)["headline"] if r["code"] == "DAX")
    assert row["freshness"]["status"] == "veraltet"
