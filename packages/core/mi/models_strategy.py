"""Tabellen des Bereichs Strategien, Backtests, Paper-Trading und Screener (F-STRATEGY).

* Strategieversionen sind `ModelVersion(kind="strategy")` (unveränderlich, Champion/Challenger).
* Backtest-Läufe sind nach Abschluss unveränderlich (Konfigurations-Hash + Daten-Fingerabdruck).
* Paper-Depots sind `portfolios.kind="paper"`; Ausführungen landen als `transactions` (source="paper").
"""
from __future__ import annotations

from datetime import datetime
from decimal import Decimal

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import MONEY, utcnow


class Strategy(Base):
    __tablename__ = "strategies"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(128))
    description: Mapped[str | None] = mapped_column(Text)
    config: Mapped[dict] = mapped_column(JSON, default=dict)  # aktueller Entwurf (validiert)
    latest_version_id: Mapped[int | None] = mapped_column(Integer)  # jüngste ModelVersion
    champion_version_id: Mapped[int | None] = mapped_column(Integer)  # freigegebene ModelVersion
    archived: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class BacktestRun(Base):
    __tablename__ = "backtest_runs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    strategy_id: Mapped[int | None] = mapped_column(Integer, index=True)
    model_version_id: Mapped[int | None] = mapped_column(Integer, index=True)
    kind: Mapped[str] = mapped_column(String(16), default="einzel")  # einzel | validierung
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime)
    status: Mapped[str] = mapped_column(String(12), default="queued")  # queued running done failed
    config: Mapped[dict] = mapped_column(JSON, default=dict)
    config_hash: Mapped[str] = mapped_column(String(64), index=True)
    data_fingerprint: Mapped[str | None] = mapped_column(String(64))
    engine_version: Mapped[str] = mapped_column(String(32))
    job_id: Mapped[int | None] = mapped_column(Integer)
    metrics: Mapped[dict] = mapped_column(JSON, default=dict)
    result: Mapped[dict] = mapped_column(JSON, default=dict)  # Kurven, Trades, Folds, Sensitivität, Warnungen
    warnings: Mapped[list] = mapped_column(JSON, default=list)
    variants_tested: Mapped[int] = mapped_column(Integer, default=1)
    error: Mapped[str | None] = mapped_column(Text)
    duration_ms: Mapped[int | None] = mapped_column(Integer)


class SavedScreen(Base):
    __tablename__ = "saved_screens"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(128))
    definition: Mapped[dict] = mapped_column(JSON, default=dict)  # validierte Filterstruktur
    nl_query: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class PaperAccount(Base):
    """Einstellungen eines virtuellen Depots (Kosten, Ideen-Folgen)."""
    __tablename__ = "paper_accounts"
    portfolio_id: Mapped[int] = mapped_column(ForeignKey("portfolios.id", ondelete="CASCADE"), primary_key=True)
    starting_cash: Mapped[Decimal] = mapped_column(MONEY)
    config: Mapped[dict] = mapped_column(JSON, default=dict)
    # spread_bps slippage_bps fee_fixed fee_bps max_quote_age_minutes risk_fraction max_positions list_kinds
    follow_ideas: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class PaperOrder(Base):
    __tablename__ = "paper_orders"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    portfolio_id: Mapped[int] = mapped_column(ForeignKey("portfolios.id", ondelete="CASCADE"), index=True)
    instrument_id: Mapped[int] = mapped_column(Integer, index=True)
    side: Mapped[str] = mapped_column(String(4))  # buy | sell
    quantity: Mapped[Decimal] = mapped_column(MONEY)
    order_type: Mapped[str] = mapped_column(String(8), default="market")  # market | limit
    limit_price: Mapped[Decimal | None] = mapped_column(MONEY)
    status: Mapped[str] = mapped_column(String(16), default="offen", index=True)
    # offen (Limit nicht erreicht) | wartend (Markt geschlossen) | ausgefuehrt | abgelehnt | storniert
    reason: Mapped[str | None] = mapped_column(Text)
    source: Mapped[str] = mapped_column(String(16), default="manuell")  # manuell | ideen | strategie
    idea_id: Mapped[int | None] = mapped_column(Integer, index=True)
    idem_key: Mapped[str | None] = mapped_column(String(160), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)
    filled_at: Mapped[datetime | None] = mapped_column(DateTime)
    fill_price: Mapped[Decimal | None] = mapped_column(MONEY)  # inkl. Spread/Slippage, Instrumentwährung
    quote_price: Mapped[Decimal | None] = mapped_column(MONEY)  # Referenzkurs bei Ausführung
    fees: Mapped[Decimal | None] = mapped_column(MONEY)  # Basiswährung
    transaction_id: Mapped[int | None] = mapped_column(Integer)
    data: Mapped[dict] = mapped_column(JSON, default=dict)  # Provenienz des Kurses, Idee-Version, Stop/Ziel
