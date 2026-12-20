"""KI-Weiterleitung an die Claude-API mit dem Schlüssel des Betreibers.

Die App ruft askClaude/askClaudeJSON auf (Coach, Essensfoto, Nährwerttabelle, Barcode-Suche, KI-Ziele); server.js
schickt das hierher. Grenzen: Anfragen je Person und Tag, Gesamtbudget je Monat (geschätzt aus den gemeldeten
Token-Zahlen und der Preisliste unten). Inhalte werden nicht gespeichert und nicht protokolliert – gespeichert wird
nur die Anzahl der Anfragen und Token je Person und Tag (für die Grenzen).
"""
from __future__ import annotations

import base64
import binascii
import datetime as dt
import logging
from decimal import Decimal

import anthropic
from fastapi import APIRouter, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from . import db
from .config import settings
from .data import json_body
from .security import ApiError, check_csrf, require_user

log = logging.getLogger("strivon.ki")
router = APIRouter()

# USD je 1 Mio. Token (Eingabe, Ausgabe); Stand der Preisliste 11/2026. Unbekannte Modelle: vorsichtig hoch geschätzt.
PRICES = {
    "claude-opus-5-5": (4.0, 20.0),
    "claude-opus-5": (5.0, 25.0),
    "claude-opus-4-8": (5.0, 25.0),
    "claude-sonnet-5-5": (2.0, 10.0),
    "claude-sonnet-5": (2.0, 10.0),
    "claude-haiku-5-5": (0.10, 0.50),
    "claude-fable-5-2": (8.0, 40.0),
}
DEFAULT_PRICE = (10.0, 50.0)
SEARCH_USD = 0.01  # je Websuche
MAX_IMAGES = 4
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_TEXT = 60_000
IMAGE_TYPES = ("image/jpeg", "image/png", "image/webp", "image/gif")
JSON_HINT = ("Antworte ausschließlich mit gültigem JSON (ohne Markdown-Codeblock, ohne Text davor oder danach).")
SYSTEM = ("Du bist der KI-Helfer der Fitness-App STRIVON. Antworte auf Deutsch, knapp und sachlich. Erfinde keine "
          "Messwerte, Nährwerte oder Fakten; wenn etwas unklar ist, sag es. Keine medizinischen Diagnosen – bei "
          "Beschwerden auf ärztlichen Rat verweisen.")

_client: anthropic.Anthropic | None = None


def client() -> anthropic.Anthropic:
    global _client
    if _client is None:
        _client = anthropic.Anthropic(api_key=settings().ki_key, timeout=120.0, max_retries=2)
    return _client


class Msg(BaseModel):
    role: str = Field(pattern="^(user|assistant)$")
    content: str = Field(max_length=MAX_TEXT)


class Bild(BaseModel):
    media_type: str
    data: str


class KiIn(BaseModel):
    messages: list[Msg] = Field(min_length=1, max_length=60)
    bilder: list[Bild] = Field(default_factory=list, max_length=MAX_IMAGES)
    websuche: bool = False
    json_: bool = Field(default=False, alias="json")
    max_tokens: int = Field(default=8000, ge=256, le=16000)


def cost_usd(model: str, inp: int, out: int, searches: int) -> float:
    pi, po = PRICES.get(model, DEFAULT_PRICE)
    return inp / 1e6 * pi + out / 1e6 * po + searches * SEARCH_USD


def _month() -> str:
    return dt.date.today().strftime("%Y-%m")


