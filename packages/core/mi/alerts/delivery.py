"""Zustellung von Alarmen (Kap. 13): intern, E-Mail, Web-Push.

* `schedule_deliveries(db, alert)` wird von `mi.alerts.notify.raise_alert` aufgerufen und legt je
  Kanal eine Zeile in `alert_deliveries` an:
  - intern: immer, sofort `gesendet` (der Alarm erscheint im Feed)
  - email/push: `offen` (wird vom Job `alerts.deliver` versendet) oder `unterdrueckt`
    (Kanal aus, nicht konfiguriert, unter Mindestpriorität, Ruhezeit)
* `send_pending(db)` versendet fällige Zustellungen mit Wiederholung (exp. Backoff + Jitter)
  und setzt am Ende `fehler`. Fehlermeldungen enthalten niemals Geheimnisse.
"""
from __future__ import annotations

import base64
import json
import logging
import random
import smtplib
import ssl
from collections.abc import Callable
from datetime import datetime, timedelta
from email.message import EmailMessage

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import settings_store
from ..config import get_settings
from ..models import Alert, AlertDelivery, AlertRule, Instrument, PushSubscription, User, utcnow
from ..util import iso
from .config import (
    CHANNELS,
    delivery_settings,
    in_quiet_hours,
    priority_at_least,
    smtp_config,
)

log = logging.getLogger(__name__)

PRIORITY_LABEL = {"niedrig": "Niedrig", "normal": "Normal", "hoch": "Hoch", "kritisch": "Kritisch"}
CATEGORY_LABEL = {"markt": "Markt", "daten": "Daten", "system": "System"}


class DeliveryError(Exception):
    """Zustellung fehlgeschlagen. `permanent` = keine Wiederholung sinnvoll."""

    def __init__(self, message: str, permanent: bool = False):
        super().__init__(message)
        self.permanent = permanent


# --------------------------------------------------------------------------- Kanalprüfung
def channel_status(db: Session) -> dict:
    """Konfigurationszustand der Kanäle (ohne Geheimnisse)."""
    cfg = delivery_settings()
    smtp = smtp_config()
    has_pw = bool(settings_store.get_secret("SMTP_PASSWORD"))
    email_to = recipient_email(db)
    email_ready = bool(smtp["host"] and smtp["from"] and email_to)
    email_reason = None
    if not smtp["host"]:
        email_reason = "SMTP-Server fehlt – in Einstellungen › Benachrichtigungen eintragen"
    elif not smtp["from"]:
        email_reason = "Absenderadresse fehlt"
    elif not email_to:
        email_reason = "Empfängeradresse fehlt"
    pub = vapid_public_key()
    subs = db.scalar(select(PushSubscription.id).limit(1)) is not None
    push_reason = None
    if not pub:
        push_reason = "VAPID-Schlüssel fehlen – werden beim ersten Aktivieren erzeugt"
    elif not subs:
        push_reason = "Noch kein Browser für Push angemeldet"
    return {
        "intern": {"enabled": True, "ready": True, "reason": None},
        "email": {"enabled": bool(cfg["email"].get("enabled")), "ready": email_ready, "reason": email_reason,
                  "password_set": has_pw, "to": email_to, "min_priority": cfg["email"].get("min_priority")},
        "push": {"enabled": bool(cfg["push"].get("enabled")), "ready": bool(pub and subs), "reason": push_reason,
                 "subscriptions": _count_subs(db), "min_priority": cfg["push"].get("min_priority")},
    }


def _count_subs(db: Session) -> int:
    return len(list(db.scalars(select(PushSubscription.id))))


