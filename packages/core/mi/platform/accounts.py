"""Öffentliche Konten (Rolle "user"): Registrierung, E-Mail-Bestätigung, Passwort zurücksetzen.

* Einmal-Token: 32 Byte zufällig, gespeichert nur als SHA-256 (`AccountToken.token_hash`).
  Bestätigung gilt 24 Stunden, Zurücksetzen 1 Stunde; jedes Token ist nur einmal nutzbar.
  Ein neues Token derselben Art entwertet ältere, noch offene Token.
* Keine Kontenaufzählung: Antworten auf "Passwort vergessen"/"Bestätigung erneut senden"
  sind unabhängig davon, ob ein Konto existiert.
* Zustimmung: Version der Nutzungsbedingungen und Datenschutzhinweise mit Zeitstempel.
"""
from __future__ import annotations

import re
import secrets
from datetime import timedelta

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import User, UserSession, utcnow
from ..models_platform import AccountToken
from .mail import MailError, can_send, send_mail
from .policy import private_mode, registration_open
from .security import token_hash

# Bei inhaltlicher Änderung der Texte (apps/web/app/rechtliches/*) Version erhöhen
TERMS_VERSION = "2026-12-19"
PRIVACY_VERSION = "2026-12-19"

VERIFY_TTL = timedelta(hours=24)
RESET_TTL = timedelta(hours=1)

USERNAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{2,31}$")
EMAIL_RE = re.compile(r"^[^@\s<>\"',;]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$")
RESERVED_NAMES = {"admin", "administrator", "owner", "root", "system", "support", "sharevane", "malinpaula", "malinpaulainvestieren", "besucher",
                  "postmaster", "abuse", "security", "webmaster", "info", "kontakt"}


def normalize_email(email: str | None) -> str | None:
    e = (email or "").strip().lower()
    return e or None


def email_valid(email: str) -> bool:
    return len(email) <= 254 and bool(EMAIL_RE.match(email))


def username_problems(username: str) -> list[str]:
    out = []
    if not USERNAME_RE.match(username):
        out.append("3–32 Zeichen: Buchstaben, Ziffern, Punkt, Binde- oder Unterstrich (am Anfang Buchstabe/Ziffer)")
    if username.lower() in RESERVED_NAMES:
        out.append("Dieser Benutzername ist reserviert")
    return out


def registration_status() -> dict:
    """{"open": bool, "reason": str | None} – geschlossen per Schalter oder ohne E-Mail-Versand."""
    if private_mode():
        return {"open": False, "reason": "Private Seite – Zugang nur mit einem Börsenpass vom Inhaber."}
    if not registration_open():
        return {"open": False, "reason": "Die Registrierung ist derzeit geschlossen."}
    if not can_send():
        return {"open": False,
                "reason": "Die Registrierung ist geschlossen, bis der E-Mail-Versand eingerichtet ist "
                          "(Bestätigungslinks können sonst nicht zugestellt werden)."}
    return {"open": True, "reason": None}


def base_url() -> str:
    return (get_settings().PUBLIC_BASE_URL or "").rstrip("/")


# --------------------------------------------------------------------------- Token
def issue_token(db: Session, user: User, kind: str, ttl: timedelta, meta: dict | None = None) -> str:
    now = utcnow()
    db.execute(update(AccountToken).where(AccountToken.user_id == user.id, AccountToken.kind == kind,
                                          AccountToken.used_at.is_(None)).values(used_at=now))
    raw = secrets.token_urlsafe(32)
    db.add(AccountToken(user_id=user.id, kind=kind, token_hash=token_hash(raw), created_at=now,
                        expires_at=now + ttl, meta=meta or {}))
    db.flush()
    return raw


def consume_token(db: Session, raw: str | None, kind: str) -> AccountToken | None:
    """Gültiges, unbenutztes Token dieser Art → als benutzt markieren und zurückgeben."""
    if not raw or len(raw) > 128:
        return None
    tok = db.scalar(select(AccountToken).where(AccountToken.token_hash == token_hash(raw)))
    now = utcnow()
    if tok is None or tok.kind != kind or tok.used_at is not None or tok.expires_at <= now:
        return None
    tok.used_at = now
    return tok


def revoke_all_sessions(db: Session, user_id: int, except_id: str | None = None) -> int:
    n = 0
    for s in db.scalars(select(UserSession).where(UserSession.user_id == user_id, UserSession.revoked_at.is_(None))):
        if except_id is not None and s.id == except_id:
            continue
        s.revoked_at = utcnow()
        n += 1
    return n


# --------------------------------------------------------------------------- E-Mails
def send_verification(db: Session, user: User, email: str | None = None) -> str:
    """Erzeugt ein Bestätigungstoken und versendet den Link (an `email` bei Adressänderung,
    sonst an die hinterlegte Adresse). Rückgabe "smtp"/"log"."""
    to = email or user.email
    if not to:
        raise MailError("Keine E-Mail-Adresse hinterlegt")
    raw = issue_token(db, user, "verify", VERIFY_TTL, {"email": to})
    link = f"{base_url()}/email-bestaetigen?token={raw}"
    text = (f"Hallo {user.username},\n\n"
            f"bitte bestätigen Sie Ihre E-Mail-Adresse für malinpaulainvestieren, indem Sie diesen Link öffnen:\n\n{link}\n\n"
            "Der Link ist 24 Stunden gültig und kann nur einmal verwendet werden.\n"
            "Erst nach der Bestätigung können Sie Watchlists, Portfolios und Alarme speichern.\n\n"
            "Falls Sie sich nicht registriert haben, ignorieren Sie diese E-Mail – ohne Bestätigung wird "
            "das Konto nicht freigeschaltet.\n")
    return send_mail(to, "malinpaulainvestieren: E-Mail-Adresse bestätigen", text)


def send_reset(db: Session, user: User) -> str:
    if not user.email:
        raise MailError("Keine E-Mail-Adresse hinterlegt")
    raw = issue_token(db, user, "reset", RESET_TTL)
    link = f"{base_url()}/passwort-zuruecksetzen?token={raw}"
    text = (f"Hallo {user.username},\n\n"
            f"für Ihr malinpaulainvestieren-Konto wurde das Zurücksetzen des Passworts angefordert:\n\n{link}\n\n"
            "Der Link ist 1 Stunde gültig und kann nur einmal verwendet werden. Nach dem Zurücksetzen "
            "werden alle angemeldeten Geräte abgemeldet.\n\n"
            "Falls Sie das nicht waren, ignorieren Sie diese E-Mail – Ihr Passwort bleibt unverändert.\n")
    return send_mail(user.email, "malinpaulainvestieren: Passwort zurücksetzen", text)
