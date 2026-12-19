"""Versionen (Champion/Challenger, Rollback), Reproduzierbarkeit und Paper-Trading-Regeln."""
from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest
from mi.models import Idea, IdeaVersion, ModelVersion
from mi.models_strategy import PaperOrder
from mi.strategy import paper, service
from mi.testing import make_instrument, make_owner, make_quote
from mi.util import utcnow


# --------------------------------------------------------------------------- Versionen & Läufe
def _setup(db, helpers):
    user = make_owner(db, "stratuser")
    a = make_instrument(db, "VA1.DE")
    days = helpers.add_bars(db, a, helpers.gbm(200, seed=21))
    cfg = helpers.base_config(universe={"instrument_ids": [a.id]}, start=days[40].date().isoformat(),
                              end=days[-1].date().isoformat(),
                              entry={"mode": "all", "conditions": [{"left": {"ind": "close"}, "op": ">",
                                                                     "right": {"ind": "sma", "params": {"n": 20}}}]},
                              exit={"mode": "any", "conditions": [{"left": {"ind": "close"}, "op": "<",
                                                                    "right": {"ind": "sma", "params": {"n": 20}}}]})
    return user, cfg


def _done_run(db, user, st, version_id):
    mv = db.get(ModelVersion, version_id)
    run = service.create_run(db, user_id=user.id, config=mv.params["config"], strategy_id=st.id,
                             model_version_id=mv.id)
    service.execute_run(db, run.id)
    assert run.status == "done", run.error
    return run


def test_runs_are_reproducible_and_immutable(db, helpers):
    user, cfg = _setup(db, helpers)
    r1 = service.create_run(db, user_id=user.id, config=cfg)
    service.execute_run(db, r1.id)
    r2 = service.create_run(db, user_id=user.id, config=cfg)
    service.execute_run(db, r2.id)
    assert r1.config_hash == r2.config_hash
    assert r2.result["reproduction"] == {"run_id": r1.id, "identical": True}
    before = dict(r1.result)
    service.execute_run(db, r1.id)  # erneuter Aufruf verändert abgeschlossene Läufe nicht
    assert r1.result == before
    assert "equity" not in r1.result


def test_failed_run_is_stored_visibly(db, helpers):
    user, cfg = _setup(db, helpers)
    run = service.create_run(db, user_id=user.id, config=cfg)
    run.config = {**run.config, "costs": None}  # erzwungener Fehler
    service.execute_run(db, run.id)
    assert run.status == "failed" and run.error


def test_promotion_requires_comparison_and_rollback_restores(db, helpers):
    user, cfg = _setup(db, helpers)
    st = service.create_strategy(db, user.id, "Trendfolge", cfg)
    v1 = st.latest_version_id
    with pytest.raises(service.ConflictError):
        service.promote(db, st, v1, user.id)  # ohne Backtest keine Freigabe
    _done_run(db, user, st, v1)
    service.promote(db, st, v1, user.id, "erste Freigabe")
    assert st.champion_version_id == v1

    cfg2 = {**cfg, "entry": {"mode": "all", "conditions": [{"left": {"ind": "close"}, "op": ">",
                                                             "right": {"ind": "sma", "params": {"n": 50}}}]}}
    st, mv2 = service.update_strategy(db, st, user.id, config=cfg2, note="SMA 50")
    assert mv2 is not None and mv2.status == "challenger"
    st2, none = service.update_strategy(db, st, user.id, config=cfg2)
    assert none is None  # gleiche Konfiguration → keine neue Version
    run2 = _done_run(db, user, st, mv2.id)
    mv2_promoted = service.promote(db, st, mv2.id, user.id, "besserer Sharpe?")
    comp = mv2_promoted.comparison
    assert comp["previous_champion_id"] == v1 and comp["candidate_run_id"] == run2.id
    assert comp["champion_run_id"] is not None and "diff" in comp
    assert db.get(ModelVersion, v1).status == "retired"
    assert st.config["entry"]["conditions"][0]["right"]["params"]["n"] == 50

    restored = service.rollback(db, st, user.id, "zurück")
    assert restored.id == v1 and st.champion_version_id == v1
    assert db.get(ModelVersion, mv2.id).status == "retired"
    assert st.config == db.get(ModelVersion, v1).params["config"]
    # Rollback ist umkehrbar: erneute Freigabe von v2 möglich (Vergleich vorhanden)
    service.promote(db, st, mv2.id, user.id, "doch v2")
    assert st.champion_version_id == mv2.id


