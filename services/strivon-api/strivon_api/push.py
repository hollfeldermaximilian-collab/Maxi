"""Push: tägliche Coach-Nachricht (frei wählbare Uhrzeit) und Erinnerungen zur Nahrungsergänzung – als Web-Push an
Browser/Home-Bildschirm-Apps und über APNs an die iOS-App (apns.py; Geräte in derselben Tabelle, art = 'apns').

VAPID-Schlüssel erzeugt der Dienst beim ersten Bedarf selbst und legt sie verschlüsselt in der Datenbank ab
(neu erzeugen: `malinpaulainvestieren strivon push neu` – danach müssen alle Geräte Push neu einschalten).
Der Planer läuft im Dienst und schickt je Abo höchstens eine Nachricht pro Tag, ab der gewählten Uhrzeit
(bis drei Stunden danach, falls der Server kurz weg war). Inhalt: der Plan des Tages aus den synchronisierten Daten –
mit KI formuliert, wenn ein Schlüssel hinterlegt ist, sonst aus einer festen Vorlage. Es werden keine Werte erfunden.

Erinnerungen: Je Eintrag der Liste „Nahrungsergänzung“ (meta/supplements, in der App eingestellt) bis zu drei Uhrzeiten
an gewählten Wochentagen. Verschickt wird nur, wenn der Eintrag an dem Tag noch nicht abgehakt ist (metrics/<datum>.supps),
höchstens einmal je Uhrzeit (Vermerk in rate_events) und an alle Geräte der Person mit aktivem Push – auch ohne Coach-Nachricht.

Mitteilungs-Einstellungen (meta/mitteilungen, in der App unter Profil › Mitteilungen; gleiche Standardwerte wie
js/core/mitteilungen.js): Kategorien einzeln an/aus – Nachrichten, Freundschaftsanfragen, Gruppen, Training, Essen
eintragen, Wasser, Nahrungsergänzung, Wochenfazit –, „Vorschau zeigen“ (Standard aus: nur, von wem etwas kam) und eine
Ruhezeit (Standard 22–7 Uhr). In der Ruhezeit kommen keine Erinnerungen; Nachrichten und Anfragen kommen leise (ohne Ton).
Training, Essen, Wasser und Wochenfazit schickt der Server nur an Browser – die iOS-App plant sie selbst als lokale
Mitteilungen (core/erinnerungen.js), damit sie auch ohne APNs-Schlüssel und ohne Netz ankommen.
"""
from __future__ import annotations

import datetime as dt
import json
import logging
import re
import threading
import time
import urllib.parse
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from . import apns, chat, crypto, data, db
from .config import settings
from .security import ApiError, check_csrf, rate_ok, require_user

log = logging.getLogger("strivon.push")
router = APIRouter()

WEEKDAYS = ("Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag")
# Nur echte Push-Dienste der Browser (verhindert, dass der Server beliebige Adressen aufruft)
PUSH_HOSTS = ("fcm.googleapis.com", "updates.push.services.mozilla.com")
PUSH_SUFFIXES = (".push.apple.com", ".notify.windows.com", ".push.services.mozilla.com")
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
WINDOW = dt.timedelta(hours=3)
SUPP_WINDOW = dt.timedelta(hours=2)
ERINNERUNG_WINDOW = dt.timedelta(hours=1)
KATEGORIEN = ("chat", "freunde", "gruppen", "training", "essen", "wasser", "supps", "wochenfazit")
STANDARD = {"chat": True, "freunde": True, "gruppen": True, "training": True, "essen": True, "wasser": False,
            "supps": True, "wochenfazit": True, "vorschau": False, "ruhe": {"an": True, "von": "22:00", "bis": "07:00"},
            "trainingVorlauf": 30, "essenZeit": "19:30", "wasserZeiten": ["11:00", "15:00", "18:00"], "fazitZeit": "18:00"}
VORLAUF = (0, 15, 30, 60)


# ------------------------------------------------------------------ VAPID
def _settings_get(c, key: str):
    row = c.execute("SELECT value FROM settings WHERE key = %s", (key,)).fetchone()
    return crypto.decrypt_json(row["value"], f"einstellung|{key}") if row else None


def _settings_set(c, key: str, value) -> None:
    c.execute("""INSERT INTO settings(key, value) VALUES (%s, %s)
                 ON CONFLICT (key) DO UPDATE SET value = excluded.value""", (key, crypto.encrypt_json(value, f"einstellung|{key}")))


def new_vapid() -> dict:
    key = ec.generate_private_key(ec.SECP256R1())
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
    pub = key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    return {"private_pem": pem, "public_key": crypto.b64url(pub), "created": dt.datetime.now(dt.UTC).isoformat()}