def reserve(user_id: str) -> None:
    """Prüft Tageslimit und Monatsbudget und zählt die Anfrage (vor dem Aufruf)."""
    s = settings()
    with db.conn() as c:
        spent = c.execute("SELECT cost_usd FROM ki_month WHERE month = %s", (_month(),)).fetchone()
        if spent and float(spent["cost_usd"]) >= s.ki_monthly_budget_usd:
            raise ApiError(429, "rate_limited", "Das KI-Monatsbudget dieses Servers ist aufgebraucht. "
                                                "Ab dem nächsten Monat geht es weiter.", grund="monatsbudget")
        row = c.execute("""INSERT INTO ki_usage(user_id, day, requests) VALUES (%s, current_date, 1)
                           ON CONFLICT (user_id, day) DO UPDATE SET requests = ki_usage.requests + 1
                           WHERE ki_usage.requests < %s RETURNING requests""", (user_id, s.ki_daily_requests)).fetchone()
        if not row:
            raise ApiError(429, "rate_limited", f"Dein KI-Limit für heute ({s.ki_daily_requests} Anfragen) ist erreicht. "
                                                "Morgen geht es weiter.", grund="tageslimit")
        c.execute("""INSERT INTO ki_month(month, requests) VALUES (%s, 1)
                     ON CONFLICT (month) DO UPDATE SET requests = ki_month.requests + 1""", (_month(),))


def record(user_id: str, model: str, inp: int, out: int, searches: int) -> None:
    with db.conn() as c:
        c.execute("""UPDATE ki_usage SET input_tokens = input_tokens + %s, output_tokens = output_tokens + %s,
                     searches = searches + %s WHERE user_id = %s AND day = current_date""", (inp, out, searches, user_id))
        c.execute("UPDATE ki_month SET cost_usd = cost_usd + %s WHERE month = %s",
                  (Decimal(str(round(cost_usd(model, inp, out, searches), 6))), _month()))


def _image_blocks(bilder: list[Bild]) -> list[dict]:
    blocks = []
    for b in bilder:
        mt = b.media_type.lower().strip()
        if mt == "image/jpg":
            mt = "image/jpeg"
        if mt not in IMAGE_TYPES:
            raise ApiError(400, "image_rejected", "Dieses Bildformat wird nicht unterstützt (JPEG, PNG, WebP, GIF).")
        data = b.data.split(",", 1)[1] if b.data.startswith("data:") else b.data
        try:
            raw = base64.b64decode(data, validate=True)
        except (binascii.Error, ValueError) as e:
            raise ApiError(400, "image_rejected", "Bild konnte nicht gelesen werden.") from e
        if len(raw) > MAX_IMAGE_BYTES:
            raise ApiError(413, "image_rejected", "Bild zu groß (höchstens 5 MB).")
        blocks.append({"type": "image", "source": {"type": "base64", "media_type": mt, "data": data}})
    return blocks


def build_messages(body: KiIn) -> list[dict]:
    msgs: list[dict] = [{"role": m.role, "content": m.content} for m in body.messages]
    if msgs[-1]["role"] != "user":
        raise ApiError(400, "eingabe", "Die letzte Nachricht muss von der Person kommen.")
    if sum(len(m["content"]) for m in msgs) > MAX_TEXT * 2:
        raise ApiError(413, "zu_gross", "Zu viel Text für eine Anfrage.")
    if body.bilder:
        msgs[-1] = {"role": "user", "content": [*_image_blocks(body.bilder), {"type": "text", "text": msgs[-1]["content"]}]}
    return msgs


