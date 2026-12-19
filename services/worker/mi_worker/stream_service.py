"""Live-Stream-Dienst im Worker: Anbieter-WebSocket → Kurse jede Sekunde.

Läuft als eigener Thread mit eigenem asyncio-Loop im Worker-Prozess (Standard; abschaltbar mit
`--no-stream` oder `LIVE_STREAM=0`, allein mit `--stream-only`). Genau eine Instanz ist aktiv
(Lease in `app_settings["live_stream_lease"]`, 30 s, alle 10 s erneuert) – weitere Worker warten.

Ablauf:
1. Plan: Anbieter wählen (Einstellung `stream_provider`: auto | twelvedata | massive | aus;
   auto = Twelve Data, sonst Massive, je nach hinterlegtem Schlüssel; Demo-Modus = synthetische Ticks),
   Instrumente priorisieren (Watchlists/Portfolios, Kernwerte, Indizes/Devisen/Krypto, Rest nach
   Marktkapitalisierung), nur geöffnete Märkte, höchstens `stream_max_symbols`.
2. Verbindungen mit Wiederverbindung (1–60 s, Zufallsanteil; bei abgelehnter Anmeldung 5 min).
3. Ticks → `mi.data.live.LiveAggregator` → jede Sekunde Speichern + Stream-Ereignis (Kurs) + 1-Min-Kerze.
4. Alle 60 s Abo-Abgleich (Märkte öffnen/schließen, neue Watchlist-Werte); Alarmprüfung alle 30 s.
5. Zustand für Admin in `app_settings["live_stream_status"]` (ohne Schlüssel).

Ohne Schlüssel: Leerlauf (Prüfung jede Minute) – die bisherigen Abruf-Jobs laufen unverändert weiter.
Anbieter-Adapter sind nicht live getestet (siehe mi.providers.streaming).
"""
from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import os
import random
import secrets
import socket
import threading
import time
from collections import Counter, deque
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from mi.data.calendar import market_state
from mi.data.live import InstMeta, LiveAggregator
from mi.db import session_scope
from mi.models import AppSetting, Instrument, Quote, Transaction, WatchlistItem
from mi.providers.streaming.base import StreamAdapter, Tick, sanitize
from mi.util import utcnow
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

log = logging.getLogger("mi_worker.stream")
logging.getLogger("websockets").setLevel(logging.WARNING)  # Handshake-Logs könnten URLs mit Schlüssel enthalten

LEASE_KEY = "live_stream_lease"
STATUS_KEY = "live_stream_status"
LEASE_SECONDS = 30
RENEW_SECONDS = 10
REPLAN_SECONDS = 60
IDLE_SECONDS = 60
FLUSH_SECONDS = 1.0
ALERT_SECONDS = 30
AUTH_FAIL_BACKOFF = 300
PRIORITY_CLASSES = ("index", "fx", "crypto")


def enabled_by_env() -> bool:
    return os.environ.get("LIVE_STREAM", "1").strip().lower() not in ("0", "false", "nein", "aus", "off")


class AuthFailed(Exception):
    pass


@dataclass
class ConnPlan:
    key: str  # stabiler Schlüssel (Anbieter + Cluster), ändert sich nicht mit den Symbolen
    adapter: StreamAdapter | None  # None = Demo-Ticker
    symbols: dict[str, int]  # Anbietersymbol → Instrument-ID
    demo_prices: dict[str, tuple[float, str]] = field(default_factory=dict)


@dataclass
class Plan:
    kind: str  # anbieter | demo | aus | kein_schluessel
    provider: str | None = None
    license: str | None = None
    conns: list[ConnPlan] = field(default_factory=list)
    meta: dict[int, InstMeta] = field(default_factory=dict)
    note: str = ""

    def signature(self) -> tuple:
        return (self.kind, self.provider, tuple(sorted(c.key for c in self.conns)))


# ---------------------------------------------------------------------- Auswahl der Instrumente
def _priority_ids(db) -> list[int]:
    ids: list[int] = []
    with contextlib.suppress(SQLAlchemyError):
        ids += [int(x) for x in db.scalars(select(WatchlistItem.instrument_id).distinct())]
    with contextlib.suppress(SQLAlchemyError):
        ids += [int(x) for x in db.scalars(select(Transaction.instrument_id)
                                           .where(Transaction.instrument_id.is_not(None)).distinct())]
    return list(dict.fromkeys(ids))


