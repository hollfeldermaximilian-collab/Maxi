"""Schreibende Datenhaltung mit Validierung, Quarantäne und Provenienz (Kap. 04/05/17).

Regeln:
* Unplausible oder widersprüchliche Werte landen in `quarantine` (mit Datenalarm, Kategorie "daten")
  und werden NICHT in `quotes`/`bars` geschrieben – keine Analyse darauf.
* Ein verspäteter Tick überschreibt nie einen neueren Kurs.
* Gleiche Quelle, geänderter Wert einer abgeschlossenen Kerze → `revision` + 1 (Flag "revidiert").
* Konflikt zweier Quellen über der Toleranz: Die lizenzierte Quelle gewinnt gegen eine niedriger
  lizenzierte; bei gleichem Rang gehen beide Werte in Quarantäne.
* Fehlende Kennzahlen werden nicht gespeichert (keine stillen Nullen).
* Split → `adj_close` wird neu berechnet und Ausreißer-Quarantäne um das Ex-Datum neu geprüft.
* Tickerwechsel → `instrument_symbols` mit valid_from/valid_to.

Qualitäts-Flags (`quality_flags`): konflikt, ausreisser, revidiert, quelle_gewechselt, referenzkurs,
split_bereinigt, adj_anbieter, adj_berechnet, untereinheit_umgerechnet, inoffiziell, unvollstaendig.
"""
from __future__ import annotations

import logging
import math
from collections.abc import Iterable
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import bus
from ..models import (
    Bar,
    CompanyProfile,
    CorporateAction,
    Fundamental,
    Instrument,
    InstrumentSymbol,
    Quarantine,
    Quote,
    Venue,
)
from ..providers import registry
from ..util import clean, num, utcnow
from . import metrics as metric_catalog
from . import read, validate
from .calendar import market_state
from .normalize import normalize_bars, normalize_quote, to_naive_utc
from .settings import cfg

log = logging.getLogger(__name__)

LICENSE_RANK = {"licensed": 3, "public": 2, "unofficial": 1, "demo": 0}
SYNTHETIC = "synthetic"
SLOW_FIELDS = ("market_cap", "avg_volume_20d", "high_52w", "low_52w")
DAY_FIELDS = ("price", "reference_close", "change", "change_pct", "open", "day_high", "day_low", "volume", "bid",
              "ask")


# ============================================================== Hilfen
def provider_license(provider: str | None) -> str | None:
    if provider == SYNTHETIC:
        return "demo"
    if provider in registry.PROVIDERS:
        return registry.license_for(provider)
    return None


def license_rank(lic: str | None) -> int:
    return LICENSE_RANK.get(lic or "", 0)


def region_key(inst: Instrument) -> str | None:
    mic = inst.mic or ""
    if mic in ("XNYS", "XNAS", "ARCX", "BATS", "XCBF", "CMES"):
        return "US"
    if mic in ("XLON",):
        return "UK"
    if mic in ("XETR", "XFRA"):
        return "DE"
    if mic.startswith("X") and mic in ("XPAR", "XAMS", "XBRU", "XMIL", "XMAD", "XHEL", "XSWX", "XDUB", "XLIS",
                                       "XCSE", "XSTO", "XOSL", "XWBO"):
        return "EU"
    if mic in ("XTKS", "XHKG", "XSHG", "XBOM"):
        return "ASIA"
    return None


def calendar_mic(inst: Instrument) -> str | None:
    from .calendar import calendar_mic_for

    return calendar_mic_for(inst.asset_class, inst.mic)


def venue_tz(db: Session, inst: Instrument) -> str | None:
    """Zeitzone für die Datumszuordnung von Tageskerzen (Devisen: Londoner Handelstag)."""
    if inst.asset_class == "crypto":
        return "UTC"
    if inst.asset_class == "fx" or inst.mic == "FX":
        return "Europe/London"
    v = db.get(Venue, inst.mic) if inst.mic else None
    return v.timezone if v else None


def priority_index(kind: str, provider: str | None, inst: Instrument) -> int:
    """Position des Anbieters in der Prioritätsliste (kleiner = bevorzugt)."""
    pr = cfg().get(f"{kind}_priority") or {}
    if isinstance(pr, list):
        lst = pr
    else:
        seg = registry.segment(inst.asset_class, region_key(inst))
        lst = pr.get(seg) or pr.get("default") or []
    try:
        return lst.index(provider)
    except ValueError:
        return 99


def _close(a: float | None, b: float | None, rel: float = 1e-9) -> bool:
    if a is None or b is None:
        return a is b
    return abs(a - b) <= rel * max(1.0, abs(a), abs(b))


def _json_bar(b: dict) -> dict:
    return clean({k: (v.isoformat() if isinstance(v, (datetime, date)) else v) for k, v in b.items()})


def _parse_dt(v: Any) -> datetime | None:
    if isinstance(v, datetime):
        return v
    if not v:
        return None
    try:
        return to_naive_utc(datetime.fromisoformat(str(v).replace("Z", "+00:00")))
    except ValueError:
        return None


def _demo_guard(inst: Instrument, provider: str) -> None:
    """Demo- und Echtdaten werden nie vermischt."""
    is_demo = bool((inst.meta or {}).get("demo"))
    if is_demo and provider != SYNTHETIC:
        raise ValueError(f"Demo-Instrument {inst.ticker} darf keine Daten von {provider} erhalten")
    if not is_demo and provider == SYNTHETIC:
        raise ValueError(f"Echtes Instrument {inst.ticker} darf keine synthetischen Daten erhalten")