def vapid(c=None, *, regenerate: bool = False) -> dict:
    def run(cx):
        cx.execute("SELECT pg_advisory_xact_lock(hashtext('strivon-vapid'))")
        cur = None if regenerate else _settings_get(cx, "vapid")
        if not cur:
            cur = new_vapid()
            _settings_set(cx, "vapid", cur)
            if regenerate:
                # Alte Abos gehören zum alten Schlüssel und funktionieren nicht mehr
                cx.execute("DELETE FROM push_subs")
        return cur
    if c is not None:
        return run(c)
    with db.conn() as cx:
        return run(cx)


def public_key() -> str | None:
    s = settings()
    if not (s.configured and s.push_enabled):
        return None
    try:
        return vapid()["public_key"]
    except Exception:  # noqa: BLE001 – Status soll nie an Push scheitern
        log.exception("VAPID nicht verfügbar")
        return None


# ------------------------------------------------------------------ Abo verwalten
class Keys(BaseModel):
    p256dh: str = Field(max_length=200)
    auth: str = Field(max_length=100)


class Subscription(BaseModel):
    endpoint: str = Field(max_length=1000)
    keys: Keys


class PushIn(BaseModel):
    subscription: Subscription | None = None  # Web-Push (Browser)
    apns_token: str | None = Field(default=None, max_length=300)  # iOS-App: Geräte-Token (hex)
    sandbox: bool = False  # iOS-App aus Xcode (Entwicklungs-Build) → APNs-Sandbox
    uhrzeit: str = "07:30"
    zeitzone: str = "Europe/Berlin"
    aktiv: bool = True
    coach: bool | None = None  # tägliche Coach-Nachricht; None = unverändert (neues Gerät: an)


class EndpointIn(BaseModel):
    endpoint: str | None = Field(default=None, max_length=1000)
    apns_token: str | None = Field(default=None, max_length=300)


def _device(body) -> tuple[str, str]:
    """(endpoint, art) aus Web-Push-Abo bzw. APNs-Token – genau eines von beiden."""
    if getattr(body, "apns_token", None):
        token = apns.normalize_token(body.apns_token)
        if not token:
            raise ApiError(400, "apns_token", "Ungültiger Geräte-Schlüssel (APNs).")
        return apns.endpoint_for(token), "apns"
    ep = body.subscription.endpoint if isinstance(body, PushIn) and body.subscription else getattr(body, "endpoint", None)
    if not ep:
        raise ApiError(400, "eingabe", "Push-Abo oder Geräte-Schlüssel fehlt.")
    if ep.startswith("apns:"):
        token = apns.normalize_token(ep[5:])
        if not token:
            raise ApiError(400, "apns_token", "Ungültiger Geräte-Schlüssel (APNs).")
        return apns.endpoint_for(token), "apns"
    return ep, "web"


def check_endpoint(url: str) -> None:
    u = urllib.parse.urlsplit(url)
    host = (u.hostname or "").lower()
    if u.scheme != "https" or not (host in PUSH_HOSTS or host.endswith(PUSH_SUFFIXES)):
        raise ApiError(400, "push_dienst", "Unbekannter Push-Dienst.")


def _enabled() -> None:
    s = settings()
    if not (s.configured and s.push_enabled):
        raise ApiError(503, "unavailable", "Push-Nachrichten sind auf diesem Server ausgeschaltet.")


def _zone(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError) as e:
        raise ApiError(400, "zeitzone", "Unbekannte Zeitzone.") from e


def _abo(r: dict) -> dict:
    return {"endpoint": r["endpoint"], "art": r["art"], "apns_token": r["endpoint"][5:] if r["art"] == "apns" else None,
            "uhrzeit": r["uhrzeit"], "zeitzone": r["zeitzone"], "aktiv": r["aktiv"], "coach": r["coach"],
            "zuletzt": r["last_sent"].isoformat() if r["last_sent"] else None}


@router.get("/konto/push")
def get_push(request: Request, apns_token: str | None = None):
    user = require_user(request)
    with db.conn() as c:
        rows = c.execute("""SELECT endpoint, art, uhrzeit, zeitzone, aktiv, coach, last_sent FROM push_subs WHERE user_id = %s
                            ORDER BY created_at""", (user["id"],)).fetchall()
    abos = [_abo(r) for r in rows]
    token = apns.normalize_token(apns_token) if apns_token else ""
    # ?apns_token=… → "geraet" ist das Abo genau dieses iPhones (oder null)
    geraet = next((a for a in abos if token and a["apns_token"] == token), None)
    s = settings()
    return {"vapid_public_key": public_key(), "apns": s.configured and s.push_enabled and s.apns, "abos": abos,
            "geraet": geraet}


