"""Regel-Engine für Alarme (Kap. 13).

Grundsätze
* Ausgewertet werden nur gültige, aktuelle Daten (Aktualität live/verzögert/Schluss;
  im Demo-Modus auch demo). Veraltete Daten oder fehlende Quellen lösen NIE einen
  Marktalarm aus – stattdessen wird (einmal je Übergang) ein Datenalarm der
  Kategorie ``daten`` mit niedriger Priorität erzeugt.
* Schwellenregeln (price_cross, pct_move, volume_spike, data_quality) arbeiten mit
  einem Scharf/Unscharf-Zustand und Hysterese: Nach dem Auslösen wird die Regel erst
  wieder scharf, wenn der Wert um die Hysterese hinter die Schwelle zurückgekehrt ist.
  Eine unveränderte Lage erzeugt daher keinen zweiten Alarm – auch nicht nach Ablauf
  der Abkühlzeit.
* Ereignisregeln (news, score_change, technical_signal, earnings_reminder, sowie
  price_cross mit Richtung "both") lösen je neuem Ereignis (Situationsschlüssel) aus.
* Abkühlzeit: Innerhalb von ``cooldown_minutes`` nach dem letzten Alarm werden weitere
  Auslösungen unterdrückt (gezählt in ``state.suppressed``).
* Der gesamte Zustand liegt in ``alert_rules.state`` und überlebt Neustarts.
"""
from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..data import read
from ..models import AlertRule, Bar, Event, Instrument, News, Score, Signal, utcnow
from ..util import iso
from .notify import raise_alert

log = logging.getLogger(__name__)

VALID_STATUSES = {"live", "verzoegert", "schluss"}

DIRECTION_LABEL = {"above": "steigt über", "below": "fällt unter", "both": "kreuzt"}

# Metadaten je Regelart – auch für Formular und Validierung in der Oberfläche.
RULE_KINDS: dict[str, dict[str, Any]] = {
    "price_cross": {
        "label": "Kursschwelle", "threshold_label": "Kurs", "unit": "price", "default_threshold": None,
        "directions": ["above", "below", "both"], "window": False, "hysteresis": True, "category": "markt",
        "mode": "threshold",
    },
    "pct_move": {
        "label": "Prozentbewegung", "threshold_label": "Veränderung in %", "unit": "pct", "default_threshold": 5.0,
        "directions": ["above", "below", "both"], "window": True, "hysteresis": True, "category": "markt",
        "mode": "threshold",
    },
    "volume_spike": {
        "label": "Volumenspitze", "threshold_label": "Vielfaches des Ø-Volumens (20 T.)", "unit": "ratio",
        "default_threshold": 3.0, "directions": ["above"], "window": False, "hysteresis": True,
        "category": "markt", "mode": "threshold",
    },
    "news": {
        "label": "Relevante Nachricht", "threshold_label": "Mindestrelevanz (0–1)", "unit": "ratio",
        "default_threshold": 0.6, "directions": ["both"], "window": False, "hysteresis": False,
        "category": "markt", "mode": "event",
    },
    "score_change": {
        "label": "Score-Änderung", "threshold_label": "Punkte", "unit": "points", "default_threshold": 10.0,
        "directions": ["above", "below", "both"], "window": False, "hysteresis": False, "category": "markt",
        "mode": "event",
    },
    "technical_signal": {
        "label": "Technisches Signal", "threshold_label": "Mindeststärke (0–1)", "unit": "ratio",
        "default_threshold": 0.0, "directions": ["above", "below", "both"], "window": False,
        "hysteresis": False, "category": "markt", "mode": "event",
    },
    "earnings_reminder": {
        "label": "Erinnerung Quartalszahlen", "threshold_label": "Tage vorher", "unit": "days",
        "default_threshold": 3.0, "directions": ["both"], "window": False, "hysteresis": False,
        "category": "markt", "mode": "event",
    },
    "data_quality": {
        "label": "Datenqualität", "threshold_label": None, "unit": None, "default_threshold": None,
        "directions": ["both"], "window": False, "hysteresis": False, "category": "daten",
        "mode": "threshold",
    },
}

QUOTE_KINDS = {"price_cross", "pct_move", "volume_spike"}
# Für registrierte Nutzer (Rolle "user"): keine Score-/Nachrichtenbewertungs-/Datenqualitätsregeln
USER_RULE_KINDS = {"price_cross", "pct_move", "volume_spike", "technical_signal", "earnings_reminder"}


