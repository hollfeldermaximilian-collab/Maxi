"""Portfolio- und Risiko-API: Referenzportfolio centgenau, Import, Steuer, Risiko, Eigentum."""
from datetime import datetime, timedelta

import numpy as np

from mi.db import session_scope
from mi.models import Portfolio, utcnow
from mi.testing import make_bars, make_instrument, make_owner, make_quote


def _seed():
    end = utcnow().replace(hour=0, minute=0, second=0, microsecond=0)
    with session_scope() as s:
        a = make_instrument(s, "REFA.DE", isin="DE000REFA001", sector="Technologie")
        b = make_instrument(s, "REFB", mic=None, currency="USD", sector="Energie", isin="US000REFB001")
        fx = make_instrument(s, "USDEUR", asset_class="fx", mic=None, sector=None, currency="EUR")
        etf = make_instrument(s, "IDX.DE", asset_class="etf", sector=None, fund_type="aktienfonds")
        rng = np.random.default_rng(3)
        for inst, p0 in ((a, 150.0), (b, 100.0), (etf, 80.0)):
            make_bars(s, inst, closes=list(p0 * np.exp(np.cumsum(rng.normal(0.0003, 0.01, 400)))), end=end)
        make_bars(s, fx, closes=[0.9] * 400, end=end)
        make_quote(s, a, 180.0, 178.0)
        make_quote(s, b, 55.0, 54.0)
        make_quote(s, fx, 0.9, 0.9)
        make_quote(s, etf, 90.0, 90.0)
        return {"a": a.id, "b": b.id, "fx": fx.id, "etf": etf.id}


def _post_tx(client, pid, **body):
    r = client.post("/v1/portfolio/transactions", json={"portfolio_id": pid, **body})
    assert r.status_code == 201, r.text
    return r.json()


def _reference(client, ids) -> int:
    pid = client.post("/v1/portfolio", json={"name": "Referenz", "benchmark_instrument_id": ids["etf"]}).json()["id"]
    _post_tx(client, pid, kind="deposit", executed_at="2024-01-02T09:00:00", amount="10000")
    _post_tx(client, pid, kind="buy", executed_at="2024-01-03T10:00:00", instrument_id=ids["a"], quantity="10",
             price="150", fees="4.90")
    _post_tx(client, pid, kind="buy", executed_at="2024-01-03T15:30:00Z", instrument_id=ids["b"], quantity="20",
             price="100", fees="5", currency="USD", fx_rate="0.9")
    _post_tx(client, pid, kind="dividend", executed_at="2024-03-15T00:00:00", instrument_id=ids["a"], amount="25",
             taxes="6.59")
    _post_tx(client, pid, kind="dividend", executed_at="2024-05-10T00:00:00", instrument_id=ids["b"], amount="10",
             currency="USD", fx_rate="0.92")
    _post_tx(client, pid, kind="split", executed_at="2024-06-03T00:00:00", instrument_id=ids["b"], split_ratio="2")
    _post_tx(client, pid, kind="buy", executed_at="2024-07-01T10:00:00", instrument_id=ids["a"], quantity="10",
             price="160", fees="4.90")
    _post_tx(client, pid, kind="sell", executed_at="2024-09-02T10:00:00", instrument_id=ids["a"], quantity="15",
             price="170", fees="4.90")
    _post_tx(client, pid, kind="sell", executed_at="2024-10-01T16:00:00", instrument_id=ids["b"], quantity="10",
             price="60", fees="5", currency="USD", fx_rate="0.95")
    return pid


def test_requires_login(anon):
    assert anon.get("/v1/portfolio").status_code == 401
    assert anon.post("/v1/risk/montecarlo", json={}).status_code in (401, 403)


