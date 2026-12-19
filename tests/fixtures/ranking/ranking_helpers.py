"""Gemeinsame Hilfen der Ranking-Tests (F-RANKING). SYNTHETISCHE Testdaten.

Faktor-Lieferanten anderer Fachbereiche werden per monkeypatch ersetzt, damit die Tests
unabhängig davon laufen, ob diese Module bereits existieren.
"""
from __future__ import annotations

import importlib
from datetime import timedelta

from mi.models import utcnow
from mi.scoring import factors as factor_mod
from mi.scoring.types import FACTORS, FactorScore
from mi.testing import make_bars, make_instrument, make_quote

GROUPS: dict[tuple[str, str], list[str]] = {}
for _f, (_m, _a, _multi) in factor_mod.SOURCES.items():
    GROUPS.setdefault((_m, _a), []).append(_f)


def all_factors(v: float) -> dict[str, float]:
    return {f: v for f in FACTORS}


def fake_resolver(table: dict[int, dict[str, float | None]], *, broken: set[str] | None = None):
    """table: instrument_id -> {faktor: score|None}. broken: Module, die eine Ausnahme werfen."""
    broken = broken or set()

    def resolve(module: str, attr: str):
        keys = GROUPS[(module, attr)]
        multi = factor_mod.SOURCES[keys[0]][2]

        def fn(db, iid):
            if module in broken:
                raise RuntimeError("Testfehler im Lieferanten")
            vals = table.get(iid, {})
            if multi:
                return {k: FactorScore(score=float(vals[k]), reason=f"Test {k}",
                                       metrics=[{"name": f"test_{k}", "value": vals[k], "source": "test"}])
                        for k in keys if vals.get(k) is not None}
            v = vals.get(keys[0])
            return None if v is None else FactorScore(score=float(v), reason=f"Test {keys[0]}", metrics=[
                {"name": f"test_{keys[0]}", "value": v, "source": "test"}])

        return fn

    return resolve


def install_factors(monkeypatch, table, *, broken: set[str] | None = None) -> None:
    monkeypatch.setattr(factor_mod, "_resolve", fake_resolver(table, broken=broken))


def isolate_optional(monkeypatch, *, risk_issues: list[dict] | None = None) -> None:
    """Optionale Lieferanten (Technik-Snapshot, DCF, Makro-Regime, Risikoprüfung) neutralisieren."""
    for mod, attr, value in (("mi.analytics.technical", "snapshot", lambda db, iid, *a, **k: None),
                             ("mi.analytics.fundamental", "snapshot", lambda db, iid, *a, **k: None),
                             ("mi.macro.regime", "current", lambda db, *a, **k: None),
                             ("mi.risk.checks", "pre_publication",
                              lambda db, iid, value, portfolio_id=None: list(risk_issues or []))):
        try:
            m = importlib.import_module(mod)
        except ImportError:
            continue
        monkeypatch.setattr(m, attr, value, raising=False)


def seed_instrument(db, ticker: str, *, n_bars: int = 260, seed: int = 1, closes: list[float] | None = None,
                    fresh: bool = True, asset_class: str = "stock", sector: str | None = "Technologie",
                    drift: float = 0.0003):
    inst = make_instrument(db, ticker, asset_class=asset_class, sector=sector)
    bars = make_bars(db, inst, n_bars, seed=seed, closes=closes, drift=drift)
    last = bars[-1].close
    when = utcnow() if fresh else utcnow() - timedelta(days=12)
    make_quote(db, inst, last, reference_close=bars[-2].close, event_time=when, provider="testprov",
               license="licensed")
    return inst


def seed_universe(db, scores: list[float | dict], **kw):
    """Je Eintrag ein Instrument; float -> alle Faktoren mit diesem Wert, dict -> einzelne Faktoren."""
    table: dict[int, dict] = {}
    insts = []
    for i, s in enumerate(scores):
        inst = seed_instrument(db, f"R{i:02d}.DE", seed=100 + i, **kw)
        table[inst.id] = all_factors(s) if not isinstance(s, dict) else s
        insts.append(inst)
    return insts, table
