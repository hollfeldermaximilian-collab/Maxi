"""Datenabgleich (data.reconcile): Regeln, Neuberechnungen, Schwellen, Quellen-Kreuzvergleich (ohne Netz)."""
from __future__ import annotations

from datetime import date, datetime, timedelta

import pytest

NOW = datetime(2026, 12, 19, 13, 30)  # Samstag – alle Börsen geschlossen


@pytest.fixture()
def venues(db):
    from mi.models import Venue

    for mic, tz in (("XNYS", "America/New_York"), ("ARCX", "America/New_York"), ("XETR", "Europe/Berlin"),
                    ("XLON", "Europe/London"), ("CMES", "America/Chicago"), ("XCBF", "America/Chicago"),
                    ("FX", "UTC"), ("CRYPTO", "UTC")):
        db.add(Venue(mic=mic, name=mic, timezone=tz, open_time="09:30", close_time="16:00"))
    db.flush()


def make_inst(db, ticker, asset_class="stock", mic="XNYS", currency="USD"):
    from mi.models import Instrument

    i = Instrument(ticker=ticker, name=ticker, asset_class=asset_class, mic=mic, currency=currency, meta={})
    db.add(i)
    db.flush()
    return i


def add_bars(db, inst, closes: dict[date, float], provider="yahoo_public", adj: dict[date, float] | None = None):
    from mi.models import Bar

    for d, c in closes.items():
        db.add(Bar(instrument_id=inst.id, interval="1d", ts=datetime(d.year, d.month, d.day), open=c, high=c, low=c,
                   close=c, adj_close=(adj or {}).get(d, c), volume=1, provider=provider, complete=True,
                   quality_flags=[]))
    db.flush()


def make_quote(db, inst, price, ref, et, change_pct=None, provider="yahoo_public", currency=None):
    from mi.models import Quote

    q = Quote(instrument_id=inst.id, price=price, reference_close=ref, event_time=et, received_at=et,
              change=None if ref is None else price - ref,
              change_pct=change_pct if change_pct is not None else (None if ref is None else (price / ref - 1) * 100),
              provider=provider, currency=currency or inst.currency, quality_flags=[], license="unofficial")
    db.add(q)
    db.flush()
    return q


# ------------------------------------------------------------------ Schwellen
def test_grade_and_thresholds():
    from mi.data import reconcile as r

    thr = r.threshold("kurs_schluss", "stock")
    assert thr == (0.001, 0.01)
    assert r.grade(0.0009, thr) == "ok" and r.grade(-0.005, thr) == "warnung" and r.grade(0.02, thr) == "fehler"
    assert r.grade(None, thr) == "ok" and r.threshold("kurs_schluss", "crypto") is None
    assert r.threshold("quelle", "fx") == (0.001, 0.005) and r.threshold("quelle", "commodity") == (0.03, 0.10)
    assert r.worst("ok", "hinweis", "warnung") == "warnung" and r.worst() == "ok"
    assert r.rel(101, 100) == pytest.approx(0.01) and r.rel(1, 0) is None


def test_thresholds_can_be_overridden(monkeypatch):
    from mi.data import reconcile as r

    monkeypatch.setattr(r, "cfg", lambda: {"reconcile_thresholds": {"kurs_schluss": {"stock": [0.01, 0.05]}}})
    assert r.threshold("kurs_schluss", "stock") == (0.01, 0.05)
    assert r.threshold("kurs_schluss", "etf") == (0.001, 0.01)


# ------------------------------------------------------------------ Neuberechnungen
def test_change_recomputed(db, venues):
    from mi.data.reconcile import check_change

    inst = make_inst(db, "AAA")
    q = make_quote(db, inst, 110.0, 100.0, NOW)
    assert check_change(inst, q).severity == "ok"
    q.change_pct = 9.97  # 0,03 Prozentpunkte daneben
    assert check_change(inst, q).severity == "warnung"
    q.change_pct = 9.0  # falsche Veränderungsbasis
    f = check_change(inst, q)
    assert f.severity == "fehler" and f.value_b == pytest.approx(10.0) and f.diff_abs == pytest.approx(-1.0)
    q.change_pct, q.change = 10.0, 12.0  # absolute Veränderung passt nicht zum Referenzschluss
    assert check_change(inst, q).severity == "fehler"


