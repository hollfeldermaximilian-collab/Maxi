"""Watchlists (Kap. 13): mehrere Listen, Notizen, Kursziele, Benachrichtigungsoptionen.

Benachrichtigungen je Wert werden als *verwaltete* Alarmregeln angelegt
(params.managed_by = "watchlist:<id>", params.item_id, params.role). So gibt es
genau eine Regel-Engine; jede Regel ist sichtbar, nachvollziehbar und einzeln
deaktivierbar. Deaktivierte verwaltete Regeln bleiben bei Synchronisierung deaktiviert.
"""
from __future__ import annotations

from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..data import read
from ..models import AlertRule, Event, Instrument, Score, User, Watchlist, WatchlistItem, utcnow
from ..models_alerts import WatchlistSettings
from ..util import iso

DEFAULT_OPTIONS: dict[str, Any] = {
    "notify_target": True,  # Kursziel-Alarm, sobald ein Kursziel gesetzt ist
    "notify_news": False,
    "news_min_relevance": 0.6,
    "notify_score": False,
    "score_points": 10.0,
    "notify_signals": False,
    "earnings_reminder_days": None,  # z. B. 3 -> Erinnerung 3 Tage vor Quartalszahlen
    "auto_analysis": False,  # automatische KI-Analyse (täglich vor Börsenstart und bei Alarmen)
    "priority": "normal",
    "channels": ["intern"],
}


class WatchlistError(ValueError):
    pass


def normalize_options(raw: dict | None, base: dict | None = None) -> dict:
    from .config import CHANNELS, PRIORITY_ORDER

    opts = dict(DEFAULT_OPTIONS)
    opts.update({k: v for k, v in (base or {}).items() if k in DEFAULT_OPTIONS})
    for k, v in (raw or {}).items():
        if k in DEFAULT_OPTIONS:
            opts[k] = v
    for b in ("notify_target", "notify_news", "notify_score", "notify_signals", "auto_analysis"):
        opts[b] = bool(opts[b])
    try:
        opts["news_min_relevance"] = min(1.0, max(0.0, float(opts["news_min_relevance"])))
        opts["score_points"] = min(100.0, max(1.0, float(opts["score_points"])))
    except (TypeError, ValueError) as exc:
        raise WatchlistError("Ungültiger Zahlenwert in den Optionen") from exc
    days = opts.get("earnings_reminder_days")
    if days in ("", None):
        opts["earnings_reminder_days"] = None
    else:
        try:
            d = int(days)
        except (TypeError, ValueError) as exc:
            raise WatchlistError("Ungültige Tagesanzahl für die Erinnerung") from exc
        if not (0 <= d <= 60):
            raise WatchlistError("Erinnerung: 0 bis 60 Tage")
        opts["earnings_reminder_days"] = d
    if opts["priority"] not in PRIORITY_ORDER:
        raise WatchlistError("Unbekannte Priorität")
    chans = [c for c in (opts.get("channels") or []) if c in CHANNELS]
    opts["channels"] = list(dict.fromkeys(["intern"] + chans))
    return opts


# --------------------------------------------------------------------------- Lesen
def _settings(db: Session, wl_id: int) -> WatchlistSettings | None:
    return db.get(WatchlistSettings, wl_id)


def options_of(db: Session, wl_id: int) -> dict:
    s = _settings(db, wl_id)
    return normalize_options(s.options if s else None)


def auto_analysis_enabled(db: Session, wl_id: int) -> bool:
    return bool(options_of(db, wl_id).get("auto_analysis"))


def get_owned(db: Session, user_id: int, wl_id: int) -> Watchlist:
    wl = db.get(Watchlist, wl_id)
    if wl is None or wl.user_id != user_id:
        raise LookupError("Watchlist")
    return wl


def list_watchlists(db: Session, user_id: int) -> list[dict]:
    rows = list(db.scalars(select(Watchlist).where(Watchlist.user_id == user_id)
                           .order_by(Watchlist.position, Watchlist.id)))
    counts = dict(db.execute(select(WatchlistItem.watchlist_id, func.count(WatchlistItem.id))
                             .group_by(WatchlistItem.watchlist_id)).all())
    out = []
    for wl in rows:
        s = _settings(db, wl.id)
        out.append({"id": wl.id, "name": wl.name, "position": wl.position, "created_at": iso(wl.created_at),
                    "description": s.description if s else None, "item_count": int(counts.get(wl.id, 0)),
                    "options": normalize_options(s.options if s else None)})
    return out


def _managed_rules(db: Session, wl_id: int) -> list[AlertRule]:
    tag = f"watchlist:{wl_id}"
    return [r for r in db.scalars(select(AlertRule)) if (r.params or {}).get("managed_by") == tag]


