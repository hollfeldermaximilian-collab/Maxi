"""Push an die iOS-App über Apples Push-Dienst (APNs): HTTP/2 mit Token-Anmeldung (ES256-JWT).

Einrichtung: developer.apple.com › Keys › neuer Key mit „Apple Push Notifications service (APNs)“ → .p8-Datei,
Key ID und Team ID (siehe docs/STRIVON.md, Abschnitt „iOS-App: Server-Einstellungen“). Das JWT gilt bei Apple
höchstens 60 Minuten und darf nicht öfter als alle 20 Minuten erneuert werden – es wird 50 Minuten wiederverwendet.

Geräte stehen in push_subs (art = 'apns', endpoint = 'apns:<token>'); Coach-Nachricht und Erinnerungen laufen über
denselben Planer wie Web-Push. Antwortet Apple mit 410 (Unregistered) oder BadDeviceToken, wird das Gerät entfernt.
"""
from __future__ import annotations

import json
import logging
import re
import threading
import time

import jwt

from .config import settings

log = logging.getLogger("strivon.apns")

HOST_PROD = "https://api.push.apple.com"
HOST_SANDBOX = "https://api.sandbox.push.apple.com"
TOKEN_RE = re.compile(r"^[0-9a-f]{32,200}$")
JWT_TTL_S = 50 * 60
TTL_S = 4 * 3600
GONE = ("BadDeviceToken", "Unregistered", "DeviceTokenNotForTopic")

_jwt: tuple[float, str, str] | None = None  # (erzeugt, Key-ID, Token)
_jwt_lock = threading.Lock()
_client = None
_client_lock = threading.Lock()


class ApnsResult:
    """Ergebnis eines Versands: ok, entfernen (Gerät ungültig), grund (Apples reason)."""

    def __init__(self, status: int, reason: str = ""):
        self.status, self.reason = status, reason
        self.ok = status == 200
        self.gone = status == 410 or (status == 400 and reason in GONE)

    def __repr__(self) -> str:  # pragma: no cover – nur fürs Protokoll
        return f"ApnsResult({self.status}, {self.reason!r})"


def normalize_token(raw: str | None) -> str:
    """Geräte-Token als Kleinbuchstaben-Hex (ohne Leerzeichen/<>), sonst leer."""
    t = re.sub(r"[\s<>]", "", str(raw or "")).lower()
    return t if TOKEN_RE.match(t) else ""


def endpoint_for(token: str) -> str:
    return f"apns:{token}"


def provider_token(force: bool = False) -> str:
    global _jwt
    s = settings()
    with _jwt_lock:
        now = time.time()
        if not force and _jwt and _jwt[1] == s.apns_key_id and now - _jwt[0] < JWT_TTL_S:
            return _jwt[2]
        tok = jwt.encode({"iss": s.apns_team_id, "iat": int(now)}, s.apns_private_key, algorithm="ES256",
                         headers={"kid": s.apns_key_id})
        _jwt = (now, s.apns_key_id, tok)
        return tok


def reset_token() -> None:
    global _jwt
    with _jwt_lock:
        _jwt = None


def http_post(url: str, headers: dict, body: bytes) -> tuple[int, dict]:
    """HTTP/2-POST an APNs (in Tests ersetzbar). Rückgabe: (Status, JSON der Antwort oder {})."""
    global _client
    import httpx
    with _client_lock:
        if _client is None:
            _client = httpx.Client(http2=True, timeout=15.0)
        client = _client
    r = client.post(url, headers=headers, content=body)
    try:
        data = r.json() if r.content else {}
    except ValueError:
        data = {}
    return r.status_code, data if isinstance(data, dict) else {}


def payload_for(msg: dict) -> dict:
    """Gleicher Inhalt wie beim Web-Push: Titel, Text, Ziel in der App (url) und Gruppierung (tag)."""
    title = str(msg.get("title") or "STRIVON")[:120]
    body = str(msg.get("body") or "")[:400]
    tag = str(msg.get("tag") or "strivon")[:60]
    # Chats je Chat gruppiert (strivon-chat-<id>), sonst je Art (strivon-supp-… → strivon-supp)
    thread = tag if tag.startswith("strivon-chat-") else "-".join(tag.split("-")[:2])
    aps: dict = {"alert": {"title": title, "body": body}, "thread-id": thread}
    if msg.get("leise"):
        aps["interruption-level"] = "passive"  # Ruhezeit: ohne Ton, Bildschirm bleibt aus
    else:
        aps["sound"] = "default"
    badge = msg.get("badge")
    if isinstance(badge, int) and not isinstance(badge, bool) and badge >= 0:
        aps["badge"] = min(badge, 9999)  # ungelesene Nachrichten am App-Symbol
    return {"aps": aps, "url": str(msg.get("url") or "./#heute")[:200], "tag": tag}


def send(token: str, msg: dict, *, sandbox: bool = False) -> ApnsResult:
    s = settings()
    if not s.apns:
        return ApnsResult(503, "NichtEingerichtet")
    host = HOST_SANDBOX if (sandbox or s.apns_sandbox) else HOST_PROD
    body = json.dumps(payload_for(msg), ensure_ascii=False).encode()
    tag = str(msg.get("tag") or "")[:64]
    for attempt in (1, 2):
        headers = {"authorization": f"bearer {provider_token(force=attempt == 2)}", "apns-topic": s.ios_bundle_id,
                   "apns-push-type": "alert", "apns-priority": "10", "apns-expiration": str(int(time.time()) + TTL_S),
                   "content-type": "application/json"}
        if tag:
            headers["apns-collapse-id"] = tag
        status, data = http_post(f"{host}/3/device/{token}", headers, body)
        reason = str(data.get("reason") or "")
        if status == 403 and reason in ("ExpiredProviderToken", "InvalidProviderToken") and attempt == 1:
            continue  # Schlüssel-JWT frisch erzeugen und einmal wiederholen
        return ApnsResult(status, reason)
    return ApnsResult(403, "InvalidProviderToken")  # pragma: no cover