def recipient_email(db: Session, alert: Alert | None = None) -> str | None:
    """Empfänger: Alarme eines registrierten Nutzers gehen NUR an dessen bestätigte Adresse
    (und nur, wenn er E-Mail-Benachrichtigungen nicht abgeschaltet hat). System-/Eigentümer-
    alarme an die konfigurierte Adresse bzw. die des Eigentümers."""
    user = db.get(User, alert.user_id) if alert is not None and alert.user_id is not None else None
    if user is not None and user.role not in ("owner", "admin"):
        prefs = (user.prefs or {}).get("notifications") or {}
        if prefs.get("email") is False or not user.email or user.email_verified_at is None:
            return None
        return user.email
    cfg = delivery_settings()
    to = (cfg.get("email") or {}).get("to")
    if to:
        return str(to)
    if user is not None and user.email:
        return user.email
    owner = db.scalar(select(User).where(User.role == "owner").order_by(User.id).limit(1))
    return owner.email if owner and owner.email else None


def _channels_for(db: Session, alert: Alert) -> list[str]:
    cfg = delivery_settings()
    channels: list[str] | None = None
    if alert.rule_id is not None:
        rule = db.get(AlertRule, alert.rule_id)
        if rule is not None and rule.channels:
            channels = list(rule.channels)
    if channels is None:
        channels = list(cfg.get("default_channels") or ["intern"])
    out = ["intern"] + [c for c in channels if c in CHANNELS and c != "intern"]
    return list(dict.fromkeys(out))


def _suppression_reason(channel: str, alert: Alert, cfg: dict, now: datetime, bypass_quiet: bool) -> str | None:
    ch = cfg.get(channel) or {}
    if not ch.get("enabled"):
        return "Kanal deaktiviert"
    if not priority_at_least(alert.priority, ch.get("min_priority") or "normal"):
        return f"unter Mindestpriorität ({PRIORITY_LABEL.get(ch.get('min_priority'), ch.get('min_priority'))})"
    quiet = cfg.get("quiet_hours") or {}
    if not bypass_quiet and in_quiet_hours(now, quiet):
        if not (alert.priority == "kritisch" and quiet.get("allow_critical", True)):
            return "Ruhezeit"
    return None


def schedule_deliveries(db: Session, alert: Alert, *, bypass_quiet: bool = False,
                        only_channels: list[str] | None = None, force_enabled: bool = False) -> list[AlertDelivery]:
    """Legt Zustellungen je Kanal an. Wird innerhalb der Transaktion des Aufrufers ausgeführt."""
    cfg = delivery_settings()
    now = utcnow()
    channels = only_channels or _channels_for(db, alert)
    rows: list[AlertDelivery] = []
    for ch in channels:
        if ch == "intern":
            d = AlertDelivery(alert_id=alert.id, channel="intern", status="gesendet", attempts=1, sent_at=now)
        else:
            reason = None if force_enabled else _suppression_reason(ch, alert, cfg, now, bypass_quiet)
            if reason:
                d = AlertDelivery(alert_id=alert.id, channel=ch, status="unterdrueckt", attempts=0,
                                  last_error=reason)
            else:
                d = AlertDelivery(alert_id=alert.id, channel=ch, status="offen", attempts=0, next_attempt_at=now)
        db.add(d)
        rows.append(d)
    db.flush()
    if any(r.status == "offen" for r in rows):
        try:
            from ..jobs import enqueue

            enqueue(db, "alerts.deliver", {"alert_id": alert.id}, idem_key=f"alerts.deliver:alert:{alert.id}",
                    priority=2)
        except Exception:  # pragma: no cover - Queue optional; periodischer Job holt nach
            log.debug("Zustell-Job konnte nicht eingereiht werden", exc_info=True)
    return rows


# --------------------------------------------------------------------------- Versand
Sender = Callable[[Session, Alert, AlertDelivery], None]


def _instrument_label(db: Session, alert: Alert) -> str | None:
    if alert.instrument_id is None:
        return None
    inst = db.get(Instrument, alert.instrument_id)
    return f"{inst.ticker} – {inst.name}" if inst else None


def sources_visible(db: Session, user_id: int | None) -> bool:
    """Nutzerwunsch „Quellen anzeigen“ (prefs.sources.show, Standard: aus) – CONTRACTS §10."""
    user = db.get(User, user_id) if user_id is not None else None
    if user is None:
        user = db.scalar(select(User).where(User.role == "owner").order_by(User.id).limit(1))
    prefs = (user.prefs or {}) if user is not None else {}
    return bool((prefs.get("sources") or {}).get("show", False))