def candidates(db, now: datetime, open_only: bool = True) -> list[Instrument]:
    """Instrumente in Prioritätsreihenfolge (nur geöffnete Märkte, ohne Demo)."""
    insts = [i for i in db.scalars(select(Instrument).where(Instrument.active.is_(True)))
             if not (i.meta or {}).get("demo")]
    from mi.data import store

    caps = {q.instrument_id: (q.market_cap or 0.0) for q in db.scalars(select(Quote))}
    prio = {iid: n for n, iid in enumerate(_priority_ids(db))}
    open_cache: dict[str | None, bool] = {}

    def is_open(i: Instrument) -> bool:
        mic = store.calendar_mic(i)
        if mic not in open_cache:
            open_cache[mic] = market_state(mic, now).is_open if mic else False
        return open_cache[mic]

    if open_only:
        insts = [i for i in insts if is_open(i)]

    def rank(i: Instrument):
        core = bool(set(i.memberships or []) & {"DAX", "S&P 500", "NASDAQ 100", "EURO STOXX 50", "Dow Jones"})
        return (0 if i.id in prio else 1, prio.get(i.id, 0), 0 if i.asset_class in PRIORITY_CLASSES else 1,
                0 if core else 1, -caps.get(i.id, 0.0), i.id)

    return sorted(insts, key=rank)


def _meta(inst: Instrument, adapter: StreamAdapter | None) -> InstMeta:
    from mi.data import store

    region = store.region_key(inst)
    delay = adapter.delay_minutes(inst.asset_class, region) if adapter is not None else 0
    return InstMeta(asset_class=inst.asset_class, cal_mic=store.calendar_mic(inst), currency=inst.currency,
                    region=region, delay_minutes=delay)


def build_plan(db, now: datetime, *, secret=None, settings: dict | None = None) -> Plan:
    from mi import settings_store
    from mi.data.demo import demo_instruments
    from mi.data.settings import cfg, demo_mode
    from mi.data.store import region_key
    from mi.providers.streaming.demo import DemoTicker
    from mi.providers.streaming.massive_ws import CLUSTERS, MassiveStream
    from mi.providers.streaming.twelvedata_ws import TwelveDataStream

    st = settings if settings is not None else cfg()
    get_secret = secret or settings_store.get_secret
    limit = max(1, int(st.get("stream_max_symbols") or 100))
    if demo_mode():
        plan = Plan(kind="demo", provider=DemoTicker.provider, license=DemoTicker.license,
                    note="Demo-Modus: synthetische Ticks")
        prices = {}
        symbols = {}
        for i in demo_instruments(db)[:limit]:
            q = db.get(Quote, i.id)
            if q is not None and q.price:
                prices[i.ticker] = (q.price, i.asset_class)
                symbols[i.ticker] = i.id
                plan.meta[i.id] = InstMeta(asset_class=i.asset_class, cal_mic="CRYPTO", currency=i.currency,
                                           delay_minutes=0)
        plan.conns.append(ConnPlan(key="demo", adapter=None, symbols=symbols, demo_prices=prices))
        return plan
    pref = str(st.get("stream_provider") or "auto").lower()
    if pref == "aus":
        return Plan(kind="aus", note="Live-Stream in den Einstellungen abgeschaltet")
    td_key = get_secret("TWELVEDATA_API_KEY") if pref in ("auto", "twelvedata") else None
    ms_key = get_secret("POLYGON_API_KEY") if pref in ("auto", "massive") else None
    insts = candidates(db, now)
    if td_key:
        ad = TwelveDataStream(td_key)
        plan = Plan(kind="anbieter", provider=ad.provider)
        symbols: dict[str, int] = {}
        for i in insts:
            s = ad.symbol_for(i.ticker, i.asset_class, region_key(i), i.mic)
            if s and s not in symbols:
                symbols[s] = i.id
                plan.meta[i.id] = _meta(i, None)
            if len(symbols) >= min(limit, ad.max_symbols):
                break
        if symbols:
            plan.conns.append(ConnPlan(key="twelvedata", adapter=ad, symbols=symbols))
        else:
            plan.note = "Keine geöffneten Märkte mit abonnierbaren Werten"
        return plan
    if ms_key:
        plan = Plan(kind="anbieter", provider="polygon")
        realtime = bool(st.get("massive_realtime"))
        used = 0
        for cluster in CLUSTERS:
            ad = MassiveStream(ms_key, cluster, realtime=realtime)
            symbols = {}
            for i in insts:
                if used >= limit:
                    break
                s = ad.symbol_for(i.ticker, i.asset_class, region_key(i), i.mic)
                if s and s not in symbols:
                    symbols[s] = i.id
                    plan.meta[i.id] = _meta(i, ad)
                    used += 1
            if symbols:
                plan.conns.append(ConnPlan(key=f"massive:{cluster}", adapter=ad, symbols=symbols))
        if not plan.conns:
            plan.note = "Keine geöffneten Märkte mit abonnierbaren Werten"
        return plan
    return Plan(kind="kein_schluessel",
                note="Kein Schlüssel für einen Stream-Anbieter hinterlegt – Kurse kommen per Abruf-Jobs")


