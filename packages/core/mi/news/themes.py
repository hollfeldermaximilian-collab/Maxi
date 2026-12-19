"""Trend Scout (Kap. 11): Themencluster mit Wachstum, Unternehmen und Gegenargumenten.

* Startthemen sind Daten (Tabelle `news_themes`), keine Codeverzweigungen.
* Neue Themen entstehen automatisch: Begriffe/Bigramme, deren Dokumenthäufigkeit im
  aktuellen Fenster deutlich über der Basis liegt, aus mehreren Quellen UND mehreren
  Ereignisclustern stammen, werden über Kookkurrenz gruppiert und als Thema angelegt.
* Einzelne Unternehmensnamen bilden kein Thema (das ist Unternehmensnachrichtenlage).
"""
from __future__ import annotations

import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..models import News, utcnow
from ..models_news import NewsTheme, NewsThemeObservation
from . import config as news_config
from .text import bigrams, fold, tokens

SEED_THEMES: list[tuple[str, str, list[str]]] = [
    ("ki", "Künstliche Intelligenz", ["künstliche intelligenz", "ki", "artificial intelligence", "ai", "generative ai",
                                      "llm", "sprachmodell", "machine learning", "rechenzentrum", "data center",
                                      "rechenzentren", "data centers", "chatbot", "agentic"]),
    ("chips", "Chips & Halbleiter", ["halbleiter", "chip", "chips", "semiconductor", "semiconductors", "foundry",
                                     "wafer", "gpu", "gpus", "chipfabrik", "lithografie", "lithography", "hbm"]),
    ("ruestung", "Rüstung & Verteidigung", ["rüstung", "rüstungskonzern", "verteidigung", "verteidigungsausgaben",
                                            "defense", "defence", "munition", "ammunition", "nato", "bundeswehr",
                                            "panzer", "kampfjet", "fighter jet", "militär", "military"]),
    ("robotik", "Robotik & Automatisierung", ["roboter", "robot", "robots", "robotik", "robotics", "automatisierung",
                                              "automation", "humanoid", "humanoide", "cobot"]),
    ("quanten", "Quantencomputing", ["quanten", "quantum", "quantencomputer", "quantum computing", "qubit", "qubits"]),
    ("energie", "Energie & Energiewende", ["energie", "energy", "strompreis", "ölpreis", "oil price", "erdgas",
                                           "natural gas", "lng", "solar", "windkraft", "wind power", "wasserstoff",
                                           "hydrogen", "kernkraft", "nuclear power", "atomkraft", "batteriespeicher",
                                           "renewable", "erneuerbare", "opec"]),
    ("raumfahrt", "Raumfahrt", ["raumfahrt", "space", "satellit", "satellite", "satelliten", "satellites", "rakete",
                                "rocket", "orbit", "trägerrakete", "launch vehicle"]),
    ("cyber", "Cybersecurity", ["cybersecurity", "cybersicherheit", "cyberangriff", "cyber attack", "cyberattack",
                                "hacker", "hackerangriff", "ransomware", "datenleck", "data breach", "malware",
                                "phishing"]),
    ("biotech", "Biotech & Pharma", ["biotech", "biotechnologie", "pharma", "medikament", "wirkstoff", "drug",
                                     "fda", "clinical trial", "klinische studie", "phase 3", "abnehmspritze",
                                     "glp-1", "obesity drug", "impfstoff", "vaccine"]),
    ("infrastruktur", "Infrastruktur", ["infrastruktur", "infrastructure", "bauindustrie", "construction",
                                        "netzausbau", "stromnetz", "power grid", "sondervermögen",
                                        "schienennetz", "glasfaser", "fiber network"]),
    ("seltene_erden", "Seltene Erden & kritische Rohstoffe", ["seltene erden", "rare earth", "rare earths",
                                                              "kritische rohstoffe", "critical minerals", "lithium",
                                                              "kobalt", "cobalt", "gallium", "germanium", "graphit",
                                                              "graphite"]),
    ("autonom", "Autonomes Fahren", ["autonomes fahren", "autonomous driving", "self-driving", "selbstfahrend",
                                     "robotaxi", "robotaxis", "driverless", "fahrerlos", "lidar"]),
]

