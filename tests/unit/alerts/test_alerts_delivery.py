"""Zustellung (Kap. 13): Ruhezeiten, Mindestpriorität, Wiederholung, Zustellstatus, SMTP/Push gemockt."""
from __future__ import annotations

import base64
import itertools
import json
import smtplib
from datetime import datetime, timedelta

import pytest
from mi import settings_store
from mi.alerts import delivery
from mi.alerts.config import in_quiet_hours
from mi.alerts.notify import raise_alert
from mi.models import AlertDelivery, PushSubscription
from mi.testing import make_owner
from sqlalchemy import select


def configure(**sections):
    """Zustelleinstellungen setzen – vor Schreibzugriffen der Test-Sitzung (eigene Verbindung)."""
    cfg = {"email": {"enabled": True, "min_priority": "niedrig", "to": "empfaenger@example.org",
                     "smtp_host": "smtp.example.org", "smtp_port": 587, "smtp_from": "mi@example.org",
                     "smtp_user": "mi"},
           "push": {"enabled": True, "min_priority": "niedrig"},
           "quiet_hours": {"enabled": False},
           "retry": {"max_attempts": 3, "base_seconds": 30, "max_seconds": 600}}
    for k, v in sections.items():
        cfg[k] = {**cfg.get(k, {}), **v} if isinstance(v, dict) else v
    settings_store.put("alert_delivery", cfg)
    settings_store.clear_cache()


_seq = itertools.count()


def _alert(db, priority="normal", **kw):
    return raise_alert(db, category=kw.pop("category", "markt"), kind=kw.pop("kind", "test_kind"),
                       title=kw.pop("title", "Testalarm"), message=kw.pop("message", "Nachricht"),
                       dedupe_key=kw.pop("dedupe_key", f"k:{priority}:{next(_seq)}"),
                       priority=priority, **kw)


def _by_channel(db, alert):
    return {d.channel: d for d in db.scalars(select(AlertDelivery).where(AlertDelivery.alert_id == alert.id))}


# --------------------------------------------------------------------------- Ruhezeiten
def test_quiet_hours_window_over_midnight():
    q = {"enabled": True, "start": "22:00", "end": "07:00", "timezone": "Europe/Berlin"}
    assert in_quiet_hours(datetime(2026, 12, 18, 22, 30), q)  # 23:30 Berlin
    assert in_quiet_hours(datetime(2026, 12, 18, 5, 30), q)  # 06:30 Berlin
    assert not in_quiet_hours(datetime(2026, 12, 18, 6, 30), q)  # 07:30 Berlin
    assert not in_quiet_hours(datetime(2026, 12, 18, 12, 0), q)
    assert not in_quiet_hours(datetime(2026, 12, 18, 22, 30), {**q, "enabled": False})
    q2 = {"enabled": True, "start": "12:00", "end": "14:00", "timezone": "Europe/Berlin"}
    assert in_quiet_hours(datetime(2026, 7, 1, 10, 30), q2)  # Sommerzeit: 12:30 Berlin


def test_quiet_hours_only_internal_critical_passes(db, clock):
    configure(quiet_hours={"enabled": True, "start": "22:00", "end": "07:00", "timezone": "Europe/Berlin",
                           "allow_critical": True})
    clock.now = datetime(2026, 12, 18, 22, 30)
    a = _alert(db, "hoch")
    d = _by_channel(db, a)
    assert d["intern"].status == "gesendet"
    assert d["email"].status == "unterdrueckt" and d["email"].last_error == "Ruhezeit"
    assert d["push"].status == "unterdrueckt"
    k = _alert(db, "kritisch")
    dk = _by_channel(db, k)
    assert dk["email"].status == "offen" and dk["push"].status == "offen"


def test_quiet_hours_without_critical_exception(db, clock):
    configure(quiet_hours={"enabled": True, "start": "22:00", "end": "07:00", "timezone": "Europe/Berlin",
                           "allow_critical": False})
    clock.now = datetime(2026, 12, 18, 23, 0)
    d = _by_channel(db, _alert(db, "kritisch"))
    assert d["email"].status == "unterdrueckt" and d["intern"].status == "gesendet"


def test_min_priority_and_disabled_channel(db, clock):
    configure(email={"min_priority": "hoch"}, push={"enabled": False})
    d = _by_channel(db, _alert(db, "normal"))
    assert d["email"].status == "unterdrueckt" and "Mindestpriorität" in d["email"].last_error
    assert d["push"].status == "unterdrueckt" and d["push"].last_error == "Kanal deaktiviert"
    d2 = _by_channel(db, _alert(db, "hoch"))
    assert d2["email"].status == "offen"


def test_rule_channels_override_defaults(db, clock, ah):
    configure()
    u = make_owner(db)
    inst = ah.instrument(db)
    r = ah.rule(db, u.id, inst, threshold=10, channels=["intern"])
    a = _alert(db, "hoch", rule_id=r.id)
    assert set(_by_channel(db, a)) == {"intern"}


