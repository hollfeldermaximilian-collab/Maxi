"""Prognosearchiv, Auswertung, Kalibrierung und Erfolgsbilanz (Kap. 10/16).

* Archivierte Prognosen sind unveränderlich (nur status/evaluated_at/outcome werden
  bei der Auswertung gesetzt; siehe mi/models_ranking.py).
* Die Auswertung ist generisch für jede `source` (idea, ranking, quelle, …) und liest
  Richtung/Ziel/Stop/Horizont aus `expectation`:
    direction: long|up|outperform|short|down|underperform
    target | target_low/target_high, stop_low/stop_high (optional), probability (optional)
* Rechnung auf bereinigten Tageskursen relativ zum Kurs bei Erstellung (split-sicher).
* Fehlschläge bleiben sichtbar; es wird nichts gelöscht.
"""
from __future__ import annotations

import math
from collections import defaultdict
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import settings_store
from ..data import read
from ..models import Idea, IdeaVersion, Instrument, Prediction, Ranking, utcnow
from ..util import clean, num
from .lists import LIST_LABELS, RULES

HORIZON_CAL_DAYS = {"1d": 1, "1w": 7, "1m": 30, "3m": 91, "6m": 182, "1y": 365, "5y": 1826}
UP = {"long", "up", "outperform", "bullish", "steigt"}
DOWN = {"short", "down", "underperform", "bearish", "faellt"}
NEUTRAL_BAND_PCT = 0.25
MISSING_DATA_GRACE = timedelta(days=10)

# Benchmarks: (Instrument-Ticker-Kandidaten, Namenskandidaten)
BENCHMARKS = {
    "de": (["^GDAXI", "DAX"], ["DAX"]),
    "us": (["^GSPC", "SPX", "S&P500"], ["S&P 500"]),
    "eu": (["^STOXX50E", "SX5E"], ["EURO STOXX 50"]),
    "gb": (["^FTSE", "UKX"], ["FTSE 100"]),
    "jp": (["^N225"], ["Nikkei 225"]),
    "hk": (["^HSI"], ["Hang Seng"]),
    "world": (["^990100-USD-STRD", "MSCIWORLD"], ["MSCI World"]),
}


def _bench_region(inst: Instrument) -> str:
    mic = (inst.mic or "").upper()
    ccy = (inst.currency or "").upper()
    if mic in {"XETR", "XFRA"} or (inst.country == "Deutschland" and ccy == "EUR"):
        return "de"
    if mic in {"XNYS", "XNAS", "ARCX", "BATS"} or ccy == "USD":
        return "us"
    if ccy == "GBP" or mic == "XLON":
        return "gb"
    if ccy == "JPY":
        return "jp"
    if ccy == "HKD":
        return "hk"
    if ccy == "EUR":
        return "eu"
    return "world"


def benchmark_for(db: Session, inst: Instrument) -> Instrument | None:
    for region in (_bench_region(inst), "world"):
        tickers, names = BENCHMARKS[region]
        for t in tickers:
            b = db.scalar(select(Instrument).where(Instrument.ticker == t))
            if b is not None:
                return b
        for n in names:
            b = db.scalar(select(Instrument).where(Instrument.asset_class == "index",
                                                   func.lower(Instrument.name) == n.lower()))
            if b is not None:
                return b
    return None


def _score_bucket(total: float | None) -> str | None:
    if total is None:
        return None
    if total >= 90:
        return "90–100"
    if total >= 80:
        return "80–89"
    if total >= 70:
        return "70–79"
    if total >= 60:
        return "60–69"
    return "<60"


