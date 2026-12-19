"""Gesamtscore 0–100 (Kap. 09).

    Score    = Σ(w_i · s_i) / Σ(w_i)            über verfügbare Faktoren
    Coverage = Σ verfügbare Gewichte / Σ alle Gewichte

* Keine neutrale Imputation fehlender Faktoren.
* Coverage < Schwelle (Standard 70 %) -> nicht ranglistenfähig.
* Risiko, Konfidenz und Datenqualität werden getrennt ausgewiesen.
* Der Score ist KEINE Erfolgswahrscheinlichkeit.
"""
from __future__ import annotations

import logging
import math
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from ..config import get_settings
from ..data import read
from ..models import Bar, Instrument, Quarantine, Quote, Score, utcnow
from ..util import clean, num
from . import factors as factor_mod
from .types import FACTOR_LABELS, FACTORS, FactorScore, rating_for
from .weights import ScoreModel, ensure_version

log = logging.getLogger(__name__)

SCORABLE_CLASSES = ("stock", "etf", "fund")
DISCLAIMER = "Der Score ist eine regelbasierte Einordnung und keine Erfolgswahrscheinlichkeit."
FRESH_STATUSES = {"live", "verzoegert", "schluss"}


@dataclass
class Aggregate:
    total: float | None
    coverage: float
    available_weight: float
    total_weight: float
    components: dict[str, dict]
    confidence: float | None
    missing: list[str] = field(default_factory=list)


def aggregate(factors: dict[str, FactorScore | None], weights: dict[str, float],
              missing_reasons: dict[str, str] | None = None) -> Aggregate:
    """Reine Rechenfunktion – deterministisch, ohne Datenbank."""
    missing_reasons = missing_reasons or {}
    total_w = sum(float(weights.get(f, 0.0)) for f in FACTORS if float(weights.get(f, 0.0)) > 0)
    avail_w = 0.0
    acc = 0.0
    conf_acc = 0.0
    components: dict[str, dict] = {}
    missing: list[str] = []
    for f in FACTORS:
        w = float(weights.get(f, 0.0))
        fs = factors.get(f)
        if fs is None:
            components[f] = {"label": FACTOR_LABELS[f], "score": None, "weight": w, "available": False,
                             "reason": missing_reasons.get(f, "Daten nicht verfügbar"), "metrics": [],
                             "confidence": None, "as_of": None, "contribution": None}
            if w > 0:
                missing.append(f)
            continue
        s = float(fs.score)
        components[f] = {"label": FACTOR_LABELS[f], "score": round(s, 2), "weight": w, "available": True,
                         "reason": fs.reason, "metrics": clean(fs.metrics), "confidence": round(fs.confidence, 3),
                         "as_of": fs.as_of, "contribution": None}
        if w > 0:
            avail_w += w
            acc += w * s
            conf_acc += w * fs.confidence
    total = (acc / avail_w) if avail_w > 0 else None
    coverage = (avail_w / total_w) if total_w > 0 else 0.0
    if total is not None:
        for f in FACTORS:
            c = components[f]
            if c["available"] and c["weight"] > 0:
                c["contribution"] = round(c["weight"] * c["score"] / avail_w, 3)
    confidence = (conf_acc / avail_w) * coverage if avail_w > 0 else None
    return Aggregate(total=None if total is None else round(total, 4), coverage=round(coverage, 6),
                     available_weight=avail_w, total_weight=total_w, components=components,
                     confidence=None if confidence is None else round(confidence, 4), missing=missing)


# --------------------------------------------------------------------------- Hilfen
def _avg_daily_volume(db: Session, inst: Instrument, q: Quote | None) -> float | None:
    if q is not None and q.avg_volume_20d:
        return float(q.avg_volume_20d)
    vols = db.scalars(select(Bar.volume).where(Bar.instrument_id == inst.id, Bar.interval == "1d",
                                                Bar.complete.is_(True)).order_by(Bar.ts.desc()).limit(20)).all()
    vols = [float(v) for v in vols if v is not None]
    return sum(vols) / len(vols) if len(vols) >= 5 else None


