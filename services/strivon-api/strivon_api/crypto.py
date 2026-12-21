"""Verschlüsselung im Ruhezustand (AES-256-GCM) und Prüfsummen für Tokens/Codes (HMAC-SHA256).

Schlüssel werden per HKDF aus STRIVON_DATA_SECRET abgeleitet. Geht dieser Wert verloren, sind gespeicherte
Nutzerdaten (auch in Sicherungen) nicht mehr lesbar – deshalb steht er neben SECRET_KEY in der Betriebsdoku.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
from functools import lru_cache

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from .config import settings

_VERSION = b"\x01"


@lru_cache(maxsize=8)
def _derive(secret: str, info: bytes) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=b"strivon", info=info).derive(secret.encode())


def _data_key() -> bytes:
    return _derive(settings().data_secret, b"strivon-daten-v1")


def _mac_key() -> bytes:
    return _derive(settings().data_secret, b"strivon-pruefsumme-v1")


def encrypt_bytes(raw: bytes, aad: str) -> bytes:
    nonce = os.urandom(12)
    return _VERSION + nonce + AESGCM(_data_key()).encrypt(nonce, raw, aad.encode())


def decrypt_bytes(blob: bytes, aad: str) -> bytes:
    blob = bytes(blob)
    if not blob or blob[:1] != _VERSION:
        raise ValueError("unbekanntes Format")
    return AESGCM(_data_key()).decrypt(blob[1:13], blob[13:], aad.encode())


def encrypt_json(value, aad: str) -> bytes:
    return encrypt_bytes(json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode(), aad)


def decrypt_json(blob: bytes, aad: str):
    return json.loads(decrypt_bytes(blob, aad))


def digest(*parts: str) -> bytes:
    """Prüfsumme für Sitzungs-/Health-Tokens, Anmelde-Zustände und E-Mail-Codes (nie im Klartext gespeichert)."""
    msg = "\x1f".join(parts).encode()
    return hmac.new(_mac_key(), msg, hashlib.sha256).digest()


def token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def pkce_pair() -> tuple[str, str]:
    verifier = secrets.token_urlsafe(48)
    challenge = b64url(hashlib.sha256(verifier.encode()).digest())
    return verifier, challenge
