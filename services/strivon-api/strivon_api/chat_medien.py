"""Chat-Medien: Sprachnachrichten, Sticker, GIFs, geteilte Trainingspläne und Fotos „im Chat behalten“.

Ergänzt chat.py, ohne dessen Regeln zu ändern: Senden nur als Mitglied und unter Freunden (chat._recipients),
Blockierte sehen nichts voneinander, neue Gruppenmitglieder sehen nur, was nach ihrem Beitritt kam (Spalte `seit`,
falls vorhanden). Alles verschlüsselt (AES-256-GCM, gebunden an die Nachricht).

- Sprache: AAC/MP4 (iPhone, Safari, Chrome) oder WebM/Ogg-Opus, höchstens 2 Minuten und 1,5 MB, geprüft an den ersten
  Bytes. Nach 30 Tagen werden die Audio-Bytes gelöscht (die Nachricht bleibt als „abgelaufen“ stehen).
- Bild „im Chat behalten“: JPEG/WebP wie Einmal-Fotos, mit optionaler Bildunterschrift; beliebig oft ansehbar, bis die
  Absenderin/der Absender es löscht oder das Konto gelöscht wird.
- Sticker: nur aus der festen, selbst gezeichneten STRIVON-Auswahl (STICKER).
- Plan: eine bereinigte Kopie (Übungs-IDs, Sätze, Titel – ohne Verlauf, Gewichte, Gesundheitsdaten), höchstens 48 KB;
  Liste zeigt nur die Zusammenfassung, der ganze Plan kommt über GET /konto/freunde/plaene/{id}.
- GIFs (optional): Suche über GIPHY nur mit Schlüssel aus der Server-Umgebung (STRIVON_GIPHY_KEY), Jugendschutz „g“.
  Suche und Bilder laufen über diesen Server – Anbieter sehen nie die IP-Adresse oder das Konto der Nutzer.
"""
from __future__ import annotations

import collections
import datetime as dt
import base64
import binascii
import hashlib
import json
import logging
import os
import re
import threading
import urllib.parse

import requests
from fastapi import APIRouter, BackgroundTasks, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from . import chat, crypto, db, wortfilter
from .data import json_body
from .security import ApiError, check_csrf, rate_ok, require_user

log = logging.getLogger("strivon.chat_medien")
router = APIRouter()

ARTEN = ("sprache", "sticker", "gif", "plan", "bild")
MAX_SPRACHE_BYTES = 1_572_864
MAX_SPRACHE_MS = 120_000
SPRACHE_TAGE = 30
MAX_BILD_BYTES = chat.MAX_FOTO_BYTES
MAX_BILDTEXT = 300
MAX_PLAN_BYTES = 48 * 1024
GIF_SEITE = 24
GIF_MAX_BYTES = 4 * 1024 * 1024
GIF_CACHE_BYTES = 8 * 1024 * 1024  # der Dienst hat 256 MB – der Zwischenspeicher bleibt klein
GIPHY_API = "https://api.giphy.com/v1/gifs"
GIF_ID = re.compile(r"^[A-Za-z0-9]{4,40}$")
VARIANT_ID = re.compile(r"^[A-Za-z0-9_.:\-]{1,80}$")

# Eigene animierte Sticker der App (views/chatmedien.js zeichnet sie) – der Server nimmt nur diese Kennungen an
STICKER = ("hantel", "bizeps", "feuer", "rekord", "puls", "wasser", "schuh", "muskelkater", "highfive", "stoppuhr",
           "power", "ruhetag", "ziel", "shaker", "stark", "daumen")
STICKER_NAMEN = {"hantel": "Hantel", "bizeps": "Bizeps", "feuer": "Feuer", "rekord": "Neuer Rekord", "puls": "Puls",
                 "wasser": "Trink was", "schuh": "Laufen", "muskelkater": "Muskelkater", "highfive": "High Five",
                 "stoppuhr": "Pünktlich", "power": "Power", "ruhetag": "Ruhetag", "ziel": "Ziel", "shaker": "Protein",
                 "stark": "Stark", "daumen": "Daumen hoch"}
VORSCHAU = {"sprache": "Sprachnachricht", "sticker": "Sticker", "gif": "GIF", "plan": "Trainingsplan", "bild": "Foto"}


def _aad_sprache(mid: int) -> str:
    return f"sprache|{mid}"


def _aad_bild(mid: int) -> str:
    return f"chatbild|{mid}"


def _no_store(payload):
    return chat._no_store(payload)


def _now() -> dt.datetime:
    return dt.datetime.now(dt.UTC)