@dataclass
class Observation:
    ok: bool
    value: float | None = None
    condition: bool = False
    rearm: bool = True
    situation: str | None = None
    mode: str = "threshold"
    title: str | None = None
    message: str | None = None
    issue: str | None = None
    data_time: datetime | None = None
    provider: str | None = None
    license: str | None = None
    freshness: str | None = None
    details: dict = field(default_factory=dict)
    state_updates: dict = field(default_factory=dict)

    def trace(self) -> dict:
        return {
            "value": self.value,
            "condition": self.condition,
            "situation": self.situation,
            "data_time": iso(self.data_time),
            "provider": self.provider,
            "license": self.license,
            "freshness": self.freshness,
            "issue": self.issue,
            **({"details": self.details} if self.details else {}),
        }


# --------------------------------------------------------------------------- Formatierung
def fmt_num(v: float | None, digits: int = 2) -> str:
    if v is None:
        return "–"
    s = f"{v:,.{digits}f}"
    return s.replace(",", "X").replace(".", ",").replace("X", ".")


def fmt_signed_pct(v: float | None, digits: int = 2) -> str:
    if v is None:
        return "–"
    sign = "+" if v > 0 else ("−" if v < 0 else "±")
    return f"{sign}{fmt_num(abs(v), digits)} %"


def _valid_statuses() -> set[str]:
    st = get_settings()
    return VALID_STATUSES | ({"demo"} if st.DEMO_MODE else set())


# --------------------------------------------------------------------------- Datenbasis
def _quote(db: Session, rule: AlertRule) -> tuple[Instrument | None, dict | None, Observation | None]:
    inst = db.get(Instrument, rule.instrument_id) if rule.instrument_id else None
    if inst is None:
        return None, None, Observation(ok=False, issue="Instrument nicht gefunden")
    q = read.quotes(db, [inst.id]).get(inst.id)
    fr = (q or {}).get("freshness") or {}
    status = fr.get("status")
    base = {"provider": fr.get("provider"), "license": fr.get("license"), "freshness": status}
    data_time = _parse_iso(fr.get("event_time"))
    if status not in _valid_statuses():
        label = fr.get("label") or "keine Daten"
        return inst, q, Observation(ok=False, issue=f"Kursdaten nicht verwertbar ({label})", data_time=data_time,
                                    **base)
    if q is None or q.get("price") is None:
        return inst, q, Observation(ok=False, issue="Kein Kurs vorhanden", data_time=data_time, **base)
    return inst, q, Observation(ok=True, data_time=data_time, **base)


def _parse_iso(s: str | None) -> datetime | None:
    if not s:
        return None
    try:
        return datetime.fromisoformat(s.rstrip("Z"))
    except ValueError:
        return None


def _ccy(inst: Instrument, q: dict | None) -> str:
    return (q or {}).get("currency") or inst.currency or ""


# --------------------------------------------------------------------------- Auswertungen
def _eval_price_cross(db: Session, rule: AlertRule, state: dict, now: datetime) -> Observation:
    inst, q, obs = _quote(db, rule)
    if not obs.ok:
        return obs
    assert inst is not None and q is not None
    v = float(q["price"])
    thr = float(rule.threshold or 0)
    h = abs(float(rule.hysteresis or 0))
    direction = rule.direction or "above"
    obs.value = v
    ccy = _ccy(inst, q)
    obs.details = {"threshold": thr, "hysteresis": h, "direction": direction}
    if direction == "both":
        prev = state.get("side")
        side = prev
        if v >= thr + h or (prev is None and v >= thr):
            side = "above"
        elif v <= thr - h or (prev is None and v < thr):
            side = "below"
        obs.mode = "event"
        obs.state_updates["side"] = side
        obs.condition = prev is not None and side != prev
        obs.situation = f"side:{side}:{state.get('side_changes', 0) + (1 if obs.condition else 0)}"
        if obs.condition:
            obs.state_updates["side_changes"] = state.get("side_changes", 0) + 1
        verb = "über" if side == "above" else "unter"
        obs.title = f"{inst.ticker} kreuzt {fmt_num(thr)} {ccy}".strip()
        obs.message = (f"{inst.name}: Kurs {fmt_num(v)} {ccy} liegt jetzt {verb} der Schwelle "
                       f"{fmt_num(thr)} {ccy}.")
        return obs
    if direction == "below":
        obs.condition, obs.rearm = v <= thr, v > thr + h
    else:
        obs.condition, obs.rearm = v >= thr, v < thr - h
    obs.title = f"{inst.ticker} {DIRECTION_LABEL[direction]} {fmt_num(thr)} {ccy}".strip()
    obs.message = (f"{inst.name}: Kurs {fmt_num(v)} {ccy} hat die Schwelle {fmt_num(thr)} {ccy} "
                   f"{'überschritten' if direction == 'above' else 'unterschritten'}.")
    return obs


