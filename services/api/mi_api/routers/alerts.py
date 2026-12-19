"""Alarme, Alarmregeln, Zustellung und Benachrichtigungseinstellungen (Kap. 13) – F-ALERTS.

Pflichtpfad: POST /v1/alerts legt eine Alarmregel an. GET /v1/alerts liefert den Alarm-Feed.
Statische Pfade stehen vor /alerts/{alert_id}.
"""
from __future__ import annotations

import re
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, Query, Request
from mi import settings_store
from mi.alerts import config as acfg
from mi.alerts import delivery, engine
from mi.alerts.watchlists import is_managed, rule_view
from mi.data import read
from mi.models import Alert, AlertDelivery, AlertRule, Instrument, PushSubscription, User, utcnow
from mi.platform.audit import audit
from mi.platform.policy import is_privileged_role
from mi.util import clean, iso
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from ..deps import client_ip, current_user, get_db, require_admin, require_verified_writes
from ..errors import ApiError, not_found
from ..pagination import Page

router = APIRouter(prefix="/alerts", tags=["Alarme"], dependencies=[Depends(require_verified_writes)])

CATEGORIES = {"markt", "daten", "system"}


# --------------------------------------------------------------------------- Schemas
class RuleIn(BaseModel):
    kind: str
    instrument_id: int | None = None
    ticker: str | None = Field(None, max_length=48)
    threshold: float | None = None
    direction: str | None = None
    window_minutes: int | None = None
    hysteresis: float | None = None
    cooldown_minutes: int | None = None
    priority: str | None = None
    channels: list[str] | None = None
    params: dict | None = None
    note: str | None = Field(None, max_length=2000)
    active: bool = True


class RuleUpdate(BaseModel):
    threshold: float | None = None
    direction: str | None = None
    window_minutes: int | None = None
    hysteresis: float | None = None
    cooldown_minutes: int | None = None
    priority: str | None = None
    channels: list[str] | None = None
    params: dict | None = None
    note: str | None = Field(None, max_length=2000)
    active: bool | None = None


class TestIn(BaseModel):
    channels: list[str] | None = None


class PushKeys(BaseModel):
    p256dh: str = Field(..., min_length=10, max_length=255)
    auth: str = Field(..., min_length=4, max_length=255)


class PushSubscriptionIn(BaseModel):
    endpoint: str = Field(..., min_length=10, max_length=2048)
    keys: PushKeys


class PushUnsubscribe(BaseModel):
    endpoint: str = Field(..., min_length=10, max_length=2048)


class SettingsIn(BaseModel):
    delivery: dict | None = None
    early_warning: dict | None = None


# --------------------------------------------------------------------------- Hilfen
def _alert_view(db: Session, a: Alert, *, deliveries: list[AlertDelivery] | None = None, full: bool = False) -> dict:
    inst = db.get(Instrument, a.instrument_id) if a.instrument_id else None
    out = {
        "id": a.id, "category": a.category, "kind": a.kind, "priority": a.priority, "title": a.title,
        "message": a.message, "created_at": iso(a.created_at), "read_at": iso(a.read_at), "rule_id": a.rule_id,
        "instrument_id": a.instrument_id, "ticker": inst.ticker if inst else None, "name": inst.name if inst else None,
        "deliveries": [{"id": d.id, "channel": d.channel, "status": d.status, "attempts": d.attempts,
                        "last_error": d.last_error, "sent_at": iso(d.sent_at),
                        "next_attempt_at": iso(d.next_attempt_at)} for d in (deliveries or [])],
    }
    obs = (a.data or {}).get("observation") or {}
    out["data_time"] = obs.get("data_time")
    out["freshness"] = obs.get("freshness")
    if full:
        out["data"] = a.data or {}
        out["dedupe_key"] = a.dedupe_key
    return out


def _deliveries_for(db: Session, ids: list[int]) -> dict[int, list[AlertDelivery]]:
    out: dict[int, list[AlertDelivery]] = {}
    if not ids:
        return out
    for d in db.scalars(select(AlertDelivery).where(AlertDelivery.alert_id.in_(ids)).order_by(AlertDelivery.id)):
        out.setdefault(d.alert_id, []).append(d)
    return out


def _privileged(user: User) -> bool:
    return is_privileged_role(user.role)


def _visible(user: User):
    """Eigene Alarme; System-/Datenalarme (ohne Konto) nur für Eigentümer/Admin."""
    if _privileged(user):
        return (Alert.user_id == user.id) | (Alert.user_id.is_(None))
    return Alert.user_id == user.id