def test_close_vs_daily_bar_when_market_closed(db, venues):
    from mi.data.reconcile import check_close

    inst = make_inst(db, "BBB")
    add_bars(db, inst, {date(2026, 12, 17): 99.0, date(2026, 12, 18): 100.0})
    q = make_quote(db, inst, 100.05, 99.0, datetime(2026, 12, 18, 21, 0))
    assert check_close(db, inst, q, NOW, date(2026, 12, 18)).severity == "ok"  # 0,05 %
    q.price = 101.5
    assert check_close(db, inst, q, NOW, date(2026, 12, 18)).severity == "fehler"
    # geöffneter Markt → keine Prüfung (Kurs läuft noch)
    assert check_close(db, inst, q, datetime(2026, 12, 18, 16, 0), date(2026, 12, 18)) == "Markt geöffnet"


def test_reference_close_and_dividend_adjusted_reference(db, venues):
    from mi.data.reconcile import check_reference
    from mi.models import CorporateAction

    inst = make_inst(db, "SPYX", asset_class="etf", mic="ARCX")
    add_bars(db, inst, {date(2026, 12, 17): 719.14})
    q = make_quote(db, inst, 720.0, 719.14, datetime(2026, 12, 18, 21, 0))
    assert check_reference(db, inst, q, date(2026, 12, 18)).severity == "ok"
    # Yahoo-Konvention am Ex-Tag: Referenz = Vortagesschluss − Dividende (echter Fall SPY 18.12.2026)
    q.reference_close = 716.803
    assert check_reference(db, inst, q, date(2026, 12, 18)).severity == "warnung"
    db.add(CorporateAction(instrument_id=inst.id, kind="dividend", ex_date=date(2026, 12, 18), value=2.337,
                           currency="USD", provider="yahoo_public"))
    db.flush()
    f = check_reference(db, inst, q, date(2026, 12, 18))
    assert f.severity == "hinweis" and "Dividende" in f.message and f.details["dividende"] == 2.337


def test_detect_roll_futures():
    from mi.data.reconcile import Finding, detect_roll

    # echter Fall BZ=F: Kurs 87,80 vs. Kerze 90,02; Referenz 87,71 vs. Vortageskerze 89,66
    close = Finding("kurs_schluss", "fehler", "", diff_rel=87.8 / 90.02 - 1)
    ref = Finding("referenzschluss", "fehler", "", diff_rel=87.71 / 89.66 - 1)
    assert detect_roll(close, ref) is True
    assert detect_roll(Finding("kurs_schluss", "fehler", "", diff_rel=-0.05), ref) is False
    assert detect_roll("Markt geöffnet", ref) is False
    assert detect_roll(Finding("kurs_schluss", "ok", "", diff_rel=0.0), ref) is False


def test_currency_and_unit(db, venues):
    from mi.data.reconcile import check_currency_unit
    from mi.models import Bar
    from sqlalchemy import select

    inst = make_inst(db, "VODX", mic="XLON", currency="GBP")
    add_bars(db, inst, {date(2026, 12, 17): 0.75, date(2026, 12, 18): 0.76})
    bars = list(db.scalars(select(Bar).where(Bar.instrument_id == inst.id).order_by(Bar.ts)))
    q = make_quote(db, inst, 0.761, 0.76, NOW)
    assert check_currency_unit(db, inst, q, bars).severity == "ok"
    q.price = 76.1  # Pence statt Pfund
    f = check_currency_unit(db, inst, q, bars)
    assert f.severity == "fehler" and "Pence" in f.message
    q.price, q.currency = 0.761, "USD"
    assert check_currency_unit(db, inst, q, bars).severity == "fehler"
    inst.currency = "GBp"  # Untereinheit als Instrumentwährung
    assert check_currency_unit(db, inst, None, bars).severity == "fehler"


