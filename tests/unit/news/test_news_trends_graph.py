"""Trend Scout (neue Themen ohne Codeänderung) und Unternehmensgraph (unbestätigt ≠ Fakt)."""
from __future__ import annotations

from datetime import timedelta

from mi.models_news import GraphEdge, NewsTheme
from mi.news import graph, themes
from mi.news.testing import FIXED_NOW as NOW
from mi.news.testing import ingest_analyze
from sqlalchemy import select


def test_seed_themes_exist(db, insts):
    themes.ensure_seed_themes(db)
    keys = {t.key for t in db.scalars(select(NewsTheme).where(NewsTheme.seed.is_(True)))}
    assert len(keys) >= 12
    labels = {t.label for t in db.scalars(select(NewsTheme))}
    for lbl in ("Künstliche Intelligenz", "Rüstung", "Seltene Erden"):
        assert any(lbl.lower() in x.lower() for x in labels), lbl


def test_new_theme_appears_without_code_change(db, insts):
    events = [
        ("Feststoffbatterie: Durchbruch bei Reichweite angekündigt", "https://www.handelsblatt.com/fsb/1", "Handelsblatt"),
        ("Autobauer setzen auf Feststoffbatterie ab 2028", "https://www.reuters.com/fsb/2", "Reuters"),
        ("Neue Fabrik für Feststoffbatterie in Sachsen geplant", "https://www.tagesschau.de/fsb/3", "tagesschau"),
        ("Feststoffbatterie-Startup sammelt Kapital ein", "https://www.faz.net/fsb/4", "FAZ"),
    ]
    items = [{"url": u, "title": t, "source": s, "published_at": (NOW - timedelta(hours=10 * i)).isoformat() + "Z"}
             for i, (t, u, s) in enumerate(events)]
    # Grundrauschen im Vergleichszeitraum ohne den Begriff
    items += [{"url": f"https://www.reuters.com/basis/{i}", "title": f"Marktbericht Woche {i}: Anleihen ruhig",
               "source": "Reuters", "published_at": (NOW - timedelta(days=6 + i)).isoformat() + "Z"}
              for i in range(5)]
    ingest_analyze(db, items)
    res = themes.update_trends(db, now=NOW)
    assert res["new_themes"] >= 1
    auto = db.scalars(select(NewsTheme).where(NewsTheme.seed.is_(False))).all()
    assert any("feststoffbatterie" in " ".join(t.terms) for t in auto)
    th = next(t for t in auto if "feststoffbatterie" in " ".join(t.terms))
    assert th.key.startswith("auto-") and th.active
    assert th.article_count_7d >= 3
    assert th.data.get("hinweis")
    # rückwirkende Themenmarkierung der Meldungen
    from mi.models import News

    tagged = [n for n in db.scalars(select(News)) if th.key in (n.topics or [])]
    assert len(tagged) >= 3
    # zweiter Lauf: kein Duplikat
    again = themes.update_trends(db, now=NOW)
    assert again["new_themes"] == 0


def test_seed_theme_growth_and_counterarguments(db, insts):
    pos = [(f"KI-Boom: Nachfrage nach Rechenzentren steigt weiter {i}", f"https://www.reuters.com/ki/{i}")
           for i in range(4)]
    neg = [("Warnung vor KI-Blase: Bewertungen überzogen, Gewinne brechen ein", "https://www.handelsblatt.com/ki/n")]
    items = [{"url": u, "title": t, "source": "Reuters", "published_at": (NOW - timedelta(days=i)).isoformat() + "Z"}
             for i, (t, u) in enumerate(pos)]
    items += [{"url": u, "title": t, "source": "Handelsblatt", "published_at": (NOW - timedelta(days=1)).isoformat() + "Z"}
              for t, u in neg]
    items += [{"url": "https://www.reuters.com/ki/alt", "title": "KI-Software gewinnt Kunden",
               "source": "Reuters", "published_at": (NOW - timedelta(days=10)).isoformat() + "Z"}]
    ingest_analyze(db, items)
    themes.update_trends(db, now=NOW)
    ki = db.scalar(select(NewsTheme).where(NewsTheme.key == "ki"))
    assert ki is not None
    assert ki.article_count_7d >= 4 and ki.article_count_prev_7d >= 1
    assert ki.growth and ki.growth >= 2
    assert ki.status == "wachsend"
    if ki.sentiment_avg and ki.sentiment_avg > 0.05:
        assert ki.data["counterarguments"], "Gegenargumente mit gegenläufiger Stimmung"


def test_supplier_relation_from_news_is_not_a_fact(db, insts):
    chip, auto = insts["chipco"], insts["autoco"]
    item = {"url": "https://www.handelsblatt.com/lieferung/1",
            "title": "Chipfabrik Holding liefert künftig Halbleiter an Autobauer Nord AG",
            "summary": "Die Chipfabrik Holding soll Autobauer Nord mit Steuerchips beliefern.",
            "source": "Handelsblatt", "published_at": NOW.isoformat() + "Z"}
    n = ingest_analyze(db, [item])[0]
    assert {chip.id, auto.id} <= set(n.instrument_ids)
    edges = db.scalars(select(GraphEdge).where(GraphEdge.relation == "supplier")).all()
    assert len(edges) == 1
    e = edges[0]
    assert e.src_instrument_id == chip.id and e.dst_instrument_id == auto.id
    assert e.status == "unbestaetigt" and e.origin == "nachrichten"
    assert e.uncertainty >= 0.7 and e.source
    nb = graph.neighborhood(db, auto.id, depth=2)
    assert all(f["id"] != e.id for f in nb["facts"]), "unbestätigte Lieferbeziehung nie als Fakt"
    assert any(u["id"] == e.id for u in nb["unconfirmed"])
    assert "Korrelation" in nb["disclaimer"] or "Kausal" in nb["disclaimer"]
    nb_strict = graph.neighborhood(db, auto.id, depth=2, include_unconfirmed=False)
    assert not nb_strict["unconfirmed"] and all(x["status"] == "bestaetigt" for x in nb_strict["edges"])


def test_manual_and_provider_edges_and_higher_order_effects(db, insts):
    a, b, c, d = (insts[k].id for k in ("testwerk", "beispiel", "chipco", "autoco"))
    graph.add_edge(db, src=c, dst=a, relation="supplier", origin="manuell", source="Geschäftsbericht 2025, S. 40")
    graph.import_peers(db, a, ["BSP.DE", "UNBEKANNT"], provider="finnhub")  # nur bekannte Symbole
    graph.add_edge(db, src=d, dst=c, relation="customer", origin="manuell", source="Pressemitteilung")
    graph.add_edge(db, src=a, relation="commodity", dst_label="Kupfer", origin="manuell", source="Jahresbericht")
    nb = graph.neighborhood(db, a, depth=3)
    rels = {(x["src"], x["dst"], x["relation"]) for x in nb["edges"]}
    assert (c, a, "supplier") in rels
    assert any(x["relation"] == "commodity" and x["dst_label"] == "Kupfer" for x in nb["edges"])
    assert nb["effects"]["1"] and nb["effects"]["2"]
    for order in ("1", "2", "3"):
        for eff in nb["effects"][order]:
            assert 0 <= eff["strength"] <= 1
    # Kante ohne Quelle wird abgelehnt
    import pytest

    with pytest.raises(ValueError):
        graph.add_edge(db, src=a, dst=b, relation="partner", origin="manuell", source=" ")