_INTRADAY = [("1m", timedelta(minutes=1)), ("5m", timedelta(minutes=5)), ("15m", timedelta(minutes=15)),
             ("1h", timedelta(hours=1))]


def _price_at(db: Session, iid: int, at: datetime, window: timedelta) -> tuple[float | None, datetime | None, str | None]:
    """Schlusskurs der letzten vollständigen Kerze zum Zeitpunkt `at` (Toleranz abhängig vom Intervall)."""
    candidates = _INTRADAY if window < timedelta(days=1) else [("1d", timedelta(days=1))]
    for interval, step in candidates:
        tol = max(step * 2, timedelta(minutes=10)) if interval != "1d" else timedelta(days=4)
        row = db.execute(
            select(Bar.ts, Bar.close).where(Bar.instrument_id == iid, Bar.interval == interval,
                                            Bar.ts <= at, Bar.ts >= at - tol)
            .order_by(Bar.ts.desc()).limit(1)
        ).first()
        if row is not None and row[1] is not None:
            return float(row[1]), row[0], interval
    return None, None, None


def _eval_pct_move(db: Session, rule: AlertRule, state: dict, now: datetime) -> Observation:
    inst, q, obs = _quote(db, rule)
    if not obs.ok:
        return obs
    assert inst is not None and q is not None
    price = float(q["price"])
    if rule.window_minutes:
        window = timedelta(minutes=int(rule.window_minutes))
        ref_time = (obs.data_time or now) - window
        past, past_ts, interval = _price_at(db, inst.id, ref_time, window)
        if past is None or past == 0:
            return Observation(ok=False, issue="Keine Kerzen für das Zeitfenster verfügbar", provider=obs.provider,
                               license=obs.license, freshness=obs.freshness, data_time=obs.data_time)
        v = (price / past - 1) * 100
        basis = f"seit {fmt_num(rule.window_minutes, 0)} Min. (Referenz {fmt_num(past)} um {iso(past_ts)}, {interval})"
        obs.details = {"reference_price": past, "reference_time": iso(past_ts), "interval": interval}
    else:
        v = q.get("change_pct")
        if v is None:
            return Observation(ok=False, issue="Keine Tagesveränderung verfügbar (Referenzschluss fehlt)",
                               provider=obs.provider, license=obs.license, freshness=obs.freshness,
                               data_time=obs.data_time)
        v = float(v)
        basis = f"gegenüber Referenzschluss {fmt_num(q.get('reference_close'))} ({q.get('reference_date') or '–'})"
        obs.details = {"reference_close": q.get("reference_close"), "reference_date": q.get("reference_date")}
    thr = abs(float(rule.threshold or 0))
    h = abs(float(rule.hysteresis or 0))
    direction = rule.direction or "both"
    if direction == "above":
        obs.condition, obs.rearm = v >= thr, v < thr - h
    elif direction == "below":
        obs.condition, obs.rearm = v <= -thr, v > -thr + h
    else:
        obs.condition, obs.rearm = abs(v) >= thr, abs(v) < thr - h
    obs.value = v
    obs.details.update({"threshold": thr, "hysteresis": h, "direction": direction})
    obs.title = f"{inst.ticker} {fmt_signed_pct(v)}"
    obs.message = f"{inst.name}: Bewegung {fmt_signed_pct(v)} {basis}, Kurs {fmt_num(price)} {_ccy(inst, q)}."
    return obs


def _avg_volume(db: Session, iid: int, q: dict) -> float | None:
    if q.get("avg_volume_20d"):
        return float(q["avg_volume_20d"])
    rows = db.execute(
        select(Bar.volume).where(Bar.instrument_id == iid, Bar.interval == "1d", Bar.complete.is_(True),
                                 Bar.volume.is_not(None))
        .order_by(Bar.ts.desc()).limit(21)
    ).all()
    vols = [float(r[0]) for r in rows[1:] if r[0]]  # jüngste Kerze (laufender/letzter Tag) ausklammern
    if len(vols) < 10:
        return None
    return sum(vols) / len(vols)