# ---------------------------------------------------------------------- Verbindung
class Connection:
    def __init__(self, svc: StreamService, plan: ConnPlan):
        self.svc = svc
        self.key = plan.key
        self.adapter = plan.adapter
        self.symbols: dict[str, int] = dict(plan.symbols)
        self.subscribed: set[str] = set()
        self.failed: set[str] = set()
        self.connected = False
        self.authenticated = False
        self.ws = None
        self.last_message_at: datetime | None = None
        self.connected_at: datetime | None = None
        self.errors: deque[str] = deque(maxlen=5)
        self.reconnects = 0
        self._secret = getattr(plan.adapter, "api_key", None)

    def status(self) -> dict:
        ad = self.adapter
        return {"key": self.key, "label": ad.label if ad else "Demo-Daten (synthetisch)", "connected": self.connected,
                "symbols": len(self.symbols), "subscribed": len(self.subscribed), "failed": sorted(self.failed)[:20],
                "last_message_at": self.last_message_at.isoformat() + "Z" if self.last_message_at else None,
                "connected_at": self.connected_at.isoformat() + "Z" if self.connected_at else None,
                "reconnects": self.reconnects, "errors": list(self.errors),
                "live_tested": bool(ad.live_tested) if ad else True}

    def _err(self, text: str) -> None:
        msg = sanitize(text, self._secret)[:300]
        self.errors.append(f"{utcnow().isoformat(timespec='seconds')}Z {msg}")
        log.warning("Live-Stream %s: %s", self.key, msg)

    async def run(self) -> None:
        backoff = 1.0
        while True:
            try:
                await self._session()
                backoff = 1.0
            except asyncio.CancelledError:
                raise
            except AuthFailed as exc:
                self._err(f"Anmeldung abgelehnt: {exc}")
                backoff = AUTH_FAIL_BACKOFF
            except Exception as exc:  # noqa: BLE001 – Netzwerkfehler aller Art → neu verbinden
                self._err(f"{type(exc).__name__}: {exc}")
            self.connected = self.authenticated = False
            self.ws = None
            self.subscribed.clear()
            self.reconnects += 1
            await asyncio.sleep(backoff * (1.0 + random.random() * 0.5))  # noqa: S311 – Jitter
            backoff = min(backoff * 2.0, 60.0) if backoff < AUTH_FAIL_BACKOFF else 60.0

    async def _session(self) -> None:
        import websockets

        ad = self.adapter
        url = ad.url()
        local = url.startswith(("ws://127.0.0.1", "ws://localhost"))
        async with websockets.connect(url, additional_headers=ad.headers() or None, open_timeout=15,
                                      ping_interval=20, ping_timeout=20, close_timeout=5, max_size=2 ** 22,
                                      user_agent_header="malinpaulainvestieren-Live", proxy=None if local else True) as ws:
            self.ws = ws
            self.connected = True
            self.connected_at = utcnow()
            self.svc.agg.connected_since = self.svc.agg.connected_since or self.connected_at
            for m in ad.auth_messages():
                await ws.send(json.dumps(m))
            if not ad.needs_auth_ack:
                self.authenticated = True
                await self.sync_subscriptions()
            hb = asyncio.create_task(self._heartbeat()) if ad.heartbeat_seconds else None
            try:
                async for raw in ws:
                    self.last_message_at = utcnow()
                    res = ad.parse(raw)
                    for kind, detail in res.control:
                        if kind == "auth_ok" and not self.authenticated:
                            self.authenticated = True
                            await self.sync_subscriptions()
                        elif kind == "auth_failed":
                            raise AuthFailed(detail)
                        elif kind == "subscribe_failed":
                            self.failed |= {s for s in detail.split(",") if s}
                            self._err(f"Abo abgelehnt: {detail[:120]}")
                        elif kind == "error":
                            self._err(detail)
                    if res.ticks:
                        self.svc.on_ticks(self, res.ticks)
            finally:
                if hb is not None:
                    hb.cancel()

    async def _heartbeat(self) -> None:
        msg = self.adapter.heartbeat_message()
        while self.ws is not None and msg is not None:
            await asyncio.sleep(self.adapter.heartbeat_seconds)
            await self.ws.send(json.dumps(msg))

    async def sync_subscriptions(self) -> None:
        if self.ws is None or not self.authenticated:
            return
        want = set(self.symbols) - self.failed
        add = sorted(want - self.subscribed)
        drop = sorted(self.subscribed - want)
        if drop:
            for m in self.adapter.unsubscribe_messages(drop):
                await self.ws.send(json.dumps(m))
            self.subscribed -= set(drop)
        if add:
            for m in self.adapter.subscribe_messages(add):
                await self.ws.send(json.dumps(m))
            self.subscribed |= set(add)

    def resolve(self, tick: Tick) -> int | None:
        fn = getattr(self.adapter, "resolve", None)
        if fn is not None:
            return fn(tick, self.symbols)
        return self.symbols.get(tick.symbol)