# ============================================================== Quarantäne
def quarantine(db: Session, *, kind: str, provider: str | None, reason: str, payload: dict,
               instrument_id: int | None = None, alert: bool = True) -> Quarantine | None:
    """Legt einen Quarantäne-Eintrag an (identische offene Einträge werden nicht dupliziert)."""
    payload = clean(payload)
    dups = db.scalars(select(Quarantine).where(
        Quarantine.instrument_id == instrument_id, Quarantine.kind == kind, Quarantine.provider == provider,
        Quarantine.reason == reason[:255], Quarantine.resolved_at.is_(None)).limit(50))
    if any(d.payload == payload for d in dups):
        return None
    row = Quarantine(instrument_id=instrument_id, kind=kind, provider=provider, reason=reason[:255], payload=payload)
    db.add(row)
    db.flush()
    if alert:
        _data_alert(db, instrument_id, kind, provider, reason)
    return row


def _data_alert(db: Session, instrument_id: int | None, kind: str, provider: str | None, reason: str) -> None:
    try:
        from ..alerts.notify import raise_alert

        inst = db.get(Instrument, instrument_id) if instrument_id else None
        code = reason.split(":")[0]
        with db.begin_nested():
            raise_alert(db, category="daten", kind="quarantaene",
                        title=f"Daten in Quarantäne{': ' + inst.ticker if inst else ''}",
                        message=f"{provider or 'Quelle'} ({kind}): {reason}. Der Wert wird nicht verwendet, "
                                "bis er geprüft ist (Einstellungen › Datenquellen › Quarantäne).",
                        dedupe_key=f"quarantine:{instrument_id}:{kind}:{provider}:{code}", priority="normal",
                        instrument_id=instrument_id, data={"provider": provider, "kind": kind, "reason": reason})
    except Exception as exc:  # noqa: BLE001 – Alarm darf die Datenhaltung nie blockieren
        log.warning("Datenalarm fehlgeschlagen: %s", exc)


# ============================================================== Kurse
def upsert_quote(db: Session, inst: Instrument, raw: dict, provider: str, *, now: datetime | None = None,
                 publish: bool = True, license: str | None = None, delay_minutes: int | None = None) -> dict:
    """Validiert und speichert einen Kurs. Rückgabe {"status": …, "quote": Quote|None, "problems": […]}.

    Status: ok | unchanged | late | lower_priority | conflict | quarantined
    """
    _demo_guard(inst, provider)
    now = now or utcnow()
    q = normalize_quote(raw)
    q["event_time"] = to_naive_utc(q.get("event_time"))
    ac = inst.asset_class
    lic = license or provider_license(provider)
    problems = validate.check_quote(q, ac, now)
    if q.get("event_time") is None:
        problems.append("zeit: Kurszeit fehlt (ohne Zeitstempel kein gültiger Kurs)")
    if ac in ("stock", "etf", "fund") and inst.currency and len(inst.currency) == 3:
        problems += validate.check_currency(q.get("currency"), inst.currency)
    payload = {"quote": _json_bar(q), "provider": provider}
    if problems:
        quarantine(db, kind="quote", provider=provider, reason="; ".join(problems), payload=payload,
                   instrument_id=inst.id)
        return {"status": "quarantined", "quote": db.get(Quote, inst.id), "problems": problems}

    et: datetime = q["event_time"]
    existing = db.get(Quote, inst.id)
    window = timedelta(minutes=int(cfg().get("cross_source_window_minutes", 5)))
    if existing is not None and existing.event_time is not None and existing.price is not None:
        same_provider = existing.provider == provider
        # Quellenvergleich (zeitgleich, verschiedene Quellen)
        if (not same_provider and abs(existing.event_time - et) <= window
                and validate.is_conflict(existing.price, q["price"], ac)):
            reason = (f"konflikt: {provider} {q['price']:.6g} vs. {existing.provider} {existing.price:.6g} "
                      f"(Toleranz {validate.tolerance(ac) * 100:.1f} %)")
            quarantine(db, kind="quote", provider=provider, reason=reason,
                       payload={**payload, "other": {"provider": existing.provider, "price": existing.price,
                                                     "event_time": existing.event_time.isoformat()}},
                       instrument_id=inst.id)
            if license_rank(lic) >= license_rank(existing.license):
                flags = [f for f in (existing.quality_flags or []) if not str(f).startswith("konflikt")]
                existing.quality_flags = flags + [f"konflikt:{provider}"]
                if publish:
                    existing.seq = bus.publish(db, "quotes", read.quote_view(existing, inst))
            return {"status": "conflict", "quote": existing, "problems": [reason]}
        # Verspäteter Tick
        if et < existing.event_time:
            return {"status": "late", "quote": existing, "problems": []}
        if same_provider and et == existing.event_time and _close(existing.price, q["price"]):
            return {"status": "unchanged", "quote": existing, "problems": []}
        # Niedriger lizenzierte Quelle überschreibt keinen aktuellen höherwertigen Kurs
        if (not same_provider and license_rank(lic) < license_rank(existing.license)
                and existing.event_time >= et - timedelta(minutes=30)):
            return {"status": "lower_priority", "quote": existing, "problems": []}
        # Ausreißer gegenüber dem bisherigen Kurs (nur bei zeitnaher Referenz)
        if et - existing.event_time <= timedelta(days=5) and _jump_unexplained(db, inst, existing.price, q["price"],
                                                                                existing.event_time.date(), et.date()):
            reason = (f"ausreisser: Sprung {((q['price'] / existing.price) - 1) * 100:+.1f} % ohne Kapitalmaßnahme "
                      f"(Schwelle {validate.outlier_threshold(ac) * 100:.0f} %)")
            quarantine(db, kind="quote", provider=provider, reason=reason,
                       payload={**payload, "previous": existing.price}, instrument_id=inst.id)
            return {"status": "quarantined", "quote": existing, "problems": [reason]}

    row = existing or Quote(instrument_id=inst.id, quality_flags=[])
    if existing is None:
        db.add(row)
    for f in DAY_FIELDS:
        setattr(row, f, num(q.get(f)))
    for f in SLOW_FIELDS:
        v = num(q.get(f))
        if v is not None:
            setattr(row, f, v)
    # Referenzschluss/Veränderung ergänzen, wenn der Anbieter nur den Vortagesschluss liefert
    ref = row.reference_close
    if ref is None:
        ref = _last_daily_close_before(db, inst.id, et)
        row.reference_close = ref
    if ref is not None and row.price is not None:
        if row.change is None:
            row.change = row.price - ref
        if row.change_pct is None and ref:
            row.change_pct = (row.price / ref - 1.0) * 100.0
    rd = q.get("reference_date")
    row.reference_date = rd if isinstance(rd, date) else None
    row.currency = q.get("currency") or inst.currency
    row.provider = provider
    row.event_time = et
    row.received_at = now
    row.license = lic
    if delay_minutes is None and provider in registry.PROVIDERS:
        delay_minutes = registry.delay_minutes(provider, ac, region_key(inst))
        if q.get("eod_only"):
            delay_minutes = None
    row.delay_minutes = delay_minutes
    ms = q.get("market_state")
    if not ms:
        st = market_state(calendar_mic(inst), now)
        ms = {"open": "open", "always": "open", "break": "closed"}.get(st.state, "closed" if st.state != "unknown" else None)
    row.market_state = ms
    flags = [f for f in (q.get("quality_flags") or []) if f]
    if num(q.get("market_cap")) is not None:
        flags.append("market_cap_anbieter")
    if lic == "unofficial":
        flags.append("inoffiziell")
    if existing is not None and existing.provider != provider:
        flags.append("quelle_gewechselt")
    row.quality_flags = sorted(set(flags))
    db.flush()
    if publish:
        row.seq = bus.publish(db, "quotes", read.quote_view(row, inst))
    db.info.setdefault(UPDATED_QUOTES, set()).add(inst.id)
    return {"status": "ok", "quote": row, "problems": []}


