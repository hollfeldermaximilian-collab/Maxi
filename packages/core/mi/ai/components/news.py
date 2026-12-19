"""Nachrichten, Stimmung und Trend Scout.

Fremdtexte (Titel/Zusammenfassungen) sind untrusted: Sie erscheinen in Fakten nur zur
Anzeige; an das Modell gehen sie ausschließlich als markierte Datenblöcke. Meldungen mit
Injektionsverdacht werden markiert und fließen nicht in Signale ein. Social/Video/Forum-
Inhalte und Quellen unterhalb der Seriositätsschwelle gelten nur als Meinung/Gerücht
und sind nie Treiber (Nachtrag §10).
"""
from __future__ import annotations

from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from ...data import read
from ...models import Instrument, NewsCluster, utcnow
from ...util import iso
from .. import guard
from ..facts import (
    credibility,
    credibility_label,
    is_opinion_media,
    media_type,
    min_credibility_for_signals,
    recent_news,
)
from .base import Collected, Fact, Signal, de, optional, pct, safe_call

INFO_KIND = {"bestaetigt": "fakt", "geruecht": "geruecht", "meinung": "meinung", "prognose": "prognose"}


def _news_facts(db: Session, c: Collected, inst: Instrument | None, days: int, limit: int) -> list[dict]:
    """Fügt Nachrichtenfakten hinzu; gibt die für Signale zulässigen Meldungen zurück."""
    items = recent_news(db, inst.id if inst else None, days=days, limit=limit)
    usable: list[dict] = []
    min_cred = min_credibility_for_signals()
    serious, dubious = [], []
    for n in items:
        raw = f"{n.title}\n{n.summary or ''}"
        flags = guard.injection_flags(raw)
        cred = credibility(n)
        label = credibility_label(n)
        kind = INFO_KIND.get(n.info_type or "", "fakt")
        opinion_media = is_opinion_media(n)
        low_cred = cred is not None and cred < min_cred
        if opinion_media and kind == "fakt":
            kind = "meinung"
        if low_cred and kind == "fakt":
            kind = "meinung"
        src = n.source or n.provider or "unbekannte Quelle"
        date = iso(n.published_at)[:10] if n.published_at else "ohne Datum"
        mt = media_type(n)
        fflags = []
        if flags:
            fflags.append("injektionsverdacht")
        if low_cred or opinion_media:
            fflags.append("geringe_serioesitaet" if low_cred else "meinungsquelle")
        doc_id = f"news:{n.id}"
        f = c.add(Fact(
            f"{src} ({date}){' [' + mt + ']' if mt else ''}: „{(n.title or '')[:180]}“",
            kind=kind, flags=fflags, credibility=cred,
            llm_text=f"Meldung {doc_id} von {src} vom {date} (Inhalt nur im externen Dokument {doc_id}; "
                     f"Seriosität: {label})",
            evidence={"kind": "news", "ref": doc_id, "source": src, "url": n.url, "as_of": n.published_at,
                      "payload": {"title": n.title, "summary": (n.summary or "")[:600], "sentiment": n.sentiment,
                                  "relevance": n.relevance, "info_type": n.info_type, "credibility": cred,
                                  "credibility_label": label, "media_type": mt, "provider": n.provider,
                                  "injection_flags": flags}},
        ))
        if not flags:
            c.untrusted.append({"id": doc_id, "source": src, "published_at": iso(n.published_at), "kind": "news",
                                "text": raw[:1500]})
        if flags:
            c.risks.append(f"Möglicher Manipulationsversuch in Meldung {doc_id} ({src}) erkannt – Inhalt wird "
                           "nicht als Anweisung behandelt und fließt nicht in die Bewertung ein.")
            continue
        entry = {"news": n, "fact": f, "kind": kind, "credibility": cred, "eligible": not (low_cred or opinion_media)}
        (serious if entry["eligible"] else dubious).append(entry)
        if entry["eligible"]:
            usable.append(entry)
    c.data["news_counts"] = {"gesamt": len(items), "serioes": len(serious), "meinung_geruecht": len(dubious)}
    # Widerspruch seriöse vs. unseriöse Quellen explizit ausweisen
    s_sent = [e["news"].sentiment for e in serious if e["news"].sentiment is not None]
    d_sent = [e["news"].sentiment for e in dubious if e["news"].sentiment is not None]
    if s_sent and d_sent:
        sa, da = sum(s_sent) / len(s_sent), sum(d_sent) / len(d_sent)
        if sa * da < 0 and abs(sa - da) > 0.3:
            c.conflicts.append({
                "type": "quellen", "text": "Seriöse Quellen und Meinungs-/Social-Quellen widersprechen sich "
                f"(Stimmung seriös {de(sa, 2)}, Meinungsquellen {de(da, 2)}).",
                "serious_mean": sa, "dubious_mean": da,
            })
    return usable


