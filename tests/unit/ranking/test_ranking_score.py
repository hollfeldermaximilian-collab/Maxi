"""Score-Formel, Coverage, keine Imputation, Gewichtsversionen (Kap. 09)."""
from __future__ import annotations

import math

import pytest

from mi import settings_store
from mi.models import ModelVersion
from mi.scoring import engine, factors, weights
from mi.scoring.read import latest_score, score_to_dict
from mi.scoring.types import FACTORS, FactorScore, rating_for

DEFAULT_W = {"fundamental": 15, "technical": 15, "growth": 15, "valuation": 15, "stability": 10, "sentiment": 8,
             "sector": 7, "risk_quality": 10, "news": 5}


def fs(v: float, conf: float = 1.0) -> FactorScore:
    return FactorScore(score=v, reason="t", confidence=conf)


def test_default_weights_match_spec():
    assert settings_store.DEFAULTS["score_weights"] == DEFAULT_W
    assert sum(DEFAULT_W.values()) == 100
    assert settings_store.DEFAULTS["ranking"]["min_coverage"] == 0.70


def test_formula_all_factors():
    vals = {"fundamental": 80, "technical": 60, "growth": 70, "valuation": 50, "stability": 90, "sentiment": 40,
            "sector": 55, "risk_quality": 65, "news": 30}
    agg = engine.aggregate({f: fs(v) for f, v in vals.items()}, DEFAULT_W)
    expected = sum(DEFAULT_W[f] * vals[f] for f in FACTORS) / 100
    assert agg.total == pytest.approx(expected, abs=1e-4)
    assert agg.coverage == 1.0
    # Beiträge summieren sich zum Gesamtscore
    assert sum(c["contribution"] for c in agg.components.values()) == pytest.approx(expected, abs=0.01)


def test_missing_factors_are_not_imputed():
    facs = {f: None for f in FACTORS}
    facs["technical"] = fs(80)
    facs["fundamental"] = fs(60)
    agg = engine.aggregate(facs, DEFAULT_W, {"growth": "Lieferant nicht verfügbar"})
    # Nur verfügbare Faktoren: (15·80 + 15·60) / 30 = 70 – kein Ziehen Richtung 50
    assert agg.total == pytest.approx(70.0)
    assert agg.coverage == pytest.approx(0.30)
    assert agg.components["growth"]["score"] is None
    assert agg.components["growth"]["reason"] == "Lieferant nicht verfügbar"
    assert set(agg.missing) == set(FACTORS) - {"technical", "fundamental"}


def test_no_factors_gives_no_score():
    agg = engine.aggregate({f: None for f in FACTORS}, DEFAULT_W)
    assert agg.total is None and agg.coverage == 0.0 and agg.confidence is None


def test_zero_weight_factor_ignored_in_coverage():
    w = {**DEFAULT_W, "news": 0}
    facs = {f: fs(50) for f in FACTORS}
    facs["news"] = None
    agg = engine.aggregate(facs, w)
    assert agg.coverage == 1.0 and agg.total == 50.0


def test_confidence_separate_and_scaled_by_coverage():
    facs = {f: None for f in FACTORS}
    facs["technical"] = fs(90, conf=0.5)
    facs["fundamental"] = fs(90, conf=1.0)
    agg = engine.aggregate(facs, DEFAULT_W)
    assert agg.total == 90.0
    assert agg.confidence == pytest.approx(0.75 * 0.30, abs=1e-4)


def test_aggregate_deterministic():
    facs = {f: fs(37.123 + i) for i, f in enumerate(FACTORS)}
    a, b = engine.aggregate(facs, DEFAULT_W), engine.aggregate(dict(reversed(list(facs.items()))), DEFAULT_W)
    assert a.total == b.total and a.components == b.components


@pytest.mark.parametrize("raw", [150, -1, float("nan"), {"no": "score"}, "x"])
def test_invalid_provider_values_become_missing(raw):
    assert factors._coerce({"score": raw} if not isinstance(raw, (dict, str)) else raw) is None


def test_rating_classes():
    assert rating_for(90) == "sehr_positiv"
    assert rating_for(70) == "positiv"
    assert rating_for(50) == "neutral"
    assert rating_for(30) == "negativ"
    assert rating_for(5) == "sehr_negativ"
    assert rating_for(None) is None