UPDATED_QUOTES = "mi_data_updated_quotes"


def pop_updated_quotes(db: Session) -> list[int]:
    """Instrument-IDs mit neu gespeichertem Kurs seit dem letzten Aufruf (je Session)."""
    return sorted(db.info.pop(UPDATED_QUOTES, set()))


def _last_daily_close_before(db: Session, instrument_id: int, et: datetime) -> float | None:
    day = datetime(et.year, et.month, et.day)
    return db.scalar(select(Bar.close).where(Bar.instrument_id == instrument_id, Bar.interval == "1d",
                                             Bar.ts < day, Bar.complete.is_(True)).order_by(Bar.ts.desc()).limit(1))


def _split_factor_between(db: Session, instrument_id: int, d0: date, d1: date) -> float | None:
    rows = db.scalars(select(CorporateAction).where(
        CorporateAction.instrument_id == instrument_id, CorporateAction.kind == "split",
        CorporateAction.ex_date > d0 - timedelta(days=1), CorporateAction.ex_date <= d1 + timedelta(days=1))).all()
    f = 1.0
    for r in rows:
        if r.value and r.value > 0:
            f *= r.value
    return f if rows else None


def _jump_unexplained(db: Session, inst: Instrument, prev: float | None, new: float | None, d0: date, d1: date) -> bool:
    if not validate.is_outlier_jump(prev, new, inst.asset_class):
        return False
    factor = _split_factor_between(db, inst.id, d0, d1)
    if factor is None:
        return True
    return validate.is_outlier_jump(prev, new, inst.asset_class, explained_factor=factor)


