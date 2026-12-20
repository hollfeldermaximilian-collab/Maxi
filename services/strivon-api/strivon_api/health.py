"""Automatischer Import von Tageswerten (Apple Health – und damit auch Garmin Connect, das dorthin schreibt).

Web-Apps können Apple Health nicht lesen. Der ehrliche Weg: eine Kurzbefehle-Automation auf dem iPhone liest die
Werte aus Health und schickt sie einmal am Tag als JSON an POST /konto/health – mit einem persönlichen Token
(Authorization: Bearer …), das man in der App erzeugt und jederzeit widerrufen kann. Kein Cookie, kein Passwort.

Werte landen als Eintrag in "metrics" (ein Dokument je Datum) und Trainings in "activities" – genau im Format der App,
und über die normale Synchronisierung auf allen Geräten. Von Hand eingetragene Werte werden nie überschrieben.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import math
import re
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from . import crypto, data, db
from .config import settings
from .security import ApiError, check_csrf, rate_ok, require_user

router = APIRouter()

QUELLE = "Apple Health"
MAX_BODY = 256 * 1024
MAX_WORKOUTS = 50
DEDUP_S = 120
TZ = "Europe/Berlin"

# Feld der App → (erlaubte Namen in der Anfrage, Grenzen, Nachkommastellen, Zusammenfassung bei Listen)
FIELDS = {
    "steps": (("schritte", "steps"), (0, 150_000), 0, "summe"),
    "sleep_min": (("schlaf_min", "sleep_min"), (0, 1440), 0, "summe"),
    "rhr": (("ruhepuls", "rhr", "resting_hr"), (25, 150), 0, "letzter"),
    "hrv": (("hrv",), (5, 300), 0, "mittel"),
    "weight": (("gewicht", "weight"), (25, 400), 1, "letzter"),
    "body_fat_pct": (("koerperfett", "körperfett", "body_fat_pct", "body_fat"), (3, 70), 1, "letzter"),
    "muscle_kg": (("muskelmasse", "muscle_kg", "muscle_mass"), (10, 150), 1, "letzter"),
}
SPORT_WORDS = [
    ("run", ("lauf", "run", "jogg")),
    ("bike", ("rad", "cycl", "bike", "fahrrad", "spinning")),
    ("swim", ("schwimm", "swim")),
    ("walk", ("geh", "walk", "wander", "hik", "spazier")),
    ("row", ("ruder", "row")),
    ("hiit", ("hiit", "intervall", "high intensity", "hochintensiv")),
    ("yoga", ("yoga",)),
    ("mobility", ("pilates", "dehn", "flexib", "mobil", "stretch", "cooldown", "abwärm")),
    ("strength", ("kraft", "strength", "gewicht", "functional", "funktional", "core")),
    ("team", ("fußball", "fussball", "soccer", "basketball", "handball", "volleyball", "hockey", "tennis", "rugby", "football")),
]


class Unparseable(ValueError):
    pass


# ------------------------------------------------------------------ Zahlen aus Kurzbefehlen lesen
def number(v, *, integer: bool = False) -> float:
    if isinstance(v, bool):
        raise Unparseable("bool")
    if isinstance(v, (int, float)):
        f = float(v)
    elif isinstance(v, str):
        t = v.strip().replace("\u00a0", " ").replace("\u202f", " ")
        m = re.search(r"-?\d[\d.,' ]*", t)
        if not m:
            raise Unparseable(v)
        n = m.group(0).strip().replace("'", "").replace(" ", "")
        if integer and re.fullmatch(r"\d{1,3}([.,]\d{3})+", n):
            n = n.replace(".", "").replace(",", "")  # 8.432 Schritte (deutsche Tausenderpunkte)
        elif "," in n and "." in n:
            n = n.replace(".", "").replace(",", ".") if n.rfind(",") > n.rfind(".") else n.replace(",", "")
        else:
            n = n.replace(",", ".")
        f = float(n)
    else:
        raise Unparseable(type(v).__name__)
    if not math.isfinite(f):
        raise Unparseable("inf")
    return f


def aggregate(values, how: str, integer: bool) -> float:
    vals = values if isinstance(values, list) else [values]
    nums = []
    for x in vals:
        if isinstance(x, dict):  # {"wert": …} / {"value": …}
            x = x.get("wert", x.get("value"))
        if x is None or x == "":
            continue
        nums.append(number(x, integer=integer))
    if not nums:
        raise Unparseable("leer")
    if how == "summe":
        return sum(nums)
    if how == "mittel":
        return sum(nums) / len(nums)
    return nums[-1]


def _date(v, default: dt.date) -> dt.date:
    if not v:
        return default
    s = str(v).strip()
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})", s) or None
    if m:
        return dt.date(int(m[1]), int(m[2]), int(m[3]))
    m = re.match(r"(\d{1,2})\.(\d{1,2})\.(\d{4})", s)
    if m:
        return dt.date(int(m[3]), int(m[2]), int(m[1]))
    raise Unparseable(s)


def _datetime(v) -> dt.datetime | None:
    if not v:
        return None
    s = str(v).strip().replace(" ", "T", 1)
    try:
        t = dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        m = re.match(r"(\d{1,2})\.(\d{1,2})\.(\d{4}),?\s*T?(\d{1,2}):(\d{2})", str(v).strip())
        if not m:
            return None
        t = dt.datetime(int(m[3]), int(m[2]), int(m[1]), int(m[4]), int(m[5]))
    if t.tzinfo is None:
        t = t.replace(tzinfo=ZoneInfo(TZ))
    return t.astimezone(dt.UTC)


def sport_of(name: str) -> str:
    n = (name or "").lower()
    for key, words in SPORT_WORDS:
        # Nur am Wortanfang suchen ("Traditionelles Krafttraining" ist kein Radfahren)
        if any(re.search(r"(?<![a-zäöüß])" + re.escape(w), n) for w in words):
            return key
    return "other"


def _pick(body: dict, names: tuple[str, ...]):
    for k in names:
        if k in body and body[k] not in (None, "", []):
            return body[k]
    return None


def parse(body: dict, today: dt.date) -> tuple[dt.date, dict, list[dict], list[str]]:
    """Liest Tageswerte und Trainings; gibt (datum, werte, trainings, hinweise) zurück."""
    if not isinstance(body, dict):
        raise ApiError(400, "json", "Erwartet wird ein JSON-Objekt.")
    notes: list[str] = []
    try:
        day = _date(_pick(body, ("datum", "date", "tag")), today)
    except (Unparseable, ValueError) as e:
        raise ApiError(400, "datum", "Datum bitte als JJJJ-MM-TT.") from e
    if day > today + dt.timedelta(days=1) or day < today - dt.timedelta(days=60):
        raise ApiError(400, "datum", "Datum liegt außerhalb des erlaubten Zeitraums (letzte 60 Tage).")
    vals: dict = {}
    for field, (names, (lo, hi), dec, how) in FIELDS.items():
        raw = _pick(body, names)
        if raw is None and field == "sleep_min":
            raw_h = _pick(body, ("schlaf_h", "sleep_h", "schlaf_stunden"))
            if raw_h is not None:
                try:
                    vals[field] = round(aggregate(raw_h, "summe", False) * 60)
                except Unparseable:
                    notes.append("schlaf_h unlesbar")
                    continue
                if not lo <= vals[field] <= hi:
                    notes.append(f"{field} außerhalb {lo}–{hi}")
                    del vals[field]
            continue
        if raw is None:
            continue
        try:
            v = aggregate(raw, how, integer=dec == 0)
        except Unparseable:
            notes.append(f"{field} unlesbar")
            continue
        if field == "body_fat_pct" and 0 < v <= 1:
            v *= 100  # Health liefert Körperfett manchmal als Anteil (0,18 = 18 %)
        v = round(v, dec) if dec else int(round(v))
        if not lo <= v <= hi:
            notes.append(f"{field} außerhalb {lo}–{hi}")
            continue
        vals[field] = v
    workouts = []
    raw_w = _pick(body, ("trainings", "workouts")) or []
    if isinstance(raw_w, dict):
        raw_w = [raw_w]
    if not isinstance(raw_w, list):
        raise ApiError(400, "trainings", "trainings muss eine Liste sein.")
    for w in raw_w[:MAX_WORKOUTS]:
        if not isinstance(w, dict):
            continue
        start = _datetime(_pick(w, ("start", "beginn", "startdatum", "start_date")))
        try:
            if _pick(w, ("dauer_sec", "duration_sec")) is not None:
                dur = number(_pick(w, ("dauer_sec", "duration_sec")))
            elif _pick(w, ("dauer_min", "duration_min", "dauer")) is not None:
                dur = number(_pick(w, ("dauer_min", "duration_min", "dauer"))) * 60
            else:
                end = _datetime(_pick(w, ("ende", "end", "enddatum", "end_date")))
                dur = (end - start).total_seconds() if end and start else None
        except Unparseable:
            dur = None
        if not start or not dur or not 60 <= dur <= 24 * 3600:
            notes.append("training ohne gültigen Start/Dauer übersprungen")
            continue
        dist = None
        try:
            if _pick(w, ("distanz_m", "distance_m")) is not None:
                dist = number(_pick(w, ("distanz_m", "distance_m")))
            elif _pick(w, ("distanz_km", "distance_km", "distanz")) is not None:
                dist = number(_pick(w, ("distanz_km", "distance_km", "distanz"))) * 1000
        except Unparseable:
            dist = None
        if dist is not None and not 0 < dist <= 1_000_000:
            dist = None
        stats = {}
        for key, names, lo, hi in (("avg_hr", ("puls", "avg_hr", "durchschnittspuls"), 30, 230),
                                   ("max_hr", ("maxpuls", "max_hr"), 30, 240),
                                   ("kcal", ("kcal", "kalorien", "energie"), 1, 10000),
                                   ("elev_gain_m", ("hoehenmeter", "höhenmeter", "elev_gain_m"), 0, 10000)):
            try:
                x = _pick(w, names)
                if x is not None:
                    x = round(number(x))
                    if lo <= x <= hi:
                        stats[key] = x
            except Unparseable:
                pass
        art = str(_pick(w, ("art", "type", "typ", "name")) or "")[:60]
        workouts.append({"sport": sport_of(art), "art": art, "start": start, "duration_sec": int(round(dur)),
                         "distance_m": int(round(dist)) if dist else None, "stats": stats})
    if not vals and not workouts:
        raise ApiError(400, "leer", "Keine lesbaren Werte gefunden.", hinweise=notes)
    return day, vals, workouts, notes


# ------------------------------------------------------------------ Zusammenführen
def merge_metrics(c, user_id: str, day: dt.date, vals: dict) -> dict:
    ds = day.isoformat()
    cur = data.read_doc(c, user_id, "metrics", ds) or {}
    last = dict((cur.get("import") or {}).get("werte") or {})
    taken, kept = {}, []
    for k, v in vals.items():
        have = cur.get(k)
        # Ein Wert gilt als "von Hand", wenn er nicht genau dem zuletzt importierten Wert entspricht → bleibt stehen
        if have not in (None, "") and have != v and last.get(k) != have:
            kept.append(k)
            continue
        taken[k] = v
    if not taken:
        return {"datum": ds, "uebernommen": [], "behalten": kept}
    now = data.iso_now()
    last.update(taken)
    doc = {**cur, "id": ds, "date": ds, **taken,
           "import": {"quelle": QUELLE, "felder": sorted(last), "werte": last, "am": now},
           "updated_at": now, "rev": int(cur.get("rev") or 0) + 1}
    doc.setdefault("source", "health")
    doc.setdefault("created_at", now)
    data.write_doc(c, user_id, "metrics", ds, doc)
    return {"datum": ds, "uebernommen": sorted(taken), "behalten": kept}


def merge_workouts(c, user_id: str, workouts: list[dict]) -> dict:
    if not workouts:
        return {"neu": 0, "doppelt": 0}
    existing = []
    for a in data.all_docs(c, user_id, "activities"):
        try:
            existing.append(dt.datetime.fromisoformat(str(a.get("start", "")).replace("Z", "+00:00")))
        except ValueError:
            pass
    existing = [e if e.tzinfo else e.replace(tzinfo=ZoneInfo(TZ)) for e in existing]
    new = dup = 0
    for w in workouts:
        if any(abs((e - w["start"]).total_seconds()) <= DEDUP_S for e in existing):
            dup += 1
            continue
        start_iso = w["start"].strftime("%Y-%m-%dT%H:%M:%S.000Z")
        aid = "hk-" + hashlib.sha256(f"{start_iso}|{w['sport']}".encode()).hexdigest()[:16]
        now = data.iso_now()
        local_day = w["start"].astimezone(ZoneInfo(TZ)).date().isoformat()
        doc = {"id": aid, "sport": w["sport"], "title": w["art"] or None, "date": local_day, "start": start_iso,
               "duration_sec": w["duration_sec"], "distance_m": w["distance_m"], "rpe": None, "notes": "",
               "source": QUELLE, "stats": w["stats"] or None, "created_at": now, "updated_at": now, "rev": 1}
        if not doc["title"]:
            del doc["title"]
        data.write_doc(c, user_id, "activities", aid, doc)
        existing.append(w["start"])
        new += 1
    return {"neu": new, "doppelt": dup}


# ------------------------------------------------------------------ Endpunkte
def _enabled() -> None:
    s = settings()
    if not (s.configured and s.health_import_enabled):
        raise ApiError(503, "unavailable", "Der Health-Import ist auf diesem Server ausgeschaltet.")


def _token_user(request: Request) -> str:
    auth = request.headers.get("authorization", "")
    raw = auth[7:].strip() if auth.lower().startswith("bearer ") else (request.headers.get("x-strivon-token") or "").strip()
    if not raw.startswith("stv_") or len(raw) > 200:
        raise ApiError(401, "token", "Persönlicher Import-Token fehlt oder ist ungültig.")
    with db.conn() as c:
        row = c.execute("UPDATE health_tokens SET last_used_at = now() WHERE token_hash = %s RETURNING user_id",
                        (crypto.digest("health", raw),)).fetchone()
    if not row:
        raise ApiError(401, "token", "Persönlicher Import-Token fehlt oder ist ungültig.")
    return row["user_id"]


@router.post("/konto/health")
async def import_health(request: Request):
    _enabled()
    body = await data.json_body(request, MAX_BODY)

    def run():
        user_id = _token_user(request)
        today = dt.datetime.now(ZoneInfo(TZ)).date()
        day, vals, workouts, notes = parse(body, today)
        with db.conn() as c:
            if not rate_ok(c, f"health:{user_id}", 60, 3600):
                raise ApiError(429, "rate_limited", "Zu viele Importe in kurzer Zeit.")
        with db.conn() as c:
            m = merge_metrics(c, user_id, day, vals) if vals else None
            w = merge_workouts(c, user_id, workouts)
        return {"ok": True, "werte": m, "trainings": w, "hinweise": notes}
    return JSONResponse(await run_in_threadpool(run), headers={"Cache-Control": "no-store"})


@router.get("/konto/health/token")
def token_state(request: Request):
    user = require_user(request)
    with db.conn() as c:
        row = c.execute("SELECT created_at, last_used_at FROM health_tokens WHERE user_id = %s", (user["id"],)).fetchone()
    return {"aktiv": bool(row), "erstellt": row["created_at"].isoformat() if row else None,
            "zuletzt_benutzt": row["last_used_at"].isoformat() if row and row["last_used_at"] else None}


@router.post("/konto/health/token")
def token_new(request: Request):
    """Erzeugt einen neuen Token (ersetzt den alten). Er wird nur dieses eine Mal im Klartext gezeigt."""
    check_csrf(request)
    user = require_user(request)
    _enabled()
    raw = "stv_" + crypto.token(32)
    with db.conn() as c:
        c.execute("""INSERT INTO health_tokens(user_id, token_hash) VALUES (%s, %s)
                     ON CONFLICT (user_id) DO UPDATE SET token_hash = excluded.token_hash, created_at = now(), last_used_at = NULL""",
                  (user["id"], crypto.digest("health", raw)))
    return JSONResponse({"token": raw, "adresse": "/konto/health"}, headers={"Cache-Control": "no-store"})


@router.delete("/konto/health/token")
def token_revoke(request: Request):
    check_csrf(request)
    user = require_user(request)
    with db.conn() as c:
        c.execute("DELETE FROM health_tokens WHERE user_id = %s", (user["id"],))
    return {"ok": True}
