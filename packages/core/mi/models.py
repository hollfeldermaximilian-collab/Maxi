"""Datenmodell (Pflichtenheft Kap. 05).

Konventionen
* Alle Zeitstempel sind naive UTC-Werte (`utcnow()`).
* Geldbeträge in Portfolio/Transaktionen als Numeric (Decimal).
* Marktdaten tragen Provenienz: provider, event_time, received_at, revision,
  license, quality_flags.
* Makrodaten werden nach Datenstand (vintage) versioniert – Revisionen
  überschreiben keine historischen Informationsstände.
* Ideen/Prognosen/Analysen sind unveränderlich versioniert.
* Neue Tabellen eines Fachbereichs gehören in `mi/models_<bereich>.py`
  (siehe docs/CONTRACTS.md) und werden über `mi.models_all` registriert.
"""
from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base

MONEY = Numeric(24, 8)
# BIGINT-Autoincrement, das auch unter SQLite funktioniert (dort INTEGER PRIMARY KEY)
BIGID = BigInteger().with_variant(Integer, "sqlite")


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


# =========================================================================== Benutzer & Sicherheit
class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    username: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    email: Mapped[str | None] = mapped_column(String(255), unique=True, index=True)  # immer kleingeschrieben
    password_hash: Mapped[str] = mapped_column(String(255))  # Argon2id
    role: Mapped[str] = mapped_column(String(16), default="owner")  # owner | admin | user (| viewer, alt)
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime)
    terms_version: Mapped[str | None] = mapped_column(String(16))  # zugestimmte Nutzungsbedingungen
    privacy_version: Mapped[str | None] = mapped_column(String(16))  # zur Kenntnis genommene Datenschutzhinweise
    consented_at: Mapped[datetime | None] = mapped_column(DateTime)
    totp_secret: Mapped[str | None] = mapped_column(String(255))  # verschlüsselt
    totp_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    prefs: Mapped[dict] = mapped_column(JSON, default=dict)  # Dashboard, Theme, Risikotoleranz, Horizonte …
    failed_logins: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime)
    password_changed_at: Mapped[datetime | None] = mapped_column(DateTime)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime)


class UserSession(Base):
    __tablename__ = "sessions"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)  # SHA-256 des Session-Tokens
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    csrf_token: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    idle_expires_at: Mapped[datetime] = mapped_column(DateTime)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    ip: Mapped[str | None] = mapped_column(String(64))
    user_agent: Mapped[str | None] = mapped_column(String(255))
    mfa_passed: Mapped[bool] = mapped_column(Boolean, default=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime)


class RecoveryCode(Base):
    __tablename__ = "recovery_codes"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    code_hash: Mapped[str] = mapped_column(String(255))
    used_at: Mapped[datetime | None] = mapped_column(DateTime)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class AuditEvent(Base):
    __tablename__ = "audit_events"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    user_id: Mapped[int | None] = mapped_column(Integer, index=True)
    action: Mapped[str] = mapped_column(String(64), index=True)  # login.ok login.fail settings.change key.set …
    target: Mapped[str | None] = mapped_column(String(255))
    ip: Mapped[str | None] = mapped_column(String(64))
    details: Mapped[dict] = mapped_column(JSON, default=dict)  # niemals Geheimnisse


class AppSetting(Base):
    __tablename__ = "app_settings"
    key: Mapped[str] = mapped_column(String(128), primary_key=True)
    value: Mapped[dict | list | str | int | float | bool | None] = mapped_column(JSON)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class PushSubscription(Base):
    __tablename__ = "push_subscriptions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    endpoint: Mapped[str] = mapped_column(Text, unique=True)
    p256dh: Mapped[str] = mapped_column(String(255))
    auth: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# =========================================================================== Instrumentenstamm
class Venue(Base):
    __tablename__ = "venues"
    mic: Mapped[str] = mapped_column(String(16), primary_key=True)  # z. B. XETR, XNYS, XLON
    name: Mapped[str] = mapped_column(String(128))
    timezone: Mapped[str] = mapped_column(String(48))
    open_time: Mapped[str] = mapped_column(String(5))  # "09:00" lokal
    close_time: Mapped[str] = mapped_column(String(5))
    lunch: Mapped[list | None] = mapped_column(JSON)  # ["11:30","12:30"]
    pre_open: Mapped[str | None] = mapped_column(String(5))
    post_close: Mapped[str | None] = mapped_column(String(5))
    holidays: Mapped[list] = mapped_column(JSON, default=list)  # ["2026-12-24", …]
    reference_instrument_id: Mapped[int | None] = mapped_column(Integer)
    meta: Mapped[dict] = mapped_column(JSON, default=dict)


