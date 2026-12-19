"""Regelsprache für Strategien: Validierung (Whitelist) und kausale Auswertung.

Bedingung: {"left": Operand, "op": "<"|"<="|">"|">="|"crosses_above"|"crosses_below", "right": Operand}
Operand:   {"ind": <Indikator>, "params": {...}}  oder  {"value": <Zahl>}

Indikatoren (alle kausal, nur Werte bis einschließlich der Signalkerze):
  close open high low volume
  sma(n) ema(n) rsi(n=14) macd/macd_signal/macd_hist(fast=12, slow=26, signal=9)
  bb_upper/bb_mid/bb_lower(n=20, k=2) atr(n=14) momentum(n) [Rendite in %]
  highest(n)/lowest(n) [Hoch/Tief der VORHERIGEN n Schlusskurse – für Ausbrüche]
  avg_volume(n=20) volatility(n=252) [% p. a.] drawdown(n=252) [% unter Hoch]
"""
from __future__ import annotations

import copy
import hashlib
import json
from datetime import date
from typing import Any

import pandas as pd

from . import indicators as ind

OPS = {"<", "<=", ">", ">=", "crosses_above", "crosses_below"}
REBALANCE = {"daily", "weekly", "monthly"}

INDICATORS: dict[str, dict[str, Any]] = {
    "close": {"label": "Schlusskurs", "params": {}},
    "open": {"label": "Eröffnung", "params": {}},
    "high": {"label": "Hoch", "params": {}},
    "low": {"label": "Tief", "params": {}},
    "volume": {"label": "Volumen", "params": {}},
    "sma": {"label": "SMA", "params": {"n": (20, 1, 500)}},
    "ema": {"label": "EMA", "params": {"n": (20, 1, 500)}},
    "rsi": {"label": "RSI", "params": {"n": (14, 2, 100)}},
    "macd": {"label": "MACD", "params": {"fast": (12, 2, 100), "slow": (26, 3, 200), "signal": (9, 2, 50)}},
    "macd_signal": {"label": "MACD-Signal", "params": {"fast": (12, 2, 100), "slow": (26, 3, 200), "signal": (9, 2, 50)}},
    "macd_hist": {"label": "MACD-Histogramm", "params": {"fast": (12, 2, 100), "slow": (26, 3, 200), "signal": (9, 2, 50)}},
    "bb_upper": {"label": "Bollinger oben", "params": {"n": (20, 2, 200), "k": (2.0, 0.5, 5.0)}},
    "bb_mid": {"label": "Bollinger Mitte", "params": {"n": (20, 2, 200), "k": (2.0, 0.5, 5.0)}},
    "bb_lower": {"label": "Bollinger unten", "params": {"n": (20, 2, 200), "k": (2.0, 0.5, 5.0)}},
    "atr": {"label": "ATR", "params": {"n": (14, 2, 100)}},
    "momentum": {"label": "Momentum %", "params": {"n": (126, 1, 504)}},
    "highest": {"label": "Hoch der letzten n", "params": {"n": (20, 1, 504)}},
    "lowest": {"label": "Tief der letzten n", "params": {"n": (20, 1, 504)}},
    "avg_volume": {"label": "Ø Volumen", "params": {"n": (20, 1, 252)}},
    "volatility": {"label": "Volatilität % p. a.", "params": {"n": (252, 20, 756)}},
    "drawdown": {"label": "Abstand zum Hoch %", "params": {"n": (252, 2, 756)}},
}

DEFAULT_CONFIG: dict[str, Any] = {
    "universe": {"membership": None, "asset_class": None, "instrument_ids": None, "include_inactive": True},
    "start": None,
    "end": None,
    "benchmark_instrument_id": None,
    "rebalance": "weekly",
    "entry": {"mode": "all", "conditions": []},
    "exit": {"mode": "any", "conditions": []},
    "ranking": None,
    "filters": {"min_score": None, "fundamental": []},
    "max_positions": 10,
    "initial_capital": 100_000.0,
    "base_currency": "EUR",
    "costs": {"fee_bps": 5.0, "fee_fixed": 1.0, "slippage_bps": 5.0, "spread_bps": 5.0},
    "max_adv_pct": 5.0,
    "require_volume": True,
    "risk_free_rate": 0.0,
    "grid": None,
}

