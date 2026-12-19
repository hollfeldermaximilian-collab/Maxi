"""Jobs des Instrument-Bereichs (Kap. 06/07/17).

* instruments.signals_intraday – alle 5 min (Intervall "technical", 1–5 min einstellbar) in Handelszeiten:
                                 Signale 5m/15m/1h für Instrumente mit aktuellen Intraday-Kerzen
* instruments.signals_daily    – Mo–Fr 18:15 und 23:15 Europe/Berlin (nach Xetra- bzw. US-Schluss): 1d/1w
* instruments.analyze          – ereignisbasiert, payload {"instrument_id": id} (z. B. nach Kursimport)
* instruments.fundamentals     – täglich 06:40: Fundamental-Snapshots (Cache für Peer-Vergleiche)
Alle Jobs sind idempotent (Upsert nach instrument/timeframe/kind/bar_ts).
"""
from __future__ import annotations

from datetime import timedelta

from sqlalchemy import distinct, select

from ..analytics import technical
from ..jobs import Cron, Every, JobContext, OnEvent, job
from ..models import Bar, Instrument, utcnow

INTRADAY_TFS = ["5m", "15m", "1h"]
DAILY_TFS = ["1d", "1w"]


def _active_ids(db, asset_classes: tuple[str, ...] | None = None) -> list[int]:
    q = select(Instrument.id).where(Instrument.active.is_(True))
    if asset_classes:
        q = q.where(Instrument.asset_class.in_(asset_classes))
    return list(db.scalars(q.order_by(Instrument.id)))


def _intraday_ids(db, since_minutes: int = 180) -> list[int]:
    since = utcnow() - timedelta(minutes=since_minutes)
    q = select(distinct(Bar.instrument_id)).where(Bar.interval.in_(["1m", "5m", "15m", "1h"]), Bar.ts >= since)
    return sorted(db.scalars(q))


def _run(ctx: JobContext, ids: list[int], tfs: list[str]) -> dict:
    done, errors, signals = 0, {}, 0
    for iid in ids:
        try:
            with ctx.db.begin_nested():
                res = technical.run_for_instrument(ctx.db, iid, tfs)
            signals += sum(v for v in res.values() if isinstance(v, int))
            done += 1
        except Exception as exc:  # noqa: BLE001 – ein Instrument darf den Lauf nicht abbrechen
            errors[iid] = str(exc)[:200]
        ctx.heartbeat()
    if errors:
        ctx.log("Technik-Lauf mit Fehlern", failed=len(errors))
    return {"instruments": done, "signal_upserts": signals, "errors": dict(list(errors.items())[:20])}


@job("instruments.signals_intraday", queue="analysis", schedule=Every(seconds=300, setting="technical"),
     timeout=600, market_hours="any", description="Technische Signale 5m/15m/1h in Handelszeiten")
def signals_intraday(ctx: JobContext, payload: dict) -> dict:
    ids = payload.get("instrument_ids") or _intraday_ids(ctx.db)
    return _run(ctx, ids, INTRADAY_TFS)


@job("instruments.signals_daily", queue="analysis", schedule=Cron("15 18,23 * * 1-5", tz="Europe/Berlin"),
     timeout=3600, description="Technische Signale 1d/1w nach Handelsschluss")
def signals_daily(ctx: JobContext, payload: dict) -> dict:
    ids = payload.get("instrument_ids") or _active_ids(ctx.db)
    return _run(ctx, ids, DAILY_TFS)


@job("instruments.analyze", queue="analysis", schedule=OnEvent("Technik eines Instruments neu berechnen"),
     timeout=300, description="Signale und Snapshot eines Instruments (alle Zeiteinheiten mit Daten)")
def analyze(ctx: JobContext, payload: dict) -> dict:
    iid = int(payload["instrument_id"])
    tfs = payload.get("timeframes") or (DAILY_TFS + (INTRADAY_TFS if iid in _intraday_ids(ctx.db) else []))
    return _run(ctx, [iid], tfs)


@job("instruments.fundamentals", queue="analysis", schedule=Cron("40 6 * * *", tz="Europe/Berlin"), timeout=3600,
     description="Fundamental-Snapshots aktualisieren (Cache für Peer-Vergleich)")
def fundamentals(ctx: JobContext, payload: dict) -> dict:
    from ..analytics.fundamental import snapshot
    from ..models_instrument import FundamentalSnapshot

    ids = payload.get("instrument_ids") or _active_ids(ctx.db, ("stock",))
    n, skipped = 0, 0
    for iid in ids:
        try:
            with ctx.db.begin_nested():
                snap = snapshot(ctx.db, iid)
                if not snap.get("available"):
                    skipped += 1
                    continue
                row = ctx.db.get(FundamentalSnapshot, iid)
                if row is None:
                    ctx.db.add(FundamentalSnapshot(instrument_id=iid, computed_at=utcnow(), data=snap))
                else:
                    row.computed_at, row.data = utcnow(), snap
                n += 1
        except Exception as exc:  # noqa: BLE001
            ctx.log("Fundamental-Snapshot fehlgeschlagen", instrument_id=iid, error=str(exc)[:200])
        ctx.heartbeat()
    return {"updated": n, "skipped": skipped}