def giphy_key() -> str:
    return (os.environ.get("STRIVON_GIPHY_KEY") or "").strip()


# ------------------------------------------------------------------ Aufräumen
def purge(c) -> int:
    """Audio-Bytes abgelaufener Sprachnachrichten löschen (die Nachricht bleibt)."""
    return c.execute("UPDATE chat_sprache SET audio = NULL WHERE audio IS NOT NULL AND laeuft_ab <= now()").rowcount


# ------------------------------------------------------------------ Darstellung (von chat._msg_json/_vorschau genutzt)
def _body(row: dict) -> dict:
    if not row.get("body"):
        return {}
    try:
        b = crypto.decrypt_json(row["body"], chat._aad_msg(row["chat_id"], row["id"]))
    except ValueError:
        return {}
    return b if isinstance(b, dict) else {}


def inhalt(c, row: dict, uid: str) -> dict:
    """Die art-eigenen Felder einer Medien-Nachricht für die App."""
    art, b = row["art"], _body(row)
    if art == "sprache":
        s = c.execute("SELECT dauer_ms, audio IS NOT NULL AS da, laeuft_ab FROM chat_sprache WHERE nachricht_id = %s",
                      (row["id"],)).fetchone()
        return {"sprache": {"id": row["id"], "dauer_ms": s["dauer_ms"] if s else 0,
                            "verfuegbar": bool(s and s["da"] and s["laeuft_ab"] > _now())}}
    if art == "bild":
        f = c.execute("SELECT w, h, bild IS NOT NULL AS da FROM chat_bilder WHERE nachricht_id = %s", (row["id"],)).fetchone()
        return {"bild": {"id": row["id"], "w": f["w"] if f else 0, "h": f["h"] if f else 0, "text": str(b.get("text") or ""),
                         "verfuegbar": bool(f and f["da"])}}
    if art == "sticker":
        return {"sticker": b.get("sticker") if b.get("sticker") in STICKER else None}
    if art == "gif":
        g = b.get("gif") if isinstance(b.get("gif"), dict) else {}
        return {"gif": {"id": g.get("id"), "w": g.get("w") or 0, "h": g.get("h") or 0, "titel": g.get("titel") or "",
                        "verfuegbar": bool(giphy_key())}}
    if art == "plan":
        return {"plan": b.get("kurz") or {}}
    return {}


def vorschau(row: dict) -> str:
    art, b = row["art"], _body(row)
    if art == "plan":
        titel = (b.get("kurz") or {}).get("titel")
        return f"Trainingsplan: {titel}"[:80] if titel else VORSCHAU[art]
    if art == "bild" and b.get("text"):
        t = f"Foto: {b['text']}"
        return t if len(t) <= 80 else t[:79] + "…"
    if art == "sticker" and b.get("sticker") in STICKER_NAMEN:
        return f"Sticker: {STICKER_NAMEN[b['sticker']]}"
    return VORSCHAU.get(art, "")


# ------------------------------------------------------------------ Gemeinsame Hilfen
def _check() -> None:
    chat._check_enabled()


def _sichtbar(c, mid: int, uid: str, art: str) -> dict:
    """Nachricht `mid` der Art `art`, wenn `uid` sie sehen darf – sonst 404 (keine Auskunft, ob es sie gibt)."""
    msg = c.execute("SELECT id, chat_id, von, art, body FROM chat_nachrichten WHERE id = %s AND art = %s",
                    (mid, art)).fetchone()
    nf = ApiError(404, "nachricht", "Nicht gefunden.")
    if not msg:
        raise nf
    mit = c.execute("SELECT * FROM chat_mitglieder WHERE chat_id = %s AND user_id = %s", (msg["chat_id"], uid)).fetchone()
    if not mit or mid <= int(mit.get("seit") or 0):  # wer später beitrat, sieht nur, was danach kam
        raise nf
    if msg["von"] and msg["von"] != uid and chat._Graph(c).blocked(uid, msg["von"]):
        raise nf
    return msg


