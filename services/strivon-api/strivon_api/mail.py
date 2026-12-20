"""E-Mail-Versand (Anmeldecodes, Codes zum Zurücksetzen des Passworts) über das eingetragene SMTP-Postfach."""
from __future__ import annotations

import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr, parseaddr

from .config import settings


class MailError(Exception):
    pass


def send(to: str, subject: str, text: str) -> None:
    s = settings()
    if not (s.smtp_host and s.smtp_from):
        raise MailError("Kein E-Mail-Postfach eingerichtet.")
    msg = EmailMessage()
    name, addr = parseaddr(s.smtp_from)
    msg["From"] = formataddr((name or "STRIVON", addr or s.smtp_from))
    msg["To"] = to
    msg["Subject"] = subject
    msg["Auto-Submitted"] = "auto-generated"
    msg.set_content(text)
    ctx = ssl.create_default_context()
    try:
        if s.smtp_port == 465:
            with smtplib.SMTP_SSL(s.smtp_host, s.smtp_port, timeout=20, context=ctx) as smtp:
                if s.smtp_user:
                    smtp.login(s.smtp_user, s.smtp_password)
                smtp.send_message(msg)
        else:
            with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=20) as smtp:
                if s.smtp_starttls:
                    smtp.starttls(context=ctx)
                if s.smtp_user:
                    smtp.login(s.smtp_user, s.smtp_password)
                smtp.send_message(msg)
    except (OSError, smtplib.SMTPException) as e:
        raise MailError(type(e).__name__) from e


def send_code(to: str, code: str) -> None:
    send(to, f"{code} ist dein STRIVON-Code",
         f"Hallo,\n\ndein Anmeldecode für STRIVON lautet:\n\n    {code}\n\n"
         "Er ist 10 Minuten gültig. Gib ihn in der App ein, um dich anzumelden.\n\n"
         "Du hast keinen Code angefordert? Dann kannst du diese E-Mail einfach ignorieren – ohne den Code "
         "kann sich niemand anmelden.\n\nSTRIVON\n")


def send_reset_code(to: str, code: str) -> None:
    send(to, f"{code} ist dein STRIVON-Code zum Zurücksetzen des Passworts",
         f"Hallo,\n\nmit diesem Code kannst du in STRIVON ein neues Passwort festlegen:\n\n    {code}\n\n"
         "Er ist 10 Minuten gültig. Danach bist du auf allen anderen Geräten abgemeldet.\n\n"
         "Du hast das nicht angefordert? Dann kannst du diese E-Mail einfach ignorieren – dein Passwort bleibt, "
         "wie es ist.\n\nSTRIVON\n")
