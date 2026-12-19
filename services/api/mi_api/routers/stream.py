"""Live-Stream per Server-Sent Events (Kap. 05, CONTRACTS §4) – öffentlich, für viele Verbindungen.

GET /v1/stream?channels=quotes,system&ids=1,2,3&since=<seq>

* Ohne Anmeldung nutzbar (Besucher): Kanäle `quotes` und `system` (nur öffentliche System-Ereignisse,
  z. B. Datenstatus). Angemeldete Nutzer zusätzlich `news`, `alerts`, `portfolio`, `jobs` – private
  Kanäle nur mit eigener `user_id`. Eigentümer/Admin: alles. Nicht erlaubte Kanäle werden still
  ausgelassen; der Snapshot nennt die tatsächlich gelieferten (`channels`).
* Kurse nur aus Quellen mit Anzeigelizenz (mi.data.licensing). Ohne Lizenz enthält der Snapshot einen
  geschwärzten Eintrag (`restricted: true`, Status `nicht_lizenziert`), als Ereignis nur beim Wechsel in den
  gesperrten Zustand – Werte werden nie übertragen.
* Erstes Ereignis `event: snapshot` – {"seq", "quotes", "channels", "viewer", "data_status"}. Beim
  Reconnect (Last-Event-ID oder since) werden verpasste Ereignisse nachgeliefert (Kurse je Instrument
  nur im neuesten Stand); ist die Lücke zu groß oder die Aufbewahrung überschritten, folgt `resync`
  und ein neuer Snapshot.
* Danach `id: <seq>` + `data: {"seq","channel","ts","data"}`; Heartbeat-Kommentar alle 15 s.

Verteilung: ein gemeinsamer Poller je API-Prozess (mi_api.streamhub), Warteschlange je Verbindung
mit Gegendruck. Grenzen: `STREAM_MAX_PER_IP` (Standard 12) → 429, `STREAM_MAX_CONNECTIONS` → 503.
`once=true` (Diagnose/Tests) liest direkt aus der DB und beendet nach dem Nachholen.
"""
from __future__ import annotations

import time
from collections import OrderedDict
from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import StreamingResponse
from mi import bus
from mi.data import read, watchdog
from mi.data.licensing import data_role, is_privileged
from mi.data.live_access import Viewer, allowed_channels, quote_for
from mi.db import get_db, session_scope
from mi.models import AppSetting, User
from mi.platform.access_codes import session_allowed
from mi.platform.policy import private_mode, require_2fa
from mi.platform.security import SESSION_COOKIE, resolve_session
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from ..deps import client_ip, optional_user, rate_limit, require_admin
from ..errors import ApiError
from ..streamhub import Event, StreamHub, Subscriber, get_hub, sse

router = APIRouter(prefix="/stream", tags=["Live-Stream"])

HEARTBEAT_SECONDS = 15.0
MAX_IDS = 500
CATCHUP_MAX = 20000  # größere Lücken → resync + Snapshot (Kurse sind Zustände, nichts geht verloren)
DEFAULT_CHANNELS = {"quotes", "alerts", "system"}
RETRY = "retry: 3000\n\n"


def _parse_channels(raw: str | None) -> set[str]:
    if not raw:
        return set(DEFAULT_CHANNELS)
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


def viewer_of(user: User | None) -> Viewer:
    if user is None:
        return Viewer()
    role = user.role
    if require_2fa() and not user.totp_enabled and is_privileged(role):
        role = None  # Einrichtung des zweiten Faktors offen → keine erweiterten Rechte
    return Viewer(user_id=user.id, role=data_role(role, private_mode()))


def _resolve_viewer(token: str | None) -> Viewer:
    """Betrachter aus dem Sitzungs-Cookie – ohne eine DB-Sitzung über die Stream-Dauer offen zu halten."""
    if not token:
        return Viewer()
    with session_scope() as db:
        sess = resolve_session(db, token)
        if sess is None or not sess.mfa_passed:
            return Viewer()
        user = db.get(User, sess.user_id)
        if user is None or not session_allowed(db, user):
            return Viewer()
        return viewer_of(user)


def _role(viewer: Viewer) -> str | None:
    return viewer.role if viewer.full_data else None


