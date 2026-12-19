"""Öffentliche Referenzwerte ohne eigenes Konto: EZB-Devisen (inkl. Kreuzkurse), US-Renditen der Fed (H.15,
gemeinfrei), Nachholen gescheiterter Makroserien und die Bereiche Deutschland/Rohstoffe der Marktanalyse."""
from datetime import date, datetime, timedelta

from mi.data import ingest, licensing, read
from mi.data.licensing import viewer_context
from mi.macro import catalog
from mi.macro import ingest as macro_ingest
from mi.macro.ingest import store_observations
from mi.markets.analysis import analysis_view, latest, run_market_analysis
from mi.models import utcnow
from mi.testing import make_instrument

NOW = utcnow()
TODAY = NOW.date()


def _business_days(n: int, end: date) -> list[date]:
    out, d = [], end
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d)
        d -= timedelta(days=1)
    return list(reversed(out))


def _ecb_rows(values: list[tuple[date, float]]) -> list[dict]:
    return [{"ref_date": d, "value": v, "event_time": datetime(d.year, d.month, d.day, 13, 15)} for d, v in values]


def test_cross_reference_rates():
    d1, d2 = date(2026, 12, 17), date(2026, 12, 18)
    rates = {"EURUSD": _ecb_rows([(d1, 1.07), (d2, 1.08)]), "EURJPY": _ecb_rows([(d1, 160.5), (d2, 162.0)])}
    rows = ingest.cross_reference_rates("USDJPY", rates)
    assert [r["ref_date"] for r in rows] == [d1, d2]
    assert rows[-1]["value"] == round(162.0 / 1.08, 6)
    assert ingest.cross_reference_rates("EURUSD", rates) is None  # Euro-Paare kommen direkt von der EZB
    assert ingest.cross_reference_rates("GBPUSD", rates) is None  # GBP fehlt: nichts schätzen


def test_fx_reference_public_with_crosses(db, monkeypatch):
    from mi.providers import ecb

    days = _business_days(3, TODAY - timedelta(days=1))
    insts = {t: make_instrument(db, t, name=f"{t[:3]}/{t[3:]}", asset_class="fx", mic=None, currency=t[3:])
             for t in ("EURUSD", "EURJPY", "USDJPY")}
    rates = {"EURUSD": _ecb_rows([(d, 1.07 + i / 100) for i, d in enumerate(days)]),
             "EURJPY": _ecb_rows([(d, 160.0 + i) for i, d in enumerate(days)])}
    monkeypatch.setattr(ecb, "reference_rates", lambda **kw: {k: list(v) for k, v in rates.items()})
    res = ingest.update_fx_reference(db)
    assert "ecb" in res["providers"], res
    with viewer_context(None):  # Besucher ohne Konto
        q = read.quotes(db, [i.id for i in insts.values()])
    eur = q[insts["EURUSD"].id]
    assert eur["price"] == 1.09 and eur["freshness"]["provider"] == "ecb"
    assert eur["freshness"]["status"] == "schluss" and eur["freshness"]["label"] == "Referenzkurs"
    cross = q[insts["USDJPY"].id]
    assert cross["price"] == round(162.0 / 1.09, 6)
    assert set(cross["quality_flags"]) >= {"referenzkurs", "berechnet"}


def test_us_yields_from_fed_are_public(db):
    inst = make_instrument(db, "^TNX", name="US-Staatsanleihen 10 Jahre", asset_class="rate", mic=None, currency="USD")
    days = _business_days(30, TODAY - timedelta(days=1))
    sd = catalog.get("FRED:DGS10")
    store_observations(db, sd, [{"ref_date": d, "value": 4.0 + i / 100} for i, d in enumerate(days)], now=NOW)
    res = ingest.update_rates_reference(db)
    assert res["providers"] == ["fred"], res
    with viewer_context(None):
        q = read.quotes(db, [inst.id])[inst.id]
        assert q["price"] == 4.29 and q["freshness"]["label"] == "Tageswert"
        assert q["freshness"]["license"] == licensing.PUBLIC_DOMAIN
        assert len(read.bars(db, inst.id)) == 30  # Verlauf ebenfalls öffentlich
    # FRED-Werte ohne Gemeinfrei-Kennzeichnung bleiben gesperrt
    assert not licensing.can_view(None, "fred", "public")


def test_failed_series_are_retried(db, monkeypatch):
    sid = "ECB:EST/B.EU000A2X2A25.WT"
    assert sid in macro_ingest.pending(db)  # neu im Katalog → wird nachgeholt
    store_observations(db, catalog.get(sid), [{"ref_date": TODAY - timedelta(days=1), "value": 2.443}], now=NOW)
    assert sid not in macro_ingest.pending(db)

    def boom(key):
        raise RuntimeError("HTTP 403")

    monkeypatch.setattr(macro_ingest, "adapter", lambda provider: boom)
    assert macro_ingest.ingest_series(db, catalog.get(sid))["status"] == "fehler"
    assert sid in macro_ingest.pending(db)  # gescheitert → nächster Nachholversuch


def test_germany_and_commodities_in_analysis(db):
    days = _business_days(45, TODAY - timedelta(days=1))
    m1 = (TODAY.replace(day=1) - timedelta(days=1)).replace(day=1)
    m2 = (m1 - timedelta(days=1)).replace(day=1)
    for sid, pts in {
        "ECB:HICP/M.DE.N.000000.4D0.ANR": [(m2, 2.9), (m1, 2.7)],
        "ECB:EST/B.EU000A2X2A25.WT": [(d, 2.443) for d in days],
        "FRED:DCOILBRENTEU": [(d, 80.0 - i * 0.1) for i, d in enumerate(days)],
    }.items():
        store_observations(db, catalog.get(sid), [{"ref_date": d, "value": v} for d, v in pts], now=NOW)
    assert run_market_analysis(db, NOW)["created"] is True
    with viewer_context(None):
        v = analysis_view(db, latest(db))
    secs = {s["key"]: s for s in v["sections"]}
    assert any("Verbraucherpreise Deutschland" in f["text"] and "2,7 %" in f["text"]
               for f in secs["konjunktur"]["facts"])
    assert any("€STR" in f["text"] and "2,443 %" in f["text"] for f in secs["zinsen"]["facts"])
    oil = secs["rohstoffe"]["facts"]
    assert oil and "Spotpreis" in oil[0]["text"] and oil[0]["sources"][0]["provider"] == "fred"
    assert "Spotpreise (EIA)" in (secs["rohstoffe"]["summary"] or "")
