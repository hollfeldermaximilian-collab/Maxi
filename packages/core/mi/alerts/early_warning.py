"""Regelbasiertes Frühwarnsystem (Kap. 13/17).

Prüfungen (nur auf gültigen, aktuellen Daten – veraltete Kurse lösen nie Marktalarme aus):
* Indexeinbruch: Tagesverlust eines Index ≥ Schwelle (doppelte Schwelle -> kritisch)
* Volatilitätsspitze: Volatilitätsindex über Niveau oder sprunghafter Anstieg
* Breiteneinbruch: Anteil fallender Aktien ≥ Schwelle bei ausreichender Anzahl
* Renditesprung: Renditeänderung (asset_class "rate") ≥ Schwelle in Basispunkten
* Portfolio-Positionen: Tagesbewegung einer gehaltenen Position ≥ Schwelle
* Datenveraltung (Kategorie daten): beobachtete Kurse werden veraltet – einmal je Übergang
* Systemereignisse (Kategorie system): endgültig fehlgeschlagene Jobs (Dead Letter), neue Quarantäne-Fälle

Jede Lage wird je Handelstag und Stufe höchstens einmal gemeldet (Zustand in `alert_engine_state`).
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..data import read
from ..models import Instrument, Job, Quarantine, Quote, Transaction, utcnow
from ..models_alerts import AlertEngineState
from ..util import iso
from .config import early_warning_settings
from .engine import VALID_STATUSES, fmt_num, fmt_signed_pct
from .notify import raise_alert

log = logging.getLogger(__name__)

STATE_KEY = "early_warning"


def _load_state(db: Session) -> AlertEngineState:
    row = db.get(AlertEngineState, STATE_KEY)
    if row is None:
        row = AlertEngineState(key=STATE_KEY, value={})
        db.add(row)
        db.flush()
    return row


def _valid(q: dict | None) -> bool:
    from ..config import get_settings

    if not q or q.get("price") is None:
        return False
    status = (q.get("freshness") or {}).get("status")
    allowed = VALID_STATUSES | ({"demo"} if get_settings().DEMO_MODE else set())
    return status in allowed


class _Run:
    def __init__(self, db: Session, now: datetime):
        self.db, self.now = db, now
        self.row = _load_state(db)
        self.state = dict(self.row.value or {})
        self.fired: dict[str, str] = dict(self.state.get("fired") or {})
        self.created: list = []

    def fire_once(self, key: str, **kwargs) -> None:
        if key in self.fired:
            return
        alert = raise_alert(self.db, dedupe_key=f"ew:{key}", cooldown_minutes=24 * 60, **kwargs)
        self.fired[key] = iso(self.now) or ""
        if alert is not None:
            self.created.append(alert)

    def save(self) -> None:
        cutoff = self.now - timedelta(days=3)
        self.fired = {k: v for k, v in self.fired.items()
                      if not v or datetime.fromisoformat(v.rstrip("Z")) >= cutoff}
        self.state["fired"] = self.fired
        self.state["last_run_at"] = iso(self.now)
        self.row.value = dict(self.state)
        self.row.version = (self.row.version or 0) + 1


def _quotes_by_class(db: Session, asset_class: str) -> list[tuple[Instrument, dict]]:
    insts = read.instruments(db, asset_class=asset_class)
    qs = read.quotes(db, [i.id for i in insts])
    return [(i, qs[i.id]) for i in insts if i.id in qs]


def _day(q: dict, now: datetime) -> str:
    return q.get("reference_date") or now.date().isoformat()


def check_indices(run: _Run, cfg: dict) -> None:
    thr = float(cfg["index_drop_pct"])
    for inst, q in _quotes_by_class(run.db, "index"):
        if not _valid(q) or q.get("change_pct") is None:
            continue
        chg = float(q["change_pct"])
        if chg <= -thr:
            level = 2 if chg <= -2 * thr else 1
            run.fire_once(
                f"index_drop:{inst.id}:{_day(q, run.now)}:{level}", category="markt", kind="fw_indexeinbruch",
                priority="kritisch" if level == 2 else "hoch", instrument_id=inst.id,
                title=f"Frühwarnung: {inst.name} {fmt_signed_pct(chg)}",
                message=(f"{inst.name} notiert {fmt_signed_pct(chg)} gegenüber dem Referenzschluss "
                         f"({fmt_num(q.get('reference_close'))}). Schwelle: −{fmt_num(thr, 1)} %."),
                data={"observation": _obs(q), "threshold_pct": thr, "check": "index_drop"})


def check_volatility(run: _Run, cfg: dict) -> None:
    level_thr, jump_thr = float(cfg["volatility_level"]), float(cfg["volatility_jump_pct"])
    for inst, q in _quotes_by_class(run.db, "volatility"):
        if not _valid(q):
            continue
        price, chg = float(q["price"]), q.get("change_pct")
        day = _day(q, run.now)
        if price >= level_thr:
            run.fire_once(f"vol_level:{inst.id}:{day}", category="markt", kind="fw_volatilitaet", priority="hoch",
                          instrument_id=inst.id, title=f"Frühwarnung: {inst.name} bei {fmt_num(price, 1)}",
                          message=f"{inst.name} liegt mit {fmt_num(price, 1)} über dem Warnniveau {fmt_num(level_thr, 0)}.",
                          data={"observation": _obs(q), "check": "volatility_level"})
        if chg is not None and float(chg) >= jump_thr:
            run.fire_once(f"vol_jump:{inst.id}:{day}", category="markt", kind="fw_volatilitaet", priority="hoch",
                          instrument_id=inst.id, title=f"Frühwarnung: {inst.name} {fmt_signed_pct(float(chg))}",
                          message=f"{inst.name} steigt um {fmt_signed_pct(float(chg))} (Schwelle +{fmt_num(jump_thr, 0)} %).",
                          data={"observation": _obs(q), "check": "volatility_jump"})


def check_breadth(run: _Run, cfg: dict) -> None:
    pairs = [(i, q) for i, q in _quotes_by_class(run.db, "stock") if _valid(q) and q.get("change_pct") is not None]
    n = len(pairs)
    if n < int(cfg["breadth_min_count"]):
        return
    down = sum(1 for _, q in pairs if float(q["change_pct"]) < 0)
    share = down / n * 100
    if share >= float(cfg["breadth_decline_pct"]):
        day = max((_day(q, run.now) for _, q in pairs), default=run.now.date().isoformat())
        run.fire_once(f"breadth:{day}", category="markt", kind="fw_marktbreite", priority="hoch",
                      title=f"Frühwarnung: {fmt_num(share, 0)} % der Aktien im Minus",
                      message=(f"Breiteneinbruch: {down} von {n} beobachteten Aktien mit gültigen Kursen notieren "
                               f"im Minus (Schwelle {fmt_num(float(cfg['breadth_decline_pct']), 0)} %)."),
                      data={"observation": {"value": share, "count": n, "declining": down}, "check": "breadth"})


def check_yields(run: _Run, cfg: dict) -> None:
    thr_bp = float(cfg["yield_jump_bp"])
    for inst, q in _quotes_by_class(run.db, "rate"):
        if not _valid(q) or q.get("change") is None:
            continue
        bp = float(q["change"]) * 100.0  # Renditen in Prozentpunkten -> Basispunkte
        if abs(bp) >= thr_bp:
            run.fire_once(f"yield:{inst.id}:{_day(q, run.now)}", category="markt", kind="fw_rendite",
                          priority="hoch", instrument_id=inst.id,
                          title=f"Frühwarnung: {inst.name} {'+' if bp > 0 else '−'}{fmt_num(abs(bp), 0)} Bp.",
                          message=(f"Die Rendite von {inst.name} hat sich um {'+' if bp > 0 else '−'}{fmt_num(abs(bp), 0)} "
                                   f"Basispunkte auf {fmt_num(q['price'], 3)} % verändert (Schwelle {fmt_num(thr_bp, 0)} Bp.)."),
                          data={"observation": _obs(q), "change_bp": bp, "check": "yield_jump"})


def held_instruments(db: Session) -> list[int]:
    """Instrumente mit Bestand in echten Portfolios (bevorzugt über F-PORTFOLIO)."""
    from ..models import Portfolio

    try:
        from ..portfolio.read import held_instrument_ids  # type: ignore[import-not-found]
    except ImportError:
        held_instrument_ids = None
    if held_instrument_ids is not None:
        return sorted(int(i) for i in held_instrument_ids(db, kind="real"))
    portfolios = list(db.scalars(select(Portfolio).where(Portfolio.kind == "real")))
    net: dict[int, float] = {}
    pids = [p.id for p in portfolios]
    if not pids:
        return []
    for t in db.scalars(select(Transaction).where(Transaction.portfolio_id.in_(pids),
                                                  Transaction.instrument_id.is_not(None))
                        .order_by(Transaction.executed_at, Transaction.id)):
        q = float(t.quantity or 0)
        if t.kind == "buy":
            net[t.instrument_id] = net.get(t.instrument_id, 0.0) + q
        elif t.kind == "sell":
            net[t.instrument_id] = net.get(t.instrument_id, 0.0) - q
        elif t.kind == "split" and t.split_ratio:
            net[t.instrument_id] = net.get(t.instrument_id, 0.0) * float(t.split_ratio)
    return sorted(i for i, v in net.items() if v > 1e-9)


def check_positions(run: _Run, cfg: dict) -> None:
    thr = float(cfg["position_move_pct"])
    ids = held_instruments(run.db)
    qs = read.quotes(run.db, ids)
    for iid in ids:
        q = qs.get(iid)
        if not _valid(q) or q.get("change_pct") is None:
            continue
        chg = float(q["change_pct"])
        if abs(chg) >= thr:
            level = 2 if abs(chg) >= 2 * thr else 1
            run.fire_once(f"position:{iid}:{_day(q, run.now)}:{level}:{'up' if chg > 0 else 'down'}",
                          category="markt", kind="fw_position", priority="hoch" if level == 2 else "normal",
                          instrument_id=iid, title=f"Portfolio: {q.get('ticker')} {fmt_signed_pct(chg)}",
                          message=(f"Die Position {q.get('name')} bewegt sich heute um {fmt_signed_pct(chg)} "
                                   f"(Schwelle ±{fmt_num(thr, 1)} %)."),
                          data={"observation": _obs(q), "check": "position_move"})


def check_staleness(run: _Run, cfg: dict) -> None:
    from .watchlists import all_watched_instruments

    watched = set(all_watched_instruments(run.db)) | set(held_instruments(run.db))
    watched |= {i.id for i in read.instruments(run.db, asset_class="index")}
    # nur Instrumente, für die überhaupt eine Quelle Kurse liefert (sonst Konfigurationszustand, kein Fehler)
    with_quotes = set(run.db.scalars(select(Quote.instrument_id).where(Quote.instrument_id.in_(watched),
                                                                       Quote.provider.is_not(None))))
    qs = read.quotes(run.db, sorted(with_quotes))
    stale_prev = set(run.state.get("stale") or [])
    stale_now: set[int] = set()
    for iid, q in qs.items():
        status = (q.get("freshness") or {}).get("status")
        if status == "veraltet":
            stale_now.add(iid)
            if iid not in stale_prev:
                fr = q.get("freshness") or {}
                raise_alert(run.db, category="daten", kind="daten_veraltet", priority="normal", instrument_id=iid,
                            title=f"Daten veraltet: {q.get('ticker')}",
                            message=(f"Der letzte gültige Kurs von {q.get('name')} ist "
                                     f"{fmt_num((fr.get('age_seconds') or 0) / 60, 0)} Minuten alt "
                                     f"(Zeitpunkt {fr.get('event_time') or 'unbekannt'}). Angezeigt wird der letzte "
                                     "gültige Wert mit Alter; Marktalarme für diesen Wert sind ausgesetzt."),
                            dedupe_key=f"ew:stale:{iid}", cooldown_minutes=60,
                            data={"observation": _obs(q), "check": "staleness"})
    run.state["stale"] = sorted(stale_now)


def check_system(run: _Run, cfg: dict) -> None:
    since = run.now - timedelta(days=1)
    last_job = int(run.state.get("last_dead_job_id") or 0)
    dead = list(run.db.scalars(select(Job).where(Job.status == "dead", Job.id > last_job,
                                                 Job.created_at >= since).order_by(Job.id).limit(50)))
    for j in dead:
        raise_alert(run.db, category="system", kind="job_dead", priority="hoch",
                    title=f"Job endgültig fehlgeschlagen: {j.name}",
                    message=(f"Der Job „{j.name}“ ist nach {j.attempts} Versuchen in die Dead-Letter-Queue gelaufen. "
                             f"Letzter Fehler: {(j.last_error or 'unbekannt')[:200]}"),
                    dedupe_key=f"job_dead:{j.name}", data={"job_id": j.id, "check": "dead_job"})
    if dead:
        run.state["last_dead_job_id"] = max(j.id for j in dead)
    last_q = run.state.get("last_quarantine_id")
    max_q = run.db.scalar(select(Quarantine.id).order_by(Quarantine.id.desc()).limit(1)) or 0
    if last_q is None:
        run.state["last_quarantine_id"] = int(max_q)
        return
    new = list(run.db.scalars(select(Quarantine).where(Quarantine.id > int(last_q)).order_by(Quarantine.id)))
    if new:
        providers = sorted({q.provider or "unbekannt" for q in new})
        raise_alert(run.db, category="daten", kind="quarantaene", priority="normal",
                    title=f"{len(new)} Datensätze in Quarantäne",
                    message=(f"Widersprüchliche oder unplausible Daten wurden zurückgehalten (Anbieter: "
                             f"{', '.join(providers)}). Grund des ersten Falls: {new[0].reason}. "
                             "Auf diesen Daten finden keine Analysen statt."),
                    dedupe_key=f"quarantine:{new[-1].id}", data={"quarantine_ids": [q.id for q in new][:50]})
        run.state["last_quarantine_id"] = new[-1].id


def _obs(q: dict) -> dict:
    fr = q.get("freshness") or {}
    return {"value": q.get("price"), "change_pct": q.get("change_pct"), "data_time": fr.get("event_time"),
            "provider": fr.get("provider"), "license": fr.get("license"), "freshness": fr.get("status")}


CHECKS = [
    ("indices", check_indices, None),
    ("volatility", check_volatility, None),
    ("breadth", check_breadth, None),
    ("yields", check_yields, None),
    ("positions", check_positions, None),
    ("staleness", check_staleness, "stale_check"),
    ("system", check_system, "dead_jobs"),
]


def run(db: Session, now: datetime | None = None) -> dict:
    cfg = early_warning_settings()
    now = now or utcnow()
    if not cfg.get("enabled", True):
        return {"enabled": False, "alerts": 0}
    r = _Run(db, now)
    errors = []
    for name, fn, flag in CHECKS:
        if flag and not cfg.get(flag, True):
            continue
        try:
            with db.begin_nested():
                fn(r, cfg)
        except Exception as exc:
            log.exception("Frühwarnprüfung %s fehlgeschlagen", name)
            errors.append(f"{name}: {exc.__class__.__name__}")
    r.save()
    db.flush()
    return {"enabled": True, "alerts": len(r.created), "errors": errors}