def _neu(c, chat_id: str, uid: str, art: str, body: dict | None, rate: tuple[int, int],
         antwort_auf: int | None = None) -> tuple[dict, list[str]]:
    """Neue Nachricht anlegen (gesperrter Chat, Ratenlimit, Empfänger und Antwort-Prüfung wie in chat.py)."""
    ch = chat._member(c, chat_id, uid, lock=True)
    if not rate_ok(c, f"chat-{art}:{uid}", *rate):
        raise ApiError(429, "rate_limited", "Zu viele Nachrichten. Bitte kurz warten.")
    g = chat._Graph(c)
    empf = chat._recipients(c, g, ch, uid)
    ref = chat._antwort_pruefen(c, g, chat_id, uid, antwort_auf or None)
    row = c.execute("INSERT INTO chat_nachrichten(chat_id, von, art, antwort_auf) VALUES (%s, %s, %s, %s) RETURNING id",
                    (chat_id, uid, art, ref)).fetchone()
    if body is not None:
        c.execute("UPDATE chat_nachrichten SET body = %s WHERE id = %s",
                  (crypto.encrypt_json(body, chat._aad_msg(chat_id, row["id"])), row["id"]))
    c.execute("UPDATE chat_mitglieder SET gelesen_bis = greatest(gelesen_bis, %s) WHERE chat_id = %s AND user_id = %s",
              (row["id"], chat_id, uid))
    return row, empf


def _fertig(c, mid: int, uid: str) -> dict:
    row = c.execute("SELECT * FROM chat_nachrichten WHERE id = %s", (mid,)).fetchone()
    return chat._msg_json(c, row, uid)


async def _roh(request: Request, limit: int, was: str) -> bytes:
    if int(request.headers.get("content-length") or 0) > limit:
        raise ApiError(413, "zu_gross", f"{was} zu groß (höchstens {limit // 1024} KB).")
    raw = await request.body()
    if len(raw) > limit:
        raise ApiError(413, "zu_gross", f"{was} zu groß (höchstens {limit // 1024} KB).")
    if not raw:
        raise ApiError(400, "leer", f"{was} fehlt.")
    return raw


def _audioart(raw: bytes, content_type: str | None) -> str:
    """audio/mp4, audio/webm oder audio/ogg – an den ersten Bytes geprüft."""
    ct = (content_type or "").split(";")[0].strip().lower()
    if raw[4:8] == b"ftyp":
        mime = "audio/mp4"
        ok = ct in ("audio/mp4", "audio/m4a", "audio/x-m4a", "audio/aac", "video/mp4")
    elif raw[:4] == b"\x1a\x45\xdf\xa3":
        mime, ok = "audio/webm", ct in ("audio/webm", "video/webm")
    elif raw[:4] == b"OggS":
        mime, ok = "audio/ogg", ct in ("audio/ogg", "application/ogg")
    else:
        mime, ok = "", False
    if not ok:
        raise ApiError(415, "audioformat", "Nur Sprachaufnahmen als AAC/MP4, WebM oder Ogg.")
    return mime


def _push(empf: list[str], text: str, chat_id: str) -> None:
    chat._push(empf, text, chat_id)


# ------------------------------------------------------------------ Status
@router.get("/konto/freunde/medien")
def medien_status(request: Request):
    _check()
    require_user(request)
    return _no_store({"sticker": list(STICKER), "gif_suche": bool(giphy_key()), "sprache_max_s": MAX_SPRACHE_MS // 1000,
                      "sprache_tage": SPRACHE_TAGE})


# ------------------------------------------------------------------ Sprachnachrichten
@router.post("/konto/freunde/chats/{chat_id}/sprache")
async def sprache_senden(chat_id: str, request: Request, background: BackgroundTasks, dauer_ms: int = 0,
                         antwort_auf: int = 0):
    check_csrf(request)
    _check()
    if not 300 <= dauer_ms <= MAX_SPRACHE_MS + 2000:
        raise ApiError(400, "dauer", "Sprachnachrichten dauern höchstens 2 Minuten.")
    raw = await _roh(request, MAX_SPRACHE_BYTES, "Sprachnachricht")
    mime = _audioart(raw, request.headers.get("content-type"))

    def run():
        user = require_user(request)
        uid = user["id"]
        with db.conn() as c:
            purge(c)
            row, empf = _neu(c, chat_id, uid, "sprache", None, (40, 3600), antwort_auf)
            c.execute("""INSERT INTO chat_sprache(nachricht_id, mime, dauer_ms, sha256, audio, laeuft_ab)
                         VALUES (%s, %s, %s, %s, %s, now() + make_interval(days => %s))""",
                      (row["id"], mime, min(dauer_ms, MAX_SPRACHE_MS), hashlib.sha256(raw).hexdigest(),
                       crypto.encrypt_bytes(raw, _aad_sprache(row["id"])), SPRACHE_TAGE))
            return empf, _fertig(c, row["id"], uid), chat._name(c, uid)

    empf, msg, absender = await run_in_threadpool(run)
    background.add_task(_push, empf, f"{absender} hat dir eine Sprachnachricht geschickt", chat_id)
    return _no_store({"nachricht": msg})