def _eval_volume_spike(db: Session, rule: AlertRule, state: dict, now: datetime) -> Observation:
    inst, q, obs = _quote(db, rule)
    if not obs.ok:
        return obs
    assert inst is not None and q is not None
    vol = q.get("volume")
    avg = _avg_volume(db, inst.id, q)
    if not vol or not avg:
        return Observation(ok=False, issue="Volumen oder Ø-Volumen (20 Tage) nicht verfügbar", provider=obs.provider,
                           license=obs.license, freshness=obs.freshness, data_time=obs.data_time)
    ratio = float(vol) / avg
    thr = float(rule.threshold or 3.0)
    h = abs(float(rule.hysteresis or 0))
    obs.value = ratio
    obs.condition, obs.rearm = ratio >= thr, ratio < thr - h
    obs.details = {"volume": vol, "avg_volume_20d": avg, "threshold": thr}
    obs.title = f"{inst.ticker}: Volumen {fmt_num(ratio, 1)}× Durchschnitt"
    obs.message = (f"{inst.name}: Handelsvolumen {fmt_num(vol, 0)} entspricht dem {fmt_num(ratio, 1)}-Fachen des "
                   f"20-Tage-Durchschnitts ({fmt_num(avg, 0)}).")
    return obs


INFO_TYPE_LABEL = {"bestaetigt": "bestätigt", "geruecht": "Gerücht", "meinung": "Meinung", "prognose": "Prognose"}


def _eval_news(db: Session, rule: AlertRule, state: dict, now: datetime) -> Observation:
    inst = db.get(Instrument, rule.instrument_id) if rule.instrument_id else None
    if inst is None:
        return Observation(ok=False, issue="Instrument nicht gefunden")
    thr = float(rule.threshold if rule.threshold is not None else 0.6)
    last_id = state.get("last_news_id")
    max_id = int(db.scalar(select(func.max(News.id))) or 0)
    obs = Observation(ok=True, mode="event")
    if last_id is None:  # Start: keine historischen Meldungen nachmelden
        obs.state_updates["last_news_id"] = max_id
        return obs
    rows = list(db.scalars(select(News).where(News.id > int(last_id)).order_by(News.id).limit(500)))
    candidates = [n for n in rows if inst.id in (n.instrument_ids or []) and (n.relevance or 0) >= thr]
    obs.state_updates["last_news_id"] = max(max_id, int(last_id))
    min_cred = _min_credibility()
    hits, skipped = [], 0
    for n in candidates:
        if news_signal_eligible(db, n, min_cred):
            hits.append(n)
        else:
            skipped += 1
    if skipped:
        obs.state_updates["news_skipped_low_credibility"] = int(state.get("news_skipped_low_credibility", 0)) + skipped
    if not hits:
        return obs
    obs.condition = True
    obs.situation = f"news:{hits[-1].id}"
    obs.value = max(n.relevance or 0 for n in hits)
    top = sorted(hits, key=lambda n: -(n.relevance or 0))[:3]
    obs.title = f"{inst.ticker}: {len(hits)} relevante Nachricht{'en' if len(hits) != 1 else ''}"
    parts = []
    for n in top:
        kind = INFO_TYPE_LABEL.get(n.info_type or "", None)
        cred = CREDIBILITY_LABEL.get(n.credibility_label or "", None)
        tags = ", ".join(t for t in (kind, f"Seriosität {cred}" if cred else None, iso(n.published_at)) if t)
        parts.append(f"• {n.title}" + (f" ({tags})" if tags else ""))
    obs.message = "\n".join(parts)
    obs.data_time = max((n.published_at for n in hits if n.published_at), default=None)
    obs.provider = top[0].provider
    # Quellen werden immer gespeichert; angezeigt bzw. versendet nur nach Nutzerwunsch (prefs.sources.show)
    obs.details = {
        "news_ids": [n.id for n in hits], "threshold": thr, "min_credibility": min_cred,
        "sources": [{"label": n.source or n.provider, "url": n.url, "as_of": iso(n.published_at), "kind": "news",
                     "credibility": n.credibility, "credibility_label": n.credibility_label,
                     "media_type": n.media_type} for n in top],
    }
    return obs


SOCIAL_MEDIA_TYPES = {"video", "forum", "social", "podcast"}
CREDIBILITY_LABEL = {"hoch": "hoch", "mittel": "mittel", "niedrig": "niedrig", "unbekannt": "unbekannt"}


def _min_credibility() -> float:
    from .. import settings_store

    cfg = settings_store.get("credibility") or {}
    try:
        return float(cfg.get("min_score_for_signals", 40))
    except (TypeError, ValueError):
        return 40.0