# ============================================================== Kerzen
def upsert_bars(db: Session, inst: Instrument, raw: list[dict], interval: str, provider: str, *,
                currency: str | None = None, split_adjusted: bool = False, license: str | None = None,
                now: datetime | None = None, extra_flags: Iterable[str] = (), recompute: bool = True) -> dict:
    """Validiert und speichert Kerzen. Rückgabe: Zähler je Ergebnis und Befunde."""
    _demo_guard(inst, provider)
    now = now or utcnow()
    lic = license or provider_license(provider)
    tz = venue_tz(db, inst)
    bars, notes = normalize_bars(raw, interval, tz=tz, currency=currency)
    stats = {"inserted": 0, "updated": 0, "revised": 0, "unchanged": 0, "quarantined": 0, "conflicts": 0,
             "notes": notes}
    if not bars:
        return stats
    ac = inst.asset_class
    daily = interval == "1d"
    lo, hi = bars[0]["ts"], bars[-1]["ts"]
    existing = {b.ts: b for b in db.scalars(select(Bar).where(
        Bar.instrument_id == inst.id, Bar.interval == interval, Bar.ts >= lo, Bar.ts <= hi))}
    prev = db.scalar(select(Bar).where(Bar.instrument_id == inst.id, Bar.interval == interval, Bar.ts < lo)
                     .order_by(Bar.ts.desc()).limit(1))
    prev_close = prev.close if prev else None
    prev_ts = prev.ts if prev else None
    st = market_state(calendar_mic(inst), now)
    open_session = st.session_date if st.is_open else None
    base_flags = set(extra_flags)
    if split_adjusted:
        base_flags.add("split_bereinigt")
    if lic == "unofficial":
        base_flags.add("inoffiziell")
    my_prio = priority_index("bars" if daily else "intraday", provider, inst)
    for b in bars:
        ts = b["ts"]
        problems = validate.check_bar(b, ac, now, daily=daily)
        payload = {"bar": _json_bar(b), "interval": interval, "provider": provider, "license": lic,
                   "split_adjusted": split_adjusted, "currency": currency}
        if problems:
            quarantine(db, kind="bar", provider=provider, reason="; ".join(problems), payload=payload,
                       instrument_id=inst.id)
            stats["quarantined"] += 1
            continue
        if (prev_close is not None and prev_ts is not None and ts - prev_ts <= timedelta(days=10)
                and _jump_unexplained(db, inst, prev_close, b["close"], prev_ts.date(), ts.date())):
            reason = (f"ausreisser: Sprung {((b['close'] / prev_close) - 1) * 100:+.1f} % am {ts.date()} "
                      f"ohne Kapitalmaßnahme")
            quarantine(db, kind="bar", provider=provider, reason=reason, payload={**payload, "previous": prev_close},
                       instrument_id=inst.id)
            stats["quarantined"] += 1
            continue
        complete = bool(b.get("complete", True))
        if daily and open_session and ts.date().isoformat() == open_session:
            complete = False
        flags = set(base_flags)
        if b.get("adj_close") is not None:
            flags.add("adj_anbieter")
        if not complete:
            flags.add("unvollstaendig")
        e = existing.get(ts)
        if e is None:
            db.add(Bar(instrument_id=inst.id, interval=interval, ts=ts, open=b.get("open"), high=b.get("high"),
                       low=b.get("low"), close=b["close"], adj_close=b.get("adj_close"), volume=b.get("volume"),
                       complete=complete, provider=provider, received_at=now, revision=0, license=lic,
                       quality_flags=sorted(flags)))
            stats["inserted"] += 1
        elif e.provider == provider or e.provider is None:
            same = all(_close(getattr(e, k), b.get(k)) for k in ("open", "high", "low", "close", "volume"))
            if same and e.complete == complete:
                stats["unchanged"] += 1
            else:
                revise = not same and _was_complete(e, complete)
                _apply_bar(e, b, complete, now, lic, flags)
                if revise:
                    e.revision = (e.revision or 0) + 1
                    e.quality_flags = sorted(set(e.quality_flags or []) | {"revidiert"})
                    stats["revised"] += 1
                else:
                    stats["updated"] += 1
        else:  # andere Quelle für dieselbe Kerze
            if validate.is_conflict(e.close, b["close"], ac):
                stats["conflicts"] += 1
                reason = (f"konflikt: {provider} {b['close']:.6g} vs. {e.provider} {e.close:.6g} am {ts.isoformat()} "
                          f"(Toleranz {validate.tolerance(ac) * 100:.1f} %)")
                other = {"bar": _json_bar({"ts": e.ts, "open": e.open, "high": e.high, "low": e.low, "close": e.close,
                                           "adj_close": e.adj_close, "volume": e.volume}),
                         "provider": e.provider, "license": e.license}
                quarantine(db, kind="bar", provider=provider, reason=reason, payload={**payload, "other": other},
                           instrument_id=inst.id)
                stats["quarantined"] += 1
                if license_rank(lic) >= license_rank(e.license):
                    # gleichrangige Quellen widersprechen sich → bestehender Wert ebenfalls aus der Analyse
                    db.delete(e)
                continue
            e_prio = priority_index("bars" if daily else "intraday", e.provider, inst)
            if license_rank(lic) > license_rank(e.license) or (
                    license_rank(lic) == license_rank(e.license) and my_prio < e_prio):
                _apply_bar(e, b, complete, now, lic, flags | {"quelle_gewechselt"})
                e.provider = provider
                e.revision = (e.revision or 0) + 1
                stats["updated"] += 1
            else:
                stats["unchanged"] += 1
        prev_close, prev_ts = b["close"], ts
    db.flush()
    if daily and recompute and (stats["inserted"] or stats["updated"] or stats["revised"]):
        recompute_adjusted(db, inst.id)
    return stats


def _was_complete(e: Bar, complete_now: bool) -> bool:
    flags = set(e.quality_flags or [])
    return e.complete and complete_now and "unvollstaendig" not in flags


def _apply_bar(e: Bar, b: dict, complete: bool, now: datetime, lic: str | None, flags: set[str]) -> None:
    was_complete = e.complete
    for k in ("open", "high", "low", "close", "adj_close", "volume"):
        setattr(e, k, b.get(k))
    e.complete = complete
    e.received_at = now
    e.license = lic
    keep = {f for f in (e.quality_flags or []) if f in ("revidiert",)}
    if not was_complete:
        keep.discard("revidiert")
    e.quality_flags = sorted(keep | flags)