FUNDAMENTAL_METRICS = {"pe", "eps", "revenue", "net_income", "dividend_yield", "roe", "debt_to_equity",
                       "revenue_growth", "operating_margin", "net_margin", "free_cash_flow", "book_value_per_share"}
MEMBERSHIPS = {"DAX", "MDAX", "SDAX", "TecDAX", "EURO STOXX 50", "S&P 500", "NASDAQ 100", "Dow Jones"}
ASSET_CLASSES = {"stock", "etf", "fund", "index", "crypto", "commodity", "fx", "bond"}


class ConfigError(ValueError):
    def __init__(self, problems: list[str]):
        super().__init__("; ".join(problems))
        self.problems = problems


def _num(v: Any) -> float | None:
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    return None


def _validate_operand(op: Any, where: str, problems: list[str]) -> dict | None:
    if not isinstance(op, dict):
        problems.append(f"{where}: Operand fehlt")
        return None
    if "value" in op:
        v = _num(op.get("value"))
        if v is None:
            problems.append(f"{where}: Wert muss eine Zahl sein")
            return None
        return {"value": v}
    name = op.get("ind")
    if name not in INDICATORS:
        problems.append(f"{where}: unbekannter Indikator {name!r}")
        return None
    spec = INDICATORS[name]["params"]
    params_in = op.get("params") or {}
    if not isinstance(params_in, dict):
        problems.append(f"{where}: Parameter ungültig")
        return None
    unknown = set(params_in) - set(spec)
    if unknown:
        problems.append(f"{where}: unbekannte Parameter {sorted(unknown)} für {name}")
    params = {}
    for p, (default, lo, hi) in spec.items():
        raw = params_in.get(p, default)
        v = _num(raw)
        if v is None or not (lo <= v <= hi):
            problems.append(f"{where}: Parameter {p} muss zwischen {lo} und {hi} liegen")
            continue
        params[p] = int(v) if isinstance(default, int) else float(v)
    if name.startswith("macd") and params.get("fast", 0) >= params.get("slow", 1):
        problems.append(f"{where}: MACD fast muss kleiner als slow sein")
    return {"ind": name, "params": params}


def _validate_conditions(block: Any, where: str, default_mode: str, problems: list[str]) -> dict:
    if block is None:
        return {"mode": default_mode, "conditions": []}
    if not isinstance(block, dict):
        problems.append(f"{where}: muss ein Objekt sein")
        return {"mode": default_mode, "conditions": []}
    mode = block.get("mode", default_mode)
    if mode not in ("all", "any"):
        problems.append(f"{where}.mode muss 'all' oder 'any' sein")
        mode = default_mode
    conds = []
    raw = block.get("conditions") or []
    if not isinstance(raw, list) or len(raw) > 12:
        problems.append(f"{where}: höchstens 12 Bedingungen")
        raw = raw[:12] if isinstance(raw, list) else []
    for i, c in enumerate(raw):
        w = f"{where}[{i}]"
        if not isinstance(c, dict):
            problems.append(f"{w}: Bedingung ungültig")
            continue
        op = c.get("op")
        if op not in OPS:
            problems.append(f"{w}: Operator {op!r} nicht erlaubt")
        left = _validate_operand(c.get("left"), f"{w}.left", problems)
        right = _validate_operand(c.get("right"), f"{w}.right", problems)
        if left is not None and "value" in left:
            problems.append(f"{w}: linke Seite muss ein Indikator sein")
        if left and right and op in OPS:
            conds.append({"left": left, "op": op, "right": right})
    return {"mode": mode, "conditions": conds}


