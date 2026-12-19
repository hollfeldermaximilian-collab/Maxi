"""TOTP (RFC 6238) und Wiederherstellungscodes."""
from __future__ import annotations

import base64
import io
import secrets
import time

import pyotp
import qrcode
import qrcode.image.svg
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

ISSUER = "Malin Paula Investieren"
RECOVERY_CODE_COUNT = 10
_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # ohne verwechselbare Zeichen

# Wiederherstellungscodes haben hohe Entropie (~60 Bit) -> Argon2id mit OWASP-Mindestparametern
_rc_hasher = PasswordHasher(time_cost=2, memory_cost=19456, parallelism=1, hash_len=32, salt_len=16)


def new_secret() -> str:
    return pyotp.random_base32(32)


def provisioning_uri(secret: str, username: str) -> str:
    return pyotp.TOTP(secret).provisioning_uri(name=username, issuer_name=ISSUER)


def qr_data_uri(uri: str) -> str:
    img = qrcode.make(uri, image_factory=qrcode.image.svg.SvgPathImage, box_size=8, border=2)
    buf = io.BytesIO()
    img.save(buf)
    return "data:image/svg+xml;base64," + base64.b64encode(buf.getvalue()).decode()


def normalize_code(code: str) -> str:
    return "".join(ch for ch in (code or "") if ch.isdigit())


def match_step(secret: str, code: str, now: float | None = None, window: int = 1) -> int | None:
    """Gibt den Zeitschritt zurück, zu dem der Code passt (±window), sonst None."""
    code = normalize_code(code)
    if len(code) != 6:
        return None
    totp = pyotp.TOTP(secret)
    t = now if now is not None else time.time()
    for off in range(-window, window + 1):
        ts = t + off * totp.interval
        if secrets.compare_digest(totp.at(ts), code):
            return int(ts // totp.interval)
    return None


def new_recovery_codes(n: int = RECOVERY_CODE_COUNT) -> list[str]:
    out = []
    for _ in range(n):
        raw = "".join(secrets.choice(_ALPHABET) for _ in range(12))
        out.append(f"{raw[:4]}-{raw[4:8]}-{raw[8:]}")
    return out


def normalize_recovery(code: str) -> str:
    return "".join(ch for ch in (code or "").upper() if ch.isalnum())


def hash_recovery(code: str) -> str:
    return _rc_hasher.hash(normalize_recovery(code))


def verify_recovery(hashed: str, code: str) -> bool:
    try:
        return _rc_hasher.verify(hashed, normalize_recovery(code))
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False
