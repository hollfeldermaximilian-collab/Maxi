"""Tabellen des Fachbereichs Makro/Kalender/Berichte (F-MACRO).

Kerntabellen `macro_series`, `macro_observations` und `events` liegen in `mi/models.py`.
Hier: Momentaufnahmen (Regime, Stimmungsradar), institutionelle Daten und Berichte.
"""
from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import JSON, Date, DateTime, Float, Index, Integer, String, Text, UniqueConstraint, event
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import utcnow


class MacroSnapshot(Base):
    """Deterministische Momentaufnahmen (kind: regime | sentiment)."""
    __tablename__ = "macro_snapshots"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[str] = mapped_column(String(16), index=True)
    as_of: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    model_version: Mapped[str] = mapped_column(String(32))
    label: Mapped[str | None] = mapped_column(String(32))
    value: Mapped[float | None] = mapped_column(Float)
    coverage: Mapped[float | None] = mapped_column(Float)
    inputs_hash: Mapped[str | None] = mapped_column(String(64))
    data: Mapped[dict] = mapped_column(JSON, default=dict)


class InstitutionalHolding(Base):
    """13F-Bestand eines meldepflichtigen Investors zu einem Stichtag (Quartalsende)."""
    __tablename__ = "institutional_holdings"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    filer_cik: Mapped[str] = mapped_column(String(16), index=True)
    filer_name: Mapped[str] = mapped_column(String(255))
    instrument_id: Mapped[int | None] = mapped_column(Integer, index=True)
    issuer: Mapped[str] = mapped_column(String(255))
    cusip: Mapped[str | None] = mapped_column(String(16))
    report_period: Mapped[date] = mapped_column(Date)  # Stichtag (Quartalsende)
    filed_at: Mapped[datetime | None] = mapped_column(DateTime)  # Berichts-/Einreichungsdatum
    shares: Mapped[float | None] = mapped_column(Float)
    value_usd: Mapped[float | None] = mapped_column(Float)
    put_call: Mapped[str | None] = mapped_column(String(8))
    provider: Mapped[str] = mapped_column(String(32))
    source_ref: Mapped[str | None] = mapped_column(String(255))  # z. B. Accession-Nr.
    received_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    __table_args__ = (
        UniqueConstraint("filer_cik", "report_period", "cusip", "put_call", "source_ref", name="uq_inst_holding"),
        Index("ix_inst_holding_period", "filer_cik", "report_period"),
    )


class InsiderTransaction(Base):
    """Insidergeschäft (SEC Form 4 oder Anbieter), mit Melde- und Geschäftsdatum."""
    __tablename__ = "insider_transactions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    uid: Mapped[str] = mapped_column(String(64), unique=True)
    instrument_id: Mapped[int | None] = mapped_column(Integer, index=True)
    symbol: Mapped[str | None] = mapped_column(String(32))
    insider_name: Mapped[str] = mapped_column(String(255))
    role: Mapped[str | None] = mapped_column(String(128))
    transaction_date: Mapped[date | None] = mapped_column(Date, index=True)
    filed_at: Mapped[datetime | None] = mapped_column(DateTime)
    code: Mapped[str | None] = mapped_column(String(8))  # P Kauf, S Verkauf, A Zuteilung, M Ausübung …
    shares: Mapped[float | None] = mapped_column(Float)
    price: Mapped[float | None] = mapped_column(Float)
    value: Mapped[float | None] = mapped_column(Float)
    currency: Mapped[str | None] = mapped_column(String(8))
    provider: Mapped[str] = mapped_column(String(32))
    source_ref: Mapped[str | None] = mapped_column(String(255))
    received_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class Report(Base):
    """Unveränderlicher Bericht. Pro (Art, Periode) genau einer (idem_key eindeutig)."""
    __tablename__ = "reports"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[str] = mapped_column(String(16), index=True)  # morgen mittag schluss woche monat quartal portfolio
    idem_key: Mapped[str] = mapped_column(String(96), unique=True)
    title: Mapped[str] = mapped_column(String(255))
    period_start: Mapped[date] = mapped_column(Date)
    period_end: Mapped[date] = mapped_column(Date)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    as_of: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    summary: Mapped[str | None] = mapped_column(Text)  # deterministische Kurzfassung
    sections: Mapped[list] = mapped_column(JSON, default=list)
    sources: Mapped[list] = mapped_column(JSON, default=list)
    narrative: Mapped[str | None] = mapped_column(Text)  # optionale KI-Erzählung (gekennzeichnet)
    narrative_meta: Mapped[dict] = mapped_column(JSON, default=dict)
    model_version: Mapped[str] = mapped_column(String(32))
    data: Mapped[dict] = mapped_column(JSON, default=dict)


class ImmutableReportError(RuntimeError):
    pass


@event.listens_for(Report, "before_update")
def _reports_are_immutable(mapper, connection, target):  # pragma: no cover - Schutzmechanismus
    raise ImmutableReportError("Berichte sind unveränderlich – bitte neuen Bericht erzeugen")
