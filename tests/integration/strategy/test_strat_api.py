"""API-Integration: Strategien, Backtests (synchron und als Job), Champion/Rollback, Paper-Trading, Screener."""
from __future__ import annotations

from mi.testing import make_instrument, make_quote


def _seed(db, helpers, n=220):
    a = make_instrument(db, "API1.DE", memberships=["DAX"])
    b = make_instrument(db, "API2.DE", memberships=["DAX"])
    days = helpers.add_bars(db, a, helpers.gbm(n, seed=31))
    helpers.add_bars(db, b, helpers.gbm(n, seed=32))
    make_quote(db, a, 100.0)
    make_quote(db, b, 50.0)
    db.commit()
    cfg = helpers.base_config(universe={"instrument_ids": [a.id, b.id]}, start=days[60].date().isoformat(),
                              end=days[-1].date().isoformat(), rebalance="weekly", max_positions=2,
                              entry={"mode": "all", "conditions": [{"left": {"ind": "close"}, "op": ">",
                                                                     "right": {"ind": "sma", "params": {"n": 20}}}]},
                              exit={"mode": "any", "conditions": [{"left": {"ind": "close"}, "op": "<",
                                                                    "right": {"ind": "sma", "params": {"n": 20}}}]})
    return a, b, cfg


def test_requires_login(anon):
    assert anon.get("/v1/strategies").status_code == 401
    assert anon.post("/v1/backtests", json={}).status_code in (401, 403)
    # Screener ist öffentlich, ohne Score-/Ranking-Felder und ohne KI
    fields = anon.get("/v1/screener/fields").json()
    assert all(f["source"] != "score" for f in fields["fields"]) and fields["ai_available"] is False
    assert anon.get("/v1/screener/saved").status_code == 401


def test_strategy_backtest_promote_rollback_flow(client, db, helpers):
    a, b, cfg = _seed(db, helpers)
    bad = client.post("/v1/strategies", json={"name": "x", "config": {"universe": {}, "entry": {"conditions": [
        {"left": {"ind": "nope"}, "op": ">", "right": {"value": 1}}]}}})
    assert bad.status_code == 422
    assert bad.json()["error"]["code"] == "validierung"
    assert bad.json()["error"]["details"]["problems"]

    r = client.post("/v1/strategies", json={"name": "Trend", "config": cfg})
    assert r.status_code == 201, r.text
    st = r.json()
    sid, v1 = st["id"], st["latest_version_id"]
    assert st["versions"][0]["status"] == "challenger"

    r = client.post("/v1/backtests", json={"strategy_id": sid})
    assert r.status_code == 201, r.text
    run = r.json()
    assert run["status"] == "done" and run["model_version_id"] == v1
    assert "Backtest" in run["disclaimer"]
    assert run["result"]["series"]["equity"]
    for t in run["result"]["trades"]:
        assert t["signal_date"] is None or t["signal_date"] < t["date"]

    assert client.post(f"/v1/strategies/{sid}/promote", json={"version_id": v1}).status_code == 422  # ohne confirm
    r = client.post(f"/v1/strategies/{sid}/promote", json={"version_id": v1, "confirm": True, "note": "ok"})
    assert r.status_code == 200, r.text
    assert r.json()["champion_version_id"] == v1

    cfg2 = {**cfg, "max_positions": 1}
    r = client.patch(f"/v1/strategies/{sid}", json={"config": cfg2, "note": "nur 1 Position"})
    v2 = r.json()["new_version_id"]
    assert v2 and v2 != v1
    # Promotion ohne Lauf der neuen Version → Konflikt
    assert client.post(f"/v1/strategies/{sid}/promote", json={"version_id": v2, "confirm": True}).status_code == 409
    assert client.post("/v1/backtests", json={"strategy_id": sid, "version_id": v2}).status_code == 201
    r = client.post(f"/v1/strategies/{sid}/promote", json={"version_id": v2, "confirm": True})
    assert r.status_code == 200
    comp = r.json()["promoted"]["comparison"]
    assert comp["previous_champion_id"] == v1 and comp["metrics_champion"]

    r = client.post(f"/v1/strategies/{sid}/rollback", json={"confirm": True, "note": "zurück"})
    assert r.status_code == 200 and r.json()["champion_version_id"] == v1
    assert r.json()["config"]["max_positions"] == cfg["max_positions"]

    lst = client.get("/v1/backtests", params={"strategy_id": sid}).json()
    assert lst["total"] == 2 and all("result" not in it for it in lst["items"])
    assert client.get("/v1/strategies").json()["total"] == 1
    meta = client.get("/v1/strategies/meta").json()
    assert any(i["key"] == "rsi" for i in meta["indicators"])


