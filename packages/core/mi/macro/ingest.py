"""Makrodaten laden und mit Datenstand (Vintage) speichern (Kap. 12).

Regeln
* Revisionen überschreiben NIE einen früheren Datenstand: ein geänderter Wert für eine
  Bezugsperiode erzeugt eine neue Zeile mit neuem `vintage`.
* Liefert der Anbieter Datenstände (ALFRED `realtime_start`), werden diese übernommen.
  Sonst gilt `vintage` = Datum der Erstsichtung durch dieses System.
* Ändert sich ein Wert mehrfach am selben Tag, wird die Zeile dieses Tages-Datenstands
  aktualisiert (ein Vintage beschreibt den Stand eines Tages); frühere Tage bleiben unberührt.
* Fehlende Werte (z. B. "." in FRED-CSV) werden übersprungen – niemals als 0 gespeichert.
* Neue Bezugsperioden erzeugen einen Veröffentlichungseintrag im Kalender (events).

Adapter (F-DATA, defensiv importiert): `mi.providers.<fred|ecb|bundesbank>.series(key)`
liefert eine Liste von Dicts (ref_date/date, value, optional vintage, released_at) oder ein DataFrame.
"""
from __future__ import annotations

import importlib
import logging
import re
from collections.abc import Iterable
from datetime import date, datetime, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Event, MacroObservation, MacroSeries, utcnow
from ..util import num
from . import catalog
from .catalog import SeriesDef

log = logging.getLogger(__name__)

PROVIDER_MODULES = {"fred": "mi.providers.fred", "ecb": "mi.providers.ecb", "bundesbank": "mi.providers.bundesbank"}
REL_TOL = 1e-9

EVENT_KIND_BY_CATEGORY = {"inflation": "inflation", "labor": "labor", "rates": "central_bank"}


class AdapterMissing(Exception):
    pass


# --------------------------------------------------------------------------- Normalisierung
_Q = re.compile(r"^(\d{4})-?Q([1-4])$")
_M = re.compile(r"^(\d{4})-(\d{2})$")
_Y = re.compile(r"^(\d{4})$")


def parse_ref_date(v: Any) -> date | None:
    """Bezugsperiode → erster Tag der Periode ("2025-11" → 2025-11-01, "2025-Q4" → 2025-10-01)."""
    if v is None:
        return None
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    if hasattr(v, "to_pydatetime"):
        return v.to_pydatetime().date()
    s = str(v).strip()
    if not s:
        return None
    m = _Q.match(s)
    if m:
        return date(int(m.group(1)), (int(m.group(2)) - 1) * 3 + 1, 1)
    m = _M.match(s)
    if m:
        return date(int(m.group(1)), int(m.group(2)), 1)
    m = _Y.match(s)
    if m:
        return date(int(m.group(1)), 1, 1)
    try:
        return datetime.fromisoformat(s[:19]).date()
    except ValueError:
        return None


def _parse_dt(v: Any) -> datetime | None:
    if v is None or v == "":
        return None
    if isinstance(v, datetime):
        return v if v.tzinfo is None else v.astimezone(timezone.utc).replace(tzinfo=None)
    if isinstance(v, date):
        return datetime(v.year, v.month, v.day)
    try:
        d = datetime.fromisoformat(str(v).replace("Z", "+00:00"))
        if d.tzinfo is not None:
            d = d.astimezone(timezone.utc).replace(tzinfo=None)
        return d
    except ValueError:
        return None


def normalize(raw: Any) -> list[dict]:
    """Beliebige Adapterausgabe → [{ref_date: date, value: float, vintage: date|None, released_at}]"""
    rows: Iterable[Any]
    if raw is None:
        return []
    if hasattr(raw, "to_dict") and hasattr(raw, "columns"):  # DataFrame
        df = raw.reset_index() if "ref_date" not in raw.columns and "date" not in raw.columns else raw
        rows = df.to_dict("records")
    elif isinstance(raw, dict) and "observations" in raw:
        rows = raw["observations"]
    else:
        rows = raw
    out = []
    for r in rows:
        if not isinstance(r, dict):
            continue
        ref = parse_ref_date(r.get("ref_date", r.get("date", r.get("period", r.get("TIME_PERIOD")))))
        val = num(r.get("value", r.get("OBS_VALUE")))
        if ref is None or val is None:
            continue
        vint = r.get("vintage", r.get("realtime_start"))
        vint_d = parse_ref_date(vint) if vint not in (None, "") else None
        out.append({"ref_date": ref, "value": val, "vintage": vint_d, "released_at": _parse_dt(r.get("released_at"))})
    out.sort(key=lambda x: (x["ref_date"], x["vintage"] or date.min))
    return out


