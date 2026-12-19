"""Sicherheitskern (Kap. 18): Argon2id-Passwörter, Sitzungen, CSRF-Token.

Vertrag (stabil, Eigentümer F-PLATFORM darf erweitern):
    hash_password(pw) / verify_password(hash, pw) / needs_rehash(hash)
    password_problems(pw) -> list[str]           # Passwortrichtlinie
    create_session(db, user, ip, ua, mfa_passed) -> (token, UserSession)
    resolve_session(db, token) -> UserSession | None   # prüft Ablauf/Leerlauf/Widerruf
    revoke_session(db, session_id)
    SESSION_COOKIE / CSRF_COOKIE / CSRF_HEADER
Das Klartext-Token existiert nur im HttpOnly-Cookie; gespeichert wird SHA-256.
"""
from __future__ import annotations

import hashlib
import secrets
from datetime import timedelta

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError
from sqlalchemy.orm import Session

from ..config import get_settings
from ..models import User, UserSession, utcnow

SESSION_COOKIE = "mi_session"
CSRF_COOKIE = "mi_csrf"
CSRF_HEADER = "X-CSRF-Token"

# Argon2id mit OWASP-konformen Parametern (m=64 MiB, t=3, p=4)
_ph = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=4, hash_len=32, salt_len=16)

MIN_PASSWORD_LENGTH = 12


def hash_password(pw: str) -> str:
    return _ph.hash(pw)


def verify_password(hashed: str, pw: str) -> bool:
    try:
        return _ph.verify(hashed, pw)
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def needs_rehash(hashed: str) -> bool:
    try:
        return _ph.check_needs_rehash(hashed)
    except InvalidHashError:
        return True


def password_problems(pw: str, username: str | None = None) -> list[str]:
    problems = []
    if len(pw) < MIN_PASSWORD_LENGTH:
        problems.append(f"Mindestens {MIN_PASSWORD_LENGTH} Zeichen")
    classes = sum([any(c.islower() for c in pw), any(c.isupper() for c in pw),
                   any(c.isdigit() for c in pw), any(not c.isalnum() for c in pw)])
    if classes < 3:
        problems.append("Mindestens drei Zeichenarten (klein, groß, Ziffer, Sonderzeichen)")
    if username and username.lower() in pw.lower():
        problems.append("Darf den Benutzernamen nicht enthalten")
    if pw.lower() in {"passwort123!", "password123!", "qwertz123456", "123456789012"}:
        problems.append("Zu häufig verwendetes Passwort")
    return problems


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def session_limits(role: str | None) -> tuple[timedelta, timedelta]:
    """(Höchstdauer, Leerlauf) einer Sitzung: Eigentümer/Admin kurz, registrierte Nutzer länger.

    Privater Modus: Gäste mit Börsenpass behalten ihr Gerät `GUEST_SESSION_DAYS` lang (gleitend, siehe
    `sliding`) – sonst wäre der Einmal-Code nach einer Pause verloren."""
    from .policy import private_mode

    st = get_settings()
    if role in ("owner", "admin"):
        return timedelta(days=st.SESSION_DAYS), timedelta(minutes=st.SESSION_IDLE_MINUTES)
    if private_mode():
        d = timedelta(days=st.GUEST_SESSION_DAYS)
        return d, d
    return timedelta(days=st.USER_SESSION_DAYS), timedelta(minutes=st.USER_SESSION_IDLE_MINUTES)


def sliding(role: str | None) -> bool:
    """Verlängert sich die Höchstdauer bei Nutzung? Nur für Gast-Geräte im privaten Modus."""
    from .policy import private_mode

    return role not in ("owner", "admin") and private_mode()


def create_session(db: Session, user: User, ip: str | None, user_agent: str | None,
                   mfa_passed: bool) -> tuple[str, UserSession]:
    max_age, idle = session_limits(user.role)
    token = secrets.token_urlsafe(32)
    now = utcnow()
    sess = UserSession(
        id=token_hash(token),
        user_id=user.id,
        csrf_token=secrets.token_urlsafe(24),
        created_at=now,
        expires_at=now + max_age,
        idle_expires_at=now + idle,
        last_seen_at=now,
        ip=ip,
        user_agent=(user_agent or "")[:255],
        mfa_passed=mfa_passed,
    )
    db.add(sess)
    db.flush()
    return token, sess


def resolve_session(db: Session, token: str | None, touch: bool = True) -> UserSession | None:
    if not token:
        return None
    sess = db.get(UserSession, token_hash(token))
    if sess is None or sess.revoked_at is not None:
        return None
    now = utcnow()
    if sess.expires_at <= now or sess.idle_expires_at <= now:
        return None
    if touch and (now - sess.last_seen_at).total_seconds() > 30:
        user = db.get(User, sess.user_id)
        role = user.role if user else None
        max_age, idle = session_limits(role)
        sess.last_seen_at = now
        if sliding(role):
            sess.expires_at = max(sess.expires_at, now + max_age)
        sess.idle_expires_at = min(now + idle, sess.expires_at)
    return sess


def revoke_session(db: Session, session_id: str) -> None:
    sess = db.get(UserSession, session_id)
    if sess is not None and sess.revoked_at is None:
        sess.revoked_at = utcnow()
