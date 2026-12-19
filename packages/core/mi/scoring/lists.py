"""Regeln der Ranglisten (Kap. 09) – Regelversion siehe weights.RULES_VERSION.

Jede Liste beschreibt: Kandidaten (Anlageklasse, Bedingungen), Rangwert (gewichtete
Faktor-Scores, nur verfügbare Faktoren), Mindestwert und Horizont. Grundsätze:
* Nur ranglistenfähige Scores (Coverage, Liquidität, Aktualität, Datenqualität) –
  Ausnahme: die Warnliste "verschlechterung" (Coverage-Schwelle gilt trotzdem).
* Keine erzwungenen Einträge: Wer den Mindestwert nicht erreicht, fehlt. Weniger
  als zehn Einträge sind zulässig.
* In schwachen Märkten steigen die Mindestwerte bullischer Listen (+5 Punkte).
* Deterministisch: Sortierung nach Rangwert (6 Nachkommastellen) und Instrument-ID.
"""
from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field

from ..universe import DEFENSIVE_SECTORS

LIST_KINDS = ["top10", "tag", "woche", "langfrist", "value", "growth", "dividende", "qualitaet", "turnaround",
              "defensiv", "etf", "spekulativ", "verschlechterung"]

LIST_LABELS = {
    "top10": "Top 10", "tag": "Tagesliste", "woche": "Wochenliste", "langfrist": "Langfristliste",
    "value": "Value", "growth": "Growth", "dividende": "Dividende", "qualitaet": "Qualität",
    "turnaround": "Turnaround", "defensiv": "Defensiv", "etf": "ETF", "spekulativ": "Spekulativ",
    "verschlechterung": "Verschlechterungen",
}

BULLISH_LISTS = {"top10", "tag", "woche", "growth", "spekulativ", "turnaround"}
WEAK_MARKET_PENALTY = 5.0


@dataclass
class Candidate:
    instrument_id: int
    ticker: str
    name: str
    asset_class: str
    sector: str | None
    total: float | None
    coverage: float
    eligible: bool
    risk: float | None
    confidence: float | None
    components: dict  # Faktor -> {"score", "reason", ...}
    metrics: dict
    prev_total: float | None = None  # Score vor ~7 Tagen
    min_total_90d: float | None = None
    score_id: int | None = None

    def f(self, name: str) -> float | None:
        c = self.components.get(name) or {}
        v = c.get("score")
        return float(v) if v is not None else None


@dataclass
class ListRule:
    kind: str
    description: str
    horizon: str
    min_score: float
    asset_classes: tuple[str, ...]
    weights: dict[str, float]  # Rangwert = gewichteter Mittelwert verfügbarer Faktoren
    required: tuple[str, ...] = ()
    condition: Callable[[Candidate], str | None] | None = None  # gibt Ausschlussgrund zurück
    rank_value: Callable[[Candidate], float | None] | None = None
    requires_eligible: bool = True
    generates_ideas: bool = True
    descending: bool = True
    extra: dict = field(default_factory=dict)


def weighted(c: Candidate, weights: dict[str, float]) -> float | None:
    acc = w_sum = 0.0
    for name, w in weights.items():
        v = c.total if name == "total" else c.f(name)
        if v is None:
            continue
        acc += w * v
        w_sum += w
    return acc / w_sum if w_sum > 0 else None


def _metric_pct(c: Candidate, keys: tuple[str, ...], fraction_below: float) -> float | None:
    """Kennzahl in Prozent. Mit Einheit "%" (F-INSTRUMENT) unverändert, sonst Heuristik:
    Werte unter `fraction_below` gelten als Anteil (0.035 -> 3.5 %)."""
    units = c.metrics.get("units") if isinstance(c.metrics.get("units"), dict) else {}
    for key in keys:
        v = c.metrics.get(key)
        if v is None:
            continue
        try:
            f = float(v)
        except (TypeError, ValueError):
            return None
        if units.get(key) == "%":
            return f
        return f * 100.0 if abs(f) < fraction_below else f
    return None


def _dividend_yield(c: Candidate) -> float | None:
    return _metric_pct(c, ("dividend_yield", "div_yield", "dividendenrendite"), 1.0)


def _payout(c: Candidate) -> float | None:
    return _metric_pct(c, ("payout_ratio", "ausschuettungsquote"), 3.0)


def _cond_dividend(c: Candidate) -> str | None:
    y = _dividend_yield(c)
    if y is None:
        return "Dividendendaten fehlen"
    if y <= 0:
        return "Keine Dividende"
    p = _payout(c)
    if p is not None and p > 80:
        return "Ausschüttungsquote über 80 %"
    return None


def _rank_dividend(c: Candidate) -> float | None:
    y = _dividend_yield(c)
    if y is None:
        return None
    yield_score = max(0.0, min(100.0, y * 20.0))  # 5 % Rendite = 100
    base = weighted(c, {"stability": 0.4, "fundamental": 0.3})
    return None if base is None else (base * 0.7 + yield_score * 0.3)