# Allgemeine Börsenbegriffe, die nie allein ein Thema bilden
GENERIC_TERMS = {fold(w) for w in """
aktie aktien börse boerse markt märkte maerkte anleger investoren stocks stock market markets shares share investors
index indizes dax mdax sdax dow nasdaq kurs kurse kursziel prozent percent billion million milliarden millionen mrd
mio euro dollar usd eur quartal quarter jahr year month monat woche week montag dienstag mittwoch donnerstag freitag
monday tuesday wednesday thursday friday januar februar märz april mai juni juli august september oktober november
dezember january february march june july october december unternehmen company konzern firma firmen chef ceo analysten
analyst analysts trading handel händler price prices preis preise update news live ticker heute today wall street
video podcast folge episode
""".split()}


@dataclass
class ThemeMatcher:
    theme_id: int
    key: str
    pattern: re.Pattern


def _term_regex(terms: list[str]) -> re.Pattern:
    parts = sorted({re.escape(fold(t)) for t in terms if t and t.strip()}, key=len, reverse=True)
    if not parts:
        return re.compile(r"(?!x)x")
    return re.compile(rf"(?<![a-z0-9])(?:{'|'.join(parts)})(?![a-z0-9])")


def ensure_seed_themes(db: Session) -> int:
    created = 0
    existing = set(db.scalars(select(NewsTheme.key)).all())
    for key, label, terms in SEED_THEMES:
        if key in existing:
            continue
        db.add(NewsTheme(key=key, label=label, seed=True, terms=[fold(t) for t in terms], status="stabil",
                         active=True, first_seen=utcnow(), data={"herkunft": "Startthema"}))
        created += 1
    if created:
        db.flush()
    return created


def matchers(db: Session) -> list[ThemeMatcher]:
    rows = db.scalars(select(NewsTheme).where(NewsTheme.active.is_(True))).all()
    if not rows:
        ensure_seed_themes(db)
        rows = db.scalars(select(NewsTheme).where(NewsTheme.active.is_(True))).all()
    return [ThemeMatcher(r.id, r.key, _term_regex(list(r.terms or []))) for r in rows]


def match_topics(text: str, ms: list[ThemeMatcher]) -> list[str]:
    t = fold(text or "")
    return sorted({m.key for m in ms if m.pattern.search(t)})


# --------------------------------------------------------------------------- Aktualisierung
def _doc_terms(text: str) -> set[str]:
    toks = tokens(text)
    terms = {t for t in toks if len(t) >= 4 and t not in GENERIC_TERMS and not re.fullmatch(r"[\d.\-]+", t)}
    terms |= {b for b in bigrams(toks) if not any(p in GENERIC_TERMS for p in b.split(" "))}
    return terms


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", fold(text)).strip("-")[:60] or "thema"


def _iso(dt: datetime | None) -> str | None:
    return dt.isoformat() + "Z" if dt else None


def update_trends(db: Session, now: datetime | None = None) -> dict:
    """Aktualisiert alle Themen und entdeckt neue. Idempotent je Lauf."""
    now = now or utcnow()
    cfg = news_config.get()["trend"]
    ensure_seed_themes(db)
    horizon = now - timedelta(days=max(14, int(cfg["recent_days"]) + int(cfg["base_days"])) + 1)
    ts = func.coalesce(News.published_at, News.received_at)
    rows = db.execute(select(News.id, News.title, News.summary, ts, News.sentiment, News.instrument_ids,
                             News.relevance, News.source, News.cluster_id, News.url, News.topics)
                      .where(ts >= horizon).order_by(ts.desc()).limit(20000)).all()
    docs = [{"id": r[0], "text": f"{r[1]} {r[2] or ''}", "title": r[1], "ts": r[3], "sentiment": r[4],
             "ids": list(r[5] or []), "relevance": r[6] or 0.0, "source": r[7], "cluster": r[8], "url": r[9],
             "topics": list(r[10] or [])} for r in rows]
    for d in docs:
        d["folded"] = fold(d["text"])

    created = discover_themes(db, docs, now, cfg)
    themes = db.scalars(select(NewsTheme).where(or_(NewsTheme.active.is_(True), NewsTheme.seed.is_(True)))).all()
    add_topics: dict[int, set[str]] = defaultdict(set)
    for th in themes:
        pat = _term_regex(list(th.terms or []))
        matched = [d for d in docs if pat.search(d["folded"])]
        for d in matched:
            if th.key not in d["topics"]:
                add_topics[d["id"]].add(th.key)
        _update_theme_stats(db, th, matched, now, cfg)
    if add_topics:  # Themenmarkierung rückwirkend ergänzen (neue Themen ohne Codeänderung)
        for n in db.scalars(select(News).where(News.id.in_(list(add_topics)))).all():
            n.topics = sorted(set(n.topics or []) | add_topics[n.id])
    db.flush()
    return {"themes": len(themes), "new_themes": created, "documents": len(docs)}