class Instrument(Base):
    __tablename__ = "instruments"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)  # interne ID
    ticker: Mapped[str] = mapped_column(String(48), index=True)  # Anzeige-Ticker, z. B. SAP.DE
    name: Mapped[str] = mapped_column(String(255))
    asset_class: Mapped[str] = mapped_column(String(16), index=True)
    # stock etf fund index crypto commodity fx bond rate volatility
    isin: Mapped[str | None] = mapped_column(String(12), index=True)
    mic: Mapped[str | None] = mapped_column(ForeignKey("venues.mic"))
    currency: Mapped[str | None] = mapped_column(String(8))
    country: Mapped[str | None] = mapped_column(String(64))
    region: Mapped[str | None] = mapped_column(String(32))
    sector: Mapped[str | None] = mapped_column(String(64), index=True)
    industry: Mapped[str | None] = mapped_column(String(128))
    memberships: Mapped[list] = mapped_column(JSON, default=list)  # ["DAX", "EURO STOXX 50"]
    meta: Mapped[dict] = mapped_column(JSON, default=dict)  # Kategorie, Einheit, TER …
    active: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)
    __table_args__ = (UniqueConstraint("ticker", name="uq_instrument_ticker"),)


class InstrumentSymbol(Base):
    """Zeitabhängige Anbieter-Symbole (Tickerwechsel)."""
    __tablename__ = "instrument_symbols"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    instrument_id: Mapped[int] = mapped_column(ForeignKey("instruments.id", ondelete="CASCADE"), index=True)
    provider: Mapped[str] = mapped_column(String(32))
    symbol: Mapped[str] = mapped_column(String(64))
    valid_from: Mapped[date | None] = mapped_column(Date)
    valid_to: Mapped[date | None] = mapped_column(Date)
    __table_args__ = (UniqueConstraint("provider", "symbol", "valid_from", name="uq_symbol_provider"),
                      Index("ix_symbol_lookup", "provider", "symbol"))


# =========================================================================== Marktdaten (mit Provenienz)
class Quote(Base):
    """Letzter gültiger Kurs je Instrument (aus validierten Ticks/Bars)."""
    __tablename__ = "quotes"
    instrument_id: Mapped[int] = mapped_column(ForeignKey("instruments.id", ondelete="CASCADE"), primary_key=True)
    price: Mapped[float | None] = mapped_column(Float)
    reference_close: Mapped[float | None] = mapped_column(Float)  # definierter Referenzschluss
    reference_date: Mapped[date | None] = mapped_column(Date)
    change: Mapped[float | None] = mapped_column(Float)
    change_pct: Mapped[float | None] = mapped_column(Float)
    open: Mapped[float | None] = mapped_column(Float)
    day_high: Mapped[float | None] = mapped_column(Float)
    day_low: Mapped[float | None] = mapped_column(Float)
    volume: Mapped[float | None] = mapped_column(Float)
    avg_volume_20d: Mapped[float | None] = mapped_column(Float)
    market_cap: Mapped[float | None] = mapped_column(Float)
    high_52w: Mapped[float | None] = mapped_column(Float)
    low_52w: Mapped[float | None] = mapped_column(Float)
    bid: Mapped[float | None] = mapped_column(Float)
    ask: Mapped[float | None] = mapped_column(Float)
    currency: Mapped[str | None] = mapped_column(String(8))
    provider: Mapped[str | None] = mapped_column(String(32))
    event_time: Mapped[datetime | None] = mapped_column(DateTime)  # Zeitpunkt des Kurses an der Börse
    received_at: Mapped[datetime | None] = mapped_column(DateTime)  # Empfangszeit
    delay_minutes: Mapped[int | None] = mapped_column(Integer)  # laut Anbieter-Entitlement
    license: Mapped[str | None] = mapped_column(String(32))  # licensed public unofficial demo
    market_state: Mapped[str | None] = mapped_column(String(16))  # open closed pre post auction
    quality_flags: Mapped[list] = mapped_column(JSON, default=list)
    seq: Mapped[int] = mapped_column(BigInteger, default=0)  # Stream-Sequenz der letzten Änderung


class Bar(Base):
    __tablename__ = "bars"
    instrument_id: Mapped[int] = mapped_column(ForeignKey("instruments.id", ondelete="CASCADE"), primary_key=True)
    interval: Mapped[str] = mapped_column(String(4), primary_key=True)  # 1m 5m 15m 1h 1d 1wk 1mo
    ts: Mapped[datetime] = mapped_column(DateTime, primary_key=True)  # Beginn der Kerze (UTC)
    open: Mapped[float | None] = mapped_column(Float)
    high: Mapped[float | None] = mapped_column(Float)
    low: Mapped[float | None] = mapped_column(Float)
    close: Mapped[float] = mapped_column(Float)
    adj_close: Mapped[float | None] = mapped_column(Float)  # für historische Renditen (Dividenden/Splits)
    volume: Mapped[float | None] = mapped_column(Float)
    complete: Mapped[bool] = mapped_column(Boolean, default=True)  # unvollständige Kerze = False
    provider: Mapped[str | None] = mapped_column(String(32))
    received_at: Mapped[datetime | None] = mapped_column(DateTime)
    revision: Mapped[int] = mapped_column(Integer, default=0)
    license: Mapped[str | None] = mapped_column(String(32))
    quality_flags: Mapped[list] = mapped_column(JSON, default=list)