def validate_config(cfg: dict | None) -> dict:
    """Prüft und normalisiert eine Strategiekonfiguration. Wirft ConfigError mit allen Problemen."""
    problems: list[str] = []
    cfg = copy.deepcopy(cfg or {})
    unknown = set(cfg) - set(DEFAULT_CONFIG) - {"name", "description"}
    if unknown:
        problems.append(f"Unbekannte Felder: {sorted(unknown)}")
    out: dict[str, Any] = copy.deepcopy(DEFAULT_CONFIG)

    uni = cfg.get("universe") or {}
    if not isinstance(uni, dict):
        problems.append("universe muss ein Objekt sein")
        uni = {}
    out["universe"]["membership"] = uni.get("membership")
    if out["universe"]["membership"] is not None and out["universe"]["membership"] not in MEMBERSHIPS:
        problems.append(f"Unbekannter Index {out['universe']['membership']!r}")
    out["universe"]["asset_class"] = uni.get("asset_class")
    if out["universe"]["asset_class"] is not None and out["universe"]["asset_class"] not in ASSET_CLASSES:
        problems.append(f"Unbekannte Anlageklasse {out['universe']['asset_class']!r}")
    ids = uni.get("instrument_ids")
    if ids is not None:
        if not isinstance(ids, list) or not all(isinstance(x, int) and not isinstance(x, bool) for x in ids) or len(ids) > 500:
            problems.append("instrument_ids muss eine Liste mit höchstens 500 Ganzzahlen sein")
        else:
            out["universe"]["instrument_ids"] = sorted(set(ids))
    out["universe"]["include_inactive"] = bool(uni.get("include_inactive", True))
    if not (out["universe"]["membership"] or out["universe"]["asset_class"] or out["universe"]["instrument_ids"]):
        problems.append("Universum fehlt (Index, Anlageklasse oder Instrumentliste)")

    for key in ("start", "end"):
        v = cfg.get(key)
        if v is None:
            continue
        try:
            out[key] = date.fromisoformat(str(v)[:10]).isoformat()
        except ValueError:
            problems.append(f"{key} ist kein gültiges Datum (JJJJ-MM-TT)")
    if out["start"] and out["end"] and out["start"] >= out["end"]:
        problems.append("start muss vor end liegen")

    b = cfg.get("benchmark_instrument_id")
    if b is not None and (not isinstance(b, int) or isinstance(b, bool)):
        problems.append("benchmark_instrument_id muss eine Ganzzahl sein")
    else:
        out["benchmark_instrument_id"] = b

    rb = cfg.get("rebalance", out["rebalance"])
    if rb not in REBALANCE:
        problems.append("rebalance muss daily, weekly oder monthly sein")
    else:
        out["rebalance"] = rb

    out["entry"] = _validate_conditions(cfg.get("entry"), "entry", "all", problems)
    out["exit"] = _validate_conditions(cfg.get("exit"), "exit", "any", problems)

    rk = cfg.get("ranking")
    if rk is not None:
        if not isinstance(rk, dict) or rk.get("by", "momentum") not in ("momentum",):
            problems.append("ranking.by unterstützt derzeit nur 'momentum'")
        else:
            lb, tn = _num(rk.get("lookback", 126)), _num(rk.get("top_n", 5))
            if lb is None or not (5 <= lb <= 504):
                problems.append("ranking.lookback muss zwischen 5 und 504 liegen")
            if tn is None or not (1 <= tn <= 50):
                problems.append("ranking.top_n muss zwischen 1 und 50 liegen")
            if lb is not None and tn is not None:
                out["ranking"] = {"by": "momentum", "lookback": int(lb), "top_n": int(tn)}
    if not out["entry"]["conditions"] and out["ranking"] is None:
        problems.append("Mindestens eine Einstiegsbedingung oder ein Ranking ist erforderlich")

    flt = cfg.get("filters") or {}
    ms = flt.get("min_score") if isinstance(flt, dict) else None
    if ms is not None:
        v = _num(ms)
        if v is None or not (0 <= v <= 100):
            problems.append("filters.min_score muss zwischen 0 und 100 liegen")
        else:
            out["filters"]["min_score"] = v
    fund = flt.get("fundamental", []) if isinstance(flt, dict) else []
    for i, f in enumerate(fund or []):
        if not isinstance(f, dict) or f.get("metric") not in FUNDAMENTAL_METRICS or f.get("op") not in {"<", "<=", ">", ">="} \
                or _num(f.get("value")) is None:
            problems.append(f"filters.fundamental[{i}] ungültig (erlaubt: {sorted(FUNDAMENTAL_METRICS)})")
            continue
        out["filters"]["fundamental"].append({"metric": f["metric"], "op": f["op"], "value": float(f["value"])})

    for key, lo, hi in (("max_positions", 1, 100), ("initial_capital", 100, 1e10), ("max_adv_pct", 0.01, 100),
                        ("risk_free_rate", -0.05, 0.2)):
        if key in cfg:
            v = _num(cfg[key])
            if v is None or not (lo <= v <= hi):
                problems.append(f"{key} muss zwischen {lo} und {hi} liegen")
            else:
                out[key] = int(v) if key == "max_positions" else v
    if "require_volume" in cfg:
        out["require_volume"] = bool(cfg["require_volume"])
    bc = cfg.get("base_currency", "EUR")
    if not isinstance(bc, str) or len(bc) != 3 or not bc.isalpha():
        problems.append("base_currency muss ein ISO-Währungscode sein")
    else:
        out["base_currency"] = bc.upper()

    costs = cfg.get("costs") or {}
    if not isinstance(costs, dict):
        problems.append("costs muss ein Objekt sein")
        costs = {}
    for k in ("fee_bps", "fee_fixed", "slippage_bps", "spread_bps"):
        if k in costs:
            v = _num(costs[k])
            if v is None or not (0 <= v <= 1000):
                problems.append(f"costs.{k} muss zwischen 0 und 1000 liegen")
            else:
                out["costs"][k] = v
    unknown_c = set(costs) - set(DEFAULT_CONFIG["costs"])
    if unknown_c:
        problems.append(f"Unbekannte Kostenfelder: {sorted(unknown_c)}")

    grid = cfg.get("grid")
    if grid:
        out["grid"] = _validate_grid(grid, out, problems)

    if problems:
        raise ConfigError(problems)
    return out


