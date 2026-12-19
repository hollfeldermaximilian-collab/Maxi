"""Ranglistenregeln: Determinismus, weniger als zehn, schwacher Markt, Ausschlüsse (Kap. 09)."""
from __future__ import annotations

import random

from mi.scoring.lists import LIST_KINDS, RULES, Candidate, evaluate
from mi.scoring.types import FACTOR_LABELS, FACTORS


def cand(iid: int, total: float | None, *, eligible: bool = True, coverage: float = 1.0, asset_class: str = "stock",
         factors: dict | None = None, prev_total: float | None = None, min90: float | None = None,
         risk: float | None = 40.0, metrics: dict | None = None, sector: str | None = "Technologie") -> Candidate:
    vals = factors if factors is not None else {f: total for f in FACTORS}
    comps = {f: {"label": FACTOR_LABELS[f], "score": v, "weight": 10, "reason": "t"} for f, v in vals.items()}
    return Candidate(instrument_id=iid, ticker=f"T{iid}", name=f"Test {iid}", asset_class=asset_class, sector=sector,
                     total=total, coverage=coverage, eligible=eligible, risk=risk, confidence=0.8, components=comps,
                     metrics=metrics or {}, prev_total=prev_total, min_total_90d=min90)


def test_all_list_kinds_have_documented_rules():
    assert set(LIST_KINDS) == set(RULES)
    for k in LIST_KINDS:
        assert RULES[k].description and RULES[k].horizon


def test_fewer_than_ten_allowed_and_note_stored():
    cands = [cand(i, 80 - i * 5) for i in range(1, 8)]  # 75, 70, 65, ...
    res = evaluate(RULES["top10"], cands, max_entries=10, min_coverage=0.7, weak_market=False)
    assert [c.instrument_id for c, _, _ in res.entries] == [1, 2]  # nur >= 70
    assert any("keine erzwungenen Einträge" in n for n in res.notes)
    assert res.excluded.get("unter Mindestwert") == 5


def test_weak_market_raises_threshold_and_can_return_empty():
    cands = [cand(i, 72) for i in range(1, 5)]
    res = evaluate(RULES["top10"], cands, max_entries=10, min_coverage=0.7, weak_market=True)
    assert res.entries == [] and res.threshold == 75
    assert any("Schwaches Marktumfeld" in n for n in res.notes)


def test_deterministic_with_ties_and_shuffled_input():
    cands = [cand(i, 80.0) for i in range(1, 15)] + [cand(99, 90.0)]
    orders = []
    for seed in range(5):
        c2 = cands[:]
        random.Random(seed).shuffle(c2)
        res = evaluate(RULES["top10"], c2, max_entries=10, min_coverage=0.7, weak_market=False)
        orders.append([c.instrument_id for c, _, _ in res.entries])
    assert all(o == orders[0] for o in orders)
    assert orders[0] == [99, 1, 2, 3, 4, 5, 6, 7, 8, 9]  # Gleichstand -> Instrument-ID aufsteigend


def test_ineligible_and_low_coverage_excluded():
    cands = [cand(1, 95, eligible=False), cand(2, 85), cand(3, 99, coverage=0.5, eligible=False)]
    res = evaluate(RULES["top10"], cands, max_entries=10, min_coverage=0.7, weak_market=False)
    assert [c.instrument_id for c, _, _ in res.entries] == [2]
    assert res.excluded["nicht ranglistenfähig"] == 2


def test_required_factor_missing():
    f = {k: 80 for k in FACTORS}
    f["technical"] = None
    res = evaluate(RULES["tag"], [cand(1, 80, factors=f)], max_entries=10, min_coverage=0.7, weak_market=False)
    assert res.entries == [] and res.excluded.get("Pflichtfaktor fehlt") == 1


def test_etf_list_only_funds():
    cands = [cand(1, 80, asset_class="etf"), cand(2, 90, asset_class="stock"), cand(3, 70, asset_class="fund")]
    res = evaluate(RULES["etf"], cands, max_entries=10, min_coverage=0.7, weak_market=False)
    assert [c.instrument_id for c, _, _ in res.entries] == [1, 3]


def test_decline_list_ascending_and_without_eligibility():
    cands = [cand(1, 50, prev_total=70, eligible=False), cand(2, 60, prev_total=64),
             cand(3, 40, prev_total=65), cand(4, 50, prev_total=70, coverage=0.4)]
    res = evaluate(RULES["verschlechterung"], cands, max_entries=10, min_coverage=0.7, weak_market=False)
    assert [c.instrument_id for c, _, _ in res.entries] == [3, 1]  # -25, -20; Nr. 2 nur -4; Nr. 4 Abdeckung
    assert RULES["verschlechterung"].generates_ideas is False


def test_value_list_condition():
    good = {k: 70 for k in FACTORS}
    bad = {**good, "valuation": 50}
    res = evaluate(RULES["value"], [cand(1, 70, factors=good), cand(2, 70, factors=bad)], max_entries=10,
                   min_coverage=0.7, weak_market=False)
    assert [c.instrument_id for c, _, _ in res.entries] == [1]


def test_dividend_requires_metric_and_payout():
    ok = cand(1, 70, metrics={"dividend_yield": 4.0, "payout_ratio": 50})
    high_payout = cand(2, 70, metrics={"dividend_yield": 6.0, "payout_ratio": 120})
    no_data = cand(3, 70)
    res = evaluate(RULES["dividende"], [ok, high_payout, no_data], max_entries=10, min_coverage=0.7, weak_market=False)
    assert [c.instrument_id for c, _, _ in res.entries] == [1]


def test_reasons_include_factor_explanations():
    res = evaluate(RULES["top10"], [cand(1, 80)], max_entries=10, min_coverage=0.7, weak_market=False)
    reasons = res.entries[0][2]
    assert reasons and any("80" in r for r in reasons)