def _next_earnings(db: Session, ids: list[int]) -> dict[int, dict]:
    if not ids:
        return {}
    today = utcnow().date()
    out: dict[int, dict] = {}
    for ev in db.scalars(select(Event).where(Event.instrument_id.in_(ids), Event.kind == "earnings",
                                             Event.date >= today).order_by(Event.date)):
        if ev.instrument_id not in out:
            out[ev.instrument_id] = {"date": ev.date.isoformat(), "time_known": ev.time_known,
                                     "starts_at": iso(ev.starts_at), "provider": ev.provider, "late": ev.late}
    return out


def _latest_scores(db: Session, ids: list[int]) -> dict[int, dict]:
    from ..data.licensing import viewer_privileged

    if not viewer_privileged():  # Scores/Rankings nur für Eigentümer/Admin
        return {}
    try:
        from ..scoring.read import latest_score  # type: ignore[import-not-found]
    except ImportError:
        latest_score = None
    keys = ("total", "rating", "coverage", "eligible", "as_of", "score_version")
    out: dict[int, dict] = {}
    for iid in ids:
        sc = None
        if latest_score is not None:
            try:
                sc = latest_score(db, iid)
            except Exception:
                sc = None
        if sc is None:
            row = db.scalar(select(Score).where(Score.instrument_id == iid, Score.is_latest.is_(True))
                            .order_by(Score.as_of.desc()).limit(1))
            if row is not None and row.total is not None:
                sc = {"total": row.total, "rating": row.rating, "coverage": row.coverage, "eligible": row.eligible,
                      "as_of": iso(row.as_of), "score_version": row.score_version}
        if sc is not None and sc.get("total") is not None:
            out[iid] = {k: sc.get(k) for k in keys}
    return out


def rule_view(db: Session, r: AlertRule) -> dict:
    from .engine import RULE_KINDS

    inst = db.get(Instrument, r.instrument_id) if r.instrument_id else None
    st = r.state or {}
    return {
        "id": r.id, "kind": r.kind, "kind_label": RULE_KINDS.get(r.kind, {}).get("label", r.kind),
        "instrument_id": r.instrument_id, "ticker": inst.ticker if inst else None, "name": inst.name if inst else None,
        "currency": inst.currency if inst else None,
        "threshold": r.threshold, "direction": r.direction, "window_minutes": r.window_minutes,
        "hysteresis": r.hysteresis, "cooldown_minutes": r.cooldown_minutes, "priority": r.priority,
        "channels": list(r.channels or ["intern"]), "params": r.params or {}, "active": r.active, "note": r.note,
        "created_at": iso(r.created_at), "last_triggered_at": iso(r.last_triggered_at),
        "managed_by": (r.params or {}).get("managed_by"),
        "state": {
            "armed": st.get("armed", True), "last_eval_at": st.get("last_eval_at"), "last_value": st.get("last_value"),
            "data_issue": st.get("data_issue"), "fired": st.get("fired", 0), "suppressed": st.get("suppressed", 0),
            "last_fired_at": st.get("last_fired_at"), "note": st.get("note"), "last_error": st.get("last_error"),
        },
    }


def detail(db: Session, user_id: int, wl_id: int) -> dict:
    wl = get_owned(db, user_id, wl_id)
    s = _settings(db, wl.id)
    items = list(db.scalars(select(WatchlistItem).where(WatchlistItem.watchlist_id == wl.id)
                            .order_by(WatchlistItem.added_at, WatchlistItem.id)))
    ids = [it.instrument_id for it in items]
    quotes = read.quotes(db, ids)
    earnings = _next_earnings(db, ids)
    scores = _latest_scores(db, ids)
    rules_by_inst: dict[int, list[dict]] = {}
    if ids:
        for r in db.scalars(select(AlertRule).where(AlertRule.user_id == user_id, AlertRule.instrument_id.in_(ids))
                            .order_by(AlertRule.id)):
            rules_by_inst.setdefault(r.instrument_id, []).append(rule_view(db, r))
    out_items = []
    for it in items:
        q = quotes.get(it.instrument_id)
        price = q.get("price") if q else None
        valid = bool(q and (q.get("freshness") or {}).get("status") not in ("keine_quelle", None))
        since_added = ((price / it.added_price - 1) * 100) if valid and price and it.added_price else None
        to_target = ((it.target_price / price - 1) * 100) if valid and price and it.target_price else None
        out_items.append({
            "id": it.id, "instrument_id": it.instrument_id, "note": it.note, "target_price": it.target_price,
            "added_price": it.added_price, "added_at": iso(it.added_at), "since_added_pct": since_added,
            "to_target_pct": to_target, "quote": q, "next_earnings": earnings.get(it.instrument_id),
            "score": scores.get(it.instrument_id), "rules": rules_by_inst.get(it.instrument_id, []),
        })
    return {"id": wl.id, "name": wl.name, "position": wl.position, "created_at": iso(wl.created_at),
            "description": s.description if s else None, "options": normalize_options(s.options if s else None),
            "items": out_items}