def test_reference_portfolio_via_api_to_the_cent(client):
    ids = _seed()
    pid = _reference(client, ids)
    r = client.get(f"/v1/portfolio/{pid}")
    assert r.status_code == 200
    d = r.json()
    s = d["summary"]
    assert s["cash"] == "8222.91"
    assert s["invested"] == "10000.00"
    assert s["securities_value"] == "2385.00"  # 5 × 180 + 30 × 55 × 0,90
    assert s["value"] == "10607.91"
    assert s["realized"] == "351.50"
    assert s["unrealized"] == "228.80"
    assert s["dividends"] == "34.20"
    assert s["fees"] == "24.70" and s["taxes"] == "6.59"
    assert s["total_gain"] == "607.91"
    assert s["complete"] is True
    hold = {h["ticker"]: h for h in d["holdings"]}
    assert hold["REFA.DE"]["quantity"] == "5" and hold["REFA.DE"]["avg_cost"] == "160.49"
    assert hold["REFB"]["quantity"] == "30" and hold["REFB"]["cost_basis"] == "1353.75"
    assert hold["REFB"]["market_value"] == "1485.00"
    # Transaktionsliste mit Filtern und Paginierung
    lst = client.get("/v1/portfolio/transactions", params={"portfolio_id": pid, "kind": "buy"}).json()
    assert lst["total"] == 3 and all(t["kind"] == "buy" for t in lst["items"])
    page = client.get("/v1/portfolio/transactions", params={"portfolio_id": pid, "limit": 4}).json()
    assert len(page["items"]) == 4 and page["next_cursor"]
    rng = client.get("/v1/portfolio/transactions",
                     params={"portfolio_id": pid, "from": "2024-09-01", "to": "2024-12-31"}).json()
    assert rng["total"] == 2
    # Allokation, Performance, Insights
    al = client.get(f"/v1/portfolio/{pid}/allocations").json()
    cur = {g["label"]: g["value"] for g in al["currency"]}
    assert cur == {"EUR": "9122.91", "USD": "1485.00"}  # Kasse zählt zur Basiswährung
    perf = client.get(f"/v1/portfolio/{pid}/performance", params={"range": "max"}).json()
    assert perf["series"] and perf["benchmark"]["series"]
    assert client.get(f"/v1/portfolio/{pid}/insights").status_code == 200
    # Instrument-Slot
    pos = client.get(f"/v1/portfolio/instrument/{ids['a']}").json()
    assert pos["items"][0]["holding"]["quantity"] == "5"


def test_transaction_validation_duplicates_update_delete(client):
    ids = _seed()
    pid = client.post("/v1/portfolio", json={"name": "V"}).json()["id"]
    bad = client.post("/v1/portfolio/transactions", json={"portfolio_id": pid, "kind": "buy",
                                                         "executed_at": "2024-01-03T10:00:00",
                                                         "instrument_id": ids["a"], "quantity": "0", "price": "1"})
    assert bad.status_code == 422
    assert client.post("/v1/portfolio/transactions", json={"portfolio_id": pid, "kind": "kaufen",
                                                          "executed_at": "2024-01-03T10:00:00"}).status_code == 422
    future = (utcnow() + timedelta(days=3)).isoformat()
    assert client.post("/v1/portfolio/transactions", json={"portfolio_id": pid, "kind": "deposit", "amount": "1",
                                                          "executed_at": future}).status_code == 422
    # Devisenkurs aus gespeicherter Historie, wenn nicht angegeben
    t = _post_tx(client, pid, kind="buy", executed_at=(utcnow() - timedelta(days=5)).isoformat(),
                 instrument_id=ids["b"], quantity="1", price="50")
    assert t["currency"] == "USD" and t["fx_rate"] == "0.90" and t["source"] == "manuell"
    body = {"portfolio_id": pid, "kind": "buy", "executed_at": "2024-01-03T10:00:00", "instrument_id": ids["a"],
            "quantity": "1", "price": "100"}
    first = client.post("/v1/portfolio/transactions", json=body)
    assert first.status_code == 201
    dup = client.post("/v1/portfolio/transactions", json=body)
    assert dup.status_code == 409 and dup.json()["error"]["code"] == "duplikat"
    assert client.post("/v1/portfolio/transactions", json={**body, "allow_duplicate": True}).status_code == 201
    tid = first.json()["id"]
    upd = client.put(f"/v1/portfolio/transactions/{tid}", json={**body, "price": "101.5"})
    assert upd.status_code == 200 and upd.json()["price"] == "101.50"
    assert client.delete(f"/v1/portfolio/transactions/{tid}").status_code == 204
    assert client.delete(f"/v1/portfolio/transactions/{tid}").status_code == 404


