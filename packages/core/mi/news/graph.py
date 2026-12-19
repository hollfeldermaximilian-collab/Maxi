"""Unternehmensgraph (Kap. 11): Beziehungen mit Typ, Quelle, Gültigkeit und Unsicherheit.

Herkunft und Status:
* `anbieter`  – Anbieterangaben (z. B. Finnhub peers → Wettbewerber), Status bestaetigt (laut Anbieter)
* `manuell`   – vom Eigentümer mit Quellenangabe erfasst, Status bestaetigt
* `nachrichten` – aus Ko-Nennungen oder Formulierungen in Nachrichten abgeleitet, IMMER unbestaetigt
Effekte 1./2./3. Ordnung werden entlang der Kanten berechnet; die Stärke ist das Produkt
der Gewissheiten (1 − Unsicherheit). Korrelation oder gemeinsame Nennung ist keine Kausalität.
"""
from __future__ import annotations

import re
from collections import Counter, defaultdict
from datetime import date, timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..models import Instrument, News, utcnow
from ..models_news import GRAPH_RELATION_LABELS, GRAPH_RELATIONS, GraphEdge
from .text import fold

DISCLAIMER = ("Beziehungen und Folgeeffekte sind Hypothesen auf Basis der angegebenen Quellen. Gemeinsame Nennung "
              "oder Korrelation ist keine Kausalität; unbestätigte Kanten sind keine Tatsachen.")
INVERSE = {"supplier": "customer", "customer": "supplier", "subsidiary": "parent", "parent": "subsidiary"}
_SUPPLY = re.compile(r"(?:liefert\w*|beliefert\w*|zulieferer\w*|lieferant\w*|supplier\w*|supplies|supplying)")


def add_edge(db: Session, *, src: int, relation: str, origin: str, source: str, dst: int | None = None,
             dst_label: str | None = None, source_ref: str | None = None, uncertainty: float | None = None,
             valid_from: date | None = None, valid_to: date | None = None, evidence: list[str] | None = None,
             note: str | None = None) -> GraphEdge:
    if relation not in GRAPH_RELATIONS:
        raise ValueError(f"unbekannte Beziehung {relation!r}")
    if origin not in {"anbieter", "manuell", "nachrichten"}:
        raise ValueError("unbekannte Herkunft")
    if dst is None and not dst_label:
        raise ValueError("Ziel fehlt (Instrument oder Bezeichnung)")
    if dst is not None and dst == src:
        raise ValueError("Kante auf sich selbst")
    if not source or not source.strip():
        raise ValueError("Quelle ist Pflicht")
    status = "unbestaetigt" if origin == "nachrichten" else "bestaetigt"
    default_u = {"nachrichten": 0.8, "anbieter": 0.3, "manuell": 0.2}[origin]
    u = default_u if uncertainty is None else float(uncertainty)
    if origin == "nachrichten":
        u = max(u, 0.7)  # nie als gesichert behandeln
    u = max(0.0, min(1.0, u))
    q = select(GraphEdge).where(GraphEdge.src_instrument_id == src, GraphEdge.relation == relation,
                                GraphEdge.origin == origin)
    q = q.where(GraphEdge.dst_instrument_id == dst) if dst is not None else q.where(
        GraphEdge.dst_instrument_id.is_(None), GraphEdge.dst_label == dst_label)
    edge = db.scalar(q)
    if edge is None:
        edge = GraphEdge(src_instrument_id=src, dst_instrument_id=dst, dst_label=dst_label, relation=relation,
                         origin=origin, status=status, source=source.strip()[:128], source_ref=source_ref,
                         uncertainty=u, valid_from=valid_from, valid_to=valid_to, evidence=list(evidence or [])[:20],
                         note=note)
        db.add(edge)
    else:
        edge.status, edge.uncertainty = status, u
        edge.source_ref = source_ref or edge.source_ref
        edge.valid_from = valid_from or edge.valid_from
        edge.valid_to = valid_to
        edge.evidence = sorted(set(edge.evidence or []) | set(evidence or []))[-20:]
        edge.note = note or edge.note
        edge.updated_at = utcnow()
    db.flush()
    return edge