def news_signal_eligible(db: Session, n: News, min_cred: float | None = None) -> bool:
    """Darf diese Meldung einen Marktalarm auslösen? (CONTRACTS §10)

    * Seriosität muss bewertet sein und mindestens `credibility.min_score_for_signals` erreichen.
    * Social/Video/Forum/Podcast nur, wenn von seriöser Quelle bestätigt: `info_type == "bestaetigt"`
      oder im selben Cluster liegt eine seriöse Nicht-Social-Meldung.
    """
    min_cred = _min_credibility() if min_cred is None else min_cred
    if n.credibility is None or float(n.credibility) < min_cred:
        return False
    if (n.media_type or "") not in SOCIAL_MEDIA_TYPES:
        return True
    if n.info_type == "bestaetigt":
        return True
    if n.cluster_id is None:
        return False
    confirmed = db.scalar(select(News.id).where(
        News.cluster_id == n.cluster_id, News.id != n.id, News.credibility >= min_cred,
        (News.media_type.is_(None)) | (News.media_type.not_in(list(SOCIAL_MEDIA_TYPES)))).limit(1))
    return confirmed is not None


def _eval_score_change(db: Session, rule: AlertRule, state: dict, now: datetime) -> Observation:
    inst = db.get(Instrument, rule.instrument_id) if rule.instrument_id else None
    if inst is None:
        return Observation(ok=False, issue="Instrument nicht gefunden")
    sc = db.scalar(select(Score).where(Score.instrument_id == inst.id, Score.is_latest.is_(True))
                   .order_by(Score.as_of.desc()).limit(1))
    if sc is None or sc.total is None:
        return Observation(ok=False, issue="Kein Score verfügbar")
    obs = Observation(ok=True, mode="event", value=float(sc.total), data_time=sc.as_of, provider="score")
    base = state.get("baseline")
    if base is None:
        obs.state_updates.update({"baseline": float(sc.total), "baseline_score_id": sc.id})
        return obs
    delta = float(sc.total) - float(base)
    thr = abs(float(rule.threshold if rule.threshold is not None else 10))
    direction = rule.direction or "both"
    cond = (delta >= thr) if direction == "above" else (delta <= -thr) if direction == "below" else abs(delta) >= thr
    obs.details = {"baseline": base, "delta": delta, "score_version": sc.score_version, "coverage": sc.coverage}
    if cond:
        obs.condition = True
        obs.situation = f"score:{sc.id}"
        obs.state_updates.update({"baseline": float(sc.total), "baseline_score_id": sc.id})
        obs.title = f"{inst.ticker}: Score {fmt_num(base, 0)} → {fmt_num(sc.total, 0)}"
        obs.message = (f"{inst.name}: Gesamtscore hat sich um {fmt_num(delta, 1)} Punkte verändert "
                       f"(Abdeckung {fmt_num((sc.coverage or 0) * 100, 0)} %, Version {sc.score_version}). "
                       "Der Score ist keine Erfolgswahrscheinlichkeit.")
    return obs


def _eval_technical_signal(db: Session, rule: AlertRule, state: dict, now: datetime) -> Observation:
    inst = db.get(Instrument, rule.instrument_id) if rule.instrument_id else None
    if inst is None:
        return Observation(ok=False, issue="Instrument nicht gefunden")
    last_id = state.get("last_signal_id")
    max_id = int(db.scalar(select(func.max(Signal.id)).where(Signal.instrument_id == inst.id)) or 0)
    obs = Observation(ok=True, mode="event")
    if last_id is None:
        obs.state_updates["last_signal_id"] = max_id
        return obs
    rows = list(db.scalars(select(Signal).where(Signal.instrument_id == inst.id, Signal.id > int(last_id),
                                                Signal.status == "bestaetigt").order_by(Signal.id)))
    obs.state_updates["last_signal_id"] = max(max_id, int(last_id))
    kinds = [k for k in (rule.params or {}).get("kinds", []) if k]
    min_strength = float(rule.threshold or 0)
    direction = rule.direction or "both"
    hits = []
    for s in rows:
        if kinds and not any(s.kind.startswith(k) for k in kinds):
            continue
        if direction == "above" and s.direction <= 0:
            continue
        if direction == "below" and s.direction >= 0:
            continue
        if (s.strength or 0) < min_strength:
            continue
        hits.append(s)
    if not hits:
        return obs
    obs.condition = True
    obs.situation = f"signal:{hits[-1].id}"
    obs.value = float(hits[-1].strength or 0)
    obs.data_time = hits[-1].bar_ts
    obs.provider = "technik"
    dir_label = {1: "bullisch", -1: "bärisch", 0: "neutral"}
    obs.title = f"{inst.ticker}: {len(hits)} bestätigte{'s' if len(hits) == 1 else ''} Signal{'e' if len(hits) != 1 else ''}"
    obs.message = "\n".join(
        f"• {s.kind} ({s.timeframe}, {dir_label.get(s.direction, '')}, Kerze {iso(s.bar_ts)})"
        + (f": {s.explanation}" if s.explanation else "") for s in hits[-5:])
    obs.details = {"signal_ids": [s.id for s in hits]}
    return obs


