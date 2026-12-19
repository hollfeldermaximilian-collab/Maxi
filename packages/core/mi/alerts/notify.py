"""Einstiegspunkt für Benachrichtigungen aus allen Fachbereichen (Kap. 13/17).

Vertrag (stabil; Eigentümer F-ALERTS ergänzt Zustellung E-Mail/Web-Push, Ruhezeiten,
Wiederholungen, Zustellstatus):

    raise_alert(db, *, category, kind, title, message, dedupe_key, priority="normal",
                instrument_id=None, rule_id=None, user_id=None, data=None,
                cooldown_minutes=None) -> Alert | None

* category: "markt" | "daten" | "system" – Datenfehler NIE als Marktalarm.
* Deduplizierung: Existiert für denselben dedupe_key innerhalb der Abkühlzeit bereits
  ein Alarm, wird KEIN neuer erzeugt (Rückgabe None). Für eine unveränderte Lage
  sollen Aufrufer denselben dedupe_key verwenden.
* Erzeugt intern immer eine Zeile in `alerts` und veröffentlicht auf Kanal "alerts".
"""
from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import bus
from ..models import Alert, utcnow

DEFAULT_COOLDOWN_MINUTES = {"markt": 240, "daten": 360, "system": 120}
CATEGORIES = {"markt", "daten", "system"}
PRIORITIES = {"niedrig", "normal", "hoch", "kritisch"}


def raise_alert(
    db: Session,
    *,
    category: str,
    kind: str,
    title: str,
    message: str,
    dedupe_key: str,
    priority: str = "normal",
    instrument_id: int | None = None,
    rule_id: int | None = None,
    user_id: int | None = None,
    data: dict | None = None,
    cooldown_minutes: int | None = None,
) -> Alert | None:
    if category not in CATEGORIES:
        raise ValueError(f"unbekannte Kategorie {category!r}")
    if priority not in PRIORITIES:
        raise ValueError(f"unbekannte Priorität {priority!r}")
    now = utcnow()
    cd = cooldown_minutes if cooldown_minutes is not None else DEFAULT_COOLDOWN_MINUTES[category]
    recent = db.scalar(
        select(Alert.id).where(Alert.dedupe_key == dedupe_key, Alert.created_at >= now - timedelta(minutes=cd)).limit(1)
    )
    if recent is not None:
        return None
    alert = Alert(user_id=user_id, rule_id=rule_id, category=category, kind=kind, priority=priority,
                  instrument_id=instrument_id, title=title[:255], message=message, dedupe_key=dedupe_key[:160],
                  created_at=now, data=data or {})
    db.add(alert)
    db.flush()
    # user_id: Live-Verteilung nur an dieses Konto (ohne user_id = nur Eigentümer/Admin)
    bus.publish(db, "alerts", {"id": alert.id, "category": category, "kind": kind, "priority": priority,
                                "title": alert.title, "instrument_id": instrument_id,
                                "user_id": user_id})  # Stream: private Alarme nur an ihren Nutzer
    _after_create(db, alert)
    return alert


def _after_create(db: Session, alert: Alert) -> None:
    """Hook für Zustellung (F-ALERTS): legt AlertDelivery-Zeilen an und reiht Versand ein."""
    try:
        from .delivery import schedule_deliveries  # type: ignore[attr-defined]
    except ImportError:
        return
    schedule_deliveries(db, alert)