def test_no_job_changes_strategies_automatically():
    import mi.strategy.jobs as sj
    from mi.jobs import REGISTRY

    names = [n for n in REGISTRY if n.startswith("strategy.")]
    assert sorted(names) == ["strategy.backtest", "strategy.paper_follow_ideas", "strategy.paper_process"]
    assert sj  # nur Backtest-Ausführung und Paper-Trading, keine Selbstoptimierung/Promotion


# --------------------------------------------------------------------------- Paper-Trading
def _account(db, cash=10_000):
    user = make_owner(db, "paperuser")
    pf = paper.create_account(db, user.id, "Muster", cash)
    return user, pf


def _fake_quote(monkeypatch, status, price=100.0, bid=None, ask=None):
    def q(db, inst):
        return {"price": price, "bid": bid, "ask": ask, "currency": inst.currency,
                "freshness": {"status": status, "label": status, "provider": "test", "license": "test",
                              "event_time": utcnow().isoformat() + "Z"}}
    monkeypatch.setattr(paper, "_quote", q)


def test_paper_market_buy_fill_with_spread_slippage_and_fees(db):
    _, pf = _account(db)
    inst = make_instrument(db, "PA.DE")
    make_quote(db, inst, 100.0)  # Demo-Kurs (synthetisch, gekennzeichnet)
    o = paper.submit_order(db, pf.id, inst.id, "buy", 10)
    assert o["status"] == "ausgefuehrt"
    fill = Decimal(o["fill_price"])
    assert fill == (Decimal(100) * (1 + Decimal(10) / Decimal(20_000)) * (1 + Decimal(5) / Decimal(10_000))).quantize(
        Decimal("0.00000001"))
    assert Decimal(o["fees"]) == (Decimal(1) + Decimal(5) / Decimal(10_000) * fill * 10).quantize(Decimal("0.01"))
    st = paper.state(db, pf.id)
    assert st["positions"][inst.id]["quantity"] == 10
    assert st["cash"] == Decimal(10_000) - fill * 10 - Decimal(o["fees"])


def test_paper_rejections(db, monkeypatch):
    _, pf = _account(db, cash=1_000)
    inst = make_instrument(db, "PB.DE")
    # kein Kurs
    assert paper.submit_order(db, pf.id, inst.id, "buy", 1)["status"] == "abgelehnt"
    make_quote(db, inst, 100.0)
    # zu wenig Cash
    o = paper.submit_order(db, pf.id, inst.id, "buy", 50)
    assert o["status"] == "abgelehnt" and "Cash" in o["reason"]
    # Lotgröße
    lot = make_instrument(db, "LOT.DE", lot_size=10)
    make_quote(db, lot, 5.0)
    o = paper.submit_order(db, pf.id, lot.id, "buy", 15)
    assert o["status"] == "abgelehnt" and "Lotgröße" in o["reason"]
    # Bruchstücke bei Aktien
    assert paper.submit_order(db, pf.id, inst.id, "buy", "0.5")["status"] == "abgelehnt"
    # Verkauf ohne Bestand
    o = paper.submit_order(db, pf.id, inst.id, "sell", 1)
    assert o["status"] == "abgelehnt" and "Bestand" in o["reason"]
    # Index nicht handelbar
    idx = make_instrument(db, "^IDX", asset_class="index")
    make_quote(db, idx, 1000.0)
    assert paper.submit_order(db, pf.id, idx.id, "buy", 1)["status"] == "abgelehnt"
    # Eingabefehler
    with pytest.raises(paper.PaperError):
        paper.submit_order(db, pf.id, inst.id, "buy", -1)
    with pytest.raises(paper.PaperError):
        paper.submit_order(db, pf.id, inst.id, "buy", 1, "limit", None)
    # veralteter Kurs
    _fake_quote(monkeypatch, "veraltet")
    o = paper.submit_order(db, pf.id, inst.id, "buy", 1)
    assert o["status"] == "abgelehnt" and "veraltet" in o["reason"]
    _fake_quote(monkeypatch, "keine_quelle")
    assert paper.submit_order(db, pf.id, inst.id, "buy", 1)["status"] == "abgelehnt"