def _realized_vol(db: Session, inst_id: int) -> float | None:
    df = read.bars(db, inst_id, "1d", limit=61, complete_only=True)
    if len(df) < 21:
        return None
    rets = df["close"].pct_change().dropna()
    sd = float(rets.std())
    return None if math.isnan(sd) else sd * math.sqrt(252)


def liquidity_eur(db: Session, inst: Instrument, q: Quote | None) -> tuple[float | None, str | None]:
    """Ø Tagesumsatz in EUR (Volumen × Kurs × FX). Gibt (Wert, Hinweis) zurück."""
    price = q.price if q is not None else None
    if price is None:
        price = read.last_price(db, inst.id)
    vol = _avg_daily_volume(db, inst, q)
    if price is None or vol is None:
        return None, "Umsatzdaten fehlen"
    ccy = (q.currency if q is not None and q.currency else inst.currency) or "EUR"
    fx = read.fx_rate(db, ccy, "EUR")
    if fx is None:
        return None, f"Wechselkurs {ccy}/EUR fehlt"
    return vol * float(price) * fx, None


def data_quality(db: Session, inst: Instrument, q: Quote | None, qview: dict, collected_errors: int) -> tuple[float, list[str]]:
    """0..1 – Aktualität, Qualitätsflags, Quarantäne, Historienlänge, Lieferantenfehler."""
    dq = 1.0
    notes: list[str] = []
    status = qview["freshness"]["status"]
    if status == "keine_quelle":
        dq -= 0.6
        notes.append("Kein Kurs verfügbar")
    elif status == "veraltet":
        dq -= 0.4
        notes.append("Kursdaten veraltet")
    elif status == "demo" and not get_settings().DEMO_MODE:
        dq -= 0.6
        notes.append("Nur Demo-Daten")
    flags = list(q.quality_flags or []) if q is not None else []
    if flags:
        dq -= min(0.3, 0.1 * len(flags))
        notes.append("Qualitätsmarkierungen: " + ", ".join(map(str, flags)))
    open_q = db.scalar(select(func.count(Quarantine.id)).where(Quarantine.instrument_id == inst.id,
                                                               Quarantine.resolved_at.is_(None))) or 0
    if open_q:
        dq -= 0.3
        notes.append(f"{open_q} Datensätze in Quarantäne")
    n_bars = db.scalar(select(func.count()).select_from(Bar).where(Bar.instrument_id == inst.id, Bar.interval == "1d")) or 0
    if n_bars < 200:
        dq -= 0.2
        notes.append(f"Kurze Kurshistorie ({n_bars} Tage)")
    if collected_errors:
        dq -= min(0.3, 0.1 * collected_errors)
        notes.append("Fehler in Analysequellen")
    return round(max(0.0, min(1.0, dq)), 3), notes


def _risk(agg: Aggregate, vol: float | None) -> tuple[float | None, str]:
    rq = agg.components.get("risk_quality", {})
    if rq.get("available"):
        return round(100.0 - float(rq["score"]), 2), "risikoqualitaet"
    if vol is not None:
        # Annualisierte Volatilität 50 % -> Risiko 100; linear, gedeckelt
        return round(min(100.0, vol * 200.0), 2), "volatilitaet_60t"
    return None, "nicht_verfuegbar"


