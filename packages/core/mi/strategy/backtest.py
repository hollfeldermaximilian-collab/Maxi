"""Ereignisgetriebener Tages-Backtester (Kap. 16).

Ablauf je Handelstag d (Zeitachse = Vereinigung der Handelstage des Universums):
  1. Corporate Actions mit Ex-Tag d: Split → Stückzahl anpassen (nur wenn die Rohkurse den
     Split zeigen, sonst Warnung), Dividende → Gutschrift (Stück × Dividende × FX).
  2. Datenende/Delisting: Position länger als 5 Handelstage ohne Kurs → Auflösung zum letzten
     Schlusskurs (Warnung).
  3. Ausführung offener Orders aus Signalen VOR d zum **Eröffnungskurs von d** (unbereinigt) inkl.
     Spread/2 + Slippage, Gebühren (fix + bps), Liquiditätsgrenze (max. % des Ø-Volumens der
     20 Vortage), Cash-Grenze. Kein Kurs an d → Order wartet (max. 10 Handelstage).
  4. Bewertung zum Schlusskurs von d.
  5. Ist d ein Rebalancing-Tag, werden Signale mit Daten **bis einschließlich d** berechnet und als
     Orders für den nächsten handelbaren Tag vorgemerkt – nie Ausführung zum bekannten Schluss.

Signale nutzen bereinigte Kurse (adj_close-Faktor), Ausführungen unbereinigte Rohkurse.
Fundamentalfilter point-in-time (nur `filed_at` < d), Score-Filter mit Scores vor d.
"""
from __future__ import annotations

import hashlib
import math
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta

import numpy as np
import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..data import read
from ..models import CorporateAction, Fundamental, Instrument, Score, utcnow
from . import indicators as ind
from . import rules
from .metrics import drawdown_series, equity_metrics, relative_metrics, trade_metrics

ENGINE_VERSION = "bt-1.0"
NON_TRADABLE = {"index", "rate", "volatility"}
PENDING_MAX_DAYS = 10
DELIST_GRACE_DAYS = 5
SPLIT_TOLERANCE = 0.35
# Kennzahlnamen je Strategie-Filter (kanonische Namen laut mi.analytics.fundamental.data + Aliase)
METRIC_ALIASES = {"pe": ("pe", "pe_ttm", "pe_ratio"), "eps": ("eps", "eps_diluted", "eps_basic"),
                  "revenue_growth": ("revenue_growth", "revenue_growth_yoy"),
                  "free_cash_flow": ("free_cash_flow", "fcf"), "book_value_per_share": ("book_value_per_share",)}
EPS_NAMES = ("eps_ttm", "eps_diluted_ttm", "eps_diluted", "eps", "eps_basic")


@dataclass
class InstData:
    iid: int
    ticker: str
    name: str
    currency: str
    asset_class: str
    active: bool
    raw: pd.DataFrame  # unbereinigt: open high low close volume (Index: Datum)
    adj: pd.DataFrame  # bereinigt (für Signale)
    fx: pd.Series | None = None  # Kurs Instrumentwährung -> Basiswährung (ffill auf Zeitachse)
    splits: dict = field(default_factory=dict)  # Timestamp -> Faktor (neu/alt)
    dividends: dict = field(default_factory=dict)  # Timestamp -> Betrag je Stück
    fundamentals: list = field(default_factory=list)  # Rohzeilen (point-in-time)
    scores: list = field(default_factory=list)  # [(as_of, total)]

    @property
    def last_date(self) -> pd.Timestamp | None:
        return self.raw.index[-1] if len(self.raw) else None

    @property
    def fractional(self) -> bool:
        return self.asset_class == "crypto"


@dataclass
class BacktestData:
    insts: dict[int, InstData]
    benchmark: InstData | None
    start: pd.Timestamp
    end: pd.Timestamp
    timeline: pd.DatetimeIndex
    warnings: list[str]
    fingerprint: str
    excluded: list[dict]


def _to_day_index(df: pd.DataFrame) -> pd.DataFrame:
    if df.empty:
        return df
    idx = pd.DatetimeIndex(df.index).normalize()
    df = df.copy()
    df.index = idx
    return df[~df.index.duplicated(keep="last")]