@router.get("/konto/freunde/sprache/{mid}")
def sprache_holen(mid: int, request: Request):
    _check()
    user = require_user(request)
    with db.conn() as c:
        _sichtbar(c, mid, user["id"], "sprache")
        s = c.execute("SELECT mime, audio, laeuft_ab FROM chat_sprache WHERE nachricht_id = %s", (mid,)).fetchone()
        if not s or s["audio"] is None or s["laeuft_ab"] <= _now():
            raise ApiError(410, "abgelaufen", f"Diese Sprachnachricht ist abgelaufen (sie bleibt {SPRACHE_TAGE} Tage).")
        raw = crypto.decrypt_bytes(s["audio"], _aad_sprache(mid))
    return Response(content=raw, media_type=s["mime"], headers={"Cache-Control": "no-store, private"})


# ------------------------------------------------------------------ Fotos „im Chat behalten“
@router.post("/konto/freunde/chats/{chat_id}/bilder")
async def bild_senden(chat_id: str, request: Request, background: BackgroundTasks, w: int = 0, h: int = 0,
                      antwort_auf: int = 0):
    check_csrf(request)
    _check()
    raw = await _roh(request, MAX_BILD_BYTES, "Bild")
    mime = chat._bildart(raw, request.headers.get("content-type"))
    try:
        text = urllib.parse.unquote(request.headers.get("x-bildtext") or "", errors="strict")
    except UnicodeDecodeError:
        text = ""
    text = " ".join(text.split())
    if len(text) > MAX_BILDTEXT:
        raise ApiError(400, "text", f"Bildunterschrift zu lang (höchstens {MAX_BILDTEXT} Zeichen).")
    wortfilter.pruefen(text)
    w, h = max(0, min(int(w), 8000)), max(0, min(int(h), 8000))

    def run():
        user = require_user(request)
        uid = user["id"]
        with db.conn() as c:
            row, empf = _neu(c, chat_id, uid, "bild", {"text": text}, (40, 3600), antwort_auf)
            c.execute("INSERT INTO chat_bilder(nachricht_id, mime, sha256, bild, w, h) VALUES (%s, %s, %s, %s, %s, %s)",
                      (row["id"], mime, hashlib.sha256(raw).hexdigest(), crypto.encrypt_bytes(raw, _aad_bild(row["id"])), w, h))
            return empf, _fertig(c, row["id"], uid), chat._name(c, uid)

    empf, msg, absender = await run_in_threadpool(run)
    background.add_task(_push, empf, f"{absender} hat dir ein Foto geschickt", chat_id)
    return _no_store({"nachricht": msg})


@router.get("/konto/freunde/bilder/{mid}")
def bild_holen(mid: int, request: Request):
    _check()
    user = require_user(request)
    with db.conn() as c:
        _sichtbar(c, mid, user["id"], "bild")
        f = c.execute("SELECT mime, bild FROM chat_bilder WHERE nachricht_id = %s", (mid,)).fetchone()
        if not f or f["bild"] is None:
            raise ApiError(410, "weg", "Dieses Foto ist nicht mehr da.")
        raw = crypto.decrypt_bytes(f["bild"], _aad_bild(mid))
    return Response(content=raw, media_type=f["mime"], headers={"Cache-Control": "private, max-age=86400"})


# ------------------------------------------------------------------ Sticker
class StickerIn(BaseModel):
    sticker: str = Field(max_length=40)
    antwort_auf: int | None = None


@router.post("/konto/freunde/chats/{chat_id}/sticker")
def sticker_senden(chat_id: str, body: StickerIn, request: Request, background: BackgroundTasks):
    check_csrf(request)
    _check()
    if body.sticker not in STICKER:
        raise ApiError(400, "sticker", "Diesen Sticker gibt es nicht.")
    user = require_user(request)
    uid = user["id"]
    with db.conn() as c:
        row, empf = _neu(c, chat_id, uid, "sticker", {"sticker": body.sticker}, (60, 600), body.antwort_auf)
        msg, absender = _fertig(c, row["id"], uid), chat._name(c, uid)
    background.add_task(_push, empf, f"{absender} hat dir einen Sticker geschickt", chat_id)
    return _no_store({"nachricht": msg})


# ------------------------------------------------------------------ Trainingspläne
def _zahl(v, lo: float, hi: float):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or v != v:
        return None
    return max(lo, min(hi, round(float(v), 2)))


def _text(v, n: int) -> str:
    return " ".join(str(v).split())[:n] if isinstance(v, (str, int, float)) and not isinstance(v, bool) else ""


