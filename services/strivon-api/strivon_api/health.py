"""Automatischer Import von Tageswerten (Apple Health – und damit auch Garmin Connect, das dorthin schreibt).

Web-Apps können Apple Health nicht lesen. Der ehrliche Weg: eine Kurzbefehle-Automation auf dem iPhone liest die
Werte aus Health und schickt sie einmal am Tag als JSON an POST /konto/health – mit einem persönlichen Token
(Authorization: Bearer …), das man in der App erzeugt und jederzeit widerrufen kann. Kein Cookie, kein Passwort.

Werte landen als Eintrag in "metrics" (ein Dokument je Datum) und Trainings in "activities" – genau im Format der App,
und über die normale Synchronisierung auf allen Geräten. Von Hand eingetragene Werte werden nie überschrieben.

Die iOS-App liest Health selbst (HealthKit) und schickt dasselbe Format mit ihrer normalen Sitzung (Bearer) –
auch mehrere Tage auf einmal: {"tage": [{"datum": …, …Felder}], "trainings": […], "quelle": "ios-app"}.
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

from . import crypto, data, db, dedupe
from .config import settings
from .security import ApiError, bearer_session, check_csrf, cookie_name, current_user, rate_ok, require_user

router = APIRouter()

QUELLE = "Apple Health"
MAX_BODY = 256 * 1024
MAX_WORKOUTS = 50
MAX_TAGE = 14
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
    "active_kcal": (("aktive_energie", "aktive_kcal", "aktivkalorien", "active_kcal", "active_energy"), (0, 10_000), 0, "summe"),
    "vo2max": (("vo2max", "vo2_max", "cardiofitness"), (10, 90), 1, "letzter"),
    "distance_km": (("strecke_km", "gehstrecke_km", "distance_km"), (0, 300), 2, "summe"),
}
META_ID = "health_import"  # meta-Dokument im Konto: Stand der letzten Übertragung (für den Einrichtungs-Assistenten)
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


def _as_list(values) -> list:
    """Kurzbefehle machen aus einer Liste in einem Text-Feld Zeilen ("4210\n3000") – beides als Liste lesen."""
    if isinstance(values, list):
        return values
    if isinstance(values, str) and "\n" in values:
        return [x for x in values.splitlines() if x.strip()]
    return [values]


def aggregate(values, how: str, integer: bool) -> float:
    vals = _as_list(values)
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


_DUR = re.compile(r"(\d+(?:[.,]\d+)?)\s*(stunden|stunde|std|hrs|hr|h|minuten|minute|min|m|sekunden|sekunde|sek|sec|s)(?![a-zäöü])",
                  re.IGNORECASE)
_DUR_FACTOR = {"h": 60.0, "m": 1.0, "s": 1 / 60}


def unit_minutes(x) -> float | None:
    """Dauer mit Einheit in Minuten („1 Std., 5 Min.“, „42 min“, „1:05“, „3900 s“); ohne Einheit None."""
    if not isinstance(x, str):
        return None
    t = x.strip()
    m = re.fullmatch(r"(\d{1,2}):(\d{2})(?::(\d{2}))?", t)
    if m:
        return int(m[1]) * 60 + int(m[2]) + int(m[3] or 0) / 60
    parts = _DUR.findall(t)
    if not parts:
        return None
    total = 0.0
    for num, unit in parts:
        u = unit.lower()
        key = "h" if u in ("stunden", "stunde", "std", "hrs", "hr", "h") else "m" if u.startswith("m") else "s"
        total += float(num.replace(",", ".")) * _DUR_FACTOR[key]
    return total


def sleep_minutes(values) -> float:
    """Schlafdauer aus einem Kurzbefehl in Minuten – egal in welcher Einheit Kurzbefehle die Dauer ausgibt.

    Mit Einheit („7 Std., 12 Min.“, „1 h 30 min“, „7:12“, „25920 s“) wird genau umgerechnet. Reine Zahlen werden zuerst
    addiert und dann an der Summe erkannt: bis 24 = Stunden, bis 1440 = Minuten, sonst Sekunden."""
    with_unit, plain = 0.0, []
    for x in _as_list(values):
        if isinstance(x, dict):
            x = x.get("wert", x.get("value"))
        if x is None or x == "":
            continue
        m = unit_minutes(x)
        if m is not None:
            with_unit += m
            continue
        plain.append(number(x))
    if not plain and not with_unit:
        raise Unparseable("leer")
    total = sum(plain)
    if plain:
        total = total * 60 if total <= 24 else total if total <= 1440 else total / 60
    return with_unit + total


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


_MONTHS = {"jan": 1, "feb": 2, "mär": 3, "mar": 3, "apr": 4, "mai": 5, "may": 5, "jun": 6, "jul": 7, "aug": 8,
           "sep": 9, "okt": 10, "oct": 10, "nov": 11, "dez": 12, "dec": 12}


def _datetime(v) -> dt.datetime | None:
    if not v:
        return None
    s = str(v).strip().replace(" ", "T", 1)
    try:
        t = dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        m = re.match(r"(\d{1,2})\.(\d{1,2})\.(\d{4}),?\s*T?(\d{1,2}):(\d{2})", str(v).strip())
        if m:
            t = dt.datetime(int(m[3]), int(m[2]), int(m[1]), int(m[4]), int(m[5]))
        else:
            m = re.match(r"(\d{1,2})\.\s*([A-Za-zÄä]{3,})\.?\s+(\d{4})(?:,|\s+um)?\s+(\d{1,2}):(\d{2})", str(v).strip())
            mon = _MONTHS.get(m[2][:3].lower()) if m else None
            if not mon:
                return None
            t = dt.datetime(int(m[3]), mon, int(m[1]), int(m[4]), int(m[5]))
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
            for names_alt, conv in ((("schlaf_h", "sleep_h", "schlaf_stunden"), lambda r: aggregate(r, "summe", False) * 60),
                                    (("schlaf_sek", "sleep_sec", "schlaf_s"), lambda r: aggregate(r, "summe", False) / 60),
                                    (("schlaf", "sleep", "schlafdauer"), sleep_minutes)):
                raw_alt = _pick(body, names_alt)
                if raw_alt is None:
                    continue
                try:
                    vals[field] = round(conv(raw_alt))
                except Unparseable:
                    notes.append(f"{names_alt[0]} unlesbar")
                    break
                if not lo <= vals[field] <= hi:
                    notes.append(f"{field} außerhalb {lo}–{hi}")
                    del vals[field]
                break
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
                raw_d = _pick(w, ("dauer_min", "duration_min", "dauer"))
                um = unit_minutes(raw_d)
                dur = (um if um is not None else number(raw_d)) * 60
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
        app = dedupe.app_name(str(_pick(w, ("quelle", "source", "app")) or "")[:80], str(_pick(w, ("bundle",)) or "")[:200])
        workouts.append({"sport": sport_of(art), "art": art, "start": start, "duration_sec": int(round(dur)),
                         "distance_m": int(round(dist)) if dist else None, "stats": stats, "app": app})
    if not vals and not workouts:
        raise ApiError(400, "leer", "Keine lesbaren Werte gefunden.", hinweise=notes)
    return day, vals, workouts, notes


def parse_many(body: dict, today: dt.date) -> tuple[list[tuple[dt.date, dict]], list[dict], list[str]]:
    """Mehrere Tage (iOS-App): {"tage": [{datum, …}], "trainings": […]} – höchstens 14 Tage, leere Tage zählen nicht."""
    tage = body.get("tage")
    if not isinstance(tage, list):
        raise ApiError(400, "tage", "tage muss eine Liste sein.")
    if len(tage) > MAX_TAGE:
        raise ApiError(400, "tage", f"Höchstens {MAX_TAGE} Tage auf einmal.")
    days: list[tuple[dt.date, dict]] = []
    notes: list[str] = []
    seen: set[dt.date] = set()
    for t in tage:
        if not isinstance(t, dict):
            continue
        entry = {k: v for k, v in t.items() if k not in ("trainings", "workouts")}
        if not _pick(entry, ("datum", "date", "tag")):
            raise ApiError(400, "datum", "Jeder Tag braucht ein Datum (JJJJ-MM-TT).")
        try:
            day, vals, _, n = parse(entry, today)
        except ApiError as e:
            if e.code != "leer":
                raise
            notes.extend(e.extra.get("hinweise") or [])
            continue
        notes.extend(n)
        if day in seen:
            raise ApiError(400, "tage", f"Datum doppelt: {day.isoformat()}.")
        seen.add(day)
        days.append((day, vals))
    workouts: list[dict] = []
    raw_w = _pick(body, ("trainings", "workouts"))
    if raw_w:
        try:
            _, _, workouts, n = parse({"trainings": raw_w}, today)
            notes.extend(n)
        except ApiError as e:
            if e.code != "leer":
                raise
            notes.extend(e.extra.get("hinweise") or [])
    if not days and not workouts:
        raise ApiError(400, "leer", "Keine lesbaren Werte gefunden.", hinweise=notes)
    return days, workouts, notes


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
    """Trainings aus Health: an eine STRIVON-Einheit derselben Zeit hängen, an eine vorhandene Aktivität ergänzen
    (z. B. dasselbe Garmin-Training schon über Strava) oder als neue Aktivität anlegen (Regeln: dedupe.py)."""
    if not workouts:
        return {"neu": 0, "doppelt": 0, "verknuepft": 0}
    rows = []
    for w in workouts:
        start_iso = w["start"].astimezone(dt.UTC).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        rows.append((w, start_iso, "hk-" + hashlib.sha256(f"{start_iso}|{w['sport']}".encode()).hexdigest()[:16]))
    known = dedupe.known_ids(c, user_id, "activities", [aid for _, _, aid in rows])
    idx = dedupe.Index(c, user_id)
    new = dup = linked = 0
    for w, start_iso, aid in rows:
        if aid in known:
            dup += 1                # schon übernommen – oder von Hand gelöscht: nie wiederbeleben
            continue
        m = idx.match(w["start"], w["duration_sec"], w["sport"])
        if m:
            coll, doc = m
            idx.attach(coll, doc, dedupe.extern_entry(aid, quelle=w.get("app"), ueber=QUELLE, art=w["art"], sport=w["sport"],
                                                      start=w["start"], duration_sec=w["duration_sec"],
                                                      distance_m=w["distance_m"], stats=w["stats"]))
            if coll == "sessions":
                linked += 1
            else:
                dup += 1
            continue
        now = data.iso_now()
        local_day = w["start"].astimezone(ZoneInfo(TZ)).date().isoformat()
        doc = {"id": aid, "sport": w["sport"], "title": w["art"] or None, "date": local_day, "start": start_iso,
               "duration_sec": w["duration_sec"], "distance_m": w["distance_m"], "rpe": None, "notes": "",
               "source": QUELLE, "app": w.get("app"), "stats": w["stats"] or None, "created_at": now, "updated_at": now,
               "rev": 1}
        for k in ("title", "app"):
            if not doc[k]:
                del doc[k]
        data.write_doc(c, user_id, "activities", aid, doc)
        idx.add_activity(doc)
        known.add(aid)
        new += 1
    return {"neu": new, "doppelt": dup, "verknuepft": linked}


def record(c, user_id: str, info: dict) -> None:
    """Stand der letzten Übertragung als meta-Dokument im Konto (verschlüsselt, synchronisiert, im Export enthalten)."""
    try:
        cur = data.read_doc(c, user_id, "meta", META_ID) or {}
        value = {**(cur.get("value") or {}), **info}
        data.write_doc(c, user_id, "meta", META_ID, {"id": META_ID, "value": value, "updated_at": data.iso_now(),
                                                       "rev": int(cur.get("rev") or 0) + 1})
    except ApiError:  # z. B. Speicher voll – der Import selbst soll daran nicht scheitern
        pass


# ------------------------------------------------------------------ Endpunkte
def _enabled() -> None:
    s = settings()
    if not (s.configured and s.health_import_enabled):
        raise ApiError(503, "unavailable", "Der Health-Import ist auf diesem Server ausgeschaltet.")


def _token_user(request: Request) -> str:
    auth = request.headers.get("authorization", "")
    raw = auth[7:].strip() if auth.lower().startswith("bearer ") else (request.headers.get("x-strivon-token") or "").strip()
    if not raw.startswith("stv_") and (bearer_session(request) or request.cookies.get(cookie_name())):
        # iOS-App (Bearer-Sitzung) bzw. angemeldete Web-App (Cookie: dann mit CSRF-Prüfung)
        if not bearer_session(request) or request.cookies.get(cookie_name()):
            check_csrf(request)
        user = current_user(request)
        if not user:
            raise ApiError(401, "session_expired", "Bitte anmelden.")
        return user["id"]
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
        with db.conn() as c:
            if not rate_ok(c, f"health:{user_id}", 60, 3600):
                raise ApiError(429, "rate_limited", "Zu viele Importe in kurzer Zeit.")
        quelle = str(body.get("quelle") or "")[:40] if isinstance(body, dict) else ""
        try:
            if isinstance(body, dict) and "tage" in body:
                days, workouts, notes = parse_many(body, today)
            else:
                day, vals, workouts, notes = parse(body, today)
                days = [(day, vals)]
        except ApiError as e:
            with db.conn() as c:
                record(c, user_id, {"fehler": {"code": e.code, "meldung": e.message, "am": data.iso_now()}})
            raise
        with db.conn() as c:
            merged = [merge_metrics(c, user_id, d, v) for d, v in days if v]
            w = merge_workouts(c, user_id, workouts)
            last_day = max((d for d, _ in days), default=today)
            werte = sorted({k for _, v in days for k in v})
            record(c, user_id, {"am": data.iso_now(), "datum": last_day.isoformat(), "werte": werte,
                                "uebernommen": sorted({k for m in merged for k in m["uebernommen"]}),
                                "anzahl_trainings": len(workouts), "trainings_neu": w["neu"], "hinweise": notes[:10],
                                "fehler": None, "quelle": quelle or None})
        if isinstance(body, dict) and "tage" in body:
            return {"ok": True, "tage": merged, "trainings": w, "hinweise": notes}
        return {"ok": True, "werte": merged[0] if merged else None, "trainings": w, "hinweise": notes}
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


@router.get("/konto/health/status")
def health_status(request: Request):
    """Für den Assistenten „Mit Apple Health verbinden“: Schlüssel, letzte Übertragung und welche Werte ankamen."""
    user = require_user(request)
    s = settings()
    with db.conn() as c:
        tok = c.execute("SELECT created_at, last_used_at FROM health_tokens WHERE user_id = %s", (user["id"],)).fetchone()
        doc = data.read_doc(c, user["id"], "meta", META_ID) or {}
    v = doc.get("value") or {}
    iso = lambda t: t.isoformat() if t else None  # noqa: E731
    return JSONResponse({
        "eingeschaltet": s.configured and s.health_import_enabled,
        "aktiv": bool(tok), "erstellt": iso(tok["created_at"]) if tok else None,
        "zuletzt_benutzt": iso(tok["last_used_at"]) if tok else None,
        "letzte_uebertragung": v.get("am"), "datum": v.get("datum"), "werte": v.get("werte") or [],
        "uebernommen": v.get("uebernommen") or [], "anzahl_trainings": int(v.get("anzahl_trainings") or 0),
        "trainings_neu": int(v.get("trainings_neu") or 0), "hinweise": v.get("hinweise") or [], "fehler": v.get("fehler"),
        "kurzbefehl_url": s.health_shortcut_url or None,
    }, headers={"Cache-Control": "no-store"})