class CorporateAction(Base):
    __tablename__ = "corporate_actions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    instrument_id: Mapped[int] = mapped_column(ForeignKey("instruments.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(16))  # dividend split ticker_change spinoff
    ex_date: Mapped[date] = mapped_column(Date)
    pay_date: Mapped[date | None] = mapped_column(Date)
    value: Mapped[float | None] = mapped_column(Float)  # Dividende je Aktie bzw. Split-Faktor (neu/alt)
    currency: Mapped[str | None] = mapped_column(String(8))
    details: Mapped[dict] = mapped_column(JSON, default=dict)
    provider: Mapped[str | None] = mapped_column(String(32))
    received_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    __table_args__ = (UniqueConstraint("instrument_id", "kind", "ex_date", name="uq_corp_action"),)


class Fundamental(Base):
    """Kennzahlen im Langformat, point-in-time (filed_at) und mit Revisionen."""
    __tablename__ = "fundamentals"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    instrument_id: Mapped[int] = mapped_column(ForeignKey("instruments.id", ondelete="CASCADE"))
    metric: Mapped[str] = mapped_column(String(64))  # revenue net_income fcf total_debt shares_diluted eps …
    period: Mapped[str] = mapped_column(String(16))  # FY2025, Q3-2025, TTM, LATEST
    period_end: Mapped[date | None] = mapped_column(Date)
    value: Mapped[float | None] = mapped_column(Float)
    unit: Mapped[str | None] = mapped_column(String(16))  # EUR USD shares pct ratio
    filed_at: Mapped[datetime | None] = mapped_column(DateTime)  # Veröffentlichung (point-in-time)
    provider: Mapped[str] = mapped_column(String(32))
    source_ref: Mapped[str | None] = mapped_column(String(255))  # z. B. SEC accession no.
    received_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    revision: Mapped[int] = mapped_column(Integer, default=0)
    __table_args__ = (UniqueConstraint("instrument_id", "metric", "period", "provider", "revision", name="uq_fundamental"),
                      Index("ix_fund_lookup", "instrument_id", "metric", "period_end"))


class CompanyProfile(Base):
    __tablename__ = "company_profiles"
    instrument_id: Mapped[int] = mapped_column(ForeignKey("instruments.id", ondelete="CASCADE"), primary_key=True)
    description: Mapped[str | None] = mapped_column(Text)
    website: Mapped[str | None] = mapped_column(String(255))
    employees: Mapped[int | None] = mapped_column(Integer)
    ipo_date: Mapped[date | None] = mapped_column(Date)
    management: Mapped[list] = mapped_column(JSON, default=list)
    data: Mapped[dict] = mapped_column(JSON, default=dict)  # Analystenziele, Empfehlungen, Peers …
    provider: Mapped[str | None] = mapped_column(String(32))
    received_at: Mapped[datetime | None] = mapped_column(DateTime)


class Quarantine(Base):
    """Widersprüchliche oder unplausible Daten – keine Analyse darauf."""
    __tablename__ = "quarantine"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    instrument_id: Mapped[int | None] = mapped_column(Integer, index=True)
    kind: Mapped[str] = mapped_column(String(24))  # quote bar fundamental macro news
    provider: Mapped[str | None] = mapped_column(String(32))
    reason: Mapped[str] = mapped_column(String(255))
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime)
    resolution: Mapped[str | None] = mapped_column(String(255))


