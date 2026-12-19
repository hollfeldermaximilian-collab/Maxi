"""Prognoseauswertung (generisch für alle Quellen), Kalibrierung, Unveränderlichkeit (Kap. 10/16)."""
from __future__ import annotations

from datetime import timedelta

import numpy as np
import pytest

from mi.models import Idea, IdeaVersion, Prediction, utcnow
from mi.models_ranking import ImmutableHistoryError
from mi.scoring import predictions as P
from mi.testing import make_bars, make_instrument


def _series(start: float, end: float, flat: int = 30, move: int = 30) -> list[float]:
    return [start] * flat + list(np.linspace(start, end, move + 1)[1:])


def _setup(db, closes, ticker="P.DE"):
    inst = make_instrument(db, ticker)
    bars = make_bars(db, inst, closes=closes, vol=0.001, seed=3)
    created = bars[29].ts + timedelta(hours=1)  # Basis = Schluss 100
    return inst, bars, created


def _pred(db, inst, created, due, *, source="idea", exp=None, start=100.0, bench=None):
    p = Prediction(source=source, ref_id=1, instrument_id=inst.id, created_at=created, horizon="1m", due_at=due,
                   start_price=start, expectation=exp or {}, benchmark_instrument_id=bench, status="offen")
    db.add(p)
    db.flush()
    return p


def test_idea_target_hit(db):
    inst, bars, created = _setup(db, _series(100, 130))
    p = _pred(db, inst, created, bars[-1].ts, exp={"direction": "long", "target_low": 110, "target_high": 115,
                                                   "stop_low": 90, "stop_high": 92})
    assert P.evaluate_prediction(db, p) is True
    assert p.status == "treffer" and p.outcome["hit"] == "ziel"
    assert p.outcome["return_pct"] == pytest.approx(30, abs=0.5)


def test_idea_stop_hit(db):
    inst, bars, created = _setup(db, _series(100, 80))
    p = _pred(db, inst, created, bars[-1].ts, exp={"direction": "long", "target_low": 110, "stop_high": 92})
    P.evaluate_prediction(db, p)
    assert p.status == "fehler" and p.outcome["hit"] == "stop"


def test_not_due_is_not_evaluated(db):
    inst, bars, created = _setup(db, _series(100, 130))
    p = _pred(db, inst, created, utcnow() + timedelta(days=3), exp={"direction": "long"})
    assert P.evaluate_prediction(db, p) is False and p.status == "offen"


def test_generic_source_numeric_direction(db):
    """F-NEWS: source="quelle", direction +1/-1, optionales Kursziel."""
    inst, bars, created = _setup(db, _series(100, 130))
    up = _pred(db, inst, created, bars[-1].ts, source="quelle", exp={"direction": 1, "target": None})
    down = _pred(db, inst, created, bars[-1].ts, source="quelle", exp={"direction": -1, "target": 200.0})
    res = P.evaluate_due(db, source="quelle")
    assert res["evaluated"] == 2
    assert up.status == "treffer"
    # Ziel 200 passt nicht zu "fällt" -> nur Richtung gewertet; Kurs stieg -> Fehler
    assert down.status == "fehler"
    assert down.outcome["direction"] == "down" and down.outcome["notes"]


def test_outperform_vs_benchmark(db):
    inst, bars, created = _setup(db, _series(100, 110))
    bench = make_instrument(db, "^GDAXI", asset_class="index", mic=None)
    make_bars(db, bench, closes=_series(100, 120), vol=0.001, seed=4)
    p = _pred(db, inst, created, bars[-1].ts, source="ranking", exp={"direction": "outperform"}, bench=bench.id)
    P.evaluate_prediction(db, p)
    assert p.status == "fehler"  # +10 % < +20 % Benchmark
    assert p.outcome["excess_pct"] == pytest.approx(-10, abs=0.5)


def test_missing_data_grace_then_neutral(db):
    inst = make_instrument(db, "NODATA.DE")
    now = utcnow()
    p1 = _pred(db, inst, now - timedelta(days=40), now - timedelta(days=2), exp={"direction": "long"})
    p2 = _pred(db, inst, now - timedelta(days=60), now - timedelta(days=15), exp={"direction": "long"})
    assert P.evaluate_prediction(db, p1) is False and p1.status == "offen"
    assert P.evaluate_prediction(db, p2) is True
    assert p2.status == "neutral" and p2.outcome["evaluable"] is False


def test_stats_filter_by_source_and_failures_visible(db):
    inst, bars, created = _setup(db, _series(100, 80))
    _pred(db, inst, created, bars[-1].ts, source="quelle", exp={"direction": 1, "source_key": "yt:kanal"})
    _pred(db, inst, created, bars[-1].ts, source="idea", exp={"direction": "long", "list_kind": "top10",
                                                             "target_low": 120, "stop_high": 90})
    P.evaluate_due(db)
    s_all = P.stats(db)
    assert s_all["totals"]["n"] == 2 and s_all["totals"]["fehler"] == 2
    assert len(s_all["recent_failures"]) == 2
    s_q = P.stats(db, source="quelle", group="source_key")
    assert s_q["totals"]["n"] == 1 and s_q["items"][0]["group"] == "yt:kanal"
    assert s_q["items"][0]["hit_rate"] == 0.0


def test_calibration_requires_samples(db):
    st = P.calibration_status(db, "top10", "1m")
    assert st["status"] != "kalibriert"
    assert st.get("probability") is None


def _idea(db):
    inst = make_instrument(db, "IMM.DE")
    idea = Idea(instrument_id=inst.id, list_kind="top10", horizon="1m", status="aktiv", current_version=1)
    idea.versions.append(IdeaVersion(version=1, price=100.0, data={"thesis": "t"}))
    db.add(idea)
    db.flush()
    return idea


def test_idea_versions_immutable(db):
    idea = _idea(db)
    db.commit()
    v = idea.versions[0]
    v.data = {"thesis": "geändert"}
    with pytest.raises(ImmutableHistoryError):
        db.flush()
    db.rollback()
    db.delete(idea.versions[0])
    with pytest.raises(ImmutableHistoryError):
        db.flush()
    db.rollback()


def test_prediction_only_evaluation_fields_mutable(db):
    inst = make_instrument(db, "IMP.DE")
    p = _pred(db, inst, utcnow(), utcnow() + timedelta(days=1), exp={"direction": "long"})
    db.commit()
    p.status = "neutral"
    p.outcome = {"x": 1}
    db.flush()  # erlaubt
    p.expectation = {"direction": "short"}
    with pytest.raises(ImmutableHistoryError):
        db.flush()
    db.rollback()
    p2 = db.get(Prediction, p.id)
    p2.start_price = 1.0
    with pytest.raises(ImmutableHistoryError):
        db.flush()
    db.rollback()
    db.delete(db.get(Prediction, p.id))
    with pytest.raises(ImmutableHistoryError):
        db.flush()
    db.rollback()
