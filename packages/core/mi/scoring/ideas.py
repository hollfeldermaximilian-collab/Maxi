"""Investmentideen (Kap. 10).

Aus Ranglisteneinträgen entstehen regelbasierte Ideen mit Einstiegszone, modellierter
Zielspanne, Stopspanne, Horizont, CRV, Treibern, Quellen, Invalidierung und
Szenarien (bull/base/bear). Wahrscheinlichkeiten werden nur angegeben, wenn die
Kalibrierung für Liste und Horizont validiert ist. Jede inhaltliche Änderung erzeugt
eine neue, unveränderliche Version (`idea_versions`); Statuswechsel werden im
Statusverlauf (`idea_status_events`) protokolliert. Vor der Veröffentlichung prüft
der Risikomanager (mi.risk.checks.pre_publication, falls vorhanden).

Quellen/Treiber aus Medien (CONTRACTS §10): nur Inhalte mit Seriosität ≥
`credibility.min_score_for_signals`; Video/Social/Forum-Inhalte gelten nie als Fakt.
"""
from __future__ import annotations

import logging
import math
from datetime import datetime, timedelta
from decimal import Decimal

import pandas as pd
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import settings_store
from ..config import get_settings
from ..data import read
from ..models import Evidence, Idea, IdeaVersion, Instrument, Quarantine, Quote, Ranking, Score, utcnow
from ..models_ranking import IdeaStatusEvent
from ..util import clean, iso
from .calculator import position_size
from .lists import LIST_LABELS, RULES
from .types import RATING_LABELS

log = logging.getLogger(__name__)

settings_store.register_defaults("scoring", {
    "min_crv": 1.5,  # Ideen mit geringerem Chance-Risiko-Verhältnis werden nicht veröffentlicht
    "reference_capital_eur": 10_000,  # Referenzdepot für die Risikoprüfung vor Veröffentlichung
    "reference_risk_fraction": 0.01,
    "material_change_pct": 2.0,  # Änderung von Einstieg/Ziel/Stop ab der eine neue Version entsteht
    "calibration_min_samples": 50,
})

HORIZON_CAL_DAYS = {"1d": 1, "1w": 7, "1m": 30, "3m": 91, "6m": 182, "1y": 365, "5y": 1826}
HORIZON_TRADING_DAYS = {"1d": 1, "1w": 5, "1m": 21, "3m": 63, "6m": 126, "1y": 252, "5y": 1260}
HORIZON_LABELS = {"1d": "1 Tag", "1w": "1 Woche", "1m": "1 Monat", "3m": "3 Monate", "6m": "6 Monate",
                  "1y": "1 Jahr", "5y": "5 Jahre"}
STOP_ATR_MULT = {"1d": 0.75, "1w": 1.25, "1m": 2.0, "3m": 2.5, "6m": 3.0, "1y": 3.5, "5y": 4.0}
STATUSES = ("aktiv", "in_pruefung", "zurueckgezogen", "abgelaufen")
TERMINAL = {"zurueckgezogen", "abgelaufen"}
ALLOWED_MANUAL = {
    "aktiv": {"in_pruefung", "zurueckgezogen"},
    "in_pruefung": {"aktiv", "zurueckgezogen"},
}
OPINION_MEDIA = {"video", "youtube", "podcast", "forum", "social", "reddit", "blog", "newsletter"}
DISCLAIMER = ("Regelbasierte Investmentidee – keine Anlageberatung. Zielspannen sind modellierte Szenarien, "
              "keine Prognosegarantie; Verluste bis zum Totalverlust sind möglich.")


def _min_credibility() -> float:
    try:
        cfg = settings_store.get("credibility") or {}
    except Exception:
        return 0.0
    try:
        return float(cfg.get("min_score_for_signals", 0) or 0)
    except (TypeError, ValueError):
        return 0.0