# --------------------------------------------------------------------------- Archivieren
def archive_idea(db: Session, idea: Idea, ver: IdeaVersion, *, now: datetime | None = None) -> Prediction | None:
    now = now or utcnow()
    for p in db.scalars(select(Prediction).where(Prediction.source == "idea", Prediction.ref_id == idea.id)):
        if (p.expectation or {}).get("version") == ver.version:
            return p
    d = ver.data or {}
    inst = db.get(Instrument, idea.instrument_id)
    bench = benchmark_for(db, inst) if inst else None
    score = d.get("score") or {}
    exp = {
        "direction": "long", "version": ver.version, "list_kind": idea.list_kind,
        "entry_low": (d.get("entry_zone") or {}).get("low"), "entry_high": (d.get("entry_zone") or {}).get("high"),
        "target_low": (d.get("target_range") or {}).get("low"), "target_high": (d.get("target_range") or {}).get("high"),
        "stop_low": (d.get("stop_range") or {}).get("low"), "stop_high": (d.get("stop_range") or {}).get("high"),
        "score_total": score.get("total"), "score_bucket": _score_bucket(score.get("total")),
        "rank": (d.get("ranking") or {}).get("rank"), "crv": d.get("crv"),
    }
    prob = d.get("probability") or {}
    if prob.get("status") == "kalibriert" and prob.get("probability") is not None:
        exp["probability"] = prob.get("probability")
    p = Prediction(source="idea", ref_id=idea.id, instrument_id=idea.instrument_id, created_at=now,
                   horizon=idea.horizon, due_at=now + timedelta(days=HORIZON_CAL_DAYS[idea.horizon]),
                   start_price=float(ver.price), expectation=clean(exp),
                   benchmark_instrument_id=bench.id if bench else None,
                   benchmark_start=read.last_price(db, bench.id) if bench else None,
                   model_version=score.get("score_version"), status="offen")
    db.add(p)
    db.flush()
    return p


def archive_ranking(db: Session, ranking: Ranking, *, now: datetime | None = None) -> int:
    """Archiviert die Einträge einer veröffentlichten Rangliste (einmal je Tag, Liste und Instrument)."""
    now = now or utcnow()
    if ranking.locked:
        return 0
    rule = RULES[ranking.list_kind]
    day_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    existing = {(p.instrument_id, (p.expectation or {}).get("list_kind")) for p in db.scalars(
        select(Prediction).where(Prediction.source == "ranking", Prediction.created_at >= day_start))}
    n = 0
    for e in ranking.entries:
        if (e.instrument_id, ranking.list_kind) in existing:
            continue
        price = read.last_price(db, e.instrument_id)
        inst = db.get(Instrument, e.instrument_id)
        if price is None or inst is None:
            continue
        bench = benchmark_for(db, inst)
        sc_total = None
        try:
            from .read import latest_score_row

            row = latest_score_row(db, e.instrument_id)
            sc_total = row.total if row else None
        except Exception:
            pass
        exp = {"direction": "underperform" if ranking.list_kind == "verschlechterung" else "outperform",
               "list_kind": ranking.list_kind, "rank": e.rank, "rank_score": e.rank_score,
               "ranking_id": ranking.id, "score_total": sc_total, "score_bucket": _score_bucket(sc_total)}
        db.add(Prediction(source="ranking", ref_id=e.id, instrument_id=e.instrument_id, created_at=now,
                          horizon=rule.horizon, due_at=now + timedelta(days=HORIZON_CAL_DAYS[rule.horizon]),
                          start_price=float(price), expectation=clean(exp),
                          benchmark_instrument_id=bench.id if bench else None,
                          benchmark_start=read.last_price(db, bench.id) if bench else None,
                          model_version=ranking.model_version, status="offen"))
        n += 1
    db.flush()
    return n


# --------------------------------------------------------------------------- Auswerten
def _path(db: Session, instrument_id: int, start: datetime, end: datetime):
    """Bereinigte Tageskerzen ab Erstellung; Basis = letzter Schluss vor/bei Erstellung."""
    df = read.bars(db, instrument_id, "1d", start=start - timedelta(days=10), end=end + timedelta(days=1),
                   adjusted=True, complete_only=True)
    if df.empty:
        return None, None
    before = df[df.index <= start]
    after = df[df.index > start]
    if before.empty:
        return None, None
    base = float(before["close"].iloc[-1])
    return base, after[after.index <= end]


def _bench_return(db: Session, p: Prediction) -> float | None:
    if not p.benchmark_instrument_id:
        return None
    base, path = _path(db, p.benchmark_instrument_id, p.created_at, p.due_at)
    if base is None or path is None or path.empty:
        return None
    return float(path["close"].iloc[-1]) / base - 1.0


def _direction(v) -> str:
    """Richtung generisch lesen: Text (long/up/outperform…) oder Zahl (+1/-1, F-NEWS)."""
    if isinstance(v, bool):
        return "long" if v else "short"
    if isinstance(v, (int, float)):
        return "short" if v < 0 else "long"
    t = str(v or "long").strip().lower()
    try:
        return "short" if float(t) < 0 else "long"
    except ValueError:
        return t