def test_csv_import_idempotent_and_rollback(client):
    _seed()
    pid = client.post("/v1/portfolio", json={"name": "CSV"}).json()["id"]
    csv_bytes = ("Datum;Typ;ISIN;Stück;Kurs;Gebühren;Betrag\n"
                 "02.01.2024;Einzahlung;;;;;2.000,00\n"
                 "03.01.2024;Kauf;DE000REFA001;10;150,00;4,90;\n").encode("cp1252")
    pv = client.post(f"/v1/portfolio/{pid}/import/preview", files={"file": ("depot.csv", csv_bytes, "text/csv")})
    assert pv.status_code == 200, pv.text
    p = pv.json()
    assert p["decimal"] == "," and p["delimiter"] == ";" and p["counts"]["valid"] == 2
    assert p["mapping"]["quantity"] == "Stück"
    cm = client.post(f"/v1/portfolio/import/{p['batch_id']}/commit", json={})
    assert cm.status_code == 200 and cm.json()["imported"] == 2
    assert client.post(f"/v1/portfolio/import/{p['batch_id']}/commit", json={}).json()["imported"] == 2
    pv2 = client.post(f"/v1/portfolio/{pid}/import/preview", files={"file": ("depot.csv", csv_bytes, "text/csv")}).json()
    assert pv2["already_imported"] and pv2["counts"]["duplicates"] == 2
    assert client.post(f"/v1/portfolio/import/{pv2['batch_id']}/commit", json={}).json()["imported"] == 0
    assert client.get("/v1/portfolio/transactions", params={"portfolio_id": pid}).json()["total"] == 2
    rb = client.post(f"/v1/portfolio/import/{p['batch_id']}/rollback")
    assert rb.status_code == 200 and rb.json()["removed"] == 2
    assert client.get("/v1/portfolio/transactions", params={"portfolio_id": pid}).json()["total"] == 0
    assert client.post(f"/v1/portfolio/import/{p['batch_id']}/rollback").status_code == 409
    imports = client.get(f"/v1/portfolio/{pid}/imports").json()["items"]
    assert {b["status"] for b in imports} == {"zurueckgerollt", "importiert"}
    # Mapping manuell (JSON) – fehlende Pflichtspalte
    bad = client.post(f"/v1/portfolio/{pid}/import/preview", files={"file": ("x.csv", b"a,b\n1,2\n", "text/csv")},
                      data={"mapping": '{"date": "a"}'})
    assert bad.status_code == 200 and bad.json()["errors"]
    assert client.post(f"/v1/portfolio/{pid}/import/preview", files={"file": ("x.csv", b"a,b\n1,2\n", "text/csv")},
                       data={"mapping": "[1]"}).status_code == 422


def test_tax_endpoints(client):
    ids = _seed()
    pid = _reference(client, ids)
    t = client.get(f"/v1/portfolio/{pid}/tax", params={"year": 2024}).json()
    # Aktiengewinne 351,50 + Dividenden 34,20 = 385,70 < 1.000 € Pauschbetrag
    assert t["income_after_netting"] == "385.70" and t["taxable"] == "0.00" and t["tax"]["total"] == "0.00"
    assert t["withheld_recorded"] == "6.59" and "keine Steuerberatung" in t["disclaimer"]
    prof = client.put(f"/v1/portfolio/{pid}/tax-profile", json={"church_tax_rate": "0.09",
                                                                "allowance_used_elsewhere": "1000"})
    assert prof.status_code == 200
    t2 = client.get(f"/v1/portfolio/{pid}/tax", params={"year": 2024}).json()
    # 385,70 / 4,09 = 94,30 KapESt; Soli 5,18; KiSt 8,48
    assert t2["tax"] == {"kapest": "94.30", "soli": "5.18", "kirchensteuer": "8.48", "total": "107.96"}
    rules = client.get("/v1/portfolio/tax/rules").json()["items"]
    assert any(r["key"] == "basiszins" and r["valid_from"].startswith("2025") and r["value"] == "0.0253"
               for r in rules)
    assert not any(r["key"] == "basiszins" and r["valid_from"].startswith("2026") for r in rules)
    put = client.put("/v1/portfolio/tax/rules", json=[{"key": "basiszins", "valid_from": "2026-01-01",
                                                      "valid_to": "2026-12-31", "value": "0.032", "source": "Test"}])
    assert put.status_code == 200
    assert client.put("/v1/portfolio/tax/rules", json=[{"key": "basiszins", "valid_from": "2027-01-01",
                                                       "value": "3.2"}]).status_code == 422
    assert client.get(f"/v1/portfolio/{pid}/tax", params={"year": 1999}).status_code == 422


