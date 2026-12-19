"""Tabellen des Bereichs Plattform (F-PLATFORM)."""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, String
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