def _snapshot(db: Session, viewer: Viewer, channels: set[str], ids: list[int], seq: int) -> str:
    snap: dict = {"seq": seq, "channels": sorted(channels), "viewer": viewer.kind}
    if "quotes" in channels and ids:
        role = _role(viewer)
        snap["quotes"] = {str(k): quote_for(role, v) for k, v in read.quotes(db, ids).items()}
    if "system" in channels:
        snap["data_status"] = watchdog.public_status(db)
    # id = Stand des Snapshots: bricht die Verbindung vor dem ersten Ereignis ab, setzt der Browser
    # per Last-Event-ID genau hier fort (Nachholen statt erneutem Voll-Snapshot).
    return sse(snap, event="snapshot", id_=seq or None)


def _catch_up(db: Session, sub: Subscriber, since: int, until: int, hub: StreamHub | None) -> list[str] | None:
    """Ereignisse (since, until] für diesen Abonnenten; Kurse je Instrument nur im neuesten Stand.

    None = nicht lückenlos lieferbar (Lücke zu groß oder Aufbewahrung überschritten) → resync.
    """
    if since >= until:
        return []
    if until - since > CATCHUP_MAX:
        return None
    events = hub.from_ring(since, until) if hub is not None else None
    if events is None:
        oldest = bus.oldest_seq(db)
        if oldest and since < oldest - 1:
            return None
        rows = bus.since(db, since, sub.channels, limit=CATCHUP_MAX + 1)
        events = [Event.build(int(r.seq), r.channel, r.ts, r.payload) for r in rows if int(r.seq) <= until]
    out: OrderedDict = OrderedDict()
    for ev in events:
        chunk = sub.chunk_for(ev)  # Kanalrechte, data.user_id, Lizenz-Schranke
        if chunk is None:
            continue
        if ev.channel == "quotes" and ev.instrument_id is not None:
            out.pop(("q", ev.instrument_id), None)  # nur der neueste Stand, an seiner Position
            out[("q", ev.instrument_id)] = chunk
        else:
            out[("e", ev.seq)] = chunk
    return list(out.values())


def _initial(viewer: Viewer, sub: Subscriber, ids: list[int], since: int | None, head: int | None,
             hub: StreamHub | None) -> list[str]:
    """Erste Ereignisse: Snapshot, Nachholen oder resync + Snapshot.

    `head` = Sequenz, ab der der Verteiler live liefert (None im once-Modus: neueste in der DB).
    """
    with session_scope() as db:
        latest = head if head is not None else bus.latest_seq(db)
        if since is not None:
            since = min(since, latest)  # Sequenz aus der Zukunft (z. B. nach DB-Neuaufbau)
            chunks = _catch_up(db, sub, since, latest, hub)
            if chunks is not None:
                return chunks
            resync = sse({"seq": latest, "reason": "aufbewahrung_ueberschritten"}, event="resync")
            return [resync, _snapshot(db, viewer, sub.channels, ids, latest)]
        return [_snapshot(db, viewer, sub.channels, ids, latest)]


def _fresh_snapshot(viewer: Viewer, sub: Subscriber, ids: list[int], seq: int) -> str:
    with session_scope() as db:
        return _snapshot(db, viewer, sub.channels, ids, seq)


async def once_stream(viewer: Viewer, sub: Subscriber, ids: list[int], since: int | None) -> AsyncIterator[str]:
    first = await run_in_threadpool(_initial, viewer, sub, ids, since, None, None)
    yield RETRY + "".join(first)


async def hub_stream(request: Request | None, hub: StreamHub, viewer: Viewer, sub: Subscriber, ids: list[int],
                     since: int | None, heartbeat: float = HEARTBEAT_SECONDS) -> AsyncIterator[str]:
    head = await hub.register(sub)
    try:
        first = await run_in_threadpool(_initial, viewer, sub, ids, since, head, hub)
        yield RETRY + "".join(first)
        last_beat = time.monotonic()
        while True:
            chunks = await sub.wait(1.0)
            if sub.overflow:  # Client zu langsam: frischer Stand statt endlosem Rückstau
                sub.overflow = False
                sub.take()
                seq = int(hub.last_seq or head)
                snap = await run_in_threadpool(_fresh_snapshot, viewer, sub, ids, seq)
                yield sse({"seq": seq, "reason": "rueckstau"}, event="resync") + snap
                last_beat = time.monotonic()
                continue
            if chunks:
                yield "".join(chunks)
                last_beat = time.monotonic()
                continue
            if time.monotonic() - last_beat >= heartbeat:
                yield f": heartbeat {int(time.time())}\n\n"
                last_beat = time.monotonic()
            if request is not None and await request.is_disconnected():
                return
    finally:
        hub.unregister(sub)