# ============================================================== Kapitalmaßnahmen
def upsert_corporate_actions(db: Session, inst: Instrument, actions: list[dict], provider: str, *,
                             now: datetime | None = None) -> dict:
    """actions: [{kind: dividend|split|ticker_change|spinoff, ex_date: date, value, pay_date, currency, details}]

    Split-Wert = neue Aktien je alte Aktie (4:1-Split → 4.0); Kurs danach = Kurs vorher / Wert.
    """
    now = now or utcnow()
    stats = {"inserted": 0, "updated": 0, "unchanged": 0, "rejected": 0}
    new_split = False
    changed = False
    for a in actions or []:
        kind = a.get("kind")
        exd = a.get("ex_date")
        if isinstance(exd, datetime):
            exd = exd.date()
        elif isinstance(exd, str):
            try:
                exd = date.fromisoformat(exd[:10])
            except ValueError:
                exd = None
        val = num(a.get("value"))
        if kind not in ("dividend", "split", "ticker_change", "spinoff") or exd is None:
            stats["rejected"] += 1
            continue
        if kind in ("dividend", "split") and (val is None or val <= 0 or (kind == "split" and _close(val, 1.0))):
            stats["rejected"] += 1
            continue
        row = db.scalar(select(CorporateAction).where(CorporateAction.instrument_id == inst.id,
                                                      CorporateAction.kind == kind, CorporateAction.ex_date == exd))
        if row is None:
            db.add(CorporateAction(instrument_id=inst.id, kind=kind, ex_date=exd, pay_date=a.get("pay_date"),
                                   value=val, currency=a.get("currency"), details=clean(a.get("details") or {}),
                                   provider=provider, received_at=now))
            stats["inserted"] += 1
            changed = True
            new_split = new_split or kind == "split"
        elif not _close(row.value, val):
            hist = list((row.details or {}).get("revisions") or [])
            hist.append({"value": row.value, "provider": row.provider, "received_at": row.received_at.isoformat()
                         if row.received_at else None})
            row.details = {**(row.details or {}), "revisions": hist}
            row.value, row.provider, row.received_at = val, provider, now
            stats["updated"] += 1
            changed = True
            new_split = new_split or kind == "split"
        else:
            stats["unchanged"] += 1
    db.flush()
    if changed:
        recompute_adjusted(db, inst.id)
    if new_split:
        stats["reprocessed"] = reprocess_quarantine(db, inst)
    return stats


def recompute_adjusted(db: Session, instrument_id: int) -> int:
    """Berechnet adj_close aller Tageskerzen aus Kapitalmaßnahmen neu (Rückwärtsbereinigung).

    Faktor je Kerze = Π Split-Faktoren (1/Wert) und Dividendenfaktoren (1 − Dividende/Vortagesschluss) aller
    Maßnahmen mit Ex-Datum NACH der Kerze. Bereits split-bereinigte Anbieterdaten werden für Splits, die beim
    Abruf schon bekannt waren, nicht doppelt bereinigt. Ohne Kapitalmaßnahmen bleibt adj_close unverändert.
    """
    actions = list(db.scalars(select(CorporateAction).where(
        CorporateAction.instrument_id == instrument_id, CorporateAction.kind.in_(("split", "dividend")))
        .order_by(CorporateAction.ex_date)))
    if not actions:
        return 0
    bars = list(db.scalars(select(Bar).where(Bar.instrument_id == instrument_id, Bar.interval == "1d")
                           .order_by(Bar.ts)))
    if not bars:
        return 0
    dates = [b.ts.date() for b in bars]
    import bisect

    div_factor: dict[int, float] = {}  # Index der Aktion → Faktor
    for i, a in enumerate(actions):
        if a.kind != "dividend":
            continue
        j = bisect.bisect_left(dates, a.ex_date) - 1  # letzte Kerze vor dem Ex-Tag
        if j < 0:
            continue
        pc = bars[j].close
        if pc and pc > (a.value or 0) > 0:
            div_factor[i] = 1.0 - a.value / pc
    n = 0
    for b in bars:
        d = b.ts.date()
        flags = set(b.quality_flags or [])
        f = 1.0
        for i, a in enumerate(actions):
            if a.ex_date <= d:
                continue
            if a.kind == "split" and a.value:
                already = "split_bereinigt" in flags and b.received_at is not None and a.received_at is not None \
                    and a.received_at <= b.received_at
                if not already:
                    f /= a.value
            elif a.kind == "dividend" and i in div_factor:
                f *= div_factor[i]
        new = b.close * f if b.close is not None else None
        if new is not None and not _close(b.adj_close, new, 1e-12):
            b.adj_close = new
            n += 1
        b.quality_flags = sorted((flags - {"adj_anbieter"}) | {"adj_berechnet"})
    db.flush()
    return n


def reprocess_quarantine(db: Session, inst: Instrument) -> int:
    """Prüft offene Ausreißer-Kerzen nach einer neuen Kapitalmaßnahme erneut."""
    rows = list(db.scalars(select(Quarantine).where(
        Quarantine.instrument_id == inst.id, Quarantine.kind == "bar", Quarantine.resolved_at.is_(None),
        Quarantine.reason.like("ausreisser%")).order_by(Quarantine.id)))
    accepted = 0
    for q in rows:
        p = q.payload or {}
        bar = dict(p.get("bar") or {})
        bar["ts"] = _parse_dt(bar.get("ts"))
        if bar["ts"] is None:
            continue
        before = db.scalar(select(Quarantine.id).order_by(Quarantine.id.desc()).limit(1)) or 0
        st = upsert_bars(db, inst, [bar], p.get("interval") or "1d", q.provider or "unbekannt",
                         split_adjusted=bool(p.get("split_adjusted")), license=p.get("license"), recompute=False)
        if st["inserted"] or st["updated"] or st["revised"] or st["unchanged"]:
            q.resolved_at = utcnow()
            q.resolution = "automatisch übernommen: durch Kapitalmaßnahme erklärt"
            accepted += 1
        else:  # erneut quarantäniert → neuen Doppel-Eintrag entfernen, alten offen lassen
            for dup in db.scalars(select(Quarantine).where(Quarantine.id > before, Quarantine.instrument_id == inst.id)):
                db.delete(dup)
    db.flush()
    if accepted:
        recompute_adjusted(db, inst.id)
    return accepted