def evaluate_prediction(db: Session, p: Prediction, *, now: datetime | None = None) -> bool:
    """Wertet eine fällige Prognose aus. Gibt True zurück, wenn ausgewertet."""
    now = now or utcnow()
    if p.status != "offen" or p.due_at > now:
        return False
    exp = p.expectation or {}
    base, path = _path(db, p.instrument_id, p.created_at, p.due_at)
    covered = path is not None and not path.empty and path.index[-1] >= p.due_at - timedelta(days=4)
    if not covered:
        if now - p.due_at < MISSING_DATA_GRACE:
            return False
        p.status = "neutral"
        p.evaluated_at = now
        p.outcome = {"reason": "Kursdaten für den Auswertungszeitraum fehlen", "evaluable": False}
        return True
    direction = _direction(exp.get("direction"))
    up = direction not in DOWN
    start = float(p.start_price)
    closes = path["close"] / base
    highs = path["high"].fillna(path["close"]) / base
    lows = path["low"].fillna(path["close"]) / base
    ret = float(closes.iloc[-1]) - 1.0
    bench = _bench_return(db, p)
    excess = (ret - bench) if bench is not None else None

    def ratio(*keys: str) -> float | None:
        for key in keys:
            v = num(exp.get(key))
            if v is not None and v > 0 and start > 0:
                return v / start
        return None

    t_lo = ratio("target_low", "target", "target_price")
    s_hi = ratio("stop_high", "stop", "stop_price")
    ignored: list[str] = []
    # Plausibilität (v. a. für automatisch erkannte Kursaussagen): Ziel/Stop müssen zur Richtung passen
    # und dürfen nicht absurd weit entfernt sein (z. B. andere Währung/Einheit) – sonst nur Richtung werten.
    if t_lo is not None and ((up and t_lo <= 1.0) or (not up and t_lo >= 1.0) or not 0.1 <= t_lo <= 10):
        t_lo = None
        ignored.append("Ziel passt nicht zu Richtung/Kursniveau – nur Richtung gewertet")
    if s_hi is not None and ((up and s_hi >= 1.0) or (not up and s_hi <= 1.0) or not 0.1 <= s_hi <= 10):
        s_hi = None
        ignored.append("Stop passt nicht zu Richtung/Kursniveau – ignoriert")
    hit, hit_date = None, None
    for ts in path.index:
        lo, hi = float(lows.loc[ts]), float(highs.loc[ts])
        if up:
            if s_hi is not None and lo <= s_hi:
                hit, hit_date = "stop", ts
                break
            if t_lo is not None and hi >= t_lo:
                hit, hit_date = "ziel", ts
                break
        else:
            if s_hi is not None and hi >= s_hi:
                hit, hit_date = "stop", ts
                break
            if t_lo is not None and lo <= t_lo:
                hit, hit_date = "ziel", ts
                break
    if hit == "ziel":
        status = "treffer"
    elif hit == "stop":
        status = "fehler"
    elif t_lo is not None:
        # Ziel nicht erreicht: Fehler, wenn der Kurs gegen die Erwartung lief, sonst neutral
        signed = ret if up else -ret
        status = "fehler" if signed < -NEUTRAL_BAND_PCT / 100 else "neutral"
    else:
        measure = excess if (excess is not None and direction in {"outperform", "underperform"}) else ret
        signed = measure if up else -measure
        if abs(signed) < NEUTRAL_BAND_PCT / 100:
            status = "neutral"
        else:
            status = "treffer" if signed > 0 else "fehler"
    p.status = status
    p.evaluated_at = now
    p.outcome = clean({
        "return_pct": round(ret * 100, 4), "benchmark_return_pct": None if bench is None else round(bench * 100, 4),
        "excess_pct": None if excess is None else round(excess * 100, 4), "hit": hit, "hit_date": hit_date,
        "max_gain_pct": round((float(highs.max()) - 1) * 100, 4), "max_loss_pct": round((float(lows.min()) - 1) * 100, 4),
        "end_close_adj": float(path["close"].iloc[-1]), "base_close_adj": base, "evaluable": True,
        "direction": "up" if up else "down", "notes": ignored,
        "method": "bereinigte Tageskurse, relativ zum Schluss vor Erstellung",
    })
    return True