def _cond_turnaround(c: Candidate) -> str | None:
    if c.total is None or c.min_total_90d is None:
        return "Score-Historie fehlt"
    if c.min_total_90d > 45:
        return "Kein vorheriger Tiefpunkt"
    if c.total - c.min_total_90d < 10:
        return "Verbesserung unter 10 Punkten"
    t = c.f("technical")
    if t is None or t < 55:
        return "Technische Bestätigung fehlt"
    return None


def _cond_defensive(c: Candidate) -> str | None:
    rq = c.f("risk_quality")
    if c.sector in DEFENSIVE_SECTORS or (rq is not None and rq >= 70):
        st = c.f("stability")
        if st is not None and st < 60:
            return "Stabilität zu gering"
        return None
    return "Weder defensiver Sektor noch hohe Risikoqualität"


def _cond_speculative(c: Candidate) -> str | None:
    if c.risk is None or c.risk < 60:
        return "Risiko nicht hoch genug für die Spekulativ-Liste"
    t, g = c.f("technical"), c.f("growth")
    if not ((t is not None and t >= 65) or (g is not None and g >= 70)):
        return "Kein hohes Potenzial (Technik ≥ 65 oder Wachstum ≥ 70)"
    return None


def _rank_speculative(c: Candidate) -> float | None:
    pot = max(v for v in (c.f("technical"), c.f("growth"), 0.0) if v is not None)
    return None if c.total is None else 0.5 * pot + 0.5 * c.total


def _cond_min(factor: str, threshold: float) -> Callable[[Candidate], str | None]:
    def cond(c: Candidate) -> str | None:
        v = c.f(factor)
        if v is None:
            return f"{factor} nicht verfügbar"
        if v < threshold:
            return f"{factor} unter {threshold:.0f}"
        return None

    return cond


def _cond_all(*conds: Callable[[Candidate], str | None]) -> Callable[[Candidate], str | None]:
    def cond(c: Candidate) -> str | None:
        for cd in conds:
            r = cd(c)
            if r:
                return r
        return None

    return cond


def _cond_decline(c: Candidate) -> str | None:
    if c.total is None or c.prev_total is None:
        return "Vergleichsscore fehlt"
    if c.total - c.prev_total > -8:
        return "Keine deutliche Verschlechterung"
    return None


def _rank_decline(c: Candidate) -> float | None:
    if c.total is None or c.prev_total is None:
        return None
    return c.total - c.prev_total  # negativ; aufsteigend sortiert


STOCKS = ("stock",)
FUNDS = ("etf", "fund")
INVESTABLE = ("stock", "etf", "fund")

RULES: dict[str, ListRule] = {
    "top10": ListRule("top10", "Höchste Gesamtscores (mindestens „positiv“) über Aktien und ETFs.", "1m", 70.0,
                      INVESTABLE, {"total": 1.0}),
    "tag": ListRule("tag", "Kurzfristig: Technik, Nachrichten und Stimmung (Technik erforderlich).", "1d", 65.0,
                    STOCKS, {"technical": 0.6, "news": 0.2, "sentiment": 0.2}, required=("technical",),
                    condition=_cond_min("technical", 60)),
    "woche": ListRule("woche", "Mehrtägig: Technik mit Stimmung, Nachrichten und Gesamtscore.", "1w", 62.0,
                      STOCKS, {"technical": 0.5, "sentiment": 0.2, "news": 0.15, "total": 0.15},
                      required=("technical",)),
    "langfrist": ListRule("langfrist", "Langfristig: Fundament, Wachstum, Bewertung, Stabilität, Risikoqualität.",
                          "1y", 65.0, STOCKS, {"fundamental": 0.3, "growth": 0.2, "valuation": 0.2, "stability": 0.15,
                                               "risk_quality": 0.15}, required=("fundamental", "valuation")),
    "value": ListRule("value", "Günstige Bewertung bei solidem Fundament (Bewertung ≥ 65).", "1y", 65.0, STOCKS,
                      {"valuation": 0.6, "fundamental": 0.25, "stability": 0.15}, required=("valuation",),
                      condition=_cond_min("valuation", 65)),
    "growth": ListRule("growth", "Starkes Wachstum (Wachstum ≥ 65) mit fundamentaler und technischer Stütze.", "1y",
                       65.0, STOCKS, {"growth": 0.6, "fundamental": 0.2, "technical": 0.2}, required=("growth",),
                       condition=_cond_min("growth", 65)),
    "dividende": ListRule("dividende", "Dividendenzahler mit tragfähiger Ausschüttung (≤ 80 %) und Stabilität.", "1y",
                          60.0, STOCKS, {}, condition=_cond_dividend, rank_value=_rank_dividend),
    "qualitaet": ListRule("qualitaet", "Hohe Qualität: Fundament ≥ 65 und Stabilität ≥ 60.", "1y", 65.0, STOCKS,
                          {"fundamental": 0.5, "stability": 0.3, "risk_quality": 0.2},
                          condition=_cond_all(_cond_min("fundamental", 65), _cond_min("stability", 60))),
    "turnaround": ListRule("turnaround", "Erholung: Score ≥ 10 Punkte über dem 90-Tage-Tief (≤ 45) mit "
                           "technischer Bestätigung.", "6m", 55.0, STOCKS, {}, condition=_cond_turnaround,
                           rank_value=lambda c: c.total),
    "defensiv": ListRule("defensiv", "Defensive Sektoren oder hohe Risikoqualität bei stabilem Geschäft.", "6m", 60.0,
                         STOCKS, {"risk_quality": 0.4, "stability": 0.35, "total": 0.25}, condition=_cond_defensive),
    "etf": ListRule("etf", "ETFs und Fonds nach Gesamtscore.", "1y", 60.0, FUNDS, {"total": 1.0}),
    "spekulativ": ListRule("spekulativ", "Hohes Risiko (≥ 60) mit hohem Potenzial – nur für risikobereite Anleger.",
                           "3m", 55.0, STOCKS, {}, condition=_cond_speculative, rank_value=_rank_speculative),
    "verschlechterung": ListRule("verschlechterung", "Deutlichste Score-Rückgänge (≥ 8 Punkte in 7 Tagen) – Warnliste.",
                                 "1m", float("-inf"), INVESTABLE, {}, condition=_cond_decline,
                                 rank_value=_rank_decline, requires_eligible=False, generates_ideas=False,
                                 descending=False),
}


