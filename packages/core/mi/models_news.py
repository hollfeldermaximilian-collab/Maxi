"""Tabellen des Bereichs Nachrichten (F-NEWS): Unternehmensgraph, Trend Scout, Feed-Zustand.

* Kanten des Unternehmensgraphs tragen Typ, Quelle, Gültigkeit und Unsicherheit.
  Nachrichten-Ko-Nennungen sind immer `status="unbestaetigt"` und werden nie als
  Tatsache dargestellt (Kap. 11).
* Themen des Trend Scouts sind Daten, nicht Code: neue Themen entstehen zur Laufzeit.
"""
from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import JSON, Boolean, Date, DateTime, Float, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import utcnow

GRAPH_RELATIONS = ("competitor", "customer", "supplier", "subsidiary", "partner", "country", "commodity", "co_mention")
GRAPH_RELATION_LABELS = {
    "competitor": "Wettbewerber",
    "customer": "Kunde",
    "supplier": "Lieferant",
    "subsidiary": "Tochter",
    "partner": "Partner",
    "country": "Land",
    "commodity": "Rohstoff",
    "co_mention": "gemeinsame Nennung",
}


class GraphEdge(Base):
    """Gerichtete Beziehung: src steht in Beziehung `relation` zu dst.

    Beispiel supplier: src=TSMC, dst=Apple -> "TSMC ist Lieferant von Apple".
    Für Länder/Rohstoffe ist dst_instrument_id leer und dst_label gesetzt.
    """
    __tablename__ = "graph_edges"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    src_instrument_id: Mapped[int] = mapped_column(Integer, index=True)
    dst_instrument_id: Mapped[int | None] = mapped_column(Integer, index=True)
    dst_label: Mapped[str | None] = mapped_column(String(128))
    relation: Mapped[str] = mapped_column(String(16), index=True)
    status: Mapped[str] = mapped_column(String(16), default="unbestaetigt")  # bestaetigt | unbestaetigt
    origin: Mapped[str] = mapped_column(String(16), default="manuell")  # anbieter | manuell | nachrichten
    source: Mapped[str] = mapped_column(String(128))  # z. B. "Finnhub peers", "Geschäftsbericht 2025", "Nachrichten"
    source_ref: Mapped[str | None] = mapped_column(Text)  # URL / Dokumentverweis
    uncertainty: Mapped[float] = mapped_column(Float, default=0.5)  # 0 = sicher … 1 = völlig unsicher
    valid_from: Mapped[date | None] = mapped_column(Date)
    valid_to: Mapped[date | None] = mapped_column(Date)
    evidence: Mapped[list] = mapped_column(JSON, default=list)  # z. B. ["news:12", "news:15"]
    note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)
    __table_args__ = (
        UniqueConstraint("src_instrument_id", "dst_instrument_id", "dst_label", "relation", "origin",
                         name="uq_graph_edge"),
    )


class NewsTheme(Base):
    """Thema des Trend Scouts (Startthema oder dynamisch entdeckt)."""
    __tablename__ = "news_themes"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    key: Mapped[str] = mapped_column(String(96), unique=True, index=True)
    label: Mapped[str] = mapped_column(String(160))
    seed: Mapped[bool] = mapped_column(Boolean, default=False)  # vordefiniertes Startthema
    terms: Mapped[list] = mapped_column(JSON, default=list)  # Suchbegriffe (Kleinbuchstaben)
    status: Mapped[str] = mapped_column(String(16), default="aufkommend")  # aufkommend wachsend stabil abklingend ruhend
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    first_seen: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_seen: Mapped[datetime | None] = mapped_column(DateTime)
    article_count_7d: Mapped[int] = mapped_column(Integer, default=0)
    article_count_prev_7d: Mapped[int] = mapped_column(Integer, default=0)
    growth: Mapped[float | None] = mapped_column(Float)  # Verhältnis 7 Tage / vorige 7 Tage
    sentiment_avg: Mapped[float | None] = mapped_column(Float)
    data: Mapped[dict] = mapped_column(JSON, default=dict)  # Unternehmen, Gegenargumente, Begriffe, Entdeckung
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class NewsThemeObservation(Base):
    """Tageszählung je Thema (Zeitreihe für Clusterwachstum)."""
    __tablename__ = "news_theme_observations"
    theme_id: Mapped[int] = mapped_column(Integer, primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    article_count: Mapped[int] = mapped_column(Integer, default=0)
    sentiment_avg: Mapped[float | None] = mapped_column(Float)
    instrument_ids: Mapped[list] = mapped_column(JSON, default=list)


class NewsFeedState(Base):
    """Abrufzustand je Nachrichtenquelle (für Konfigurations- und Fehleranzeige)."""
    __tablename__ = "news_feed_state"
    key: Mapped[str] = mapped_column(String(160), primary_key=True)  # z. B. "rss:https://…" oder "finnhub:general"
    name: Mapped[str] = mapped_column(String(160))
    provider: Mapped[str] = mapped_column(String(32))
    license: Mapped[str | None] = mapped_column(String(32))
    last_fetch_at: Mapped[datetime | None] = mapped_column(DateTime)
    last_ok_at: Mapped[datetime | None] = mapped_column(DateTime)
    items_last: Mapped[int] = mapped_column(Integer, default=0)
    items_new_last: Mapped[int] = mapped_column(Integer, default=0)
    error: Mapped[str | None] = mapped_column(Text)
    consecutive_errors: Mapped[int] = mapped_column(Integer, default=0)


class NewsSource(Base):
    """Quellenregister: Seriosität, Trefferbilanz und manuelle Übersteuerung je Quelle (§10)."""
    __tablename__ = "news_sources"
    source_key: Mapped[str] = mapped_column(String(160), primary_key=True)  # "domain:reuters.com", "youtube:UC…"
    name: Mapped[str | None] = mapped_column(String(160))
    media_type: Mapped[str | None] = mapped_column(String(16))
    provider: Mapped[str | None] = mapped_column(String(32))
    score: Mapped[float | None] = mapped_column(Float)  # Quellen-Seriosität 0..100 (ohne artikelbezogene Faktoren)
    label: Mapped[str | None] = mapped_column(String(16))  # hoch mittel niedrig unbekannt
    factors: Mapped[list] = mapped_column(JSON, default=list)
    avg_article_score: Mapped[float | None] = mapped_column(Float)
    override_score: Mapped[float | None] = mapped_column(Float)
    note: Mapped[str | None] = mapped_column(Text)
    articles: Mapped[int] = mapped_column(Integer, default=0)
    predictions_total: Mapped[int] = mapped_column(Integer, default=0)  # ausgewertete Kursaussagen
    hits: Mapped[int] = mapped_column(Integer, default=0)
    misses: Mapped[int] = mapped_column(Integer, default=0)
    open_predictions: Mapped[int] = mapped_column(Integer, default=0)
    hit_rate: Mapped[float | None] = mapped_column(Float)
    first_seen: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_seen: Mapped[datetime | None] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)
