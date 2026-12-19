"""Börsenpass – Einmal-Zugangscodes für die private Seite.

Ablauf
* Nur der Inhaber erzeugt Codes (Einstellungen › Zugangscodes oder `malinpaulainvestieren codes`).
  Zum Start entstehen automatisch `START_ACCESS_CODES` (10) Codes.
* Ein Code sieht so aus: ``MPI-7K3Q-9XWD-2HFA`` – 12 Zeichen aus dem Crockford-Base32-Alphabet
  (keine verwechselbaren Zeichen I, L, O, U), also 60 Bit Zufall aus `secrets`. Raten ist aussichtslos;
  das Einlösen ist zusätzlich je IP begrenzt.
* Einlösen: Der Code wird sofort verbraucht (atomar, ein zweiter Versuch mit demselben Code scheitert),
  es entsteht ein Gastkonto (Rolle "user", kein Passwort, keine E-Mail) und eine lange Sitzung im
  HttpOnly-Cookie – das Gerät ist gemerkt und kommt ohne erneute Eingabe wieder hinein.
* Sperren beendet die Sitzung des Gastes sofort; ein gesperrter Code ist nicht mehr einlösbar.

Gespeichert werden der HMAC-Hash (Suche) und – nur solange der Code frei ist – der verschlüsselte
Klartext, damit der Inhaber ihn erneut anzeigen und kopieren kann.
"""
from __future__ import annotations

import hashlib
import hmac
import re
import secrets
from datetime import datetime

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from .. import settings_store
from ..config import get_settings
from ..models import User, UserSession, utcnow
from ..models_platform import AccessCode
from .policy import is_privileged_role, private_mode

NAME = "Börsenpass"
PREFIX = "MPI"
ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"  # Crockford Base32
BODY_LEN = 12
MAX_PER_REQUEST = 20
MAX_TOTAL = 500
GUEST_PREFIX = "gast-"
# Gastkonten haben kein Passwort: dieser Wert ist kein gültiger Argon2-Hash, jede Prüfung schlägt fehl.
NO_PASSWORD = "!boersenpass"  # noqa: S105 – kein Passwort, absichtlich ungültiger Hash

_SEPARATORS = re.compile(r"[\s\-_.·:/]+")
_LOOKALIKE = str.maketrans({"O": "0", "I": "1", "L": "1"})


def _key() -> bytes:
    return hashlib.sha256(("boersenpass:" + get_settings().secret_key).encode()).digest()


def normalize(raw: str | None) -> str | None:
    """Eingabe → 12 Zeichen Codekörper (Groß-/Kleinschreibung, Leer- und Bindestriche egal) oder None."""
    if not raw:
        return None
    s = _SEPARATORS.sub("", raw.strip().upper())
    if len(s) == BODY_LEN + len(PREFIX) and s[:len(PREFIX)] in (PREFIX, PREFIX.translate(_LOOKALIKE)):
        s = s[len(PREFIX):]
    s = s.translate(_LOOKALIKE)
    if len(s) != BODY_LEN or any(ch not in ALPHABET for ch in s):
        return None
    return s


def code_hash(body: str) -> str:
    return hmac.new(_key(), body.encode(), hashlib.sha256).hexdigest()


def format_code(body: str) -> str:
    return f"{PREFIX}-" + "-".join(body[i:i + 4] for i in range(0, BODY_LEN, 4))


def _random_body() -> str:
    return "".join(secrets.choice(ALPHABET) for _ in range(BODY_LEN))


def _clean_label(label: str | None) -> str | None:
    if label is None:
        return None
    s = re.sub(r"\s+", " ", label).strip()[:64]
    return s or None


# --------------------------------------------------------------------------- Erzeugen
def create_codes(db: Session, count: int, *, label: str | None = None, by: int | None = None) -> list[tuple[AccessCode, str]]:
    """Erzeugt `count` neue Codes; gibt (Datensatz, Klartext) zurück. Klartext nur hier und verschlüsselt in der DB."""
    count = max(1, min(int(count), MAX_PER_REQUEST))
    total = db.scalar(select(func.count()).select_from(AccessCode)) or 0
    if total + count > MAX_TOTAL:
        raise ValueError(f"Höchstens {MAX_TOTAL} Codes insgesamt")
    out: list[tuple[AccessCode, str]] = []
    now = utcnow()
    for _ in range(count):
        body = _random_body()
        h = code_hash(body)
        while db.scalar(select(AccessCode.id).where(AccessCode.code_hash == h)) is not None:  # pragma: no cover
            body = _random_body()
            h = code_hash(body)
        code = format_code(body)
        row = AccessCode(code_hash=h, code_enc=settings_store.encrypt(code), hint=body[-4:],
                         label=_clean_label(label), created_at=now, created_by=by)
        db.add(row)
        out.append((row, code))
    db.flush()
    return out


def ensure_start_codes(db: Session, by: int | None = None) -> int:
    """Legt beim allerersten Aufruf die Start-Codes an (Tabelle leer). Gibt die Zahl neuer Codes zurück."""
    if db.scalar(select(func.count()).select_from(AccessCode)):
        return 0
    n = max(0, int(get_settings().START_ACCESS_CODES))
    if n:
        create_codes(db, n, by=by)
    return n