# --------------------------------------------------------------------------- Technische Eingaben
def _atr(df: pd.DataFrame, n: int = 14) -> float | None:
    if len(df) < n + 1:
        return None
    h, low, c = df["high"], df["low"], df["close"]
    prev = c.shift(1)
    tr = pd.concat([(h - low), (h - prev).abs(), (low - prev).abs()], axis=1).max(axis=1).iloc[1:].dropna()
    if len(tr) < n:
        return None
    atr = float(tr.iloc[:n].mean())
    for v in tr.iloc[n:]:
        atr = (atr * (n - 1) + float(v)) / n  # Wilder-Glättung
    return atr if atr == atr else None


def _find_number(d: dict, *keys: str) -> float | None:
    for k in keys:
        v = d.get(k)
        if isinstance(v, bool):
            continue
        if isinstance(v, (int, float)) and v == v:
            return float(v)
        if isinstance(v, dict):
            for kk in ("value", "last"):
                vv = v.get(kk)
                if isinstance(vv, (int, float)) and not isinstance(vv, bool) and vv == vv:
                    return float(vv)
    return None


def technical_inputs(db: Session, instrument_id: int, price: float) -> dict:
    """ATR, Unterstützung/Widerstand, SMA20, Einstiegsstatus – bevorzugt aus der Technik-Bibliothek."""
    out: dict = {"atr": None, "support": None, "resistance": None, "entry_status": None, "basis": "regelbasiert"}
    snap = None
    try:
        from ..analytics import technical  # F-INSTRUMENT

        fn = getattr(technical, "snapshot", None)
        snap = fn(db, instrument_id) if callable(fn) else None
    except Exception as exc:  # Modul fehlt oder keine Daten
        log.debug("Technik-Snapshot nicht verfügbar: %s", exc)
    if isinstance(snap, dict):
        inds = snap.get("indicators") if isinstance(snap.get("indicators"), dict) else {}
        out["atr"] = _find_number(snap, "atr", "atr14", "atr_14") or _find_number(inds, "atr", "atr14", "atr_14")
        es = snap.get("entry_status")
        if isinstance(es, dict):
            es = es.get("status")
        out["entry_status"] = es if isinstance(es, str) else None
        levels = snap.get("support_resistance") or snap.get("levels") or []
        sups: list[float] = []
        ress: list[float] = []
        if isinstance(levels, dict):
            sups = [float(x) for x in levels.get("support", []) if isinstance(x, (int, float))]
            ress = [float(x) for x in levels.get("resistance", []) if isinstance(x, (int, float))]
        elif isinstance(levels, list):
            for lv in levels:
                if not isinstance(lv, dict):
                    continue
                p = lv.get("price")
                if not isinstance(p, (int, float)):
                    continue
                kind = str(lv.get("kind") or lv.get("type") or "")
                if kind.startswith("sup") or (not kind and p < price):
                    sups.append(float(p))
                elif kind.startswith("res") or (not kind and p > price):
                    ress.append(float(p))
        below = [s for s in sups if s < price]
        above = [r for r in ress if r > price]
        out["support"] = max(below) if below else None
        out["resistance"] = min(above) if above else None
        out["basis"] = "technische_analyse"
    df = read.bars(db, instrument_id, "1d", limit=120, complete_only=True)
    if out["atr"] is None and not df.empty:
        out["atr"] = _atr(df)
    if not df.empty and len(df) >= 20:
        tail = df.tail(20)
        if out["support"] is None:
            lo = float(tail["low"].min())
            out["support"] = lo if lo < price else None
        if out["resistance"] is None:
            hi = float(tail["high"].max())
            out["resistance"] = hi if hi > price else None
        out["sma20"] = float(tail["close"].mean())
    rets = df["close"].pct_change().dropna() if not df.empty else pd.Series(dtype=float)
    out["daily_vol"] = float(rets.tail(60).std()) if len(rets) >= 20 else None
    return out