def fundamental_metrics(db: Session, inst: Instrument) -> tuple[dict, dict]:
    """Kennzahlen (KGV, Dividendenrendite, Ausschüttungsquote …) für den Screener-Snapshot.

    Optional über F-INSTRUMENT; fehlt das Modul oder liegen keine Daten vor -> leer.
    Rückgabe: (Werte, Einheiten).
    """
    if inst.asset_class != "stock":
        return {}, {}
    try:
        from ..analytics import fundamental as fmod  # F-INSTRUMENT

        fd = fmod.load(db, inst.id)
        if not fd.annual and not fd.ttm:
            return {}, {}
        price_ctx = getattr(getattr(fmod, "service", None), "_price_context", None)
        if callable(price_ctx):
            ratios = fmod.compute_ratios(fd, price_ctx(db, inst, fd), fmod.classify(inst))["ratios"]
        else:
            ratios = (fmod.snapshot(db, inst.id) or {}).get("ratios") or {}
    except Exception as exc:  # Modul fehlt, Datenfehler
        log.debug("Fundamentalkennzahlen für %s nicht verfügbar: %s", inst.ticker, exc)
        return {}, {}
    vals, units = {}, {}
    for key, r in (ratios or {}).items():
        if not isinstance(r, dict):
            continue
        v = num(r.get("value"))
        if v is not None:
            vals[str(key)] = v
            units[str(key)] = r.get("unit")
    return vals, units


def _metrics_snapshot(inst: Instrument, qview: dict, agg: Aggregate, liq: float | None, vol: float | None,
                      extra: tuple[dict, dict] | None = None) -> dict:
    m: dict = {
        "price": qview.get("price"), "change_pct": qview.get("change_pct"), "market_cap": qview.get("market_cap"),
        "avg_volume_20d": qview.get("avg_volume_20d"), "currency": qview.get("currency"),
        "high_52w": qview.get("high_52w"), "low_52w": qview.get("low_52w"),
        "sector": inst.sector, "asset_class": inst.asset_class, "country": inst.country,
        "memberships": list(inst.memberships or []), "liquidity_eur": liq, "volatility_60d": vol,
        "freshness_status": qview["freshness"]["status"],
    }
    for f, c in agg.components.items():
        m[f"factor.{f}"] = c["score"]
        for met in c.get("metrics") or []:
            name, val = met.get("name"), met.get("value")
            if name and num(val) is not None and name not in m:
                m[str(name)] = num(val)
    if extra:
        vals, units = extra
        for k, v in vals.items():
            m.setdefault(k, v)
        m["units"] = units
    return clean(m)


# --------------------------------------------------------------------------- Berechnung
def compute_score(db: Session, inst: Instrument, model: ScoreModel | None = None, *,
                  now: datetime | None = None, collected: factor_mod.Collected | None = None) -> Score:
    """Berechnet und speichert den Score eines Instruments (setzt is_latest)."""
    model = model or ensure_version(db)
    now = now or utcnow()
    col = collected or factor_mod.collect(db, inst.id)
    agg = aggregate(col.factors, model.weights, col.missing)
    q = db.get(Quote, inst.id)
    qview = read.quote_view(q, inst)
    liq, liq_note = liquidity_eur(db, inst, q)
    vol = _realized_vol(db, inst.id)
    dq, dq_notes = data_quality(db, inst, q, qview, len(col.errors))
    risk, risk_basis = _risk(agg, vol)

    reasons: list[str] = []
    if agg.coverage < model.min_coverage:
        reasons.append(f"Abdeckung {agg.coverage:.0%} unter Schwelle {model.min_coverage:.0%}")
    if agg.total is None:
        reasons.append("Keine Faktoren verfügbar")
    status = qview["freshness"]["status"]
    fresh_ok = status in FRESH_STATUSES or (status == "demo" and get_settings().DEMO_MODE)
    if not fresh_ok:
        reasons.append(f"Kursdaten nicht aktuell ({qview['freshness']['label']})")
    min_liq = float(model.params.get("min_avg_volume_eur", 1_000_000))
    if liq is None:
        reasons.append(f"Liquidität nicht prüfbar ({liq_note})")
    elif liq < min_liq:
        reasons.append(f"Zu geringe Liquidität (Ø {liq:,.0f} EUR/Tag)".replace(",", "."))
    if dq < 0.5:
        reasons.append("Unzureichende Datenqualität")
    eligible = not reasons

    components = clean(agg.components)
    meta = {
        "coverage_detail": {"available_weight": agg.available_weight, "total_weight": agg.total_weight,
                            "missing": agg.missing},
        "ineligible_reasons": reasons, "data_quality_notes": dq_notes, "risk_basis": risk_basis,
        "provider_errors": col.errors, "disclaimer": DISCLAIMER,
        "quote": {"price": qview.get("price"), "freshness": qview["freshness"]},
    }
    components["_meta"] = clean(meta)

    db.execute(update(Score).where(Score.instrument_id == inst.id, Score.is_latest.is_(True)).values(is_latest=False))
    row = Score(instrument_id=inst.id, as_of=now, total=agg.total, rating=rating_for(agg.total),
                coverage=agg.coverage, eligible=eligible, components=components, risk=risk,
                confidence=agg.confidence, data_quality=dq, score_version=model.version, is_latest=True,
                metrics=_metrics_snapshot(inst, qview, agg, liq, vol, fundamental_metrics(db, inst)))
    db.add(row)
    db.flush()
    return row