def test_market_cap_recomputed(db, venues):
    from mi.data.reconcile import check_market_cap
    from mi.models import Fundamental

    inst = make_inst(db, "CAPX")
    q = make_quote(db, inst, 100.0, 99.0, NOW)
    assert check_market_cap(db, inst, q, NOW) == "keine Marktkapitalisierung"
    db.add(Fundamental(instrument_id=inst.id, metric="shares_outstanding", period="Q3-2026", period_end=date(2026, 9, 30),
                       value=1_000_000.0, unit="shares", provider="sec", revision=0))
    db.flush()
    q.market_cap = 100_000_000.0
    assert check_market_cap(db, inst, q, NOW).severity == "ok"
    q.market_cap = 103_000_000.0  # 3 % daneben
    assert check_market_cap(db, inst, q, NOW).severity == "warnung"
    q.market_cap = 110_000_000.0
    assert check_market_cap(db, inst, q, NOW).severity == "fehler"


def test_dividend_adjustment_factor(db, venues):
    """Faktor adj/close am Ex-Tag = 1 − Dividende/Vortagesschluss. Echter Fall VOD.L 05.06.2025 (Pence):
    Dividende 1,9542 p, Vortagesschluss 75,88 p → 0,974246; Yahoo lieferte 0,999742 (Faktor 100 zu klein)."""
    from mi.data.reconcile import check_adjustment
    from mi.models import Bar, CorporateAction
    from sqlalchemy import select

    inst = make_inst(db, "VODY", mic="XLON", currency="GBP")
    d0, d1, d2 = date(2025, 6, 4), date(2025, 6, 5), date(2025, 6, 6)
    good = 1 - 1.9542 / 75.88
    add_bars(db, inst, {d0: 75.88, d1: 74.0, d2: 74.5}, adj={d0: 75.88 * good})
    db.add(CorporateAction(instrument_id=inst.id, kind="dividend", ex_date=d1, value=1.9542, currency="GBP",
                           provider="yahoo_public"))
    db.flush()
    bars = list(db.scalars(select(Bar).where(Bar.instrument_id == inst.id).order_by(Bar.ts)))
    res = check_adjustment(db, inst, bars)
    assert [f.severity for f in res] == ["ok"]
    assert res[0].value_b == pytest.approx(0.974246, abs=1e-6)
    bars[0].adj_close = 75.88 * 0.999742  # Yahoo-Faktor (unterbereinigt)
    res = check_adjustment(db, inst, bars)
    assert res[0].severity == "fehler"


def test_unadjusted_split_detected(db, venues):
    from mi.data.reconcile import check_adjustment
    from mi.models import Bar, CorporateAction
    from sqlalchemy import select

    inst = make_inst(db, "SPLT")
    add_bars(db, inst, {date(2026, 6, 9): 1000.0, date(2026, 6, 10): 100.5})
    db.add(CorporateAction(instrument_id=inst.id, kind="split", ex_date=date(2026, 6, 10), value=10.0,
                           provider="yahoo_public"))
    db.flush()
    bars = list(db.scalars(select(Bar).where(Bar.instrument_id == inst.id).order_by(Bar.ts)))
    res = check_adjustment(db, inst, bars)
    assert res[0].severity == "warnung" and "nicht" in res[0].message


def test_bars_gaps_doubles_non_session_days(db, venues):
    from mi.data.reconcile import check_bars

    inst = make_inst(db, "GAPS")
    days = [date(2026, 12, 1) + timedelta(days=i) for i in range(18)]
    sessions = [d for d in days if d.weekday() < 5 and d not in (date(2026, 12, 9),)]  # 09.12. fehlt
    add_bars(db, inst, {d: 100.0 for d in sessions})
    f = check_bars(db, inst, NOW)
    assert f.severity == "hinweis" and f.details["luecken"] == ["2026-12-09"]
    add_bars(db, inst, {date(2026, 12, 6): 100.0})  # Sonntag
    f = check_bars(db, inst, NOW)
    assert f.severity == "warnung" and f.details["nicht_handelstage"] == ["2026-12-06"]