def _update_theme_stats(db: Session, th: NewsTheme, matched: list[dict], now: datetime, cfg: dict) -> None:
    d7, d14 = now - timedelta(days=7), now - timedelta(days=14)
    last7 = [d for d in matched if d["ts"] and d["ts"] >= d7]
    prev7 = [d for d in matched if d["ts"] and d14 <= d["ts"] < d7]
    th.article_count_7d, th.article_count_prev_7d = len(last7), len(prev7)
    th.growth = round(len(last7) / len(prev7), 3) if prev7 else None
    sents = [d["sentiment"] for d in last7 if d["sentiment"] is not None]
    th.sentiment_avg = round(sum(sents) / len(sents), 3) if sents else None
    stamps = [d["ts"] for d in matched if d["ts"]]
    if stamps:
        th.last_seen = max(stamps)

    per_day: dict = defaultdict(list)
    for d in matched:
        if d["ts"] and d["ts"] >= d14:
            per_day[d["ts"].date()].append(d)
    for day in (now.date() - timedelta(days=i) for i in range(14)):
        items = per_day.get(day, [])
        obs = db.get(NewsThemeObservation, (th.id, day))
        if obs is None:
            if not items:
                continue
            obs = NewsThemeObservation(theme_id=th.id, day=day)
            db.add(obs)
        s = [x["sentiment"] for x in items if x["sentiment"] is not None]
        obs.article_count = len(items)
        obs.sentiment_avg = round(sum(s) / len(s), 3) if s else None
        obs.instrument_ids = sorted({i for x in items for i in x["ids"]})[:50]

    recent = [d for d in matched if d["ts"] and d["ts"] >= d14]
    comp = Counter(i for d in recent for i in d["ids"])
    data = dict(th.data or {})
    data["companies"] = [{"instrument_id": i, "articles": c} for i, c in comp.most_common(12)]
    data["sources"] = sorted({d["source"] for d in recent if d["source"]})[:20]
    data["clusters"] = len({d["cluster"] for d in recent if d["cluster"]})
    counter: list[dict] = []
    avg = th.sentiment_avg
    if avg is not None and abs(avg) >= 0.05:
        sign = 1 if avg > 0 else -1
        opp = [d for d in recent if d["sentiment"] is not None and d["sentiment"] * sign <= -0.15]
        opp.sort(key=lambda d: (d["relevance"], d["ts"]), reverse=True)
        counter = [{"news_id": d["id"], "title": d["title"], "source": d["source"], "url": d["url"],
                    "published_at": _iso(d["ts"]), "sentiment": d["sentiment"]} for d in opp[:5]]
    data["counterarguments"] = counter
    data["top_articles"] = [{"news_id": d["id"], "title": d["title"], "source": d["source"], "url": d["url"],
                             "published_at": _iso(d["ts"])}
                            for d in sorted(recent, key=lambda d: (d["relevance"], d["ts"]), reverse=True)[:6]]
    th.data = data

    inactive_days = int(cfg.get("inactive_after_days", 30))
    if not th.seed and th.first_seen and (now - th.first_seen) <= timedelta(days=7):
        th.status = "aufkommend"
    elif not last7 and not prev7:
        th.status = "ruhend"
    elif (th.growth is not None and th.growth >= 1.5 and len(last7) >= 3) or (not prev7 and len(last7) >= 3):
        th.status = "wachsend"
    elif th.growth is not None and th.growth <= 0.67:
        th.status = "abklingend"
    else:
        th.status = "stabil"
    if not th.seed and (th.last_seen is None or now - th.last_seen > timedelta(days=inactive_days)):
        th.active = False
        th.status = "ruhend"


