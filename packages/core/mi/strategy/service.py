"""Strategien, Versionen (Champion/Challenger) und Backtest-Läufe.

* Jede gespeicherte Konfigurationsänderung erzeugt eine unveränderliche Version
  (`ModelVersion(kind="strategy")`, Status `challenger`).
* Freigabe (Champion) NUR durch ausdrückliche Nutzeraktion und nur mit dokumentiertem Vergleich:
  abgeschlossene Läufe für Kandidat und bisherigen Champion mit identischem Vergleichsschlüssel
  (Universum, Zeitraum, Benchmark, Kosten, Kapital). Rollback stellt den vorherigen Champion her.
* Es gibt keinen Job, der Strategien selbstständig verändert oder freigibt.
* Läufe sind nach Abschluss unveränderlich; ein erneuter Lauf mit gleichem Konfigurations-Hash und
  gleichem Daten-Fingerabdruck muss ein identisches Ergebnis liefern (wird geprüft und angezeigt).
"""
from __future__ import annotations

import copy
import hashlib
import json
import logging
import time

import pandas as pd
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import bus
from ..models import ModelVersion, utcnow
from ..models_strategy import BacktestRun, Strategy
from ..platform.audit import audit
from ..util import clean, iso
from . import backtest, rules, validation
from .indicators import lib_signature

log = logging.getLogger(__name__)

SYNC_LIMIT = 120_000  # Instrument-Tage × Varianten, bis zu denen synchron gerechnet wird
COMPARISON_KEYS = ("universe", "start", "end", "benchmark_instrument_id", "costs", "initial_capital",
                   "base_currency", "max_adv_pct", "require_volume")


class ConflictError(Exception):
    pass


# --------------------------------------------------------------------------- Läufe
def comparison_key(cfg: dict) -> str:
    payload = {k: cfg.get(k) for k in COMPARISON_KEYS}
    return hashlib.sha256(json.dumps(payload, sort_keys=True, default=str).encode()).hexdigest()[:24]


def estimate_work(db: Session, cfg: dict) -> int:
    insts, _ = backtest.resolve_universe(db, cfg)
    end = pd.Timestamp(cfg["end"]) if cfg.get("end") else pd.Timestamp(utcnow().date())
    start = pd.Timestamp(cfg["start"]) if cfg.get("start") else end - pd.DateOffset(years=5)
    days = max(int((end - start).days * 252 / 365), 1)
    combos = len(validation.grid_combos(cfg))
    return len(insts) * days * max(combos, 1)


def create_run(db: Session, *, user_id: int | None, config: dict, strategy_id: int | None = None,
               model_version_id: int | None = None, kind: str = "einzel") -> BacktestRun:
    cfg = rules.validate_config(config)
    if kind == "validierung" and not cfg.get("grid"):
        cfg["grid"] = None  # Validierung ohne Gitter = nur Train/Val/Test + Walk-forward der Grundkonfiguration
    run = BacktestRun(user_id=user_id, strategy_id=strategy_id, model_version_id=model_version_id, kind=kind,
                      status="queued", config=cfg, config_hash=rules.config_hash(cfg),
                      engine_version=backtest.ENGINE_VERSION, created_at=utcnow(),
                      variants_tested=len(validation.grid_combos(cfg)))
    db.add(run)
    db.flush()
    return run


def _prior_trial_sharpes(db: Session, run: BacktestRun) -> list[float]:
    if run.strategy_id is None:
        return []
    rows = db.scalars(select(BacktestRun).where(BacktestRun.strategy_id == run.strategy_id,
                                                BacktestRun.status == "done", BacktestRun.id != run.id))
    return [r.metrics.get("sharpe_daily") for r in rows if r.metrics and r.metrics.get("sharpe_daily") is not None]


def execute_run(db: Session, run_id: int) -> BacktestRun:
    run = db.get(BacktestRun, run_id)
    if run is None:
        raise LookupError("Backtest nicht gefunden")
    if run.status == "done":
        return run  # unveränderlich, idempotent
    t0 = time.monotonic()
    run.status = "running"
    run.started_at = utcnow()
    db.flush()
    try:
        cfg = run.config
        combos = validation.grid_combos(cfg)
        extra = max(rules.warmup_bars(validation.apply_combo(cfg, c)) for c in combos) - rules.warmup_bars(cfg)
        data = backtest.load_data(db, cfg, extra_warmup_bars=max(extra, 0))
        base_cfg = copy.deepcopy(cfg)
        base_cfg["grid"] = None
        res = backtest.run(data, base_cfg)
        res.pop("equity", None)
        if run.kind == "validierung" or cfg.get("grid"):
            v = validation.validate(data, cfg, prior_trial_sharpes=_prior_trial_sharpes(db, run))
            res["validation"] = clean(v)
            res["warnings"] = res["warnings"] + v.get("warnings", [])
        res["indicator_lib"] = lib_signature()
        res["digest"] = backtest.result_digest(clean(res))
        prev = db.scalar(select(BacktestRun).where(BacktestRun.config_hash == run.config_hash,
                                                   BacktestRun.data_fingerprint == data.fingerprint,
                                                   BacktestRun.status == "done", BacktestRun.id != run.id)
                         .order_by(BacktestRun.id.desc()).limit(1))
        if prev is not None:
            res["reproduction"] = {"run_id": prev.id, "identical": prev.result.get("digest") == res["digest"]}
        run.data_fingerprint = data.fingerprint
        run.metrics = clean(res["metrics"])
        run.warnings = res["warnings"]
        run.result = clean(res)
        run.status = "done"
    except Exception as exc:  # Fehler sichtbar speichern, nicht verschlucken
        run.status = "failed"
        run.error = f"{exc.__class__.__name__}: {exc}"[:2000]
    run.finished_at = utcnow()
    run.duration_ms = int((time.monotonic() - t0) * 1000)
    db.flush()
    try:
        bus.publish(db, "jobs", {"kind": "backtest", "run_id": run.id, "status": run.status})
    except Exception as exc:  # Stream ist optional
        log.debug("Bus-Meldung fehlgeschlagen: %s", exc)
    return run