def alert_sources(alert: Alert) -> list[dict]:
    obs = (alert.data or {}).get("observation") or {}
    return list((obs.get("details") or {}).get("sources") or [])


def render_text(db: Session, alert: Alert) -> tuple[str, str]:
    st = get_settings()
    subject = f"[{PRIORITY_LABEL.get(alert.priority, alert.priority)}] {alert.title}"
    lines = [alert.message, ""]
    inst = _instrument_label(db, alert)
    if inst:
        lines.append(f"Instrument: {inst}")
    lines.append(f"Kategorie: {CATEGORY_LABEL.get(alert.category, alert.category)} · Priorität: "
                 f"{PRIORITY_LABEL.get(alert.priority, alert.priority)}")
    lines.append(f"Ausgelöst: {iso(alert.created_at)}")
    obs = (alert.data or {}).get("observation") or {}
    show_sources = sources_visible(db, alert.user_id)
    if obs.get("data_time"):
        lines.append(f"Datenzeit: {obs.get('data_time')}"
                     + (f" · Datenquelle: {obs.get('provider') or 'unbekannt'}" if show_sources else ""))
    srcs = alert_sources(alert)
    if show_sources and srcs:
        lines.append("")
        lines.append("Quellen:")
        for src in srcs:
            cred = f" (Seriosität {src.get('credibility_label')})" if src.get("credibility_label") else ""
            lines.append(f"- {src.get('label') or 'Quelle'}{cred}: {src.get('url') or ''}".rstrip(": "))
    lines.append("")
    lines.append(f"Details: {st.PUBLIC_BASE_URL.rstrip('/')}/alerts?id={alert.id}")
    lines.append("")
    lines.append("Automatische Benachrichtigung von Malin Paula Investieren. Keine Anlageberatung.")
    return subject, "\n".join(lines)


def send_email(db: Session, alert: Alert, delivery: AlertDelivery) -> None:
    smtp = smtp_config()
    to = recipient_email(db, alert)
    if not smtp["host"] or not smtp["from"] or not to:
        raise DeliveryError("E-Mail nicht konfiguriert (SMTP-Server, Absender oder Empfänger fehlt)", permanent=True)
    subject, text = render_text(db, alert)
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = smtp["from"]
    msg["To"] = to
    msg.set_content(text)
    password = settings_store.get_secret("SMTP_PASSWORD")
    try:
        if smtp["port"] == 465:
            server: smtplib.SMTP = smtplib.SMTP_SSL(smtp["host"], smtp["port"], timeout=20,
                                                    context=ssl.create_default_context())
        else:
            server = smtplib.SMTP(smtp["host"], smtp["port"], timeout=20)
        with server:
            if smtp["port"] != 465 and smtp["starttls"]:
                server.starttls(context=ssl.create_default_context())
            if smtp["user"] and password:
                server.login(smtp["user"], password)
            server.send_message(msg)
    except smtplib.SMTPAuthenticationError as exc:
        raise DeliveryError(f"SMTP-Anmeldung abgelehnt ({exc.smtp_code})", permanent=True) from None
    except (smtplib.SMTPException, OSError) as exc:
        raise DeliveryError(f"SMTP-Fehler: {exc.__class__.__name__}") from None