def _check_kind(user: User, kind: str | None) -> None:
    if kind is not None and not _privileged(user) and kind not in engine.USER_RULE_KINDS:
        raise ApiError(403, "nur_eigentuemer", "Diese Alarmart steht nur dem Eigentümer zur Verfügung")


def _own_rule(db: Session, user: User, rule_id: int) -> AlertRule:
    r = db.get(AlertRule, rule_id)
    if r is None or r.user_id != user.id:
        raise not_found("Alarmregel")
    return r


def _own_alert(db: Session, user: User, alert_id: int) -> Alert:
    a = db.get(Alert, alert_id)
    if a is None or (a.user_id is not None and a.user_id != user.id) or (a.user_id is None and not _privileged(user)):
        raise not_found("Alarm")
    return a


def _observation_hint(db: Session, rule: AlertRule) -> dict:
    obs = engine.observe(db, rule)
    hint = None
    if not obs.ok:
        hint = f"Derzeit keine verwertbaren Daten: {obs.issue}. Die Regel bleibt aktiv und wartet auf gültige Daten."
    elif obs.mode == "threshold" and obs.condition:
        hint = "Die Bedingung ist bereits erfüllt."
        if rule.kind == "price_cross" and not (rule.params or {}).get("fire_if_already_met"):
            hint += " Ein Alarm folgt erst nach erneutem Kreuzen der Schwelle."
    return {"ok": obs.ok, "value": obs.value, "condition": obs.condition, "issue": obs.issue,
            "freshness": obs.freshness, "data_time": iso(obs.data_time), "hint": hint}


# --------------------------------------------------------------------------- Feed
@router.get("")
def feed(page: Page = Depends(), category: str | None = None, priority: str | None = None,
         unread: bool | None = None, instrument_id: int | None = None, kind: str | None = None,
         user: User = Depends(current_user), db: Session = Depends(get_db)):
    q = select(Alert).where(_visible(user))
    if category:
        if category not in CATEGORIES:
            raise ApiError(422, "validierung", "Unbekannte Kategorie")
        q = q.where(Alert.category == category)
    if priority:
        q = q.where(Alert.priority == priority)
    if unread:
        q = q.where(Alert.read_at.is_(None))
    if instrument_id:
        q = q.where(Alert.instrument_id == instrument_id)
    if kind:
        q = q.where(Alert.kind == kind)
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    rows = list(db.scalars(q.order_by(Alert.created_at.desc(), Alert.id.desc())
                           .offset(page.offset).limit(page.limit + 1)))
    dl = _deliveries_for(db, [a.id for a in rows])
    return clean(page.result([_alert_view(db, a, deliveries=dl.get(a.id)) for a in rows], total))


@router.get("/unread-count")
def unread_count(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(Alert.priority, func.count(Alert.id)).where(_visible(user), Alert.read_at.is_(None))
                      .group_by(Alert.priority)).all()
    by = {p: int(n) for p, n in rows}
    return {"count": sum(by.values()), "by_priority": by}


@router.post("/read-all")
def read_all(category: str | None = None, user: User = Depends(current_user), db: Session = Depends(get_db)):
    stmt = update(Alert).where(_visible(user), Alert.read_at.is_(None)).values(read_at=utcnow())
    if category:
        stmt = stmt.where(Alert.category == category)
    res = db.execute(stmt)
    db.commit()
    return {"updated": res.rowcount or 0}


# --------------------------------------------------------------------------- Regeln
@router.get("/rules/meta")
def rules_meta(user: User = Depends(current_user)):
    kinds = engine.RULE_KINDS if _privileged(user) else {k: v for k, v in engine.RULE_KINDS.items()
                                                         if k in engine.USER_RULE_KINDS}
    return {"kinds": kinds, "priorities": list(acfg.PRIORITY_ORDER), "channels": list(acfg.CHANNELS)}


@router.get("/rules")
def list_rules(instrument_id: int | None = None, active: bool | None = None, managed: bool | None = None,
               user: User = Depends(current_user), db: Session = Depends(get_db)):
    q = select(AlertRule).where(AlertRule.user_id == user.id)
    if instrument_id:
        q = q.where(AlertRule.instrument_id == instrument_id)
    if active is not None:
        q = q.where(AlertRule.active.is_(active))
    rows = list(db.scalars(q.order_by(AlertRule.id.desc())))
    if managed is not None:
        rows = [r for r in rows if is_managed(r) == managed]
    return clean({"items": [rule_view(db, r) for r in rows]})


