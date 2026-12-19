"""Tabellen des Bereichs F-INSTRUMENT (Technik-/Fundament-Snapshots, gespeicherte DCF-Modelle)."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import utcnow


class TechnicalSnapshot(Base):
    """Zwischengespeicherter Technik-Snapshot je Instrument und Zeitrahmen (für Listen/Screener)."""
    __tablename__ = "technical_snapshots"
    instrument_id: Mapped[int] = mapped_column(ForeignKey("instruments.id", ondelete="CASCADE"), primary_key=True)
    timeframe: Mapped[str] = mapped_column(String(4), primary_key=True)
    as_of: Mapped[datetime | None] = mapped_column(DateTime)  # Zeitstempel der letzten Kerze
    computed_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    lib_version: Mapped[str] = mapped_column(String(16))
    entry_status: Mapped[str | None] = mapped_column(String(24))
    data: Mapped[dict] = mapped_column(JSON, default=dict)


class FundamentalSnapshot(Base):
    __tablename__ = "fundamental_snapshots"
    instrument_id: Mapped[int] = mapped_column(ForeignKey("instruments.id", ondelete="CASCADE"), primary_key=True)
    computed_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    data: Mapped[dict] = mapped_column(JSON, default=dict)


class DcfModel(Base):
    """Vom Nutzer gespeicherte DCF-Annahmen samt Ergebnis (unveränderlich je Speicherung)."""
    __tablename__ = "dcf_models"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    instrument_id: Mapped[int] = mapped_column(ForeignKey("instruments.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(128))
    note: Mapped[str | None] = mapped_column(Text)
    inputs: Mapped[dict] = mapped_column(JSON, default=dict)
    result: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