def test_delivery_job_enqueued(db, clock):
    from mi.models import Job

    configure()
    a = _alert(db, "hoch")
    job = db.scalar(select(Job).where(Job.name == "alerts.deliver"))
    assert job is not None and job.payload == {"alert_id": a.id}


# --------------------------------------------------------------------------- Wiederholung / Status
def test_retry_with_backoff_until_error(db, clock, monkeypatch):
    configure(push={"enabled": False})
    calls = []

    def flaky(db_, alert, d):
        calls.append(d.attempts)
        raise delivery.DeliveryError("Server nicht erreichbar")

    monkeypatch.setitem(delivery.SENDERS, "email", flaky)
    a = _alert(db, "hoch")
    now = clock.now
    delivery.send_pending(db, now)
    d = _by_channel(db, a)["email"]
    assert d.status == "offen" and d.attempts == 1 and d.next_attempt_at > now
    assert timedelta(seconds=20) <= d.next_attempt_at - now <= timedelta(seconds=40)
    # noch nicht fällig
    delivery.send_pending(db, now + timedelta(seconds=5))
    assert d.attempts == 1
    # fällig -> zweiter Versuch, längere Wartezeit
    t2 = d.next_attempt_at
    delivery.send_pending(db, t2)
    assert d.attempts == 2 and d.status == "offen"
    assert d.next_attempt_at - t2 >= timedelta(seconds=45)
    delivery.send_pending(db, d.next_attempt_at)
    assert d.attempts == 3 and d.status == "fehler" and d.next_attempt_at is None
    assert d.last_error == "Server nicht erreichbar"
    delivery.send_pending(db, clock.now + timedelta(days=1))
    assert len(calls) == 3


def test_success_sets_sent(db, clock, monkeypatch):
    configure(push={"enabled": False})
    monkeypatch.setitem(delivery.SENDERS, "email", lambda *a: None)
    a = _alert(db, "hoch")
    assert delivery.send_pending(db, clock.now)["gesendet"] == 1
    d = _by_channel(db, a)["email"]
    assert d.status == "gesendet" and d.sent_at is not None and d.last_error is None


def test_permanent_error_without_smtp_config(db, clock):
    configure(email={"smtp_host": None}, push={"enabled": False})
    a = _alert(db, "hoch")
    delivery.send_pending(db, clock.now)
    d = _by_channel(db, a)["email"]
    assert d.status == "fehler" and d.attempts == 1 and "nicht konfiguriert" in d.last_error


# --------------------------------------------------------------------------- SMTP (gemockt)
class FakeSMTP:
    sent: list = []
    logins: list = []
    fail_auth = False

    def __init__(self, host, port, timeout=None, **kw):
        self.host, self.port = host, port
        self.tls = False

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def starttls(self, context=None):
        self.tls = True

    def login(self, user, password):
        if FakeSMTP.fail_auth:
            raise smtplib.SMTPAuthenticationError(535, b"auth failed")
        FakeSMTP.logins.append((user, password))

    def send_message(self, msg):
        FakeSMTP.sent.append((self, msg))


@pytest.fixture()
def fake_smtp(monkeypatch):
    FakeSMTP.sent, FakeSMTP.logins, FakeSMTP.fail_auth = [], [], False
    monkeypatch.setattr(smtplib, "SMTP", FakeSMTP)
    monkeypatch.setattr(smtplib, "SMTP_SSL", FakeSMTP)
    return FakeSMTP


def _news_alert(db, user_id):
    return _alert(db, "hoch", user_id=user_id, kind="news", title="SAP.DE: 1 relevante Nachricht",
                  message="• Gewinnwarnung (bestätigt, Seriosität hoch)",
                  data={"observation": {"data_time": "2026-12-18T10:00:00Z", "provider": "rss",
                                        "details": {"sources": [{"label": "Beispiel-Agentur",
                                                                 "url": "https://example.org/a",
                                                                 "credibility_label": "hoch"}]}}})


def test_email_sources_only_when_user_wants(db, clock, fake_smtp):
    configure(push={"enabled": False})
    settings_store.set_secret("SMTP_PASSWORD", "streng-geheim")
    u = make_owner(db)
    a = _news_alert(db, u.id)
    delivery.send_pending(db, clock.now)
    assert _by_channel(db, a)["email"].status == "gesendet"
    conn, msg = fake_smtp.sent[-1]
    body = msg.get_content()
    assert conn.tls and fake_smtp.logins == [("mi", "streng-geheim")]
    assert msg["To"] == "empfaenger@example.org" and msg["Subject"].startswith("[Hoch]")
    assert "https://example.org/a" not in body and "Beispiel-Agentur" not in body and "Datenquelle" not in body

    u.prefs = {"sources": {"show": True}}
    db.flush()
    a2 = _news_alert(db, u.id)
    delivery.send_pending(db, clock.now)
    assert _by_channel(db, a2)["email"].status == "gesendet"
    body2 = fake_smtp.sent[-1][1].get_content()
    assert "Quellen:" in body2 and "Beispiel-Agentur (Seriosität hoch): https://example.org/a" in body2