# --------------------------------------------------------------------------- Adapter
def adapter(provider: str):
    mod_name = PROVIDER_MODULES.get(provider)
    if not mod_name:
        raise AdapterMissing(f"Kein Adapter für Anbieter {provider!r}")
    try:
        mod = importlib.import_module(mod_name)
    except ModuleNotFoundError as exc:
        raise AdapterMissing(f"Adapter {mod_name} nicht vorhanden") from exc
    fn = getattr(mod, "series", None)
    if fn is None:
        raise AdapterMissing(f"Adapter {mod_name} bietet keine Funktion series()")
    return fn


def provider_enabled(provider: str) -> bool:
    try:
        from .. import settings_store

        return settings_store.provider_enabled(provider)
    except Exception:  # pragma: no cover
        return True


# --------------------------------------------------------------------------- Speichern
def ensure_series(db: Session, sd: SeriesDef) -> MacroSeries:
    row = db.get(MacroSeries, sd.series_id)
    if row is None:
        row = MacroSeries(series_id=sd.series_id, name=sd.name, unit=sd.unit, provider=sd.provider,
                          frequency=sd.frequency, region=sd.region, category=sd.category, transform=sd.transform,
                          meta={})
        db.add(row)
        db.flush()
    else:
        row.name, row.unit, row.provider = sd.name, sd.unit, sd.provider
        row.frequency, row.region, row.category, row.transform = sd.frequency, sd.region, sd.category, sd.transform
    return row


def _latest_by_ref(db: Session, series_id: str) -> dict[date, MacroObservation]:
    sub = (select(MacroObservation.ref_date, func.max(MacroObservation.vintage).label("v"))
           .where(MacroObservation.series_id == series_id).group_by(MacroObservation.ref_date).subquery())
    q = select(MacroObservation).join(sub, (MacroObservation.ref_date == sub.c.ref_date)
                                      & (MacroObservation.vintage == sub.c.v)).where(
        MacroObservation.series_id == series_id)
    return {o.ref_date: o for o in db.scalars(q)}


def _differs(a: float, b: float) -> bool:
    return abs(a - b) > REL_TOL * max(1.0, abs(a), abs(b))


def store_observations(db: Session, sd: SeriesDef, obs: list[dict], *, now: datetime | None = None,
                       provider: str | None = None) -> dict:
    """Speichert normalisierte Beobachtungen versionsrichtig. Gibt Zählwerte zurück."""
    now = now or utcnow()
    today = now.date()
    series = ensure_series(db, sd)
    latest = _latest_by_ref(db, sd.series_id)
    stats = {"inserted": 0, "revised": 0, "unchanged": 0, "same_day_updates": 0, "new_periods": []}
    prov = provider or sd.provider
    for o in obs:
        ref, val = o["ref_date"], o["value"]
        if o.get("vintage") is not None:  # Anbieter liefert Datenstände (ALFRED)
            exists = db.get(MacroObservation, (sd.series_id, ref, o["vintage"]))
            if exists is None:
                is_new_period = ref not in latest
                db.add(MacroObservation(series_id=sd.series_id, ref_date=ref, vintage=o["vintage"], value=val,
                                        released_at=o.get("released_at"), received_at=now, provider=prov))
                db.flush()
                stats["inserted"] += 1
                if is_new_period:
                    stats["new_periods"].append(ref)
                latest[ref] = db.get(MacroObservation, (sd.series_id, ref, o["vintage"]))
            else:
                stats["unchanged"] += 1
            continue
        cur = latest.get(ref)
        if cur is None:
            row = MacroObservation(series_id=sd.series_id, ref_date=ref, vintage=today, value=val,
                                   released_at=o.get("released_at"), received_at=now, provider=prov)
            db.add(row)
            latest[ref] = row
            stats["inserted"] += 1
            stats["new_periods"].append(ref)
        elif _differs(cur.value, val):
            if cur.vintage == today:
                cur.value = val
                cur.received_at = now
                stats["same_day_updates"] += 1
            else:
                row = MacroObservation(series_id=sd.series_id, ref_date=ref, vintage=today, value=val,
                                       released_at=o.get("released_at"), received_at=now, provider=prov)
                db.add(row)
                latest[ref] = row
                stats["revised"] += 1
        else:
            stats["unchanged"] += 1
    db.flush()
    meta = dict(series.meta or {})
    meta.update({"last_success_at": now.isoformat() + "Z", "last_error": None,
                 "revisions_total": int(meta.get("revisions_total", 0)) + stats["revised"]})
    series.meta = meta
    series.updated_at = now
    # Neue Perioden: Veröffentlichung im Kalender (nur die jüngste, um Erstladungen nicht zu fluten)
    if stats["new_periods"] and len(latest) > len(stats["new_periods"]):
        _record_release(db, sd, max(stats["new_periods"]), now)
    return stats


