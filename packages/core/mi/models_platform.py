"""Tabellen des Bereichs Plattform (F-PLATFORM)."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import utcnow


class UserSecurity(Base):
    """Sicherheitszustand je Benutzer (getrennt von `users`, damit er nie in Profilen landet)."""
    __tablename__ = "user_security"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    totp_pending_secret: Mapped[str | None] = mapped_column(String(255))  # Fernet, bis zur Bestätigung
    totp_pending_created_at: Mapped[datetime | None] = mapped_column(DateTime)
    totp_last_step: Mapped[int | None] = mapped_column(Integer)  # Schutz gegen Wiederverwendung
    lock_count: Mapped[int] = mapped_column(Integer, default=0)  # wie oft gesperrt (wachsende Dauer)
    recovery_generated_at: Mapped[datetime | None] = mapped_column(DateTime)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class AccountToken(Base):
    """Einmal-Token für E-Mail-Bestätigung ("verify", 24 h) und Passwort-Zurücksetzen ("reset", 1 h).

    Gespeichert wird nur der SHA-256-Hash; das Klartext-Token steht ausschließlich im Link der E-Mail."""
    __tablename__ = "account_tokens"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(16))  # verify | reset
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    used_at: Mapped[datetime | None] = mapped_column(DateTime)
    meta: Mapped[dict] = mapped_column(JSON, default=dict)  # z. B. bestätigte E-Mail-Adresse


class AccessCode(Base):
    """Börsenpass: Einmal-Zugangscode für die private Seite (nur der Inhaber vergibt ihn).

    * `code_hash` – HMAC-SHA256 des normalisierten Codes (Suche beim Einlösen).
    * `code_enc`  – verschlüsselter Klartext (Fernet), damit der Inhaber freie Codes erneut anzeigen und
      kopieren kann. Wird beim Einlösen bzw. Sperren gelöscht – danach existiert der Code nirgends mehr.
    * Ein Code = eine Person = ein Gerät: Beim Einlösen entsteht ein Gastkonto mit einer langen Sitzung
      (Gerät gemerkt). Sperren beendet diese Sitzung sofort.
    """
    __tablename__ = "access_codes"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    code_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    code_enc: Mapped[str | None] = mapped_column(String(255))
    hint: Mapped[str] = mapped_column(String(8))  # letzte 4 Zeichen, zum Wiedererkennen
    label: Mapped[str | None] = mapped_column(String(64))  # z. B. „Jonas“ (vom Inhaber vergeben)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    created_by: Mapped[int | None] = mapped_column(Integer)
    redeemed_at: Mapped[datetime | None] = mapped_column(DateTime)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime)