def _fair_value(db: Session, instrument_id: int) -> float | None:
    try:
        from ..analytics import fundamental  # F-INSTRUMENT

        snap = fundamental.snapshot(db, instrument_id)
    except Exception:
        return None
    if not isinstance(snap, dict):
        return None
    dcf = snap.get("dcf") if isinstance(snap.get("dcf"), dict) else {}
    return _find_number(dcf, "fair_value_per_share", "value_per_share", "per_share") or _find_number(snap, "fair_value")


# --------------------------------------------------------------------------- Idee berechnen
def _r(x: float | None, price: float) -> float | None:
    if x is None:
        return None
    digits = 2 if price >= 1 else 4
    return round(float(x), digits)


def _risk_class(risk: float | None) -> str:
    if risk is None:
        return "unbekannt"
    if risk < 35:
        return "niedrig"
    if risk < 60:
        return "mittel"
    if risk < 80:
        return "hoch"
    return "sehr_hoch"


def _metric_allowed(m: dict, min_cred: float) -> bool:
    cred = m.get("credibility")
    if cred is not None:
        try:
            if float(cred) < min_cred:
                return False
        except (TypeError, ValueError):
            return False
    return True


def _drivers(score: Score) -> tuple[list[str], list[str]]:
    comps = {k: v for k, v in (score.components or {}).items() if not k.startswith("_")}
    pos, neg = [], []
    for k, c in sorted(comps.items(),
                       key=lambda kv: (-(float(kv[1].get("weight") or 0) * float(kv[1].get("score") or 0)), kv[0])):
        if c.get("score") is None:
            if float(c.get("weight") or 0) > 0:
                neg.append(f"Datenlücke: {c.get('label', k)} – {c.get('reason') or 'nicht verfügbar'}")
            continue
        s = float(c["score"])
        reason = (c.get("reason") or "").strip()
        txt = f"{c.get('label', k)} {s:.0f}/100" + (f" – {reason}" if reason else "")
        if s >= 60:
            pos.append(txt)
        elif s < 45:
            neg.append(txt)
    return pos[:5], neg[:5]


def _sources(db: Session, score: Score, inst: Instrument, q: Quote | None, now: datetime) -> tuple[list[dict], list[int]]:
    sources: list[dict] = []
    ev_ids: list[int] = []
    if q is not None and q.provider:
        ev = Evidence(kind="quote", ref=f"quote:{inst.id}", source=q.provider, as_of=q.event_time, created_at=now,
                      payload=clean({"price": q.price, "currency": q.currency, "license": q.license,
                                     "delay_minutes": q.delay_minutes}))
        db.add(ev)
        db.flush()
        ev_ids.append(ev.id)
        sources.append({"label": f"Kurs ({q.provider})", "kind": "kurs", "as_of": iso(q.event_time),
                        "evidence_id": ev.id})
    ev = Evidence(kind="calc", ref=f"score:{score.id}", source=f"Score-Modell {score.score_version}",
                  as_of=score.as_of, created_at=now,
                  payload=clean({"total": score.total, "coverage": score.coverage, "rating": score.rating}))
    db.add(ev)
    db.flush()
    ev_ids.append(ev.id)
    sources.append({"label": f"Score {score.score_version}", "kind": "berechnung", "as_of": iso(score.as_of),
                    "evidence_id": ev.id})
    min_cred = _min_credibility()
    seen = set()
    for k, c in (score.components or {}).items():
        if k.startswith("_"):
            continue
        for m in c.get("metrics") or []:
            src = m.get("source")
            if not src or not _metric_allowed(m, min_cred):
                continue
            key = (src, m.get("as_of"))
            if key in seen:
                continue
            seen.add(key)
            media = str(m.get("media_type") or "").lower()
            entry = {"label": str(src), "kind": "meinung" if media in OPINION_MEDIA else "kennzahl",
                     "as_of": m.get("as_of"), "detail": f"{c.get('label', k)}: {m.get('name')}"}
            if m.get("url"):
                entry["url"] = m.get("url")
            if m.get("credibility") is not None:
                entry["credibility"] = m.get("credibility")
            sources.append(entry)
    return sources, ev_ids


