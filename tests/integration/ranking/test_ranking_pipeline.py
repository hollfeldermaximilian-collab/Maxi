"""Scores -> Ranglisten -> Ideen -> Prognosearchiv (Kap. 09/10/16), mit DB und ersetzten Faktor-Lieferanten."""
from __future__ import annotations

from datetime import timedelta

import pytest
from mi.models import Idea, IdeaVersion, Prediction, Ranking, StreamEvent, utcnow
from mi.models_ranking import IdeaStatusEvent
from mi.scoring import engine, ideas, predictions, rankings
from mi.scoring.read import latest_ranking
from sqlalchemy import func, select

GOOD = [90, 85, 80, 78, 76, 74, 72, 71, 70.5, 70.2, 70.1, 95]


@pytest.fixture()
def universe(db, rh, monkeypatch):
    rh.isolate_optional(monkeypatch)
    insts, table = rh.seed_universe(db, GOOD)
    rh.install_factors(monkeypatch, table)
    engine.compute_all(db)
    return insts, table


def _order(rk: Ranking) -> list[tuple[int, float]]:
    return [(e.instrument_id, round(e.rank_score, 6)) for e in rk.entries]


def test_top10_ranking_and_determinism(db, universe):
    insts, _ = universe
    res = rankings.build(db, ["top10"])
    rk1 = db.get(Ranking, res["lists"]["top10"]["ranking_id"])
    assert len(rk1.entries) == 10
    assert rk1.entries[0].instrument_id == insts[-1].id  # 95
    assert [e.rank for e in rk1.entries] == list(range(1, 11))
    assert rk1.model_version == "s1"
    # unverändert -> keine neue Zeile
    res2 = rankings.build(db, ["top10"])
    assert res2["lists"]["top10"]["unchanged"] is True
    # erzwungen: gleiche Eingaben + gleiche Version -> gleiche Rangliste
    res3 = rankings.build(db, ["top10"], force=True)
    rk3 = db.get(Ranking, res3["lists"]["top10"]["ranking_id"])
    assert rk3.id != rk1.id and _order(rk3) == _order(rk1)
    assert all(e.prev_rank == e.rank for e in rk3.entries)
    assert rk3.entries[0].reasons[0] == "Rangänderung: unverändert"
    assert db.scalar(select(func.count()).select_from(StreamEvent).where(StreamEvent.channel == "rankings")) >= 1


def test_fewer_than_ten_and_rank_changes(db, rh, monkeypatch, universe):
    insts, table = universe
    first = rankings.build(db, ["top10"])
    before = {e.instrument_id for e in db.get(Ranking, first["lists"]["top10"]["ranking_id"]).entries}
    # Marktschwäche simulieren: alle bis auf drei fallen unter 70
    for inst in insts[3:]:
        table[inst.id] = rh.all_factors(60)
    table[insts[2].id] = rh.all_factors(99)
    engine.compute_all(db)
    res = rankings.build(db, ["top10"])
    rk = db.get(Ranking, res["lists"]["top10"]["ranking_id"])
    assert [e.instrument_id for e in rk.entries] == [insts[2].id, insts[0].id, insts[1].id]
    assert any("keine erzwungenen Einträge" in n for n in rk.market_context["notes"])
    assert rk.entries[0].reasons[0].startswith("Rangänderung: ↑")
    assert set(rk.market_context["dropped"]) == before - {e.instrument_id for e in rk.entries}


def test_lock_on_critical_staleness(db, rh, monkeypatch):
    rh.isolate_optional(monkeypatch)
    fresh, t1 = rh.seed_universe(db, [90, 85])
    stale = [rh.seed_instrument(db, f"S{i}.DE", seed=50 + i, fresh=False) for i in range(3)]
    table = {**t1, **{s.id: rh.all_factors(95) for s in stale}}
    rh.install_factors(monkeypatch, table)
    engine.compute_all(db)
    res = rankings.build(db, ["top10"], publish=True)
    assert res["locked"] is True and "Datenveraltung" in res["lock_reason"]
    rk = db.get(Ranking, res["lists"]["top10"]["ranking_id"])
    assert rk.locked and rk.entries == []
    out = latest_ranking(db, "top10")
    assert out["locked"] is True and out["last_valid"] is None
    assert db.scalar(select(func.count()).select_from(Idea)) == 0
    assert db.scalar(select(func.count()).select_from(Prediction)) == 0


def test_publish_creates_ideas_versions_and_predictions(db, universe):
    insts, _ = universe
    res = rankings.build(db, ["top10"], publish=True)
    stats = res["lists"]["_ideas"]
    assert stats["neu"] >= 1
    rk = db.get(Ranking, res["lists"]["top10"]["ranking_id"])
    # Ranglistenpositionen archiviert (einmal je Tag)
    n_rank = db.scalar(select(func.count()).select_from(Prediction).where(Prediction.source == "ranking"))
    assert n_rank == len(rk.entries)
    rankings.build(db, ["top10"], force=True, publish=True)
    assert db.scalar(select(func.count()).select_from(Prediction).where(Prediction.source == "ranking")) == n_rank

    idea = db.scalar(select(Idea).where(Idea.status == "aktiv").order_by(Idea.id))
    d = ideas.idea_to_dict(idea, with_versions=True)
    cur = d["current"]
    for key in ("price", "thesis", "entry_zone", "target_range", "stop_range", "horizon", "crv", "drivers_pos",
                "drivers_neg", "sources", "invalidation", "scenarios", "freshness", "reference_position"):
        assert key in cur, key
    assert [sc["name"] for sc in cur["scenarios"]] == ["bull", "base", "bear"]
    assert all(sc["assumptions"] and sc["return_low"] < sc["return_high"] for sc in cur["scenarios"])
    assert cur["probability"]["status"] == "nicht_kalibriert" and cur["probability"].get("probability") is None
    assert cur["stop_range"]["high"] < cur["entry_zone"]["low"] < cur["target_range"]["low"]
    assert cur["crv"] >= 1.5
    assert "keine Anlageberatung" in cur["disclaimer"]
    # Ideen-Prognose archiviert
    p = db.scalar(select(Prediction).where(Prediction.source == "idea", Prediction.ref_id == idea.id))
    assert p is not None and p.expectation["target_low"] == cur["target_range"]["low"]
    # Eintrag verweist auf Idee
    assert any(e.idea_id == idea.id for e in rk.entries)


