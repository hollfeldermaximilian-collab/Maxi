"""KI-Assistent (Kap. 08) – F-AI.

GET    /v1/assistant/status                       konfiguriert? Budget? Werkzeuge (nur lesend)
GET    /v1/assistant/threads                      Unterhaltungen
POST   /v1/assistant/threads                      neue Unterhaltung
GET    /v1/assistant/threads/{id}                 Unterhaltung inkl. Nachrichten
PATCH  /v1/assistant/threads/{id}                 umbenennen
DELETE /v1/assistant/threads/{id}                 löschen
POST   /v1/assistant/threads/{id}/messages        Frage stellen → SSE-Antwort (text/event-stream)
       ?stream=false liefert stattdessen JSON {"message": …}

SSE-Ereignisse: user, status, tool (laeuft/fertig), text, error, message (endgültige Antwort mit
Quellen und Werkzeugnutzung), done. Der Assistent nutzt nur lesende Werkzeuge und kann keine
Orders auslösen.
"""
from __future__ import annotations

import asyncio
import json
import queue
import threading
from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, Query, Response
from fastapi.responses import StreamingResponse
from mi.ai import assistant as A
from mi.db import session_scope
from mi.models import User
from mi.models_ai import ChatMessage
from mi.util import clean
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..deps import current_user, get_db, rate_limit, require_admin
from ..errors import ApiError, not_found

router = APIRouter(prefix="/assistant", tags=["KI-Assistent"], dependencies=[Depends(require_admin)])


class ThreadIn(BaseModel):
    title: str | None = Field(None, max_length=200)


class MessageIn(BaseModel):
    content: str = Field(..., min_length=1, max_length=8000)


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(clean(data), ensure_ascii=False, separators=(',', ':'))}\n\n"


@router.get("/status")
def status(db: Session = Depends(get_db)):
    return clean(A.status(db))


@router.get("/threads")
def threads(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = A.list_threads(db, user.id)
    counts = dict(db.execute(select(ChatMessage.thread_id, func.count(ChatMessage.id))
                             .where(ChatMessage.thread_id.in_([t.id for t in rows]))
                             .group_by(ChatMessage.thread_id)).all()) if rows else {}
    items = [A.thread_view(t, int(counts.get(t.id, 0))) for t in rows]
    return {"items": items, "next_cursor": None, "total": len(items)}


@router.post("/threads", status_code=201)
def create_thread(body: ThreadIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t = A.create_thread(db, user.id, body.title)
    db.commit()
    return A.thread_view(t, 0)


def _owned(db: Session, thread_id: int, user: User):
    t = A.get_thread(db, thread_id, user.id)
    if t is None:
        raise not_found("Unterhaltung")
    return t


@router.get("/threads/{thread_id}")
def get_thread(thread_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t = _owned(db, thread_id, user)
    msgs = A.messages(db, t.id)
    return {**A.thread_view(t, len(msgs)), "messages": [A.message_view(m) for m in msgs]}


@router.patch("/threads/{thread_id}")
def rename_thread(thread_id: int, body: ThreadIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t = _owned(db, thread_id, user)
    if not body.title or not body.title.strip():
        raise ApiError(422, "ungueltig", "Titel fehlt")
    t.title = body.title.strip()[:200]
    db.commit()
    return A.thread_view(t)


@router.delete("/threads/{thread_id}", status_code=204)
def delete_thread(thread_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t = _owned(db, thread_id, user)
    for m in A.messages(db, t.id):
        db.delete(m)
    db.delete(t)
    db.commit()
    return Response(status_code=204)


def _worker(thread_id: int, user_id: int, content: str, q: queue.Queue[tuple[str, dict] | None]) -> None:
    def emit(event: str, data: dict) -> None:
        q.put((event, data))

    try:
        with session_scope() as s:
            A.run_turn(s, thread_id, content, user_id=user_id, emit=emit)
    except LookupError:
        q.put(("error", {"code": "nicht_gefunden", "message": "Unterhaltung nicht gefunden"}))
    except Exception as exc:  # pragma: no cover - unerwartet; keine Inhalte protokollieren
        q.put(("error", {"code": "fehler", "message": f"Interner Fehler ({exc.__class__.__name__})"}))
    finally:
        q.put(None)


@router.post("/threads/{thread_id}/messages", dependencies=[Depends(rate_limit("assistant", 30, 60))])
async def post_message(thread_id: int, body: MessageIn, stream: bool = Query(True),
                       user: User = Depends(current_user), db: Session = Depends(get_db)):
    _owned(db, thread_id, user)
    db.close()  # Lesesitzung freigeben, die Antwort läuft in eigener Sitzung
    q: queue.Queue = queue.Queue()
    th = threading.Thread(target=_worker, args=(thread_id, user.id, body.content, q), daemon=True)
    th.start()

    if not stream:
        events: list[tuple[str, dict]] = []
        while True:
            item = await asyncio.to_thread(q.get)
            if item is None:
                break
            events.append(item)
        final = next((d for e, d in reversed(events) if e == "message"), None)
        errors = [d for e, d in events if e == "error"]
        return {"message": final, "events": [{"event": e, "data": d} for e, d in events if e in ("tool", "error")],
                "error": errors[-1] if errors else None}

    async def gen() -> AsyncIterator[str]:
        yield _sse("status", {"state": "angenommen"})
        while True:
            try:
                item = await asyncio.to_thread(q.get, True, 15.0)
            except queue.Empty:
                yield ": keepalive\n\n"
                continue
            if item is None:
                yield _sse("done", {})
                return
            event, data = item
            yield _sse(event, data)

    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