def calibration_for(db: Session, list_kind: str, horizon: str) -> dict:
    from .predictions import calibration_status

    return calibration_status(db, list_kind, horizon)


def compute_idea(db: Session, inst: Instrument, score: Score, *, list_kind: str, horizon: str, rank: int | None,
                 ranking_id: int | None, now: datetime | None = None,
                 with_evidence: bool = True) -> tuple[dict | None, list[str]]:
    """Berechnet den Ideeninhalt. Gibt (data, Prüfhinweise) zurück; data None = keine Idee (Gründe)."""
    now = now or utcnow()
    cfg = settings_store.get("scoring")
    q = db.get(Quote, inst.id)
    qv = read.quote_view(q, inst)
    status = qv["freshness"]["status"]
    if q is None or q.price is None:
        return None, ["Kein aktueller Kurs"]
    if status in ("veraltet", "keine_quelle") or (status == "demo" and not get_settings().DEMO_MODE):
        return None, [f"Kurs nicht aktuell ({qv['freshness']['label']})"]
    if score.total is None:
        return None, ["Kein Gesamtscore"]
    price = float(q.price)
    tech = technical_inputs(db, inst.id, price)
    atr, dvol = tech.get("atr"), tech.get("daily_vol")
    if atr is None or dvol is None or atr <= 0 or dvol <= 0:
        return None, ["Zu wenig Kurshistorie für Volatilität/ATR"]
    sigma_h = dvol * math.sqrt(HORIZON_TRADING_DAYS[horizon])
    k = STOP_ATR_MULT[horizon]
    support, resistance = tech.get("support"), tech.get("resistance")

    entry_low, entry_high = price - 0.5 * atr, price + 0.1 * atr
    if support is not None and price - atr <= support < price:
        entry_low = support
    entry_mid = (entry_low + entry_high) / 2

    stop_high = entry_mid - k * atr
    stop_basis = [f"{k:g} × ATR(14) unter Einstieg"]
    if support is not None and entry_mid - (k + 1) * atr <= support <= entry_mid - 0.5 * atr:
        stop_high = support - 0.25 * atr
        stop_basis = ["knapp unter Unterstützung", "Puffer 0,25 × ATR(14)"]
    stop_low = stop_high - 0.5 * atr
    if stop_low <= 0:
        return None, ["Stopzone nicht sinnvoll bestimmbar"]

    target_low, target_high = price * (1 + 0.75 * sigma_h), price * (1 + 1.5 * sigma_h)
    target_basis = [f"Volatilitätsband 0,75–1,5 σ über {HORIZON_LABELS[horizon]} (σ = {sigma_h:.1%})"]
    if resistance is not None and target_low < resistance < target_high:
        target_high = resistance
        target_basis.append("begrenzt durch Widerstand")
    fv = _fair_value(db, inst.id) if horizon in ("6m", "1y", "5y") else None
    if fv is not None:
        target_basis.append(f"DCF-Fair-Value zum Vergleich: {fv:.2f} {inst.currency or ''}".strip())
    target_mid = (target_low + target_high) / 2
    stop_mid = (stop_low + stop_high) / 2
    if entry_mid - stop_mid <= 0:
        return None, ["Stop nicht unter Einstieg"]
    crv = (target_mid - entry_mid) / (entry_mid - stop_mid)
    crv_worst = (target_low - entry_high) / max(1e-9, entry_high - stop_low)
    min_crv = float(cfg.get("min_crv", 1.5))
    if crv < min_crv:
        return None, [f"CRV {crv:.2f} unter Mindestwert {min_crv:.1f}"]

    entry_status = tech.get("entry_status")
    if not entry_status:
        sma20 = tech.get("sma20")
        tscore = ((score.components or {}).get("technical") or {}).get("score")
        if sma20 is not None and price > sma20 + 2 * atr:
            entry_status = "ruecksetzer_abwarten"
        elif tscore is None or float(tscore) < 50:
            entry_status = "bestaetigung_abwarten"
        else:
            entry_status = "attraktiv"

    pos, neg = _drivers(score)
    rating = RATING_LABELS.get(score.rating or "", "–")
    strengths = f" Stärken: {pos[0].split(' – ')[0]}." if pos else ""
    weaknesses = f" Schwächen: {neg[0].split(' – ')[0]}." if neg else ""
    thesis = (f"{inst.name} ({inst.ticker}) erreicht in der Liste „{LIST_LABELS[list_kind]}“"
              f"{f' Rang {rank}' if rank else ''} einen Gesamtscore von {score.total:.0f}/100 ({rating}, "
              f"Abdeckung {score.coverage:.0%}).{strengths}{weaknesses} Die Spannen für {HORIZON_LABELS[horizon]} "
              f"sind aus der historischen Volatilität modelliert.")
    expires = now + timedelta(days=HORIZON_CAL_DAYS[horizon])
    sig = sigma_h * 100
    scenarios = [
        {"name": "bull", "label": "Positiv", "assumptions": ["Positive Treiber bestätigen sich", *pos[:2]],
         "return_low": round(0.5 * sig, 2), "return_high": round(1.5 * sig, 2)},
        {"name": "base", "label": "Neutral",
         "assumptions": [f"Entwicklung im Rahmen der historischen Volatilität (σ ≈ {sig:.1f} % über "
                         f"{HORIZON_LABELS[horizon]})", "Treiber bleiben gemischt"],
         "return_low": round(-0.5 * sig, 2), "return_high": round(0.5 * sig, 2)},
        {"name": "bear", "label": "Negativ",
         "assumptions": ["Invalidierung greift oder Marktumfeld verschlechtert sich", *neg[:2]],
         "return_low": round(-1.5 * sig, 2), "return_high": round(-0.5 * sig, 2)},
    ]
    for s in scenarios:
        s["price_low"] = _r(price * (1 + s["return_low"] / 100), price)
        s["price_high"] = _r(price * (1 + s["return_high"] / 100), price)
    calib = calibration_for(db, list_kind, horizon)
    probability = calib if calib.get("status") == "kalibriert" else {"status": "nicht_kalibriert",
                                                                       "hint": calib.get("hint")}
    invalidation = [f"Schlusskurs unter {_r(stop_high, price)} {inst.currency or ''}".strip(),
                    "Gesamtscore fällt unter 50 oder Datenabdeckung unter die Schwelle",
                    f"Ablauf des Horizonts am {expires.date().isoformat()}"]
    if neg:
        invalidation.append("Verschärfung der genannten Schwächen")

    # Risikoprüfung vor Veröffentlichung (Referenzdepot)
    fx = read.fx_rate(db, inst.currency or "EUR", "EUR")
    calc = position_size(capital=Decimal(str(cfg.get("reference_capital_eur", 10_000))),
                         risk_fraction=Decimal(str(cfg.get("reference_risk_fraction", 0.01))),
                         entry=Decimal(str(round(entry_mid, 6))), stop=Decimal(str(round(stop_mid, 6))),
                         target=Decimal(str(round(target_mid, 6))), fx_rate=Decimal(str(fx or 1)))
    issues: list[str] = []
    if fx is None and (inst.currency or "EUR") != "EUR":
        issues.append(f"Wechselkurs {inst.currency}/EUR fehlt – Referenzposition ohne Umrechnung")
    risk_issues: list[dict] = []
    checked = False
    try:
        from ..risk.checks import pre_publication  # F-PORTFOLIO

        risk_issues = list(pre_publication(db, inst.id, float(calc["position_value_base"])) or [])
        checked = True
    except ImportError:
        pass
    except Exception as exc:
        risk_issues = [{"severity": "warnung", "message": f"Risikoprüfung fehlgeschlagen: {exc.__class__.__name__}"}]
    blocking = [i for i in risk_issues
                if str(i.get("severity", "")).lower() in {"block", "blockiert", "kritisch", "error", "fehler"}]
    if blocking:
        issues.append("Risikoprüfung: " + "; ".join(str(i.get("message")) for i in blocking))

    sources, ev_ids = _sources(db, score, inst, q, now) if with_evidence else ([], [])
    data = {
        "instrument": {"id": inst.id, "ticker": inst.ticker, "name": inst.name, "currency": inst.currency,
                       "asset_class": inst.asset_class, "sector": inst.sector},
        "as_of": now, "price": price, "price_time": q.event_time, "freshness": qv["freshness"],
        "thesis": thesis, "thesis_basis": "regelbasiert",
        "entry_zone": {"low": _r(entry_low, price), "high": _r(entry_high, price)}, "entry_status": entry_status,
        "target_range": {"low": _r(target_low, price), "high": _r(target_high, price), "basis": target_basis},
        "stop_range": {"low": _r(stop_low, price), "high": _r(stop_high, price), "basis": stop_basis},
        "horizon": horizon, "horizon_label": HORIZON_LABELS[horizon], "expires_at": expires,
        "crv": round(crv, 2), "crv_worst_case": round(crv_worst, 2),
        "crv_note": "vor Kosten, Mittelwerte der Spannen",
        "risk": score.risk, "risk_class": _risk_class(score.risk),
        "drivers_pos": pos, "drivers_neg": neg, "sources": sources, "evidence_ids": ev_ids,
        "invalidation": invalidation, "scenarios": scenarios, "probability": probability,
        "volatility": {"daily": round(dvol, 6), "horizon": round(sigma_h, 6), "atr14": round(atr, 6)},
        "technical_basis": tech.get("basis"),
        "score": {"id": score.id, "total": score.total, "rating": score.rating, "coverage": score.coverage,
                  "confidence": score.confidence, "data_quality": score.data_quality,
                  "score_version": score.score_version},
        "list_kind": list_kind, "list_label": LIST_LABELS[list_kind],
        "ranking": {"id": ranking_id, "rank": rank},
        "reference_position": clean(calc),
        "risk_check": {"performed": checked, "issues": risk_issues},
        "disclaimer": DISCLAIMER,
    }
    return clean(data), issues