class DemoConnection(Connection):
    """Synthetische Ticks je Sekunde (nur Demo-Modus)."""

    def __init__(self, svc: StreamService, plan: ConnPlan):
        super().__init__(svc, plan)
        from mi.providers.streaming.demo import DemoTicker

        self.ticker = DemoTicker()
        self.prices = dict(plan.demo_prices)

    async def run(self) -> None:
        self.connected = self.authenticated = True
        self.connected_at = utcnow()
        self.svc.agg.connected_since = self.svc.agg.connected_since or self.connected_at
        self.subscribed = set(self.symbols)
        while True:
            now = utcnow()
            ticks = self.ticker.step(self.prices, now)
            self.last_message_at = now
            self.svc.on_ticks(self, ticks)
            await asyncio.sleep(1.0)


# ---------------------------------------------------------------------- Dienst
class StreamService:
    def __init__(self, *, flush_seconds: float = FLUSH_SECONDS, plan_builder=build_plan):
        self.holder = f"{socket.gethostname()}:{os.getpid()}:{secrets.token_hex(3)}"
        self.flush_seconds = flush_seconds
        self.plan_builder = plan_builder
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self._loop: asyncio.AbstractEventLoop | None = None
        self._main_task: asyncio.Task | None = None
        self.agg = LiveAggregator("none")
        self.conns: dict[str, Connection] = {}
        self.plan: Plan | None = None
        self.leader = False
        self.stats: Counter = Counter()
        self.tick_times: deque[float] = deque(maxlen=20000)
        self.started_at = utcnow()

    # ------------------------------------------------------------ Thread-Steuerung
    def start(self) -> threading.Thread:
        self._thread = threading.Thread(target=self._thread_main, name="live-stream", daemon=True)
        self._thread.start()
        return self._thread

    def _thread_main(self) -> None:
        try:
            asyncio.run(self._main_wrapper())
        except Exception:  # pragma: no cover
            log.exception("Live-Stream-Dienst beendet mit Fehler")

    async def _main_wrapper(self) -> None:
        self._loop = asyncio.get_running_loop()
        self._main_task = asyncio.current_task()
        try:
            await self.main()
        except asyncio.CancelledError:
            pass
        finally:
            await asyncio.to_thread(self._release)

    def shutdown(self, timeout: float = 10.0) -> None:
        self._stop.set()
        if self._loop is not None and self._main_task is not None:
            with contextlib.suppress(RuntimeError):
                self._loop.call_soon_threadsafe(self._main_task.cancel)
        if self._thread is not None:
            self._thread.join(timeout)

    async def _sleep(self, seconds: float) -> None:
        end = time.monotonic() + seconds
        while not self._stop.is_set() and time.monotonic() < end:
            await asyncio.sleep(min(0.5, end - time.monotonic()))

    # ------------------------------------------------------------ Lease (genau ein aktiver Dienst)
    def _lease(self) -> bool:
        now = utcnow()
        try:
            with session_scope() as db:
                row = db.get(AppSetting, LEASE_KEY, with_for_update=True)
                val = row.value if row is not None and isinstance(row.value, dict) else {}
                if val.get("holder") not in (None, self.holder):
                    try:
                        exp = datetime.fromisoformat(str(val.get("expires", "")).rstrip("Z"))
                    except ValueError:
                        exp = None
                    if exp is not None and exp > now:
                        return False
                v = {"holder": self.holder, "host": socket.gethostname(),
                     "expires": (now + timedelta(seconds=LEASE_SECONDS)).isoformat() + "Z"}
                if row is None:
                    db.add(AppSetting(key=LEASE_KEY, value=v))
                else:
                    row.value = v
            return True
        except SQLAlchemyError:
            log.debug("Lease nicht erhalten", exc_info=True)
            return False

    def _release(self) -> None:
        with contextlib.suppress(Exception), session_scope() as db:
            row = db.get(AppSetting, LEASE_KEY)
            if row is not None and isinstance(row.value, dict) and row.value.get("holder") == self.holder:
                row.value = {**row.value, "expires": utcnow().isoformat() + "Z", "released": True}
        self._write_status(stopped=True)

    # ------------------------------------------------------------ Hauptschleife
    async def main(self) -> None:
        while not self._stop.is_set():
            self.leader = await asyncio.to_thread(self._lease)
            if not self.leader:
                await self._sleep(RENEW_SECONDS)
                continue
            plan = await asyncio.to_thread(self._build_plan)
            self.plan = plan
            if not plan.conns:
                await asyncio.to_thread(self._write_status)
                await self._sleep(IDLE_SECONDS)
                continue
            await self._run_plan(plan)

    def _build_plan(self) -> Plan:
        with session_scope() as db:
            return self.plan_builder(db, utcnow())

    async def _run_plan(self, plan: Plan) -> None:
        agg = LiveAggregator(plan.provider or "none", license=plan.license,
                             bar_write_seconds=float(self._setting("stream_bar_write_seconds", 10)))
        agg.meta = dict(plan.meta)
        self.agg = agg
        self.conns = {}
        tasks = []
        for cp in plan.conns:
            conn = DemoConnection(self, cp) if cp.adapter is None else Connection(self, cp)
            self.conns[cp.key] = conn
            tasks.append(asyncio.create_task(conn.run(), name=f"live:{cp.key}"))
        log.info("Live-Stream aktiv: %s (%d Verbindungen, %d Instrumente)", plan.provider, len(plan.conns),
                 len(plan.meta))
        flusher = asyncio.create_task(self._flusher(), name="live:flush")
        try:
            last_renew = last_plan = last_alert = time.monotonic()
            while not self._stop.is_set():
                await asyncio.sleep(0.5)
                mono = time.monotonic()
                if mono - last_renew >= RENEW_SECONDS:
                    last_renew = mono
                    if not await asyncio.to_thread(self._lease):
                        log.warning("Live-Stream: Lease verloren – andere Instanz übernimmt")
                        return
                    await asyncio.to_thread(self._write_status)
                if mono - last_alert >= ALERT_SECONDS:
                    last_alert = mono
                    await asyncio.to_thread(self._enqueue_alerts)
                if mono - last_plan >= REPLAN_SECONDS:
                    last_plan = mono
                    new = await asyncio.to_thread(self._build_plan)
                    if new.signature() != plan.signature():
                        log.info("Live-Stream: Anbieter/Verbindungen geändert – starte neu")
                        return
                    await self._apply_symbols(new)
        finally:
            for t in [*tasks, flusher]:
                t.cancel()
            for t in [*tasks, flusher]:
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await t
            await asyncio.to_thread(self._flush_once)

    async def _apply_symbols(self, new: Plan) -> None:
        self.agg.meta.update(new.meta)
        for cp in new.conns:
            conn = self.conns.get(cp.key)
            if conn is None:
                continue
            conn.symbols = dict(cp.symbols)
            if isinstance(conn, DemoConnection):
                for sym, val in cp.demo_prices.items():
                    conn.prices.setdefault(sym, val)
                conn.prices = {k: v for k, v in conn.prices.items() if k in conn.symbols}
                continue
            try:
                await conn.sync_subscriptions()
            except Exception as exc:  # noqa: BLE001
                conn._err(f"Abo-Abgleich: {type(exc).__name__}")

    async def _flusher(self) -> None:
        loop = asyncio.get_running_loop()
        nxt = loop.time()
        while True:
            nxt += self.flush_seconds
            await asyncio.to_thread(self._flush_once)
            await asyncio.sleep(max(0.0, nxt - loop.time()))
            if loop.time() - nxt > 5 * self.flush_seconds:
                nxt = loop.time()  # Rückstand nicht nachholen

    def _flush_once(self) -> dict:
        if not self.agg.pending and not self.agg.bars:
            return {}
        try:
            with session_scope() as db:
                res = self.agg.flush(db, utcnow())
            self.stats.update({f"flush_{k}": v for k, v in res.items()})
            return res
        except Exception:  # noqa: BLE001
            log.exception("Live-Stream: Speichern fehlgeschlagen")
            self.stats["flush_fehler"] += 1
            return {}

    def on_ticks(self, conn: Connection, ticks: list[Tick]) -> None:
        now = utcnow()
        mono = time.monotonic()
        for t in ticks:
            iid = conn.resolve(t)
            if iid is None:
                self.stats["unbekanntes_symbol"] += 1
                continue
            if self.agg.add(iid, t, now):
                self.tick_times.append(mono)

    def _enqueue_alerts(self) -> None:
        ids = self.agg.take_updated()
        if not ids:
            return
        try:
            from mi.jobs import enqueue

            with session_scope() as db:
                enqueue(db, "alerts.evaluate_instruments", {"instrument_ids": ids[:500]},
                        idem_key=f"alerts.evaluate_instruments:live:{utcnow().strftime('%Y-%m-%dT%H:%M:%S')}")
        except Exception:  # noqa: BLE001 – Alarmprüfung ist nachrangig
            log.debug("Alarmprüfung nicht eingereiht", exc_info=True)

    def _setting(self, key: str, default):
        try:
            from mi.data.settings import cfg

            return cfg().get(key, default)
        except Exception:  # noqa: BLE001
            return default

    # ------------------------------------------------------------ Status (für Admin, ohne Schlüssel)
    def status(self, stopped: bool = False) -> dict:
        mono = time.monotonic()
        per_min = sum(1 for t in self.tick_times if mono - t <= 60)
        plan = self.plan
        return {"holder": self.holder, "leader": self.leader and not stopped, "stopped": stopped,
                "updated_at": utcnow().isoformat() + "Z", "started_at": self.started_at.isoformat() + "Z",
                "kind": plan.kind if plan else None, "provider": plan.provider if plan else None,
                "note": plan.note if plan else "", "ticks_last_minute": per_min,
                "connections": [c.status() for c in self.conns.values()] if plan and plan.conns else [],
                "aggregator": self.agg.snapshot(), "stats": dict(self.stats)}

    def _write_status(self, stopped: bool = False) -> None:
        with contextlib.suppress(Exception), session_scope() as db:
            row = db.get(AppSetting, STATUS_KEY)
            val = self.status(stopped)
            if row is None:
                db.add(AppSetting(key=STATUS_KEY, value=val))
            else:
                row.value = val


def load_status(db) -> dict:
    row = db.get(AppSetting, STATUS_KEY)
    return row.value if row is not None and isinstance(row.value, dict) else {}