def _satz(s) -> dict | None:
    if not isinstance(s, dict):
        return None
    reps = s.get("reps")
    if isinstance(reps, list) and len(reps) == 2:
        reps = [_zahl(reps[0], 0, 1000), _zahl(reps[1], 0, 1000)]
        reps = None if None in reps else reps
    else:
        reps = _zahl(reps, 0, 1000)
    rir = s.get("rir")
    if isinstance(rir, list) and len(rir) == 2:
        rir = [_zahl(rir[0], 0, 10), _zahl(rir[1], 0, 10)]
        rir = None if None in rir else rir
    else:
        rir = _zahl(rir, 0, 10)
    out = {"type": _text(s.get("type") or "work", 12) or "work", "reps": reps, "rest": _zahl(s.get("rest"), 0, 900),
           "unit": s.get("unit") if s.get("unit") in ("reps", "sec", "m") else "reps"}
    if rir is not None:
        out["rir"] = rir
    return out


def _uebung(e) -> dict | None:
    if not isinstance(e, dict) or not isinstance(e.get("variant_id"), str) or not VARIANT_ID.match(e["variant_id"]):
        return None
    sets = [x for x in (_satz(s) for s in (e.get("sets") or [])[:12] if isinstance(e.get("sets"), list)) if x]
    return {"variant_id": e["variant_id"], "priority": _text(e.get("priority"), 20), "reason": _text(e.get("reason"), 200),
            "sets": sets}


def _tag(d) -> dict | None:
    if not isinstance(d, dict):
        return None
    wd = d.get("weekday")
    out = {"weekday": wd if isinstance(wd, int) and not isinstance(wd, bool) and 0 <= wd <= 6 else None,
           "type": _text(d.get("type"), 20), "title": _text(d.get("title"), 80) or "Training",
           "budget_min": _zahl(d.get("budget_min"), 0, 600), "warmup_min": _zahl(d.get("warmup_min"), 0, 120),
           "est_min": _zahl(d.get("est_min"), 0, 600),
           "exercises": [x for x in (_uebung(e) for e in (d.get("exercises") or [])[:30] if isinstance(d.get("exercises"), list)) if x]}
    end = d.get("endurance")
    if isinstance(end, dict):
        segs = end.get("segments") if isinstance(end.get("segments"), list) else []
        out["endurance"] = {"title": _text(end.get("title"), 80), "kind": _text(end.get("kind"), 20),
                            "segments": [{"label": _text(s.get("label"), 120), "min": _zahl(s.get("min"), 0, 600),
                                          "target": _text(s.get("target"), 80)} for s in segs[:12] if isinstance(s, dict)]}
    else:
        out["endurance"] = None
    return out


def plan_pruefen(p) -> dict:
    """Plan aus der App bereinigen: nur bekannte Felder, Längen begrenzt, Texte durch den Wortfilter."""
    if not isinstance(p, dict):
        raise ApiError(400, "plan", "Kein Plan.")
    art = "tag" if p.get("art") == "tag" else "plan"
    days = [x for x in (_tag(d) for d in (p.get("days") or [])[:7] if isinstance(p.get("days"), list)) if x]
    if not days or (art == "tag" and len(days) != 1):
        raise ApiError(400, "plan", "Der Plan hat keine Trainingstage.")
    if not any(d["exercises"] or d["endurance"] for d in days):
        raise ApiError(400, "plan", "Der Plan hat keine Übungen.")
    out = {"art": art, "titel": _text(p.get("titel"), 80) or ("Training" if art == "tag" else "Trainingsplan"),
           "summary": _text(p.get("summary"), 300), "engine_version": _text(p.get("engine_version"), 20), "days": days}
    texte = [out["titel"], out["summary"]]
    for d in days:
        texte += [d["title"], *(e["reason"] for e in d["exercises"])]
        if d["endurance"]:
            texte += [d["endurance"]["title"], *(s["label"] for s in d["endurance"]["segments"]),
                      *(s["target"] for s in d["endurance"]["segments"])]
    wortfilter.pruefen(*texte)
    if len(json.dumps(out, ensure_ascii=False).encode()) > MAX_PLAN_BYTES:
        raise ApiError(413, "zu_gross", "Der Plan ist zu groß zum Verschicken.")
    return out


def plan_kurz(p: dict) -> dict:
    tage = p["days"]
    return {"titel": p["titel"], "art": p["art"], "tage": len(tage),
            "uebungen": sum(len(d["exercises"]) for d in tage),
            "minuten": round(sum((d.get("est_min") or d.get("budget_min") or 0) for d in tage)),
            "tag_titel": [d["title"] for d in tage][:7],
            "wochentage": [d["weekday"] for d in tage][:7]}


