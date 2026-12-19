"""Lesefunktionen für die Instrument-Endpunkte (nur DB, keine Anbieteraufrufe)."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pandas as pd
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..analytics.technical import timeframes
from ..data import read
from ..data.calendar import market_state
from ..data.licensing import viewer_privileged
from ..models import Bar, CompanyProfile, Instrument, Score, Signal
from ..util import clean

RANGES = ["1D", "1W", "1M", "3M", "6M", "YTD", "1Y", "5Y", "MAX"]
# Zeitraum -> (bevorzugte Auflösungen, Rückblick)
RANGE_PLAN: dict[str, tuple[list[str], timedelta | None]] = {
    "1D": (["5m", "1m", "15m", "1h"], timedelta(days=1)),
    "1W": (["15m", "1h", "5m"], timedelta(days=7)),
    "1M": (["1h", "15m"], timedelta(days=31)),
    "3M": (["1d"], timedelta(days=92)),
    "6M": (["1d"], timedelta(days=183)),
    "YTD": (["1d"], None),
    "1Y": (["1d"], timedelta(days=366)),
    "5Y": (["1w"], timedelta(days=5 * 366)),
    "MAX": (["1w"], None),
}
MAX_POINTS = 5000


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def mic_of(inst: Instrument) -> str | None:
    if inst.asset_class == "crypto":
        return "CRYPTO"
    if inst.asset_class == "fx":
        return "FX"
    return inst.mic


def _latest_scores(db: Session, ids: list[int]) -> dict[int, dict]:
    # Rankings/Scores sind dem Eigentümer vorbehalten (Besucher/Nutzer sehen keine Scores)
    if not ids or not viewer_privileged():
        return {}
    rows = db.execute(select(Score.instrument_id, Score.total, Score.rating, Score.as_of)
                      .where(Score.instrument_id.in_(ids), Score.is_latest.is_(True))).all()
    out: dict[int, dict] = {}
    for iid, total, rating, as_of in rows:
        if iid not in out or (as_of and out[iid]["as_of"] and as_of > out[iid]["as_of"]):
            out[iid] = {"total": total, "rating": rating, "as_of": as_of}
    return out


def list_instruments(db: Session, *, asset_class: str | None = None, membership: str | None = None,
                     sector: str | None = None, q: str | None = None, sort: str = "ticker",
                     offset: int = 0, limit: int = 50) -> tuple[list[dict], int]:
    cond = [Instrument.active.is_(True)]
    if asset_class:
        classes = [a.strip() for a in asset_class.split(",") if a.strip()]
        cond.append(Instrument.asset_class.in_(classes))
    if sector:
        cond.append(Instrument.sector == sector)
    if q:
        like = f"%{q.strip().lower()}%"
        cond.append(or_(func.lower(Instrument.ticker).like(like), func.lower(Instrument.name).like(like),
                        func.lower(func.coalesce(Instrument.isin, "")).like(like)))
    rows = list(db.scalars(select(Instrument).where(*cond).order_by(Instrument.ticker)))
    if membership:
        rows = [r for r in rows if membership in (r.memberships or [])]
    total = len(rows)
    ids_all = [r.id for r in rows]
    quotes_all = read.quotes(db, ids_all) if sort in ("change", "-change", "market_cap") else None
    scores_all = _latest_scores(db, ids_all) if sort in ("score",) else None
    if sort == "name":
        rows.sort(key=lambda r: (r.name or "").lower())
    elif sort in ("change", "-change"):  # "-change": stärkste Gewinner zuerst
        with_val = [r for r in rows if (quotes_all.get(r.id) or {}).get("change_pct") is not None]
        without = [r for r in rows if (quotes_all.get(r.id) or {}).get("change_pct") is None]
        with_val.sort(key=lambda r: quotes_all[r.id]["change_pct"], reverse=sort == "-change")
        rows = with_val + without
    elif sort == "market_cap":
        rows.sort(key=lambda r: (quotes_all.get(r.id) or {}).get("market_cap") or 0, reverse=True)
    elif sort == "score":
        rows.sort(key=lambda r: (scores_all.get(r.id) or {}).get("total") or -1, reverse=True)
    page = rows[offset: offset + limit + 1]
    ids = [r.id for r in page]
    quotes = read.quotes(db, ids)
    scores = _latest_scores(db, ids)
    items = []
    for r in page:
        qv = quotes.get(r.id) or {}
        items.append({
            "id": r.id, "ticker": r.ticker, "name": r.name, "asset_class": r.asset_class, "isin": r.isin,
            "mic": r.mic, "currency": r.currency, "country": r.country, "sector": r.sector, "industry": r.industry,
            "memberships": r.memberships or [], "price": qv.get("price"), "change": qv.get("change"),
            "change_pct": qv.get("change_pct"), "market_cap": qv.get("market_cap"), "volume": qv.get("volume"),
            "freshness": qv.get("freshness"), "score": scores.get(r.id),
        })
    return clean(items), total


def facets(db: Session) -> dict:
    rows = list(db.scalars(select(Instrument).where(Instrument.active.is_(True))))
    mem: dict[str, int] = {}
    sec: dict[str, int] = {}
    cls: dict[str, int] = {}
    for r in rows:
        for m in r.memberships or []:
            mem[m] = mem.get(m, 0) + 1
        if r.sector:
            sec[r.sector] = sec.get(r.sector, 0) + 1
        cls[r.asset_class] = cls.get(r.asset_class, 0) + 1
    return {"memberships": sorted(mem.items(), key=lambda x: -x[1]), "sectors": sorted(sec.items()),
            "asset_classes": sorted(cls.items(), key=lambda x: -x[1])}


def detail(db: Session, inst: Instrument) -> dict:
    qv = read.quotes(db, [inst.id]).get(inst.id) or {}
    venue = read.venue(db, inst.mic) if inst.mic else None
    ms = market_state(mic_of(inst))
    prof = db.get(CompanyProfile, inst.id)
    profile = None
    if prof is not None:
        profile = {"description": prof.description, "website": prof.website, "employees": prof.employees,
                   "ipo_date": prof.ipo_date, "management": prof.management or [], "provider": prof.provider,
                   "received_at": prof.received_at, "data": prof.data or {}}
    avail = {iv: int(n) for iv, n in db.execute(select(Bar.interval, func.count()).where(Bar.instrument_id == inst.id)
                                                 .group_by(Bar.interval)).all()}
    return clean({
        "id": inst.id, "ticker": inst.ticker, "name": inst.name, "asset_class": inst.asset_class, "isin": inst.isin,
        "mic": inst.mic, "currency": inst.currency, "country": inst.country, "region": inst.region,
        "sector": inst.sector, "industry": inst.industry, "memberships": inst.memberships or [],
        "meta": inst.meta or {}, "quote": qv,
        "venue": {"mic": venue.mic, "name": venue.name, "timezone": venue.timezone, "open_time": venue.open_time,
                  "close_time": venue.close_time} if venue is not None else None,
        "market_state": ms.as_dict(), "profile": profile, "bar_intervals": avail,
        "has_fundamentals": inst.asset_class == "stock",
    })


def _ytd_start(now: datetime) -> datetime:
    return datetime(now.year, 1, 1)


def bars_for_range(db: Session, inst: Instrument, rng: str = "1Y", interval: str | None = None,
                   adjusted: bool = True, now: datetime | None = None) -> dict:
    rng = (rng or "1Y").upper()
    if rng not in RANGE_PLAN:
        raise ValueError(f"Zeitraum muss einer von {', '.join(RANGES)} sein")
    now = now or _now()
    prefs, look = RANGE_PLAN[rng]
    if interval:
        prefs = [timeframes.normalize(interval)]
    start = _ytd_start(now) if rng == "YTD" else (now - look if look else None)
    if rng == "MAX" and not interval:
        first = read.bars(db, inst.id, "1d", limit=None, adjusted=False).index
        if len(first) and (now - first[0].to_pydatetime()).days > 20 * 366:
            prefs = ["1mo"]
    mic = mic_of(inst)
    loaded, notes = None, []
    for tf in prefs:
        lstart = start
        if rng == "1D" and tf in timeframes.INTRADAY:
            lstart = now - timedelta(days=6)  # letzte Sitzung finden (Wochenende/Feiertage)
        ld = timeframes.load(db, inst.id, tf, start=lstart, mic=mic, now=now, adjusted=adjusted)
        if not ld.df.empty:
            loaded = ld
            break
    fallback = False
    if loaded is None and not interval and prefs[0] in timeframes.INTRADAY:
        fb_start = now - timedelta(days=14) if rng == "1D" else start
        ld = timeframes.load(db, inst.id, "1d", start=fb_start, mic=mic, now=now, adjusted=adjusted)
        if not ld.df.empty:
            loaded, fallback = ld, True
            notes.append("Keine Intraday-Kerzen vorhanden – Tageskerzen werden angezeigt.")
    if loaded is None:
        locked = read.bars_locked(db, inst.id, "1d") or read.bars_locked(
            db, inst.id, timeframes.DB_INTERVAL.get(prefs[0], "1d"))
        return {"instrument_id": inst.id, "range": rng, "interval": interval or prefs[0], "items": [],
                "adjusted": adjusted, "currency": inst.currency,
                "status": "nicht_lizenziert" if locked else "keine_daten",
                "note": "Nur mit lizenzierter Datenquelle verfügbar" if locked else "Keine Kursdaten vorhanden",
                "freshness": (read.quotes(db, [inst.id]).get(inst.id) or {}).get("freshness")}
    df = loaded.df
    if rng == "1D" and loaded.timeframe in timeframes.INTRADAY:
        keys = _session_dates(df, mic)
        last = keys.iloc[-1]
        df = df[keys == last]
    if loaded.note:
        notes.append(loaded.note)
    if len(df) > MAX_POINTS:
        df = df.iloc[-MAX_POINTS:]
        notes.append(f"Auf die letzten {MAX_POINTS} Kerzen begrenzt.")
    items = []
    for ts, r in df.iterrows():
        t = pd.Timestamp(ts)
        items.append({"time": int(t.tz_localize("UTC").timestamp()), "ts": t.to_pydatetime(),
                      "open": r["open"], "high": r["high"], "low": r["low"], "close": r["close"],
                      "adj_close": r.get("adj_close"), "volume": r.get("volume"), "complete": bool(r["complete"])})
    qv = read.quotes(db, [inst.id]).get(inst.id) or {}
    return clean({"instrument_id": inst.id, "range": rng, "interval": loaded.timeframe,
                  "source_interval": loaded.source_interval, "aggregated": loaded.aggregated, "fallback": fallback,
                  "adjusted": adjusted, "currency": inst.currency, "items": items, "note": " ".join(notes) or None,
                  "freshness": qv.get("freshness"),
                  "intraday": loaded.timeframe in timeframes.INTRADAY})


def _session_dates(df: pd.DataFrame, mic: str | None) -> pd.Series:
    cal = timeframes._calendar_for(mic)
    tzname = str(cal.tz) if cal is not None else "UTC"
    idx = pd.DatetimeIndex(df.index).tz_localize("UTC").tz_convert(tzname)
    return pd.Series(idx.date, index=df.index)


def signals(db: Session, iid: int, timeframe: str | None = None, status: str | None = None,
            offset: int = 0, limit: int = 50) -> tuple[list[dict], int]:
    from ..analytics.technical.signals import KIND_LABELS

    cond = [Signal.instrument_id == iid]
    if timeframe:
        cond.append(Signal.timeframe == timeframes.normalize(timeframe))
    if status:
        cond.append(Signal.status == status)
    total = db.scalar(select(func.count()).select_from(Signal).where(*cond)) or 0
    rows = list(db.scalars(select(Signal).where(*cond).order_by(Signal.bar_ts.desc(), Signal.id.desc())
                           .offset(offset).limit(limit + 1)))
    items = []
    for s in rows:
        base_kind = s.kind.split(":")[0] if not s.kind.startswith("pattern:") else s.kind
        items.append({"id": s.id, "timeframe": s.timeframe, "kind": s.kind,
                      "label": KIND_LABELS.get(s.kind) or KIND_LABELS.get(base_kind) or s.kind,
                      "direction": s.direction, "strength": s.strength, "status": s.status, "bar_ts": s.bar_ts,
                      "detected_at": s.detected_at, "explanation": s.explanation, "details": s.details or {},
                      "lib_version": s.lib_version})
    return clean(items), int(total)