def scorable_instruments(db: Session, instrument_ids: list[int] | None = None) -> list[Instrument]:
    q = select(Instrument).where(Instrument.active.is_(True), Instrument.asset_class.in_(SCORABLE_CLASSES))
    if instrument_ids:
        q = q.where(Instrument.id.in_(instrument_ids))
    return list(db.scalars(q.order_by(Instrument.id)))


def compute_all(db: Session, instrument_ids: list[int] | None = None, *, now: datetime | None = None,
                heartbeat=None) -> dict:
    model = ensure_version(db)
    now = now or utcnow()
    n = n_ok = n_elig = 0
    for inst in scorable_instruments(db, instrument_ids):
        n += 1
        try:
            with db.begin_nested():
                s = compute_score(db, inst, model, now=now)
            n_ok += 1
            n_elig += int(s.eligible)
        except Exception as exc:  # ein fehlerhaftes Instrument stoppt nicht den Lauf
            log.exception("Score für %s fehlgeschlagen: %s", inst.ticker, exc)
        if heartbeat and n % 25 == 0:
            heartbeat()
    return {"instruments": n, "scored": n_ok, "eligible": n_elig, "score_version": model.version}


def score_history(db: Session, instrument_id: int, days: int = 120) -> list[dict]:
    since = utcnow() - timedelta(days=days)
    rows = db.execute(select(Score.as_of, Score.total, Score.coverage, Score.score_version, Score.rating)
                      .where(Score.instrument_id == instrument_id, Score.as_of >= since).order_by(Score.as_of)).all()
    # je Kalendertag den letzten Wert
    by_day: dict = {}
    for r in rows:
        by_day[r.as_of.date()] = r
    return [{"as_of": r.as_of, "total": r.total, "coverage": r.coverage, "score_version": r.score_version,
             "rating": r.rating} for r in by_day.values()]


def prune_history(db: Session, keep_days: int = 14) -> int:
    """Behält ältere Scores nur als letzten Wert je Tag (Aufbewahrung)."""
    cutoff = utcnow() - timedelta(days=keep_days)
    rows = db.execute(select(Score.id, Score.instrument_id, Score.as_of).where(Score.as_of < cutoff,
                                                                              Score.is_latest.is_(False))).all()
    keep: dict = {}
    for r in rows:
        k = (r.instrument_id, r.as_of.date())
        if k not in keep or r.as_of > keep[k][1]:
            keep[k] = (r.id, r.as_of)
    keep_ids = {v[0] for v in keep.values()}
    drop = [r.id for r in rows if r.id not in keep_ids]
    for i in range(0, len(drop), 500):
        db.execute(Score.__table__.delete().where(Score.id.in_(drop[i:i + 500])))
    return len(drop)