def send_push(db: Session, alert: Alert, delivery: AlertDelivery) -> None:
    from pywebpush import WebPushException, webpush

    private = vapid_private_key()
    if not private:
        raise DeliveryError("Web-Push nicht konfiguriert (VAPID-Schlüssel fehlen)", permanent=True)
    q = select(PushSubscription)
    if alert.user_id is not None:
        q = q.where(PushSubscription.user_id == alert.user_id)
    else:  # System-/Datenalarme nur an Geräte von Eigentümer/Admin
        q = q.join(User, User.id == PushSubscription.user_id).where(User.role.in_(("owner", "admin")))
    subs = list(db.scalars(q))
    if not subs:
        raise DeliveryError("Kein Browser für Push angemeldet", permanent=True)
    body = alert.message[:300]
    srcs = alert_sources(alert)
    if srcs and sources_visible(db, alert.user_id):
        body = (body + "\nQuelle: " + (srcs[0].get("label") or ""))[:300]
    payload = json.dumps({
        "title": alert.title,
        "body": body,
        "url": f"/alerts?id={alert.id}",
        "tag": alert.dedupe_key[:60],
        "priority": alert.priority,
    })
    st = get_settings()
    subject = st.VAPID_SUBJECT or (f"mailto:{recipient_email(db)}" if recipient_email(db) else st.PUBLIC_BASE_URL)
    sent, errors = 0, []
    for sub in subs:
        info = {"endpoint": sub.endpoint, "keys": {"p256dh": sub.p256dh, "auth": sub.auth}}
        try:
            webpush(info, data=payload, vapid_private_key=private, vapid_claims={"sub": subject}, ttl=3600,
                    timeout=15)
            sent += 1
        except WebPushException as exc:
            status = getattr(getattr(exc, "response", None), "status_code", None)
            if status in (404, 410):
                db.delete(sub)  # abgelaufenes Abonnement entfernen
                errors.append(f"Abonnement abgelaufen ({status})")
            else:
                errors.append(f"Push-Dienst antwortete {status or 'ohne Status'}")
        except Exception as exc:  # Netzwerkfehler u. Ä.
            errors.append(f"Push-Fehler: {exc.__class__.__name__}")
    if sent == 0:
        raise DeliveryError("; ".join(errors) or "Push fehlgeschlagen")


SENDERS: dict[str, Sender] = {"email": send_email, "push": send_push}


def _backoff(attempts: int, cfg: dict) -> timedelta:
    base = float(cfg.get("base_seconds", 30))
    cap = float(cfg.get("max_seconds", 3600))
    delay = min(cap, base * (2 ** max(0, attempts - 1)))
    return timedelta(seconds=delay * random.uniform(0.75, 1.25))


def attempt(db: Session, delivery: AlertDelivery, now: datetime | None = None) -> AlertDelivery:
    """Ein Zustellversuch mit Statusfortschreibung."""
    now = now or utcnow()
    alert = db.get(Alert, delivery.alert_id)
    retry = delivery_settings().get("retry") or {}
    max_attempts = int(retry.get("max_attempts", 5))
    sender = SENDERS.get(delivery.channel)
    if alert is None or sender is None:
        delivery.status, delivery.last_error = "fehler", "Unbekannter Kanal oder Alarm"
        return delivery
    delivery.attempts = (delivery.attempts or 0) + 1
    try:
        sender(db, alert, delivery)
    except DeliveryError as exc:
        delivery.last_error = str(exc)[:500]
        if exc.permanent or delivery.attempts >= max_attempts:
            delivery.status, delivery.next_attempt_at = "fehler", None
        else:
            delivery.status, delivery.next_attempt_at = "offen", now + _backoff(delivery.attempts, retry)
        return delivery
    except Exception as exc:  # pragma: no cover - Schutz gegen unerwartete Fehler
        log.exception("Zustellung fehlgeschlagen")
        delivery.last_error = f"Unerwarteter Fehler: {exc.__class__.__name__}"
        if delivery.attempts >= max_attempts:
            delivery.status, delivery.next_attempt_at = "fehler", None
        else:
            delivery.status, delivery.next_attempt_at = "offen", now + _backoff(delivery.attempts, retry)
        return delivery
    delivery.status, delivery.sent_at, delivery.next_attempt_at, delivery.last_error = "gesendet", now, None, None
    return delivery