def containing(db: Session, user_id: int, instrument_id: int) -> list[dict]:
    rows = db.execute(
        select(Watchlist.id, Watchlist.name, WatchlistItem.id, WatchlistItem.target_price, WatchlistItem.note)
        .join(WatchlistItem, WatchlistItem.watchlist_id == Watchlist.id)
        .where(Watchlist.user_id == user_id, WatchlistItem.instrument_id == instrument_id)
    ).all()
    return [{"watchlist_id": r[0], "name": r[1], "item_id": r[2], "target_price": r[3], "note": r[4]} for r in rows]


# --------------------------------------------------------------------------- Schreiben
def create(db: Session, user_id: int, name: str, description: str | None = None,
           options: dict | None = None) -> Watchlist:
    name = (name or "").strip()
    if not name:
        raise WatchlistError("Name fehlt")
    maxpos = db.scalar(select(func.max(Watchlist.position)).where(Watchlist.user_id == user_id))
    wl = Watchlist(user_id=user_id, name=name[:128], position=(int(maxpos) + 1) if maxpos is not None else 0)
    db.add(wl)
    db.flush()
    db.add(WatchlistSettings(watchlist_id=wl.id, description=description or None,
                             options=normalize_options(options)))
    db.flush()
    return wl


def update(db: Session, wl: Watchlist, *, name: str | None = None, description: str | None = None,
           options: dict | None = None, position: int | None = None) -> Watchlist:
    if name is not None:
        if not name.strip():
            raise WatchlistError("Name fehlt")
        wl.name = name.strip()[:128]
    if position is not None:
        wl.position = int(position)
    s = _settings(db, wl.id)
    if s is None:
        s = WatchlistSettings(watchlist_id=wl.id, options=normalize_options(None))
        db.add(s)
    if description is not None:
        s.description = description or None
    if options is not None:
        s.options = normalize_options(options, base=s.options or {})
    db.flush()
    sync_rules(db, wl)
    return wl


def delete(db: Session, wl: Watchlist) -> None:
    for r in _managed_rules(db, wl.id):
        db.delete(r)
    s = _settings(db, wl.id)
    if s is not None:
        db.delete(s)
    db.flush()  # abhängige Zeilen zuerst (keine ORM-Beziehung zu watchlists)
    db.delete(wl)
    db.flush()


def add_item(db: Session, wl: Watchlist, instrument_id: int, *, note: str | None = None,
             target_price: float | None = None) -> WatchlistItem:
    inst = db.get(Instrument, instrument_id)
    if inst is None:
        raise WatchlistError("Instrument nicht gefunden")
    existing = db.scalar(select(WatchlistItem).where(WatchlistItem.watchlist_id == wl.id,
                                                     WatchlistItem.instrument_id == instrument_id))
    if existing is not None:
        raise WatchlistError("Wert ist bereits in dieser Watchlist")
    if target_price is not None and target_price <= 0:
        raise WatchlistError("Kursziel muss größer als 0 sein")
    item = WatchlistItem(watchlist_id=wl.id, instrument_id=instrument_id, note=note or None,
                         target_price=target_price, added_price=read.last_price(db, instrument_id),
                         added_at=utcnow())
    db.add(item)
    db.flush()
    sync_rules(db, wl)
    return item


_UNSET: Any = object()


def update_item(db: Session, wl: Watchlist, item: WatchlistItem, *, note: Any = _UNSET,
                target_price: Any = _UNSET) -> WatchlistItem:
    if note is not _UNSET:
        item.note = note or None
    if target_price is not _UNSET:
        if target_price is not None and float(target_price) <= 0:
            raise WatchlistError("Kursziel muss größer als 0 sein")
        item.target_price = float(target_price) if target_price is not None else None
    db.flush()
    sync_rules(db, wl)
    return item


def remove_item(db: Session, wl: Watchlist, item: WatchlistItem) -> None:
    for r in _managed_rules(db, wl.id):
        if (r.params or {}).get("item_id") == item.id:
            db.delete(r)
    db.delete(item)
    db.flush()


