"""Kurs-Prüfung (`malinpaulainvestieren kurse`), Yahoo-Fehler sichtbar machen, große Yahoo-Stapel."""
from __future__ import annotations

from datetime import datetime, timedelta

import pytest

NOW = datetime(2026, 12, 18, 21, 0, 0)


def _yahoo(on: bool) -> None:
    from mi import settings_store

    prov = dict(settings_store.get("providers") or {})
    prov["yahoo_public"] = on
    settings_store.put("providers", prov)


def _fake_spark(symbols, range_="1d", interval="5m"):
    return {s: {"price": 100.0 + i, "prev_close": 99.0, "change": 1.0 + i, "change_pct": 1.0, "currency": "EUR",
                "quote_time": NOW - timedelta(minutes=5), "market_state": "closed"} for i, s in enumerate(symbols)}


def test_spark_raises_when_every_batch_fails(monkeypatch):
    from mi.providers import yahoo_public as y
    from mi.providers.base import ProviderError, RateLimited

    monkeypatch.setattr(y, "enabled", lambda: True)

    def blocked(path, params):
        raise RateLimited(y.NAME)

    monkeypatch.setattr(y, "_get", blocked)
    with pytest.raises(RateLimited):  # früher: still leeres Ergebnis → Kurse fehlten ohne jede Meldung
        y.spark(["AAPL", "MSFT"])

    calls = {"n": 0}

    def half(path, params):
        calls["n"] += 1
        if calls["n"] == 1:
            raise ProviderError(y.NAME, "HTTP 500", 500)
        sym = params["symbols"].split(",")[0]
        return {sym: {"timestamp": [1766080800], "close": [10.0], "chartPreviousClose": 9.0, "symbol": sym}}

    monkeypatch.setattr(y, "_get", half)
    monkeypatch.setattr(y, "parse_spark", lambda data: {k: {"price": 10.0} for k in data})
    syms = [f"S{i}" for i in range(y.SPARK_BATCH + 1)]
    assert set(y.spark(syms)) == {syms[-1]}  # Teilerfolg bleibt Teilerfolg, kein Fehler


def test_probe_reports_reason(monkeypatch):
    from mi.providers import yahoo_public as y
    from mi.providers.base import ProviderError

    monkeypatch.setattr(y, "enabled", lambda: False)
    assert y.probe()["ok"] is False and "ausgeschaltet" in y.probe()["message"]
    monkeypatch.setattr(y, "enabled", lambda: True)

    def forbidden(path, params):
        raise ProviderError(y.NAME, "HTTP 403", 403)

    monkeypatch.setattr(y, "_get", forbidden)
    assert y.probe() == {"ok": False, "status": 403, "message": "HTTP 403"}

    def offline(path, params):
        raise OSError("Name or service not known")

    monkeypatch.setattr(y, "_get", offline)
    p = y.probe()
    assert p["ok"] is False and p["status"] is None and "OSError" in p["message"]
    monkeypatch.setattr(y, "_get", lambda path, params: {})
    monkeypatch.setattr(y, "parse_spark", lambda data: {"AAPL": {"price": 337.76, "currency": "USD"}})
    assert y.probe()["ok"] is True and y.probe()["price"] == 337.76


def test_yahoo_first_instruments_get_large_batch(db):
    from mi.data import ingest
    from mi.providers import registry
    from mi.testing import make_instrument

    insts = [make_instrument(db, f"T{i}.DE") for i in range(12)]
    db.commit()  # Einstellungen schreiben über eine eigene Sitzung
    _yahoo(True)
    key = ingest.quote_age_key(db)
    got = ingest.pick_batch(db, insts, key, 3, kind="quote", data_type=registry.QUOTES, yahoo_n=10)
    assert len(got) == 10  # ohne Schlüssel ist Yahoo die erste Quelle → großer Stapel
    _yahoo(False)
    got = ingest.pick_batch(db, insts, key, 3, kind="quote", data_type=registry.QUOTES, yahoo_n=10)
    assert len(got) == 3  # sonst die vorsichtige Rotation