def _split_raw_adj(df: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    raw = df[["open", "high", "low", "close", "volume"]].astype(float)
    factor = (df["adj_close"] / df["close"]).where(df["adj_close"].notna() & (df["close"] > 0), 1.0).astype(float)
    adj = raw.copy()
    for c in ("open", "high", "low", "close"):
        adj[c] = raw[c] * factor
    return raw, adj


def resolve_universe(db: Session, cfg: dict) -> tuple[list[Instrument], list[dict]]:
    uni = cfg["universe"]
    excluded: list[dict] = []
    if uni.get("instrument_ids"):
        insts = [i for i in (read.instrument(db, iid) for iid in uni["instrument_ids"]) if i is not None]
        missing = set(uni["instrument_ids"]) - {i.id for i in insts}
        excluded += [{"instrument_id": m, "reason": "Instrument nicht gefunden"} for m in sorted(missing)]
    else:
        insts = read.instruments(db, asset_class=uni.get("asset_class"), membership=uni.get("membership"),
                                 active=not uni.get("include_inactive", True))
    out = []
    for i in insts:
        if i.asset_class in NON_TRADABLE:
            excluded.append({"instrument_id": i.id, "ticker": i.ticker,
                             "reason": "Index/Kennzahl nicht handelbar – ein ETF wäre ein eigenes Instrument"})
            continue
        out.append(i)
    return out[:500], excluded


def _fx_series(db: Session, ccy: str, base: str, start: datetime, end: datetime, cache: dict) -> pd.Series | None:
    ccy, base = (ccy or base).upper(), base.upper()
    if ccy == base:
        return None
    if ccy in cache:
        return cache[ccy]
    series = None
    for ticker, invert in ((f"{ccy}{base}", False), (f"{base}{ccy}", True)):
        inst = read.instrument(db, ticker)
        if inst is None or inst.asset_class != "fx":
            continue
        df = _to_day_index(read.bars(db, inst.id, "1d", start=start, end=end, adjusted=False))
        if df.empty:
            continue
        s = df["close"].astype(float)
        s = s[s > 0]
        series = (1.0 / s) if invert else s
        break
    cache[ccy] = series
    return series


def load_data(db: Session, cfg: dict, extra_warmup_bars: int = 0) -> BacktestData:
    warnings: list[str] = []
    end = pd.Timestamp(cfg["end"]) if cfg.get("end") else pd.Timestamp(utcnow().date())
    start = pd.Timestamp(cfg["start"]) if cfg.get("start") else end - pd.DateOffset(years=5)
    warm = rules.warmup_bars(cfg) + extra_warmup_bars + 25  # +20 Tage für Ø-Volumen
    load_start = (start - timedelta(days=int(warm * 1.6) + 10)).to_pydatetime()
    load_end = (end + timedelta(days=1)).to_pydatetime()

    insts, excluded = resolve_universe(db, cfg)
    if cfg["universe"].get("membership"):
        warnings.append("Survivorship-Bias: Es ist nur die AKTUELLE Indexzusammensetzung bekannt – historische "
                        "Mitglieder fehlen, Ergebnisse können zu positiv ausfallen.")
    fx_cache: dict = {}
    base = cfg["base_currency"]
    data: dict[int, InstData] = {}
    fp_parts = []
    for inst in insts:
        df = _to_day_index(read.bars(db, inst.id, "1d", start=load_start, end=load_end, adjusted=False))
        if df.empty:
            excluded.append({"instrument_id": inst.id, "ticker": inst.ticker, "reason": "Keine Tageskurse im Zeitraum"})
            continue
        raw, adj = _split_raw_adj(df)
        fx = None
        if (inst.currency or base).upper() != base:
            fx = _fx_series(db, inst.currency, base, load_start, load_end, fx_cache)
            if fx is None or fx.empty:
                excluded.append({"instrument_id": inst.id, "ticker": inst.ticker,
                                 "reason": f"Kein Devisenkurs {inst.currency}→{base} verfügbar"})
                continue
        d = InstData(iid=inst.id, ticker=inst.ticker, name=inst.name, currency=(inst.currency or base).upper(),
                     asset_class=inst.asset_class, active=bool(inst.active), raw=raw, adj=adj, fx=fx)
        data[inst.id] = d
        fp_parts.append(f"{inst.id}:{len(raw)}:{raw.index[0].date()}:{raw.index[-1].date()}:"
                        f"{round(float(raw['close'].sum()), 4)}:{round(float(adj['close'].sum()), 4)}")
    if data:
        ids = list(data)
        for ca in db.scalars(select(CorporateAction).where(CorporateAction.instrument_id.in_(ids),
                                                            CorporateAction.ex_date >= load_start.date(),
                                                            CorporateAction.ex_date <= end.date())):
            ts = pd.Timestamp(ca.ex_date)
            if ca.kind == "split" and ca.value and ca.value > 0:
                data[ca.instrument_id].splits[ts] = float(ca.value)
            elif ca.kind == "dividend" and ca.value and ca.value > 0:
                if ca.currency and ca.currency.upper() != data[ca.instrument_id].currency:
                    warnings.append(f"{data[ca.instrument_id].ticker}: Dividende in {ca.currency} abweichend "
                                    "von der Kurswährung – nicht berücksichtigt.")
                    continue
                data[ca.instrument_id].dividends[ts] = float(ca.value)
            fp_parts.append(f"ca:{ca.instrument_id}:{ca.kind}:{ca.ex_date}:{ca.value}")
        if cfg["filters"]["fundamental"]:
            metrics = set()
            for f in cfg["filters"]["fundamental"]:
                metrics |= set(METRIC_ALIASES.get(f["metric"], (f["metric"],)))
            if "pe" in {f["metric"] for f in cfg["filters"]["fundamental"]}:
                metrics |= set(EPS_NAMES)
            for row in db.scalars(select(Fundamental).where(Fundamental.instrument_id.in_(ids),
                                                             Fundamental.metric.in_(metrics))):
                data[row.instrument_id].fundamentals.append(
                    (row.filed_at, row.metric, row.period, row.period_end, row.value, row.revision, row.unit))
        if cfg["filters"]["min_score"] is not None:
            for sc in db.scalars(select(Score).where(Score.instrument_id.in_(ids)).order_by(Score.as_of)):
                if sc.total is not None:
                    data[sc.instrument_id].scores.append((pd.Timestamp(sc.as_of), float(sc.total)))
            if all(not d.scores for d in data.values()):
                warnings.append("Für das Universum liegen keine historischen Scores vor – Score-Filter schließt alle aus.")

    bench = None
    if cfg.get("benchmark_instrument_id"):
        b = read.instrument(db, cfg["benchmark_instrument_id"])
        if b is None:
            warnings.append("Benchmark nicht gefunden.")
        else:
            bdf = _to_day_index(read.bars(db, b.id, "1d", start=load_start, end=load_end, adjusted=False))
            if bdf.empty:
                warnings.append(f"Keine Kurse für Benchmark {b.ticker}.")
            else:
                braw, badj = _split_raw_adj(bdf)
                bfx = _fx_series(db, b.currency, base, load_start, load_end, fx_cache) if (b.currency or base).upper() != base else None
                if (b.currency or base).upper() != base and (bfx is None or bfx.empty):
                    warnings.append(f"Kein Devisenkurs {b.currency}→{base} für die Benchmark.")
                else:
                    bench = InstData(iid=b.id, ticker=b.ticker, name=b.name, currency=(b.currency or base).upper(),
                                     asset_class=b.asset_class, active=bool(b.active), raw=braw, adj=badj, fx=bfx)
                    fp_parts.append(f"bench:{b.id}:{len(braw)}:{round(float(badj['close'].sum()), 4)}")

    days = sorted({ts for d in data.values() for ts in d.raw.index if start <= ts <= end})
    timeline = pd.DatetimeIndex(days)
    for d in data.values():
        if d.fx is not None:
            d.fx = d.fx.reindex(d.fx.index.union(timeline)).sort_index().ffill()
    if bench is not None and bench.fx is not None:
        bench.fx = bench.fx.reindex(bench.fx.index.union(timeline)).sort_index().ffill()
    fingerprint = hashlib.sha256("|".join(sorted(fp_parts)).encode()).hexdigest()
    return BacktestData(insts=data, benchmark=bench, start=start, end=end, timeline=timeline, warnings=warnings,
                        fingerprint=fingerprint, excluded=excluded)


# --------------------------------------------------------------------------- Hilfen
def _rebalance_days(timeline: pd.DatetimeIndex, mode: str) -> set:
    if mode == "daily" or len(timeline) == 0:
        return set(timeline)
    out = set()
    for i, d in enumerate(timeline):
        nxt = timeline[i + 1] if i + 1 < len(timeline) else None
        if nxt is None:
            out.add(d)
        elif mode == "weekly" and nxt.isocalendar()[:2] != d.isocalendar()[:2]:
            out.add(d)
        elif mode == "monthly" and (nxt.year, nxt.month) != (d.year, d.month):
            out.add(d)
    return out


def _fx_at(inst: InstData, d: pd.Timestamp) -> float | None:
    if inst.fx is None:
        return 1.0
    try:
        v = inst.fx.loc[:d].iloc[-1]
    except IndexError:
        return None
    return float(v) if v and not math.isnan(v) else None


def _pit_fundamental(inst: InstData, metric: str, d: pd.Timestamp) -> float | None:
    """Jüngster Wert einer Kennzahl, der VOR d veröffentlicht war (höchste Revision je Periode).
    Werte ohne Veröffentlichungsdatum (filed_at) werden nicht verwendet (kein Look-ahead)."""
    names = set(METRIC_ALIASES.get(metric, (metric,)))
    rows = [r for r in inst.fundamentals if r[1] in names and r[0] is not None and pd.Timestamp(r[0]) < d]
    if not rows:
        return None
    pref = [r for r in rows if r[2] in ("TTM", "LATEST")] or rows
    latest_end = max((r[3] for r in pref if r[3] is not None), default=None)
    cand = [r for r in pref if r[3] == latest_end] if latest_end is not None else pref
    best = max(cand, key=lambda r: (r[5], pd.Timestamp(r[0])))
    return float(best[4]) if best[4] is not None else None


def _fundamental_value(inst: InstData, metric: str, d: pd.Timestamp, price_raw: float | None) -> float | None:
    if metric != "pe":
        return _pit_fundamental(inst, metric, d)
    v = _pit_fundamental(inst, "pe", d)
    if v is not None:
        return v if v > 0 else None
    for m in EPS_NAMES:
        eps = _pit_fundamental(inst, m, d)
        if eps is not None:
            return price_raw / eps if (eps > 0 and price_raw) else None  # negatives Ergebnis: KGV nicht sinnvoll
    return None


def _cmp(a: float, op: str, b: float) -> bool:
    return {"<": a < b, "<=": a <= b, ">": a > b, ">=": a >= b}[op]


def _score_before(inst: InstData, d: pd.Timestamp) -> float | None:
    val = None
    for ts, total in inst.scores:
        if ts < d:
            val = total
        else:
            break
    return val


# --------------------------------------------------------------------------- Lauf
def run(data: BacktestData, cfg: dict, start: pd.Timestamp | None = None, end: pd.Timestamp | None = None,
        detail: bool = True) -> dict:
    """Führt einen Backtest über [start, end] auf geladenen Daten aus. Deterministisch."""
    start = start or data.start
    end = end or data.end
    timeline = data.timeline[(data.timeline >= start) & (data.timeline <= end)]
    warnings = list(data.warnings)
    costs = cfg["costs"]
    buy_mult = 1 + (costs["slippage_bps"] + costs["spread_bps"] / 2) / 1e4
    sell_mult = 1 - (costs["slippage_bps"] + costs["spread_bps"] / 2) / 1e4
    capital = float(cfg["initial_capital"])
    cash = capital
    positions: dict[int, dict] = {}
    pending: list[dict] = []
    trades: list[dict] = []
    closed: list[dict] = []
    equity_vals: list[float] = []
    exposure_vals: list[float] = []
    traded_notional = 0.0
    fees_total = 0.0
    counters = {"liquidity_capped": 0, "no_volume": 0, "no_open": 0, "cash_limited": 0, "expired": 0,
                "split_already_adjusted": 0, "delisted": 0, "fx_missing": 0}

    # Signale vorberechnen (kausal, auf vollständiger geladener Historie)
    entry_sig: dict[int, pd.Series | None] = {}
    exit_sig: dict[int, pd.Series | None] = {}
    mom: dict[int, pd.Series] = {}
    adv: dict[int, pd.Series] = {}
    for iid, inst in data.insts.items():
        cache: dict = {}
        entry_sig[iid] = rules.block_series(inst.adj, cfg["entry"], cache)
        exit_sig[iid] = rules.block_series(inst.adj, cfg["exit"], cache)
        if cfg.get("ranking"):
            mom[iid] = ind.momentum(inst.adj["close"], cfg["ranking"]["lookback"])
        # Ø-Volumen der 20 VORHERIGEN Tage (am Ausführungstag vor Eröffnung bekannt)
        adv[iid] = inst.raw["volume"].rolling(20, min_periods=10).mean().shift(1)

    rebalance = _rebalance_days(timeline, cfg["rebalance"])
    last_close: dict[int, float] = {}

    def fees_for(notional: float) -> float:
        return costs["fee_fixed"] + costs["fee_bps"] / 1e4 * notional

    def execute(order: dict, d: pd.Timestamp, price: float, qty: float, fx: float, reason: str) -> None:
        nonlocal cash, traded_notional, fees_total
        inst = data.insts[order["iid"]]
        notional = qty * price * fx
        fee = fees_for(notional)
        fees_total += fee
        traded_notional += notional
        if order["side"] == "buy":
            cash -= notional + fee
            pos = positions.setdefault(order["iid"], {"qty": 0.0, "cost": 0.0, "entry_date": d, "dividends": 0.0})
            pos["qty"] += qty
            pos["cost"] += notional + fee
        else:
            cash += notional - fee
            pos = positions[order["iid"]]
            frac = qty / pos["qty"] if pos["qty"] else 1.0
            cost_part = pos["cost"] * frac
            div_part = pos["dividends"] * frac
            pnl = notional - fee - cost_part + div_part
            pos["qty"] -= qty
            pos["cost"] -= cost_part
            pos["dividends"] -= div_part
            if pos["qty"] <= 1e-9:
                closed.append({"instrument_id": inst.iid, "ticker": inst.ticker, "entry_date": pos["entry_date"],
                               "exit_date": d, "pnl": pnl + sum(c["pnl"] for c in pos.get("partials", [])),
                               "holding_days": int((d - pos["entry_date"]).days)})
                del positions[order["iid"]]
            else:
                pos.setdefault("partials", []).append({"pnl": pnl})
        trades.append({"date": d, "signal_date": order.get("signal_date"), "instrument_id": inst.iid,
                       "ticker": inst.ticker, "side": order["side"], "quantity": qty, "price": price,
                       "notional": notional, "fees": fee, "reason": reason})

    for i, d in enumerate(timeline):
        # 1. Corporate Actions
        for iid, pos in list(positions.items()):
            inst = data.insts[iid]
            if d in inst.splits:
                f = inst.splits[d]
                prev = inst.raw["close"].loc[:d].iloc[:-1]
                cur = inst.raw["close"].get(d)
                if len(prev) and cur and not math.isnan(cur) and abs(cur / prev.iloc[-1] * f - 1) < SPLIT_TOLERANCE:
                    pos["qty"] *= f
                    for o in pending:
                        if o["iid"] == iid and o.get("qty") is not None:
                            o["qty"] *= f
                else:
                    counters["split_already_adjusted"] += 1
            if d in inst.dividends:
                fx = _fx_at(inst, d)
                if fx is None:
                    counters["fx_missing"] += 1
                else:
                    amount = pos["qty"] * inst.dividends[d] * fx
                    cash += amount
                    pos["dividends"] += amount
        # 2. Datenende / Delisting
        for iid in list(positions):
            inst = data.insts[iid]
            if inst.last_date is not None and d > inst.last_date:
                gap = int(((timeline > inst.last_date) & (timeline <= d)).sum())
                if gap > DELIST_GRACE_DAYS:
                    px = float(inst.raw["close"].iloc[-1]) * sell_mult
                    fx = _fx_at(inst, inst.last_date) or 1.0
                    execute({"iid": iid, "side": "sell", "signal_date": None}, d, px, positions[iid]["qty"], fx,
                            f"Kursdaten enden am {inst.last_date.date()} – Auflösung zum letzten Schlusskurs")
                    counters["delisted"] += 1
                    pending[:] = [o for o in pending if o["iid"] != iid]
        # 3. Ausführung offener Orders zum Eröffnungskurs (Verkäufe zuerst)
        still: list[dict] = []
        for order in sorted(pending, key=lambda o: (0 if o["side"] == "sell" else 1, o["iid"])):
            inst = data.insts[order["iid"]]
            if d not in inst.raw.index:
                order["waited"] = order.get("waited", 0) + 1
                if order["waited"] > PENDING_MAX_DAYS:
                    counters["expired"] += 1
                else:
                    still.append(order)
                continue
            op = inst.raw.at[d, "open"]
            if op is None or math.isnan(op) or op <= 0:
                counters["no_open"] += 1
                still.append(order)
                continue
            fx = _fx_at(inst, d)
            if fx is None:
                counters["fx_missing"] += 1
                continue
            vol_cap = None
            a = adv[order["iid"]].get(d)
            if a is not None and not math.isnan(a) and a > 0:
                vol_cap = a * cfg["max_adv_pct"] / 100
            elif cfg["require_volume"]:
                counters["no_volume"] += 1
                continue
            if order["side"] == "sell":
                pos = positions.get(order["iid"])
                if not pos:
                    continue
                qty = pos["qty"] if order.get("qty") is None else min(order["qty"], pos["qty"])
                if vol_cap is not None and qty > vol_cap:
                    counters["liquidity_capped"] += 1
                    rest = qty - (math.floor(vol_cap) if not inst.fractional else vol_cap)
                    qty = qty - rest
                    still.append({**order, "qty": rest})
                if qty > 0:
                    execute(order, d, op * sell_mult, qty, fx, order["reason"])
            else:
                if order["iid"] in positions:
                    continue
                px = op * buy_mult
                target = order["target_value"]
                budget = min(target, cash - fees_for(target))
                if budget < target:
                    counters["cash_limited"] += 1
                qty = budget / (px * fx) if budget > 0 else 0.0
                if vol_cap is not None and qty > vol_cap:
                    counters["liquidity_capped"] += 1
                    qty = vol_cap
                qty = qty if inst.fractional else math.floor(qty)
                if qty > 0 and qty * px * fx + fees_for(qty * px * fx) <= cash + 1e-6:
                    execute(order, d, px, qty, fx, order["reason"])
        pending = still
        # 4. Bewertung zum Schluss
        invested = 0.0
        for iid, pos in positions.items():
            inst = data.insts[iid]
            c = inst.raw["close"].get(d)
            if c is not None and not math.isnan(c):
                last_close[iid] = float(c)
            px = last_close.get(iid)
            if px is None:
                px = float(inst.raw["close"].loc[:d].iloc[-1])
                last_close[iid] = px
            fx = _fx_at(inst, d) or 1.0
            invested += pos["qty"] * px * fx
        equity = cash + invested
        equity_vals.append(equity)
        exposure_vals.append(invested / equity if equity > 0 else 0.0)
        # 5. Signale am Rebalancing-Tag -> Orders für den nächsten Handelstag
        if d in rebalance and i + 1 < len(timeline):
            new_orders = _signals(data, cfg, d, positions, entry_sig, exit_sig, mom, equity)
            pending_ids = {(o["iid"], o["side"]) for o in pending}
            for o in new_orders:
                if (o["iid"], o["side"]) not in pending_ids:
                    o["signal_date"] = d
                    pending.append(o)

    equity = pd.Series(equity_vals, index=timeline, dtype=float)
    exposure = pd.Series(exposure_vals, index=timeline, dtype=float)
    bench_eq = _benchmark_equity(data.benchmark, timeline, capital)
    ew_eq = _equal_weight_equity(data, timeline, capital, buy_mult)
    rf = cfg.get("risk_free_rate", 0.0)
    years = max((timeline[-1] - timeline[0]).days / 365.25, 1 / 365.25) if len(timeline) > 1 else 0.0
    metrics = equity_metrics(equity, rf)
    metrics.update(relative_metrics(equity, bench_eq, rf))
    metrics.update(trade_metrics(closed, traded_notional, float(equity.mean()) if len(equity) else 0.0, years,
                                 exposure, fees_total, len(trades)))
    metrics["open_positions_end"] = len(positions)
    baselines = {
        "benchmark": equity_metrics(bench_eq, rf) if bench_eq is not None else None,
        "equal_weight": equity_metrics(ew_eq, rf) if ew_eq is not None else None,
    }
    warnings += _counter_warnings(counters)
    if not data.insts:
        warnings.append("Kein Instrument des Universums hat Tageskurse – kein Backtest möglich.")
    elif len(timeline) < 2:
        warnings.append("Zu wenige Handelstage im Zeitraum.")
    if metrics.get("total_return_pct") is not None and metrics["total_return_pct"] < 0:
        warnings.append("Negatives Ergebnis: Die Strategie hat im Zeitraum Geld verloren.")
    if baselines["benchmark"] and metrics.get("total_return_pct") is not None \
            and baselines["benchmark"].get("total_return_pct") is not None \
            and metrics["total_return_pct"] < baselines["benchmark"]["total_return_pct"]:
        warnings.append("Die Strategie blieb hinter der Benchmark (Buy & Hold) zurück.")
    if baselines["equal_weight"] and metrics.get("total_return_pct") is not None \
            and baselines["equal_weight"].get("total_return_pct") is not None \
            and metrics["total_return_pct"] < baselines["equal_weight"]["total_return_pct"]:
        warnings.append("Die Strategie blieb hinter dem gleichgewichteten Buy & Hold des Universums zurück.")
    result = {"metrics": metrics, "baselines": baselines, "warnings": warnings, "counters": counters,
              "period": {"start": timeline[0].date().isoformat() if len(timeline) else None,
                         "end": timeline[-1].date().isoformat() if len(timeline) else None,
                         "days": int(len(timeline))}}
    if detail:
        result["series"] = _series_payload(equity, bench_eq, ew_eq)
        result["trades"] = [_trade_view(t) for t in trades]
        result["closed_trades"] = [{**c, "entry_date": c["entry_date"].date().isoformat(),
                                    "exit_date": c["exit_date"].date().isoformat()} for c in closed]
        result["open_positions"] = [{"instrument_id": iid, "ticker": data.insts[iid].ticker, "quantity": p["qty"],
                                     "cost": p["cost"]} for iid, p in sorted(positions.items())]
        result["excluded"] = data.excluded
    result["equity"] = equity  # für Validierung (wird vor dem Speichern entfernt)
    return result


def _signals(data: BacktestData, cfg: dict, d: pd.Timestamp, positions: dict, entry_sig: dict, exit_sig: dict,
             mom: dict, equity: float) -> list[dict]:
    orders: list[dict] = []
    flt = cfg["filters"]

    def tradable_today(iid: int) -> bool:
        return d in data.insts[iid].raw.index

    def passes_filters(iid: int) -> bool:
        inst = data.insts[iid]
        if flt["min_score"] is not None:
            sc = _score_before(inst, d)
            if sc is None or sc < flt["min_score"]:
                return False
        for f in flt["fundamental"]:
            price = inst.raw["close"].get(d)
            v = _fundamental_value(inst, f["metric"], d, float(price) if price is not None else None)
            if v is None or not _cmp(v, f["op"], f["value"]):
                return False
        return True

    def sig(series_map: dict, iid: int) -> bool:
        s = series_map.get(iid)
        if s is None:
            return False
        v = s.get(d)
        return bool(v) if v is not None and not (isinstance(v, float) and math.isnan(v)) else False

    exits = {iid for iid in positions if sig(exit_sig, iid)}
    has_entry = bool(cfg["entry"]["conditions"])
    candidates = [iid for iid in sorted(data.insts)
                  if tradable_today(iid) and (sig(entry_sig, iid) if has_entry else True) and passes_filters(iid)]
    if cfg.get("ranking"):
        top_n = min(cfg["ranking"]["top_n"], cfg["max_positions"])
        scored = []
        for iid in candidates:
            v = mom[iid].get(d)
            if v is not None and not math.isnan(v):
                scored.append((-float(v), iid))
        target = [iid for _, iid in sorted(scored)[:top_n]]
        sells = sorted(set(positions) - set(target) | exits)
        for iid in sells:
            reason = "Ausstiegsbedingung erfüllt" if iid in exits else "Nicht mehr unter den Top-Rängen"
            orders.append({"iid": iid, "side": "sell", "qty": None, "reason": reason})
        per = equity / max(top_n, 1)
        for iid in target:
            if iid not in positions and iid not in exits:
                orders.append({"iid": iid, "side": "buy", "target_value": per,
                               "reason": f"Top-{top_n} nach Momentum ({cfg['ranking']['lookback']} Tage)"})
    else:
        for iid in sorted(exits):
            orders.append({"iid": iid, "side": "sell", "qty": None, "reason": "Ausstiegsbedingung erfüllt"})
        slots = cfg["max_positions"] - (len(positions) - len(exits))
        per = equity / cfg["max_positions"]
        for iid in candidates:
            if slots <= 0:
                break
            if iid in positions:
                continue
            orders.append({"iid": iid, "side": "buy", "target_value": per, "reason": "Einstiegsbedingung erfüllt"})
            slots -= 1
    return orders


def _benchmark_equity(bench: InstData | None, timeline: pd.DatetimeIndex, capital: float) -> pd.Series | None:
    if bench is None or len(timeline) == 0:
        return None
    px = bench.adj["close"].reindex(bench.adj.index.union(timeline)).sort_index().ffill().reindex(timeline)
    if bench.fx is not None:
        px = px * bench.fx.reindex(timeline).ffill()
    px = px.dropna()
    if px.empty:
        return None
    return capital * px / px.iloc[0]


def _equal_weight_equity(data: BacktestData, timeline: pd.DatetimeIndex, capital: float,
                         buy_mult: float) -> pd.Series | None:
    """Gleichgewichtetes Buy & Hold aller Titel mit Kurs am ersten Tag (einmalige Kauf-Kosten)."""
    if len(timeline) == 0:
        return None
    d0 = timeline[0]
    members = [inst for inst in data.insts.values() if d0 in inst.adj.index]
    if not members:
        return None
    total = pd.Series(0.0, index=timeline)
    per = capital / len(members) / buy_mult
    for inst in members:
        px = inst.adj["close"].reindex(inst.adj.index.union(timeline)).sort_index().ffill().reindex(timeline)
        if inst.fx is not None:
            px = px * inst.fx.reindex(timeline).ffill()
        px = px.ffill()
        if px.iloc[0] and not math.isnan(px.iloc[0]):
            total += per * px / px.iloc[0]
    return total


def _series_payload(equity: pd.Series, bench: pd.Series | None, ew: pd.Series | None) -> dict:
    def pts(s: pd.Series | None) -> list:
        if s is None:
            return []
        s = s.dropna()
        if len(s) > 1500:  # Ausdünnen für die Darstellung (Kennzahlen nutzen alle Punkte)
            step = math.ceil(len(s) / 1500)
            s = pd.concat([s.iloc[::step], s.iloc[[-1]]])
            s = s[~s.index.duplicated(keep="last")]
        return [{"x": ts.date().isoformat(), "y": round(float(v), 4)} for ts, v in s.items()]

    return {"equity": pts(equity), "benchmark": pts(bench), "equal_weight": pts(ew),
            "drawdown": pts(drawdown_series(equity) if len(equity) else None)}


def _trade_view(t: dict) -> dict:
    return {**t, "date": t["date"].date().isoformat(),
            "signal_date": t["signal_date"].date().isoformat() if t.get("signal_date") is not None else None,
            "quantity": round(float(t["quantity"]), 8), "price": round(float(t["price"]), 6),
            "notional": round(float(t["notional"]), 2), "fees": round(float(t["fees"]), 2)}


def _counter_warnings(c: dict) -> list[str]:
    texts = {
        "liquidity_capped": "Orders wegen Liquiditätsgrenze (Ø-Volumen) gekürzt",
        "no_volume": "Orders ohne Volumendaten nicht ausgeführt (Liquidität nicht prüfbar)",
        "no_open": "Ausführungen verschoben, weil kein Eröffnungskurs vorlag",
        "cash_limited": "Käufe wegen fehlender Liquidität im Depot verkleinert",
        "expired": f"Orders nach {PENDING_MAX_DAYS} Handelstagen ohne Kurs verfallen",
        "split_already_adjusted": "Splits bereits in den Rohkursen berücksichtigt – keine Stückzahlanpassung",
        "delisted": "Positionen wegen Datenende/Delisting zum letzten Schlusskurs aufgelöst",
        "fx_missing": "Vorgänge ohne Devisenkurs übersprungen",
    }
    return [f"{texts[k]}: {v}×" for k, v in c.items() if v]


def result_digest(result: dict) -> str:
    """Hash über Kennzahlen und Trades – gleicher Wert = identisches Ergebnis."""
    import json

    payload = {"metrics": result.get("metrics"), "trades": result.get("trades")}
    return hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()


def as_date(v) -> date | None:
    if v is None:
        return None
    return pd.Timestamp(v).date()


__all__ = ["ENGINE_VERSION", "BacktestData", "InstData", "load_data", "run", "resolve_universe", "result_digest",
           "np"]