def run_view(run: BacktestRun, detail: bool = True) -> dict:
    out = {
        "id": run.id, "strategy_id": run.strategy_id, "model_version_id": run.model_version_id, "kind": run.kind,
        "status": run.status, "created_at": iso(run.created_at), "finished_at": iso(run.finished_at),
        "duration_ms": run.duration_ms, "config_hash": run.config_hash, "data_fingerprint": run.data_fingerprint,
        "engine_version": run.engine_version, "variants_tested": run.variants_tested, "metrics": run.metrics or {},
        "warnings": run.warnings or [], "error": run.error, "job_id": run.job_id,
        "period": (run.result or {}).get("period"), "comparison_key": comparison_key(run.config),
    }
    if detail:
        out["config"] = run.config
        out["result"] = run.result or {}
        out["description"] = describe(run.config)
    return out


def describe(cfg: dict) -> dict:
    uni = cfg["universe"]
    uni_txt = uni.get("membership") or uni.get("asset_class") or f"{len(uni.get('instrument_ids') or [])} Instrumente"
    return {
        "universe": uni_txt,
        "entry": [rules.describe_condition(c) for c in cfg["entry"]["conditions"]],
        "entry_mode": "alle" if cfg["entry"]["mode"] == "all" else "mindestens eine",
        "exit": [rules.describe_condition(c) for c in cfg["exit"]["conditions"]],
        "exit_mode": "alle" if cfg["exit"]["mode"] == "all" else "mindestens eine",
        "ranking": (f"Top {cfg['ranking']['top_n']} nach Momentum ({cfg['ranking']['lookback']} Tage)"
                    if cfg.get("ranking") else None),
        "rebalance": {"daily": "täglich", "weekly": "wöchentlich", "monthly": "monatlich"}[cfg["rebalance"]],
        "execution": "Signal nach Kerzenschluss → Ausführung zur nächsten Eröffnung",
    }


# --------------------------------------------------------------------------- Strategien & Versionen
def _version_label(strategy_id: int, n: int) -> str:
    return f"s{strategy_id}-v{n}"


def _versions(db: Session, strategy_id: int) -> list[ModelVersion]:
    rows = db.scalars(select(ModelVersion).where(ModelVersion.kind == "strategy").order_by(ModelVersion.id))
    return [r for r in rows if (r.params or {}).get("strategy_id") == strategy_id]


def create_strategy(db: Session, user_id: int, name: str, config: dict, description: str | None = None) -> Strategy:
    cfg = rules.validate_config(config)
    st = Strategy(user_id=user_id, name=name.strip()[:128] or "Strategie", description=description, config=cfg)
    db.add(st)
    db.flush()
    _new_version(db, st, cfg, user_id, "Erste Fassung")
    audit(db, "strategy.create", user_id=user_id, target=f"strategy:{st.id}")
    return st


def _new_version(db: Session, st: Strategy, cfg: dict, user_id: int | None, note: str | None) -> ModelVersion:
    existing = _versions(db, st.id)
    n = len(existing) + 1
    mv = ModelVersion(kind="strategy", version=_version_label(st.id, n), status="challenger", created_by=user_id,
                      note=note, params={"strategy_id": st.id, "n": n, "config": cfg,
                                         "config_hash": rules.config_hash(cfg)}, comparison={})
    db.add(mv)
    db.flush()
    st.latest_version_id = mv.id
    return mv


def update_strategy(db: Session, st: Strategy, user_id: int, *, name: str | None = None, config: dict | None = None,
                    description: str | None = None, note: str | None = None) -> tuple[Strategy, ModelVersion | None]:
    if name is not None:
        st.name = name.strip()[:128] or st.name
    if description is not None:
        st.description = description
    mv = None
    if config is not None:
        cfg = rules.validate_config(config)
        latest = db.get(ModelVersion, st.latest_version_id) if st.latest_version_id else None
        if latest is None or latest.params.get("config_hash") != rules.config_hash(cfg):
            mv = _new_version(db, st, cfg, user_id, note)
        st.config = cfg
    st.updated_at = utcnow()
    db.flush()
    return st, mv