@router.post("/konto/push")
def save_push(body: PushIn, request: Request):
    check_csrf(request)
    user = require_user(request)
    _enabled()
    endpoint, art = _device(body)
    if art == "web":
        check_endpoint(endpoint)
        p256dh, auth = body.subscription.keys.p256dh, body.subscription.keys.auth
    else:
        if not settings().apns:
            raise ApiError(503, "apns_aus", "Push an die iPhone-App ist auf diesem Server noch nicht eingerichtet.")
        p256dh = auth = None
    if not TIME_RE.match(body.uhrzeit):
        raise ApiError(400, "uhrzeit", "Uhrzeit bitte als HH:MM.")
    _zone(body.zeitzone)
    with db.conn() as c:
        if c.execute("SELECT count(*) AS n FROM push_subs WHERE user_id = %s AND endpoint <> %s",
                     (user["id"], endpoint)).fetchone()["n"] >= 10:
            raise ApiError(400, "zu_viele", "Zu viele Geräte mit Push. Bitte auf einem alten Gerät abschalten.")
        # Ein Endpunkt gehört genau einem Gerät; meldet sich dort jemand anderes an, wandert das Abo mit
        c.execute("""INSERT INTO push_subs(endpoint, user_id, p256dh, auth, uhrzeit, zeitzone, aktiv, coach, art, sandbox)
                     VALUES (%s, %s, %s, %s, %s, %s, %s, COALESCE(%s, true), %s, %s)
                     ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh,
                       auth = excluded.auth, uhrzeit = excluded.uhrzeit, zeitzone = excluded.zeitzone,
                       aktiv = excluded.aktiv, fails = 0, art = excluded.art, sandbox = excluded.sandbox,
                       coach = CASE WHEN push_subs.user_id <> excluded.user_id THEN COALESCE(%s, true)
                                    ELSE COALESCE(%s, push_subs.coach) END,
                       last_sent = CASE WHEN push_subs.uhrzeit <> excluded.uhrzeit THEN NULL ELSE push_subs.last_sent END""",
                  (endpoint, user["id"], p256dh, auth, body.uhrzeit, body.zeitzone, body.aktiv, body.coach, art,
                   bool(body.sandbox) and art == "apns", body.coach, body.coach))
    return {"ok": True, "art": art}


@router.delete("/konto/push")
def delete_push(body: EndpointIn, request: Request):
    check_csrf(request)
    user = require_user(request)
    endpoint, _ = _device(body)
    with db.conn() as c:
        c.execute("DELETE FROM push_subs WHERE endpoint = %s AND user_id = %s", (endpoint, user["id"]))
    return {"ok": True}


@router.post("/konto/push/test")
def test_push(body: EndpointIn, request: Request):
    check_csrf(request)
    user = require_user(request)
    _enabled()
    endpoint, _ = _device(body)
    with db.conn() as c:
        if not rate_ok(c, f"push-test:{user['id']}", 5, 3600):
            raise ApiError(429, "rate_limited", "Bitte etwas warten, bevor du noch eine Testnachricht schickst.")
        sub = c.execute("SELECT * FROM push_subs WHERE endpoint = %s AND user_id = %s", (endpoint, user["id"])).fetchone()
    if not sub:
        raise ApiError(404, "abo", "Für dieses Gerät ist Push nicht eingeschaltet.")
    msg = coach_message(user["id"], dt.datetime.now(_zone(sub["zeitzone"])).date(), use_ki=False)
    ok = deliver(sub, {**msg, "title": "Test: " + msg["title"]})
    if not ok:
        raise ApiError(502, "push", "Die Testnachricht konnte nicht zugestellt werden.")
    return {"ok": True}


# ------------------------------------------------------------------ Inhalt der Nachricht
def _meta(c, user_id: str, key: str):
    d = data.read_doc(c, user_id, "meta", key)
    return d.get("value") if isinstance(d, dict) else None


def plan_for(c, user_id: str, day: dt.date) -> dict:
    """Wie plannedFor() in der App: Plan des Tages inkl. Verschiebungen und Uhrzeit."""
    plan = _meta(c, user_id, "plan")
    if not isinstance(plan, dict) or not isinstance(plan.get("days"), list):
        return {"kind": "kein_plan"}
    overrides = _meta(c, user_id, "overrides") or {}
    schedule = _meta(c, user_id, "schedule") or {}
    times = schedule.get("times") or {}
    ds = day.isoformat()
    wd = day.weekday()
    ov = overrides.get(ds) if isinstance(overrides, dict) else None
    days = [d for d in plan["days"] if isinstance(d, dict)]
    if isinstance(ov, dict) and ov.get("skip"):
        return {"kind": "ausgelassen"}
    found = None
    if isinstance(ov, dict) and ov.get("day_id"):
        found = next((d for d in days if d.get("id") == ov["day_id"]), None)
    if not found:
        found = next((d for d in days if d.get("weekday") == wd), None)
        if found and isinstance(overrides, dict) and any(
                isinstance(o, dict) and o.get("day_id") == found.get("id") and o.get("from") == ds for o in overrides.values()):
            return {"kind": "verschoben"}
    if not found:
        return {"kind": "ruhetag"}
    t = (ov or {}).get("time") or times.get(str(wd)) or times.get(str(found.get("weekday"))) or None
    return {"kind": "training", "title": str(found.get("title") or "Training")[:80],
            "uebungen": len(found.get("exercises") or []), "minuten": found.get("est_min") or found.get("budget_min"),
            "uhrzeit": t if isinstance(t, str) and TIME_RE.match(t.zfill(5)) else None,
            "ort": str(schedule.get("place") or "")[:60] or None}


