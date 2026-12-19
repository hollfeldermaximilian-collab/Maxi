"""Tabellen des Datenbereichs (F-DATA): Datenabgleich mit dem Markt (mi.data.reconcile).

* `reconcile_runs`     – ein Abgleichslauf (Zeit, Auslöser, Zähler, Zusammenfassung je Prüfung)
* `reconcile_findings` – Einzelergebnisse: Quellen-Kreuzvergleiche (immer) und Abweichungen der
  internen Konsistenzprüfungen (nur Hinweise/Warnungen/Fehler; OK-Ergebnisse nur als Zähler)
"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import utcnow


class ReconcileRun(Base):
    __tablename__ = "reconcile_runs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    started_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime)
    trigger: Mapped[str] = mapped_column(String(32), default="stuendlich")  # stuendlich | boersenschluss | manuell
    status: Mapped[str] = mapped_column(String(16), default="laeuft")  # laeuft | ok | abweichungen | fehler
    checks: Mapped[int] = mapped_column(Integer, default=0)
    ok: Mapped[int] = mapped_column(Integer, default=0)
    notices: Mapped[int] = mapped_column(Integer, default=0)
    warnings: Mapped[int] = mapped_column(Integer, default=0)
    errors: Mapped[int] = mapped_column(Integer, default=0)
    skipped: Mapped[int] = mapped_column(Integer, default=0)
    summary: Mapped[dict] = mapped_column(JSON, default=dict)  # je Prüfung Zähler, Quellen, Übersprung-Gründe


class ReconcileFinding(Base):
    __tablename__ = "reconcile_findings"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("reconcile_runs.id", ondelete="CASCADE"), index=True)
    check: Mapped[str] = mapped_column(String(48), index=True)
    instrument_id: Mapped[int | None] = mapped_column(Integer, index=True)
    ticker: Mapped[str | None] = mapped_column(String(48))
    severity: Mapped[str] = mapped_column(String(12), index=True)  # ok | hinweis | warnung | fehler
    source_a: Mapped[str | None] = mapped_column(String(96))
    value_a: Mapped[float | None] = mapped_column(Float)
    source_b: Mapped[str | None] = mapped_column(String(96))
    value_b: Mapped[float | None] = mapped_column(Float)
    diff_abs: Mapped[float | None] = mapped_column(Float)
    diff_rel: Mapped[float | None] = mapped_column(Float)  # Anteil (0.001 = 0,1 %)
    tolerance: Mapped[float | None] = mapped_column(Float)  # Warnschwelle (gleiche Einheit wie die Differenz)
    as_of: Mapped[datetime | None] = mapped_column(DateTime)  # Bezugszeitpunkt bzw. -tag (UTC)
    message: Mapped[str] = mapped_column(Text)
    details: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