def detect_relations_from_news(db: Session, n: News, index) -> list[GraphEdge]:
    """Erkennt Lieferformulierungen zwischen zwei genannten Unternehmen ("A liefert an B").
    Ergebnis ist IMMER unbestätigt (Herkunft nachrichten)."""
    text = fold(f"{n.title}. {n.summary or ''}")
    spans: list[tuple[int, int, int]] = []
    for e in index.entries:
        if e.instrument_id not in (n.instrument_ids or []):
            continue
        m = e.pattern.search(text)
        if m:
            spans.append((m.start(), m.end(), e.instrument_id))
    spans.sort()
    out: list[GraphEdge] = []
    for (_s1, e1, a), (s2, _e2, b) in zip(spans, spans[1:], strict=False):
        if a == b:
            continue
        between = text[e1:s2]
        if len(between) <= 80 and _SUPPLY.search(between):
            out.append(add_edge(db, src=a, dst=b, relation="supplier", origin="nachrichten",
                                source=f"Nachricht: {n.source or n.provider}", source_ref=n.url,
                                evidence=[f"news:{n.id}"],
                                note="Aus Nachrichtentext erkannt – nicht verifiziert"))
    return out


def update_co_mentions(db: Session, days: int = 30, min_clusters: int = 3) -> int:
    """Gemeinsame Nennungen über verschiedene Ereignisse → unbestätigte Kante (co_mention)."""
    since = utcnow() - timedelta(days=days)
    rows = db.execute(select(News.id, News.instrument_ids, News.cluster_id)
                      .where(func.coalesce(News.published_at, News.received_at) >= since)).all()
    pair_clusters: dict[tuple[int, int], set] = defaultdict(set)
    pair_news: dict[tuple[int, int], list[int]] = defaultdict(list)
    for nid, ids, cid in rows:
        ids = sorted(set(ids or []))[:8]
        for i, a in enumerate(ids):
            for b in ids[i + 1:]:
                pair_clusters[(a, b)].add(cid or -nid)
                pair_news[(a, b)].append(nid)
    n = 0
    for (a, b), clusters in pair_clusters.items():
        if len(clusters) < min_clusters:
            continue
        u = max(0.7, 0.95 - 0.02 * len(clusters))
        add_edge(db, src=a, dst=b, relation="co_mention", origin="nachrichten",
                 source=f"Nachrichten ({len(clusters)} Ereignisse, {days} Tage)", uncertainty=u,
                 evidence=[f"news:{i}" for i in pair_news[(a, b)][-10:]],
                 note="Gemeinsame Nennung – keine belegte Geschäftsbeziehung")
        n += 1
    return n


def import_peers(db: Session, instrument_id: int, peers: list[str], provider: str = "finnhub") -> int:
    """Anbieterangaben (z. B. Finnhub peers) als Wettbewerberkanten."""
    from ..data import read

    n = 0
    for sym in peers:
        other = read.by_provider_symbol(db, provider, sym) or read.instrument(db, sym)
        if other is None or other.id == instrument_id:
            continue
        add_edge(db, src=instrument_id, dst=other.id, relation="competitor", origin="anbieter",
                 source=f"{provider.capitalize()} peers", uncertainty=0.35,
                 note="Vergleichsunternehmen laut Anbieter (Branchenklassifikation)")
        n += 1
    return n


def _valid(e: GraphEdge, today: date) -> bool:
    return (e.valid_from is None or e.valid_from <= today) and (e.valid_to is None or e.valid_to >= today)


