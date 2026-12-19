"""Paginierung (Vertrag): Antwort {"items": [...], "next_cursor": str|None, "total": int|None}.

Cursor = opaker String (Base64 eines Offsets oder letzten Schlüssels). Standard-Limit 50, max 500.
"""
from __future__ import annotations

import base64
from typing import Any

from fastapi import Query


class Page:
    def __init__(self, cursor: str | None = Query(None), limit: int = Query(50, ge=1, le=500)):
        self.limit = limit
        self.offset = decode(cursor)

    def result(self, items: list[Any], total: int | None = None) -> dict:
        has_more = len(items) > self.limit
        items = items[: self.limit]
        nxt = encode(self.offset + self.limit) if has_more else None
        return {"items": items, "next_cursor": nxt, "total": total}


def encode(offset: int) -> str:
    return base64.urlsafe_b64encode(f"o:{offset}".encode()).decode()


def decode(cursor: str | None) -> int:
    if not cursor:
        return 0
    try:
        raw = base64.urlsafe_b64decode(cursor.encode()).decode()
        return max(0, int(raw.split(":", 1)[1]))
    except Exception:
        return 0