def test_material_change_creates_new_version_only_then(db, rh, monkeypatch, universe):
    insts, table = universe
    rankings.build(db, ["top10"], publish=True)
    idea = db.scalar(select(Idea).where(Idea.status == "aktiv").order_by(Idea.id))
    n_versions = len(idea.versions)
    rankings.build(db, ["top10"], force=True, publish=True)  # nichts geändert
    db.refresh(idea)
    assert len(idea.versions) == n_versions
    # Score deutlich geändert -> neue Version, alte bleibt unverändert erhalten
    old_data = dict(idea.versions[-1].data)
    table[idea.instrument_id] = rh.all_factors(min(100.0, (idea.versions[-1].data["score"]["total"] or 70) + 4))
    engine.compute_all(db, [idea.instrument_id])
    rankings.build(db, ["top10"], force=True, publish=True)
    db.refresh(idea)
    assert len(idea.versions) == n_versions + 1
    assert idea.versions[0].data == old_data
    assert db.scalar(select(func.count()).select_from(Prediction).where(
        Prediction.source == "idea", Prediction.ref_id == idea.id)) == 2


def test_lifecycle_expiry_and_score_drop(db, rh, monkeypatch, universe):
    insts, table = universe
    rankings.build(db, ["top10"], publish=True)
    active = db.scalars(select(Idea).where(Idea.status == "aktiv").order_by(Idea.id)).all()
    assert len(active) >= 2
    a, b = active[0], active[1]
    # a: Score bricht ein -> zurückgezogen
    table[a.instrument_id] = rh.all_factors(40)
    engine.compute_all(db, [a.instrument_id])
    # b: Horizont überschritten -> abgelaufen
    res = ideas.update_lifecycle(db, now=utcnow() + timedelta(days=40))
    db.refresh(a)
    db.refresh(b)
    assert b.status == "abgelaufen"
    assert a.status in ("zurueckgezogen", "abgelaufen")
    assert res["abgelaufen"] >= 1
    evs = db.scalars(select(IdeaStatusEvent).where(IdeaStatusEvent.idea_id == b.id)).all()
    assert [e.to_status for e in evs][-1] == "abgelaufen"
    with pytest.raises(ValueError):
        ideas.set_status(db, b, "aktiv", "Reaktivierung")


def test_risk_check_blocks_publication(db, rh, monkeypatch):
    rh.isolate_optional(monkeypatch, risk_issues=[{"severity": "block", "message": "Klumpenrisiko > 25 %"}])
    insts, table = rh.seed_universe(db, GOOD)
    rh.install_factors(monkeypatch, table)
    engine.compute_all(db)
    try:
        import mi.risk.checks  # noqa: F401
    except ImportError:
        pytest.skip("mi.risk.checks (F-PORTFOLIO) noch nicht vorhanden")
    rankings.build(db, ["top10"], publish=True)
    ideas_all = db.scalars(select(Idea)).all()
    assert ideas_all and all(i.status == "in_pruefung" for i in ideas_all)
    assert db.scalar(select(func.count()).select_from(Prediction).where(Prediction.source == "idea")) == 0


def test_evaluate_due_end_to_end(db, universe):
    rankings.build(db, ["top10"], publish=True)
    n = db.scalar(select(func.count()).select_from(Prediction))
    assert n > 0
    # Noch nicht fällig -> nichts ausgewertet
    assert predictions.evaluate_due(db)["evaluated"] == 0
    # Fälligkeit simulieren: ohne Kurse nach Erstellung bleibt die Auswertung in der Wartefrist
    res = predictions.evaluate_due(db, now=utcnow() + timedelta(days=45))
    assert res["evaluated"] + res["waiting_for_data"] > 0


def test_versions_immutable_in_pipeline(db, universe):
    rankings.build(db, ["top10"], publish=True)
    db.commit()
    v = db.scalar(select(IdeaVersion).order_by(IdeaVersion.id))
    v.price = 1.0
    from mi.models_ranking import ImmutableHistoryError
    with pytest.raises(ImmutableHistoryError):
        db.commit()
    db.rollback()


def test_demo_mode_ranks_only_demo_instruments(db, rh, monkeypatch):
    """Im Demo-Modus zählen nur Demo-Instrumente (echte Abrufe pausieren); sonst nie Demo-Instrumente."""
    rh.isolate_optional(monkeypatch)
    insts, table = rh.seed_universe(db, [90, 85, 80])
    rh.install_factors(monkeypatch, table)
    engine.compute_all(db)
    insts[0].meta = {**(insts[0].meta or {}), "demo": True}
    db.flush()
    version = rankings.ensure_version(db).version

    def ids() -> set[int]:
        return {c.instrument_id for c in rankings.load_candidates(db, version)[0]}

    assert ids() == {insts[1].id, insts[2].id}
    monkeypatch.setattr(rankings, "demo_mode", lambda: True)
    assert ids() == {insts[0].id}