@router.post("/konto/freunde/chats/{chat_id}/plan")
async def plan_senden(chat_id: str, request: Request, background: BackgroundTasks):
    check_csrf(request)
    _check()
    body = await json_body(request, MAX_PLAN_BYTES + 4096)
    p = plan_pruefen((body or {}).get("plan") if isinstance(body, dict) else None)
    ref = body.get("antwort_auf") if isinstance(body.get("antwort_auf"), int) and not isinstance(body.get("antwort_auf"), bool) else None

    def run():
        user = require_user(request)
        uid = user["id"]
        with db.conn() as c:
            row, empf = _neu(c, chat_id, uid, "plan", {"plan": p, "kurz": plan_kurz(p)}, (20, 3600), ref)
            return empf, _fertig(c, row["id"], uid), chat._name(c, uid)

    empf, msg, absender = await run_in_threadpool(run)
    was = "ein Training" if p["art"] == "tag" else "einen Trainingsplan"
    background.add_task(_push, empf, f"{absender} hat dir {was} geschickt", chat_id)
    return _no_store({"nachricht": msg})


@router.get("/konto/freunde/plaene/{mid}")
def plan_holen(mid: int, request: Request):
    _check()
    user = require_user(request)
    with db.conn() as c:
        msg = _sichtbar(c, mid, user["id"], "plan")
        b = _body(msg)
        von = chat._name(c, msg["von"]) if msg["von"] else "Jemand"
    if not b.get("plan"):
        raise ApiError(410, "weg", "Dieser Plan ist nicht mehr da.")
    return _no_store({"plan": b["plan"], "von": von})


# ------------------------------------------------------------------ GIFs (GIPHY über diesen Server)
class _Cache:
    """Kleiner Zwischenspeicher im Speicher: GIF-Kennung → Adressen (aus der Suche) und Bild-Bytes (begrenzt)."""

    def __init__(self, max_bytes: int):
        self.lock, self.max = threading.Lock(), max_bytes
        self.urls: collections.OrderedDict[str, dict] = collections.OrderedDict()
        self.bytes: collections.OrderedDict[tuple[str, str], tuple[str, bytes]] = collections.OrderedDict()
        self.size = 0

    def put_urls(self, gid: str, info: dict) -> None:
        with self.lock:
            self.urls[gid] = info
            self.urls.move_to_end(gid)
            while len(self.urls) > 3000:
                self.urls.popitem(last=False)

    def get_urls(self, gid: str) -> dict | None:
        with self.lock:
            return self.urls.get(gid)

    def get_bytes(self, key) -> tuple[str, bytes] | None:
        with self.lock:
            v = self.bytes.get(key)
            if v:
                self.bytes.move_to_end(key)
            return v

    def put_bytes(self, key, mime: str, raw: bytes) -> None:
        if len(raw) > self.max // 4:
            return
        with self.lock:
            if key in self.bytes:
                return
            self.bytes[key] = (mime, raw)
            self.size += len(raw)
            while self.size > self.max and self.bytes:
                _, (_, old) = self.bytes.popitem(last=False)
                self.size -= len(old)

    def clear(self) -> None:
        with self.lock:
            self.urls.clear()
            self.bytes.clear()
            self.size = 0


CACHE = _Cache(GIF_CACHE_BYTES)


def _giphy_ok() -> str:
    key = giphy_key()
    if not key:
        raise ApiError(503, "gif_aus", "Die GIF-Suche ist auf diesem Server nicht eingerichtet.")
    return key


def _media_url(url) -> str | None:
    """Nur https-Adressen von GIPHY-Medienservern."""
    if not isinstance(url, str):
        return None
    try:
        u = urllib.parse.urlsplit(url)
    except ValueError:
        return None
    host = (u.hostname or "").lower()
    if u.scheme != "https" or not (host == "giphy.com" or host.endswith(".giphy.com")):
        return None
    return urllib.parse.urlunsplit(("https", host, u.path, "", ""))  # ohne Tracking-Parameter


def _eintrag(d: dict) -> dict | None:
    gid = d.get("id") if isinstance(d, dict) else None
    if not isinstance(gid, str) or not GIF_ID.match(gid):
        return None
    im = d.get("images") if isinstance(d.get("images"), dict) else {}
    klein = im.get("fixed_width_small") or im.get("fixed_width") or {}
    gross = im.get("fixed_width") or im.get("downsized") or klein
    k, g = _media_url(klein.get("url")), _media_url(gross.get("url"))
    if not (k and g):
        return None
    try:
        w, h = int(gross.get("width") or 0), int(gross.get("height") or 0)
    except (TypeError, ValueError):
        w = h = 0
    info = {"klein": k, "gross": g, "w": w, "h": h, "titel": _text(d.get("title"), 80)}
    CACHE.put_urls(gid, info)
    return {"id": gid, "w": w, "h": h, "titel": info["titel"]}


