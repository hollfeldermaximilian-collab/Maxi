"""Rechnet mit dem echten Rechenkern der Börsenplattform (packages/core/mi) die Vergleichswerte für test/boerse.js aus.
Alle Eingaben sind künstlich. Aufruf vom Wurzelordner: DATA_DIR=<leer> python apps/leo/quelle/test/boerse-werte.py > apps/leo/quelle/test/boerse-werte.json"""
import json, os, sys, tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

W = Path(__file__).resolve().parents[4]
os.environ.setdefault("APP_ENV", "test"); os.environ.setdefault("DATA_DIR", tempfile.mkdtemp())
os.environ.setdefault("SECRET_KEY", "test-secret-key-nur-fuer-tests-0123456789"); os.environ.setdefault("PRIVATE_MODE", "false")
sys.path.insert(0, str(W / "packages/core"))
import pandas as pd  # noqa: E402
import mi.models as M  # noqa: E402
from mi import db as mdb  # noqa: E402
from mi.testing import make_bars, make_instrument, make_quote  # noqa: E402
from mi.instruments.testing import make_fundamentals  # noqa: E402
from mi.analytics.technical import service as T  # noqa: E402
from mi.analytics.technical.levels import swings, support_resistance  # noqa: E402
import importlib  # noqa: E402
D, F = (importlib.import_module("mi.analytics.fundamental." + n) for n in ("dcf", "service"))
from mi.analytics.fundamental.data import load as fd_load  # noqa: E402
from mi.risk import metrics as R  # noqa: E402
from mi.scoring import calculator, engine  # noqa: E402
from mi.providers import yahoo_public as Y  # noqa: E402
from mi import settings_store  # noqa: E402

aus = {}
mdb.configure("sqlite:///" + tempfile.mkdtemp() + "/w.db"); mdb.create_all(); gewichte = settings_store.get("score_weights")
with mdb.new_session() as db:
    ende = datetime.utcnow().replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=2)
    for name, kw, fk in (("A", dict(n=420, seed=7, drift=.0009, vol=.014), dict(years=5)),
                         ("B", dict(n=300, seed=3, drift=-.0012, vol=.03), dict(years=4, growth=-.04, net_margin=-.02, fcf_margin=.03, debt=900.0, cash=50.0))):
        inst = make_instrument(db, f"T{name}.DE"); bars = make_bars(db, inst, end=ende, **kw)
        make_quote(db, inst, bars[-1].close); make_fundamentals(db, inst, **fk); db.flush()
        tf, rf = T.factor_score(db, inst.id), R.risk_quality_factor(db, inst.id); ff = F.factor_scores(db, inst.id)
        fd = fd_load(db, inst.id); ctx = F._price_context(db, inst, fd); r = F.compute_ratios(fd, ctx, "general")["ratios"]
        fak = {"technical": tf, "risk_quality": rf, **ff}
        agg = engine.aggregate({k: v for k, v in fak.items()}, gewichte)
        df = pd.DataFrame([dict(open=b.open, high=b.high, low=b.low, close=b.close, volume=b.volume) for b in bars], index=pd.DatetimeIndex([b.ts for b in bars]))
        p = T.resolve(None); iv = T.compute_indicators(df, p); j = -1
        d = D.defaults(db, inst.id); c = D.compute(d["inputs"]) if d.get("available") else None
        info = R.instrument_risk(db, inst.id)
        aus[name] = dict(
            kerzen=[[int(b.ts.replace(tzinfo=timezone.utc).timestamp()), b.open, b.high, b.low, b.close, b.volume] for b in bars],
            zahlen=[dict(m=x.metric, p=x.period, e=x.period_end.isoformat(), v=x.value, u=x.unit) for x in db.query(M.Fundamental).filter_by(instrument_id=inst.id)],
            kurs=ctx["price"], indikator={k: float(iv[k].iloc[j]) for k in ("sma20", "sma50", "sma200", "rsi", "atr")} | {f"macd_{k}": float(iv["macd"][k].iloc[j]) for k in ("macd", "signal", "hist")},
            faktor={k: None if v is None else [v.score, v.confidence] for k, v in fak.items()}, kenn={k: v["value"] for k, v in r.items()},
            score=[agg.total, agg.coverage, agg.confidence, agg.missing], risiko=[info["volatility"], info["max_drawdown"], info["var_95"]["historical_var"], info["var_95"]["historical_cvar"], info["observations"]],
            swings=[[s["i"], s["kind"], s["price"]] for s in swings(df)], niveaus=json.loads(json.dumps(support_resistance(df), default=str)),
            dcf=None if c is None else dict(ein=d["inputs"], herleitung={x["name"]: x["value"] for x in d["derivation"]}, ev=c["enterprise_value"], ek=c["equity_value"], je=c["per_share"], end=c["terminal"]["share_of_ev_pct"], matrix=c["sensitivity"]["values"], warn=len(c["warnings"])))
    idx = make_instrument(db, D.DEFAULT_BENCHMARK, asset_class="index"); ib = make_bars(db, idx, n=420, seed=11, vol=.01, end=ende); db.flush()
    a = db.query(M.Instrument).filter_by(ticker="TA.DE").one(); aus["beta"] = dict(index=[[int(b.ts.replace(tzinfo=timezone.utc).timestamp()), b.close] for b in ib], wert=D.beta(db, a)[0], text=D.beta(db, a)[1])