def _desired(item: WatchlistItem, opts: dict, current_price: float | None,
             privileged: bool = True) -> dict[str, dict]:
    want: dict[str, dict] = {}
    if not privileged:  # Nachrichtenbewertung und Scores sind Eigentümerfunktionen
        opts = {**opts, "notify_news": False, "notify_score": False}
    if opts["notify_target"] and item.target_price:
        ref = current_price or item.added_price
        direction = "above" if ref is None or item.target_price >= ref else "below"
        want["target"] = {"kind": "price_cross", "threshold": float(item.target_price), "direction": direction,
                          "hysteresis": round(float(item.target_price) * 0.01, 6), "cooldown_minutes": 24 * 60,
                          "params": {"fire_if_already_met": True}}
    if opts["notify_news"]:
        want["news"] = {"kind": "news", "threshold": float(opts["news_min_relevance"]), "direction": "both",
                        "cooldown_minutes": 30}
    if opts["notify_score"]:
        want["score"] = {"kind": "score_change", "threshold": float(opts["score_points"]), "direction": "both",
                         "cooldown_minutes": 60}
    if opts["notify_signals"]:
        want["signals"] = {"kind": "technical_signal", "threshold": 0.0, "direction": "both",
                           "cooldown_minutes": 60}
    if opts["earnings_reminder_days"] is not None:
        want["earnings"] = {"kind": "earnings_reminder", "threshold": float(opts["earnings_reminder_days"]),
                            "direction": "both", "cooldown_minutes": 0}
    return want


def sync_rules(db: Session, wl: Watchlist) -> dict:
    """Gleicht verwaltete Regeln mit Werten und Optionen der Watchlist ab."""
    opts = options_of(db, wl.id)
    tag = f"watchlist:{wl.id}"
    existing = {((r.params or {}).get("item_id"), (r.params or {}).get("role")): r for r in _managed_rules(db, wl.id)}
    items = list(db.scalars(select(WatchlistItem).where(WatchlistItem.watchlist_id == wl.id)))
    owner = db.get(User, wl.user_id)
    privileged = owner is not None and owner.role in ("owner", "admin")
    keep: set = set()
    created = updated = 0
    for it in items:
        want = _desired(it, opts, read.last_price(db, it.instrument_id), privileged)
        for role, spec in want.items():
            key = (it.id, role)
            keep.add(key)
            params = {"managed_by": tag, "item_id": it.id, "role": role, **spec.get("params", {})}
            r = existing.get(key)
            note = f"Verwaltet von Watchlist „{wl.name}“"
            if r is None:
                db.add(AlertRule(user_id=wl.user_id, instrument_id=it.instrument_id, kind=spec["kind"],
                                 threshold=spec["threshold"], direction=spec["direction"],
                                 hysteresis=spec.get("hysteresis"), cooldown_minutes=spec["cooldown_minutes"],
                                 priority=opts["priority"], channels=list(opts["channels"]), params=params,
                                 state={}, active=True, note=note))
                created += 1
            else:
                if spec["kind"] == "price_cross" and r.threshold == spec["threshold"]:
                    # Richtung des Kursziels bleibt stabil, solange das Ziel unverändert ist
                    spec = {**spec, "direction": r.direction or spec["direction"]}
                if r.threshold != spec["threshold"] or r.direction != spec["direction"]:
                    r.state = {}  # neue Schwelle -> Zustand neu beginnen (aktiv/inaktiv bleibt erhalten)
                r.threshold, r.direction = spec["threshold"], spec["direction"]
                r.hysteresis = spec.get("hysteresis")
                r.cooldown_minutes = spec["cooldown_minutes"]
                r.priority, r.channels, r.params, r.note = opts["priority"], list(opts["channels"]), params, note
                updated += 1
    deleted = 0
    for key, r in existing.items():
        if key not in keep:
            db.delete(r)
            deleted += 1
    db.flush()
    return {"created": created, "updated": updated, "deleted": deleted}


def auto_analysis_targets(db: Session) -> list[int]:
    """Instrumente aller Watchlists mit eingeschalteter automatischer Analyse."""
    ids: set[int] = set()
    # KI-Analysen (Kosten, Eigentümerfunktion) nur für Watchlists von Eigentümer/Admin
    privileged_wls = select(Watchlist.id).join(User, User.id == Watchlist.user_id).where(
        User.role.in_(("owner", "admin")))
    for s in db.scalars(select(WatchlistSettings).where(WatchlistSettings.watchlist_id.in_(privileged_wls))):
        if normalize_options(s.options).get("auto_analysis"):
            ids.update(db.scalars(select(WatchlistItem.instrument_id)
                                  .where(WatchlistItem.watchlist_id == s.watchlist_id)))
    return sorted(ids)


def all_watched_instruments(db: Session) -> list[int]:
    return sorted(set(db.scalars(select(WatchlistItem.instrument_id))))


def is_managed(rule: AlertRule) -> bool:
    return str((rule.params or {}).get("managed_by", "")).startswith("watchlist:")