def _material_change(old: dict, new: dict, pct: float) -> bool:
    def mid(d: dict, key: str) -> float | None:
        z = d.get(key) or {}
        lo, hi = z.get("low"), z.get("high")
        return (lo + hi) / 2 if lo is not None and hi is not None else None

    for key in ("entry_zone", "target_range", "stop_range"):
        a, b = mid(old, key), mid(new, key)
        if a is None or b is None or a == 0:
            return True
        if abs(b / a - 1) * 100 > pct:
            return True
    so, sn = (old.get("score") or {}).get("total"), (new.get("score") or {}).get("total")
    if so is None or sn is None or abs(float(sn) - float(so)) >= 3:
        return True
    return False


def set_status(db: Session, idea: Idea, to_status: str, reason: str, *, actor: str = "system",
               now: datetime | None = None) -> bool:
    if to_status not in STATUSES:
        raise ValueError(f"Unbekannter Status {to_status!r}")
    if idea.status == to_status:
        return False
    if idea.status in TERMINAL:
        raise ValueError("Abgeschlossene Ideen können nicht reaktiviert werden – neue Idee abwarten")
    now = now or utcnow()
    db.add(IdeaStatusEvent(idea_id=idea.id, ts=now, from_status=idea.status, to_status=to_status, reason=reason,
                           actor=actor))
    idea.status = to_status
    idea.status_reason = reason
    idea.updated_at = now
    db.flush()
    return True


