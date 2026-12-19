"""Tabellen des KI-Bereichs (F-AI): LLM-Aufrufprotokoll, Assistent-Threads und -Nachrichten.

Das Protokoll enthält niemals Prompt-Inhalte, Antworten oder Geheimnisse – nur
Metadaten (Aufgabe, Modell, Prompt-Version, Tokens, Kosten, Latenz, Status).
"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base
from .models import utcnow


class LlmCall(Base):
    __tablename__ = "llm_calls"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    ts: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    task: Mapped[str] = mapped_column(String(64), index=True)  # z. B. analysis.technical, assistant.turn
    model: Mapped[str | None] = mapped_column(String(64))  # angefragtes Modell
    served_model: Mapped[str | None] = mapped_column(String(64))  # tatsächlich antwortendes Modell
    prompt_version: Mapped[str | None] = mapped_column(String(32), index=True)
    effort: Mapped[str | None] = mapped_column(String(8))
    input_tokens: Mapped[int] = mapped_column(Integer, default=0)
    output_tokens: Mapped[int] = mapped_column(Integer, default=0)
    cache_read_tokens: Mapped[int] = mapped_column(Integer, default=0)
    cost_usd: Mapped[float] = mapped_column(Float, default=0.0)
    latency_ms: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(24), index=True)
    # ok | nicht_konfiguriert | deaktiviert | budget | verweigert | ungueltig | fehler
    fallback_used: Mapped[bool] = mapped_column(Boolean, default=False)
    stop_reason: Mapped[str | None] = mapped_column(String(24))
    error: Mapped[str | None] = mapped_column(String(255))  # kurze Fehlerklasse, kein Inhalt
    analysis_id: Mapped[int | None] = mapped_column(Integer, index=True)


class ChatThread(Base):
    __tablename__ = "chat_threads"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(160), default="Neue Unterhaltung")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)


class ChatMessage(Base):
    __tablename__ = "chat_messages"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    thread_id: Mapped[int] = mapped_column(ForeignKey("chat_threads.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(12))  # user | assistant
    content: Mapped[str] = mapped_column(Text, default="")
    tool_calls: Mapped[list] = mapped_column(JSON, default=list)  # [{name, input, ok, summary, sources}]
    sources: Mapped[list] = mapped_column(JSON, default=list)  # [{label, as_of, url, kind}]
    status: Mapped[str] = mapped_column(String(24), default="ok")  # ok | verweigert | budget | fehler | …
    model: Mapped[str | None] = mapped_column(String(64))
    cost_usd: Mapped[float] = mapped_column(Float, default=0.0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