def _create_rule(body: RuleIn, user: User, db: Session) -> AlertRule:
    _check_kind(user, body.kind)
    ref = body.instrument_id if body.instrument_id is not None else body.ticker
    inst = read.instrument(db, ref) if ref is not None else None
    if ref is not None and inst is None:
        raise not_found("Instrument")
    try:
        fields = engine.validate_rule(body.kind, instrument_id=inst.id if inst else None, threshold=body.threshold,
                                      direction=body.direction, window_minutes=body.window_minutes,
                                      hysteresis=body.hysteresis, cooldown_minutes=body.cooldown_minutes,
                                      priority=body.priority, channels=body.channels)
    except engine.RuleError as exc:
        raise ApiError(422, "validierung", str(exc)) from None
    params = {k: v for k, v in (body.params or {}).items() if k in ("kinds", "fire_if_already_met")}
    rule = AlertRule(user_id=user.id, instrument_id=inst.id if inst else None, kind=body.kind, params=params,
                     state={}, active=body.active, note=body.note, **fields)
    db.add(rule)
    db.flush()
    return rule


@router.post("", status_code=201)
def create_rule(body: RuleIn, request: Request, user: User = Depends(current_user), db: Session = Depends(get_db)):
    rule = _create_rule(body, user, db)
    hint = _observation_hint(db, rule)
    audit(db, "alert_rule.create", user_id=user.id, target=f"alert_rule:{rule.id}", ip=client_ip(request),
          kind=rule.kind, instrument_id=rule.instrument_id)
    db.commit()
    return clean({**rule_view(db, rule), "observation": hint})