def upsert_idea(db: Session, inst: Instrument, score: Score, *, list_kind: str, rank: int | None,
                ranking_id: int | None, now: datetime | None = None) -> tuple[Idea | None, str]:
    """Erzeugt oder aktualisiert die laufende Idee zu (Instrument, Liste)."""
    now = now or utcnow()
    rule = RULES[list_kind]
    horizon = rule.horizon
    existing = db.scalar(select(Idea).where(Idea.instrument_id == inst.id, Idea.list_kind == list_kind,
                                            Idea.status.in_(("aktiv", "in_pruefung")))
                         .order_by(Idea.id.desc()).limit(1))
    data, issues = compute_idea(db, inst, score, list_kind=list_kind, horizon=horizon, rank=rank,
                                ranking_id=ranking_id, now=now, with_evidence=False)
    if data is None:
        return existing, "; ".join(issues)
    cfg = settings_store.get("scoring")
    if existing is not None and existing.versions:
        if not _material_change(existing.versions[-1].data or {}, data, float(cfg.get("material_change_pct", 2.0))):
            return existing, "unverändert"
    data, issues = compute_idea(db, inst, score, list_kind=list_kind, horizon=horizon, rank=rank,
                                ranking_id=ranking_id, now=now, with_evidence=True)
    if data is None:
        return existing, "; ".join(issues)
    target_status = "in_pruefung" if any(i.startswith("Risikoprüfung") for i in issues) else "aktiv"
    from .predictions import archive_idea

    if existing is None:
        idea = Idea(instrument_id=inst.id, list_kind=list_kind, horizon=horizon, status=target_status,
                    status_reason="; ".join(issues) or "Veröffentlicht", created_at=now, updated_at=now,
                    current_version=1)
        db.add(idea)
        db.flush()
        db.add(IdeaStatusEvent(idea_id=idea.id, ts=now, from_status=None, to_status=target_status,
                               reason=idea.status_reason, actor="system"))
        ver = IdeaVersion(idea_id=idea.id, version=1, created_at=now, price=data["price"], data=data)
        db.add(ver)
        db.flush()
        db.refresh(idea)
        if target_status == "aktiv":
            archive_idea(db, idea, ver, now=now)
        return idea, "neu"
    nv = existing.current_version + 1
    ver = IdeaVersion(idea_id=existing.id, version=nv, created_at=now, price=data["price"], data=data)
    db.add(ver)
    existing.current_version = nv
    existing.updated_at = now
    db.flush()
    db.refresh(existing)
    if target_status != existing.status:
        set_status(db, existing, target_status, "; ".join(issues) or "Prüfung abgeschlossen", now=now)
    if existing.status == "aktiv":
        archive_idea(db, existing, ver, now=now)
    return existing, f"Version {nv}"


