"""Live-Ticks → Kurs, 1-Minuten-Kerze und Stream-Ereignis (Sekundentakt).

`LiveAggregator` sammelt Ticks eines Anbieter-Streams und schreibt je Instrument höchstens einmal
pro Flush (Standard: jede Sekunde) – damit gibt es höchstens ein Kurs-Ereignis je Instrument und
Sekunde, egal wie viele Ticks der Anbieter liefert.

Zusammenführung mit dem gespeicherten Kurs (store.upsert_quote überschreibt Tagesfelder):
* gleiche Sitzung: Referenzschluss und Eröffnung bleiben, Tageshoch/-tief = Max/Min aus bekanntem
  Stand und Ticks, Volumen aus dem Tagesvolumen des Anbieters (sonst unverändert).
* neue Sitzung: Referenz = letzter Kurs der Vorsitzung (falls dieser zum Sitzungsende gehört), sonst
  Tageskerze (store). Eröffnung/Spanne aus den Intraday-Kerzen der Sitzung; fehlen diese und die
  Sitzung läuft schon länger, bleibt die Spanne leer (`tagesspanne_unvollstaendig`) statt erfunden.
* Geld/Brief nur aus dem Tick (sonst leer, nie veraltet weitergereicht).
* Ticks außerhalb der regulären Handelszeit werden verworfen (Status „Schlusskurs“ bleibt korrekt).
* Untereinheiten (GBp, ZAc …) werden vor der Zusammenführung umgerechnet.

Alle Werte stammen vom Anbieter; berechnet werden nur Max/Min/Differenzen bekannter Werte.
"""
from __future__ import annotations

import logging
import threading
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Bar, Instrument, Quote
from ..providers.streaming.base import Tick
from . import store
from .calendar import CALENDAR_ALIASES, market_state
from .normalize import currency_factor

log = logging.getLogger(__name__)

FUTURE_TOLERANCE = timedelta(minutes=2)
SESSION_START_WINDOW = timedelta(minutes=2)
REFILL_SECONDS = 60.0


@dataclass
class InstMeta:
    asset_class: str
    cal_mic: str | None
    currency: str | None
    region: str | None = None
    delay_minutes: int | None = None


@dataclass
class Window:
    """Ticks eines Instruments seit dem letzten Flush."""
    price: float
    event_time: datetime
    first: float
    high: float
    low: float
    size: float | None = None
    day_volume: float | None = None
    open_day: float | None = None
    bid: float | None = None
    ask: float | None = None
    currency: str | None = None
    flags: set = field(default_factory=set)
    ticks: int = 1


@dataclass
class SessionState:
    session: str | None
    ref: float | None = None
    open: float | None = None
    base_high: float | None = None
    base_low: float | None = None
    tick_high: float | None = None
    tick_low: float | None = None
    volume: float | None = None
    partial: bool = False
    checked: datetime | None = None

    def high(self) -> float | None:
        if self.partial:
            return None
        vals = [v for v in (self.base_high, self.tick_high) if v is not None]
        return max(vals) if vals else None

    def low(self) -> float | None:
        if self.partial:
            return None
        vals = [v for v in (self.base_low, self.tick_low) if v is not None]
        return min(vals) if vals else None


@dataclass
class MinuteBar:
    ts: datetime
    open: float
    high: float
    low: float
    close: float
    from_start: bool
    size: float | None = None
    vol_base: float | None = None
    day_volume: float | None = None
    written_at: datetime | None = None
    dirty: bool = True

    def volume(self) -> float | None:
        if self.vol_base is not None and self.day_volume is not None and self.day_volume >= self.vol_base:
            return self.day_volume - self.vol_base
        return self.size


def _apply_factor(tick: Tick, currency: str | None) -> tuple[Tick, str | None, bool]:
    ccy, f = currency_factor(tick.currency or currency)
    if f == 1.0:
        return tick, ccy, False
    def d(v):
        return v / f if v is not None else None
    t = Tick(symbol=tick.symbol, price=tick.price / f, event_time=tick.event_time, exchange=tick.exchange,
             currency=ccy, high=d(tick.high), low=d(tick.low), first=d(tick.first), size=tick.size,
             day_volume=tick.day_volume, open_day=d(tick.open_day), bid=d(tick.bid), ask=d(tick.ask),
             flags=tick.flags)
    return t, ccy, True