def test_smtp_auth_error_is_permanent_and_secret_free(db, clock, fake_smtp):
    configure(push={"enabled": False})
    settings_store.set_secret("SMTP_PASSWORD", "streng-geheim")
    fake_smtp.fail_auth = True
    a = _alert(db, "hoch")
    delivery.send_pending(db, clock.now)
    d = _by_channel(db, a)["email"]
    assert d.status == "fehler" and "535" in d.last_error and "streng-geheim" not in d.last_error


# --------------------------------------------------------------------------- Web-Push (gemockt)
def _subscription_keys():
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ec

    k = ec.generate_private_key(ec.SECP256R1())
    pub = k.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    b64 = lambda b: base64.urlsafe_b64encode(b).decode().rstrip("=")  # noqa: E731
    return b64(pub), b64(b"0123456789abcdef")


class _Resp:
    def __init__(self, status):
        self.status_code, self.reason, self.text, self.headers = status, "x", "", {}


def test_push_real_encryption_and_expired_subscription(db, clock, monkeypatch):
    import pywebpush

    configure(email={"enabled": False})
    pub = delivery.ensure_vapid_keys()
    assert len(base64.urlsafe_b64decode(pub + "==")) == 65
    assert delivery.ensure_vapid_keys() == pub  # stabil
    u = make_owner(db)
    p256dh, auth = _subscription_keys()
    db.add(PushSubscription(user_id=u.id, endpoint="https://push.example.org/sub/1", p256dh=p256dh, auth=auth))
    db.flush()
    posts = []

    def fake_post(url, timeout=None, **params):
        posts.append((url, params))
        return _Resp(201)

    monkeypatch.setattr(pywebpush.requests, "post", fake_post)
    a = _alert(db, "hoch", user_id=u.id)
    delivery.send_pending(db, clock.now)
    assert _by_channel(db, a)["push"].status == "gesendet"
    url, params = posts[-1]
    assert url == "https://push.example.org/sub/1"
    assert params["headers"]["authorization"].startswith("vapid t=")  # VAPID signiert
    assert b"Testalarm" not in params["data"]  # Inhalt verschlüsselt

    monkeypatch.setattr(pywebpush.requests, "post", lambda url, timeout=None, **p: _Resp(410))
    a2 = _alert(db, "hoch", user_id=u.id)
    delivery.send_pending(db, clock.now)
    d = _by_channel(db, a2)["push"]
    assert d.status == "offen" and "abgelaufen" in d.last_error
    assert db.scalar(select(PushSubscription)) is None
    delivery.send_pending(db, d.next_attempt_at)
    assert d.status == "fehler" and "Kein Browser" in d.last_error


def test_push_payload_respects_source_prefs(db, clock, monkeypatch):
    configure(email={"enabled": False})
    delivery.ensure_vapid_keys()
    u = make_owner(db)
    db.add(PushSubscription(user_id=u.id, endpoint="https://push.example.org/sub/2", p256dh="x", auth="y"))
    db.flush()
    payloads = []
    import pywebpush

    monkeypatch.setattr(pywebpush, "webpush", lambda info, data=None, **kw: payloads.append(json.loads(data)))
    _news_alert(db, u.id)
    delivery.send_pending(db, clock.now)
    assert "Beispiel-Agentur" not in payloads[-1]["body"]
    u.prefs = {"sources": {"show": True}}
    db.flush()
    _news_alert(db, u.id)
    delivery.send_pending(db, clock.now)
    assert "Quelle: Beispiel-Agentur" in payloads[-1]["body"] and payloads[-1]["url"].startswith("/alerts?id=")


# --------------------------------------------------------------------------- Testnachricht
def test_send_test_message(db, clock, monkeypatch):
    configure(email={"enabled": True}, push={"enabled": False},
              quiet_hours={"enabled": True, "start": "00:00", "end": "23:59"})
    monkeypatch.setitem(delivery.SENDERS, "email", lambda *a: None)
    alert, rows = delivery.send_test(db, None, ["intern", "email", "push"])
    st = {d.channel: d.status for d in rows}
    assert alert.category == "system" and alert.kind == "test"
    assert st == {"intern": "gesendet", "email": "gesendet", "push": "unterdrueckt"}

    def fail(*a):
        raise delivery.DeliveryError("kaputt")

    monkeypatch.setitem(delivery.SENDERS, "email", fail)
    _, rows2 = delivery.send_test(db, None, ["email"])
    em = [d for d in rows2 if d.channel == "email"][0]
    assert em.status == "fehler" and em.attempts == 1  # Testnachricht ohne Wiederholung


def test_channel_status_without_secrets(db, clock):
    configure()
    settings_store.set_secret("SMTP_PASSWORD", "streng-geheim")
    st = delivery.channel_status(db)
    assert st["email"]["ready"] and st["email"]["password_set"] is True
    assert "streng-geheim" not in json.dumps(st)
    assert st["push"]["ready"] is False and st["push"]["reason"]
