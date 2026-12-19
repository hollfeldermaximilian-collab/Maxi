"""Jobs des Nachrichtenbereichs (F-NEWS).

* `news.ingest`   – Quellen abrufen (RSS, Finnhub, YouTube, Podcasts, Reddit), je Quelle eigenes Intervall
* `news.company`  – Finnhub-Unternehmensnachrichten für Watchlist/Portfolio
* `news.yahoo`    – Yahoo-Finance-Nachrichten je Aktie (private Seite; Herausgeber werden einzeln bewertet)
* `news.analyze`  – Deduplizierung/Cluster, Klassifikation, Relevanz, Seriosität, Entitäten, Alarme
* `news.trends`   – Trend Scout (Themen-Wachstum, neue Themen ohne Codeänderung)
* `news.graph`    – Unternehmensgraph: Finnhub-Peers, gemeinsame Nennungen (unbestätigt)
* `news.sources`  – Trefferbilanz je Quelle aus ausgewerteten Prognosen (`predictions`, source="quelle")
* `news.cleanup`  – Aufbewahrung (`news.retention_days`)
"""
from __future__ import annotations

from datetime import timedelta

from sqlalchemy import delete, func, select

from ..jobs import Cron, Every, JobContext, OnEvent, enqueue, job
from ..models import News, NewsCluster, utcnow
from ..models_news import NewsThemeObservation
from . import config as news_config
from . import graph, registry, sources, themes
from .pipeline import analyze_pending, watch_set


@job("news.ingest", queue="io", schedule=Every(seconds=180, setting="news"), timeout=240, max_attempts=3,
     description="Nachrichtenquellen abrufen (je Quelle Intervall nach Lizenz/Kontingent)")
def ingest(ctx: JobContext, payload: dict) -> dict:
    res = sources.ingest_all(ctx.db, force=bool(payload.get("force")))
    if res["new"]:
        enqueue(ctx.db, "news.analyze", {"reason": "ingest"},
                idem_key=f"news.analyze@ingest:{utcnow().strftime('%Y-%m-%dT%H:%M')}")
    # Ergebnis ohne lange ID-Liste protokollieren
    return {k: v for k, v in res.items() if k not in ("new_ids",)} | {
        "results": [{k: v for k, v in r.items() if k != "new_ids"} for r in res["results"]][:100]}


@job("news.company", queue="io", schedule=Every(seconds=900), timeout=300, max_attempts=3, provider="finnhub",
     cost_category="daten", description="Unternehmensnachrichten (Finnhub) für Watchlist und Portfolio")
def company(ctx: JobContext, payload: dict) -> dict:
    ids = sorted(watch_set(ctx.db))
    res = sources.company_news(ctx.db, ids)
    if res.get("new"):
        enqueue(ctx.db, "news.analyze", {"reason": "company"},
                idem_key=f"news.analyze@company:{utcnow().strftime('%Y-%m-%dT%H:%M')}")
    res.pop("new_ids", None)
    return res | {"watch": len(ids)}


@job("news.yahoo", queue="io", schedule=Every(seconds=600), timeout=300, max_attempts=2, provider="yahoo_public",
     description="Yahoo-Finance-Nachrichten je Aktie (Watchlist/Portfolio zuerst, dann rotierend alle Aktien)")
def yahoo_news(ctx: JobContext, payload: dict) -> dict:
    from . import yahoo

    watch = watch_set(ctx.db)
    ids = sorted(set(yahoo.default_universe(ctx.db)) | watch)
    res = yahoo.company_news(ctx.db, ids, priority=watch)
    if res.get("new"):
        enqueue(ctx.db, "news.analyze", {"reason": "yahoo"},
                idem_key=f"news.analyze@yahoo:{utcnow().strftime('%Y-%m-%dT%H:%M')}")
    res.pop("new_ids", None)
    return res | {"werte": len(ids), "watch": len(watch)}


@job("news.analyze", queue="analysis", schedule=Every(seconds=300, setting="news_analysis"), timeout=600,
     max_attempts=3, description="Nachrichten analysieren (regelbasiert, KI optional)")
def analyze(ctx: JobContext, payload: dict) -> dict:
    return analyze_pending(ctx.db, limit=payload.get("limit"))