def send_pending(db: Session, now: datetime | None = None, alert_id: int | None = None, limit: int = 100) -> dict:
    now = now or utcnow()
    q = select(AlertDelivery).where(AlertDelivery.status == "offen",
                                    AlertDelivery.channel.in_(list(SENDERS)))
    if alert_id is not None:
        q = q.where(AlertDelivery.alert_id == alert_id)
    else:
        q = q.where((AlertDelivery.next_attempt_at.is_(None)) | (AlertDelivery.next_attempt_at <= now))
    q = q.order_by(AlertDelivery.id).limit(limit)
    counts = {"gesendet": 0, "offen": 0, "fehler": 0}
    for d in list(db.scalars(q)):
        attempt(db, d, now)
        counts[d.status] = counts.get(d.status, 0) + 1
    db.flush()
    return counts


# --------------------------------------------------------------------------- VAPID
def vapid_public_key() -> str | None:
    st = get_settings()
    stored = settings_store.get("alert_push_vapid_public")
    return st.VAPID_PUBLIC_KEY or (stored if isinstance(stored, str) and stored else None)


def vapid_private_key() -> str | None:
    return settings_store.get_secret("VAPID_PRIVATE_KEY")


def ensure_vapid_keys() -> str:
    """Erzeugt bei Bedarf ein VAPID-Schlüsselpaar (P-256). Privat verschlüsselt im Secret-Store."""
    pub = vapid_public_key()
    if pub and vapid_private_key():
        return pub
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    key = ec.generate_private_key(ec.SECP256R1())
    raw_priv = key.private_numbers().private_value.to_bytes(32, "big")
    raw_pub = key.public_key().public_bytes(serialization.Encoding.X962,
                                            serialization.PublicFormat.UncompressedPoint)
    priv_b64 = base64.urlsafe_b64encode(raw_priv).decode().rstrip("=")
    pub_b64 = base64.urlsafe_b64encode(raw_pub).decode().rstrip("=")
    settings_store.set_secret("VAPID_PRIVATE_KEY", priv_b64)
    settings_store.put("alert_push_vapid_public", pub_b64)
    return pub_b64


# --------------------------------------------------------------------------- Testnachricht
def send_test(db: Session, user_id: int | None, channels: list[str] | None = None) -> tuple[Alert, list[AlertDelivery]]:
    """Testnachricht über die gewählten Kanäle – sofort, auch in Ruhezeiten (ausdrückliche Nutzeraktion)."""
    now = utcnow()
    chosen = [c for c in (channels or list(CHANNELS)) if c in CHANNELS]
    alert = Alert(user_id=user_id, category="system", kind="test", priority="normal",
                  title="Testnachricht", message="Diese Testnachricht bestätigt, dass die Zustellung funktioniert.",
                  dedupe_key=f"test:{now.isoformat()}", created_at=now,
                  data={"test": True, "channels": chosen})
    db.add(alert)
    db.flush()
    cfg = delivery_settings()
    rows: list[AlertDelivery] = []
    for ch in ["intern"] + [c for c in chosen if c != "intern"]:
        if ch == "intern":
            d = AlertDelivery(alert_id=alert.id, channel="intern", status="gesendet", attempts=1, sent_at=now)
        elif not (cfg.get(ch) or {}).get("enabled"):
            d = AlertDelivery(alert_id=alert.id, channel=ch, status="unterdrueckt", attempts=0,
                              last_error="Kanal deaktiviert")
        else:
            d = AlertDelivery(alert_id=alert.id, channel=ch, status="offen", attempts=0, next_attempt_at=now)
        db.add(d)
        rows.append(d)
    db.flush()
    for d in rows:
        if d.status == "offen":
            attempt(db, d, now)
            if d.status == "offen":  # Testnachricht nicht wiederholen
                d.status, d.next_attempt_at = "fehler", None
    db.flush()
    try:
        from .. import bus

        bus.publish(db, "alerts", {"id": alert.id, "category": "system", "kind": "test", "priority": "normal",
                                   "title": alert.title, "instrument_id": None, "user_id": alert.user_id})
    except Exception:  # pragma: no cover
        log.debug("Bus-Ereignis für Testnachricht nicht veröffentlicht", exc_info=True)
    return alert, rows