def template_message(p: dict, day: dt.date) -> dict:
    wd = WEEKDAYS[day.weekday()]
    if p["kind"] == "kein_plan":
        return {"title": "STRIVON", "body": "Noch kein Trainingsplan gespeichert – leg in der App einen an, dann steht hier jeden Tag dein Plan."}
    if p["kind"] in ("ruhetag", "ausgelassen", "verschoben"):
        why = {"ruhetag": "Heute ist Ruhetag.", "ausgelassen": "Heute ist kein Training geplant.",
               "verschoben": "Dein Training für heute ist verschoben."}[p["kind"]]
        return {"title": f"{wd}: Erholung", "body": f"{why} Schlaf, Essen und etwas Bewegung zählen trotzdem."}
    parts = []
    if p["uebungen"]:
        parts.append(f"{p['uebungen']} Übungen")
    if p["minuten"]:
        parts.append(f"ca. {p['minuten']} min")
    if p["uhrzeit"]:
        parts.append(f"um {p['uhrzeit']}")
    if p["ort"]:
        parts.append(p["ort"])
    return {"title": f"Heute: {p['title']}", "body": (" · ".join(parts) + ". " if parts else "") + "Viel Erfolg!"}


def coach_message(user_id: str, day: dt.date, *, use_ki: bool) -> dict:
    with db.conn() as c:
        p = plan_for(c, user_id, day)
    msg = template_message(p, day)
    if use_ki and settings().ki and p["kind"] != "kein_plan":
        from . import ki
        facts = json.dumps({"wochentag": WEEKDAYS[day.weekday()], **p}, ensure_ascii=False)
        prompt = ("Schreibe eine kurze, motivierende Push-Nachricht (höchstens 2 Sätze, höchstens 160 Zeichen) für heute. "
                  "Nutze nur diese Fakten, erfinde keine Zahlen oder Übungen: " + facts + ". Nur den Nachrichtentext.")
        try:
            r = ki.ask(user_id, ki.KiIn(messages=[ki.Msg(role="user", content=prompt)], max_tokens=400), effort="low")
            text = r["text"].strip().strip('"')
            if 0 < len(text) <= 240:
                msg = {**msg, "body": text}
        except ApiError as e:
            log.info("Coach-Nachricht ohne KI (%s)", e.code)
    return {**msg, "url": "./#heute", "tag": "strivon-coach"}


# ------------------------------------------------------------------ Mitteilungs-Einstellungen (meta/mitteilungen)
def einstellungen(raw) -> dict:
    """Gespeicherte Einstellungen mit Standardwerten ergänzen und prüfen (wie einstellungen() in core/mitteilungen.js)."""
    r = raw if isinstance(raw, dict) else {}
    out = {k: r[k] if isinstance(r.get(k), bool) else STANDARD[k] for k in KATEGORIEN}
    out["vorschau"] = r.get("vorschau") is True
    ru = r.get("ruhe") if isinstance(r.get("ruhe"), dict) else {}
    zeit = lambda v, d: v if isinstance(v, str) and TIME_RE.match(v) else d  # noqa: E731
    out["ruhe"] = {"an": ru["an"] if isinstance(ru.get("an"), bool) else STANDARD["ruhe"]["an"],
                   "von": zeit(ru.get("von"), STANDARD["ruhe"]["von"]), "bis": zeit(ru.get("bis"), STANDARD["ruhe"]["bis"])}
    v = r.get("trainingVorlauf")
    out["trainingVorlauf"] = v if isinstance(v, int) and not isinstance(v, bool) and v in VORLAUF else STANDARD["trainingVorlauf"]
    out["essenZeit"] = zeit(r.get("essenZeit"), STANDARD["essenZeit"])
    wz = sorted({t for t in (r.get("wasserZeiten") or []) if isinstance(t, str) and TIME_RE.match(t)})[:6] \
        if isinstance(r.get("wasserZeiten"), list) else []
    out["wasserZeiten"] = wz or list(STANDARD["wasserZeiten"])
    out["fazitZeit"] = zeit(r.get("fazitZeit"), STANDARD["fazitZeit"])
    return out


