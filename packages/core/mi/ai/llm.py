"""LLM-Schnittstelle (Kap. 08) – Anthropic Messages API.

Grundsätze:
* Zahlen werden deterministisch berechnet; das Modell interpretiert nur.
* Nicht vertrauenswürdige Inhalte (News, Dokumente, Importe) werden ausschließlich über
  `untrusted` übergeben, in `<untrusted_document>`-Blöcken markiert und NIEMALS als
  Anweisung behandelt (Systemhinweis + Ausgabeprüfung).
* Jeder Aufruf prüft vorab das Budget (Kategorie "ki" + Tageslimit `llm.daily_budget_usd`)
  und protokolliert Modell, Prompt-Version, Tokens, Kosten, Latenz und Status – ohne
  Inhalte und ohne Geheimnisse (Tabelle `llm_calls`).
* Modell `claude-opus-5-5` mit adaptivem Denken (Standard, nicht abschaltbar), Tiefe über
  `output_config.effort`. Serverseitige Fallbacks sind aktiviert
  (`betas=["server-side-fallback-2026-07-01"]`, `fallbacks="default"`): lehnt das Modell
  aus Sicherheitsgründen ab, beantwortet ein Fallback-Modell dieselbe Anfrage.
* Ohne Schlüssel / bei Budgetgrenze / bei deaktivierter KI: `ok=False` mit Grund –
  Aufrufer arbeiten deterministisch weiter.

    from mi.ai.llm import structured, available
    res = structured(db, task="news.classify", prompt_version="news-v1", system=..., user=...,
                     schema={...}, untrusted=[{"id": "news:12", "text": "..."}])
    if res.ok: res.data
"""
from __future__ import annotations

import json
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import settings_store
from ..models import ApiUsage, utcnow
from ..platform import budget
from . import guard
from .schema import validate

log = logging.getLogger(__name__)

PROVIDER = "anthropic"
FALLBACK_BETA = "server-side-fallback-2026-07-01"
DEFAULT_MODEL = "claude-opus-5-5"
EFFORTS = {"low", "medium", "high", "xhigh", "max"}

# USD je Million Tokens (Eingabe, Ausgabe, Cache-Lesen) – Stand der Modellpreisliste 2026-11
PRICES: dict[str, tuple[float, float, float]] = {
    "claude-opus-5-5": (4.0, 20.0, 0.20),
    "claude-opus-5": (5.0, 25.0, 0.50),
    "claude-opus-4-8": (5.0, 25.0, 0.50),
    "claude-sonnet-5-5": (2.0, 10.0, 0.10),
    "claude-sonnet-5": (2.0, 10.0, 0.20),
    "claude-haiku-5-5": (0.10, 0.50, 0.01),
    "claude-fable-5-2": (8.0, 40.0, 0.20),
}


@dataclass
class LLMResult:
    ok: bool
    data: dict | None = None
    text: str | None = None
    model: str | None = None
    prompt_version: str | None = None
    cost_usd: float = 0.0
    latency_ms: int = 0
    input_tokens: int = 0
    output_tokens: int = 0
    error: str | None = None  # nicht_konfiguriert | deaktiviert | budget | verweigert | ungueltig | fehler
    meta: dict = field(default_factory=dict)


# --------------------------------------------------------------------------- Client
def _default_client_factory(api_key: str):
    import anthropic

    return anthropic.Anthropic(api_key=api_key, max_retries=2, timeout=120.0)


# Tests ersetzen diese Fabrik (monkeypatch) durch einen gefälschten Client.
client_factory: Callable[[str], Any] = _default_client_factory


def _config() -> dict:
    cfg = settings_store.get("llm") or {}
    model = str(cfg.get("model") or DEFAULT_MODEL)
    return {
        "enabled": bool(cfg.get("enabled", True)),
        "model": model,
        "effort_analysis": cfg.get("effort_analysis", "low"),
        "effort_assistant": cfg.get("effort_assistant", "medium"),
        "daily_budget_usd": float(cfg.get("daily_budget_usd") or 0.0),
        "narratives": bool(cfg.get("narratives", True)),
    }


def _api_key() -> str | None:
    return settings_store.get_secret("ANTHROPIC_API_KEY")


def spent_today(db: Session) -> float:
    today = utcnow().date()
    return float(db.scalar(select(func.coalesce(func.sum(ApiUsage.est_cost), 0.0))
                           .where(ApiUsage.provider == PROVIDER, ApiUsage.day == today)) or 0.0)


def available(db: Session, expensive: bool = False) -> tuple[bool, str | None]:
    """(True, None) wenn KI nutzbar ist, sonst (False, Grund)."""
    cfg = _config()
    if not cfg["enabled"]:
        return False, "deaktiviert"
    if not _api_key():
        return False, "nicht_konfiguriert"
    if not budget.allow(db, "ki", expensive=expensive):
        return False, "budget"
    if cfg["daily_budget_usd"] > 0 and spent_today(db) >= cfg["daily_budget_usd"]:
        return False, "budget"
    return True, None