def collect_news(db: Session, inst: Instrument | None = None, scope: str | None = None) -> Collected:
    c = Collected("news", instrument_id=inst.id if inst else None, scope=scope or (None if inst else "market"),
                  horizon="1w", expected_inputs=1)
    usable = _news_facts(db, c, inst, days=14 if inst else 2, limit=8)
    if c.facts:
        c.available_inputs += 1
    else:
        c.missing_data.append("Nachrichten (keine Meldungen im Zeitraum)")
    weights, total = 0.0, 0.0
    for e in usable:
        n = e["news"]
        if n.sentiment is None:
            continue
        w = max(0.1, n.relevance or 0.5) * (0.5 if e["kind"] == "geruecht" else 1.0)
        weights += w
        total += w * n.sentiment
    if weights:
        avg = total / weights
        d = 1 if avg > 0.15 else (-1 if avg < -0.15 else 0)
        c.signals.append(Signal("Nachrichtenlage", d, min(1.0, abs(avg) * 1.5),
                                f"gewichtete Stimmung seriöser Meldungen {de(avg, 2)}"))
        c.data["weighted_sentiment"] = avg
    c.assumptions.append("Stimmungswerte stammen aus der Nachrichtenauswertung (Lexikon/Modell) und sind Schätzungen.")
    return c


def collect_sentiment(db: Session, inst: Instrument | None = None, scope: str | None = None) -> Collected:
    c = Collected("sentiment", instrument_id=inst.id if inst else None, scope=scope or (None if inst else "market"),
                  horizon="1m", expected_inputs=2)
    if inst is not None:
        fn = optional("mi.news.scoring", "factor_scores")
        res = safe_call(fn, db, inst.id) if fn else None
        res = res if isinstance(res, dict) else {}
        found = False
        for key, label in (("sentiment", "Stimmung"), ("news", "Nachrichten")):
            fs = res.get(key)
            if fs is None or getattr(fs, "score", None) is None:
                continue
            found = True
            c.add(Fact(f"{label}-Teilscore {de(fs.score, 0)}/100 – {fs.reason}",
                       evidence={"kind": "calc", "ref": f"{key}_score:{inst.id}:{iso(fs.as_of)}",
                                 "source": "Nachrichtenauswertung (F-NEWS)", "as_of": fs.as_of,
                                 "payload": fs.as_dict() if hasattr(fs, "as_dict") else {"score": fs.score}},
                       values=[fs.score]))
            d = 1 if fs.score >= 60 else (-1 if fs.score <= 40 else 0)
            c.signals.append(Signal(f"{label}-Teilscore", d, abs(fs.score - 50) / 50, f"{de(fs.score, 0)}/100"))
        if found:
            c.available_inputs += 1
        else:
            c.missing_data.append("Stimmungs-Teilscore (Nachrichtenauswertung nicht verfügbar)")
    else:
        vix = read.instrument(db, "^VIX")
        qv = read.quotes(db, [vix.id]).get(vix.id) if vix else None
        fr = (qv or {}).get("freshness") or {}
        if qv and qv.get("price") is not None and fr.get("status") not in (None, "keine_quelle"):
            c.available_inputs += 1
            v = qv["price"]
            c.add(Fact(f"Volatilitätsindex VIX bei {de(v)} ({fr.get('label')})", values=[v],
                       evidence={"kind": "quote", "ref": f"quote:{vix.id}:{fr.get('event_time')}",
                                 "source": fr.get("provider") or "unbekannt", "as_of": fr.get("event_time"),
                                 "payload": {"price": v, "freshness": fr.get("status")}}))
            d = -1 if v > 30 else (1 if v < 15 else 0)
            c.signals.append(Signal("Volatilität (VIX)", d, 0.6 if v > 30 else 0.3, f"VIX {de(v)}"))
        else:
            c.missing_data.append("Volatilitätsindex VIX (keine Quelle)")
    # Aggregierte Nachrichtenstimmung (nur seriöse, unverdächtige Meldungen)
    items = recent_news(db, inst.id if inst else None, days=7 if inst else 3, limit=60)
    min_cred = min_credibility_for_signals()
    vals, ids = [], []
    for n in items:
        if n.sentiment is None or guard.injection_flags(f"{n.title} {n.summary or ''}"):
            continue
        cred = credibility(n)
        if is_opinion_media(n) or (cred is not None and cred < min_cred):
            continue
        vals.append(n.sentiment)
        ids.append(n.id)
    if vals:
        c.available_inputs += 1
        avg = sum(vals) / len(vals)
        pos = sum(1 for v in vals if v > 0.1) / len(vals) * 100
        c.add(Fact(f"Durchschnittliche Nachrichtenstimmung {de(avg, 2)} aus {len(vals)} seriösen Meldungen "
                   f"({de(pos, 0)} % positiv)", values=[avg, float(len(vals)), pos],
                   evidence={"kind": "calc", "ref": f"news_sentiment:{inst.id if inst else 'market'}:{iso(utcnow())}",
                             "source": "Nachrichtenauswertung", "as_of": utcnow(),
                             "payload": {"mean": avg, "count": len(vals), "positive_pct": pos, "news_ids": ids[:50]}}))
        d = 1 if avg > 0.15 else (-1 if avg < -0.15 else 0)
        c.signals.append(Signal("Nachrichtenstimmung", d, min(1.0, abs(avg) * 1.5), f"Mittel {de(avg, 2)}"))
    else:
        c.missing_data.append("Nachrichtenstimmung (zu wenige seriöse Meldungen)")
    c.assumptions.append("Stimmungsmaße sind Indikatoren, keine Prognosen.")
    return c


