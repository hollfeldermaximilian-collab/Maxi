"""Lesezugriff auf Berichte (F-MACRO) – für API, Dashboard und Versand.

Quellen sind immer gespeichert und per API abrufbar; Anzeige/Versand nur auf Nutzerwunsch
(prefs `sources.show`, CONTRACTS §10). `render_text(..., show_sources=False)` lässt Links weg.
"""
from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models_macro import Report
from ..util import iso
from .builder import KINDS


def view(r: Report, *, full: bool = True) -> dict:
    out = {
        "id": r.id, "kind": r.kind, "kind_label": KINDS.get(r.kind, r.kind), "title": r.title,
        "idem_key": r.idem_key, "period_start": r.period_start.isoformat(), "period_end": r.period_end.isoformat(),
        "created_at": iso(r.created_at), "as_of": iso(r.as_of), "summary": r.summary,
        "model_version": r.model_version, "has_narrative": bool(r.narrative),
        "source_count": len(r.sources or []),
    }
    if full:
        out |= {"sections": r.sections or [], "sources": r.sources or [], "narrative": r.narrative,
                "narrative_meta": r.narrative_meta or {}, "data": r.data or {}}
    return out


def list_reports(db: Session, *, kind: str | None = None, limit: int = 20, offset: int = 0) -> tuple[list[dict], int]:
    q = select(Report)
    cq = select(func.count()).select_from(Report)
    if kind:
        q = q.where(Report.kind == kind)
        cq = cq.where(Report.kind == kind)
    rows = db.scalars(q.order_by(Report.created_at.desc(), Report.id.desc()).offset(offset).limit(limit)).all()
    return [view(r, full=False) for r in rows], int(db.scalar(cq) or 0)


def get(db: Session, report_id: int) -> dict | None:
    r = db.get(Report, report_id)
    return view(r) if r else None


def latest(db: Session, kind: str | None = None) -> dict | None:
    q = select(Report)
    if kind:
        q = q.where(Report.kind == kind)
    r = db.scalar(q.order_by(Report.created_at.desc(), Report.id.desc()).limit(1))
    return view(r, full=False) if r else None


def _cell(v) -> str:
    if v is None:
        return "–"
    if isinstance(v, bool):
        return "ja" if v else "nein"
    if isinstance(v, float):
        return f"{v:,.4g}".replace(",", "X").replace(".", ",").replace("X", ".")
    return str(v)


def render_text(r: Report, *, show_sources: bool = False, max_rows: int = 12) -> str:
    """Klartext (E-Mail). Quellenlinks nur bei show_sources (prefs sources.show)."""
    lines = [r.title, "=" * len(r.title), "", r.summary or "", ""]
    if r.narrative:
        lines += ["KI-Zusammenfassung (auf Basis der Abschnitte, kann irren):", r.narrative, ""]
    for s in r.sections or []:
        lines.append(f"## {s.get('title')}")
        if s.get("text"):
            lines.append(s["text"])
        for f in s.get("facts") or []:
            lines.append(f"- {f.get('label')}: {_cell(f.get('value'))}{(' ' + f['unit']) if f.get('unit') else ''}")
        cols = s.get("columns") or []
        for row in (s.get("rows") or [])[:max_rows]:
            lines.append("  · " + " | ".join(f"{c['label']}: {_cell(row.get(c['key']))}" for c in cols[:6]))
        if s.get("note"):
            lines.append(f"Hinweis: {s['note']}")
        lines.append("")
    if show_sources and r.sources:
        lines.append("Quellen:")
        for src in r.sources:
            cred = f" (Seriosität {src['credibility_label']})" if src.get("credibility_label") else ""
            url = f": {src['url']}" if src.get("url") else ""
            lines.append(f"- {src.get('label') or src.get('id')}{cred}{url}")
    elif r.sources:
        lines.append(f"{len(r.sources)} Quellen gespeichert – in der App über „Quellen anzeigen“ abrufbar.")
    lines += ["", "Keine Anlageberatung. Alle Zahlen aus gespeicherten Daten zum angegebenen Stand."]
    return "\n".join(lines)