@router.get("", summary="Live-Ereignisse (SSE) – öffentlich, Kanäle je nach Anmeldung")
async def stream(
    request: Request,
    channels: str | None = Query(None, description="Kommagetrennt: quotes, alerts, jobs, rankings, news, analyses, system, portfolio"),
    ids: str | None = Query(None, description="Instrument-IDs für Kurse (kommagetrennt)"),
    since: int | None = Query(None, ge=0, description="Letzte bekannte Sequenz (alternativ Header Last-Event-ID)"),
    once: bool = Query(False, description="Diagnose: nach dem Nachholen beenden"),
):
    requested = _parse_channels(channels)
    id_list = _parse_ids(ids)
    if since is None:
        hdr = request.headers.get("last-event-id")
        if hdr and hdr.strip().isdigit():
            since = int(hdr.strip())
    viewer = await run_in_threadpool(_resolve_viewer, request.cookies.get(SESSION_COOKIE))
    ip = client_ip(request)
    sub = Subscriber(viewer=viewer, channels=allowed_channels(viewer, requested), ids=set(id_list), ip=ip)
    headers = {"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no", "Connection": "keep-alive"}
    if once:
        return StreamingResponse(once_stream(viewer, sub, id_list, since), media_type="text/event-stream",
                                 headers=headers)
    hub = get_hub(request.app)
    reason = hub.can_accept(ip)
    if reason == "ip":
        raise ApiError(429, "zu_viele_verbindungen",
                       "Zu viele gleichzeitige Live-Verbindungen von dieser Adresse – bitte andere Tabs schließen")
    if reason:
        raise ApiError(503, "ausgelastet", "Live-Dienst ausgelastet – die Verbindung wird gleich erneut versucht",
                       {"retry_after_seconds": 10})
    return StreamingResponse(hub_stream(request, hub, viewer, sub, id_list, since),
                             media_type="text/event-stream", headers=headers)


@router.get("/quotes", summary="Aktuelle Kurse (öffentlich, lizenzgefiltert) – Abgleich für Live-Ansichten",
            dependencies=[Depends(rate_limit("stream_quotes", 240))])
def stream_quotes(ids: str = Query(..., description="Instrument-IDs (kommagetrennt, max. 500)"),
                  user: User | None = Depends(optional_user), db: Session = Depends(get_db)):
    id_list = _parse_ids(ids)
    role = _role(viewer_of(user))
    return {"seq": bus.latest_seq(db),
            "quotes": {str(k): quote_for(role, v) for k, v in read.quotes(db, id_list).items()}}


@router.get("/data-status", summary="Datenstatus des Veraltet-Wächters (öffentlich)")
def data_status(db: Session = Depends(get_db)):
    return watchdog.public_status(db)


@router.get("/status", summary="Stream-Diagnose (nur Eigentümer/Admin)")
def stream_status(request: Request, _: User = Depends(require_admin), db: Session = Depends(get_db)):
    hub = getattr(request.app.state, "stream_hub", None)
    return {"latest_seq": bus.latest_seq(db), "oldest_seq": bus.oldest_seq(db),
            "retention_hours": bus.RETENTION.total_seconds() / 3600, "channels": sorted(bus.CHANNELS),
            "hub": hub.snapshot_stats() if hub is not None else None,
            "data_health": watchdog.load(db) or {}, "live_service": _live_service(db)}


def _live_service(db: Session) -> dict:
    """Zustand des Anbieter-Streams im Worker (ohne Schlüssel), siehe mi_worker.stream_service."""
    row = db.get(AppSetting, "live_stream_status")
    return row.value if row is not None and isinstance(row.value, dict) else {}