def test_quote_session_date_fx_and_exchange(db, venues):
    from mi.data.reconcile import quote_session_date

    fx = make_inst(db, "EURUSD", asset_class="fx", mic="FX", currency="USD")
    # Freitag 21:59 UTC gehört zum Devisentag Freitag, Sonntag 23:00 UTC zum Montag
    assert quote_session_date(db, fx, datetime(2026, 12, 18, 21, 59)) == date(2026, 12, 18)
    assert quote_session_date(db, fx, datetime(2026, 12, 20, 23, 0)) == date(2026, 12, 21)
    # Samstag-Nachzügler gehört zum letzten Handelstag
    assert quote_session_date(db, fx, datetime(2026, 12, 19, 5, 34)) == date(2026, 12, 18)
    us = make_inst(db, "USX")
    assert quote_session_date(db, us, datetime(2026, 12, 18, 21, 0)) == date(2026, 12, 18)


# ------------------------------------------------------------------ externe Quellen
def test_ecb_cross_rates_and_price_at():
    from mi.data.reconcile import _cross_from_ecb, _price_at

    t = datetime(2026, 12, 18, 13, 15)
    ecb = {"EURUSD": [{"ref_date": date(2026, 12, 18), "value": 1.0704, "event_time": t}],
           "EURGBP": [{"ref_date": date(2026, 12, 18), "value": 0.83648, "event_time": t}],
           "EURJPY": [{"ref_date": date(2026, 12, 18), "value": 172.87, "event_time": t}]}
    assert _cross_from_ecb("GBPUSD", ecb)[0]["value"] == pytest.approx(1.0704 / 0.83648)
    assert _cross_from_ecb("USDJPY", ecb)[0]["value"] == pytest.approx(172.87 / 1.0704)
    assert _cross_from_ecb("GBPEUR", ecb)[0]["value"] == pytest.approx(1 / 0.83648)
    assert _cross_from_ecb("CHFJPY", ecb) == []
    bars = [{"ts": datetime(2026, 12, 18, 13, 0), "close": 1.0711}, {"ts": datetime(2026, 12, 18, 13, 15), "close": 1.0720}]
    # Fixing 13:15 UTC → Schluss der Kerze 13:00–13:15 (nicht die Kerze, die um 13:15 beginnt)
    assert _price_at(bars, t) == (1.0711, datetime(2026, 12, 18, 13, 0))
    assert _price_at(bars, datetime(2026, 12, 18, 15, 0)) is None


class FakeSources:
    def __init__(self, *, fred=None, ecb=None, intraday=None, spark=None, active=("fred", "ecb", "yahoo_public")):
        self._fred, self._ecb, self._intraday, self._spark, self._active = fred or {}, ecb or {}, intraday or {}, \
            spark or {}, set(active)

    def available(self, provider):
        return provider in self._active

    def fred(self, sid, start):
        if sid not in self._fred:
            raise RuntimeError("HTTP 403")
        return self._fred[sid]

    def ecb_rates(self, last_n=5):
        return self._ecb

    def yahoo_intraday(self, symbol):
        return self._intraday.get(symbol, [])

    def yahoo_spark(self, symbols):
        return self._spark

    def quotes(self, db, provider, insts):
        return {}