def publish_from_rankings(db: Session, rankings: list[Ranking | None], *, now: datetime | None = None) -> dict:
    now = now or utcnow()
    stats: dict = {"neu": 0, "aktualisiert": 0, "unveraendert": 0, "verworfen": 0, "gruende": {}}
    for rk in rankings:
        if rk is None or rk.locked or not RULES[rk.list_kind].generates_ideas:
            continue
        for e in rk.entries:
            inst = db.get(Instrument, e.instrument_id)
            score = db.scalar(select(Score).where(Score.instrument_id == e.instrument_id, Score.is_latest.is_(True)))
            if inst is None or score is None:
                continue
            idea, note = upsert_idea(db, inst, score, list_kind=rk.list_kind, rank=e.rank, ranking_id=rk.id, now=now)
            if note == "neu":
                stats["neu"] += 1
            elif note == "unverändert":
                stats["unveraendert"] += 1
            elif note.startswith("Version"):
                stats["aktualisiert"] += 1
            else:
                stats["verworfen"] += 1
                stats["gruende"][note] = stats["gruende"].get(note, 0) + 1
            if idea is not None and idea.status in ("aktiv", "in_pruefung"):
                e.idea_id = idea.id
    db.flush()
    return stats


def update_lifecycle(db: Session, *, now: datetime | None = None) -> dict:
    """Ablauf, Invalidierung (Stop), Score-Verschlechterung, Datenkonflikte."""
    now = now or utcnow()
    changed = {"abgelaufen": 0, "zurueckgezogen": 0, "in_pruefung": 0, "aktiv": 0}
    ideas = db.scalars(select(Idea).where(Idea.status.in_(("aktiv", "in_pruefung")))).all()
    min_cov = float(settings_store.get("ranking").get("min_coverage", 0.7))
    for idea in ideas:
        if not idea.versions:
            continue
        cur = idea.versions[-1]
        data = cur.data or {}
        exp = data.get("expires_at")
        exp_dt = datetime.fromisoformat(exp.rstrip("Z")) if isinstance(exp, str) else None
        if exp_dt is not None and now >= exp_dt:
            set_status(db, idea, "abgelaufen", "Horizont erreicht", now=now)
            changed["abgelaufen"] += 1
            continue
        stop_high = (data.get("stop_range") or {}).get("high")
        df = read.bars(db, idea.instrument_id, "1d", start=cur.created_at.replace(hour=0, minute=0, second=0,
                                                                                    microsecond=0),
                       complete_only=True, adjusted=False)
        last_close = float(df["close"].iloc[-1]) if not df.empty else None
        if stop_high is not None and last_close is not None and last_close < float(stop_high):
            set_status(db, idea, "zurueckgezogen", f"Invalidierung: Schlusskurs {last_close:.2f} unter Stopzone "
                       f"({float(stop_high):.2f})", now=now)
            changed["zurueckgezogen"] += 1
            continue
        sc = db.scalar(select(Score).where(Score.instrument_id == idea.instrument_id, Score.is_latest.is_(True)))
        if sc is not None and sc.total is not None and (sc.total < 50 or sc.coverage < min_cov):
            set_status(db, idea, "zurueckgezogen",
                       f"Score {sc.total:.0f} bzw. Abdeckung {sc.coverage:.0%} unter Schwelle", now=now)
            changed["zurueckgezogen"] += 1
            continue
        open_q = db.scalar(select(Quarantine.id).where(Quarantine.instrument_id == idea.instrument_id,
                                                       Quarantine.resolved_at.is_(None)).limit(1))
        if open_q is not None and idea.status == "aktiv":
            set_status(db, idea, "in_pruefung", "Datenkonflikt in Quarantäne – Idee wird geprüft", now=now)
            changed["in_pruefung"] += 1
        elif open_q is None and idea.status == "in_pruefung" and (idea.status_reason or "").startswith("Datenkonflikt"):
            set_status(db, idea, "aktiv", "Datenkonflikt aufgelöst", now=now)
            changed["aktiv"] += 1
    return changed


# --------------------------------------------------------------------------- Ausgabe
def idea_to_dict(idea: Idea, *, with_versions: bool = False, events: list[IdeaStatusEvent] | None = None) -> dict:
    cur = idea.versions[-1] if idea.versions else None
    out: dict = {"id": idea.id, "instrument_id": idea.instrument_id, "list_kind": idea.list_kind,
                 "list_label": LIST_LABELS.get(idea.list_kind, idea.list_kind), "horizon": idea.horizon,
                 "horizon_label": HORIZON_LABELS.get(idea.horizon, idea.horizon), "status": idea.status,
                 "status_reason": idea.status_reason, "created_at": idea.created_at, "updated_at": idea.updated_at,
                 "current_version": idea.current_version, "current": None}
    if cur is not None:
        out["current"] = {**(cur.data or {}), "version": cur.version, "created_at": cur.created_at, "price": cur.price}
    if with_versions:
        out["versions"] = [{"version": v.version, "created_at": v.created_at, "price": v.price, "data": v.data}
                           for v in idea.versions]
        out["status_events"] = [{"ts": e.ts, "from": e.from_status, "to": e.to_status, "reason": e.reason,
                                 "actor": e.actor} for e in (events or [])]
    return clean(out)
