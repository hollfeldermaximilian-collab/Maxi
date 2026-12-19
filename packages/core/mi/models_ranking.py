"""Tabellen und Schutzregeln des Bereichs Ranking/Ideen (F-RANKING).

* `idea_status_events`: nachvollziehbarer Statusverlauf jeder Investmentidee.
* Unveränderlichkeit (Kap. 10/16): `idea_versions` dürfen nach dem Schreiben weder
  geändert noch gelöscht werden; bei `predictions` sind nur die Auswertungsfelder
  (status, evaluated_at, outcome) änderbar; bei `model_versions` sind Parameter fix.
  Löschen ist nur mit `session.info["allow_history_delete"] = True` möglich
  (z. B. für eine ausdrücklich angeforderte Datenlöschung).
"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, event, inspect
from sqlalchemy.orm import Mapped, Session, mapped_column

from .db import Base
from .models import IdeaVersion, ModelVersion, Prediction, utcnow


class IdeaStatusEvent(Base):
    __tablename__ = "idea_status_events"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    idea_id: Mapped[int] = mapped_column(ForeignKey("ideas.id", ondelete="CASCADE"), index=True)
    ts: Mapped[datetime] = mapped_column(DateTime, default=utcnow, index=True)
    from_status: Mapped[str | None] = mapped_column(String(16))
    to_status: Mapped[str] = mapped_column(String(16))
    reason: Mapped[str | None] = mapped_column(Text)
    actor: Mapped[str] = mapped_column(String(32), default="system")  # system | user:<id>


class ImmutableHistoryError(RuntimeError):
    """Versuch, eine unveränderliche historische Zeile zu ändern."""


_PREDICTION_MUTABLE = {"status", "evaluated_at", "outcome"}
_MODELVERSION_MUTABLE = {"status", "note", "comparison"}


def _changed_attrs(obj) -> set[str]:
    st = inspect(obj)
    return {a.key for a in st.attrs if a.history.has_changes()}


@event.listens_for(Session, "before_flush")
def _guard_history(session: Session, flush_context, instances) -> None:  # pragma: no cover - trivial Verzweigungen
    allow_delete = bool(session.info.get("allow_history_delete"))
    for obj in session.dirty:
        if isinstance(obj, IdeaVersion) and session.is_modified(obj, include_collections=False):
            changed = _changed_attrs(obj) - {"idea"}
            if changed:
                raise ImmutableHistoryError(f"Ideen-Versionen sind unveränderlich (geändert: {sorted(changed)})")
        elif isinstance(obj, Prediction) and session.is_modified(obj, include_collections=False):
            changed = _changed_attrs(obj) - _PREDICTION_MUTABLE
            if changed:
                raise ImmutableHistoryError(f"Archivierte Prognosen sind unveränderlich (geändert: {sorted(changed)})")
        elif isinstance(obj, ModelVersion) and session.is_modified(obj, include_collections=False):
            changed = _changed_attrs(obj) - _MODELVERSION_MUTABLE
            if changed:
                raise ImmutableHistoryError(f"Modellversionen sind unveränderlich (geändert: {sorted(changed)})")
    if not allow_delete:
        for obj in session.deleted:
            if isinstance(obj, (IdeaVersion, Prediction)):
                raise ImmutableHistoryError("Historische Ideen-Versionen und Prognosen werden nicht gelöscht")