def _record_release(db: Session, sd: SeriesDef, ref: date, now: datetime) -> None:
    """Legt einen Kalendereintrag für die neu erschienene Bezugsperiode an (Ist/Vorwert)."""
    from .read import transformed_points

    if sd.category not in ("inflation", "labor", "growth", "rates", "confidence", "debt"):
        return
    pts = transformed_points(db, sd)
    if not pts:
        return
    actual = next((p for p in reversed(pts) if p["ref_date"] == ref), None)
    if actual is None:
        return
    idx = pts.index(actual)
    prev = pts[idx - 1]["value"] if idx > 0 else None
    kind = EVENT_KIND_BY_CATEGORY.get(sd.category, "macro")
    uid = f"release:{sd.series_id}:{ref.isoformat()}"
    if db.scalar(select(Event.id).where(Event.uid == uid)) is not None:
        return
    period = ref.strftime("%m/%Y") if sd.frequency in ("m", "q") else ref.isoformat()
    db.add(Event(
        uid=uid, kind=kind, starts_at=None, date=now.date(), time_known=False, timezone="UTC",
        country=sd.region, title=f"{sd.name} – {period}", consensus=None, actual=actual["value"], previous=prev,
        unit=sd.display_unit or sd.unit, relevance=3 if "headline" in sd.tags else 2,
        relevance_reason="Leitindikator" if "headline" in sd.tags else "Makroindikator",
        provider=sd.provider, received_at=now, late=False,
        data={"series_id": sd.series_id, "ref_date": ref.isoformat(), "first_seen": True,
              "source": "Erstsichtung durch Datenabruf (Veröffentlichungszeit unbekannt)"},
    ))
    db.flush()


def ingest_series(db: Session, sd: SeriesDef, *, now: datetime | None = None) -> dict:
    now = now or utcnow()
    if not sd.available or sd.provider == "none":
        return {"series_id": sd.series_id, "status": "nicht_verfuegbar", "reason": sd.note}
    if not provider_enabled(sd.provider):
        return {"series_id": sd.series_id, "status": "deaktiviert"}
    try:
        fn = adapter(sd.provider)
    except AdapterMissing as exc:
        return {"series_id": sd.series_id, "status": "adapter_fehlt", "reason": str(exc)}
    try:
        raw = fn(sd.key)
    except Exception as exc:  # ProviderError, Netzwerk, Formatfehler
        series = ensure_series(db, sd)
        meta = dict(series.meta or {})
        meta.update({"last_error": str(exc)[:300], "last_attempt_at": now.isoformat() + "Z"})
        series.meta = meta
        log.warning("Makroserie %s: %s", sd.series_id, exc.__class__.__name__)
        return {"series_id": sd.series_id, "status": "fehler", "reason": str(exc)[:200]}
    obs = normalize(raw)
    stats = store_observations(db, sd, obs, now=now)
    stats["new_periods"] = [d.isoformat() for d in stats["new_periods"][-5:]]
    return {"series_id": sd.series_id, "status": "ok", "fetched": len(obs), **stats}


def ingest(db: Session, series_ids: list[str] | None = None, *, heartbeat=None) -> dict:
    results = []
    for sd in catalog.all_series():
        if series_ids and sd.series_id not in series_ids:
            continue
        try:
            with db.begin_nested():
                results.append(ingest_series(db, sd))
        except Exception as exc:  # noqa: BLE001 – eine fehlerhafte Serie stoppt nicht den Lauf
            log.warning("Makroserie %s nicht gespeichert: %s", sd.series_id, exc.__class__.__name__)
            results.append({"series_id": sd.series_id, "status": "fehler", "reason": str(exc)[:200]})
        if heartbeat:
            heartbeat()
    summary: dict[str, int] = {}
    for r in results:
        summary[r["status"]] = summary.get(r["status"], 0) + 1
    new_obs = sum(int(r.get("inserted") or 0) + int(r.get("revised") or 0) for r in results)
    return {"summary": summary, "new_observations": new_obs, "results": results}


def pending(db: Session) -> list[str]:
    """Serien, die noch nie erfolgreich abgerufen wurden oder deren letzter Abruf scheiterte
    (z. B. neu im Katalog nach einem Update oder vorübergehend gesperrt)."""
    out = []
    for sd in catalog.all_series():
        if not sd.available or sd.provider == "none" or not provider_enabled(sd.provider):
            continue
        row = db.get(MacroSeries, sd.series_id)
        meta = (row.meta or {}) if row is not None else {}
        if row is None or not meta.get("last_success_at") or meta.get("last_error"):
            out.append(sd.series_id)
    return out


def ingest_pending(db: Session, *, limit: int = 15, heartbeat=None) -> dict:
    """Holt fehlende/gescheiterte Serien nach (höchstens `limit` je Lauf)."""
    ids = pending(db)[:max(1, limit)]
    if not ids:
        return {"summary": {}, "new_observations": 0, "results": [], "pending": 0}
    res = ingest(db, ids, heartbeat=heartbeat)
    res["pending"] = len(ids)
    return res