def test_risk_endpoints(client):
    ids = _seed()
    pid = _reference(client, ids)
    rk = client.get(f"/v1/risk/portfolio/{pid}")
    assert rk.status_code == 200, rk.text
    body = rk.json()
    assert body["available"] is True
    assert body["stats"]["var_95"]["historical_var"] > 0 and body["var_amounts"]["var_95_1d"] > 0
    assert body["concentration"]["hhi"] > 0 and body["fx_exposure"] and body["method"]
    assert isinstance(body["historical_events"], list)
    st = client.post("/v1/risk/stress", json={"portfolio_id": pid, "scenarios": ["markt_20", "waehrungsschock"]})
    assert st.status_code == 200
    res = {x["key"]: x for x in st.json()["scenarios"]}
    # Wertpapiere 2.385 €: alle Aktien −20 % → −477 €
    assert abs(res["markt_20"]["pnl"] - (-477.0)) < 1e-6
    # Fremdwährung (1.485 € USD-Position) −15 %
    assert abs(res["waehrungsschock"]["pnl"] - (-1485.0 * 0.15)) < 1e-6
    assert client.post("/v1/risk/stress", json={"portfolio_id": pid, "scenarios": ["mars"]}).status_code == 422
    mc = client.post("/v1/risk/montecarlo", json={"portfolio_id": pid, "paths": 5000, "seed": 1,
                                                  "horizon_days": 63})
    assert mc.status_code == 200, mc.text
    mc2 = client.post("/v1/risk/montecarlo", json={"portfolio_id": pid, "paths": 5000, "seed": 1,
                                                   "horizon_days": 63}).json()
    assert mc.json()["quantiles"] == mc2["quantiles"]
    own = client.post("/v1/risk/montecarlo", json={"initial_value": 10000, "annual_return": 0.05,
                                                   "annual_volatility": 0.0, "horizon_days": 252}).json()
    assert abs(own["quantiles"]["p5"] - own["quantiles"]["p95"]) < 1e-6
    assert client.post("/v1/risk/montecarlo", json={"paths": 100}).status_code == 422
    assert client.post("/v1/risk/montecarlo", json={"initial_value": 1}).status_code == 422
    ir = client.get(f"/v1/risk/instrument/{ids['a']}")
    assert ir.status_code == 200 and ir.json()["risk_quality"]["score"] >= 0
    assert client.get("/v1/risk/scenarios").json()["items"]


def test_ownership_export_journal_delete(client):
    ids = _seed()
    pid = _reference(client, ids)
    with session_scope() as s:
        other = make_owner(s, username="fremd")
        foreign = Portfolio(user_id=other.id, name="Fremd", kind="real", base_currency="EUR", tax_profile={})
        s.add(foreign)
        s.flush()
        fid = foreign.id
    assert client.get(f"/v1/portfolio/{fid}").status_code == 404
    assert client.get(f"/v1/risk/portfolio/{fid}").status_code == 404
    assert client.post("/v1/portfolio/transactions", json={"portfolio_id": fid, "kind": "deposit", "amount": "1",
                                                          "executed_at": "2024-01-01T00:00:00"}).status_code == 404
    assert all(p["id"] != fid for p in client.get("/v1/portfolio").json()["items"])
    # Tagebuch mit Analyse-Snapshot
    je = client.post("/v1/portfolio/journal", json={"portfolio_id": pid, "instrument_id": ids["a"], "kind": "kauf",
                                                   "thesis": "Cloud-Wachstum", "reason": "Bewertung"})
    assert je.status_code == 201
    entry = je.json()
    assert entry["analysis_snapshot"]["quote"]["price"] == 180.0
    assert client.put(f"/v1/portfolio/journal/{entry['id']}", json={"outcome": "läuft"}).json()["outcome"] == "läuft"
    assert len(client.get("/v1/portfolio/journal", params={"portfolio_id": pid}).json()["items"]) == 1
    # Export
    ex = client.get(f"/v1/portfolio/{pid}/export", params={"format": "csv"})
    assert ex.status_code == 200 and "attachment" in ex.headers["content-disposition"]
    assert ex.text.count("\n") >= 10
    js = client.get(f"/v1/portfolio/{pid}/export", params={"format": "json"}).json()
    assert len(js["transaktionen"]) == 9 and js["tagebuch"] and js["bestaende"]
    assert js["transaktionen"][1]["kurs"] == "150" and js["transaktionen"][1]["gebuehren"] == "4.9"
    # CSV-Export lässt sich in ein neues Depot wieder einlesen (Rundreise)
    pid2 = client.post("/v1/portfolio", json={"name": "Kopie"}).json()["id"]
    pv = client.post(f"/v1/portfolio/{pid2}/import/preview",
                     files={"file": ("export.csv", ex.content, "text/csv")}).json()
    assert pv["counts"]["valid"] == 9, pv["rows"]
    client.post(f"/v1/portfolio/import/{pv['batch_id']}/commit", json={})
    assert client.get(f"/v1/portfolio/{pid2}").json()["summary"]["value"] == "10607.91"
    # Löschen nur mit Namensbestätigung
    assert client.delete(f"/v1/portfolio/{pid}", params={"confirm": "falsch"}).status_code == 422
    assert client.delete(f"/v1/portfolio/{pid}", params={"confirm": "Referenz"}).status_code == 204
    assert client.get(f"/v1/portfolio/{pid}").status_code == 404
    assert client.get("/v1/portfolio/journal").json()["items"] == []