@dataclass
class ListResult:
    kind: str
    entries: list[tuple[Candidate, float, list[str]]]  # (Kandidat, Rangwert, Gründe)
    excluded: dict[str, int]  # Grund -> Anzahl
    threshold: float
    notes: list[str]


def _reasons(c: Candidate, rule: ListRule) -> list[str]:
    out: list[str] = []
    if rule.kind == "verschlechterung":
        out.append(f"Score von {c.prev_total:.0f} auf {c.total:.0f} gefallen")
    comps = [(k, v) for k, v in c.components.items() if not k.startswith("_") and v.get("score") is not None]
    comps.sort(key=lambda kv: (-(float(kv[1].get("weight") or 0) * float(kv[1]["score"])), kv[0]))
    for k, v in comps[:3]:
        reason = v.get("reason") or ""
        out.append(f"{v.get('label', k)} {float(v['score']):.0f}: {reason}".strip().rstrip(":"))
    weak = [v for k, v in c.components.items() if not k.startswith("_") and v.get("score") is not None
            and float(v["score"]) < 45]
    for v in weak[:2]:
        out.append(f"Schwäche – {v.get('label')} {float(v['score']):.0f}: {v.get('reason') or ''}".strip())
    if c.coverage < 1.0:
        out.append(f"Datenabdeckung {c.coverage:.0%}")
    return out


def evaluate(rule: ListRule, candidates: list[Candidate], *, max_entries: int, min_coverage: float,
             weak_market: bool) -> ListResult:
    threshold = rule.min_score + (WEAK_MARKET_PENALTY if weak_market and rule.kind in BULLISH_LISTS else 0.0)
    notes: list[str] = []
    if weak_market and rule.kind in BULLISH_LISTS:
        notes.append(f"Schwaches Marktumfeld: Mindestwert auf {threshold:.0f} angehoben")
    excluded: dict[str, int] = {}
    scored: list[tuple[Candidate, float]] = []

    def excl(reason: str) -> None:
        excluded[reason] = excluded.get(reason, 0) + 1

    for c in candidates:
        if c.asset_class not in rule.asset_classes:
            continue
        if rule.requires_eligible and not c.eligible:
            excl("nicht ranglistenfähig")
            continue
        if not rule.requires_eligible and c.coverage < min_coverage:
            excl("Abdeckung zu gering")
            continue
        missing_req = [r for r in rule.required if c.f(r) is None]
        if missing_req:
            excl("Pflichtfaktor fehlt")
            continue
        if rule.condition is not None:
            why = rule.condition(c)
            if why:
                excl(why)
                continue
        value = rule.rank_value(c) if rule.rank_value else weighted(c, rule.weights)
        if value is None:
            excl("Rangwert nicht berechenbar")
            continue
        if rule.descending and value < threshold:
            excl("unter Mindestwert")
            continue
        scored.append((c, round(float(value), 6)))
    sign = -1.0 if rule.descending else 1.0
    scored.sort(key=lambda cv: (sign * cv[1], cv[0].instrument_id))
    entries = [(c, v, _reasons(c, rule)) for c, v in scored[:max_entries]]
    if len(entries) < max_entries and rule.kind != "verschlechterung":
        notes.append(f"Nur {len(entries)} Werte erfüllen die Kriterien – keine erzwungenen Einträge")
    return ListResult(rule.kind, entries, excluded, threshold, notes)
