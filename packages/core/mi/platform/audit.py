"""Audit-Protokoll (Kap. 18). Vertrag: audit(db, action, user_id=None, target=None, ip=None, **details).

Details dürfen niemals Geheimnisse enthalten; Schlüssel mit verdächtigen Namen
werden maskiert.
"""
from __future__ import annotations

from sqlalchemy.orm import Session

from ..models import AuditEvent, utcnow

_SENSITIVE = ("password", "passwort", "secret", "token", "key", "totp", "code", "cookie")


def _mask(details: dict) -> dict:
    out = {}
    for k, v in details.items():
        if any(s in k.lower() for s in _SENSITIVE):
            out[k] = "***"
        elif isinstance(v, dict):
            out[k] = _mask(v)
        else:
            out[k] = v
    return out


def audit(db: Session, action: str, *, user_id: int | None = None, target: str | None = None,
          ip: str | None = None, **details) -> AuditEvent:
    ev = AuditEvent(ts=utcnow(), user_id=user_id, action=action, target=target, ip=ip, details=_mask(details))
    db.add(ev)
    db.flush()
    return ev
