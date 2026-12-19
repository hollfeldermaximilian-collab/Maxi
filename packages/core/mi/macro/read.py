"""Lesen von Makroserien: aktueller Stand, Point-in-Time (Datenstand), Revisionen, Transformationen."""
from __future__ import annotations

from datetime import date, datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..data import freshness, licensing
from ..models import MacroObservation, MacroSeries, utcnow
from ..util import iso
from . import catalog
from .catalog import FREQ_MAX_AGE_DAYS, PERIODS_PER_YEAR, SeriesDef


def raw_points(db: Session, series_id: str, *, as_of: date | None = None, start: date | None = None) -> list[dict]:
    """Je Bezugsperiode der Wert des jüngsten Datenstands (<= as_of, falls angegeben)."""
    q = select(MacroObservation).where(MacroObservation.series_id == series_id)
    if as_of is not None:
        q = q.where(MacroObservation.vintage <= as_of)
    if start is not None:
        q = q.where(MacroObservation.ref_date >= start)
    best: dict[date, MacroObservation] = {}
    for o in db.scalars(q):
        cur = best.get(o.ref_date)
        if cur is None or o.vintage > cur.vintage:
            best[o.ref_date] = o
    return [{"ref_date": r, "value": o.value, "vintage": o.vintage, "received_at": o.received_at,
             "released_at": o.released_at, "provider": o.provider} for r, o in sorted(best.items())]


def _yoy(points: list[dict], freq: str) -> list[dict]:
    out = []
    if freq in PERIODS_PER_YEAR:
        by_ref = {p["ref_date"]: p for p in points}
        for p in points:
            r = p["ref_date"]
            if freq == "w":
                prev_ref = r - timedelta(weeks=52)
                prev = by_ref.get(prev_ref)
            else:
                months = 12
                y, m = divmod((r.year * 12 + r.month - 1) - months, 12)
                prev = by_ref.get(date(y, m + 1, 1))
            if prev and prev["value"]:
                out.append({**p, "value": (p["value"] / prev["value"] - 1) * 100})
        return out
    # täglich: Wert vor ~1 Jahr (letzter verfügbarer Wert am/vor dem Datum)
    j = 0
    for p in points:
        target = p["ref_date"] - timedelta(days=365)
        while j + 1 < len(points) and points[j + 1]["ref_date"] <= target:
            j += 1
        if points[j]["ref_date"] <= target and points[j]["value"]:
            out.append({**p, "value": (p["value"] / points[j]["value"] - 1) * 100})
    return out


def _diff(points: list[dict]) -> list[dict]:
    return [{**p, "value": p["value"] - points[i - 1]["value"]} for i, p in enumerate(points) if i > 0]


def transformed_points(db: Session, sd: SeriesDef, *, as_of: date | None = None,
                       start: date | None = None) -> list[dict]:
    lookback = None
    if start is not None and sd.transform in ("yoy", "diff"):
        lookback = start - timedelta(days=400)
    pts = raw_points(db, sd.series_id, as_of=as_of, start=lookback or start)
    if sd.transform == "yoy":
        pts = _yoy(pts, sd.frequency)
    elif sd.transform == "diff":
        pts = _diff(pts)
    if start is not None:
        pts = [p for p in pts if p["ref_date"] >= start]
    return pts


def vintage_counts(db: Session, series_id: str) -> dict[date, int]:
    q = (select(MacroObservation.ref_date, func.count()).where(MacroObservation.series_id == series_id)
         .group_by(MacroObservation.ref_date))
    return {r: int(n) for r, n in db.execute(q).all()}


def revisions(db: Session, series_id: str, limit: int = 24) -> list[dict]:
    """Bezugsperioden mit mehr als einem Datenstand – alle Stände, nichts überschrieben."""
    counts = vintage_counts(db, series_id)
    refs = sorted([r for r, n in counts.items() if n > 1], reverse=True)[:limit]
    out = []
    for r in refs:
        rows = list(db.scalars(select(MacroObservation).where(MacroObservation.series_id == series_id,
                                                              MacroObservation.ref_date == r)
                               .order_by(MacroObservation.vintage)))
        out.append({"ref_date": r.isoformat(), "vintages": [
            {"vintage": o.vintage.isoformat(), "value": o.value, "received_at": iso(o.received_at)} for o in rows]})
    return out


def _freshness(sd: SeriesDef, last: dict | None, now: datetime) -> dict:
    if last is None:
        return freshness.assess(event_time=None, provider=None)
    ref_dt = datetime(last["ref_date"].year, last["ref_date"].month, last["ref_date"].day)
    fr = freshness.assess(event_time=ref_dt, received_at=last["received_at"], provider=last["provider"],
                          license="public" if sd.license == "public" else "copyright",
                          max_age=timedelta(days=FREQ_MAX_AGE_DAYS.get(sd.frequency, 75)), now=now)
    if fr["status"] == "schluss":
        fr["label"] = "Aktueller Stand"
    return fr


def viewable(sd: SeriesDef) -> bool:
    """Lizenz-Schranke je Reihe (FRED nur gemeinfreie Reihen, siehe mi.data.licensing)."""
    return licensing.macro_viewable(sd.provider, sd.license)


def _locked_summary(sd: SeriesDef) -> dict:
    return {**sd.as_dict(), "status": licensing.STATUS, "latest": None, "previous": None, "change": None,
            "freshness": licensing.locked_freshness(sd.provider, sd.license), "revisions": 0,
            "attribution": None}