class LiveAggregator:
    def __init__(self, provider: str, *, license: str | None = None, bar_write_seconds: float = 10.0):
        self.provider = provider
        self.license = license
        self.bar_write = timedelta(seconds=bar_write_seconds)
        self.meta: dict[int, InstMeta] = {}
        self.pending: dict[int, Window] = {}
        self.sessions: dict[int, SessionState] = {}
        self.bars: dict[int, MinuteBar] = {}
        self.last_day_volume: dict[int, float] = {}
        self.updated_ids: set[int] = set()
        self.connected_since: datetime | None = None
        self.last_tick_at: datetime | None = None
        self.stats: Counter = Counter()
        self._lock = threading.Lock()
        self._open_cache: dict[tuple[str, datetime], tuple[bool, str | None]] = {}

    # ------------------------------------------------------------------ Handelszeiten
    def _market(self, mic: str | None, at: datetime) -> tuple[bool, str | None]:
        """(offen?, Sitzungsdatum) – je Minute zwischengespeichert."""
        if mic is None:
            return False, None
        key = (mic, at.replace(second=0, microsecond=0))
        hit = self._open_cache.get(key)
        if hit is None:
            ms = market_state(mic, key[1])
            hit = (ms.is_open, ms.session_date)
            if len(self._open_cache) > 5000:
                self._open_cache.clear()
            self._open_cache[key] = hit
        return hit

    # ------------------------------------------------------------------ Ticks annehmen (Stream-Thread)
    def add(self, iid: int, tick: Tick, now: datetime) -> bool:
        meta = self.meta.get(iid)
        if meta is None:
            self.stats["unbekanntes_instrument"] += 1
            return False
        if tick.price is None or tick.price <= 0 or tick.event_time is None:
            self.stats["ungueltig"] += 1
            return False
        if tick.event_time > now + FUTURE_TOLERANCE:
            self.stats["zukunft"] += 1
            return False
        is_open, _ = self._market(meta.cal_mic, tick.event_time)
        if not is_open:
            self.stats["ausserhalb_handelszeit"] += 1
            return False
        tick, ccy, converted = _apply_factor(tick, meta.currency)
        hi = max(v for v in (tick.high, tick.price) if v is not None)
        lo = min(v for v in (tick.low, tick.price) if v is not None)
        with self._lock:
            w = self.pending.get(iid)
            if w is None:
                w = Window(price=tick.price, event_time=tick.event_time, first=tick.first or tick.price, high=hi,
                           low=lo, size=tick.size, day_volume=tick.day_volume, open_day=tick.open_day, bid=tick.bid,
                           ask=tick.ask, currency=ccy, flags=set(tick.flags))
                self.pending[iid] = w
            else:
                if tick.event_time >= w.event_time:
                    w.price, w.event_time = tick.price, tick.event_time
                    if tick.bid is not None or tick.ask is not None:
                        w.bid, w.ask = tick.bid, tick.ask
                    if tick.day_volume is not None:
                        w.day_volume = tick.day_volume
                    if tick.open_day is not None:
                        w.open_day = tick.open_day
                else:
                    self.stats["verspaetet_im_fenster"] += 1
                w.high, w.low = max(w.high, hi), min(w.low, lo)
                if tick.size is not None:
                    w.size = (w.size or 0.0) + tick.size
                w.flags |= set(tick.flags)
                w.ticks += 1
            if converted:
                w.flags.add("untereinheit_umgerechnet")
        self.stats["ticks"] += 1
        self.last_tick_at = now
        return True

    # ------------------------------------------------------------------ Schreiben (Flush-Thread)
    def flush(self, db: Session, now: datetime) -> dict:
        with self._lock:
            items, self.pending = self.pending, {}
        out = Counter()
        for iid, w in items.items():
            inst = db.get(Instrument, iid)
            meta = self.meta.get(iid)
            if inst is None or meta is None:
                continue
            try:
                with db.begin_nested():
                    raw = self._merge(db, inst, meta, w, now)
                    res = store.upsert_quote(db, inst, raw, self.provider, now=now, license=self.license,
                                             delay_minutes=meta.delay_minutes)
                    out[res["status"]] += 1
                    if res["status"] == "ok":
                        self.updated_ids.add(iid)
                        row = res["quote"]
                        st = self.sessions.get(iid)
                        if st is not None and row is not None and st.ref is None:
                            st.ref = row.reference_close
                    self._bar(db, inst, w, now, out)
            except Exception:  # noqa: BLE001 – ein fehlerhaftes Instrument stoppt den Takt nicht
                log.exception("Live-Kurs für Instrument %s nicht gespeichert", iid)
                out["fehler"] += 1
        self._finish_old_bars(db, now, out)
        for k, v in out.items():
            self.stats[f"flush_{k}"] += v
        return dict(out)

    def _merge(self, db: Session, inst: Instrument, meta: InstMeta, w: Window, now: datetime) -> dict:
        _, sess = self._market(meta.cal_mic, w.event_time)
        st = self.sessions.get(inst.id)
        if st is None or st.session != sess:
            st = self._init_session(db, inst, meta, sess, w, now)
            self.sessions[inst.id] = st
        elif (st.partial or st.open is None) and (st.checked is None
                                                  or (now - st.checked).total_seconds() >= REFILL_SECONDS):
            self._fill_from_bars(db, inst, meta, st, w, now)
        if w.open_day is not None:
            st.open = w.open_day
        st.tick_high = w.high if st.tick_high is None else max(st.tick_high, w.high)
        st.tick_low = w.low if st.tick_low is None else min(st.tick_low, w.low)
        if w.day_volume is not None:
            st.volume = w.day_volume
        flags = sorted(w.flags | ({"tagesspanne_unvollstaendig"} if st.partial else set()) | {"live"})
        return {"price": w.price, "event_time": w.event_time, "currency": w.currency or meta.currency,
                "reference_close": st.ref, "open": st.open, "day_high": st.high(),
                "day_low": st.low(), "volume": st.volume, "bid": w.bid, "ask": w.ask, "quality_flags": flags}

    def _init_session(self, db: Session, inst: Instrument, meta: InstMeta, sess: str | None, w: Window,
                      now: datetime) -> SessionState:
        st = SessionState(session=sess)
        q = db.get(Quote, inst.id)
        q_sess = self._market_session_of(meta, q.event_time) if q is not None and q.event_time else None
        if q is not None and sess is not None and q_sess == sess:
            st.ref, st.open, st.base_high, st.base_low, st.volume = (q.reference_close, q.open, q.day_high,
                                                                      q.day_low, q.volume)
            st.partial = q.day_high is None or q.day_low is None
        else:
            st.ref = self._previous_close(db, inst, meta, q, sess, w)
            st.partial = True
        if st.partial or st.open is None:
            self._fill_from_bars(db, inst, meta, st, w, now)
        return st

    def _previous_close(self, db: Session, inst: Instrument, meta: InstMeta, q: Quote | None, sess: str | None,
                        w: Window) -> float | None:
        """Referenz für eine neue Sitzung: Tageskerze der Vorsitzung, sonst letzter Kurs zum Sitzungsende.

        None → store.upsert_quote nimmt die letzte gespeicherte Tageskerze.
        """
        ms = market_state(meta.cal_mic, w.event_time) if meta.cal_mic else None
        last_close = ms.last_close_utc if ms is not None else None
        if last_close is None:
            return None
        before = datetime.fromisoformat(sess) if sess else w.event_time
        bar = db.scalar(select(Bar).where(Bar.instrument_id == inst.id, Bar.interval == "1d", Bar.ts < before)
                        .order_by(Bar.ts.desc()).limit(1))
        if bar is not None and bar.close and bar.ts.date() == last_close.date():
            return bar.close  # Tageskerze der Vorsitzung
        opened = self._session_open(meta, sess)
        if (q is not None and q.price and q.event_time is not None
                and last_close - timedelta(minutes=30) <= q.event_time <= (opened or w.event_time)):
            return q.price  # letzter Kurs der Vorsitzung (zum Sitzungsende)
        return None

    def _market_session_of(self, meta: InstMeta, at: datetime) -> str | None:
        if meta.cal_mic is None:
            return None
        ms = market_state(meta.cal_mic, at)
        return ms.session_date if ms.is_open else None

    def _session_open(self, meta: InstMeta, sess: str | None) -> datetime | None:
        if sess is None:
            return None
        if meta.cal_mic in ("CRYPTO", "FX") or meta.cal_mic not in CALENDAR_ALIASES:
            return datetime.fromisoformat(sess)  # Tagesbeginn UTC
        from .watchdog import _session_open

        return _session_open(meta.cal_mic, sess)

    def _fill_from_bars(self, db: Session, inst: Instrument, meta: InstMeta, st: SessionState, w: Window,
                        now: datetime) -> None:
        st.checked = now
        opened = self._session_open(meta, st.session)
        if opened is None:
            return
        rows = list(db.execute(select(Bar.ts, Bar.open, Bar.high, Bar.low).where(
            Bar.instrument_id == inst.id, Bar.interval.in_(("1m", "5m")), Bar.ts >= opened,
            Bar.ts <= w.event_time).order_by(Bar.ts)))
        if rows and rows[0].ts - opened <= timedelta(minutes=5):  # Kerzen ab Sitzungsbeginn vorhanden
            if st.open is None:
                st.open = rows[0].open
            highs = [r.high for r in rows if r.high is not None] + (
                [st.base_high] if st.base_high is not None else [])
            lows = [r.low for r in rows if r.low is not None] + ([st.base_low] if st.base_low is not None else [])
            st.base_high = max(highs) if highs else None
            st.base_low = min(lows) if lows else None
            st.partial = False
        elif w.event_time - opened <= SESSION_START_WINDOW and self.connected_since is not None \
                and self.connected_since <= opened + timedelta(seconds=5):
            if st.open is None:
                st.open = w.first  # Sitzungsbeginn selbst miterlebt
            st.partial = False

    # ------------------------------------------------------------------ 1-Minuten-Kerzen
    def _bar(self, db: Session, inst: Instrument, w: Window, now: datetime, out: Counter) -> None:
        iid = inst.id
        bucket = w.event_time.replace(second=0, microsecond=0)
        mb = self.bars.get(iid)
        if mb is not None and bucket < mb.ts:
            return
        if mb is not None and bucket > mb.ts:
            self._write_bar(db, inst, mb, mb.from_start, now, out)
            mb = None
        if mb is None:
            mb = MinuteBar(ts=bucket, open=w.first, high=w.high, low=w.low, close=w.price,
                           from_start=self.connected_since is not None and self.connected_since <= bucket,
                           size=w.size, vol_base=self.last_day_volume.get(iid))
            self.bars[iid] = mb
        else:
            mb.high, mb.low, mb.close = max(mb.high, w.high), min(mb.low, w.low), w.price
            if w.size is not None:
                mb.size = (mb.size or 0.0) + w.size
            mb.dirty = True
        if w.day_volume is not None:
            mb.day_volume = w.day_volume
            self.last_day_volume[iid] = w.day_volume
        if mb.written_at is None or now - mb.written_at >= self.bar_write:
            self._write_bar(db, inst, mb, False, now, out)

    def _write_bar(self, db: Session, inst: Instrument, mb: MinuteBar, complete: bool, now: datetime,
                   out: Counter) -> None:
        if not mb.dirty and not complete:
            return
        raw = {"ts": mb.ts, "open": mb.open, "high": mb.high, "low": mb.low, "close": mb.close,
               "volume": mb.volume(), "complete": complete}
        res = store.upsert_bars(db, inst, [raw], "1m", self.provider, license=self.license, now=now,
                                extra_flags=("aus_ticks",), recompute=False)
        out["kerzen"] += res.get("inserted", 0) + res.get("updated", 0)
        mb.written_at, mb.dirty = now, False

    def _finish_old_bars(self, db: Session, now: datetime, out: Counter) -> None:
        """Kerzen, deren Minute vorbei ist (ohne weiteren Tick), abschließen."""
        current = now.replace(second=0, microsecond=0)
        for iid, mb in list(self.bars.items()):
            if mb.ts < current - timedelta(minutes=1) or (mb.ts < current and now.second >= 5):
                inst = db.get(Instrument, iid)
                if inst is not None:
                    try:
                        with db.begin_nested():
                            self._write_bar(db, inst, mb, mb.from_start, now, out)
                    except Exception:  # noqa: BLE001
                        log.exception("1-Minuten-Kerze für Instrument %s nicht gespeichert", iid)
                del self.bars[iid]

    def take_updated(self) -> list[int]:
        ids, self.updated_ids = sorted(self.updated_ids), set()
        return ids

    def snapshot(self) -> dict:
        return {"provider": self.provider, "instruments": len(self.meta), "pending": len(self.pending),
                "last_tick_at": self.last_tick_at.isoformat() + "Z" if self.last_tick_at else None,
                "stats": dict(self.stats)}