def resolve_quarantine(db: Session, qid: int, action: str, note: str | None = None, user: str | None = None) -> dict:
    """Admin-Entscheidung: action = accept (Wert übernehmen) | reject (verwerfen)."""
    q = db.get(Quarantine, qid)
    if q is None:
        raise KeyError(qid)
    if q.resolved_at is not None:
        return {"status": "bereits_erledigt", "id": qid}
    result: dict = {"status": "verworfen"}
    if action == "accept" and q.instrument_id:
        inst = db.get(Instrument, q.instrument_id)
        p = q.payload or {}
        if inst is not None and q.kind == "bar" and p.get("bar"):
            bar = dict(p["bar"])
            bar["ts"] = _parse_dt(bar.get("ts"))
            # bewusste Übernahme: bestehende Kerze ersetzen, ohne erneute Ausreißer-/Konfliktprüfung
            e = db.get(Bar, (inst.id, p.get("interval") or "1d", bar["ts"]))
            if e is not None:
                db.delete(e)
                db.flush()
            db.add(Bar(instrument_id=inst.id, interval=p.get("interval") or "1d", ts=bar["ts"], open=bar.get("open"),
                       high=bar.get("high"), low=bar.get("low"), close=bar["close"], adj_close=bar.get("adj_close"),
                       volume=bar.get("volume"), complete=True, provider=q.provider, received_at=utcnow(),
                       revision=0, license=p.get("license"), quality_flags=["manuell_freigegeben"]))
            db.flush()
            recompute_adjusted(db, inst.id)
            result = {"status": "uebernommen"}
        elif inst is not None and q.kind == "quote" and p.get("quote"):
            raw = dict(p["quote"])
            raw["event_time"] = _parse_dt(raw.get("event_time"))
            row = db.get(Quote, inst.id) or Quote(instrument_id=inst.id)
            if row.instrument_id and row not in db:
                db.add(row)
            if row.event_time is None or (raw["event_time"] and raw["event_time"] >= row.event_time):
                for f in DAY_FIELDS + SLOW_FIELDS:
                    if f in raw:
                        setattr(row, f, num(raw.get(f)))
                row.event_time, row.provider, row.received_at = raw["event_time"], q.provider, utcnow()
                row.license = provider_license(q.provider)
                row.quality_flags = ["manuell_freigegeben"]
                db.flush()
                row.seq = bus.publish(db, "quotes", read.quote_view(row, inst))
                result = {"status": "uebernommen"}
            else:
                result = {"status": "veraltet_nicht_uebernommen"}
    q.resolved_at = utcnow()
    q.resolution = (f"{'übernommen' if result['status'] == 'uebernommen' else 'verworfen'}"
                    f"{' von ' + user if user else ''}{': ' + note if note else ''}")[:255]
    db.flush()
    return {"id": qid, **result}


# ============================================================== Symbole / Tickerwechsel
def set_provider_symbol(db: Session, inst: Instrument, provider: str, symbol: str) -> None:
    """Setzt das aktuelle Anbieter-Symbol (idempotent, ohne Historie – für Erstanlage)."""
    cur = db.scalar(select(InstrumentSymbol).where(InstrumentSymbol.instrument_id == inst.id,
                                                   InstrumentSymbol.provider == provider,
                                                   InstrumentSymbol.valid_to.is_(None)))
    if cur is None:
        clash = db.scalar(select(InstrumentSymbol).where(InstrumentSymbol.provider == provider,
                                                         InstrumentSymbol.symbol == symbol,
                                                         InstrumentSymbol.valid_from.is_(None)))
        if clash is not None:
            return
        db.add(InstrumentSymbol(instrument_id=inst.id, provider=provider, symbol=symbol))
    elif cur.symbol != symbol and cur.valid_from is None:
        cur.symbol = symbol
    db.flush()


def rename_symbol(db: Session, inst: Instrument, provider: str, new_symbol: str, on: date, *,
                  new_ticker: str | None = None) -> None:
    """Tickerwechsel ab `on`: altes Symbol gilt bis on−1, neues ab on. Optional Anzeige-Ticker ändern."""
    cur = db.scalar(select(InstrumentSymbol).where(InstrumentSymbol.instrument_id == inst.id,
                                                   InstrumentSymbol.provider == provider,
                                                   InstrumentSymbol.valid_to.is_(None)))
    if cur is not None and cur.symbol == new_symbol:
        return
    old_symbol = cur.symbol if cur else None
    if cur is not None:
        cur.valid_to = on - timedelta(days=1)
    db.add(InstrumentSymbol(instrument_id=inst.id, provider=provider, symbol=new_symbol, valid_from=on))
    if new_ticker and new_ticker != inst.ticker:
        if db.scalar(select(Instrument.id).where(Instrument.ticker == new_ticker, Instrument.id != inst.id)):
            raise ValueError(f"Ticker {new_ticker} ist bereits vergeben")
        old_ticker = inst.ticker
        meta = dict(inst.meta or {})
        meta["previous_tickers"] = list(meta.get("previous_tickers") or []) + [{"ticker": old_ticker,
                                                                                 "until": (on - timedelta(days=1)).isoformat()}]
        inst.meta = meta
        inst.ticker = new_ticker
        exists = db.scalar(select(CorporateAction).where(CorporateAction.instrument_id == inst.id,
                                                         CorporateAction.kind == "ticker_change",
                                                         CorporateAction.ex_date == on))
        if exists is None:
            db.add(CorporateAction(instrument_id=inst.id, kind="ticker_change", ex_date=on,
                                   details={"old": old_ticker, "new": new_ticker, "provider": provider,
                                            "old_symbol": old_symbol, "new_symbol": new_symbol},
                                   provider=provider))
    db.flush()


