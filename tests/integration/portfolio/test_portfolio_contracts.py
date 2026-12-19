"""Verträge für andere Bereiche: read.holdings, returns_stats, risk_quality_factor, pre_publication, Job."""
from datetime import datetime
from decimal import Decimal as Dec
from types import SimpleNamespace

import numpy as np
import pandas as pd
from mi.models import Alert, Portfolio, Transaction
from mi.portfolio import insights
from mi.portfolio import read as pread
from mi.risk import checks
from mi.risk.metrics import returns_stats, risk_quality_factor
from mi.scoring.types import FactorScore
from mi.testing import make_bars, make_instrument, make_owner, make_quote


def _pf(db, positions):
    u = make_owner(db)
    p = Portfolio(user_id=u.id, name="K", kind="real", base_currency="EUR", tax_profile={})
    db.add(p)
    db.flush()
    for inst, qty, px in positions:
        db.add(Transaction(portfolio_id=p.id, instrument_id=inst.id, kind="buy", executed_at=datetime(2024, 1, 3),
                           quantity=Dec(qty), price=Dec(px), fees=Dec(0), taxes=Dec(0), currency="EUR",
                           fx_rate=Dec(1), source="manuell"))
    db.flush()
    return p


def test_read_holdings_contract(db):
    a = make_instrument(db, "H1.DE")
    make_quote(db, a, 12.5, 12.0)
    p = _pf(db, [(a, "8", "10")])
    rows = pread.holdings(db, p.id)
    assert rows[0]["instrument_id"] == a.id and rows[0]["quantity"] == 8.0
    assert rows[0]["market_value"] == 100.0 and rows[0]["cost_basis"] == 80.0
    assert a.id in pread.held_instrument_ids(db, p.user_id)
    assert pread.holdings(db, 999_999) == []


def test_returns_stats_contract():
    s = pd.Series(100 * np.exp(np.cumsum(np.random.default_rng(2).normal(0, 0.01, 300))))
    st = returns_stats(s)
    for k in ("volatility", "max_drawdown", "sharpe", "var_95", "cagr", "observations"):
        assert k in st


def test_risk_quality_factor(db):
    calm = make_instrument(db, "CALM.DE")
    wild = make_instrument(db, "WILD.DE")
    make_bars(db, calm, 300, vol=0.005, seed=1)
    make_bars(db, wild, 300, vol=0.05, seed=1)
    short = make_instrument(db, "NEU.DE")
    make_bars(db, short, 50)
    fc, fw = risk_quality_factor(db, calm.id), risk_quality_factor(db, wild.id)
    assert isinstance(fc, FactorScore) and 0 <= fw.score < fc.score <= 100
    assert fc.metrics and fc.reason
    assert risk_quality_factor(db, short.id) is None  # zu wenig Historie → kein Score


def test_pre_publication(db):
    liquid = make_instrument(db, "LIQ.DE")
    make_bars(db, liquid, 60, start_price=100)  # Umsatz ≈ 100 € × 100.000–1.000.000 Stück
    make_quote(db, liquid, 100.0, 99.0)
    assert checks.pre_publication(db, liquid.id, 10_000) == []
    codes = {i["code"] for i in checks.pre_publication(db, liquid.id, 50_000_000)}
    assert "position_zu_gross_fuer_liquiditaet" in codes
    thin = make_instrument(db, "THIN.DE")
    make_bars(db, thin, 60, start_price=0.1)  # Umsatz ≈ 55.000 € < 250.000 €
    make_quote(db, thin, 0.1, 0.1)
    assert any(i["code"] == "illiquide" and i["severity"] == "blocker"
               for i in checks.pre_publication(db, thin.id, 100))
    nodata = make_instrument(db, "NOQ.DE")
    res = checks.pre_publication(db, nodata.id, 100)
    assert {"daten_veraltet", "liquiditaet_unbekannt"} <= {i["code"] for i in res}
    assert checks.pre_publication(db, 987_654, 1)[0]["code"] == "instrument_unbekannt"
    p = _pf(db, [(liquid, "10", "100")])
    lim = checks.pre_publication(db, liquid.id, 5_000, portfolio_id=p.id)
    assert any(i["code"] == "positionslimit" for i in lim)


def test_cluster_risks_and_daily_job(db):
    tech1 = make_instrument(db, "T1.DE", sector="Technologie")
    tech2 = make_instrument(db, "T2", mic=None, currency="USD", sector="Technologie")
    fx = make_instrument(db, "USDEUR", asset_class="fx", mic=None, sector=None)
    make_quote(db, fx, 0.9, 0.9)
    for i in (tech1, tech2):
        make_bars(db, i, 200, seed=4)  # gleiche Saat → perfekt korreliert
        make_quote(db, i, 100.0, 100.0)
    p = _pf(db, [(tech1, "60", "100"), (tech2, "80", "100")])  # USD-Anteil 7.200 / 13.200 €
    found = {f["code"] for f in insights.cluster_risks(db, p)}
    assert {"einzelposition", "sektor", "waehrung", "korrelation"} <= found
    for f in insights.cluster_risks(db, p):
        assert "Diagnose" not in f["message"]
    from mi.portfolio.jobs import daily_check  # andere Tests leeren ggf. REGISTRY

    ctx = SimpleNamespace(db=db, job_id=0, attempt=1, name="portfolio.daily_check", heartbeat=lambda: None,
                          log=lambda *a, **k: None)
    res = daily_check(ctx, {})
    assert res["portfolios"] >= 1 and res["alerts"] >= 4
    assert daily_check(ctx, {})["alerts"] == 0  # dedupliziert / Cooldown
    alerts = db.query(Alert).filter(Alert.user_id == p.user_id).all()
    assert len(alerts) >= 4 and all(a.category == "markt" for a in alerts)


def test_llm_wording_is_optional_and_guarded(db, monkeypatch):
    from mi.ai import llm

    findings = [{"code": "einzelposition", "title": "Hohe Einzelgewichtung: X", "message": "X macht 45.0 % aus."},
                {"code": "sektor", "title": "Sektorschwerpunkt", "message": "Technologie umfasst 60.0 %."}]
    monkeypatch.setattr(llm, "available", lambda db, expensive=False: (False, "nicht_konfiguriert"))
    assert insights.phrase(db, findings) == findings  # ohne KI unverändert
    monkeypatch.setattr(llm, "available", lambda db, expensive=False: (True, None))
    monkeypatch.setattr(llm, "structured", lambda db, **kw: llm.LLMResult(ok=True, data={"items": [
        {"code": "0", "text": "Position X hat einen Anteil von 45.0 % am Depot."},
        {"code": "1", "text": "Die Diagnose: zu viel Technologie (99 %)."}]}))
    out = insights.phrase(db, findings)
    assert out[0]["wording"].startswith("Position X") and out[0]["message"] == findings[0]["message"]
    assert out[1]["wording"] is None  # Diagnose bzw. fremde Zahl → verworfen