# =========================================================================== Nachrichten & Evidenz
class News(Base):
    __tablename__ = "news"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    uid: Mapped[str] = mapped_column(String(64), unique=True, index=True)  # Hash der normierten URL
    url: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)
    summary: Mapped[str | None] = mapped_column(Text)
    source: Mapped[str | None] = mapped_column(String(128))  # Herausgeber / Kanal
    source_key: Mapped[str | None] = mapped_column(String(160), index=True)  # z. B. "domain:reuters.com", "youtube:UC…"
    provider: Mapped[str | None] = mapped_column(String(32))  # Feed/API: rss finnhub youtube podcast reddit …
    media_type: Mapped[str | None] = mapped_column(String(16))
    # offiziell pressemitteilung agentur artikel fachmedium blog newsletter podcast video forum social
    author: Mapped[str | None] = mapped_column(String(160))
    credibility: Mapped[float | None] = mapped_column(Float)  # Seriosität 0..100 (siehe mi.news.credibility)
    credibility_label: Mapped[str | None] = mapped_column(String(16))  # hoch mittel niedrig unbekannt
    credibility_factors: Mapped[dict] = mapped_column(JSON, default=dict)
    license: Mapped[str | None] = mapped_column(String(32))
    language: Mapped[str | None] = mapped_column(String(8))
    published_at: Mapped[datetime | None] = mapped_column(DateTime, index=True)
    received_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    instrument_ids: Mapped[list] = mapped_column(JSON, default=list)
    sectors: Mapped[list] = mapped_column(JSON, default=list)
    topics: Mapped[list] = mapped_column(JSON, default=list)
    sentiment: Mapped[float | None] = mapped_column(Float)  # -1 … +1
    sentiment_label: Mapped[str | None] = mapped_column(String(16))  # positiv neutral negativ
    relevance: Mapped[float | None] = mapped_column(Float)  # 0 … 1
    relevance_factors: Mapped[dict] = mapped_column(JSON, default=dict)  # Neuigkeit, Exposition, Glaubwürdigkeit, Größe
    info_type: Mapped[str | None] = mapped_column(String(16))  # bestaetigt geruecht meinung prognose
    impact: Mapped[str | None] = mapped_column(Text)
    ai_summary: Mapped[str | None] = mapped_column(Text)
    analyzed_by: Mapped[str | None] = mapped_column(String(32))  # regel | modell:<version>
    cluster_id: Mapped[int | None] = mapped_column(Integer, index=True)


class NewsCluster(Base):
    __tablename__ = "news_clusters"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    title: Mapped[str] = mapped_column(Text)
    first_seen: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_seen: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    article_count: Mapped[int] = mapped_column(Integer, default=1)
    instrument_ids: Mapped[list] = mapped_column(JSON, default=list)
    summary: Mapped[str | None] = mapped_column(Text)
    data: Mapped[dict] = mapped_column(JSON, default=dict)


class Evidence(Base):
    """Abrufbare Belege für jede Tatsachenbehauptung einer Analyse."""
    __tablename__ = "evidence"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[str] = mapped_column(String(24))  # quote bar fundamental news macro event calc
    ref: Mapped[str | None] = mapped_column(String(255))  # z. B. "news:123", "fundamental:revenue:FY2025"
    source: Mapped[str] = mapped_column(String(128))  # Anbieter / Herausgeber
    url: Mapped[str | None] = mapped_column(Text)
    as_of: Mapped[datetime | None] = mapped_column(DateTime)  # Datum der Tatsache
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    payload: Mapped[dict] = mapped_column(JSON, default=dict)


# =========================================================================== Makro & Termine
class MacroSeries(Base):
    __tablename__ = "macro_series"
    series_id: Mapped[str] = mapped_column(String(96), primary_key=True)  # z. B. FRED:CPIAUCSL
    name: Mapped[str] = mapped_column(String(255))
    unit: Mapped[str | None] = mapped_column(String(64))
    provider: Mapped[str] = mapped_column(String(32))
    frequency: Mapped[str | None] = mapped_column(String(16))
    region: Mapped[str | None] = mapped_column(String(32))
    category: Mapped[str | None] = mapped_column(String(32))  # inflation labor growth rates pmi confidence debt recession curve fx commodity
    transform: Mapped[str | None] = mapped_column(String(16))  # level yoy
    updated_at: Mapped[datetime | None] = mapped_column(DateTime)
    meta: Mapped[dict] = mapped_column(JSON, default=dict)


class MacroObservation(Base):
    """Beobachtungen mit Datenstand – Revisionen erzeugen neue Zeilen."""
    __tablename__ = "macro_observations"
    series_id: Mapped[str] = mapped_column(ForeignKey("macro_series.series_id", ondelete="CASCADE"), primary_key=True)
    ref_date: Mapped[date] = mapped_column(Date, primary_key=True)  # Bezugsperiode
    vintage: Mapped[date] = mapped_column(Date, primary_key=True)  # Datenstand (erstmals so gesehen)
    value: Mapped[float] = mapped_column(Float)
    released_at: Mapped[datetime | None] = mapped_column(DateTime)  # Veröffentlichungszeit, falls bekannt
    received_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    provider: Mapped[str | None] = mapped_column(String(32))


class Event(Base):
    """Wirtschafts- und Unternehmenskalender."""
    __tablename__ = "events"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    uid: Mapped[str] = mapped_column(String(160), unique=True, index=True)
    kind: Mapped[str] = mapped_column(String(24), index=True)
    # earnings dividend agm central_bank inflation labor macro ipo split
    starts_at: Mapped[datetime | None] = mapped_column(DateTime, index=True)  # UTC, falls Uhrzeit bekannt
    date: Mapped[date] = mapped_column(Date, index=True)  # lokales Datum des Ereignisses
    time_known: Mapped[bool] = mapped_column(Boolean, default=False)
    timezone: Mapped[str | None] = mapped_column(String(48))
    instrument_id: Mapped[int | None] = mapped_column(Integer, index=True)
    country: Mapped[str | None] = mapped_column(String(32))
    title: Mapped[str] = mapped_column(String(255))
    consensus: Mapped[float | None] = mapped_column(Float)
    actual: Mapped[float | None] = mapped_column(Float)
    previous: Mapped[float | None] = mapped_column(Float)
    unit: Mapped[str | None] = mapped_column(String(32))
    relevance: Mapped[int] = mapped_column(Integer, default=1)  # 1 gering … 3 hoch
    relevance_reason: Mapped[str | None] = mapped_column(String(255))
    provider: Mapped[str | None] = mapped_column(String(32))
    received_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    late: Mapped[bool] = mapped_column(Boolean, default=False)  # verspätete Meldung
    data: Mapped[dict] = mapped_column(JSON, default=dict)