def _eval_earnings(db: Session, rule: AlertRule, state: dict, now: datetime) -> Observation:
    inst = db.get(Instrument, rule.instrument_id) if rule.instrument_id else None
    if inst is None:
        return Observation(ok=False, issue="Instrument nicht gefunden")
    days = int(rule.threshold if rule.threshold is not None else 3)
    today = now.date()
    events = list(db.scalars(select(Event).where(Event.instrument_id == inst.id, Event.kind == "earnings",
                                                 Event.date >= today, Event.date <= today + timedelta(days=days))
                             .order_by(Event.date)))
    notified = list(state.get("notified", []))
    obs = Observation(ok=True, mode="event")
    fresh = [e for e in events if e.uid not in notified]
    if not fresh:
        return obs
    ev = fresh[0]
    obs.condition = True
    obs.situation = f"event:{ev.uid}"
    obs.state_updates["notified"] = (notified + [ev.uid])[-30:]
    obs.data_time = ev.received_at
    obs.provider = ev.provider
    when = ev.date.strftime("%d.%m.%Y")
    if ev.time_known and ev.starts_at:
        when += f", {iso(ev.starts_at)}"
    obs.title = f"{inst.ticker}: Quartalszahlen am {ev.date.strftime('%d.%m.%Y')}"
    extra = f" Konsens: {fmt_num(ev.consensus)} {ev.unit or ''}." if ev.consensus is not None else ""
    obs.message = f"{inst.name} veröffentlicht voraussichtlich Zahlen ({when}, Quelle {ev.provider or 'unbekannt'}).{extra}"
    obs.details = {"event_uid": ev.uid, "date": ev.date.isoformat(), "late": ev.late}
    return obs


def _eval_data_quality(db: Session, rule: AlertRule, state: dict, now: datetime) -> Observation:
    inst = db.get(Instrument, rule.instrument_id) if rule.instrument_id else None
    if inst is None:
        return Observation(ok=False, issue="Instrument nicht gefunden")
    q = read.quotes(db, [inst.id]).get(inst.id) or {}
    fr = q.get("freshness") or {}
    status = fr.get("status")
    flags = q.get("quality_flags") or []
    bad = status in ("veraltet", "keine_quelle") or bool(flags)
    obs = Observation(ok=True, value=float(fr.get("age_seconds") or 0), condition=bad,
                      rearm=not bad, freshness=status, provider=fr.get("provider"), license=fr.get("license"),
                      data_time=_parse_iso(fr.get("event_time")))
    obs.details = {"status": status, "quality_flags": flags, "age_seconds": fr.get("age_seconds")}
    obs.title = f"{inst.ticker}: Datenproblem ({fr.get('label') or status})"
    reason = fr.get("label") or "unbekannt"
    if flags:
        reason += f"; Qualitätsmarker: {', '.join(map(str, flags))}"
    obs.message = f"Kursdaten für {inst.name} sind nicht verwertbar: {reason}."
    return obs


EVALUATORS: dict[str, Callable[[Session, AlertRule, dict, datetime], Observation]] = {
    "price_cross": _eval_price_cross,
    "pct_move": _eval_pct_move,
    "volume_spike": _eval_volume_spike,
    "news": _eval_news,
    "score_change": _eval_score_change,
    "technical_signal": _eval_technical_signal,
    "earnings_reminder": _eval_earnings,
    "data_quality": _eval_data_quality,
}


# --------------------------------------------------------------------------- Kern
def observe(db: Session, rule: AlertRule, now: datetime | None = None) -> Observation:
    """Nur beobachten (ohne Zustand zu ändern) – für "Jetzt prüfen" und Anlage-Hinweise."""
    fn = EVALUATORS.get(rule.kind)
    if fn is None:
        return Observation(ok=False, issue=f"Unbekannte Regelart {rule.kind}")
    return fn(db, rule, dict(rule.state or {}), now or utcnow())


def _rule_snapshot(rule: AlertRule) -> dict:
    return {"id": rule.id, "kind": rule.kind, "threshold": rule.threshold, "direction": rule.direction,
            "window_minutes": rule.window_minutes, "hysteresis": rule.hysteresis,
            "cooldown_minutes": rule.cooldown_minutes, "priority": rule.priority, "channels": rule.channels,
            "params": rule.params or {}}


