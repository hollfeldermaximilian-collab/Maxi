"""Live-Stream per Server-Sent Events (Kap. 05, CONTRACTS §4).

GET /v1/stream?channels=quotes,alerts&ids=1,2,3&since=<seq>

* Erstes Ereignis `event: snapshot` – {"seq": <neueste Sequenz>, "quotes": {"<id>": QuoteView}}
  (Kurse nur bei Kanal quotes + ids). Beim Reconnect (Last-Event-ID oder since) werden statt
  dessen alle verpassten Ereignisse nachgeliefert; ist die Aufbewahrung überschritten,
  folgt `event: resync` und ein neuer Snapshot.
* Danach `id: <seq>` + `data: {"seq","channel","ts","data"}`; Heartbeat-Kommentar alle 15 s.
* Quelle ist die Tabelle `stream_events` (Polling ~1 s im Threadpool) – damit ist das Nachholen
  nach Verbindungsabbrüchen exakt, auch über mehrere API-Prozesse hinweg. Redis ist hierfür nicht nötig.
"""
from __future__ import annotations

import asyncio
import json
import time
from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import StreamingResponse
from mi import bus
from mi.data import read
from mi.db import session_scope
from mi.util import clean, iso
from starlette.concurrency import run_in_threadpool

from ..deps import current_user
from ..errors import ApiError

router = APIRouter(prefix="/stream", tags=["Live-Stream"], dependencies=[Depends(current_user)])

POLL_SECONDS = 1.0
HEARTBEAT_SECONDS = 15.0
MAX_IDS = 500


def _sse(data: dict, event: str | None = None, id_: int | None = None) -> str:
    lines = []
    if event:
        lines.append(f"event: {event}")
    if id_ is not None:
        lines.append(f"id: {id_}")
    payload = json.dumps(clean(data), ensure_ascii=False, separators=(",", ":"))
    lines.append(f"data: {payload}")
    return "\n".join(lines) + "\n\n"


def _parse_channels(raw: str | None) -> set[str]:
    if not raw:
        return {"quotes", "alerts", "system"}
    chans = {c.strip() for c in raw.split(",") if c.strip()}
    unknown = chans - bus.CHANNELS
    if unknown:
        raise ApiError(422, "validierung", f"Unbekannte Kanäle: {', '.join(sorted(unknown))}",
                       {"erlaubt": sorted(bus.CHANNELS)})
    return chans


def _parse_ids(raw: str | None) -> list[int]:
    if not raw:
        return []
    try:
        ids = [int(x) for x in raw.split(",") if x.strip()]
    except ValueError as exc:
        raise ApiError(422, "validierung", "ids: kommagetrennte Ganzzahlen erwartet") from exc
    if len(ids) > MAX_IDS:
        raise ApiError(422, "validierung", f"Höchstens {MAX_IDS} Instrumente je Verbindung")
    return list(dict.fromkeys(ids))


def _initial_state(channels: set[str], ids: list[int], since: int | None) -> tuple[int, list[str]]:
    """Ermittelt Startsequenz und erste Ereignisse (Snapshot oder resync)."""
    out: list[str] = []
    with session_scope() as db:
        latest = bus.latest_seq(db)
        oldest = bus.oldest_seq(db)
        need_snapshot = since is None
        start = latest
        if since is not None:
            if since > latest:
                since = latest  # Client kennt eine Sequenz aus der Zukunft (z. B. nach DB-Neuaufbau)
            if oldest and since < oldest - 1:
                out.append(_sse({"seq": latest, "reason": "aufbewahrung_ueberschritten"}, event="resync"))
                need_snapshot = True
                start = latest
            else:
                start = since
        if need_snapshot:
            snap: dict = {"seq": latest}
            if "quotes" in channels and ids:
                snap["quotes"] = {str(k): v for k, v in read.quotes(db, ids).items()}
            out.append(_sse(snap, event="snapshot"))
    return start, out


def _fetch(start: int, channels: set[str], ids: set[int]) -> tuple[int, list[str]]:
    with session_scope() as db:
        events = bus.since(db, start, channels, limit=500)
        out = []
        last = start
        for ev in events:
            last = int(ev.seq)
            payload = ev.payload or {}
            if ev.channel == "quotes" and ids:
                iid = payload.get("instrument_id")
                if iid is not None and int(iid) not in ids:
                    continue
            out.append(_sse({"seq": int(ev.seq), "channel": ev.channel, "ts": iso(ev.ts), "data": payload},
                            id_=int(ev.seq)))
        return last, out


async def event_stream(request: Request, channels: set[str], ids: list[int], since: int | None,
                       once: bool = False) -> AsyncIterator[str]:
    start, first = await run_in_threadpool(_initial_state, channels, ids, since)
    yield "retry: 3000\n\n"
    for chunk in first:
        yield chunk
    id_set = set(ids)
    last_beat = time.monotonic()
    while True:
        start, chunks = await run_in_threadpool(_fetch, start, channels, id_set)
        for chunk in chunks:
            yield chunk
        if once:
            return
        if chunks:
            continue  # sofort weiter nachholen, falls mehr als 500 Ereignisse anstehen
        if time.monotonic() - last_beat >= HEARTBEAT_SECONDS:
            yield f": heartbeat {int(time.time())}\n\n"
            last_beat = time.monotonic()
        if await request.is_disconnected():
            return
        await asyncio.sleep(POLL_SECONDS)


@router.get("")
async def stream(
    request: Request,
    channels: str | None = Query(None, description="Kommagetrennt: quotes, alerts, jobs, rankings, news, analyses, system, portfolio"),
    ids: str | None = Query(None, description="Instrument-IDs für Kurse (kommagetrennt)"),
    since: int | None = Query(None, ge=0, description="Letzte bekannte Sequenz (alternativ Header Last-Event-ID)"),
    once: bool = Query(False, description="Diagnose: nach dem Nachholen beenden"),
):
    chans = _parse_channels(channels)
    id_list = _parse_ids(ids)
    if since is None:
        hdr = request.headers.get("last-event-id")
        if hdr and hdr.strip().isdigit():
            since = int(hdr.strip())
    headers = {"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no", "Connection": "keep-alive"}
    return StreamingResponse(event_stream(request, chans, id_list, since, once=once),
                             media_type="text/event-stream", headers=headers)


@router.get("/status")
def stream_status():
    """Aktuelle Sequenz und Aufbewahrung (für Diagnose)."""
    with session_scope() as db:
        return {"latest_seq": bus.latest_seq(db), "oldest_seq": bus.oldest_seq(db),
                "retention_hours": bus.RETENTION.total_seconds() / 3600, "channels": sorted(bus.CHANNELS)}