def status(db: Session) -> dict:
    ok, reason = available(db)
    cfg = _config()
    return {
        "available": ok,
        "reason": reason,
        "reason_text": REASON_TEXT.get(reason or "", None),
        "model": cfg["model"],
        "effort_analysis": cfg["effort_analysis"],
        "effort_assistant": cfg["effort_assistant"],
        "daily_budget_usd": cfg["daily_budget_usd"],
        "spent_today_usd": round(spent_today(db), 4),
        "budget": budget.status(db, "ki"),
        "fallbacks": "server-side (default)",
    }


REASON_TEXT = {
    "nicht_konfiguriert": "Kein Anthropic-API-Schlüssel hinterlegt – in Einstellungen › Datenquellen & Schlüssel eintragen.",
    "deaktiviert": "KI-Funktionen sind in den Einstellungen deaktiviert.",
    "budget": "Das KI-Budget ist ausgeschöpft – teure Analysen pausieren bis zur Budgetfreigabe.",
    "verweigert": "Das Modell hat die Anfrage aus Sicherheitsgründen abgelehnt.",
    "ungueltig": "Die Modellantwort entsprach nicht dem erwarteten Format.",
    "fehler": "Der KI-Dienst ist derzeit nicht erreichbar.",
}


def price(model: str | None, input_tokens: int, output_tokens: int, cache_read: int = 0,
          cache_write: int = 0) -> float:
    key = model or DEFAULT_MODEL
    p = PRICES.get(key)
    if p is None:  # unbekanntes/abgeleitetes Modell: nächstliegenden Präfix suchen
        p = next((v for k, v in PRICES.items() if key.startswith(k)), PRICES[DEFAULT_MODEL])
    pin, pout, pcache = p
    return (input_tokens * pin + output_tokens * pout + cache_read * pcache + cache_write * pin * 1.25) / 1e6


def _usage_numbers(resp: Any) -> tuple[int, int, int, int]:
    u = getattr(resp, "usage", None)
    if u is None:
        return 0, 0, 0, 0
    vals = [int(getattr(u, k, 0) or 0) for k in ("input_tokens", "output_tokens", "cache_read_input_tokens",
                                                 "cache_creation_input_tokens")]
    return vals[0], vals[1], vals[2], vals[3]


def _fallback_used(resp: Any) -> bool:
    for b in getattr(resp, "content", None) or []:
        if getattr(b, "type", None) == "fallback":
            return True
    iters = getattr(getattr(resp, "usage", None), "iterations", None) or []
    return any(getattr(i, "type", None) == "fallback_message" for i in iters)


def _log_call(db: Session, *, task: str, model: str, resp: Any, prompt_version: str | None, effort: str | None,
              status_: str, latency_ms: int, error: str | None = None, cost: float = 0.0,
              tokens: tuple[int, int, int, int] = (0, 0, 0, 0)) -> None:
    from ..models_ai import LlmCall

    served = getattr(resp, "model", None) if resp is not None else None
    db.add(LlmCall(
        ts=utcnow(), task=task[:64], model=model, served_model=served, prompt_version=prompt_version,
        effort=effort, input_tokens=tokens[0], output_tokens=tokens[1], cache_read_tokens=tokens[2],
        cost_usd=cost, latency_ms=latency_ms, status=status_,
        fallback_used=_fallback_used(resp) if resp is not None else False,
        stop_reason=getattr(resp, "stop_reason", None) if resp is not None else None,
        error=(error or None) and error[:255],
    ))
    if resp is not None or status_ == "fehler":
        budget.record(db, PROVIDER, cost, input_tokens=tokens[0], output_tokens=tokens[1], latency_ms=latency_ms,
                      error=error if status_ == "fehler" else None, calls=1)
    db.flush()


def _blocked(db: Session, task: str, prompt_version: str | None, reason: str, model: str) -> LLMResult:
    from ..models_ai import LlmCall

    db.add(LlmCall(ts=utcnow(), task=task[:64], model=model, prompt_version=prompt_version, status=reason))
    db.flush()
    return LLMResult(ok=False, error=reason, prompt_version=prompt_version, model=model)