def test_compute_score_coverage_gate(db, rh, monkeypatch):
    rh.isolate_optional(monkeypatch)
    full, partial = rh.seed_instrument(db, "FULL.DE", seed=1), rh.seed_instrument(db, "PART.DE", seed=2)
    table = {full.id: rh.all_factors(75), partial.id: {"technical": 90, "fundamental": 90, "growth": 90}}
    rh.install_factors(monkeypatch, table)
    s_full = engine.compute_score(db, full)
    s_part = engine.compute_score(db, partial)
    assert s_full.eligible is True and s_full.coverage == 1.0 and s_full.total == 75.0
    assert s_part.total == 90.0  # keine Imputation
    assert s_part.coverage == pytest.approx(0.45)
    assert s_part.eligible is False
    d = score_to_dict(s_part)
    assert any("Abdeckung" in r for r in d["ineligible_reasons"])
    assert "keine Erfolgswahrscheinlichkeit" in d["disclaimer"]
    assert d["risk"] is not None and d["confidence"] is not None and d["data_quality"] is not None
    assert "_meta" not in d["components"]
    # Metrik-Snapshot für den Screener
    assert d["metrics"]["factor.technical"] == 90.0
    assert d["metrics"]["test_technical"] == 90


def test_provider_error_lowers_quality_but_keeps_score(db, rh, monkeypatch):
    rh.isolate_optional(monkeypatch)
    inst = rh.seed_instrument(db, "ERR.DE")
    rh.install_factors(monkeypatch, {inst.id: rh.all_factors(70)}, broken={"mi.news.scoring"})
    s = engine.compute_score(db, inst)
    d = score_to_dict(s)
    assert d["components"]["sentiment"]["score"] is None
    assert d["components"]["sentiment"]["reason"] == "Berechnung fehlgeschlagen"
    assert "mi.news.scoring" in d["provider_errors"]
    assert s.data_quality < 1.0
    assert s.coverage == pytest.approx(87 / 100)


def test_stale_quote_not_eligible(db, rh, monkeypatch):
    rh.isolate_optional(monkeypatch)
    inst = rh.seed_instrument(db, "OLD.DE", fresh=False)
    rh.install_factors(monkeypatch, {inst.id: rh.all_factors(80)})
    s = engine.compute_score(db, inst)
    assert s.eligible is False
    assert any("nicht aktuell" in r for r in score_to_dict(s)["ineligible_reasons"])


def test_latest_flag_and_read(db, rh, monkeypatch):
    rh.isolate_optional(monkeypatch)
    inst = rh.seed_instrument(db, "LAT.DE")
    rh.install_factors(monkeypatch, {inst.id: rh.all_factors(60)})
    engine.compute_score(db, inst)
    rh.install_factors(monkeypatch, {inst.id: rh.all_factors(65)})
    engine.compute_score(db, inst)
    out = latest_score(db, inst.id)
    assert out["total"] == 65.0
    from sqlalchemy import func, select

    from mi.models import Score
    assert db.scalar(select(func.count()).select_from(Score).where(Score.instrument_id == inst.id,
                                                                   Score.is_latest.is_(True))) == 1


def test_weight_versions(db):
    db.commit()
    m1 = weights.ensure_version(db)
    assert m1.version == "s1" and m1.weights == {k: float(v) for k, v in DEFAULT_W.items()}
    assert weights.ensure_version(db).version == "s1"  # unverändert -> gleiche Version
    db.commit()
    m2 = weights.update_weights(db, {**DEFAULT_W, "news": 10}, note="mehr Nachrichten")
    assert m2.version == "s2"
    db.commit()
    rows = {r.version: r for r in db.query(ModelVersion).filter(ModelVersion.kind == "score")}
    assert rows["s1"].status == "retired" and rows["s2"].status == "champion"
    assert any(c.get("key") == "weights.news" or "news" in str(c) for c in rows["s2"].comparison["changes"])
    # Rückkehr zu alten Gewichten reaktiviert die alte Version statt einer neuen
    m3 = weights.update_weights(db, DEFAULT_W)
    assert m3.version == "s1"
    db.commit()
    m4 = weights.update_weights(db, DEFAULT_W, min_coverage=0.8)
    assert m4.version == "s3" and m4.min_coverage == 0.8


@pytest.mark.parametrize("bad", [{**DEFAULT_W, "news": -1}, {k: 0 for k in DEFAULT_W},
                                 {**DEFAULT_W, "foo": 1}, {k: v for k, v in DEFAULT_W.items() if k != "news"}])
def test_invalid_weights_rejected(bad):
    with pytest.raises(ValueError):
        weights.validate_weights(bad)


def test_score_rounding_is_finite():
    agg = engine.aggregate({f: fs(33.3333) for f in FACTORS}, DEFAULT_W)
    assert math.isfinite(agg.total)