# ============================================================== Fundamentaldaten / Profil
ROLLING_PERIODS = ("TTM", "LATEST")


def upsert_fundamentals(db: Session, inst: Instrument, rows: list[dict], provider: str, *,
                        now: datetime | None = None) -> dict:
    """Point-in-time-Speicherung. Gleicher Wert → unverändert; abweichender Wert → neue Revision.
    TTM/LATEST-Kennzahlen (laufende Marktkennzahlen ohne Einreichung) werden in-place aktualisiert."""
    now = now or utcnow()
    stats = {"inserted": 0, "revised": 0, "updated": 0, "unchanged": 0, "skipped_missing": 0, "skipped_unknown": 0}
    ordered = sorted(rows or [], key=lambda r: (r.get("filed_at") or datetime.min))
    cache: dict[tuple[str, str], Fundamental | None] = {}
    for r in ordered:
        metric, period = r.get("metric"), r.get("period")
        v = r.get("value")
        if v is None or not isinstance(v, (int, float)) or not math.isfinite(v) or not period:
            stats["skipped_missing"] += 1
            continue
        if not metric_catalog.known(metric):
            stats["skipped_unknown"] += 1
            continue
        key = (metric, period)
        if key not in cache:
            cache[key] = db.scalar(select(Fundamental).where(
                Fundamental.instrument_id == inst.id, Fundamental.metric == metric, Fundamental.period == period,
                Fundamental.provider == provider).order_by(Fundamental.revision.desc()).limit(1))
        last = cache[key]
        if last is not None and _close(last.value, float(v), 1e-9):
            stats["unchanged"] += 1
            continue
        if last is not None and period in ROLLING_PERIODS:
            last.value, last.unit, last.period_end = float(v), r.get("unit"), r.get("period_end")
            last.received_at, last.source_ref = now, (r.get("source_ref") or "")[:255] or None
            stats["updated"] += 1
            continue
        row = Fundamental(instrument_id=inst.id, metric=metric, period=period, period_end=r.get("period_end"),
                          value=float(v), unit=r.get("unit"), filed_at=r.get("filed_at"), provider=provider,
                          source_ref=(r.get("source_ref") or "")[:255] or None, received_at=now,
                          revision=(last.revision + 1) if last is not None else 0)
        db.add(row)
        cache[key] = row
        stats["revised" if last is not None else "inserted"] += 1
    db.flush()
    return stats


def upsert_profile(db: Session, inst: Instrument, prof: dict | None, provider: str, *,
                   now: datetime | None = None) -> bool:
    """Profil speichern und leere Stammdatenfelder ergänzen (ISIN nur mit gültiger Prüfziffer)."""
    if not prof:
        return False
    now = now or utcnow()
    row = db.get(CompanyProfile, inst.id)
    if row is None:
        row = CompanyProfile(instrument_id=inst.id, data={})
        db.add(row)
    for f in ("description", "website"):
        if prof.get(f):
            setattr(row, f, str(prof[f])[:20000] if f == "description" else str(prof[f])[:255])
    emp = num(prof.get("employees"))
    if emp is not None and emp >= 0:
        row.employees = int(emp)
    ipo = prof.get("ipo_date") or prof.get("ipo")
    if isinstance(ipo, str):
        try:
            ipo = date.fromisoformat(ipo[:10])
        except ValueError:
            ipo = None
    if isinstance(ipo, date):
        row.ipo_date = ipo
    if prof.get("management"):
        row.management = list(prof["management"])
    extra = {k: prof[k] for k in ("peers", "logo", "exchange", "ceo", "phone", "address") if prof.get(k)}
    row.data = clean({**(row.data or {}), **extra, "source": provider})
    row.provider, row.received_at = provider, now
    isin = (prof.get("isin") or "").strip().upper() or None
    if isin and not inst.isin and validate.valid_isin(isin):
        clash = db.scalar(select(Instrument.id).where(Instrument.isin == isin, Instrument.id != inst.id))
        if clash is None:
            inst.isin = isin
    for f in ("sector", "industry", "country"):
        if prof.get(f) and not getattr(inst, f):
            setattr(inst, f, str(prof[f])[:128 if f == "industry" else 64])
    if prof.get("name") and (not inst.name or inst.name == inst.ticker):
        inst.name = str(prof["name"])[:255]
    db.flush()
    return True


# ============================================================== abgeleitete Kurswerte
def refresh_derived(db: Session, inst: Instrument) -> dict:
    """avg_volume_20d aus den eigenen Tageskerzen (≥ 20 vollständige Kerzen nötig) und Marktkapitalisierung
    aus Kurs × Aktienanzahl (nur bei gleicher Währung und Aktienanzahl aus einer Einreichung ≤ 400 Tage)."""
    q = db.get(Quote, inst.id)
    if q is None:
        return {}
    out: dict = {}
    vols = [v for v in db.scalars(select(Bar.volume).where(Bar.instrument_id == inst.id, Bar.interval == "1d",
                                                           Bar.complete.is_(True)).order_by(Bar.ts.desc()).limit(20))]
    vols = [v for v in vols if v is not None]
    if len(vols) == 20 and inst.asset_class not in ("fx", "index", "rate", "volatility"):
        q.avg_volume_20d = sum(vols) / 20.0
        out["avg_volume_20d"] = q.avg_volume_20d
    if inst.asset_class == "stock" and q.price is not None and (q.currency or "").upper() == (inst.currency or "").upper():
        f = db.scalar(select(Fundamental).where(Fundamental.instrument_id == inst.id,
                                                Fundamental.metric == "shares_outstanding")
                      .order_by(Fundamental.period_end.desc(), Fundamental.revision.desc()).limit(1))
        fresh = f is not None and f.value and f.period_end and (utcnow().date() - f.period_end).days <= 400
        if fresh and not any(str(x) == "market_cap_anbieter" for x in (q.quality_flags or [])):
            cap = q.price * f.value
            # Aktienanzahl einer anderen Gattung (z. B. Berkshire: A-Aktien zum Kurs der B-Aktie) ergibt Unsinn –
            # dann lieber keine Marktkapitalisierung als eine falsche
            q.market_cap = cap if _cap_plausible(db, inst, cap, q.currency) else None
            out["market_cap"] = q.market_cap
    db.flush()
    return out