def discover_themes(db: Session, docs: list[dict], now: datetime, cfg: dict) -> int:
    recent_days, base_days = int(cfg["recent_days"]), int(cfg["base_days"])
    r_start = now - timedelta(days=recent_days)
    b_start = r_start - timedelta(days=base_days)
    recent = [d for d in docs if d["ts"] and d["ts"] >= r_start]
    base = [d for d in docs if d["ts"] and b_start <= d["ts"] < r_start]
    min_docs, min_ratio = int(cfg["min_docs"]), float(cfg["min_ratio"])
    if len(recent) < min_docs:
        return 0
    known: set[str] = set()
    for terms in db.scalars(select(NewsTheme.terms)).all():
        known |= {fold(t) for t in (terms or [])}
    from .entities import index_for

    idx = index_for(db)

    def is_company(term: str) -> bool:
        return any(e.pattern.fullmatch(term) for e in idx.entries)

    term_docs: dict[str, set[int]] = defaultdict(set)
    for d in recent:
        for t in _doc_terms(d["text"]):
            term_docs[t].add(d["id"])
    base_df: Counter = Counter()
    for d in base:
        for t in _doc_terms(d["text"]):
            base_df[t] += 1
    by_id = {d["id"]: d for d in recent}
    candidates: list[tuple[float, str]] = []
    for term, ids in term_docs.items():
        if len(ids) < min_docs:
            continue
        parts = term.split(" ")
        if term in known or any(p in known for p in parts):
            continue
        if is_company(term) or any(is_company(p) for p in parts):
            continue
        ratio = (len(ids) / max(1, recent_days)) / ((base_df.get(term, 0) + 1) / max(1, base_days))
        if ratio < min_ratio:
            continue
        sources = {by_id[i]["source"] for i in ids if by_id[i]["source"]}
        clusters = {by_id[i]["cluster"] or -i for i in ids}
        if len(sources) < int(cfg["min_sources"]) or len(clusters) < int(cfg["min_clusters"]):
            continue
        candidates.append((ratio * len(ids) * (1.2 if " " in term else 1.0), term))
    candidates.sort(key=lambda x: (-x[0], x[1]))
    used: set[str] = set()
    created = 0
    for _score, term in candidates:
        if created >= int(cfg["max_new_per_run"]):
            break
        if term in used:
            continue
        group = [term]
        ids = term_docs[term]
        for _s2, other in candidates:
            if other in used or other in group:
                continue
            o_ids = term_docs[other]
            if len(ids & o_ids) / max(1, min(len(ids), len(o_ids))) >= 0.6:
                group.append(other)
            if len(group) >= 6:
                break
        used |= set(group)
        bis = [g for g in group if " " in g]
        label_term = bis[0] if bis else group[0]
        key = "auto-" + _slug(label_term)
        existing = db.scalar(select(NewsTheme).where(NewsTheme.key == key))
        if existing is not None:
            existing.active = True
            continue
        all_ids = set().union(*(term_docs[g] for g in group))
        db.add(NewsTheme(
            key=key, label=label_term.title(), seed=False, terms=sorted(set(group)), status="aufkommend", active=True,
            first_seen=now, last_seen=now,
            data={"herkunft": "automatisch entdeckt", "entdeckt_am": _iso(now), "begriffe": group,
                  "artikel_im_fenster": len(all_ids),
                  "quellen": sorted({by_id[i]["source"] for i in all_ids if by_id[i]["source"]})[:10],
                  "hinweis": "Automatisch erkanntes Thema – Häufung von Begriffen, keine inhaltliche Bewertung."},
        ))
        db.flush()
        created += 1
    return created