def _get_path(obj: Any, path: str) -> Any:
    cur = obj
    for part in path.split("."):
        if isinstance(cur, list):
            if not part.isdigit() or int(part) >= len(cur):
                raise KeyError(path)
            cur = cur[int(part)]
        elif isinstance(cur, dict):
            if part not in cur:
                raise KeyError(path)
            cur = cur[part]
        else:
            raise KeyError(path)
    return cur


def set_path(obj: Any, path: str, value: Any) -> None:
    parts = path.split(".")
    cur = obj
    for part in parts[:-1]:
        cur = cur[int(part)] if isinstance(cur, list) else cur[part]
    last = parts[-1]
    if isinstance(cur, list):
        cur[int(last)] = value
    else:
        cur[last] = value


def _validate_grid(grid: Any, cfg: dict, problems: list[str]) -> dict | None:
    if not isinstance(grid, dict) or not grid or len(grid) > 3:
        problems.append("grid: 1 bis 3 Parameterpfade erwartet")
        return None
    out = {}
    combos = 1
    for path, values in grid.items():
        try:
            current = _get_path(cfg, path)
        except KeyError:
            problems.append(f"grid: Pfad {path!r} existiert nicht")
            continue
        if _num(current) is None:
            problems.append(f"grid: {path!r} ist kein Zahlenparameter")
            continue
        if not isinstance(values, list) or not (1 <= len(values) <= 10) or any(_num(v) is None for v in values):
            problems.append(f"grid: {path!r} braucht 1–10 Zahlenwerte")
            continue
        out[path] = [float(v) if isinstance(current, float) else int(v) for v in values]
        combos *= len(values)
    if combos > 60:
        problems.append("grid: höchstens 60 Kombinationen")
    return out or None


def config_hash(cfg: dict) -> str:
    return hashlib.sha256(json.dumps(cfg, sort_keys=True, default=str).encode()).hexdigest()