def test_run_with_fake_sources_persists_and_notifies(db, venues):
    from mi.data import reconcile
    from mi.models import Alert
    from mi.models_data import ReconcileFinding, ReconcileRun
    from sqlalchemy import select

    tnx = make_inst(db, "^TNX", asset_class="rate", mic="XCBF", currency=None)
    days = [date(2026, 12, 14), date(2026, 12, 15), date(2026, 12, 16), date(2026, 12, 17), date(2026, 12, 18)]
    add_bars(db, tnx, dict(zip(days, [4.859, 4.839, 4.895, 4.971, 4.95], strict=True)))
    make_quote(db, tnx, 4.95, 4.971, datetime(2026, 12, 18, 19, 59, 54), currency="USD")
    eur = make_inst(db, "EURUSD", asset_class="fx", mic="FX", currency="USD")
    fix = datetime(2026, 12, 18, 13, 15)
    btc = make_inst(db, "BTC-EUR", asset_class="crypto", mic="CRYPTO", currency="EUR")
    make_quote(db, btc, 44290.0, 41000.0, datetime(2026, 12, 19, 13, 27), provider="coingecko")
    src = FakeSources(
        fred={"DGS10": [(days[0], 4.86), (days[1], 4.84), (days[2], 4.90), (days[3], 4.99), (days[4], 4.95)]},
        ecb={"EURUSD": [{"ref_date": date(2026, 12, 18), "value": 1.0704, "event_time": fix}]},
        intraday={"EURUSD=X": [{"ts": datetime(2026, 12, 18, 13, 0), "close": 1.0811}]},  # 1 % daneben → Fehler
        spark={"BTC-EUR": {"price": 44322.61, "currency": "EUR", "quote_time": datetime(2026, 12, 19, 13, 28),
                           "intraday": []}},
    )
    res = reconcile.run(db, trigger="test", now=NOW, sources=src, instrument_ids=[tnx.id, eur.id, btc.id])
    assert res["status"] == "abweichungen" and res["fehler"] >= 1
    run = db.get(ReconcileRun, res["run_id"])
    by_check = {f.check: f for f in db.scalars(select(ReconcileFinding).where(ReconcileFinding.run_id == run.id))}
    assert by_check["quelle_rendite_fred"].severity == "ok"  # max. 0,019 Prozentpunkte
    assert by_check["quelle_devisen_ezb"].severity == "fehler" and by_check["quelle_devisen_ezb"].value_b == 1.0704
    assert by_check["quelle_krypto"].severity == "ok"  # −0,074 %
    assert run.summary["pruefungen"]["quelle_rendite_fred"]["quellen"] == ["fred"]
    alert = db.scalar(select(Alert).where(Alert.dedupe_key == "data_reconcile"))
    assert alert is not None and alert.priority == "hoch"


def test_run_skips_blocked_source_with_reason(db, venues):
    from mi.data import reconcile
    from mi.models_data import ReconcileRun

    spx = make_inst(db, "^GSPC", asset_class="index", mic="XNYS")
    add_bars(db, spx, {date(2026, 12, 18): 6000.0})
    res = reconcile.run(db, trigger="test", now=NOW, sources=FakeSources(), instrument_ids=[spx.id], notify=False)
    run = db.get(ReconcileRun, res["run_id"])
    reasons = run.summary["pruefungen"]["quelle_index_fred"]["uebersprungen_gruende"]
    assert any("HTTP 403" in k for k in reasons)  # Quelle nicht erreichbar → übersprungen, nicht „ok“


def test_prune_keeps_30_days(db, venues):
    from mi.data import reconcile
    from mi.models_data import ReconcileFinding, ReconcileRun

    old = ReconcileRun(started_at=NOW - timedelta(days=31), trigger="x", status="ok")
    db.add(old)
    db.flush()
    db.add(ReconcileFinding(run_id=old.id, check="zeit", severity="hinweis", message="alt", created_at=old.started_at))
    db.flush()
    assert reconcile.prune(db, NOW) == 1
    assert db.get(ReconcileRun, old.id) is None


def test_jobs_registered():
    from mi import jobs as mjobs
    from mi.ops import registry

    registry.load_job_modules()
    assert "data.reconcile" in mjobs.REGISTRY and "data.reconcile_close" in mjobs.REGISTRY
    assert mjobs.REGISTRY["data.reconcile_close"].schedule.expr == "40 17,22 * * 1-5"
