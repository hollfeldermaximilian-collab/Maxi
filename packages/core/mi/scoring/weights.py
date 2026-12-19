"""Score-Gewichte und Modellversionen (Kap. 09).

Jede Änderung der Gewichte oder der Ranglistenparameter erzeugt eine neue
`ModelVersion(kind="score")` (Champion), die vorherige wird "retired". Scores und
Ranglisten speichern die Version, mit der sie berechnet wurden – gleiche Eingaben
plus gleiche Version ergeben dieselbe Rangliste.
"""
from __future__ import annotations

import json
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import settings_store
from ..models import ModelVersion, utcnow
from .types import FACTORS

KIND = "score"
# Version der Ranglisten-/Ideenregeln in mi/scoring/lists.py und ideas.py.
RULES_VERSION = 1


@dataclass(frozen=True)
class ScoreModel:
    version: str
    weights: dict[str, float]
    min_coverage: float
    params: dict


def validate_weights(weights: dict) -> dict[str, float]:
    """Prüft Gewichte: alle neun Faktoren, nicht negativ, Summe > 0."""
    out: dict[str, float] = {}
    unknown = set(weights) - set(FACTORS)
    if unknown:
        raise ValueError(f"Unbekannte Faktoren: {', '.join(sorted(unknown))}")
    for f in FACTORS:
        if f not in weights:
            raise ValueError(f"Gewicht für {f} fehlt")
        try:
            w = float(weights[f])
        except (TypeError, ValueError) as exc:
            raise ValueError(f"Gewicht für {f} ist keine Zahl") from exc
        if w < 0 or w > 1000:
            raise ValueError(f"Gewicht für {f} muss zwischen 0 und 1000 liegen")
        out[f] = w
    if sum(out.values()) <= 0:
        raise ValueError("Mindestens ein Gewicht muss größer als 0 sein")
    return out


def current_params() -> dict:
    weights = validate_weights(settings_store.get("score_weights"))
    rcfg = settings_store.get("ranking")
    return {
        "weights": weights,
        "min_coverage": float(rcfg.get("min_coverage", 0.70)),
        "min_avg_volume_eur": float(rcfg.get("min_avg_volume_eur", 1_000_000)),
        "max_data_age_hours": float(rcfg.get("max_data_age_hours", 36)),
        "max_entries": int(rcfg.get("max_entries", 10)),
        "rules_version": RULES_VERSION,
    }


def _canon(params: dict) -> str:
    return json.dumps(params, sort_keys=True, separators=(",", ":"))


def _next_version(db: Session) -> str:
    rows = db.scalars(select(ModelVersion.version).where(ModelVersion.kind == KIND)).all()
    nums = [int(v[1:]) for v in rows if v.startswith("s") and v[1:].isdigit()]
    return f"s{(max(nums) + 1) if nums else 1}"


def ensure_version(db: Session, *, note: str | None = None, user_id: int | None = None) -> ScoreModel:
    """Gibt die Champion-Version zu den aktuellen Einstellungen zurück (legt sie bei Bedarf an)."""
    params = current_params()
    champ = db.scalar(select(ModelVersion).where(ModelVersion.kind == KIND, ModelVersion.status == "champion")
                      .order_by(ModelVersion.id.desc()).limit(1))
    if champ is not None and _canon(champ.params) == _canon(params):
        return _model(champ)
    # Gleiche Parameter in einer älteren Version? -> wiederverwenden (Rollback-fähig)
    for mv in db.scalars(select(ModelVersion).where(ModelVersion.kind == KIND).order_by(ModelVersion.id.desc())):
        if _canon(mv.params) == _canon(params):
            if champ is not None and champ.id != mv.id:
                champ.status = "retired"
            mv.status = "champion"
            db.flush()
            return _model(mv)
    for _ in range(3):
        version = _next_version(db)
        prev = champ.params if champ is not None else None
        mv = ModelVersion(kind=KIND, version=version, params=params, status="champion", created_at=utcnow(),
                          created_by=user_id, note=note or "Score-Gewichte/Ranglistenparameter",
                          comparison={"previous_version": champ.version if champ else None,
                                      "changes": _diff(prev, params)})
        try:
            with db.begin_nested():
                if champ is not None:
                    champ.status = "retired"
                db.add(mv)
            db.flush()
            return _model(mv)
        except IntegrityError:
            champ = db.scalar(select(ModelVersion).where(ModelVersion.kind == KIND, ModelVersion.status == "champion")
                              .order_by(ModelVersion.id.desc()).limit(1))
            if champ is not None and _canon(champ.params) == _canon(params):
                return _model(champ)
    raise RuntimeError("Score-Version konnte nicht angelegt werden")


def _diff(prev: dict | None, new: dict) -> list[dict]:
    if prev is None:
        return []
    changes = []
    for k in sorted(set(prev) | set(new)):
        if k == "weights":
            pw, nw = prev.get("weights", {}), new.get("weights", {})
            for f in FACTORS:
                if pw.get(f) != nw.get(f):
                    changes.append({"param": f"weights.{f}", "old": pw.get(f), "new": nw.get(f)})
        elif prev.get(k) != new.get(k):
            changes.append({"param": k, "old": prev.get(k), "new": new.get(k)})
    return changes


def _model(mv: ModelVersion) -> ScoreModel:
    p = mv.params
    return ScoreModel(version=mv.version, weights={k: float(v) for k, v in p["weights"].items()},
                      min_coverage=float(p["min_coverage"]), params=dict(p))


def model_for_version(db: Session, version: str) -> ScoreModel | None:
    mv = db.scalar(select(ModelVersion).where(ModelVersion.kind == KIND, ModelVersion.version == version))
    return _model(mv) if mv else None


def update_weights(db: Session, weights: dict, *, min_coverage: float | None = None, note: str | None = None,
                   user_id: int | None = None) -> ScoreModel:
    """Speichert neue Gewichte (und optional Coverage-Schwelle) und legt eine neue Version an."""
    w = validate_weights(weights)
    if min_coverage is not None:
        mc = float(min_coverage)
        if not 0.0 < mc <= 1.0:
            raise ValueError("Coverage-Schwelle muss zwischen 0 und 1 liegen")
        rcfg = settings_store.get("ranking")
        rcfg["min_coverage"] = mc
        settings_store.put("ranking", rcfg)
    settings_store.put("score_weights", w)
    return ensure_version(db, note=note, user_id=user_id)


def list_versions(db: Session) -> list[dict]:
    rows = db.scalars(select(ModelVersion).where(ModelVersion.kind == KIND).order_by(ModelVersion.id.desc())).all()
    return [{"id": r.id, "version": r.version, "status": r.status, "params": r.params, "created_at": r.created_at,
             "note": r.note, "comparison": r.comparison} for r in rows]