@router.get("/rules/{rule_id}")
def get_rule(rule_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    r = _own_rule(db, user, rule_id)
    recent = list(db.scalars(select(Alert).where(Alert.rule_id == r.id).order_by(Alert.id.desc()).limit(20)))
    return clean({**rule_view(db, r), "recent_alerts": [_alert_view(db, a) for a in recent]})


@router.put("/rules/{rule_id}")
def update_rule(rule_id: int, body: RuleUpdate, request: Request, user: User = Depends(current_user),
                db: Session = Depends(get_db)):
    r = _own_rule(db, user, rule_id)
    data = body.model_dump(exclude_unset=True)
    managed = is_managed(r)
    if managed and set(data) - {"active", "note", "cooldown_minutes", "priority", "channels"}:
        raise ApiError(409, "konflikt", "Diese Regel wird von einer Watchlist verwaltet – Schwelle und Art bitte "
                                       "in der Watchlist ändern. Aktivierung, Priorität, Kanäle und Abkühlzeit "
                                       "sind hier änderbar.")
    merged = {
        "threshold": data.get("threshold", r.threshold), "direction": data.get("direction", r.direction),
        "window_minutes": data.get("window_minutes", r.window_minutes),
        "hysteresis": data.get("hysteresis", r.hysteresis),
        "cooldown_minutes": data.get("cooldown_minutes", r.cooldown_minutes),
        "priority": data.get("priority", r.priority), "channels": data.get("channels", r.channels),
    }
    try:
        fields = engine.validate_rule(r.kind, instrument_id=r.instrument_id, **merged)
    except engine.RuleError as exc:
        raise ApiError(422, "validierung", str(exc)) from None
    reset = any(fields[k] != getattr(r, k) for k in ("threshold", "direction", "window_minutes"))
    for k, v in fields.items():
        setattr(r, k, v)
    if "params" in data and not managed:
        r.params = {k: v for k, v in (data["params"] or {}).items() if k in ("kinds", "fire_if_already_met")}
    if "note" in data:
        r.note = data["note"]
    if "active" in data and data["active"] is not None:
        if data["active"] and not r.active:
            reset = True  # nach Reaktivierung neu beginnen, keine Alarme aus Altzuständen
        r.active = bool(data["active"])
    if reset:
        r.state = {}
    audit(db, "alert_rule.update", user_id=user.id, target=f"alert_rule:{r.id}", ip=client_ip(request),
          fields=sorted(data))
    db.commit()
    return clean({**rule_view(db, r), "observation": _observation_hint(db, r)})


@router.delete("/rules/{rule_id}", status_code=204)
def delete_rule(rule_id: int, request: Request, user: User = Depends(current_user), db: Session = Depends(get_db)):
    r = _own_rule(db, user, rule_id)
    if is_managed(r):
        raise ApiError(409, "konflikt", "Diese Regel wird von einer Watchlist verwaltet – bitte deaktivieren oder "
                                       "die Benachrichtigung in der Watchlist ausschalten.")
    db.delete(r)
    audit(db, "alert_rule.delete", user_id=user.id, target=f"alert_rule:{rule_id}", ip=client_ip(request))
    db.commit()


@router.post("/rules/{rule_id}/check")
def check_rule(rule_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Prüft die Regel jetzt (ohne Zustand zu ändern oder Alarme auszulösen)."""
    r = _own_rule(db, user, rule_id)
    return clean(_observation_hint(db, r))


# --------------------------------------------------------------------------- Einstellungen
_HHMM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _validate_delivery(cur: dict, upd: dict) -> dict:
    out = {k: (dict(v) if isinstance(v, dict) else v) for k, v in cur.items()}
    for section in ("email", "push", "quiet_hours", "retry"):
        if section in upd and isinstance(upd[section], dict):
            for k, v in upd[section].items():
                if k not in out[section]:
                    raise ApiError(422, "validierung", f"Unbekanntes Feld {section}.{k}")
                out[section][k] = v
    if "default_channels" in upd:
        chans = [c for c in upd["default_channels"] or [] if c in acfg.CHANNELS]
        out["default_channels"] = list(dict.fromkeys(["intern"] + chans))
    for ch in ("email", "push"):
        out[ch]["enabled"] = bool(out[ch].get("enabled"))
        if out[ch].get("min_priority") not in acfg.PRIORITY_ORDER:
            raise ApiError(422, "validierung", f"Unbekannte Mindestpriorität für {ch}")
    em = out["email"]
    if em.get("to") and not _EMAIL.match(str(em["to"])):
        raise ApiError(422, "validierung", "Empfängeradresse ist ungültig")
    if em.get("smtp_from") and not _EMAIL.match(str(em["smtp_from"]).split("<")[-1].rstrip(">")):
        raise ApiError(422, "validierung", "Absenderadresse ist ungültig")
    if em.get("smtp_port") not in (None, ""):
        try:
            port = int(em["smtp_port"])
        except (TypeError, ValueError):
            raise ApiError(422, "validierung", "SMTP-Port ist ungültig") from None
        if not (1 <= port <= 65535):
            raise ApiError(422, "validierung", "SMTP-Port ist ungültig")
        em["smtp_port"] = port
    for k in ("to", "smtp_host", "smtp_user", "smtp_from"):
        if em.get(k) == "":
            em[k] = None
    qh = out["quiet_hours"]
    qh["enabled"] = bool(qh.get("enabled"))
    qh["allow_critical"] = bool(qh.get("allow_critical", True))
    for k in ("start", "end"):
        if not _HHMM.match(str(qh.get(k, ""))):
            raise ApiError(422, "validierung", "Ruhezeiten im Format HH:MM angeben")
    try:
        ZoneInfo(str(qh.get("timezone") or "Europe/Berlin"))
    except (ZoneInfoNotFoundError, ValueError):
        raise ApiError(422, "validierung", "Unbekannte Zeitzone") from None
    rt = out["retry"]
    try:
        rt["max_attempts"] = max(1, min(20, int(rt["max_attempts"])))
        rt["base_seconds"] = max(5, min(3600, int(rt["base_seconds"])))
        rt["max_seconds"] = max(rt["base_seconds"], min(86400, int(rt["max_seconds"])))
    except (TypeError, ValueError, KeyError):
        raise ApiError(422, "validierung", "Wiederholungsparameter ungültig") from None
    return out


_EW_RANGES = {"index_drop_pct": (0.1, 50), "volatility_level": (1, 200), "volatility_jump_pct": (1, 500),
              "breadth_decline_pct": (50, 100), "breadth_min_count": (5, 10_000), "yield_jump_bp": (1, 500),
              "position_move_pct": (0.1, 100)}


def _validate_ew(cur: dict, upd: dict) -> dict:
    out = dict(cur)
    for k, v in upd.items():
        if k not in out:
            raise ApiError(422, "validierung", f"Unbekanntes Feld early_warning.{k}")
        if k in _EW_RANGES:
            lo, hi = _EW_RANGES[k]
            try:
                f = float(v)
            except (TypeError, ValueError):
                raise ApiError(422, "validierung", f"{k}: Zahl erwartet") from None
            if not (lo <= f <= hi):
                raise ApiError(422, "validierung", f"{k}: zulässig {lo}–{hi}")
            out[k] = int(f) if k == "breadth_min_count" else f
        else:
            out[k] = bool(v)
    return out


def _settings_view(db: Session) -> dict:
    return {"delivery": acfg.delivery_settings(), "early_warning": acfg.early_warning_settings(),
            "channels": delivery.channel_status(db), "smtp": acfg.smtp_config(),
            "quiet_now": acfg.in_quiet_hours(utcnow(), acfg.delivery_settings().get("quiet_hours") or {}),
            "vapid_public_key": delivery.vapid_public_key()}


@router.get("/settings", dependencies=[Depends(require_admin)])
def get_settings_(db: Session = Depends(get_db)):
    return clean(_settings_view(db))


@router.put("/settings")
def put_settings(body: SettingsIn, request: Request, user: User = Depends(require_admin),
                 db: Session = Depends(get_db)):
    changed = []
    if body.delivery is not None:
        new = _validate_delivery(acfg.delivery_settings(), body.delivery)
        settings_store.put("alert_delivery", new)
        changed.append("alert_delivery")
        if new["push"]["enabled"]:
            delivery.ensure_vapid_keys()
    if body.early_warning is not None:
        settings_store.put("early_warning", _validate_ew(acfg.early_warning_settings(), body.early_warning))
        changed.append("early_warning")
    settings_store.clear_cache()
    audit(db, "settings.change", user_id=user.id, target=",".join(changed) or "-", ip=client_ip(request))
    db.commit()
    return clean(_settings_view(db))


@router.post("/test")
def test_message(body: TestIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    alert, rows = delivery.send_test(db, user.id, body.channels)
    db.commit()
    return clean(_alert_view(db, alert, deliveries=rows, full=False))


# --------------------------------------------------------------------------- Web-Push
@router.get("/push/public-key")
def push_public_key():
    """Öffentlicher VAPID-Schlüssel (wird beim ersten Abruf erzeugt; der private bleibt serverseitig)."""
    return {"public_key": delivery.ensure_vapid_keys()}


@router.post("/push/subscription", status_code=201)
def push_subscribe(body: PushSubscriptionIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not body.endpoint.startswith("https://"):
        raise ApiError(422, "validierung", "Push-Endpunkt muss HTTPS verwenden")
    sub = db.scalar(select(PushSubscription).where(PushSubscription.endpoint == body.endpoint))
    if sub is None:
        sub = PushSubscription(user_id=user.id, endpoint=body.endpoint, p256dh=body.keys.p256dh, auth=body.keys.auth)
        db.add(sub)
    else:
        sub.user_id, sub.p256dh, sub.auth = user.id, body.keys.p256dh, body.keys.auth
    db.commit()
    return {"ok": True, "subscriptions": len(list(db.scalars(select(PushSubscription.id)
                                                             .where(PushSubscription.user_id == user.id))))}


@router.delete("/push/subscription")
def push_unsubscribe(body: PushUnsubscribe, user: User = Depends(current_user), db: Session = Depends(get_db)):
    sub = db.scalar(select(PushSubscription).where(PushSubscription.endpoint == body.endpoint,
                                                   PushSubscription.user_id == user.id))
    if sub is not None:
        db.delete(sub)
        db.commit()
    return {"ok": True}


@router.post("/deliveries/{delivery_id}/retry")
def retry_delivery(delivery_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    d = db.get(AlertDelivery, delivery_id)
    if d is None:
        raise not_found("Zustellung")
    _own_alert(db, user, d.alert_id)
    if d.channel == "intern":
        raise ApiError(409, "konflikt", "Interne Zustellung erfolgt immer sofort")
    d.status, d.next_attempt_at, d.attempts = "offen", utcnow(), 0
    delivery.attempt(db, d)
    db.commit()
    return {"id": d.id, "channel": d.channel, "status": d.status, "attempts": d.attempts, "last_error": d.last_error,
            "sent_at": iso(d.sent_at)}


# --------------------------------------------------------------------------- Einzelalarm
@router.get("/{alert_id}")
def get_alert(alert_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    a = _own_alert(db, user, alert_id)
    dl = _deliveries_for(db, [a.id]).get(a.id, [])
    out = _alert_view(db, a, deliveries=dl, full=True)
    rule = db.get(AlertRule, a.rule_id) if a.rule_id else None
    out["rule"] = rule_view(db, rule) if rule is not None else None
    out["rule_deleted"] = a.rule_id is not None and rule is None
    return clean(out)


@router.post("/{alert_id}/read")
def mark_read(alert_id: int, unread: bool = Query(False), user: User = Depends(current_user),
              db: Session = Depends(get_db)):
    a = _own_alert(db, user, alert_id)
    a.read_at = None if unread else (a.read_at or utcnow())
    db.commit()
    return {"id": a.id, "read_at": iso(a.read_at)}