def mitteilungen(c, user_id: str) -> dict:
    try:
        return einstellungen(_meta(c, user_id, "mitteilungen"))
    except Exception:  # noqa: BLE001 – kaputte Einstellungen: Standard statt keiner Mitteilung
        log.exception("Mitteilungs-Einstellungen nicht lesbar")
        return einstellungen(None)


def _minuten(t: str) -> int:
    hh, mm = (int(x) for x in t.split(":"))
    return hh * 60 + mm


def in_ruhe(p: dict, local: dt.datetime) -> bool:
    """Liegt die Ortszeit in der Ruhezeit? Darf über Mitternacht gehen (22:00–07:00)."""
    r = p.get("ruhe") or {}
    if not r.get("an"):
        return False
    von, bis, m = _minuten(r["von"]), _minuten(r["bis"]), local.hour * 60 + local.minute
    if von == bis:
        return False
    return von <= m < bis if von < bis else m >= von or m < bis


def _ortszeit(sub: dict, now_utc: dt.datetime) -> dt.datetime:
    try:
        return now_utc.astimezone(ZoneInfo(sub.get("zeitzone") or "Europe/Berlin"))
    except (ZoneInfoNotFoundError, ValueError):
        return now_utc.astimezone(ZoneInfo("Europe/Berlin"))


def an_personen(empfaenger: list[str], kategorie: str, msg: dict, *, badge: dict[str, int] | None = None,
                now_utc: dt.datetime | None = None) -> int:
    """Mitteilung (Nachrichten, Freunde, Gruppen) an alle aktiven Geräte der Empfänger – nur, wenn die Kategorie an ist.
    In der Ruhezeit kommt sie leise (ohne Ton). msg["vorschau"] (und msg["vorschau_titel"]) ersetzt Text (und Titel) bei
    „Vorschau zeigen“; badge = Zahl am
    App-Symbol je Person. Gibt die Zahl der Versandversuche zurück; Fehler beim Versand bleiben folgenlos."""
    s = settings()
    empfaenger = sorted({u for u in empfaenger or [] if u})
    if not (s.configured and s.push_enabled and empfaenger):
        return 0
    now_utc = now_utc or dt.datetime.now(dt.UTC)
    with db.conn() as c:
        subs = c.execute("SELECT * FROM push_subs WHERE aktiv AND user_id = ANY(%s)", (empfaenger,)).fetchall()
        prefs = {uid: mitteilungen(c, uid) for uid in {r["user_id"] for r in subs}}
    n = 0
    for sub in subs:
        p = prefs[sub["user_id"]]
        if not p.get(kategorie, True):
            continue
        m = {k: v for k, v in msg.items() if k not in ("vorschau", "vorschau_titel")}
        if p.get("vorschau") and msg.get("vorschau"):
            m["body"] = msg["vorschau"]
            m["title"] = msg.get("vorschau_titel") or m.get("title")
        if in_ruhe(p, _ortszeit(sub, now_utc)):
            m["leise"] = True
        if badge and sub["user_id"] in badge:
            m["badge"] = badge[sub["user_id"]]
        try:
            deliver(sub, m)
        except Exception:  # noqa: BLE001
            log.exception("Mitteilung (%s) fehlgeschlagen", kategorie)
        n += 1
    return n


def _heute_docs(c, user_id: str, coll: str, now_utc: dt.datetime) -> list[dict]:
    """Dokumente einer Sammlung, die in den letzten zwei Tagen geändert wurden (statt alle zu entschlüsseln)."""
    seit = (now_utc - dt.timedelta(days=2)).astimezone(dt.UTC).isoformat()
    rows = c.execute("""SELECT doc_id, body FROM docs WHERE user_id = %s AND coll = %s AND NOT deleted AND updated_at >= %s
                        LIMIT 500""", (user_id, coll, seit[:19])).fetchall()
    out = []
    for r in rows:
        try:
            out.append(crypto.decrypt_json(r["body"], data._aad(user_id, coll, r["doc_id"])) or {})
        except ValueError:
            continue
    return out


def _einmal(c, key: str) -> bool:
    """True beim ersten Mal (Vermerk in rate_events), danach False."""
    if c.execute("SELECT 1 FROM rate_events WHERE bucket = %s LIMIT 1", (key,)).fetchone():
        return False
    c.execute("INSERT INTO rate_events(bucket) VALUES (%s)", (key,))
    return True