# --------------------------------------------------------------------------- Auswertung
def operand_series(df: pd.DataFrame, op: dict, cache: dict) -> pd.Series:
    """Berechnet einen Operanden als Serie (kausal). `df`: open/high/low/close/volume (bereinigt)."""
    if "value" in op:
        return pd.Series(op["value"], index=df.index, dtype=float)
    name, p = op["ind"], op.get("params", {})
    key = (name, tuple(sorted(p.items())))
    if key in cache:
        return cache[key]
    c = df["close"]
    if name in ("close", "open", "high", "low", "volume"):
        s = df[name].astype(float)
    elif name == "sma":
        s = ind.sma(c, p["n"])
    elif name == "ema":
        s = ind.ema(c, p["n"])
    elif name == "rsi":
        s = ind.rsi(c, p["n"])
    elif name.startswith("macd"):
        m = ind.macd(c, p["fast"], p["slow"], p["signal"])
        s = m[{"macd": "macd", "macd_signal": "signal", "macd_hist": "hist"}[name]]
    elif name.startswith("bb_"):
        b = ind.bollinger(c, p["n"], p["k"])
        s = b[name[3:]]
    elif name == "atr":
        s = ind.atr(df, p["n"])
    elif name == "momentum":
        s = ind.momentum(c, p["n"])
    elif name == "highest":
        s = ind.highest(c.shift(1), p["n"])
    elif name == "lowest":
        s = ind.lowest(c.shift(1), p["n"])
    elif name == "avg_volume":
        s = df["volume"].astype(float).rolling(p["n"], min_periods=p["n"]).mean()
    elif name == "volatility":
        s = ind.volatility(c, p["n"])
    elif name == "drawdown":
        s = ind.drawdown_from_high(c, p["n"])
    else:  # pragma: no cover - durch Validierung ausgeschlossen
        raise ValueError(name)
    s = s.astype(float)
    cache[key] = s
    return s


def condition_series(df: pd.DataFrame, cond: dict, cache: dict) -> pd.Series:
    left = operand_series(df, cond["left"], cache)
    right = operand_series(df, cond["right"], cache)
    op = cond["op"]
    valid = left.notna() & right.notna()
    if op == "<":
        r = left < right
    elif op == "<=":
        r = left <= right
    elif op == ">":
        r = left > right
    elif op == ">=":
        r = left >= right
    elif op == "crosses_above":
        r = (left > right) & (left.shift(1) <= right.shift(1))
        valid &= left.shift(1).notna() & right.shift(1).notna()
    else:  # crosses_below
        r = (left < right) & (left.shift(1) >= right.shift(1))
        valid &= left.shift(1).notna() & right.shift(1).notna()
    return (r & valid).fillna(False).astype(bool)


def block_series(df: pd.DataFrame, block: dict, cache: dict) -> pd.Series | None:
    conds = block.get("conditions") or []
    if not conds:
        return None
    parts = [condition_series(df, c, cache) for c in conds]
    out = parts[0]
    for p in parts[1:]:
        out = (out & p) if block.get("mode", "all") == "all" else (out | p)
    return out


def warmup_bars(cfg: dict) -> int:
    """Anzahl Kerzen, die Indikatoren zur Aufwärmung benötigen (für Datenabruf vor Start)."""
    need = 1
    for block in (cfg["entry"], cfg["exit"]):
        for c in block["conditions"]:
            for side in ("left", "right"):
                p = c[side].get("params", {}) if "ind" in c[side] else {}
                need = max(need, int(max(p.values(), default=1)) * (3 if c[side].get("ind", "").startswith(("macd", "ema", "rsi")) else 1) + 2)
    if cfg.get("ranking"):
        need = max(need, cfg["ranking"]["lookback"] + 2)
    return need


def describe_operand(op: dict) -> str:
    if "value" in op:
        v = op["value"]
        return f"{v:g}".replace(".", ",")
    label = INDICATORS[op["ind"]]["label"]
    p = op.get("params") or {}
    if not p:
        return label
    return f"{label}({', '.join(f'{v:g}' for v in p.values())})"


OP_TEXT = {"<": "<", "<=": "≤", ">": ">", ">=": "≥", "crosses_above": "kreuzt nach oben", "crosses_below": "kreuzt nach unten"}


def describe_condition(c: dict) -> str:
    return f"{describe_operand(c['left'])} {OP_TEXT[c['op']]} {describe_operand(c['right'])}"