MIN_CAP_TO_SALES = 0.02  # Marktkapitalisierung unter 2 % des Jahresumsatzes kommt bei börsennotierten Firmen nicht vor


def _cap_plausible(db: Session, inst: Instrument, cap: float, ccy: str | None) -> bool:
    """Grobe Plausibilität Kurs × Aktienanzahl gegen den letzten Jahresumsatz (Währung umgerechnet)."""
    rev = db.scalar(select(Fundamental).where(Fundamental.instrument_id == inst.id, Fundamental.metric == "revenue",
                                              Fundamental.period.like("FY%"))
                    .order_by(Fundamental.period_end.desc(), Fundamental.revision.desc()).limit(1))
    if rev is None or not rev.value or rev.value <= 0:
        return True
    sales = rev.value
    if rev.unit and ccy and rev.unit.upper() != ccy.upper():
        from .read import fx_rate

        fx = fx_rate(db, rev.unit.upper(), ccy.upper())
        if not fx:
            return True  # ohne Devisenkurs keine Aussage
        sales *= fx
    return cap / sales >= MIN_CAP_TO_SALES


# ============================================================== Abfragen für Admin/Provenienz
def provenance(db: Session, inst: Instrument) -> dict:
    """Herkunft aller Daten eines Instruments (für UI „Quelle & Qualität“)."""
    q = db.get(Quote, inst.id)
    bar_stats = db.execute(select(Bar.interval, Bar.provider, Bar.license).where(Bar.instrument_id == inst.id)
                           .distinct()).all()
    counts = {}
    for interval, prov, lic in bar_stats:
        n, first, last, revs = db.execute(select(func.count(), func.min(Bar.ts), func.max(Bar.ts),
                                                 func.sum(Bar.revision)).where(
            Bar.instrument_id == inst.id, Bar.interval == interval, Bar.provider == prov)).one()
        counts.setdefault(interval, []).append({"provider": prov, "license": lic, "count": n,
                                                "first": first.isoformat() if first else None,
                                                "last": last.isoformat() if last else None,
                                                "revisions": int(revs or 0)})
    funds = db.execute(select(Fundamental.provider, func.count(), func.max(Fundamental.received_at))
                       .where(Fundamental.instrument_id == inst.id).group_by(Fundamental.provider)).all()
    symbols = [{"provider": s.provider, "symbol": s.symbol, "valid_from": s.valid_from.isoformat() if s.valid_from else None,
                "valid_to": s.valid_to.isoformat() if s.valid_to else None}
               for s in db.scalars(select(InstrumentSymbol).where(InstrumentSymbol.instrument_id == inst.id)
                                   .order_by(InstrumentSymbol.provider, InstrumentSymbol.valid_from))]
    actions = [{"kind": a.kind, "ex_date": a.ex_date.isoformat(), "value": a.value, "currency": a.currency,
                "provider": a.provider, "details": a.details}
               for a in db.scalars(select(CorporateAction).where(CorporateAction.instrument_id == inst.id)
                                   .order_by(CorporateAction.ex_date.desc()).limit(50))]
    open_q = db.scalars(select(Quarantine).where(Quarantine.instrument_id == inst.id,
                                                 Quarantine.resolved_at.is_(None)).order_by(Quarantine.id.desc())
                        .limit(20)).all()
    prof = db.get(CompanyProfile, inst.id)
    return clean({
        "instrument_id": inst.id, "ticker": inst.ticker,
        "quote": read.quote_view(q, inst) if q else None,
        "quote_source": ({"provider": q.provider, "license": q.license, "delay_minutes": q.delay_minutes,
                          "event_time": q.event_time, "received_at": q.received_at,
                          "entitlement": registry.as_dict(q.provider) if q.provider in registry.PROVIDERS else None}
                         if q else None),
        "bars": counts,
        "fundamentals": [{"provider": p, "count": n, "last_received": r} for p, n, r in funds],
        "profile": {"provider": prof.provider, "received_at": prof.received_at} if prof else None,
        "symbols": symbols,
        "corporate_actions": actions,
        "quarantine_open": [{"id": x.id, "kind": x.kind, "provider": x.provider, "reason": x.reason,
                             "created_at": x.created_at} for x in open_q],
    })


def open_quarantine_count(db: Session, instrument_id: int | None = None) -> int:
    q = select(func.count()).select_from(Quarantine).where(Quarantine.resolved_at.is_(None))
    if instrument_id is not None:
        q = q.where(Quarantine.instrument_id == instrument_id)
    return int(db.scalar(q) or 0)


__all__ = [
    "upsert_quote", "upsert_bars", "upsert_corporate_actions", "recompute_adjusted", "reprocess_quarantine",
    "resolve_quarantine", "set_provider_symbol", "rename_symbol", "upsert_fundamentals", "upsert_profile",
    "refresh_derived", "provenance", "quarantine", "open_quarantine_count",
]