# --------------------------------------------------------------------------- Einlösen
def redeem(db: Session, raw: str | None) -> tuple[AccessCode, User] | None:
    """Löst einen Code ein: verbraucht ihn atomar und legt das Gastkonto an. None = ungültig/verbraucht/gesperrt."""
    body = normalize(raw)
    if body is None:
        return None
    row = db.scalar(select(AccessCode).where(AccessCode.code_hash == code_hash(body)))
    if row is None or row.redeemed_at is not None or row.revoked_at is not None:
        return None
    now = utcnow()
    res = db.execute(
        update(AccessCode)
        .where(AccessCode.id == row.id, AccessCode.redeemed_at.is_(None), AccessCode.revoked_at.is_(None))
        .values(redeemed_at=now, code_enc=None)
        .execution_options(synchronize_session=False)
    )
    if res.rowcount != 1:  # gleichzeitig von einem anderen Gerät eingelöst
        return None
    db.refresh(row)
    from .accounts import PRIVACY_VERSION, TERMS_VERSION

    username = f"{GUEST_PREFIX}{row.id}"
    if db.scalar(select(User.id).where(User.username == username)) is not None:  # pragma: no cover
        username = f"{GUEST_PREFIX}{row.id}-{secrets.token_hex(3)}"
    user = User(username=username, email=None, password_hash=NO_PASSWORD, role="user",
                email_verified_at=None, terms_version=TERMS_VERSION, privacy_version=PRIVACY_VERSION,
                consented_at=now, prefs={}, created_at=now, last_login_at=now)
    db.add(user)
    db.flush()
    row.user_id = user.id
    db.flush()
    return row, user


# --------------------------------------------------------------------------- Prüfen
def guest_code(db: Session, user: User | None) -> AccessCode | None:
    """Der (nicht gesperrte) Code, mit dem dieses Gastkonto hineingekommen ist – sonst None."""
    if user is None or is_privileged_role(user.role):
        return None
    return db.scalar(select(AccessCode).where(AccessCode.user_id == user.id, AccessCode.revoked_at.is_(None)))


def is_guest(db: Session, user: User | None) -> bool:
    return guest_code(db, user) is not None


def session_allowed(db: Session, user: User | None) -> bool:
    """Darf diese (gültige) Sitzung die Seite nutzen? Privat: nur Inhaber/Admin und Gäste mit gültigem Code."""
    if user is None:
        return False
    if not private_mode() or is_privileged_role(user.role):
        return True
    return is_guest(db, user)


# --------------------------------------------------------------------------- Verwalten
def revoke(db: Session, row: AccessCode) -> int:
    """Sperrt den Code und beendet alle Sitzungen des Gastes. Gibt die Zahl beendeter Sitzungen zurück."""
    now = utcnow()
    if row.revoked_at is None:
        row.revoked_at = now
    row.code_enc = None
    ended = 0
    if row.user_id is not None:
        res = db.execute(update(UserSession)
                         .where(UserSession.user_id == row.user_id, UserSession.revoked_at.is_(None))
                         .values(revoked_at=now).execution_options(synchronize_session=False))
        ended = res.rowcount or 0
    db.flush()
    return ended


def set_label(row: AccessCode, label: str | None) -> None:
    row.label = _clean_label(label)


def device_name(ua: str | None) -> str:
    """Grobe, datensparsame Gerätebezeichnung aus dem User-Agent (nur für die Anzeige beim Inhaber)."""
    u = (ua or "").lower()
    if not u:
        return "Unbekanntes Gerät"
    if "iphone" in u:
        dev = "iPhone"
    elif "ipad" in u:
        dev = "iPad"
    elif "android" in u:
        dev = "Android"
    elif "mac os" in u or "macintosh" in u:
        dev = "Mac"
    elif "windows" in u:
        dev = "Windows-PC"
    elif "linux" in u:
        dev = "Linux"
    else:
        dev = "Gerät"
    if "edg/" in u:
        br = "Edge"
    elif "firefox/" in u or "fxios/" in u:
        br = "Firefox"
    elif "chrome/" in u or "crios/" in u:
        br = "Chrome"
    elif "safari/" in u:
        br = "Safari"
    else:
        br = None
    return f"{dev} · {br}" if br else dev


def status_of(row: AccessCode) -> str:
    if row.revoked_at is not None:
        return "gesperrt"
    if row.redeemed_at is not None:
        return "eingeloest"
    return "frei"


def view(db: Session, row: AccessCode, now: datetime | None = None) -> dict:
    """Darstellung für den Inhaber. Den Klartext gibt es nur für freie Codes."""
    from ..util import iso

    now = now or utcnow()
    st = status_of(row)
    code = settings_store.decrypt(row.code_enc) if (st == "frei" and row.code_enc) else None
    device = None
    if row.user_id is not None:
        sess = db.scalar(select(UserSession).where(UserSession.user_id == row.user_id)
                         .order_by(UserSession.last_seen_at.desc()).limit(1))
        if sess is not None:
            active = sess.revoked_at is None and sess.expires_at > now and sess.idle_expires_at > now
            device = {"name": device_name(sess.user_agent), "since": iso(sess.created_at),
                      "last_seen_at": iso(sess.last_seen_at), "active": active}
    return {"id": row.id, "code": code, "hint": row.hint, "label": row.label, "status": st,
            "created_at": iso(row.created_at), "redeemed_at": iso(row.redeemed_at),
            "revoked_at": iso(row.revoked_at), "device": device}


def list_codes(db: Session) -> list[AccessCode]:
    return list(db.scalars(select(AccessCode).order_by(AccessCode.id)))