def evaluate_due(db: Session, *, now: datetime | None = None, limit: int = 2000, source: str | None = None) -> dict:
    now = now or utcnow()
    q = select(Prediction).where(Prediction.status == "offen", Prediction.due_at <= now)
    if source:
        q = q.where(Prediction.source == source)
    counts: dict[str, int] = defaultdict(int)
    waiting = 0
    for p in db.scalars(q.order_by(Prediction.due_at, Prediction.id).limit(limit)):
        if evaluate_prediction(db, p, now=now):
            counts[p.status] += 1
        else:
            waiting += 1
    db.flush()
    return {"evaluated": sum(counts.values()), "by_status": dict(counts), "waiting_for_data": waiting}


# --------------------------------------------------------------------------- Statistik & Kalibrierung
def _wilson(k: int, n: int, z: float = 1.96) -> tuple[float, float]:
    if n == 0:
        return 0.0, 1.0
    ph = k / n
    den = 1 + z * z / n
    centre = (ph + z * z / (2 * n)) / den
    half = z * math.sqrt(ph * (1 - ph) / n + z * z / (4 * n * n)) / den
    return max(0.0, centre - half), min(1.0, centre + half)


def calibration_status(db: Session, list_kind: str, horizon: str) -> dict:
    """Kalibrierung gilt als validiert, wenn genug ausgewertete Ideen vorliegen und die Trefferquote
    aus dem älteren Teil (70 %) den jüngeren Teil (30 %) besser als ein Münzwurf vorhersagt
    (Brier < 0,25) und um höchstens 10 Prozentpunkte abweicht."""
    min_n = int((settings_store.get("scoring") or {}).get("calibration_min_samples", 50))
    rows = [p for p in db.scalars(select(Prediction).where(Prediction.source == "idea", Prediction.horizon == horizon,
                                                           Prediction.status.in_(("treffer", "fehler")))
                                  .order_by(Prediction.created_at, Prediction.id))
            if (p.expectation or {}).get("list_kind") == list_kind]
    n = len(rows)
    if n < min_n:
        return {"status": "nicht_kalibriert", "n": n, "min_samples": min_n,
                "hint": f"{n} von mindestens {min_n} ausgewerteten Ideen – keine Wahrscheinlichkeitsangabe"}
    y = [1.0 if p.status == "treffer" else 0.0 for p in rows]
    cut = int(n * 0.7)
    p_train = sum(y[:cut]) / cut
    test = y[cut:]
    brier = sum((p_train - v) ** 2 for v in test) / len(test)
    test_rate = sum(test) / len(test)
    ok = brier < 0.25 and abs(p_train - test_rate) <= 0.10
    k = int(sum(y))
    lo, hi = _wilson(k, n)
    res = {"n": n, "brier_out_of_sample": round(brier, 4), "train_rate": round(p_train, 4),
           "test_rate": round(test_rate, 4), "min_samples": min_n}
    if not ok:
        return {**res, "status": "nicht_kalibriert",
                "hint": "Trefferquote außerhalb der Stichprobe nicht stabil – keine Wahrscheinlichkeitsangabe"}
    return {**res, "status": "kalibriert", "probability": round(k / n, 4), "ci95": [round(lo, 4), round(hi, 4)],
            "hint": "Empirische Trefferquote (Ziel vor Stop) vergleichbarer Ideen; keine Garantie"}


def _group_key(p: Prediction, group: str) -> str:
    exp = p.expectation or {}
    if group == "source_key":
        return str(exp.get("source_key") or exp.get("source") or "unbekannt")
    if group == "horizon":
        return p.horizon
    if group == "list_kind":
        return str(exp.get("list_kind") or "-")
    return f"{exp.get('list_kind') or '-'}|{p.horizon}"


