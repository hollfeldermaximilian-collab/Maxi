from datetime import date, datetime

import numpy as np
from mi.markets.analysis import latest, run_market_analysis
from mi.markets.breadth import breadth
from mi.markets.heatmap import heatmap
from mi.markets.movers import movers
from mi.markets.rotation import rotation
from mi.markets.scoring import sector_factor
from mi.testing import make_instrument

WED = datetime(2026, 12, 16, 10, 0)
END = date(2026, 12, 15)


def _stock(db, t, sector="Technologie", mem=("DAX",), region="Europa", currency="EUR"):
    return make_instrument(db, t, sector=sector, memberships=list(mem), region=region, currency=currency)


def test_heatmap_weights_and_exclusions(db, quote):
    a, b, c = _stock(db, "A.DE"), _stock(db, "B.DE", "Finanzen"), _stock(db, "C.DE")
    quote(db, a, 110.0, ref=100.0, event_time=WED, market_cap=3e9, avg_volume=10_000)
    quote(db, b, 95.0, ref=100.0, event_time=WED, market_cap=1e9, avg_volume=20_000)
    quote(db, c, 100.0, ref=100.0, event_time=WED, market_cap=None)  # Marktkap. fehlt
    hm = heatmap(db, "DAX", "1d", "market_cap", now=WED)
    ids = {i["instrument_id"] for i in hm["items"]}
    assert ids == {a.id, b.id}
    assert any(e["instrument_id"] == c.id and "Marktkapitalisierung" in e["reason"] for e in hm["excluded"])
    assert round(hm["return_pct"], 6) == round((3e9 * 10 + 1e9 * -5) / 4e9, 6)
    eq = heatmap(db, "DAX", "1d", "equal", now=WED)
    assert len(eq["items"]) == 3 and round(eq["return_pct"], 6) == round((10 - 5 + 0) / 3, 6)
    tv = heatmap(db, "DAX", "1d", "turnover", now=WED)
    sizes = {i["instrument_id"]: i["size"] for i in tv["items"]}
    assert sizes[a.id] == 10_000 * 110.0 and sizes[b.id] == 20_000 * 95.0 and c.id not in sizes
    secs = {s["sector"]: s for s in hm["sectors"]}
    assert secs["Technologie"]["count"] == 1 and round(secs["Finanzen"]["return_pct"], 9) == -5.0


def test_heatmap_period_return_and_bad_flags(db, quote, daily):
    a, b = _stock(db, "A.DE"), _stock(db, "B.DE")
    daily(db, a, [100.0] * 11 + [105.0] * 4, end=END)
    quote(db, a, 110.0, ref=105.0, event_time=WED, market_cap=1e9)
    quote(db, b, 50.0, ref=49.0, event_time=WED, market_cap=1e9, flags=["conflict:finnhub"])
    hm = heatmap(db, "DAX", "1w", "market_cap", now=WED)
    assert [i["instrument_id"] for i in hm["items"]] == [a.id]
    assert round(hm["items"][0]["return_pct"], 6) == 10.0  # Basis 100 vor einer Woche
    assert any("Qualitätsmarke" in e["reason"] for e in hm["excluded"])


def test_breadth_counts_and_sma(db, quote, daily):
    ups = [_stock(db, f"U{i}.DE") for i in range(2)]
    downs = [_stock(db, f"D{i}.DE") for i in range(2)]
    for s in ups:
        daily(db, s, list(np.linspace(50, 100, 260)), end=END)
        quote(db, s, 101.0, ref=100.0, event_time=WED)
    for s in downs:
        daily(db, s, list(np.linspace(100, 50, 260)), end=END)
        quote(db, s, 49.0, ref=50.0, event_time=WED)
    other = make_instrument(db, "X.US", memberships=["S&P 500"])
    quote(db, other, 10.0, ref=9.0, event_time=WED)
    b = breadth(db, "DAX", now=WED)
    assert (b["advancers"], b["decliners"], b["members"]) == (2, 2, 4)
    assert b["pct_above_sma50"] == 50.0 and b["pct_above_sma200"] == 50.0 and b["n_sma200"] == 4
    assert b["new_highs"] == 2 and b["new_lows"] == 2
    assert b["ad_line"] and b["ad_line"][-1]["advancers"] == 2 and b["ad_line"][-1]["decliners"] == 2


def test_movers_liquidity_filter_and_stale(db, quote):
    liquid = _stock(db, "L.DE")
    illiquid = _stock(db, "I.DE")
    unknown = _stock(db, "U.DE")
    stale = _stock(db, "S.DE")
    quote(db, liquid, 105.0, ref=100.0, event_time=WED, avg_volume=50_000)  # 5,25 Mio. EUR
    quote(db, illiquid, 120.0, ref=100.0, event_time=WED, avg_volume=100)  # 12.000 EUR
    quote(db, unknown, 130.0, ref=100.0, event_time=WED, avg_volume=None)
    quote(db, stale, 140.0, ref=100.0, event_time=datetime(2026, 12, 14, 9, 0), license="licensed", provider="x",
          avg_volume=1_000_000)
    m = movers(db, "DAX", min_turnover_eur=1_000_000, now=WED)
    assert [r["instrument_id"] for r in m["gainers"]] == [liquid.id]
    assert m["excluded"]["illiquide"] == 1 and m["excluded"]["umsatz_unbekannt"] == 1
    assert m["excluded"]["veraltet_oder_ohne_kurs"] == 1