def test_diagnose_names_causes_in_plain_words(db, monkeypatch):
    from mi import settings_store
    from mi.data import kurscheck
    from mi.testing import make_instrument

    make_instrument(db, "SAP.DE")
    db.commit()
    _yahoo(False)
    data = dict(settings_store.get("data"))
    data["demo_mode"] = True
    settings_store.put("data", data)
    d = kurscheck.diagnose(db, probe=False, now=NOW)
    found = " ".join(kurscheck.problems(d))
    assert "Demo-Modus" in found and "--yahoo-an" in found and "restart worker" in found
    assert d["with_price"] == 0 and d["instruments"] >= 1
    text = "\n".join(kurscheck.report(d))
    assert "Werte mit Kurs:        0 von" in text and "Marktkapitalisierung" in text

    d.update(demo_mode=False, yahoo_enabled=True, probe={"ok": False, "status": 429, "message": "x"})
    assert any("HTTP 429" in p for p in kurscheck.problems(d))
    d["probe"] = {"ok": False, "status": None, "message": "ConnectError: timeout"}
    assert any("erreicht Yahoo nicht" in p for p in kurscheck.problems(d))
    assert kurscheck.enable_yahoo() is True and settings_store.get("providers")["yahoo_public"] is True
    assert kurscheck.enable_yahoo() is False


def test_catch_up_fetches_all_quotes_and_queues_charts(db, monkeypatch):
    from mi.data import kurscheck
    from mi.models import Job, Quote
    from mi.providers import yahoo_public
    from mi.testing import make_instrument

    insts = [make_instrument(db, f"K{i}.DE") for i in range(5)]
    db.commit()
    _yahoo(True)
    monkeypatch.setattr(yahoo_public, "spark", _fake_spark)
    res = kurscheck.catch_up(db, now=NOW, fundamentals=False)
    assert res["counts"].get("ok", 0) >= 5 and not res["errors"]
    for i in insts:
        q = db.get(Quote, i.id)
        assert q is not None and q.price and q.provider == "yahoo_public"
    job = db.get(Job, res["bars_job"])
    assert job.name == "data.daily_bars" and job.queue == "io"
    d = kurscheck.diagnose(db, probe=False, now=NOW)
    assert d["with_price"] >= 5 and d["by_provider"].get("yahoo_public", 0) >= 5


def _ts(kind_type, rows, ccy="EUR"):
    return {"meta": {"symbol": ["X"], "type": [kind_type]},
            kind_type: [None] + [{"asOfDate": d, "currencyCode": ccy, "periodType": "12M",
                                  "reportedValue": {"raw": v}} for d, v in rows]}


def test_parse_timeseries_maps_metrics_periods_and_preference():
    from mi.providers import yahoo_public as y

    data = {"timeseries": {"result": [
        _ts("annualOperatingRevenue", [("2024-12-31", 34.0e9), ("2025-12-31", 36.8e9)]),
        _ts("annualTotalRevenue", [("2025-12-31", 37.0e9)]),  # Vorrang vor OperatingRevenue
        _ts("quarterlyOrdinarySharesNumber", [("2026-09-30", 1.154e9)]),
        _ts("annualCapitalExpenditure", [("2025-12-31", -0.9e9)]),
        _ts("annualSomethingUnknown", [("2025-12-31", 1.0)]),
        {"meta": {"type": ["quarterlyTotalRevenue"]}},  # ohne Werte (Yahoo ohne Anmeldung)
    ]}}
    rows = {(r["metric"], r["period"]): r for r in y.parse_timeseries(data, "SAP.DE")}
    assert rows[("revenue", "FY2025")]["value"] == 37.0e9 and rows[("revenue", "FY2024")]["value"] == 34.0e9
    assert rows[("revenue", "FY2025")]["unit"] == "EUR"
    sh = rows[("shares_outstanding", "Q3-2026")]
    assert sh["unit"] == "shares" and sh["value"] == 1.154e9
    assert rows[("capex", "FY2025")]["value"] == 0.9e9  # Ausgaben positiv
    assert all(m != "SomethingUnknown" for m, _ in rows)


def test_quarter_labels_follow_fiscal_year():
    from datetime import date

    from mi.providers import yahoo_public as y

    # Apple: Geschäftsjahr endet im September (letzter Samstag)
    assert y._quarter_label(date(2025, 12, 27), 9) == "Q1-2026"
    assert y._quarter_label(date(2026, 6, 27), 9) == "Q3-2026"
    assert y._quarter_label(date(2026, 9, 26), 9) == "Q4-2026"
    assert y._quarter_label(date(2026, 3, 31), 12) == "Q1-2026"
    assert y._quarter_label(date(2026, 10, 3), 9) == "Q4-2026"  # 52/53-Wochen-Jahr: zählt zum Vormonat


