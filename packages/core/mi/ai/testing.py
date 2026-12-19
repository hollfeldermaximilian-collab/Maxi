"""Gefälschter Anthropic-Client für Tests (keine Netzwerkaufrufe).

Verwendung::

    fake = FakeClient([json_response({...}), text_response("…")])
    install(monkeypatch, fake)

Jeder ``create``-Aufruf nimmt die nächste vorbereitete Antwort (oder ruft eine Funktion
``fn(kwargs) -> Response`` auf) und merkt sich die übergebenen Parameter in ``fake.calls``.
"""
from __future__ import annotations

import itertools
import json
from collections.abc import Callable
from types import SimpleNamespace
from typing import Any

_ids = itertools.count(1)


def _usage(input_tokens: int = 1000, output_tokens: int = 200, iterations: list | None = None) -> SimpleNamespace:
    return SimpleNamespace(input_tokens=input_tokens, output_tokens=output_tokens, cache_read_input_tokens=0,
                           cache_creation_input_tokens=0, iterations=iterations)


def response(content: list, stop_reason: str = "end_turn", model: str = "claude-opus-5-5", usage: Any = None,
             stop_details: Any = None) -> SimpleNamespace:
    return SimpleNamespace(id=f"msg_{next(_ids)}", type="message", role="assistant", content=content,
                           stop_reason=stop_reason, model=model, usage=usage or _usage(), stop_details=stop_details)


def text_block(text: str) -> SimpleNamespace:
    return SimpleNamespace(type="text", text=text)


def text_response(text: str, **kw: Any) -> SimpleNamespace:
    return response([text_block(text)], **kw)


def json_response(obj: Any, **kw: Any) -> SimpleNamespace:
    return text_response(json.dumps(obj, ensure_ascii=False), **kw)


def tool_use_response(calls: list[tuple[str, dict]], text: str | None = None, **kw: Any) -> SimpleNamespace:
    blocks: list = [text_block(text)] if text else []
    for name, args in calls:
        blocks.append(SimpleNamespace(type="tool_use", id=f"toolu_{next(_ids)}", name=name, input=args))
    return response(blocks, stop_reason="tool_use", **kw)


def refusal_response(category: str = "cyber") -> SimpleNamespace:
    return response([], stop_reason="refusal", stop_details=SimpleNamespace(type="refusal", category=category,
                                                                            explanation=None))


def fallback_response(text: str, served: str = "claude-opus-5") -> SimpleNamespace:
    """Antwort, bei der das angefragte Modell ablehnte und ein Fallback-Modell übernahm."""
    fb = SimpleNamespace(type="fallback", **{"from_": SimpleNamespace(model="claude-opus-5-5")},
                         to=SimpleNamespace(model=served), trigger=SimpleNamespace(type="refusal"))
    usage = _usage(iterations=[SimpleNamespace(type="message"), SimpleNamespace(type="fallback_message")])
    return response([fb, text_block(text)], model=served, usage=usage)


class FakeClient:
    def __init__(self, responses: list | Callable[[dict], Any] | None = None, raises: Exception | None = None):
        self._responses = responses if responses is not None else []
        self.raises = raises
        self.calls: list[dict] = []
        self.beta = SimpleNamespace(messages=SimpleNamespace(create=self._create))
        self.messages = SimpleNamespace(create=self._create_plain)

    def _create(self, **kwargs: Any) -> Any:
        self.calls.append(kwargs)
        if self.raises is not None:
            raise self.raises
        if callable(self._responses):
            return self._responses(kwargs)
        if not self._responses:
            raise AssertionError("FakeClient: keine vorbereitete Antwort mehr")
        return self._responses.pop(0)

    def _create_plain(self, **kwargs: Any) -> Any:  # pragma: no cover - nicht verwendet
        raise AssertionError("Es muss client.beta.messages.create (serverseitige Fallbacks) verwendet werden")


def install(monkeypatch: Any, client: FakeClient, api_key: str | None = "sk-ant-test") -> FakeClient:
    """Ersetzt Client-Fabrik und Schlüssel; ``api_key=None`` simuliert „nicht konfiguriert“."""
    from . import llm

    monkeypatch.setattr(llm, "client_factory", lambda _key: client)
    monkeypatch.setattr(llm, "_api_key", lambda: api_key)
    return client