def evaluate_rule(db: Session, rule: AlertRule, now: datetime | None = None):
    """Wertet eine Regel aus, schreibt den Zustand fort und erzeugt höchstens einen Alarm."""
    from ..models import Alert  # noqa: F401  (Typ)

    now = now or utcnow()
    meta = RULE_KINDS.get(rule.kind, {})
    state = dict(rule.state or {})
    obs = observe(db, rule, now)
    state.update(obs.state_updates)
    state["last_eval_at"] = iso(now)
    state["last_value"] = obs.value
    alert = None

    if not obs.ok:
        previous_issue = state.get("data_issue")
        state["data_issue"] = obs.issue
        if not previous_issue and rule.kind in QUOTE_KINDS:
            inst = db.get(Instrument, rule.instrument_id) if rule.instrument_id else None
            label = inst.ticker if inst else f"Regel {rule.id}"
            raise_alert(db, category="daten", kind="regel_daten",
                        title=f"{label}: Alarmregel ohne verwertbare Daten",
                        message=f"Die Regel „{meta.get('label', rule.kind)}“ wird ausgesetzt: {obs.issue}. "
                                "Es wird kein Marktalarm auf Basis ungültiger Daten ausgelöst.",
                        dedupe_key=f"rule:{rule.id}:daten", priority="niedrig",
                        instrument_id=rule.instrument_id, rule_id=rule.id, user_id=rule.user_id,
                        data={"rule": _rule_snapshot(rule), "observation": obs.trace()}, cooldown_minutes=60)
        rule.state = state
        return None

    state["data_issue"] = None
    initialized = state.get("initialized", False)
    state["initialized"] = True
    fire = False

    if obs.mode == "event":
        if obs.condition and obs.situation and obs.situation != state.get("last_situation"):
            state["last_situation"] = obs.situation
            fire = True
    else:
        armed = state.get("armed", True)
        if not initialized and rule.kind == "price_cross" and obs.condition and \
                not (rule.params or {}).get("fire_if_already_met"):
            # Bei Anlage bereits erfüllt: kein Alarm, erst nach Rückkehr wieder scharf
            state["armed"] = False
            state["note"] = "Bedingung war bei Anlage bereits erfüllt – Alarm nach erneutem Kreuzen"
        elif armed and obs.condition:
            state["armed"] = False
            fire = True
        elif not armed and obs.rearm:
            state["armed"] = True
            state.pop("note", None)

    if fire:
        last = _parse_iso(state.get("last_fired_at"))
        cd = int(rule.cooldown_minutes or 0)
        if last is not None and cd > 0 and now - last < timedelta(minutes=cd):
            state["suppressed"] = int(state.get("suppressed", 0)) + 1
            state["last_suppressed_at"] = iso(now)
        else:
            category = meta.get("category", "markt")
            dedupe = f"rule:{rule.id}" if obs.mode == "threshold" else f"rule:{rule.id}:{obs.situation}"
            alert = raise_alert(
                db, category=category, kind=rule.kind, title=obs.title or meta.get("label", rule.kind),
                message=obs.message or "", dedupe_key=dedupe, priority=rule.priority or "normal",
                instrument_id=rule.instrument_id, rule_id=rule.id, user_id=rule.user_id,
                data={"rule": _rule_snapshot(rule), "observation": obs.trace(), "evaluated_at": iso(now)},
                cooldown_minutes=cd,
            )
            if alert is not None:
                state["last_fired_at"] = iso(now)
                state["fired"] = int(state.get("fired", 0)) + 1
                rule.last_triggered_at = now
                _after_fire(db, rule, alert, now)
            else:
                state["suppressed"] = int(state.get("suppressed", 0)) + 1
    rule.state = state
    return alert


def _after_fire(db: Session, rule: AlertRule, alert, now: datetime) -> None:
    """Automatische Analyse für Watchlist-Werte mit eingeschalteter Option."""
    managed = (rule.params or {}).get("managed_by", "")
    if not managed.startswith("watchlist:") or rule.instrument_id is None or rule.kind == "data_quality":
        return
    try:
        from .watchlists import auto_analysis_enabled

        if not auto_analysis_enabled(db, int(managed.split(":", 1)[1])):
            return
        from ..jobs import enqueue

        enqueue(db, "ai.analyze_instrument", {"instrument_id": rule.instrument_id},
                idem_key=f"ai.analyze_instrument:{rule.instrument_id}:{now.strftime('%Y-%m-%dT%H')}")
    except Exception:  # pragma: no cover - Analyse ist optional
        log.debug("Automatische Analyse konnte nicht eingereiht werden", exc_info=True)


