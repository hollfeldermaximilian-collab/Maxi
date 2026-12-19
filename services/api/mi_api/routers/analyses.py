"""KI-Analysen (Kap. 08) – F-AI.

GET  /v1/analyses?component=&instrument_id=&status=&mode=&scope=   Liste (paginiert)
GET  /v1/analyses/market            neueste KI-Marktanalyse + Marktkomponenten
GET  /v1/analyses/status            KI konfiguriert? Budget? (ohne Geheimnisse)
GET  /v1/analyses/quality           Kosten, Latenz, Sperrquote, Prompt-Versionen (Admin)
GET  /v1/analyses/{id}              Detail inkl. aufgelöster Evidenz (Quelle, Datum, Seriosität)
POST /v1/analyses/run               Komponente/Chefanalyse anstoßen → 202 {job_id}

Quellen werden immer geliefert; ob die UI sie zeigt, entscheidet die Nutzereinstellung.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import timedelta

from fastapi import APIRouter, Depends, Query
from fastapi.responses import JSONResponse
from mi.ai import llm
from mi.ai.components import COMPONENTS, INSTRUMENT_ONLY
from mi.ai.components.base import COMPONENT_LABELS
from mi.data import read
from mi.jobs import enqueue
from mi.models import Analysis, Evidence, Instrument, utcnow
from mi.models_ai import LlmCall
from mi.util import clean, iso
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..deps import current_user, get_db, require_admin
from ..errors import ApiError, not_found
from ..pagination import Page

router = APIRouter(prefix="/analyses", tags=["KI-Analysen"], dependencies=[Depends(current_user)])

STATUSES = {"veroeffentlicht", "blockiert"}


def _mode(a: Analysis) -> str:
    return (a.data or {}).get("mode") or ("ki" if (a.model_version or "").startswith("claude") else "regelbasiert")


def _inst_map(db: Session, ids: set[int]) -> dict[int, Instrument]:
    ids = {i for i in ids if i}
    return {i.id: i for i in db.scalars(select(Instrument).where(Instrument.id.in_(ids)))} if ids else {}


def summary_view(a: Analysis, inst: Instrument | None = None) -> dict:
    data = a.data or {}
    return clean({
        "id": a.id, "component": a.component, "component_label": COMPONENT_LABELS.get(a.component, a.component),
        "instrument_id": a.instrument_id,
        "instrument": {"id": inst.id, "ticker": inst.ticker, "name": inst.name} if inst else None,
        "scope": a.scope, "as_of": iso(a.as_of), "horizon": a.horizon, "thesis": a.thesis,
        "stance": data.get("stance"), "mode": _mode(a), "status": a.status, "blocked_reason": a.blocked_reason,
        "confidence": a.confidence, "coverage": a.coverage, "conflict_count": len(a.conflicts or []),
        "missing_count": len(a.missing_data or []), "fact_count": len(a.facts or []),
        "model_version": a.model_version, "prompt_version": a.prompt_version, "cost_usd": a.cost_usd,
    })


def _evidence_view(e: Evidence) -> dict:
    p = e.payload or {}
    return clean({
        "id": e.id, "kind": e.kind, "ref": e.ref, "source": e.source, "url": e.url, "as_of": iso(e.as_of),
        "created_at": iso(e.created_at), "title": p.get("title") or p.get("label"),
        "credibility": p.get("credibility"), "credibility_label": p.get("credibility_label"),
        "media_type": p.get("media_type"), "provider": p.get("provider"),
        "injection_flags": p.get("injection_flags") or [], "payload": p,
    })


def detail_view(db: Session, a: Analysis) -> dict:
    inst = db.get(Instrument, a.instrument_id) if a.instrument_id else None
    ids = sorted({int(i) for i in (a.evidence_ids or []) if str(i).isdigit()}
                 | {int(i) for f in (a.facts or []) for i in (f.get("evidence_ids") or []) if str(i).isdigit()})
    ev = {e.id: _evidence_view(e) for e in db.scalars(select(Evidence).where(Evidence.id.in_(ids)))} if ids else {}
    data = dict(a.data or {})
    blocked_llm = data.get("blocked_llm_analysis_id")
    related = []
    for comp in data.get("components") or []:
        if isinstance(comp, dict) and comp.get("analysis_id"):
            related.append(comp)
    out = summary_view(a, inst)
    out.update(clean({
        "facts": a.facts or [], "evidence_ids": a.evidence_ids or [], "evidence": [ev[i] for i in ids if i in ev],
        "assumptions": a.assumptions or [], "scenarios": a.scenarios or [], "risks": a.risks or [],
        "invalidation": a.invalidation or [], "conflicts": a.conflicts or [], "missing_data": a.missing_data or [],
        "score_version": a.score_version, "latency_ms": a.latency_ms, "components": related,
        "blocked_llm_analysis_id": blocked_llm, "data": {k: v for k, v in data.items() if k not in {"components"}},
        "disclaimer": "Analyse zu Informationszwecken – keine Anlageberatung. Zahlen stammen aus den hinterlegten "
                      "Quellen; KI-Texte interpretieren nur.",
    }))
    return out


@router.get("")
def list_analyses(component: str | None = None, instrument_id: int | None = None, status: str | None = None,
                  mode: str | None = Query(None, pattern="^(ki|regelbasiert)$"), scope: str | None = None,
                  page: Page = Depends(), db: Session = Depends(get_db)):
    q = select(Analysis)
    if component:
        if component not in COMPONENTS:
            raise ApiError(422, "ungueltig", f"Unbekannte Komponente {component!r}")
        q = q.where(Analysis.component == component)
    if instrument_id is not None:
        q = q.where(Analysis.instrument_id == instrument_id)
    if status:
        if status not in STATUSES:
            raise ApiError(422, "ungueltig", f"Unbekannter Status {status!r}")
        q = q.where(Analysis.status == status)
    if scope:
        q = q.where(Analysis.scope == scope)
    if mode:  # Kennzeichnung steht im JSON-Feld → hier über model_version
        q = q.where(Analysis.model_version.like("regelbasiert%") if mode == "regelbasiert"
                    else ~Analysis.model_version.like("regelbasiert%"))
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    rows = list(db.scalars(q.order_by(Analysis.as_of.desc(), Analysis.id.desc())
                           .offset(page.offset).limit(page.limit + 1)))
    insts = _inst_map(db, {a.instrument_id for a in rows})
    return page.result([summary_view(a, insts.get(a.instrument_id)) for a in rows], total=total)


@router.get("/status")
def ai_status(db: Session = Depends(get_db)):
    st = llm.status(db)
    return clean({k: v for k, v in st.items() if k != "api_key"})


@router.get("/market")
def market(db: Session = Depends(get_db)):
    def latest(component: str, scope: str = "market") -> Analysis | None:
        return db.scalar(select(Analysis).where(Analysis.component == component, Analysis.scope == scope,
                                                Analysis.status == "veroeffentlicht")
                         .order_by(Analysis.as_of.desc(), Analysis.id.desc()).limit(1))

    chief = latest("chief")
    comps = [summary_view(a) for c in ("macro", "news", "sentiment", "trend_scout") if (a := latest(c))]
    rule = db.scalar(select(Analysis).where(Analysis.component == "market", Analysis.status == "veroeffentlicht")
                     .order_by(Analysis.as_of.desc(), Analysis.id.desc()).limit(1))
    st = llm.status(db)
    return clean({"analysis": detail_view(db, chief) if chief else None, "components": comps,
                  "rule_based": summary_view(rule) if rule else None,
                  "llm": {"available": st.get("available"), "reason": st.get("reason"),
                          "reason_text": st.get("reason_text")},
                  "note": None if chief else "Noch keine KI-Marktanalyse vorhanden (Job ai.market_analysis)"})


@router.get("/quality", dependencies=[Depends(require_admin)])
def quality(days: int = Query(30, ge=1, le=365), db: Session = Depends(get_db)):
    since = utcnow() - timedelta(days=days)
    calls = list(db.scalars(select(LlmCall).where(LlmCall.ts >= since)))
    by_task: dict[str, dict] = defaultdict(lambda: {"calls": 0, "cost_usd": 0.0, "latencies": [], "errors": 0})
    for c in calls:
        t = by_task[c.task]
        t["calls"] += 1
        t["cost_usd"] += c.cost_usd or 0.0
        if c.latency_ms:
            t["latencies"].append(c.latency_ms)
        if c.status not in ("ok",):
            t["errors"] += 1

    def pct(vals: list[int], p: float) -> int | None:
        if not vals:
            return None
        vals = sorted(vals)
        return vals[min(len(vals) - 1, int(round(p * (len(vals) - 1))))]

    tasks = [{"task": k, "calls": v["calls"], "cost_usd": round(v["cost_usd"], 4), "errors": v["errors"],
              "latency_p50_ms": pct(v["latencies"], 0.5), "latency_p95_ms": pct(v["latencies"], 0.95)}
             for k, v in sorted(by_task.items())]
    analyses = list(db.scalars(select(Analysis).where(Analysis.as_of >= since)))
    blocked = [a for a in analyses if a.status == "blockiert"]
    llm_analyses = [a for a in analyses if _mode(a) == "ki" or a.status == "blockiert"]
    prompt_versions = Counter(a.prompt_version for a in analyses if a.prompt_version)
    call_prompts = Counter(c.prompt_version for c in calls if c.prompt_version)
    reasons = Counter((a.blocked_reason or "").split(";")[0].strip() for a in blocked)
    lat = [c.latency_ms for c in calls if c.latency_ms]
    return clean({
        "days": days,
        "calls": {"total": len(calls), "by_status": dict(Counter(c.status for c in calls)),
                  "cost_usd": round(sum(c.cost_usd or 0.0 for c in calls), 4),
                  "latency_p50_ms": pct(lat, 0.5), "latency_p95_ms": pct(lat, 0.95),
                  "fallback_used": sum(1 for c in calls if c.fallback_used),
                  "refusals": sum(1 for c in calls if c.status == "verweigert"),
                  "by_task": tasks, "prompt_versions": dict(call_prompts),
                  "models": dict(Counter(c.served_model or c.model for c in calls))},
        "analyses": {"total": len(analyses), "by_mode": dict(Counter(_mode(a) for a in analyses)),
                     "blocked": len(blocked),
                     "block_rate": round(len(blocked) / len(llm_analyses), 4) if llm_analyses else None,
                     "block_reasons": dict(reasons.most_common(10)),
                     "by_component": dict(Counter(a.component for a in analyses)),
                     "prompt_versions": dict(prompt_versions)},
        "recent_blocked": [summary_view(a) for a in sorted(blocked, key=lambda a: a.as_of, reverse=True)[:10]],
        "status": llm.status(db),
    })


@router.get("/{analysis_id}")
def get_analysis(analysis_id: int, db: Session = Depends(get_db)):
    a = db.get(Analysis, analysis_id)
    if a is None:
        raise not_found("Analyse")
    return detail_view(db, a)


class RunBody(BaseModel):
    component: str = Field("chief", max_length=32)
    instrument_id: int | None = None
    scope: str | None = Field(None, max_length=64)


@router.post("/run", status_code=202)
def run(body: RunBody, db: Session = Depends(get_db)):
    if body.component not in COMPONENTS:
        raise ApiError(422, "ungueltig", f"Unbekannte Komponente {body.component!r}",
                       {"allowed": COMPONENTS})
    if body.instrument_id is not None and read.instrument(db, body.instrument_id) is None:
        raise not_found("Instrument")
    if body.component in INSTRUMENT_ONLY | {"devils_advocate"} and body.instrument_id is None:
        raise ApiError(422, "ungueltig", "Diese Komponente benötigt ein Instrument")
    if body.scope and not (body.scope == "market" or body.scope.startswith("portfolio:")):
        raise ApiError(422, "ungueltig", "scope muss 'market' oder 'portfolio:<id>' sein")
    if body.component == "chief" and body.instrument_id is not None:
        job = enqueue(db, "ai.analyze_instrument", {"instrument_id": body.instrument_id})
    elif body.component == "chief":
        job = enqueue(db, "ai.market_analysis", {})
    else:
        job = enqueue(db, "ai.run_component", {"component": body.component, "instrument_id": body.instrument_id,
                                               "scope": body.scope})
    db.commit()
    return JSONResponse({"job_id": job.id if job else None, "status": "eingereiht"}, status_code=202)
