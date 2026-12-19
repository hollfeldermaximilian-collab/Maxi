"""Gesamtmarkt-Analyse: Bereiche, Quellen je Fakt und Lizenz-Schranke je Betrachter."""
import json
from datetime import date, datetime, timedelta

from mi.data.licensing import viewer_context
from mi.macro import catalog
from mi.macro.ingest import store_observations
from mi.markets.analysis import analysis_view, latest, run_market_analysis
from mi.models import News, utcnow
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


def _series(db, sid, points):
    sd = catalog.get(sid)
    store_observations(db, sd, [{"ref_date": d, "value": v} for d, v in points], now=NOW)


def _seed_macro(db):
    days = _business_days(45, TODAY - timedelta(days=1))
    # Einlagesatz: Senkung vor 20 Handelstagen von 2,25 auf 2,00
    _series(db, "ECB:FM/B.U2.EUR.4F.KR.DFR.LEV", [(d, 2.25 if i < 25 else 2.0) for i, d in enumerate(days)])
    _series(db, "ECB:YC/B.U2.EUR.4F.G_N_A.SV_C_YM.SR_2Y", [(d, 2.0) for d in days])
    _series(db, "ECB:YC/B.U2.EUR.4F.G_N_A.SV_C_YM.SR_10Y", [(d, 2.5 + i * 0.01) for i, d in enumerate(days)])
    _series(db, "ECB:EXR/D.USD.EUR.SP00.A", [(d, 1.10 + i * 0.001) for i, d in enumerate(days)])
    m1 = (TODAY.replace(day=1) - timedelta(days=1)).replace(day=1)
    m2 = (m1 - timedelta(days=1)).replace(day=1)
    _series(db, "ECB:HICP/M.U2.N.000000.4D0.ANR", [(m2, 2.0), (m1, 2.2)])


def test_macro_sections_public_with_sources(db):
    _seed_macro(db)
    res = run_market_analysis(db, NOW)
    assert res["created"] is True
    a = latest(db)
    assert all(f["sources"] for f in a.facts)
    with viewer_context(None):  # Besucher ohne Konto
        v = analysis_view(db, a)
    secs = {s["key"]: s for s in v["sections"]}
    rates = secs["zinsen"]
    assert any("Einlagesatz: 2,00 %" in f["text"] and "gilt seit" in f["text"] for f in rates["facts"])
    assert any("Zinskurve Euroraum" in f["text"] and "normal" in f["text"] for f in rates["facts"])
    src = rates["facts"][0]["sources"][0]
    assert src["provider_name"] == "Europäische Zentralbank (EZB)"
    assert src["url"].startswith("https://data.ecb.europa.eu/data/datasets/FM/FM.B.U2.EUR.4F.KR.DFR.LEV")
    assert src["as_of"] is not None
    infl = secs["konjunktur"]["facts"]
    assert any("2,2 %" in f["text"] and "über dem EZB-Inflationsziel" in f["text"] for f in infl)
    assert any("Realer Einlagesatz" in f["text"] for f in infl)  # Berechnung aus EZB-Daten: öffentlich
    assert secs["devisen"]["facts"] and "EUR/USD" in secs["devisen"]["facts"][0]["text"]
    assert v["thesis"] and "Zinsen & Anleihen:" in v["thesis"]
    assert {s["provider"] for s in v["sources"]} == {"ecb"}
    assert v["hidden"] == 0


def test_licensed_quotes_hidden_from_visitors_but_shown_to_owner(db, quote):
    _seed_macro(db)
    for t, cat, chg in (("SPY", "Aktien USA", 1.0), ("TLT", "Staatsanleihen lang", -0.5), ("GLD", "Gold", 0.8)):
        e = make_instrument(db, t, name=f"ETF {t}", asset_class="etf", mic="XNYS", currency="USD", sector=None,
                            category=cat)
        quote(db, e, 100.0 + chg, ref=100.0, event_time=NOW - timedelta(minutes=1), provider="twelvedata",
              license="commercial")
    assert run_market_analysis(db, NOW)["created"] is True
    a = latest(db)
    with viewer_context("owner"):
        owner = analysis_view(db, a)
    etf_owner = next(s for s in owner["sections"] if s["key"] == "etf")
    assert etf_owner["facts"] and etf_owner["summary"] and etf_owner["hidden"] == 0
    assert any(s["provider_name"] == "Twelve Data" for f in etf_owner["facts"] for s in f["sources"])
    with viewer_context(None):
        vis = analysis_view(db, a)
    etf_vis = next(s for s in vis["sections"] if s["key"] == "etf")
    assert etf_vis["facts"] == [] and etf_vis["summary"] is None and etf_vis["hidden"] >= 3
    assert "nicht lizenziert" in etf_vis["hidden_reason"]
    dump = json.dumps(vis, default=str)
    assert "twelvedata" not in dump and "ETF SPY" not in dump  # weder Werte noch Namen aus der Lizenzquelle
    assert "ETFs" not in (vis["thesis"] or "")
    assert any(s["key"] == "zinsen" and s["facts"] for s in vis["sections"])  # Öffentliches bleibt sichtbar


def test_news_section_public(db):
    n = News(uid="u1", url="https://example.org/a", title="EZB lässt Zinsen unverändert", source="Beispiel-Zeitung",
             provider="rss", published_at=NOW - timedelta(hours=2), topics=["Geldpolitik"], relevance=0.9,
             relevance_factors={})
    db.add(n)
    db.flush()
    assert run_market_analysis(db, NOW)["created"] is True
    with viewer_context(None):
        v = analysis_view(db, latest(db))
    news = next(s for s in v["sections"] if s["key"] == "nachrichten")
    assert any("EZB lässt Zinsen unverändert" in f["text"] for f in news["facts"])
    assert any(s["url"] == "https://example.org/a" for f in news["facts"] for s in f["sources"])


def test_no_data_no_analysis(db):
    res = run_market_analysis(db, datetime(2026, 12, 16, 10, 0))
    assert res["created"] is False and res["missing"]


def test_policy_rate_decided_change_not_shown_as_current(db):
    # Stufenreihe wie beim EZB-Data-Portal: nur Änderungstermine, der jüngste liegt in der Zukunft
    past1, past2, future = TODAY - timedelta(days=200), TODAY - timedelta(days=90), TODAY + timedelta(days=4)
    _series(db, "ECB:FM/B.U2.EUR.4F.KR.DFR.LEV", [(past1, 2.25), (past2, 2.5), (future, 2.75)])
    assert run_market_analysis(db, NOW)["created"] is True
    with viewer_context(None):
        v = analysis_view(db, latest(db))
    rates = next(s for s in v["sections"] if s["key"] == "zinsen")
    txt = rates["facts"][0]["text"]
    assert txt.startswith("EZB-Einlagesatz: 2,50 %") and "beschlossen: 2,75 % ab" in txt
    assert "ab " in rates["summary"] and "2,50 %" in rates["summary"]