def edge_view(e: GraphEdge, inst: dict[int, Instrument], from_id: int | None = None) -> dict:
    rel = e.relation
    forward = from_id is None or e.src_instrument_id == from_id
    return {
        "id": e.id, "src": e.src_instrument_id, "dst": e.dst_instrument_id, "dst_label": e.dst_label,
        "relation": rel, "relation_label": GRAPH_RELATION_LABELS.get(rel, rel),
        "relation_from_view": rel if forward else INVERSE.get(rel, rel),
        "status": e.status, "origin": e.origin, "source": e.source, "source_ref": e.source_ref,
        "uncertainty": e.uncertainty, "valid_from": e.valid_from.isoformat() if e.valid_from else None,
        "valid_to": e.valid_to.isoformat() if e.valid_to else None, "evidence": e.evidence or [], "note": e.note,
        "is_fact": e.status == "bestaetigt",
    }


def neighborhood(db: Session, instrument_id: int, depth: int = 2, include_unconfirmed: bool = True) -> dict:
    """Graph um ein Instrument bis Tiefe 1–3 inkl. Effekten 1./2./3. Ordnung."""
    depth = max(1, min(3, int(depth)))
    today = utcnow().date()
    visited = {instrument_id: 0}
    frontier = [instrument_id]
    edges: dict[int, GraphEdge] = {}
    best: dict[int, dict] = {}
    best[instrument_id] = {"strength": 1.0, "confirmed": True, "path": []}
    for order in range(1, depth + 1):
        nxt: list[int] = []
        if not frontier:
            break
        rows = db.scalars(select(GraphEdge).where(or_(GraphEdge.src_instrument_id.in_(frontier),
                                                      GraphEdge.dst_instrument_id.in_(frontier)))).all()
        for e in rows:
            if not _valid(e, today) or (not include_unconfirmed and e.status != "bestaetigt"):
                continue
            edges[e.id] = e
            if e.dst_instrument_id is None:
                continue
            for a, b in ((e.src_instrument_id, e.dst_instrument_id), (e.dst_instrument_id, e.src_instrument_id)):
                if a not in frontier:
                    continue
                parent = best.get(a)
                if parent is None:
                    continue
                strength = parent["strength"] * (1.0 - (e.uncertainty or 0.0))
                confirmed = parent["confirmed"] and e.status == "bestaetigt"
                if b not in visited:
                    visited[b] = order
                    nxt.append(b)
                if visited[b] == order and (b not in best or strength > best[b]["strength"]):
                    best[b] = {"strength": strength, "confirmed": confirmed, "path": parent["path"] + [e.id]}
        frontier = nxt
    ids = set(visited) | {e.src_instrument_id for e in edges.values()} | \
        {e.dst_instrument_id for e in edges.values() if e.dst_instrument_id}
    inst = {i.id: i for i in db.scalars(select(Instrument).where(Instrument.id.in_(ids))).all()}
    nodes = [{"id": i, "ticker": inst[i].ticker if i in inst else None, "name": inst[i].name if i in inst else None,
              "sector": inst[i].sector if i in inst else None, "order": visited.get(i)} for i in ids]
    labels = sorted({e.dst_label for e in edges.values() if e.dst_label})
    effects: dict[str, list[dict]] = {"1": [], "2": [], "3": []}
    for i, order in visited.items():
        if order == 0 or i not in best:
            continue
        b = best[i]
        effects[str(order)].append({
            "instrument_id": i, "ticker": inst[i].ticker if i in inst else None,
            "name": inst[i].name if i in inst else None, "strength": round(b["strength"], 4),
            "confirmed_path": b["confirmed"], "path_edge_ids": b["path"],
            "einordnung": "belegte Beziehungskette" if b["confirmed"] else "Hypothese (enthält unbestätigte Kanten)",
        })
    for k in effects:
        effects[k].sort(key=lambda x: -x["strength"])
    ev = [edge_view(e, inst) for e in edges.values()]
    return {
        "instrument_id": instrument_id, "depth": depth, "nodes": nodes,
        "external_nodes": [{"label": lab} for lab in labels], "edges": ev,
        "facts": [x for x in ev if x["is_fact"]], "unconfirmed": [x for x in ev if not x["is_fact"]],
        "effects": effects, "disclaimer": DISCLAIMER,
        "counts": dict(Counter(x["relation"] for x in ev)),
    }