def ask(user_id: str, body: KiIn, *, effort: str | None = None) -> dict:
    """Ruft Claude auf und gibt {text, modell} zurück; Fehler als ApiError im Vokabular der App."""
    s = settings()
    messages = build_messages(body)
    system = SYSTEM + (" " + JSON_HINT if body.json_ else "")
    tools = [{"type": "web_search_20260318", "name": "web_search", "max_uses": 3}] if body.websuche else []
    reserve(user_id)
    total_in = total_out = searches = 0
    model = s.ki_model
    try:
        for _ in range(4):  # pause_turn (lange Websuche) höchstens dreimal fortsetzen
            kwargs = dict(model=s.ki_model, max_tokens=body.max_tokens, system=system, messages=messages,
                          betas=["server-side-fallback-2026-07-01"], fallbacks="default")
            if tools:
                kwargs["tools"] = tools
            if effort:
                kwargs["output_config"] = {"effort": effort}
            resp = client().beta.messages.create(**kwargs)
            model = getattr(resp, "model", None) or model
            u = resp.usage
            total_in += (u.input_tokens or 0) + (getattr(u, "cache_creation_input_tokens", 0) or 0) + (getattr(u, "cache_read_input_tokens", 0) or 0)
            total_out += u.output_tokens or 0
            stu = getattr(u, "server_tool_use", None)
            searches += (getattr(stu, "web_search_requests", 0) or 0) if stu else 0
            if resp.stop_reason == "pause_turn":
                messages = [*messages, {"role": "assistant", "content": resp.content}]
                continue
            break
    except anthropic.RateLimitError as e:
        raise ApiError(429, "rate_limited", "Die KI ist gerade ausgelastet. Bitte gleich noch einmal versuchen.", grund="anbieter") from e
    except anthropic.AuthenticationError as e:
        log.error("KI-Schlüssel abgelehnt")
        raise ApiError(503, "unavailable", "Der KI-Schlüssel dieses Servers wurde abgelehnt. Bitte den Betreiber informieren.") from e
    except anthropic.BadRequestError as e:
        log.warning("KI-Anfrage abgelehnt: %s", getattr(e, "status_code", ""))
        if body.bilder:
            raise ApiError(400, "image_rejected", "Das Bild konnte nicht verarbeitet werden – anderes Foto versuchen.") from e
        raise ApiError(400, "eingabe", "Die Anfrage wurde von der KI abgelehnt.") from e
    except (anthropic.APIConnectionError, anthropic.APITimeoutError) as e:
        raise ApiError(503, "unavailable", "Die KI ist gerade nicht erreichbar. Bitte später erneut versuchen.") from e
    except anthropic.APIStatusError as e:
        log.warning("KI-Fehler %s", e.status_code)
        raise ApiError(503, "unavailable", "Die KI ist gerade nicht erreichbar. Bitte später erneut versuchen.") from e
    finally:
        if total_in or total_out:
            record(user_id, model, total_in, total_out, searches)
    if resp.stop_reason == "refusal":
        raise ApiError(422, "refused", "Die KI hat diese Anfrage abgelehnt.")
    text = "".join(getattr(b, "text", "") for b in resp.content if getattr(b, "type", "") == "text").strip()
    if not text:
        raise ApiError(502, "leer", "Die KI hat keine Antwort geliefert. Bitte erneut versuchen.")
    return {"text": text, "modell": model, "abgeschnitten": resp.stop_reason == "max_tokens"}


@router.post("/konto/ki")
async def ki(request: Request):
    check_csrf(request)
    raw = await json_body(request, MAX_IMAGES * MAX_IMAGE_BYTES * 4 // 3 + MAX_TEXT * 4)
    if not isinstance(raw, dict):
        raise ApiError(400, "json", "Erwartet wird ein JSON-Objekt.")
    try:
        body = KiIn.model_validate(raw)
    except ValueError as e:
        raise ApiError(400, "eingabe", "Ungültige KI-Anfrage.") from e

    def run():
        user = require_user(request)
        if not settings().ki:
            raise ApiError(503, "unavailable", "Auf diesem Server ist noch kein KI-Schlüssel hinterlegt. "
                                               "Manuelle Eingabe funktioniert weiterhin.")
        return ask(user["id"], body)
    return await run_in_threadpool(run)


@router.get("/konto/ki")
def ki_status(request: Request):
    user = require_user(request)
    s = settings()
    with db.conn() as c:
        row = c.execute("SELECT requests FROM ki_usage WHERE user_id = %s AND day = current_date", (user["id"],)).fetchone()
        month = c.execute("SELECT cost_usd FROM ki_month WHERE month = %s", (_month(),)).fetchone()
    used = row["requests"] if row else 0
    return {"verfuegbar": s.ki, "bilder": s.ki, "heute": used, "tageslimit": s.ki_daily_requests,
            "rest_heute": max(0, s.ki_daily_requests - used),
            "budget_erreicht": bool(month and float(month["cost_usd"]) >= s.ki_monthly_budget_usd)}