def version_view(mv: ModelVersion, champion_id: int | None) -> dict:
    return {"id": mv.id, "version": mv.version, "n": mv.params.get("n"), "status": mv.status,
            "is_champion": mv.id == champion_id, "created_at": iso(mv.created_at), "note": mv.note,
            "config_hash": mv.params.get("config_hash"), "config": mv.params.get("config"),
            "comparison": mv.comparison or {}}


def strategy_view(db: Session, st: Strategy, detail: bool = False) -> dict:
    out = {"id": st.id, "name": st.name, "description": st.description, "archived": st.archived,
           "created_at": iso(st.created_at), "updated_at": iso(st.updated_at),
           "latest_version_id": st.latest_version_id, "champion_version_id": st.champion_version_id,
           "summary": describe(st.config)}
    last = db.scalar(select(BacktestRun).where(BacktestRun.strategy_id == st.id, BacktestRun.status == "done")
                     .order_by(BacktestRun.id.desc()).limit(1))
    out["last_run"] = run_view(last, detail=False) if last else None
    out["runs_total"] = db.scalar(select(func.count()).select_from(BacktestRun)
                                  .where(BacktestRun.strategy_id == st.id)) or 0
    if detail:
        out["config"] = st.config
        out["versions"] = [version_view(v, st.champion_version_id) for v in reversed(_versions(db, st.id))]
    return out


def _latest_done_run(db: Session, version_id: int, key: str) -> BacktestRun | None:
    rows = db.scalars(select(BacktestRun).where(BacktestRun.model_version_id == version_id,
                                                BacktestRun.status == "done").order_by(BacktestRun.id.desc()))
    for r in rows:
        if comparison_key(r.config) == key:
            return r
    return None


def promote(db: Session, st: Strategy, version_id: int, user_id: int, note: str | None = None) -> ModelVersion:
    mv = db.get(ModelVersion, version_id)
    if mv is None or mv.kind != "strategy" or mv.params.get("strategy_id") != st.id:
        raise LookupError("Version gehört nicht zu dieser Strategie")
    if st.champion_version_id == mv.id:
        raise ConflictError("Diese Version ist bereits Champion")
    cand_runs = db.scalars(select(BacktestRun).where(BacktestRun.model_version_id == mv.id,
                                                     BacktestRun.status == "done").order_by(BacktestRun.id.desc()))
    cand = next(iter(cand_runs), None)
    if cand is None:
        raise ConflictError("Vor der Freigabe ist ein abgeschlossener Backtest dieser Version nötig")
    key = comparison_key(cand.config)
    champ = db.get(ModelVersion, st.champion_version_id) if st.champion_version_id else None
    champ_run = None
    if champ is not None:
        champ_run = _latest_done_run(db, champ.id, key)
        if champ_run is None:
            raise ConflictError("Vergleichslauf fehlt: Bitte den bisherigen Champion mit identischem Zeitraum, "
                                "Universum und Kosten backtesten (Schaltfläche „Vergleich rechnen“)")
    cm, pm = cand.metrics or {}, (champ_run.metrics if champ_run else {}) or {}
    diff = {k: (cm.get(k) - pm.get(k)) if isinstance(cm.get(k), (int, float)) and isinstance(pm.get(k), (int, float)) else None
            for k in ("total_return_pct", "cagr_pct", "sharpe", "max_drawdown_pct", "turnover_pct_pa")}
    mv.comparison = {"decided_at": iso(utcnow()), "decided_by": user_id, "note": note,
                     "previous_champion_id": champ.id if champ else None,
                     "candidate_run_id": cand.id, "champion_run_id": champ_run.id if champ_run else None,
                     "comparison_key": key, "metrics_candidate": cm, "metrics_champion": pm or None, "diff": diff}
    mv.status = "champion"
    if champ is not None:
        champ.status = "retired"
    st.champion_version_id = mv.id
    st.updated_at = utcnow()
    db.flush()
    audit(db, "strategy.promote", user_id=user_id, target=f"strategy:{st.id}", version=mv.version,
          previous=champ.version if champ else None)
    return mv


def rollback(db: Session, st: Strategy, user_id: int, note: str | None = None) -> ModelVersion:
    cur = db.get(ModelVersion, st.champion_version_id) if st.champion_version_id else None
    if cur is None:
        raise ConflictError("Es gibt keinen Champion, der zurückgerollt werden kann")
    prev_id = (cur.comparison or {}).get("previous_champion_id")
    prev = db.get(ModelVersion, prev_id) if prev_id else None
    if prev is None:
        raise ConflictError("Kein vorheriger Champion vorhanden")
    cur.status = "retired"
    cur.comparison = {**(cur.comparison or {}), "rolled_back_at": iso(utcnow()), "rolled_back_by": user_id,
                      "rollback_note": note}
    prev.status = "champion"
    st.champion_version_id = prev.id
    st.config = copy.deepcopy(prev.params["config"])
    st.updated_at = utcnow()
    db.flush()
    audit(db, "strategy.rollback", user_id=user_id, target=f"strategy:{st.id}", restored=prev.version,
          retired=cur.version)
    return prev