# =========================================================================== Analysen, Scores, Rankings
class ModelVersion(Base):
    """Versionen von Score-Gewichten, Ranking-Regeln, Prognosemodellen, Prompts, Indikator-Bibliothek."""
    __tablename__ = "model_versions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[str] = mapped_column(String(32), index=True)  # score ranking forecast prompt indicators llm
    version: Mapped[str] = mapped_column(String(32))
    params: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(16), default="champion")  # champion challenger retired
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    created_by: Mapped[int | None] = mapped_column(Integer)
    note: Mapped[str | None] = mapped_column(Text)
    comparison: Mapped[dict] = mapped_column(JSON, default=dict)  # dokumentierter Vergleich vor Freigabe
    __table_args__ = (UniqueConstraint("kind", "version", name="uq_model_version"),)


class Signal(Base):
    __tablename__ = "signals"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    instrument_id: Mapped[int] = mapped_column(ForeignKey("instruments.id", ondelete="CASCADE"), index=True)
    timeframe: Mapped[str] = mapped_column(String(4))
    kind: Mapped[str] = mapped_column(String(48))  # rsi_oversold macd_cross breakout golden_cross pattern:double_bottom …
    direction: Mapped[int] = mapped_column(Integer)  # +1 bullisch, -1 bärisch, 0 neutral
    strength: Mapped[float] = mapped_column(Float, default=0.5)
    status: Mapped[str] = mapped_column(String(16))  # provisorisch bestaetigt aufwaermphase
    bar_ts: Mapped[datetime] = mapped_column(DateTime)
    detected_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    explanation: Mapped[str | None] = mapped_column(Text)
    details: Mapped[dict] = mapped_column(JSON, default=dict)
    lib_version: Mapped[str] = mapped_column(String(16))
    __table_args__ = (UniqueConstraint("instrument_id", "timeframe", "kind", "bar_ts", name="uq_signal"),)


class Analysis(Base):
    """Strukturiertes, unveränderliches Analyseergebnis (Kap. 08)."""
    __tablename__ = "analyses"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    component: Mapped[str] = mapped_column(String(32), index=True)
    # technical fundamental macro news sentiment risk trend_scout quant portfolio devils_advocate chief market report
    instrument_id: Mapped[int | None] = mapped_column(Integer, index=True)
    scope: Mapped[str | None] = mapped_column(String(64))  # z. B. "market", "portfolio:3", "sector:Technologie"
    as_of: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    horizon: Mapped[str | None] = mapped_column(String(8))  # 1d 1w 1m 3m 6m 1y 5y
    thesis: Mapped[str | None] = mapped_column(Text)
    facts: Mapped[list] = mapped_column(JSON, default=list)  # [{text, evidence_ids, kind: fakt|geruecht|meinung|prognose}]
    evidence_ids: Mapped[list] = mapped_column(JSON, default=list)
    assumptions: Mapped[list] = mapped_column(JSON, default=list)
    scenarios: Mapped[list] = mapped_column(JSON, default=list)
    risks: Mapped[list] = mapped_column(JSON, default=list)
    invalidation: Mapped[list] = mapped_column(JSON, default=list)
    conflicts: Mapped[list] = mapped_column(JSON, default=list)
    missing_data: Mapped[list] = mapped_column(JSON, default=list)
    score_version: Mapped[str | None] = mapped_column(String(32))
    confidence: Mapped[float | None] = mapped_column(Float)
    coverage: Mapped[float | None] = mapped_column(Float)
    model_version: Mapped[str | None] = mapped_column(String(64))  # deterministisch | claude-…@prompt-v
    prompt_version: Mapped[str | None] = mapped_column(String(32))
    cost_usd: Mapped[float | None] = mapped_column(Float)
    latency_ms: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(16), default="veroeffentlicht")  # veroeffentlicht blockiert
    blocked_reason: Mapped[str | None] = mapped_column(Text)
    data: Mapped[dict] = mapped_column(JSON, default=dict)