def summary(db: Session, sd: SeriesDef, now: datetime | None = None) -> dict:
    """Kompakte Sicht: jüngster Wert, Vorwert, Bezugsperiode, Erstsichtung/Veröffentlichung, Revisionen."""
    now = now or utcnow()
    base = sd.as_dict()
    base["attribution"] = licensing.attribution(sd.provider)
    if sd.available and not viewable(sd):
        return _locked_summary(sd)
    if not sd.available:
        return {**base, "status": "nicht_verfuegbar", "latest": None, "previous": None, "change": None,
                "freshness": freshness.assess(event_time=None, provider=None), "revisions": 0}
    start = None
    if sd.frequency == "d":
        start = (now - timedelta(days=500)).date()
    pts = transformed_points(db, sd, start=start)
    row = db.get(MacroSeries, sd.series_id)
    meta = (row.meta if row else None) or {}
    if not pts:
        st = "keine_daten"
        if meta.get("last_error"):
            st = "fehler"
        return {**base, "status": st, "latest": None, "previous": None, "change": None,
                "last_error": meta.get("last_error"),
                "freshness": freshness.assess(event_time=None, provider=None), "revisions": 0}
    last = pts[-1]
    prev = pts[-2] if len(pts) > 1 else None
    counts = vintage_counts(db, sd.series_id)
    return {
        **base,
        "status": "ok",
        "latest": {"ref_date": last["ref_date"].isoformat(), "value": last["value"],
                   "vintage": last["vintage"].isoformat(), "first_seen": iso(last["received_at"]),
                   "released_at": iso(last["released_at"])},
        "previous": {"ref_date": prev["ref_date"].isoformat(), "value": prev["value"]} if prev else None,
        "change": (last["value"] - prev["value"]) if prev else None,
        "revisions": sum(1 for n in counts.values() if n > 1),
        "last_revised_latest": counts.get(last["ref_date"], 1) > 1,
        "last_error": meta.get("last_error"),
        "freshness": _freshness(sd, last, now),
    }


def series_detail(db: Session, series_id: str, *, as_of: date | None = None, start: date | None = None) -> dict | None:
    sd = catalog.get(series_id)
    if sd is None:
        return None
    out = summary(db, sd)
    if not sd.available or not viewable(sd):
        out.update({"points": [], "raw_points": [], "revision_history": [], "as_of": None})
        return out
    if start is None:
        start = date.today() - timedelta(days={"d": 730, "w": 1460, "m": 3650, "q": 7300}.get(sd.frequency, 3650))
    pts = transformed_points(db, sd, as_of=as_of, start=start)
    raw = raw_points(db, sd.series_id, as_of=as_of, start=start)
    out.update({
        "as_of": as_of.isoformat() if as_of else None,
        "points": [{"ref_date": p["ref_date"].isoformat(), "value": p["value"], "vintage": p["vintage"].isoformat()}
                   for p in pts],
        "raw_points": [{"ref_date": p["ref_date"].isoformat(), "value": p["value"]} for p in raw]
        if sd.transform != "level" else [],
        "revision_history": revisions(db, sd.series_id),
    })
    return out


def latest_value(db: Session, series_id: str, *, as_of: date | None = None) -> tuple[float, date] | None:
    sd = catalog.get(series_id)
    if sd is None:
        return None
    pts = transformed_points(db, sd, as_of=as_of)
    return (pts[-1]["value"], pts[-1]["ref_date"]) if pts else None


def history(db: Session, series_id: str, *, start: date | None = None) -> list[tuple[date, float]]:
    sd = catalog.get(series_id)
    if sd is None:
        return []
    return [(p["ref_date"], p["value"]) for p in transformed_points(db, sd, start=start)]


def yield_curve(db: Session, region: str, *, at: date | None = None) -> dict:
    """Zinskurve: aktuell sowie vor 1 Monat und 1 Jahr (je letzter Wert am/vor dem Stichtag)."""
    defs = catalog.curve(region)
    today = at or utcnow().date()
    snaps = {"aktuell": today, "vor_1_monat": today - timedelta(days=30), "vor_1_jahr": today - timedelta(days=365)}
    curves: dict[str, list[dict]] = {k: [] for k in snaps}
    as_of_dates: dict[str, str | None] = {k: None for k in snaps}
    locked = 0
    for sd in defs:
        if not viewable(sd):
            locked += 1
            continue
        pts = raw_points(db, sd.series_id, start=today - timedelta(days=400))
        for label, d in snaps.items():
            cand = [p for p in pts if p["ref_date"] <= d]
            if cand:
                p = cand[-1]
                if (d - p["ref_date"]).days > 10:  # zu alt für diesen Stichtag
                    continue
                curves[label].append({"tenor_months": sd.tenor_months, "label": sd.name.split(" ", 2)[-1],
                                      "series_id": sd.series_id, "value": p["value"],
                                      "date": p["ref_date"].isoformat()})
                as_of_dates[label] = max(as_of_dates[label] or "", p["ref_date"].isoformat())
    cur = {c["tenor_months"]: c["value"] for c in curves["aktuell"]}
    spread = None
    if 120 in cur and 24 in cur:
        spread = cur[120] - cur[24]
    return {
        "region": region,
        "label": {"US": "USA (Treasuries)", "EA": "Euroraum (AAA-Staatsanleihen, EZB)"}.get(region, region),
        "curves": curves,
        "as_of": as_of_dates,
        "spread_10y_2y": spread,
        "inverted": spread is not None and spread < 0,
        "status": "ok" if curves["aktuell"] else (licensing.STATUS if locked else "keine_daten"),
    }