def stats(db: Session, *, source: str | None = None, list_kind: str | None = None, horizon: str | None = None,
          group: str = "list_horizon", since: datetime | None = None) -> dict:
    q = select(Prediction)
    if source:
        q = q.where(Prediction.source == source)
    if horizon:
        q = q.where(Prediction.horizon == horizon)
    if since:
        q = q.where(Prediction.created_at >= since)
    rows = [p for p in db.scalars(q.order_by(Prediction.created_at))
            if not list_kind or (p.expectation or {}).get("list_kind") == list_kind]
    groups: dict[tuple[str, str], dict] = {}
    buckets: dict[str, dict] = defaultdict(lambda: {"n": 0, "treffer": 0})
    failures = []
    for p in rows:
        key = (p.source, _group_key(p, group))
        g = groups.setdefault(key, {"source": p.source, "group": key[1], "n": 0, "offen": 0, "treffer": 0,
                                    "fehler": 0, "neutral": 0, "returns": [], "excess": []})
        g["n"] += 1
        g[p.status] = g.get(p.status, 0) + 1
        out = p.outcome or {}
        if p.status in ("treffer", "fehler", "neutral") and out.get("evaluable", True):
            if out.get("return_pct") is not None:
                g["returns"].append(float(out["return_pct"]))
            if out.get("excess_pct") is not None:
                g["excess"].append(float(out["excess_pct"]))
        if p.status in ("treffer", "fehler"):
            b = (p.expectation or {}).get("score_bucket") or "ohne Score"
            buckets[b]["n"] += 1
            buckets[b]["treffer"] += int(p.status == "treffer")
        if p.status == "fehler":
            failures.append(p)
    items = []
    for g in sorted(groups.values(), key=lambda x: (x["source"], x["group"])):
        decided = g["treffer"] + g["fehler"]
        rets, exc = g.pop("returns"), g.pop("excess")
        lo, hi = _wilson(g["treffer"], decided)
        parts = g["group"].split("|")
        g.update({
            "label": " · ".join([LIST_LABELS.get(parts[0], parts[0])] + parts[1:]),
            "hit_rate": round(g["treffer"] / decided, 4) if decided else None,
            "hit_rate_ci95": [round(lo, 4), round(hi, 4)] if decided else None,
            "avg_return_pct": round(sum(rets) / len(rets), 4) if rets else None,
            "median_return_pct": round(sorted(rets)[len(rets) // 2], 4) if rets else None,
            "avg_excess_pct": round(sum(exc) / len(exc), 4) if exc else None,
            "evaluated": len(rets),
        })
        items.append(g)
    reliability = [{"bucket": b, "n": v["n"], "hit_rate": round(v["treffer"] / v["n"], 4) if v["n"] else None}
                   for b, v in sorted(buckets.items())]
    failures.sort(key=lambda p: p.evaluated_at or p.created_at, reverse=True)
    insts = {i.id: i for i in db.scalars(select(Instrument).where(
        Instrument.id.in_({p.instrument_id for p in failures[:25]})))} if failures else {}
    fail_items = [prediction_to_dict(p, insts.get(p.instrument_id)) for p in failures[:25]]
    total_decided = sum(i["treffer"] + i["fehler"] for i in items)
    total_hits = sum(i["treffer"] for i in items)
    return clean({
        "items": items, "reliability": reliability, "recent_failures": fail_items,
        "totals": {"n": len(rows), "offen": sum(i["offen"] for i in items), "treffer": total_hits,
                   "fehler": sum(i["fehler"] for i in items), "neutral": sum(i["neutral"] for i in items),
                   "hit_rate": round(total_hits / total_decided, 4) if total_decided else None},
        "method": ("Ideen: Treffer = Ziel vor Stop erreicht, Fehler = Stop zuerst bzw. Kurs gegen die Erwartung; "
                   "Ranglisten: Treffer = Mehrrendite gegenüber Benchmark > 0 bis Fälligkeit. Neutral = "
                   "innerhalb ±0,25 % oder ohne auswertbare Kursdaten."),
    })


def prediction_to_dict(p: Prediction, inst: Instrument | None = None) -> dict:
    return clean({
        "id": p.id, "source": p.source, "ref_id": p.ref_id, "instrument_id": p.instrument_id,
        "ticker": inst.ticker if inst else None, "name": inst.name if inst else None,
        "created_at": p.created_at, "horizon": p.horizon, "due_at": p.due_at, "start_price": p.start_price,
        "expectation": p.expectation, "benchmark_instrument_id": p.benchmark_instrument_id,
        "model_version": p.model_version, "status": p.status, "evaluated_at": p.evaluated_at, "outcome": p.outcome,
    })