class Score(Base):
    __tablename__ = "scores"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    instrument_id: Mapped[int] = mapped_column(ForeignKey("instruments.id", ondelete="CASCADE"), index=True)
    as_of: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    total: Mapped[float | None] = mapped_column(Float)
    rating: Mapped[str | None] = mapped_column(String(24))
    coverage: Mapped[float] = mapped_column(Float, default=0.0)
    eligible: Mapped[bool] = mapped_column(Boolean, default=False)  # Ranglistenfreigabe
    components: Mapped[dict] = mapped_column(JSON, default=dict)  # Faktor -> {score, weight, metrics[], reason}
    risk: Mapped[float | None] = mapped_column(Float)  # separates Risikomaß
    confidence: Mapped[float | None] = mapped_column(Float)
    data_quality: Mapped[float | None] = mapped_column(Float)
    score_version: Mapped[str] = mapped_column(String(32))
    is_latest: Mapped[bool] = mapped_column(Boolean, default=True, index=True)
    metrics: Mapped[dict] = mapped_column(JSON, default=dict)  # Kennzahlen-Snapshot für Screener


class Ranking(Base):
    __tablename__ = "rankings"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    list_kind: Mapped[str] = mapped_column(String(24), index=True)
    # top10 tag woche langfrist value growth dividende qualitaet turnaround defensiv etf spekulativ verschlechterung
    as_of: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    model_version: Mapped[str] = mapped_column(String(32))
    market_context: Mapped[dict] = mapped_column(JSON, default=dict)
    locked: Mapped[bool] = mapped_column(Boolean, default=False)  # bei kritischer Datenveraltung gesperrt
    lock_reason: Mapped[str | None] = mapped_column(String(255))
    entries: Mapped[list[RankingEntry]] = relationship(back_populates="ranking", cascade="all, delete-orphan",
                                                          order_by="RankingEntry.rank")


class RankingEntry(Base):
    __tablename__ = "ranking_entries"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ranking_id: Mapped[int] = mapped_column(ForeignKey("rankings.id", ondelete="CASCADE"), index=True)
    rank: Mapped[int] = mapped_column(Integer)
    instrument_id: Mapped[int] = mapped_column(Integer, index=True)
    rank_score: Mapped[float] = mapped_column(Float)
    prev_rank: Mapped[int | None] = mapped_column(Integer)
    reasons: Mapped[list] = mapped_column(JSON, default=list)
    idea_id: Mapped[int | None] = mapped_column(Integer)
    ranking: Mapped[Ranking] = relationship(back_populates="entries")


class Idea(Base):
    __tablename__ = "ideas"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    instrument_id: Mapped[int] = mapped_column(Integer, index=True)
    list_kind: Mapped[str] = mapped_column(String(24), index=True)
    horizon: Mapped[str] = mapped_column(String(8))
    status: Mapped[str] = mapped_column(String(16), default="aktiv", index=True)  # aktiv in_pruefung zurueckgezogen abgelaufen
    status_reason: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    current_version: Mapped[int] = mapped_column(Integer, default=1)
    versions: Mapped[list[IdeaVersion]] = relationship(back_populates="idea", cascade="all, delete-orphan",
                                                         order_by="IdeaVersion.version")


class IdeaVersion(Base):
    """Unveränderliche Fassung einer Investmentidee."""
    __tablename__ = "idea_versions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    idea_id: Mapped[int] = mapped_column(ForeignKey("ideas.id", ondelete="CASCADE"), index=True)
    version: Mapped[int] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    price: Mapped[float] = mapped_column(Float)
    data: Mapped[dict] = mapped_column(JSON, default=dict)
    # thesis entry_zone target_range stop_range crv horizon risk_class drivers_pos drivers_neg
    # invalidation scenarios sources as_of analysis_id score_version
    idea: Mapped[Idea] = relationship(back_populates="versions")
    __table_args__ = (UniqueConstraint("idea_id", "version", name="uq_idea_version"),)


class Prediction(Base):
    """Unveränderlich archivierte Prognosen für Erfolgsstatistik und Kalibrierung."""
    __tablename__ = "predictions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    source: Mapped[str] = mapped_column(String(24), index=True)  # idea score forecast ranking
    ref_id: Mapped[int | None] = mapped_column(Integer)
    instrument_id: Mapped[int] = mapped_column(Integer, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    horizon: Mapped[str] = mapped_column(String(8))
    due_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    start_price: Mapped[float] = mapped_column(Float)
    expectation: Mapped[dict] = mapped_column(JSON, default=dict)  # direction, target, stop, quantiles, probability
    benchmark_instrument_id: Mapped[int | None] = mapped_column(Integer)
    benchmark_start: Mapped[float | None] = mapped_column(Float)
    model_version: Mapped[str | None] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(16), default="offen", index=True)  # offen treffer fehler neutral
    evaluated_at: Mapped[datetime | None] = mapped_column(DateTime)
    outcome: Mapped[dict] = mapped_column(JSON, default=dict)


