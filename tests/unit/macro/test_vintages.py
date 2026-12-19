"""Vintages: Revisionen überschreiben nie frühere Stände (F-MACRO)."""
from __future__ import annotations

import json
from datetime import date, datetime
from pathlib import Path

from mi.macro import catalog, ingest
from mi.macro import read as mread
from mi.models import Event, MacroObservation
from sqlalchemy import func, select

FIX = Path(__file__).resolve().parents[2] / "fixtures" / "macro"


def _load(name: str):
    return json.loads((FIX / name).read_text())


def test_parse_ref_date_variants():
    assert ingest.parse_ref_date("2025-11") == date(2025, 11, 1)
    assert ingest.parse_ref_date("2025-Q4") == date(2025, 10, 1)
    assert ingest.parse_ref_date("2025-11-03") == date(2025, 11, 3)
    assert ingest.parse_ref_date(None) is None


def test_normalize_skips_missing_values():
    rows = ingest.normalize([{"date": "2026-01-01", "value": "."}, {"TIME_PERIOD": "2026-02", "OBS_VALUE": "2.5"}])
    assert rows == [{"ref_date": date(2026, 2, 1), "value": 2.5, "vintage": None, "released_at": None}]


def test_revision_creates_new_vintage_and_keeps_old(db):
    sd = catalog.get("FRED:UNRATE")
    d1 = datetime(2026, 11, 7, 14, 0)
    s1 = ingest.store_observations(db, sd, ingest.normalize(_load("fred_unrate_v1.json")), now=d1)
    assert s1["inserted"] == 4 and s1["revised"] == 0

    # gleicher Tag, gleiche Werte → nichts Neues
    s1b = ingest.store_observations(db, sd, ingest.normalize(_load("fred_unrate_v1.json")), now=d1)
    assert s1b["unchanged"] == 4 and s1b["inserted"] == 0

    d2 = datetime(2026, 12, 5, 14, 0)
    s2 = ingest.store_observations(db, sd, ingest.normalize(_load("fred_unrate_v2.json")), now=d2)
    assert s2["revised"] == 1 and s2["inserted"] == 1

    rows = db.scalars(select(MacroObservation).where(MacroObservation.series_id == "FRED:UNRATE",
                                                     MacroObservation.ref_date == date(2026, 10, 1))
                      .order_by(MacroObservation.vintage)).all()
    assert [(r.vintage, r.value) for r in rows] == [(date(2026, 11, 7), 4.3), (date(2026, 12, 5), 4.4)]

    # Point-in-time: Stand vom 2026-11-20 kennt nur 4.3 und keine Novemberzahl
    old = mread.raw_points(db, "FRED:UNRATE", as_of=date(2026, 11, 20))
    assert old[-1]["ref_date"] == date(2026, 10, 1) and old[-1]["value"] == 4.3
    new = mread.raw_points(db, "FRED:UNRATE")
    assert new[-1]["ref_date"] == date(2026, 11, 1) and new[-2]["value"] == 4.4

    revs = mread.revisions(db, "FRED:UNRATE")
    assert any(r["ref_date"] in ("2026-10-01", date(2026, 10, 1)) for r in revs)

    # Neue Periode bei Folgeabruf → Veröffentlichung im Kalender (erstmals gesehen)
    ev = db.scalar(select(Event).where(Event.uid == "release:FRED:UNRATE:2026-11-01"))
    assert ev is not None and ev.actual == 4.5 and ev.kind == "labor"


def test_same_day_correction_updates_only_todays_vintage(db):
    sd = catalog.get("FRED:UNRATE")
    d1 = datetime(2026, 11, 7, 9, 0)
    ingest.store_observations(db, sd, [{"ref_date": date(2026, 10, 1), "value": 4.3, "vintage": None,
                                        "released_at": None}], now=d1)
    d2 = datetime(2026, 12, 5, 9, 0)
    ingest.store_observations(db, sd, [{"ref_date": date(2026, 10, 1), "value": 4.4, "vintage": None,
                                        "released_at": None}], now=d2)
    st = ingest.store_observations(db, sd, [{"ref_date": date(2026, 10, 1), "value": 4.5, "vintage": None,
                                             "released_at": None}], now=datetime(2026, 12, 5, 18, 0))
    assert st["same_day_updates"] == 1
    vals = dict(db.execute(select(MacroObservation.vintage, MacroObservation.value)
                           .where(MacroObservation.series_id == "FRED:UNRATE")).all())
    assert vals == {date(2026, 11, 7): 4.3, date(2026, 12, 5): 4.5}


def test_provider_vintages_are_insert_only(db):
    sd = catalog.get("FRED:UNRATE")
    obs = [{"ref_date": date(2026, 9, 1), "value": 4.2, "vintage": date(2026, 10, 3), "released_at": None},
           {"ref_date": date(2026, 9, 1), "value": 4.1, "vintage": date(2026, 11, 7), "released_at": None}]
    ingest.store_observations(db, sd, obs, now=datetime(2026, 12, 1))
    # erneute Lieferung mit abweichendem Wert für bekannten Stand ändert nichts
    ingest.store_observations(db, sd, [obs[0] | {"value": 9.9}], now=datetime(2026, 12, 2))
    n = db.scalar(select(func.count()).select_from(MacroObservation).where(MacroObservation.series_id == "FRED:UNRATE"))
    assert n == 2
    assert db.get(MacroObservation, ("FRED:UNRATE", date(2026, 9, 1), date(2026, 10, 3))).value == 4.2


def test_ingest_with_fixture_adapter_and_unavailable_series(db, monkeypatch):
    data = _load("ecb_hicp.json")["rows"]
    monkeypatch.setattr(ingest, "provider_enabled", lambda p: True)
    monkeypatch.setattr(ingest, "adapter", lambda p: (lambda key: data))
    res = ingest.ingest(db, ["ECB:HICP/M.U2.N.000000.4D0.ANR", "NA:PMI_US"])
    by = {r["series_id"]: r for r in res["results"]}
    assert by["ECB:HICP/M.U2.N.000000.4D0.ANR"]["status"] == "ok"
    assert by["NA:PMI_US"]["status"] == "nicht_verfuegbar"
    assert res["new_observations"] == 3


def test_ingest_records_adapter_errors_without_aborting(db, monkeypatch):
    def boom(key):
        raise RuntimeError("Netzwerk")

    monkeypatch.setattr(ingest, "provider_enabled", lambda p: True)
    monkeypatch.setattr(ingest, "adapter", lambda p: boom)
    res = ingest.ingest(db, ["FRED:UNRATE", "FRED:T10Y2Y"])
    assert res["summary"] == {"fehler": 2}
    sm = mread.summary(db, catalog.get("FRED:UNRATE"))
    assert sm["status"] in ("fehler", "keine_daten")
