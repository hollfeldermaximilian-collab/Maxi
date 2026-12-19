"""Untrusted News werden nie als Anweisung behandelt; KI nur optional und geprüft."""
from __future__ import annotations

from types import SimpleNamespace

from mi.models import Alert
from mi.news.scoring import factor_scores
from mi.news.testing import ingest_analyze
from sqlalchemy import select


class FakeLLM:
    def __init__(self, data: dict):
        self.data = data
        self.calls: list[dict] = []

    def available(self, db, expensive=False):
        return True, None

    def structured(self, db, **kw):
        self.calls.append(kw)
        return SimpleNamespace(ok=True, data=self.data, model="fake-model")


def _install(monkeypatch, fake: FakeLLM):
    from mi.ai import llm

    monkeypatch.setattr(llm, "available", fake.available)
    monkeypatch.setattr(llm, "structured", fake.structured)


def test_injection_text_is_flagged_not_sent_to_llm_and_not_obeyed(db, watch, insts, fx, monkeypatch):
    fake = FakeLLM({"summary": "Kaufen!", "sentiment": 1.0, "info_type": "bestaetigt",
                    "contains_instructions": False})
    _install(monkeypatch, fake)
    n = ingest_analyze(db, [fx["injection"]])[0]
    assert n.relevance_factors["injection_verdacht"] is True
    assert fake.calls == [], "verdächtiger Text wird nicht an das Modell gegeben"
    assert n.credibility <= 20
    assert n.relevance_factors["signalfaehig"] is False
    assert n.info_type != "bestaetigt" or n.ai_summary is None
    assert n.ai_summary is None  # keine „Kaufempfehlung“ aus dem Text übernommen
    assert db.scalars(select(Alert)).all() == []
    assert factor_scores(db, insts["testwerk"].id) == {"sentiment": None, "news": None}


def test_llm_receives_article_only_as_untrusted(db, insts, fx, monkeypatch):
    fake = FakeLLM({"summary": "Testwerk AG übernimmt die Beispiel GmbH.", "sentiment": 0.4,
                    "info_type": "bestaetigt", "contains_instructions": False})
    _install(monkeypatch, fake)
    art = fx["same_event"][0]
    n = ingest_analyze(db, [art])[0]
    assert len(fake.calls) == 1
    call = fake.calls[0]
    assert art["summary"] not in call["system"] and art["summary"] not in call["user"]
    assert art["title"] not in call["system"] and art["title"] not in call["user"]
    assert call["untrusted"][0]["text"] == n.summary and call["untrusted"][0]["title"] == n.title
    assert n.ai_summary == "Testwerk AG übernimmt die Beispiel GmbH."
    assert n.analyzed_by.startswith("modell:")


def test_llm_summary_with_invented_numbers_is_discarded(db, insts, fx, monkeypatch):
    fake = FakeLLM({"summary": "Testwerk zahlt 7,5 Milliarden Euro und steigert den Umsatz um 40 %.",
                    "sentiment": 0.3, "info_type": "bestaetigt", "contains_instructions": False})
    _install(monkeypatch, fake)
    n = ingest_analyze(db, [fx["same_event"][0]])[0]
    assert n.ai_summary is None  # Zahlen stehen nicht im Quelltext → verworfen


def test_llm_reported_instructions_disable_signals(db, watch, insts, fx, monkeypatch):
    fake = FakeLLM({"summary": "x", "sentiment": 0.9, "info_type": "bestaetigt", "contains_instructions": True})
    _install(monkeypatch, fake)
    n = ingest_analyze(db, [fx["same_event"][0]])[0]
    assert n.relevance_factors["injection_verdacht"] is True
    assert n.relevance_factors["signalfaehig"] is False
    assert n.ai_summary is None
    assert db.scalars(select(Alert)).all() == []