# =========================================================================== Portfolio & Persönliches
class Portfolio(Base):
    __tablename__ = "portfolios"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(128))
    kind: Mapped[str] = mapped_column(String(16), default="real")  # real | paper
    base_currency: Mapped[str] = mapped_column(String(8), default="EUR")
    benchmark_instrument_id: Mapped[int | None] = mapped_column(Integer)
    tax_profile: Mapped[dict] = mapped_column(JSON, default=dict)  # Kirchensteuer, Pauschbetrag, Verlusttöpfe …
    note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    transactions: Mapped[list[Transaction]] = relationship(back_populates="portfolio", cascade="all, delete-orphan")


class ImportBatch(Base):
    __tablename__ = "import_batches"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    portfolio_id: Mapped[int] = mapped_column(ForeignKey("portfolios.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    filename: Mapped[str | None] = mapped_column(String(255))
    file_hash: Mapped[str] = mapped_column(String(64))
    mapping: Mapped[dict] = mapped_column(JSON, default=dict)
    rows_total: Mapped[int] = mapped_column(Integer, default=0)
    rows_imported: Mapped[int] = mapped_column(Integer, default=0)
    rows_duplicate: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(16), default="vorschau")  # vorschau importiert zurueckgerollt


class Transaction(Base):
    __tablename__ = "transactions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    portfolio_id: Mapped[int] = mapped_column(ForeignKey("portfolios.id", ondelete="CASCADE"), index=True)
    instrument_id: Mapped[int | None] = mapped_column(Integer, index=True)
    kind: Mapped[str] = mapped_column(String(16))  # buy sell dividend deposit withdrawal fee interest split tax fx
    executed_at: Mapped[datetime] = mapped_column(DateTime)
    quantity: Mapped[Decimal] = mapped_column(MONEY, default=Decimal(0))
    price: Mapped[Decimal] = mapped_column(MONEY, default=Decimal(0))  # in Instrumentwährung
    amount: Mapped[Decimal | None] = mapped_column(MONEY)  # Cashbetrag in Basiswährung (Dividenden, Einzahlungen)
    fees: Mapped[Decimal] = mapped_column(MONEY, default=Decimal(0))  # Basiswährung
    taxes: Mapped[Decimal] = mapped_column(MONEY, default=Decimal(0))
    currency: Mapped[str] = mapped_column(String(8), default="EUR")
    fx_rate: Mapped[Decimal] = mapped_column(MONEY, default=Decimal(1))  # 1 Instrumentwährung = x Basiswährung
    split_ratio: Mapped[Decimal | None] = mapped_column(MONEY)
    note: Mapped[str | None] = mapped_column(Text)
    source: Mapped[str] = mapped_column(String(16), default="manuell")  # manuell csv paper broker
    import_batch_id: Mapped[int | None] = mapped_column(Integer, index=True)
    dedupe_key: Mapped[str | None] = mapped_column(String(64), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    portfolio: Mapped[Portfolio] = relationship(back_populates="transactions")


class JournalEntry(Base):
    """Investmenttagebuch: These, Kauf-/Verkaufsgrund, damalige Analyse, Ergebnis."""
    __tablename__ = "journal_entries"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    portfolio_id: Mapped[int | None] = mapped_column(Integer)
    transaction_id: Mapped[int | None] = mapped_column(Integer)
    instrument_id: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    kind: Mapped[str] = mapped_column(String(16), default="notiz")  # kauf verkauf notiz review
    thesis: Mapped[str | None] = mapped_column(Text)
    reason: Mapped[str | None] = mapped_column(Text)
    analysis_snapshot: Mapped[dict] = mapped_column(JSON, default=dict)
    outcome: Mapped[str | None] = mapped_column(Text)


class Watchlist(Base):
    __tablename__ = "watchlists"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(128))
    position: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    items: Mapped[list[WatchlistItem]] = relationship(back_populates="watchlist", cascade="all, delete-orphan")


class WatchlistItem(Base):
    __tablename__ = "watchlist_items"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    watchlist_id: Mapped[int] = mapped_column(ForeignKey("watchlists.id", ondelete="CASCADE"), index=True)
    instrument_id: Mapped[int] = mapped_column(Integer, index=True)
    target_price: Mapped[float | None] = mapped_column(Float)
    note: Mapped[str | None] = mapped_column(Text)
    added_price: Mapped[float | None] = mapped_column(Float)
    added_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    watchlist: Mapped[Watchlist] = relationship(back_populates="items")
    __table_args__ = (UniqueConstraint("watchlist_id", "instrument_id", name="uq_watch_item"),)


# =========================================================================== Alerts
class AlertRule(Base):
    __tablename__ = "alert_rules"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    instrument_id: Mapped[int | None] = mapped_column(Integer, index=True)
    kind: Mapped[str] = mapped_column(String(32))
    # price_cross pct_move volume_spike news score_change technical_signal earnings_reminder system:*
    threshold: Mapped[float | None] = mapped_column(Float)
    direction: Mapped[str | None] = mapped_column(String(8))  # above below both
    window_minutes: Mapped[int | None] = mapped_column(Integer)
    hysteresis: Mapped[float | None] = mapped_column(Float)  # Rückkehrabstand bevor erneut ausgelöst wird
    cooldown_minutes: Mapped[int] = mapped_column(Integer, default=60)
    priority: Mapped[str] = mapped_column(String(12), default="normal")  # niedrig normal hoch kritisch
    channels: Mapped[list] = mapped_column(JSON, default=lambda: ["intern"])  # intern email push
    params: Mapped[dict] = mapped_column(JSON, default=dict)
    state: Mapped[dict] = mapped_column(JSON, default=dict)  # armed, last_value … (überlebt Neustart)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_triggered_at: Mapped[datetime | None] = mapped_column(DateTime)


class Alert(Base):
    __tablename__ = "alerts"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # None = System-/Datenalarm (nur Eigentümer/Admin), sonst Alarm eines Kontos
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    rule_id: Mapped[int | None] = mapped_column(Integer, index=True)
    category: Mapped[str] = mapped_column(String(16), default="markt")  # markt | daten | system
    kind: Mapped[str] = mapped_column(String(32), index=True)
    priority: Mapped[str] = mapped_column(String(12), default="normal")
    instrument_id: Mapped[int | None] = mapped_column(Integer, index=True)
    title: Mapped[str] = mapped_column(String(255))
    message: Mapped[str] = mapped_column(Text)
    dedupe_key: Mapped[str] = mapped_column(String(160), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    read_at: Mapped[datetime | None] = mapped_column(DateTime)
    data: Mapped[dict] = mapped_column(JSON, default=dict)


class AlertDelivery(Base):
    __tablename__ = "alert_deliveries"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    alert_id: Mapped[int] = mapped_column(ForeignKey("alerts.id", ondelete="CASCADE"), index=True)
    channel: Mapped[str] = mapped_column(String(12))  # intern email push
    status: Mapped[str] = mapped_column(String(16), default="offen")  # offen gesendet fehler unterdrueckt
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    last_error: Mapped[str | None] = mapped_column(Text)
    next_attempt_at: Mapped[datetime | None] = mapped_column(DateTime)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime)


# =========================================================================== Betrieb: Jobs, Nutzung, Fehler
class Job(Base):
    """Persistente Job-Queue (idempotent über idem_key)."""
    __tablename__ = "jobs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(64), index=True)
    idem_key: Mapped[str] = mapped_column(String(160), unique=True)  # z. B. name@2026-12-18T09:00
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    queue: Mapped[str] = mapped_column(String(32), default="default")
    priority: Mapped[int] = mapped_column(Integer, default=5)
    status: Mapped[str] = mapped_column(String(12), default="queued", index=True)  # queued running done failed dead
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    max_attempts: Mapped[int] = mapped_column(Integer, default=5)
    run_after: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    locked_by: Mapped[str | None] = mapped_column(String(64))
    locked_at: Mapped[datetime | None] = mapped_column(DateTime)
    heartbeat_at: Mapped[datetime | None] = mapped_column(DateTime)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    started_at: Mapped[datetime | None] = mapped_column(DateTime)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime)
    duration_ms: Mapped[int | None] = mapped_column(Integer)
    result: Mapped[dict] = mapped_column(JSON, default=dict)
    last_error: Mapped[str | None] = mapped_column(Text)