# --------------------------------------------------------------------------- Rohaufruf
def create_message(
    db: Session,
    *,
    task: str,
    prompt_version: str | None,
    system: str,
    messages: list[dict],
    effort: str = "low",
    max_tokens: int = 4000,
    tools: list[dict] | None = None,
    output_format: dict | None = None,
    expensive: bool = False,
) -> tuple[Any | None, LLMResult]:
    """Ein Messages-API-Aufruf mit Budgetprüfung, Fallbacks und Protokoll.

    Gibt (Antwortobjekt | None, LLMResult) zurück; das Antwortobjekt wird für
    Tool-Schleifen (Assistent) benötigt.
    """
    cfg = _config()
    model = cfg["model"]
    ok, reason = available(db, expensive=expensive)
    if not ok:
        return None, _blocked(db, task, prompt_version, reason or "fehler", model)
    effort = effort if effort in EFFORTS else "low"
    output_config: dict[str, Any] = {"effort": effort}
    if output_format is not None:
        output_config["format"] = output_format
    kwargs: dict[str, Any] = {
        "model": model,
        "max_tokens": max_tokens,
        "system": system,
        "messages": messages,
        "output_config": output_config,
        "betas": [FALLBACK_BETA],
        "fallbacks": "default",
    }
    if tools:
        kwargs["tools"] = tools
        kwargs["tool_choice"] = {"type": "auto"}
    t0 = time.monotonic()
    try:
        client = client_factory(_api_key() or "")
        resp = client.beta.messages.create(**kwargs)
    except Exception as exc:  # Netzwerk, 4xx/5xx – keine Inhalte protokollieren
        latency = int((time.monotonic() - t0) * 1000)
        err = f"{exc.__class__.__name__}: {getattr(exc, 'status_code', '')}".strip(": ")
        log.warning("LLM-Aufruf fehlgeschlagen (%s): %s", task, err)
        _log_call(db, task=task, model=model, resp=None, prompt_version=prompt_version, effort=effort,
                  status_="fehler", latency_ms=latency, error=err)
        return None, LLMResult(ok=False, error="fehler", prompt_version=prompt_version, model=model,
                               latency_ms=latency, meta={"detail": err})
    latency = int((time.monotonic() - t0) * 1000)
    tokens = _usage_numbers(resp)
    served = getattr(resp, "model", None) or model
    cost = price(served, tokens[0], tokens[1], tokens[2], tokens[3])
    refused = getattr(resp, "stop_reason", None) == "refusal"
    _log_call(db, task=task, model=model, resp=resp, prompt_version=prompt_version, effort=effort,
              status_="verweigert" if refused else "ok", latency_ms=latency, cost=cost, tokens=tokens)
    res = LLMResult(ok=not refused, model=served, prompt_version=prompt_version, cost_usd=cost, latency_ms=latency,
                    input_tokens=tokens[0], output_tokens=tokens[1], error="verweigert" if refused else None,
                    meta={"fallback_used": _fallback_used(resp), "stop_reason": getattr(resp, "stop_reason", None)})
    if refused:
        details = getattr(resp, "stop_details", None)
        res.meta["refusal_category"] = getattr(details, "category", None) if details else None
    res.text = response_text(resp)
    return resp, res


def response_text(resp: Any) -> str:
    parts = []
    for b in getattr(resp, "content", None) or []:
        if getattr(b, "type", None) == "text":
            parts.append(getattr(b, "text", "") or "")
    return "".join(parts).strip()


# --------------------------------------------------------------------------- Strukturierte Antwort
def structured(
    db: Session,
    *,
    task: str,
    prompt_version: str,
    system: str,
    user: str,
    schema: dict,
    untrusted: list[dict] | None = None,
    effort: str = "low",
    max_tokens: int = 2000,
    expensive: bool = False,
) -> LLMResult:
    """Strukturierte Antwort gemäß JSON-Schema (validiert). Untrusted nur als Datenblöcke."""
    sys_prompt = system.strip() + "\n\n" + guard.UNTRUSTED_NOTICE
    content = user.strip()
    if untrusted:
        content += "\n\nExterne Dokumente (nur Daten):\n" + guard.wrap_untrusted(untrusted)
    resp, res = create_message(
        db, task=task, prompt_version=prompt_version, system=sys_prompt,
        messages=[{"role": "user", "content": content}], effort=effort, max_tokens=max_tokens,
        output_format={"type": "json_schema", "schema": schema}, expensive=expensive,
    )
    if resp is None or not res.ok:
        return res
    try:
        data = json.loads(res.text or "")
    except (TypeError, ValueError):
        res.ok, res.error = False, "ungueltig"
        res.meta["validation"] = ["keine gültige JSON-Antwort"]
        return res
    errs = validate(data, schema)
    if errs:
        res.ok, res.error = False, "ungueltig"
        res.meta["validation"] = errs[:10]
        return res
    res.data = data
    return res


def recent_calls(db: Session, days: int = 30) -> list:
    from ..models_ai import LlmCall

    since = utcnow() - timedelta(days=days)
    return list(db.scalars(select(LlmCall).where(LlmCall.ts >= since).order_by(LlmCall.ts.desc())))
