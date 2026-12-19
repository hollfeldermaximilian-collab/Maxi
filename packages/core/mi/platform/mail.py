"""Versand von Konto-E-Mails (Bestätigung, Passwort zurücksetzen) über die SMTP-Konfiguration der
Alarmzustellung (`mi.alerts.config.smtp_config`, Passwort im Secret-Store).

* Ohne SMTP: `mail_configured()` ist False – die Registrierung bleibt dann geschlossen.
* Entwicklung/Test (APP_ENV development/test): Links landen im Log bzw. in `OUTBOX`
  (für Tests), es wird nichts versendet. In Produktion nie.
* Es werden nie Passwörter, Tokens oder Empfängeradressen ins Log geschrieben – außer dem
  Entwicklungs-Link, der ausschließlich ohne SMTP und außerhalb der Produktion entsteht.
"""
from __future__ import annotations

import logging
import smtplib
import ssl
from email.message import EmailMessage

from .. import settings_store
from .policy import dev_mail_to_log

log = logging.getLogger("mi.platform.mail")

# Nur Entwicklung/Test: zuletzt "versendete" Nachrichten (to, subject, text)
OUTBOX: list[dict] = []


class MailError(RuntimeError):
    pass


def _smtp() -> dict:
    from ..alerts.config import smtp_config

    return smtp_config()


def mail_configured() -> bool:
    cfg = _smtp()
    return bool(cfg.get("host") and cfg.get("from"))


def can_send() -> bool:
    """Kann das System Konto-E-Mails zustellen (SMTP) oder ins Entwicklungs-Log schreiben?"""
    return mail_configured() or dev_mail_to_log()


def send_mail(to: str, subject: str, text: str) -> str:
    """Sendet eine Text-E-Mail. Rückgabe: "smtp" oder "log". Wirft MailError bei Fehlern."""
    if not mail_configured():
        if dev_mail_to_log():
            OUTBOX.append({"to": to, "subject": subject, "text": text})
            del OUTBOX[:-50]
            log.warning("Entwicklungsmodus ohne SMTP – E-Mail nicht versendet. Betreff: %s\n%s", subject, text)
            return "log"
        raise MailError("E-Mail-Versand nicht konfiguriert")
    cfg = _smtp()
    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = cfg["from"]
    msg["To"] = to
    msg.set_content(text)
    password = settings_store.get_secret("SMTP_PASSWORD")
    try:
        if cfg["port"] == 465:
            server: smtplib.SMTP = smtplib.SMTP_SSL(cfg["host"], cfg["port"], timeout=20,
                                                    context=ssl.create_default_context())
        else:
            server = smtplib.SMTP(cfg["host"], cfg["port"], timeout=20)
        with server:
            if cfg["port"] != 465 and cfg["starttls"]:
                server.starttls(context=ssl.create_default_context())
            if cfg["user"] and password:
                server.login(cfg["user"], password)
            server.send_message(msg)
    except smtplib.SMTPAuthenticationError as exc:
        raise MailError(f"SMTP-Anmeldung abgelehnt ({exc.smtp_code})") from None
    except (smtplib.SMTPException, OSError) as exc:
        raise MailError(f"SMTP-Fehler: {exc.__class__.__name__}") from None
    return "smtp"