class ApiUsage(Base):
    __tablename__ = "api_usage"
    provider: Mapped[str] = mapped_column(String(32), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    calls: Mapped[int] = mapped_column(Integer, default=0)
    errors: Mapped[int] = mapped_column(Integer, default=0)
    rate_limited: Mapped[int] = mapped_column(Integer, default=0)
    est_cost: Mapped[float] = mapped_column(Float, default=0.0)
    input_tokens: Mapped[int] = mapped_column(Integer, default=0)
    output_tokens: Mapped[int] = mapped_column(Integer, default=0)
    latency_ms_sum: Mapped[int] = mapped_column(Integer, default=0)
    last_error: Mapped[str | None] = mapped_column(Text)
    last_call_at: Mapped[datetime | None] = mapped_column(DateTime)


class ErrorLog(Base):
    __tablename__ = "error_logs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    source: Mapped[str] = mapped_column(String(64))
    level: Mapped[str] = mapped_column(String(12), default="error")
    message: Mapped[str] = mapped_column(Text)
    detail: Mapped[str | None] = mapped_column(Text)


class StreamEvent(Base):
    """Kurzlebiges Ereignisprotokoll für WebSocket-Reconnect (Nachladen ab Sequenz)."""
    __tablename__ = "stream_events"
    seq: Mapped[int] = mapped_column(BIGID, primary_key=True, autoincrement=True)
    ts: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    channel: Mapped[str] = mapped_column(String(64), index=True)
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