def erinnerung_jobs(c, now_utc: dt.datetime) -> list[tuple[str, dict]]:
    """Training, Essen, Wasser und Wochenfazit für Browser-Abos (die iOS-App plant diese selbst lokal).
    Je Erinnerung höchstens einmal (Vermerk in rate_events); nie in der Ruhezeit."""
    jobs: list[tuple[str, dict]] = []
    users = c.execute("""SELECT DISTINCT ON (user_id) user_id, zeitzone FROM push_subs WHERE aktiv AND art <> 'apns'
                         ORDER BY user_id, created_at""").fetchall()
    for row in users:
        uid = row["user_id"]
        try:
            local = _ortszeit(row, now_utc)
            p = mitteilungen(c, uid)
            if in_ruhe(p, local):
                continue
            day = local.date()
            ds = day.isoformat()

            def faellig(t: str, fenster: dt.timedelta = ERINNERUNG_WINDOW, local: dt.datetime = local) -> bool:
                at = local.replace(hour=_minuten(t) // 60, minute=_minuten(t) % 60, second=0, microsecond=0)
                return at <= local < at + fenster

            if p["training"]:
                pl = plan_for(c, uid, day)
                if pl["kind"] == "training" and pl.get("uhrzeit"):
                    start = _minuten(pl["uhrzeit"].zfill(5))
                    um = max(0, start - p["trainingVorlauf"])
                    t = f"{um // 60:02d}:{um % 60:02d}"
                    erledigt = any(d.get("date") == ds and d.get("status") != "active" for d in _heute_docs(c, uid, "sessions", now_utc))
                    if faellig(t, dt.timedelta(minutes=max(15, p["trainingVorlauf"]))) and not erledigt \
                            and _einmal(c, f"tr:{uid}:{ds}"):
                        dauer = f" – ca. {pl['minuten']} min" if pl.get("minuten") else ""
                        jobs.append((uid, {"title": f"{'Gleich' if p['trainingVorlauf'] else 'Jetzt'}: {pl['title']}",
                                           "body": f"Um {pl['uhrzeit']} steht dein Training an{dauer}.",
                                           "url": "./#today", "tag": "strivon-training"}))
            if p["essen"] and faellig(p["essenZeit"], SUPP_WINDOW):
                gegessen = any(d.get("date") == ds for d in _heute_docs(c, uid, "foodlog", now_utc))
                if not gegessen and _einmal(c, f"es:{uid}:{ds}"):
                    jobs.append((uid, {"title": "Essen eintragen?", "body": "Heute ist noch nichts eingetragen. Ein Foto reicht schon.",
                                       "url": "./#nutrition", "tag": "strivon-essen"}))
            if p["wochenfazit"] and day.weekday() == 6 and faellig(p["fazitZeit"], WINDOW) and _einmal(c, f"wf:{uid}:{ds}"):
                jobs.append((uid, {"title": "Dein Wochenfazit", "body": "Wie lief deine Woche? Der Coach fasst sie dir in drei Sätzen zusammen.",
                                   "url": "./#wochenfazit", "tag": "strivon-wochenfazit"}))
            if p["wasser"]:
                for t in p["wasserZeiten"]:
                    if not faellig(t):
                        continue
                    m = data.read_doc(c, uid, "metrics", ds) or {}
                    ziel = (_meta(c, uid, "nutritionGoals") or {}).get("water_ml") or 2000
                    if (m.get("water_ml") or 0) < ziel and _einmal(c, f"wa:{uid}:{ds}:{t}"):
                        jobs.append((uid, {"title": "Ein Glas Wasser?", "body": "Bis zu deinem Trinkziel fehlt noch etwas.",
                                           "url": "./#nutrition", "tag": "strivon-wasser"}))
                    break
        except Exception:  # noqa: BLE001 – ein kaputter Eintrag darf den Planer nicht anhalten
            log.exception("Erinnerungen nicht lesbar")
    return jobs


# ------------------------------------------------------------------ Versand
def deliver(sub: dict, payload: dict) -> bool:
    if sub.get("art") == "apns":
        return deliver_apns(sub, payload)
    return deliver_web(sub, payload)


def _failed(endpoint: str, gone: bool) -> None:
    with db.conn() as c:
        if gone:
            c.execute("DELETE FROM push_subs WHERE endpoint = %s", (endpoint,))
        else:
            c.execute("UPDATE push_subs SET fails = fails + 1, aktiv = (fails + 1 < 10) WHERE endpoint = %s", (endpoint,))


def deliver_apns(sub: dict, payload: dict) -> bool:
    token = sub["endpoint"][5:]
    try:
        res = apns.send(token, payload, sandbox=bool(sub.get("sandbox")))
    except Exception:  # noqa: BLE001 – Netzfehler dürfen den Planer nicht anhalten
        log.exception("APNs-Versand fehlgeschlagen")
        _failed(sub["endpoint"], False)
        return False
    if res.ok:
        with db.conn() as c:
            c.execute("UPDATE push_subs SET fails = 0 WHERE endpoint = %s", (sub["endpoint"],))
        return True
    if res.status == 503:  # APNs auf dem Server nicht eingerichtet: Gerät behalten, nichts zählen
        return False
    log.info("APNs nicht zugestellt (%s %s)", res.status, res.reason)
    _failed(sub["endpoint"], res.gone)
    return False


def deliver_web(sub: dict, payload: dict) -> bool:
    from pywebpush import WebPushException, webpush
    from py_vapid import Vapid02
    s = settings()
    v = vapid()
    sub_claim = f"mailto:{s.legal_email}" if s.legal_email else f"https://{(s.hosts or ('localhost',))[0]}"
    try:
        webpush({"endpoint": sub["endpoint"], "keys": {"p256dh": sub["p256dh"], "auth": sub["auth"]}},
                json.dumps(payload, ensure_ascii=False), vapid_private_key=Vapid02.from_pem(v["private_pem"].encode()),
                vapid_claims={"sub": sub_claim}, ttl=4 * 3600, timeout=15)
    except WebPushException as e:
        status = getattr(e.response, "status_code", None)
        with db.conn() as c:
            if status in (404, 410):
                c.execute("DELETE FROM push_subs WHERE endpoint = %s", (sub["endpoint"],))
            else:
                c.execute("UPDATE push_subs SET fails = fails + 1, aktiv = (fails + 1 < 10) WHERE endpoint = %s", (sub["endpoint"],))
        log.info("Push nicht zugestellt (%s)", status)
        return False
    except Exception:  # noqa: BLE001 – Netzfehler dürfen den Planer nicht anhalten
        log.exception("Push-Versand fehlgeschlagen")
        with db.conn() as c:
            c.execute("UPDATE push_subs SET fails = fails + 1, aktiv = (fails + 1 < 10) WHERE endpoint = %s", (sub["endpoint"],))
        return False
    with db.conn() as c:
        c.execute("UPDATE push_subs SET fails = 0 WHERE endpoint = %s", (sub["endpoint"],))
    return True


# ------------------------------------------------------------------ Erinnerungen Nahrungsergänzung
def supp_message(s: dict) -> dict:
    """Gleicher Satz wie remindText() in der App (core/erinnerungen.js)."""
    name = str(s.get("name") or "Nahrungsergänzung").strip()[:40]
    dose = str(s.get("dose") or "").strip()[:30]
    sid = re.sub(r"[^A-Za-z0-9_-]", "", str(s.get("id") or ""))[:40]
    return {"title": f"Erinnerung: {name}", "body": f"Hast du heute schon {name}{f' ({dose})' if dose else ''} genommen?",
            "url": "./#nutrition", "tag": f"strivon-supp-{sid}"}


def supp_due_times(s: dict, local: dt.datetime) -> list[str]:
    """Uhrzeiten dieses Eintrags, die jetzt (Ortszeit) fällig sind."""
    r = s.get("remind")
    if not isinstance(r, dict) or r.get("on") is not True:
        return []
    days = [d for d in (r.get("days") or []) if isinstance(d, int) and 0 <= d <= 6] or list(range(7))
    if local.weekday() not in days:
        return []
    out = []
    for t in (r.get("times") or [])[:3]:
        if isinstance(t, str) and TIME_RE.match(t):
            hh, mm = (int(x) for x in t.split(":"))
            at = local.replace(hour=hh, minute=mm, second=0, microsecond=0)
            if at <= local < at + SUPP_WINDOW:
                out.append(t)
    return out


def supplement_jobs(c, now_utc: dt.datetime) -> list[tuple[str, dict]]:
    """Fällige Erinnerungen als (user_id, Nachricht); im selben Durchgang als versendet vermerkt."""
    jobs: list[tuple[str, dict]] = []
    users = c.execute("""SELECT DISTINCT ON (user_id) user_id, zeitzone FROM push_subs WHERE aktiv
                         ORDER BY user_id, created_at""").fetchall()
    for row in users:
        uid = row["user_id"]
        try:
            local = now_utc.astimezone(ZoneInfo(row["zeitzone"]))
            items = _meta(c, uid, "supplements")
        except Exception:  # noqa: BLE001 – ein kaputter Eintrag darf den Planer nicht anhalten
            log.exception("Erinnerungen nicht lesbar")
            continue
        if not isinstance(items, list) or not mitteilungen(c, uid)["supps"]:
            continue
        day = local.date().isoformat()
        taken = None
        for s in items[:15]:
            if not isinstance(s, dict) or not s.get("id"):
                continue
            times = supp_due_times(s, local)
            if not times:
                continue
            if taken is None:
                m = data.read_doc(c, uid, "metrics", day) or {}
                taken = {str(x) for x in m.get("supps") or []} if isinstance(m.get("supps"), list) else set()
            if str(s["id"]) in taken:
                continue
            for t in times:
                key = f"supp:{uid}:{str(s['id'])[:40]}:{day}:{t}"
                if c.execute("SELECT 1 FROM rate_events WHERE bucket = %s LIMIT 1", (key,)).fetchone():
                    continue
                c.execute("INSERT INTO rate_events(bucket) VALUES (%s)", (key,))
                jobs.append((uid, supp_message(s)))
                break  # je Eintrag höchstens eine Nachricht pro Durchgang
    return jobs


def due(sub: dict, now_utc: dt.datetime) -> dt.date | None:
    """Ortsdatum, für das jetzt eine Nachricht fällig ist (oder None)."""
    try:
        local = now_utc.astimezone(ZoneInfo(sub["zeitzone"]))
    except (ZoneInfoNotFoundError, ValueError):
        return None
    hh, mm = (int(x) for x in sub["uhrzeit"].split(":"))
    at = local.replace(hour=hh, minute=mm, second=0, microsecond=0)
    if at <= local < at + WINDOW and sub["last_sent"] != local.date():
        return local.date()
    return None


def run_once(now_utc: dt.datetime | None = None) -> int:
    """Ein Durchlauf des Planers; gibt die Zahl der Versandversuche zurück."""
    s = settings()
    if not (s.configured and s.push_enabled):
        return 0
    now_utc = now_utc or dt.datetime.now(dt.UTC)
    claimed: list[tuple[dict, dt.date]] = []
    reminders: list[tuple[str, dict]] = []
    with db.conn() as c:
        if not c.execute("SELECT pg_try_advisory_xact_lock(hashtext('strivon-planer')) AS ok").fetchone()["ok"]:
            return 0
        reminders = supplement_jobs(c, now_utc) + erinnerung_jobs(c, now_utc)
        for sub in c.execute("SELECT * FROM push_subs WHERE aktiv AND coach").fetchall():
            day = due(sub, now_utc)
            if day:
                # Erst als versendet markieren (kein doppelter Versand), dann senden
                c.execute("UPDATE push_subs SET last_sent = %s WHERE endpoint = %s", (day, sub["endpoint"]))
                claimed.append((sub, day))
    for sub, day in claimed:
        try:
            deliver(sub, coach_message(sub["user_id"], day, use_ki=True))
        except Exception:  # noqa: BLE001
            log.exception("Coach-Nachricht fehlgeschlagen")
    sent = len(claimed)
    for uid, msg in reminders:
        with db.conn() as c:
            # Die iOS-App plant Erinnerungen selbst als lokale Mitteilungen (core/erinnerungen.js) – nicht doppelt per APNs
            # (Nahrungsergänzung, Training, Essen, Wasser, Wochenfazit)
            subs = c.execute("SELECT * FROM push_subs WHERE user_id = %s AND aktiv AND art <> 'apns'", (uid,)).fetchall()
        for sub in subs:
            try:
                deliver(sub, msg)
            except Exception:  # noqa: BLE001
                log.exception("Erinnerung fehlgeschlagen")
            sent += 1
    return sent


class Scheduler:
    def __init__(self, interval_s: float = 30.0):
        self.interval = interval_s
        self.stop_event = threading.Event()
        self.thread = threading.Thread(target=self._loop, name="strivon-planer", daemon=True)

    def start(self) -> None:
        self.thread.start()

    def stop(self) -> None:
        self.stop_event.set()
        self.thread.join(timeout=5)

    def _loop(self) -> None:
        last_cleanup = 0.0
        while not self.stop_event.wait(self.interval):
            try:
                run_once()
                if time.monotonic() - last_cleanup > 3600:
                    last_cleanup = time.monotonic()
                    with db.conn() as c:  # Aufräumen: alte Zähl-Ereignisse, abgelaufene Sitzungen und Codes
                        c.execute("DELETE FROM rate_events WHERE at < now() - interval '2 days'")
                        c.execute("DELETE FROM sessions WHERE expires_at < now()")
                        c.execute("DELETE FROM email_codes WHERE created_at < now() - interval '1 day'")
                        c.execute("DELETE FROM password_codes WHERE created_at < now() - interval '1 day'")
                        c.execute("DELETE FROM login_flows WHERE created_at < now() - interval '1 hour'")
                        c.execute("DELETE FROM native_codes WHERE created_at < now() - interval '1 hour'")
                        c.execute("DELETE FROM produkt_cache WHERE fetched_at < now() - interval '2 days'")
                        chat.purge(c)  # abgelaufene Einmal-Fotos (7 Tage ungesehen) endgültig löschen
            except Exception:  # noqa: BLE001
                log.exception("Planer-Durchlauf fehlgeschlagen")
