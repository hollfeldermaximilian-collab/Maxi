"""Tabellen des Bereichs Alerts/Watchlists (F-ALERTS).

Watchlist-Optionen liegen in einer eigenen Tabelle, weil die Kerntabelle
`watchlists` keine JSON-Spalte besitzt. Alarmregeln für Watchlist-Werte werden
als *verwaltete* Zeilen in `alert_rules` angelegt (params.managed_by =
"watchlist:<id>"), damit es genau EINE Regel-Engine gibt und jeder Alarm
nachvollziehbar und abschaltbar bleibt.
"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, Text
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import utcnow


class WatchlistSettings(Base):
    __tablename__ = "watchlist_settings"
    watchlist_id: Mapped[int] = mapped_column(ForeignKey("watchlists.id", ondelete="CASCADE"), primary_key=True)
    description: Mapped[str | None] = mapped_column(Text)
    # notify_target, notify_news, news_min_relevance, notify_score, score_points, notify_signals,
    # earnings_reminder_days, auto_analysis, priority, channels
    options: Mapped[dict] = mapped_column(JSON, default=dict)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class AlertEngineState(Base):
    """Globaler Zustand der Engine (z. B. zuletzt verarbeitete Stream-Sequenz, Frühwarn-Zustände)."""
    __tablename__ = "alert_engine_state"
    key: Mapped[str] = mapped_column(Text, primary_key=True)
    value: Mapped[dict] = mapped_column(JSON, default=dict)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)
    version: Mapped[int] = mapped_column(Integer, default=0)