def test_async_backtest_via_job(client, db, helpers):
    import mi.strategy.jobs  # noqa: F401  (registriert Jobs)
    from mi.db import session_scope
    from mi.jobs import REGISTRY

    _, _, cfg = _seed(db, helpers)
    r = client.post("/v1/backtests", json={"config": cfg, "force_async": True})
    assert r.status_code == 202, r.text
    body = r.json()
    assert body["job_id"] and body["run_id"]
    assert client.get(f"/v1/backtests/{body['run_id']}").json()["status"] == "queued"

    class Ctx:
        job_id, attempt, name = body["job_id"], 1, "strategy.backtest"

        def heartbeat(self):
            pass

        def log(self, msg, **f):
            pass

    with session_scope() as s:
        ctx = Ctx()
        ctx.db = s
        out = REGISTRY["strategy.backtest"].fn(ctx, {"run_id": body["run_id"]})
    assert out["status"] == "done"
    assert client.get(f"/v1/backtests/{body['run_id']}").json()["status"] == "done"


def test_validation_run_has_walk_forward(client, db, helpers):
    _, _, cfg = _seed(db, helpers, n=400)
    cfg["grid"] = {"entry.conditions.0.right.params.n": [10, 20, 50]}
    r = client.post("/v1/backtests", json={"config": cfg, "kind": "validierung"})
    assert r.status_code == 201, r.text
    res = r.json()["result"]
    assert res["validation"]["walk_forward"]["folds"]
    assert len(res["validation"]["sensitivity"]["rows"]) == 3
    assert r.json()["variants_tested"] == 3


def test_paper_trading_api(client, db, helpers):
    a, b, _ = _seed(db, helpers)
    r = client.post("/v1/paper/portfolios", json={"name": "Muster", "starting_cash": 5000})
    assert r.status_code == 201, r.text
    pid = r.json()["id"]
    r = client.post("/v1/paper/orders", json={"portfolio_id": pid, "ticker": "API1.DE", "side": "buy", "quantity": "10"})
    assert r.status_code == 201 and r.json()["status"] == "ausgefuehrt", r.text
    r = client.post("/v1/paper/orders", json={"portfolio_id": pid, "instrument_id": b.id, "side": "buy",
                                               "quantity": 1000})
    assert r.json()["status"] == "abgelehnt" and "Cash" in r.json()["reason"]
    r = client.post("/v1/paper/orders", json={"portfolio_id": pid, "instrument_id": b.id, "side": "buy",
                                               "quantity": 1, "order_type": "limit", "limit_price": "1"})
    oid = r.json()["id"]
    assert r.json()["status"] == "offen"
    assert client.post(f"/v1/paper/orders/{oid}/cancel").json()["status"] == "storniert"
    acc = client.get(f"/v1/paper/portfolios/{pid}").json()
    assert acc["positions"][0]["ticker"] == "API1.DE" and acc["positions"][0]["quantity"] == "10"
    assert "keine echten Orders" in acc["disclaimer"]
    orders = client.get("/v1/paper/orders", params={"portfolio_id": pid}).json()
    assert orders["total"] == 3
    r = client.patch(f"/v1/paper/portfolios/{pid}", json={"follow_ideas": True, "config": {"risk_fraction": 0.02}})
    assert r.status_code == 200 and r.json()["follow_ideas"] is True
    assert client.patch(f"/v1/paper/portfolios/{pid}", json={"config": {"hebel": 10}}).status_code == 422
    assert client.get("/v1/paper/portfolios/999999").status_code == 404


def test_screener_api(client, db, helpers):
    _seed(db, helpers)
    f = client.get("/v1/screener/fields").json()
    assert any(x["key"] == "pe" for x in f["fields"])
    p = client.post("/v1/screener/parse", json={"query": "DAX-Werte mit RSI unter 30"}).json()
    assert p["confirm_required"] and p["definition"]["universe"]["membership"] == "DAX"
    bad = client.post("/v1/screener/parse", json={"query": "Foo-Quote unter 3"}).json()
    assert not bad["valid"] and bad["unrecognized"]

    r = client.post("/v1/screener/run", json={"definition": {"universe": {"membership": "DAX"},
                                                             "filters": [{"field": "price", "op": ">", "value": 60}]}})
    assert r.status_code == 200, r.text
    assert [i["ticker"] for i in r.json()["items"]] == ["API1.DE"]
    r = client.post("/v1/screener/run", json={"definition": {"filters": [{"field": "x; drop", "op": ">", "value": 1}]}})
    assert r.status_code == 422 and r.json()["error"]["details"]["problems"]
    r = client.post("/v1/screener/run?limit=1", json={"definition": {"universe": {"membership": "DAX"}}})
    assert len(r.json()["items"]) == 1 and r.json()["next_cursor"]

    s = client.post("/v1/screener/saved", json={"name": "Teuer", "definition": {
        "filters": [{"field": "price", "op": ">", "value": 60}]}, "nl_query": "Kurs über 60"})
    assert s.status_code == 201
    sid = s.json()["id"]
    assert client.get("/v1/screener/saved").json()["total"] == 1
    assert client.patch(f"/v1/screener/saved/{sid}", json={"name": "Teuer 2"}).json()["name"] == "Teuer 2"
    e = client.get("/v1/screener/export", params={"saved_id": sid})
    assert e.status_code == 200 and e.headers["content-type"].startswith("text/csv")
    assert "API1.DE" in e.content.decode("utf-8-sig")
    assert client.delete(f"/v1/screener/saved/{sid}").status_code == 204