def _giphy(path: str, params: dict) -> dict:
    key = _giphy_ok()
    try:
        r = requests.get(f"{GIPHY_API}/{path}", params={**params, "api_key": key}, timeout=6,
                         headers={"User-Agent": "STRIVON-Server"})
    except requests.RequestException as e:
        raise ApiError(502, "gif_netz", "GIFs sind gerade nicht erreichbar. Bitte später erneut versuchen.") from e
    if r.status_code != 200:
        log.warning("GIPHY antwortet %s", r.status_code)
        raise ApiError(502, "gif_netz", "GIFs sind gerade nicht erreichbar. Bitte später erneut versuchen.")
    try:
        return r.json()
    except ValueError as e:
        raise ApiError(502, "gif_netz", "GIFs sind gerade nicht erreichbar.") from e


def _gif_info(gid: str) -> dict:
    info = CACHE.get_urls(gid)
    if info:
        return info
    d = _giphy(gid, {}).get("data")
    if not isinstance(d, dict) or not _eintrag(d) or (d.get("rating") or "g") not in ("g", "y"):
        raise ApiError(404, "gif", "Dieses GIF gibt es nicht mehr.")
    return CACHE.get_urls(gid)


class GifSucheIn(BaseModel):
    q: str = Field(default="", max_length=60)
    offset: int = Field(default=0, ge=0, le=480)


@router.post("/konto/freunde/gifs/suche")
def gif_suche(body: GifSucheIn, request: Request):
    """POST, damit der Suchbegriff nicht in Protokollen landet. Leer = beliebte GIFs."""
    check_csrf(request)
    _check()
    user = require_user(request)
    _giphy_ok()
    with db.conn() as c:
        erlaubt = rate_ok(c, f"gif-suche:{user['id']}", 120, 600)
    if not erlaubt:
        raise ApiError(429, "rate_limited", "Zu viele Suchen. Bitte kurz warten.")
    q = " ".join(body.q.split())
    if q and wortfilter.anstoessig(q):
        return _no_store({"gifs": [], "weiter": None})
    params = {"limit": GIF_SEITE, "offset": body.offset, "rating": "g"}
    data = _giphy("search", {**params, "q": q, "lang": "de"}) if q else _giphy("trending", params)
    items = [x for x in (_eintrag(d) for d in (data.get("data") or [])[:GIF_SEITE]) if x]
    total = ((data.get("pagination") or {}).get("total_count")) or 0
    weiter = body.offset + GIF_SEITE if items and body.offset + GIF_SEITE < min(int(total or 0), 500) else None
    return _no_store({"gifs": items, "weiter": weiter})


@router.get("/konto/freunde/gifs/{gid}")
def gif_bild(gid: str, request: Request, gr: str = "klein"):
    _check()
    user = require_user(request)
    if not GIF_ID.match(gid):
        raise ApiError(404, "gif", "Nicht gefunden.")
    gr = "gross" if gr == "gross" else "klein"
    hit = CACHE.get_bytes((gid, gr))
    if not hit:
        with db.conn() as c:
            erlaubt = rate_ok(c, f"gif-bild:{user['id']}", 600, 600)
        if not erlaubt:
            raise ApiError(429, "rate_limited", "Zu viele GIFs auf einmal. Bitte kurz warten.")
        url = _gif_info(gid)[gr]
        try:
            r = requests.get(url, timeout=8, stream=True, headers={"User-Agent": "STRIVON-Server"})
            mime = (r.headers.get("content-type") or "").split(";")[0].strip().lower()
            if r.status_code != 200 or mime not in ("image/gif", "image/webp"):
                raise ApiError(502, "gif_netz", "GIF nicht erreichbar.")
            raw = b""
            for part in r.iter_content(65536):
                raw += part
                if len(raw) > GIF_MAX_BYTES:
                    raise ApiError(502, "gif_gross", "GIF zu groß.")
        except requests.RequestException as e:
            raise ApiError(502, "gif_netz", "GIF nicht erreichbar.") from e
        CACHE.put_bytes((gid, gr), mime, raw)
        hit = (mime, raw)
    return Response(content=hit[1], media_type=hit[0], headers={"Cache-Control": "private, max-age=86400"})


class GifIn(BaseModel):
    gif: str = Field(max_length=40)
    antwort_auf: int | None = None