def test_paper_market_closed_waits_then_fills_with_fresh_quote(db, monkeypatch):
    _, pf = _account(db)
    inst = make_instrument(db, "PC.DE")
    make_quote(db, inst, 100.0, event_time=utcnow() - timedelta(hours=10))
    _fake_quote(monkeypatch, "schluss")
    o = paper.submit_order(db, pf.id, inst.id, "buy", 5)
    assert o["status"] == "wartend"
    # Ohne neuen Kurs (event_time vor Ordererteilung) keine Ausführung, auch wenn Status ausführbar wäre
    _fake_quote(monkeypatch, "live", price=101.0)
    paper.process_open_orders(db)
    assert db.get(PaperOrder, o["id"]).status == "wartend"
    make_quote(db, inst, 102.0, event_time=utcnow() + timedelta(seconds=1))
    _fake_quote(monkeypatch, "live", price=102.0, bid=101.9, ask=102.1)
    stats = paper.process_open_orders(db)
    order = db.get(PaperOrder, o["id"])
    assert stats["filled"] == 1 and order.status == "ausgefuehrt"
    assert order.fill_price == (Decimal("102.1") * (1 + Decimal(5) / Decimal(10_000))).quantize(Decimal("0.00000001"))


def test_paper_limit_order_and_idempotency(db):
    _, pf = _account(db)
    inst = make_instrument(db, "PD.DE")
    make_quote(db, inst, 100.0)
    o = paper.submit_order(db, pf.id, inst.id, "buy", 1, "limit", 90, idem_key="k1")
    assert o["status"] == "offen"
    again = paper.submit_order(db, pf.id, inst.id, "buy", 1, "limit", 90, idem_key="k1")
    assert again["id"] == o["id"]
    assert paper.cancel_order(db, o["id"])["status"] == "storniert"
    with pytest.raises(paper.PaperError):
        paper.cancel_order(db, o["id"])


def test_position_size_acceptance_example():
    # Pflichtenheft Kap. 10: Kapital 5.000, Risiko 1 %, Einstieg 100, Stop 95 → 10 Stück
    assert paper.position_size_local(5_000, 0.01, 100, 95) == 10
    assert paper._size(5_000, 0.01, 100, 95, None, 1.0) == 10
    assert paper.position_size_local(5_000, 0.01, 100, 101) == 0  # Stop über Einstieg


def test_follow_ideas_buys_active_ideas_and_exits_withdrawn(db):
    user = make_owner(db, "ideas")
    pf = paper.create_account(db, user.id, "Ideen", 100_000, follow_ideas=True)
    inst = make_instrument(db, "IDEA.DE")
    make_quote(db, inst, 100.0)
    idea = Idea(instrument_id=inst.id, list_kind="top10", horizon="mittel", status="aktiv", current_version=1)
    db.add(idea)
    db.flush()
    db.add(IdeaVersion(idea_id=idea.id, version=1, price=100.0,
                       data={"stop_range": [94, 96], "target_range": [115, 120]}))
    db.flush()
    res = paper.follow_ideas(db)
    st = paper.state(db, pf.id)
    assert inst.id in st["positions"], res
    qty = st["positions"][inst.id]["quantity"]
    assert qty == 200  # 1 % von 100.000 / (100 − 95)
    paper.follow_ideas(db)  # idempotent – kein zweiter Kauf
    assert paper.state(db, pf.id)["positions"][inst.id]["quantity"] == qty
    idea.status = "zurueckgezogen"
    db.flush()
    paper.follow_ideas(db)
    assert inst.id not in paper.state(db, pf.id)["positions"]