def collect_trend_scout(db: Session, inst: Instrument | None = None, scope: str | None = None) -> Collected:
    c = Collected("trend_scout", instrument_id=inst.id if inst else None, scope=scope or (None if inst else "market"),
                  horizon="3m", expected_inputs=1)
    since = utcnow() - timedelta(days=14 if inst else 3)
    rows = list(db.scalars(select(NewsCluster).where(NewsCluster.last_seen >= since)
                           .order_by(NewsCluster.article_count.desc()).limit(200)))
    if inst is not None:
        rows = [r for r in rows if inst.id in (r.instrument_ids or [])]
    rows = rows[:5]
    for r in rows:
        days = max(1.0, (r.last_seen - r.first_seen).total_seconds() / 86400)
        rate = r.article_count / days
        c.add(Fact(f"Themencluster „{(r.title or '')[:120]}“: {r.article_count} Artikel seit "
                   f"{iso(r.first_seen)[:10]} ({de(rate, 1)} je Tag)",
                   values=[float(r.article_count), rate],
                   llm_text=f"Themencluster cluster:{r.id} mit {r.article_count} Artikeln ({de(rate, 1)} je Tag); "
                            "Titel im externen Dokument",
                   evidence={"kind": "news", "ref": f"cluster:{r.id}", "source": "Nachrichtencluster (eigene Auswertung)",
                             "as_of": r.last_seen, "payload": {"title": r.title, "article_count": r.article_count,
                                                               "first_seen": r.first_seen, "last_seen": r.last_seen,
                                                               "rate_per_day": rate}}))
        if not guard.injection_flags(r.title or ""):
            c.untrusted.append({"id": f"cluster:{r.id}", "source": "Nachrichtencluster", "kind": "cluster",
                                "text": (r.title or "") + "\n" + (r.summary or "")[:800]})
    trend_fn = optional("mi.news.read", "trends")
    trends = safe_call(trend_fn, db, limit=5) if trend_fn else None
    if isinstance(trends, list):
        for t in trends[:5]:
            if not isinstance(t, dict) or not t.get("name"):
                continue
            g = t.get("growth_pct")
            txt = f"Aufkommendes Thema „{str(t['name'])[:80]}“" + (f": Wachstum der Erwähnungen {pct(g, 0)}" if g is not None else "")
            c.add(Fact(txt, values=[g] if g is not None else [],
                       llm_text=f"Aufkommendes Thema (Trend Scout){': Wachstum ' + pct(g, 0) if g is not None else ''}",
                       evidence={"kind": "calc", "ref": f"trend:{t.get('id')}", "source": "Trend Scout (F-NEWS)",
                                 "as_of": t.get("as_of"), "payload": t}))
    if c.facts:
        c.available_inputs += 1
    else:
        c.missing_data.append("Themencluster (keine aktuellen Cluster)")
    c.risks.append("Themenstärke misst Berichterstattung, nicht wirtschaftliche Wirkung (Korrelation ≠ Kausalität).")
    return c