@router.post("/konto/freunde/chats/{chat_id}/gif")
def gif_senden(chat_id: str, body: GifIn, request: Request, background: BackgroundTasks):
    check_csrf(request)
    _check()
    if not GIF_ID.match(body.gif):
        raise ApiError(400, "gif", "Unbekanntes GIF.")
    info = _gif_info(body.gif)
    user = require_user(request)
    uid = user["id"]
    with db.conn() as c:
        row, empf = _neu(c, chat_id, uid, "gif", {"gif": {"id": body.gif, "w": info["w"], "h": info["h"],
                                                          "titel": info["titel"]}}, (60, 600), body.antwort_auf)
        msg, absender = _fertig(c, row["id"], uid), chat._name(c, uid)
    background.add_task(_push, empf, f"{absender} hat dir ein GIF geschickt", chat_id)
    return _no_store({"nachricht": msg})


# ------------------------------------------------------------------ Melden, Export
def meldung_inhalt(c, msg: dict, bild_b64: str | None) -> dict:
    """Was eine Meldung über diese Nachricht festhält (chat.melden). Bilder nur, wenn die App die angezeigten Bytes
    mitschickt und sie zur gespeicherten SHA-256 passen; Sprachnachrichten kopiert der Server selbst."""
    art, mid, b = msg["art"], msg["id"], _body(msg)
    if art == "bild":
        f = c.execute("SELECT mime, sha256 FROM chat_bilder WHERE nachricht_id = %s", (mid,)).fetchone()
        try:
            raw = base64.b64decode(bild_b64 or "", validate=True)
        except (binascii.Error, ValueError, TypeError):
            raw = b""
        if not f or not raw or hashlib.sha256(raw).hexdigest() != f["sha256"]:
            raise ApiError(400, "bild_passt_nicht", "Das mitgeschickte Bild passt nicht zu diesem Foto.")
        return {"mime": f["mime"], "bild": base64.b64encode(raw).decode(), "text": f"Foto: {b.get('text') or '(ohne Text)'}"}
    if art == "sprache":
        s = c.execute("SELECT mime, audio, dauer_ms FROM chat_sprache WHERE nachricht_id = %s", (mid,)).fetchone()
        if s and s["audio"] is not None:
            raw = crypto.decrypt_bytes(s["audio"], _aad_sprache(mid))
            return {"mime": s["mime"], "bild": base64.b64encode(raw).decode(),
                    "text": f"Sprachnachricht ({round(s['dauer_ms'] / 1000)} s) – Audio: chat meldung ID bild > datei"}
        return {"text": "Sprachnachricht (Audio schon abgelaufen)"}
    if art == "gif":
        g = b.get("gif") or {}
        return {"text": f"GIF giphy.com/gifs/{g.get('id')} – {g.get('titel') or ''}".strip()}
    if art == "sticker":
        return {"text": f"Sticker: {STICKER_NAMEN.get(b.get('sticker'), b.get('sticker'))}"}
    if art == "plan":
        p = b.get("plan") or {}
        texte = [p.get("titel"), p.get("summary"), *(d.get("title") for d in p.get("days") or [])]
        return {"text": "Trainingsplan: " + " · ".join(t for t in texte if t)}
    return {"text": ""}


def export(c, uid: str) -> dict:
    """Eigene Medien-Nachrichten für den Datenexport (ohne Audio-/Bild-Bytes, ohne Nachrichten anderer)."""
    out: dict = {"sprachnachrichten_gesendet": 0, "fotos_behalten": [], "sticker": [], "gifs": [], "plaene": []}
    for r in c.execute("""SELECT id, chat_id, von, art, body, created_at FROM chat_nachrichten
                          WHERE von = %s AND art = ANY(%s) ORDER BY id""", (uid, list(ARTEN))).fetchall():
        b, zeit = _body(r), chat._iso(r["created_at"])
        if r["art"] == "sprache":
            out["sprachnachrichten_gesendet"] += 1
        elif r["art"] == "bild":
            out["fotos_behalten"].append({"chat": r["chat_id"], "zeit": zeit, "text": b.get("text", "")})
        elif r["art"] == "sticker":
            out["sticker"].append({"chat": r["chat_id"], "zeit": zeit, "sticker": b.get("sticker")})
        elif r["art"] == "gif":
            out["gifs"].append({"chat": r["chat_id"], "zeit": zeit, "gif": (b.get("gif") or {}).get("id")})
        elif r["art"] == "plan":
            out["plaene"].append({"chat": r["chat_id"], "zeit": zeit, "plan": b.get("plan")})
    return out


def _clear_for_tests() -> None:
    CACHE.clear()