def test_market_cap_from_yahoo_shares_and_plausibility(db):
    from datetime import date

    from mi.data import store
    from mi.models import Fundamental, Quote
    from mi.testing import make_instrument

    a = make_instrument(db, "SAP.DE")
    b = make_instrument(db, "BRK-B", mic="XNYS", currency="USD")
    for inst, price, ccy in ((a, 200.0, "EUR"), (b, 500.0, "USD")):
        db.add(Quote(instrument_id=inst.id, price=price, currency=ccy, provider="yahoo_public", license="unofficial"))
    db.add_all([
        Fundamental(instrument_id=a.id, metric="shares_outstanding", period="Q3-2026", period_end=date(2026, 9, 30),
                    value=1.15e9, unit="shares", provider="yahoo_public", received_at=NOW),
        Fundamental(instrument_id=a.id, metric="revenue", period="FY2025", period_end=date(2025, 12, 31),
                    value=36.8e9, unit="EUR", provider="yahoo_public", received_at=NOW),
        # Berkshire: Yahoo zählt A-Aktien → Kurs der B-Aktie × A-Anzahl wäre winzig
        Fundamental(instrument_id=b.id, metric="shares_outstanding", period="Q3-2026", period_end=date(2026, 9, 30),
                    value=1.44e6, unit="shares", provider="yahoo_public", received_at=NOW),
        Fundamental(instrument_id=b.id, metric="revenue", period="FY2025", period_end=date(2025, 12, 31),
                    value=370e9, unit="USD", provider="yahoo_public", received_at=NOW),
    ])
    db.flush()
    store.refresh_derived(db, a)
    store.refresh_derived(db, b)
    assert db.get(Quote, a.id).market_cap == pytest.approx(230e9)
    assert db.get(Quote, b.id).market_cap is None  # lieber keine Zahl als eine falsche


def test_private_stage3_adds_yahoo_only_to_stored_lists(db, monkeypatch):
    from mi import settings_store
    from mi.platform import private

    monkeypatch.setenv("PRIVATE_MODE", "true")
    settings_store.put("data", {"fundamentals_priority": ["sec", "fmp"], "quote_priority": {"US": ["finnhub"]},
                                "demo_mode": False})
    settings_store.put(private.KEY, {"version": 2})
    assert private.apply_private_defaults() is True
    data = settings_store.get("data")
    assert data["fundamentals_priority"] == ["sec", "fmp", "yahoo_public"]
    assert data["quote_priority"]["US"] == ["finnhub", "yahoo_public"]
    assert data["bars_priority"]["default"][-1] == "yahoo_public"  # Standardwert unverändert übernommen
    assert private.apply_private_defaults() is False  # nur einmal


def test_fundamentals_job_fetches_yahoo_at_most_daily(db, monkeypatch):
    from mi.data import ingest
    from mi.data import jobs as data_jobs
    from mi.testing import make_instrument

    insts = [make_instrument(db, f"F{i}.DE") for i in range(3)]
    db.commit()
    _yahoo(True)
    seen: list[str] = []
    monkeypatch.setattr(ingest, "update_fundamentals",
                        lambda db_, inst, **kw: (seen.append(inst.ticker), _mark(inst))[1])

    class Ctx:
        def __init__(self, db_):
            self.db = db_

        def heartbeat(self):
            pass

    data_jobs.fundamentals(Ctx(db), {})
    assert sorted(seen) == sorted(i.ticker for i in insts)  # Yahoo zuerst: ganzer Stapel
    seen.clear()
    data_jobs.fundamentals(Ctx(db), {})
    assert seen == []  # gerade geholt → nicht schon wieder


def _mark(inst):
    from mi.util import utcnow

    inst.meta = {**(inst.meta or {}), "fundamentals_checked_at": utcnow().isoformat()}
    return {"counts": {}, "errors": {}, "not_configured": {}}


def test_catch_up_fetches_fundamentals_once_per_day(db, monkeypatch):
    from mi.data import ingest, kurscheck
    from mi.providers import yahoo_public
    from mi.testing import make_instrument

    insts = [make_instrument(db, f"G{i}.DE") for i in range(3)]
    db.commit()
    _yahoo(True)
    monkeypatch.setattr(yahoo_public, "spark", _fake_spark)
    seen: list[str] = []
    monkeypatch.setattr(ingest, "update_fundamentals", lambda db_, inst, **kw: (seen.append(inst.ticker), _mark(inst))[1])
    kurscheck.catch_up(db)
    assert sorted(seen) == sorted(i.ticker for i in insts)
    seen.clear()
    kurscheck.catch_up(db)  # zweites Update am selben Tag: Geschäftszahlen sind frisch
    assert seen == []