@job("news.trends", queue="analysis", schedule=Every(seconds=1800), timeout=600, max_attempts=2,
     description="Trend Scout: Themencluster, Wachstum, neue Themen")
def trends(ctx: JobContext, payload: dict) -> dict:
    return themes.update_trends(ctx.db)


@job("news.graph", queue="io", schedule=Cron("40 5 * * *"), timeout=900, max_attempts=2, provider="finnhub",
     description="Unternehmensgraph: Anbieter-Peers und gemeinsame Nennungen")
def graph_job(ctx: JobContext, payload: dict) -> dict:
    from ..data import read as dread

    co = graph.update_co_mentions(ctx.db)
    peers_added, calls, errors = 0, 0, 0
    mod = sources.adapter("finnhub")
    if mod is not None and hasattr(mod, "peers") and sources._enabled("finnhub") \
            and sources._secret("FINNHUB_API_KEY"):
        for iid in sorted(watch_set(ctx.db))[: int(payload.get("max_calls", 40))]:
            sym = dread.provider_symbol(ctx.db, iid, "finnhub")
            inst = dread.instrument(ctx.db, iid)
            if not sym and inst is not None and hasattr(mod, "symbol_for"):
                sym = mod.symbol_for(inst.ticker, inst.asset_class, inst.region)
            if not sym:
                continue
            calls += 1
            try:
                peers_added += graph.import_peers(ctx.db, iid, mod.peers(sym), provider="finnhub")
            except Exception as e:  # noqa: BLE001 – einzelne Abrufe dürfen scheitern
                errors += 1
                ctx.log("peers fehlgeschlagen", instrument_id=iid, error=sources.sanitize_error(e))
            ctx.heartbeat()
    return {"co_mention_edges": co, "peer_edges": peers_added, "calls": calls, "errors": errors}


@job("news.sources", queue="analysis", schedule=Every(seconds=3600), timeout=300, max_attempts=2,
     description="Quellenregister: Trefferbilanz und Seriositätswerte aktualisieren")
def source_records(ctx: JobContext, payload: dict) -> dict:
    return registry.update_track_records(ctx.db)


@job("news.reanalyze", queue="analysis", schedule=OnEvent("nach Änderung von Übersteuerungen"), timeout=600,
     max_attempts=2, description="Seriosität/Relevanz jüngerer Meldungen einer Quelle neu berechnen")
def reanalyze(ctx: JobContext, payload: dict) -> dict:
    from .pipeline import analyze as analyze_one
    from .pipeline import make_context

    key = payload.get("source_key")
    days = int(payload.get("days", 14))
    q = select(News).where(News.received_at >= utcnow() - timedelta(days=days))
    if key:
        q = q.where(News.source_key == key)
    ctx_a = make_context(ctx.db)
    count = 0
    for n in ctx.db.scalars(q.order_by(News.received_at).limit(2000)):
        analyze_one(ctx.db, n, ctx_a)
        count += 1
    return {"reanalyzed": count}


@job("news.cleanup", queue="default", schedule=Cron("15 3 * * *"), timeout=600, max_attempts=2,
     description="Aufbewahrung: alte Nachrichten und Themenbeobachtungen löschen")
def cleanup(ctx: JobContext, payload: dict) -> dict:
    from ..models import Prediction

    days = int(news_config.get().get("retention_days", 365))
    cutoff = utcnow() - timedelta(days=days)
    keep = select(Prediction.ref_id).where(Prediction.source == "quelle", Prediction.ref_id.is_not(None))
    res = ctx.db.execute(delete(News).where(News.received_at < cutoff, News.id.not_in(keep))
                         .execution_options(synchronize_session=False))
    used = select(News.cluster_id).where(News.cluster_id.is_not(None)).distinct()
    res_c = ctx.db.execute(delete(NewsCluster).where(NewsCluster.last_seen < cutoff, NewsCluster.id.not_in(used))
                           .execution_options(synchronize_session=False))
    res_o = ctx.db.execute(delete(NewsThemeObservation).where(
        NewsThemeObservation.day < (cutoff - timedelta(days=30)).date()).execution_options(synchronize_session=False))
    remaining = ctx.db.scalar(select(func.count(News.id)))
    return {"news_deleted": res.rowcount or 0, "clusters_deleted": res_c.rowcount or 0,
            "observations_deleted": res_o.rowcount or 0, "remaining": remaining}