from decimal import Decimal as Z  # noqa: E402
from mi.portfolio.ledger import Tx, run  # noqa: E402
tx = [("buy", "2025-01-10", 10, 100, 1, 5), ("buy", "2025-03-01", 10, 120, .9, 0), ("sell", "2025-06-01", 15, 130, .9, 4), ("dividend", "2025-07-01", 5, 2, .9, 0), ("sell", "2025-08-01", 9, 150, 1, 9)]
r = run([Tx(id=i, kind=k, executed_at=datetime.fromisoformat(t), instrument_id=1, quantity=Z(str(q)), price=Z(str(p)), fees=Z(str(g)), fx_rate=Z(str(f)), currency="USD") for i, (k, t, q, p, f, g) in enumerate(tx)])
aus["buch"] = dict(ein=tx, real=float(r.realized_total), div=float(r.dividends_total), offen={k: [float(p.quantity), float(p.cost_base)] for k, p in r.open_positions().items()}, warn=len(r.warnings))
r = run([Tx(id=i, kind=k, executed_at=datetime.fromisoformat(t), instrument_id=1, quantity=Z(str(q)), price=Z(str(p)), fees=Z(str(g)), fx_rate=Z(str(f)), currency="USD") for i, (k, t, q, p, f, g) in enumerate(tx[:3])])
aus["buch3"] = dict(real=float(r.realized_total), offen=[float(r.positions[1].quantity), float(r.positions[1].cost_base)])
aus["dcf_basis"] = json.loads(json.dumps(D.compute(dict(years=5, base_fcf=100, growth=0.0, wacc=.10, terminal_growth=.02, net_debt=100, adjustments=[dict(label="Kasse", amount=50)], shares_diluted=10, price=100, currency="EUR", price_currency="EUR")), default=str))
aus["rechner"] = [json.loads(json.dumps(calculator.position_size(*a, **k), default=str)) for a, k in (((5000, .01, 100, 95, 115), {}), ((5000, .01, 100, 95, 115), dict(fees=5)), ((800, .02, 90, 80, None), {}))]
def ts(t, L): return dict(meta=dict(type=[t]), **{t: [None if x is None else dict(asOfDate=x[0], currencyCode="USD", reportedValue=dict(raw=x[1])) for x in L]})
yh = dict(timeseries=dict(result=[ts("annualOperatingRevenue", [("2024-09-30", 390.), ("2025-09-30", 410.)]), ts("annualTotalRevenue", [("2025-09-30", 416.)]), ts("annualCapitalExpenditure", [("2025-09-30", -12.)]),
    ts("quarterlyTotalRevenue", [("2025-12-31", 140.), None, ("2026-03-29", 95.)]), ts("quarterlyOrdinarySharesNumber", [("2026-03-29", 15.)])]))
aus["yahoo"] = dict(ein=yh, aus=[[x["metric"], x["period"], x["period_end"].isoformat(), x["value"], x["unit"]] for x in Y.parse_timeseries(yh, "X")])
json.dump(aus, sys.stdout, separators=(",", ":"), default=str)
