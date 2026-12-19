"""Hilfen für Alarm-Tests (F-ALERTS): steuerbare Uhr und gültige (nicht-Demo-)Kurse.

Wird von tests/unit/alerts/conftest.py und tests/integration/alerts/conftest.py eingebunden.
"""
from __future__ import annotations

from datetime import timedelta


class Clock:
    def __init__(self, start):
        self.now = start

    def __call__(self):
        return self.now

    def advance(self, **kw):
        self.now = self.now + timedelta(**kw)
        return self.now


def install_clock(monkeypatch) -> Clock:
    """Gemeinsame Uhr für Deduplizierung und Zustellung (Regel-Engine erhält `now` explizit)."""
    from mi.alerts import delivery, notify
    from mi.models import utcnow

    c = Clock(utcnow())
    monkeypatch.setattr(notify, "utcnow", c)
    monkeypatch.setattr(delivery, "utcnow", c)
    return c


def quote(db, inst, price, ref=None, *, age_minutes: float = 0, volume=None, avg_volume=None, flags=None):
    """Kurs einer (Test-)Quelle mit Lizenz ≠ demo; Alter relativ zur echten Uhr (Aktualitätsprüfung)."""
    from mi.models import utcnow
    from mi.testing import make_quote

    q = make_quote(db, inst, price, reference_close=ref, provider="testquelle", license="test",
                   event_time=utcnow() - timedelta(minutes=age_minutes))
    q.volume, q.avg_volume_20d = volume, avg_volume
    q.quality_flags = list(flags or [])
    db.flush()
    return q


def instrument(db, ticker="TEST.DE", **kw):
    from mi.testing import make_instrument

    kw.setdefault("mic", None)  # ohne Handelsplatz: Aktualität nur nach Alter (deterministisch)
    return make_instrument(db, ticker, **kw)


def rule(db, user_id, inst, kind="price_cross", **kw):
    from mi.alerts import engine
    from mi.models import AlertRule

    params = kw.pop("params", {})
    fields = engine.validate_rule(kind, instrument_id=inst.id, threshold=kw.pop("threshold", None),
                                  direction=kw.pop("direction", None), window_minutes=kw.pop("window_minutes", None),
                                  hysteresis=kw.pop("hysteresis", None),
                                  cooldown_minutes=kw.pop("cooldown_minutes", 0), priority=kw.pop("priority", None),
                                  channels=kw.pop("channels", None))
    r = AlertRule(user_id=user_id, instrument_id=inst.id, kind=kind, params=params, state={}, active=True,
                  **fields)
    db.add(r)
    db.flush()
    return r
