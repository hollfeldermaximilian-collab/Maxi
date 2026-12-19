"""Tabellen des Bereichs Portfolio/Risiko (F-PORTFOLIO).

* `tax_rules` – datierte, editierbare Steuerregeln (Sätze, Pauschbeträge,
  Teilfreistellungen, Basiszins je Jahr). Nur sicher bekannte Werte werden
  vorbelegt; fehlende Jahre muss der Nutzer eintragen.
* `portfolio_import_files` – Rohinhalt einer CSV-Datei je Import-Batch, damit
  Vorschau und Übernahme identisch geparst werden (Rollback über import_batch_id).
"""
from __future__ import annotations

from datetime import date, datetime

from sqlalchemy import Date, DateTime, ForeignKey, Integer, Numeric, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import utcnow


class TaxRule(Base):
    __tablename__ = "tax_rules"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    key: Mapped[str] = mapped_column(String(64), index=True)
    # basiszins | kapest_rate | soli_rate | sparer_pauschbetrag_single | sparer_pauschbetrag_joint
    # teilfreistellung_<fondsart>
    valid_from: Mapped[date] = mapped_column(Date)
    valid_to: Mapped[date | None] = mapped_column(Date)
    value: Mapped[float] = mapped_column(Numeric(18, 8))
    source: Mapped[str | None] = mapped_column(String(255))
    note: Mapped[str | None] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)
    __table_args__ = (UniqueConstraint("key", "valid_from", name="uq_tax_rule"),)


class PortfolioImportFile(Base):
    __tablename__ = "portfolio_import_files"
    batch_id: Mapped[int] = mapped_column(ForeignKey("import_batches.id", ondelete="CASCADE"), primary_key=True)
    content: Mapped[str] = mapped_column(Text)
    encoding: Mapped[str] = mapped_column(String(24))
    delimiter: Mapped[str] = mapped_column(String(4))
    decimal: Mapped[str] = mapped_column(String(2))
    date_format: Mapped[str | None] = mapped_column(String(24))