def evaluate_all(db: Session, now: datetime | None = None, instrument_ids: list[int] | None = None) -> dict:
    """Wertet alle aktiven Regeln aus. Fehler einer Regel stoppen die anderen nicht."""
    now = now or utcnow()
    q = select(AlertRule).where(AlertRule.active.is_(True))
    if instrument_ids:
        q = q.where(AlertRule.instrument_id.in_(instrument_ids))
    from ..data.licensing import viewer_context
    from ..models import User

    counts = {"rules": 0, "alerts": 0, "errors": 0, "data_issues": 0}
    roles: dict[int, str | None] = {}
    for rule in list(db.scalars(q.order_by(AlertRule.id))):
        counts["rules"] += 1
        if rule.user_id not in roles:
            u = db.get(User, rule.user_id)
            roles[rule.user_id] = u.role if u is not None else None
        try:
            # Lizenz-Schranke: Regeln werten nur Daten aus, die das Konto auch sehen darf
            with db.begin_nested(), viewer_context(roles[rule.user_id]):
                alert = evaluate_rule(db, rule, now)
                if alert is not None:
                    counts["alerts"] += 1
                if (rule.state or {}).get("data_issue"):
                    counts["data_issues"] += 1
        except Exception as exc:
            counts["errors"] += 1
            log.exception("Regel %s fehlgeschlagen", rule.id)
            st = dict(rule.state or {})
            st["last_error"] = f"{exc.__class__.__name__}"
            rule.state = st
    db.flush()
    return counts


# --------------------------------------------------------------------------- Validierung
class RuleError(ValueError):
    pass


def validate_rule(kind: str, *, instrument_id: int | None, threshold: float | None, direction: str | None,
                  window_minutes: int | None, hysteresis: float | None, cooldown_minutes: int | None,
                  priority: str | None, channels: list[str] | None) -> dict:
    """Prüft und normalisiert Regelparameter. Gibt Felder mit Standardwerten zurück."""
    from .config import CHANNELS, PRIORITY_ORDER

    meta = RULE_KINDS.get(kind)
    if meta is None:
        raise RuleError(f"Unbekannte Regelart „{kind}“")
    if instrument_id is None:
        raise RuleError("Für diese Regel ist ein Instrument erforderlich")
    if threshold is None:
        threshold = meta["default_threshold"]
    if meta["threshold_label"] and threshold is None:
        raise RuleError(f"{meta['threshold_label']} ist erforderlich")
    if threshold is not None:
        if kind == "price_cross" and threshold <= 0:
            raise RuleError("Kursschwelle muss größer als 0 sein")
        if kind in ("pct_move",) and not (0 < threshold <= 100):
            raise RuleError("Prozentschwelle muss zwischen 0 und 100 liegen")
        if kind == "volume_spike" and threshold <= 1:
            raise RuleError("Volumenfaktor muss größer als 1 sein")
        if kind in ("news", "technical_signal") and not (0 <= threshold <= 1):
            raise RuleError("Wert muss zwischen 0 und 1 liegen")
        if kind == "score_change" and not (0 < threshold <= 100):
            raise RuleError("Punkte müssen zwischen 0 und 100 liegen")
        if kind == "earnings_reminder" and not (0 <= threshold <= 60):
            raise RuleError("Tage müssen zwischen 0 und 60 liegen")
    direction = direction or meta["directions"][0]
    if direction not in meta["directions"]:
        raise RuleError(f"Richtung „{direction}“ ist für diese Regel nicht zulässig")
    if window_minutes is not None:
        if not meta["window"]:
            window_minutes = None
        elif not (1 <= window_minutes <= 60 * 24 * 30):
            raise RuleError("Zeitfenster muss zwischen 1 Minute und 30 Tagen liegen")
    if hysteresis is not None:
        if hysteresis < 0:
            raise RuleError("Hysterese darf nicht negativ sein")
        if not meta["hysteresis"]:
            hysteresis = None
    cooldown = 60 if cooldown_minutes is None else int(cooldown_minutes)
    if not (0 <= cooldown <= 60 * 24 * 14):
        raise RuleError("Abkühlzeit muss zwischen 0 Minuten und 14 Tagen liegen")
    priority = priority or "normal"
    if priority not in PRIORITY_ORDER:
        raise RuleError("Unbekannte Priorität")
    chans = list(dict.fromkeys(["intern"] + [c for c in (channels or []) if c != "intern"]))
    for c in chans:
        if c not in CHANNELS:
            raise RuleError(f"Unbekannter Kanal „{c}“")
    return {"threshold": threshold, "direction": direction, "window_minutes": window_minutes,
            "hysteresis": hysteresis, "cooldown_minutes": cooldown, "priority": priority, "channels": chans}