def test_movers_fx_conversion_unknown_currency(db, quote):
    us = make_instrument(db, "AAPL", currency="USD", memberships=["S&P 500"], mic="XNYS")
    quote(db, us, 200.0, ref=190.0, event_time=WED, avg_volume=1_000_000)
    m = movers(db, "S&P 500", min_turnover_eur=1, now=WED)
    assert m["eligible"] == 0 and m["excluded"]["umsatz_unbekannt"] == 1  # kein USD/EUR-Kurs -> nicht geschätzt
    fx = make_instrument(db, "EURUSD", asset_class="fx", mic=None, currency="USD", sector=None)
    quote(db, fx, 1.25, ref=1.25, event_time=WED)
    m = movers(db, "S&P 500", min_turnover_eur=1, now=WED)
    assert m["eligible"] == 1 and round(m["gainers"][0]["turnover_eur"], 2) == round(1_000_000 * 200 / 1.25, 2)


def _sector_universe(db, daily):
    rng = np.random.default_rng(7)
    out = {}
    for sector, drift in (("Technologie", 0.004), ("Energie", -0.002), ("Finanzen", 0.0)):
        for i in range(3):
            s = _stock(db, f"{sector[:3]}{i}.DE", sector=sector)
            rets = rng.normal(drift, 0.002, 200)
            daily(db, s, list(100 * np.exp(np.cumsum(rets))), end=END)
            out.setdefault(sector, []).append(s)
    return out


def test_rotation_quadrants(db, daily):
    secs = _sector_universe(db, daily)
    rot = rotation(db, "DAX", now=WED)
    order = [i["sector"] for i in rot["items"]]
    assert order[0] == "Technologie" and order[-1] == "Energie"
    tech = rot["items"][0]
    assert tech["rs_ratio"] > 100 and tech["quadrant"] in {"fuehrend", "abschwaechend"}
    assert len(tech["tail"]) == 5 and secs
    perf = tech["performance"]
    assert perf["1m_excess"] == perf["1m"] - perf["bench_1m"] and perf["1m_excess"] > 0


def test_rotation_insufficient_members(db, daily):
    s = _stock(db, "ONE.DE", sector="Immobilien")
    daily(db, s, [100.0] * 120, end=END)
    rot = rotation(db, "DAX", now=WED)
    assert rot["items"] == [] and rot["insufficient"][0]["sector"] == "Immobilien"


def test_sector_factor(db, daily):
    secs = _sector_universe(db, daily)
    tech = sector_factor(db, secs["Technologie"][0].id, now=WED)
    energy = sector_factor(db, secs["Energie"][0].id, now=WED)
    assert tech is not None and energy is not None
    assert 0 <= energy.score < 50 < tech.score <= 100
    assert "Technologie" in tech.reason and any(m["name"] == "ueberrendite" for m in tech.metrics)
    nosector = make_instrument(db, "NS.DE", sector=None)
    assert sector_factor(db, nosector.id, now=WED) is None
    lonely = _stock(db, "LON.DE", sector="Versorger")
    assert sector_factor(db, lonely.id, now=WED) is None  # zu wenige Mitglieder -> keine Ersatzbewertung


def test_market_analysis_created_and_deduplicated(db, quote):
    assert run_market_analysis(db, WED)["created"] is False  # ohne Daten keine Analyse
    dax = make_instrument(db, "^GDAXI", name="DAX", asset_class="index", sector=None)
    spx = make_instrument(db, "^GSPC", name="S&P 500", asset_class="index", sector=None, mic="XNYS")
    quote(db, dax, 25464.88, ref=25175.51, event_time=WED)
    quote(db, spx, 6000.0, ref=6050.0, event_time=WED)
    r = run_market_analysis(db, WED)
    assert r["created"] is True
    a = latest(db)
    # Abdeckung = Anteil der Bereiche mit Daten (nur Aktien & Indizes von 7 Bereichen)
    assert a.coverage == round(1 / 7, 3) and len(a.facts) >= 2 and all(f["evidence_ids"] for f in a.facts)
    assert all(f["section"] == "aktien" and f["sources"] for f in a.facts)
    assert "1 von 2" in a.thesis and any("S&P 500" in m or "MDAX" in m for m in a.missing_data)
    assert run_market_analysis(db, WED)["created"] is False  # unverändert -> kein Duplikat


def test_crypto_global_normalizes_provider_payload(db):
    from mi.markets.assets import _normalize_global, crypto_global
    from mi.models import AppSetting

    raw = {"data": {"total_market_cap": {"usd": 3.2e12, "eur": 2.9e12}, "total_volume": {"usd": 1.1e11},
                    "market_cap_percentage": {"eth": 12.5, "btc": 55.0},
                    "market_cap_change_percentage_24h_usd": -1.25, "active_cryptocurrencies": 15000,
                    "updated_at": 1766102400}}
    out = _normalize_global(raw)
    assert out["total_market_cap"] == 3.2e12 and out["currency"] == "USD"
    assert [d["ticker"] for d in out["dominance"]] == ["BTC", "ETH"]
    assert out["market_cap_change_pct_24h"] == -1.25
    assert out["as_of"].year == 2025
    # ohne Daten: keine Quelle, nichts erfunden
    assert crypto_global(db)["status"] == "keine_quelle"
    db.add(AppSetting(key="data:crypto_global", value=raw))
    db.flush()
    res = crypto_global(db)
    assert res["source"] == "anbieter" and res["dominance"][0]["share_pct"] == 55.0
