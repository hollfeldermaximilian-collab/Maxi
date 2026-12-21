"""Verbundene Apps: Strava, Polar, WHOOP, Oura, Fitbit und Withings über ihre offiziellen OAuth2-Schnittstellen.

Ehrlich und ohne Umwege: Der Betreiber registriert STRIVON einmal beim jeweiligen Anbieter (kostenlos, offenes
Entwicklerprogramm) und trägt Client-ID und Secret auf dem Server ein (Anleitung: docs/STRIVON.md, „Verbundene Apps“).
Danach verbindet jede Person in der App ihr eigenes Konto beim Anbieter und bestätigt dort, was STRIVON lesen darf.
STRIVON liest nur – es schreibt nie etwas zum Anbieter zurück. Die Clients bekommen nur „eingerichtet ja/nein“,
nie Betreiber-Befehle oder Zugangsdaten.

Ablauf im Browser: /konto/verbindungen/<anbieter>/verbinden legt einen einmaligen Vorgang an (state, bei Fitbit
zusätzlich PKCE) und leitet zum Anbieter. Der Rückweg prüft den Vorgang (nur einmal, höchstens 10 Minuten alt,
dieselbe angemeldete Person im selben Browser), tauscht den Code serverseitig gegen Tokens und speichert sie
verschlüsselt (AES-256-GCM, gebunden an Person und Anbieter).

Ablauf in der iOS-App (ohne Webseite): POST /konto/verbindungen/<anbieter>/nativ (Bearer-Sitzung) legt den Vorgang
an und liefert die Adresse beim Anbieter; die App öffnet sie in ASWebAuthenticationSession. Der Rückruf beim Server
löst nichts ein, sondern schickt state und Code per strivon://verbindung zurück in die App; erst
POST /konto/verbindungen/<anbieter>/nativ/abschliessen mit derselben Bearer-Sitzung tauscht den Code. So kann niemand
einer anderen Person einen fremden Vorgang unterschieben: Der Code nützt nur der Sitzung, die den Vorgang begonnen hat.

Abgeholt wird beim Verbinden, beim Öffnen der App (höchstens stündlich), auf Knopfdruck und – wenn der Planer läuft –
alle 6 Stunden im Hintergrund. Was ankommt, landet im Format der App: Trainings in "activities" (Kennung
<anbieter>_<id>, nie doppelt; ein Training, das schon aus einer anderen Quelle da ist – gleiche Startzeit ±2 min –,
wird übersprungen; von Hand gelöschte kommen nicht wieder) und Tageswerte in "metrics" (ein Dokument je Datum; von
Hand eingetragene Werte werden nie überschrieben).

Nicht dabei (keine offene Schnittstelle): Garmin Connect (Partnerprogramm mit Freigabe durch Garmin). In der iOS-App
kommen Garmin, Suunto, Coros & Co. über Apple Health (deren Apps schreiben dorthin; StrivonNativePlugin liest es),
im Web über Strava (sie laden automatisch zu Strava hoch).
"""
from __future__ import annotations

import dataclasses
import datetime as dt
import hmac
import logging
import re
import threading
import time
import urllib.parse
from collections.abc import Callable
from typing import Any
from zoneinfo import ZoneInfo

import requests
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, RedirectResponse
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from . import crypto, data, db, dedupe
from .config import _env
from .security import ApiError, check_csrf, client_ip, cookie_name, current_user, host_of, origin_of, rate_ok, require_user

log = logging.getLogger("strivon.verbindungen")
router = APIRouter()

TZ = ZoneInfo("Europe/Berlin")
FLOW_TTL_S = 600
FIRST_DAYS = 90          # beim ersten Abruf so weit zurück
OVERLAP_DAYS = 3         # danach immer ein paar Tage Überlappung (nachträglich synchronisierte Uhren)
AUTO_MIN_S = 3600        # Abruf beim Öffnen der App höchstens stündlich
BACKGROUND_EVERY_S = 6 * 3600
MAX_ACTIVITIES = 400     # je Abruf
TIMEOUT_S = 20
APP_CALLBACK = "strivon://verbindung"   # Rückweg in die iOS-App (ASWebAuthenticationSession fängt das Schema ab)
NATIVE_STATE = "n."                     # Vorgänge aus der App (token_urlsafe enthält nie einen Punkt)


# ------------------------------------------------------------------ HTTP (in Tests ersetzbar)
def http(method: str, url: str, *, params: dict | None = None, data: dict | None = None, json_body: Any = None,
         headers: dict | None = None, auth: tuple[str, str] | None = None) -> tuple[int, Any]:
    """Eine Anfrage an den Anbieter; Rückgabe (HTTP-Status, JSON oder None)."""
    r = requests.request(method, url, params=params, data=data, json=json_body, auth=auth, timeout=TIMEOUT_S,
                         headers={"Accept": "application/json", "User-Agent": "STRIVON", **(headers or {})})
    try:
        body = r.json()
    except ValueError:
        body = None
    return r.status_code, body


class ProviderError(Exception):
    """code: getrennt (Zugriff beim Anbieter entzogen), limit (zu viele Anfragen), anbieter (sonstiger Fehler)."""

    def __init__(self, code: str, detail: str = ""):
        super().__init__(detail or code)
        self.code, self.detail = code, detail


# ------------------------------------------------------------------ Hilfen für Daten
def _num(v) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if f == f and abs(f) != float("inf") else None


def _utc(v) -> dt.datetime | None:
    """ISO-Zeit (mit oder ohne Zone; ohne Zone = Europa/Berlin) oder Unix-Sekunden → UTC."""
    if v is None or v == "":
        return None
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return dt.datetime.fromtimestamp(float(v), dt.UTC)
    s = str(v).strip().replace(" ", "T", 1)
    try:
        t = dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        return None
    if t.tzinfo is None:
        t = t.replace(tzinfo=TZ)
    return t.astimezone(dt.UTC)


def _iso_duration(v) -> float | None:
    """ISO-8601-Dauer (PT1H2M3.5S) → Sekunden."""
    m = re.fullmatch(r"P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?)?", str(v or "").strip())
    if not m or not any(m.groups()):
        return None
    d, h, mi, s = (float(x) if x else 0.0 for x in m.groups())
    return d * 86400 + h * 3600 + mi * 60 + s


def _day(t: dt.datetime) -> str:
    return t.astimezone(TZ).date().isoformat()


def _round_stats(stats: dict) -> dict | None:
    out = {}
    for key, (lo, hi) in {"avg_hr": (30, 230), "max_hr": (30, 240), "kcal": (1, 20000), "elev_gain_m": (0, 20000),
                          "moving_sec": (1, 7 * 86400), "elapsed_sec": (1, 7 * 86400)}.items():
        v = _num(stats.get(key))
        if v is not None and lo <= v <= hi:
            out[key] = int(round(v))
    return out or None


def activity(ext_id, sport: str, start, duration_sec, *, title: str | None = None, distance_m=None, **stats) -> dict | None:
    """Einheitliches Training; None, wenn Start oder Dauer fehlen bzw. unplausibel sind."""
    t = start if isinstance(start, dt.datetime) else _utc(start)
    dur = _num(duration_sec)
    if not t or dur is None or not 60 <= dur <= 48 * 3600 or ext_id in (None, ""):
        return None
    dist = _num(distance_m)
    return {"ext_id": str(ext_id), "sport": sport, "title": (title or "").strip()[:80] or None, "start": t,
            "duration_sec": int(round(dur)), "distance_m": int(round(dist)) if dist and 0 < dist <= 2_000_000 else None,
            "stats": _round_stats(stats)}


METRIC_RANGES = {"steps": (0, 150_000, 0), "sleep_min": (0, 1440, 0), "rhr": (25, 150, 0), "hrv": (5, 300, 0),
                 "weight": (25, 400, 1), "body_fat_pct": (3, 70, 1), "muscle_kg": (10, 150, 1)}


def put_metric(out: dict, day: str, field: str, value) -> None:
    lo, hi, dec = METRIC_RANGES[field]
    v = _num(value)
    if v is None:
        return
    v = round(v, dec) if dec else int(round(v))
    if lo <= v <= hi:
        out.setdefault(day, {})[field] = v


def _sport_from(text: str, table: list[tuple[str, tuple[str, ...]]], default: str = "other") -> str:
    n = (text or "").lower().replace("_", " ")
    for key, words in table:
        if any(w in n for w in words):
            return key
    return default


SPORT_WORDS = [  # Reihenfolge zählt: "virtualride" vor "ride", "weight" vor allem anderen
    ("strength", ("weight", "strength", "crossfit", "kraft", "functional", "calisthenics")),
    ("bike", ("ride", "cycl", "bike", "biking", "spinning")),
    ("run", ("run", "jog")),
    ("swim", ("swim",)),
    ("walk", ("walk", "hik", "wander")),
    ("row", ("row",)),
    ("hiit", ("hiit", "high intensity", "interval")),
    ("yoga", ("yoga", "pilates", "stretch", "mobility")),
    ("team", ("soccer", "football", "basketball", "handball", "volleyball", "hockey", "tennis", "rugby", "badminton",
              "squash", "padel", "baseball")),
]


def sport_of(name: str) -> str:
    return _sport_from(name, SPORT_WORDS)


def _ymd(d: dt.date) -> str:
    return d.isoformat()


def _windows(since: dt.datetime, days: int) -> list[tuple[dt.date, dt.date]]:
    """[since … heute] in Abschnitte zu höchstens `days` Tagen (manche Schnittstellen begrenzen den Zeitraum)."""
    start, end = since.astimezone(TZ).date(), dt.datetime.now(TZ).date()
    out = []
    while start <= end:
        stop = min(end, start + dt.timedelta(days=days - 1))
        out.append((start, stop))
        start = stop + dt.timedelta(days=1)
    return out


# ------------------------------------------------------------------ Anbieter
@dataclasses.dataclass
class Tokens:
    access: str
    refresh: str | None = None
    expires_at: float | None = None
    extra: dict = dataclasses.field(default_factory=dict)

    def dump(self) -> dict:
        return dataclasses.asdict(self)


class Api:
    """Abruf mit Zugangstoken; erneuert es bei Ablauf bzw. 401 einmal und speichert neue Tokens sofort."""

    def __init__(self, provider: Provider, cfg: dict, tokens: Tokens, save: Callable[[Tokens], None]):
        self.p, self.cfg, self.tokens, self.save = provider, cfg, tokens, save
        self.calls = 0

    def _refresh(self) -> None:
        if not self.tokens.refresh:
            raise ProviderError("getrennt", "kein Refresh-Token")
        self.tokens = self.p.refresh(self.cfg, self.tokens)
        self.save(self.tokens)

    def request(self, method: str, url: str, *, params: dict | None = None, data: dict | None = None) -> Any:
        if self.tokens.expires_at and self.tokens.expires_at - 60 < time.time():
            self._refresh()
        for attempt in (1, 2):
            self.calls += 1
            if self.calls > 300:
                raise ProviderError("limit", "zu viele Anfragen in einem Abruf")
            status, body = http(method, url, params=params, data=data,
                                headers={"Authorization": f"Bearer {self.tokens.access}", **self.p.api_headers})
            status = self.p.status_of(status, body)
            if status == 401 and attempt == 1 and self.tokens.refresh:
                self._refresh()
                continue
            if status == 401:
                raise ProviderError("getrennt", f"{self.p.key}: Zugriff abgelehnt")
            if status == 429:
                raise ProviderError("limit", f"{self.p.key}: Anfragelimit")
            if status == 404:
                return None
            if status >= 400:
                raise ProviderError("anbieter", f"{self.p.key}: HTTP {status}")
            return self.p.body_of(body)
        raise ProviderError("anbieter", "unerwartet")

    def get(self, url: str, params: dict | None = None) -> Any:
        return self.request("GET", url, params=params)


@dataclasses.dataclass
class Provider:
    key: str
    name: str
    authorize_url: str
    token_url: str
    scope: str
    liefert: tuple[str, ...]
    pkce: bool = False
    basic_auth: bool = False   # Client-Daten im Authorization-Header statt im Formular
    api_headers: dict = dataclasses.field(default_factory=dict)

    # ---- Konfiguration
    def config(self) -> dict | None:
        cid, secret = _env(f"STRIVON_{self.key.upper()}_CLIENT_ID"), _env(f"STRIVON_{self.key.upper()}_CLIENT_SECRET")
        return {"client_id": cid, "client_secret": secret} if cid and secret else None

    # ---- OAuth
    def authorize_params(self, cfg: dict, redirect: str, state: str, challenge: str) -> dict:
        p = {"response_type": "code", "client_id": cfg["client_id"], "redirect_uri": redirect, "state": state,
             "scope": self.scope}
        if self.pkce:
            p.update(code_challenge=challenge, code_challenge_method="S256")
        return p

    def _token_call(self, cfg: dict, form: dict) -> dict:
        if self.basic_auth:
            status, body = http("POST", self.token_url, data=form, auth=(cfg["client_id"], cfg["client_secret"]))
        else:
            status, body = http("POST", self.token_url, data={**form, "client_id": cfg["client_id"],
                                                               "client_secret": cfg["client_secret"]})
        status = self.status_of(status, body)
        body = self.body_of(body) if status < 400 else body
        if status in (400, 401) and isinstance(body, dict) and str(body.get("error", "")).startswith("invalid_grant"):
            raise ProviderError("getrennt", f"{self.key}: invalid_grant")
        if status >= 400 or not isinstance(body, dict) or not body.get("access_token"):
            raise ProviderError("getrennt" if status in (400, 401) else "anbieter", f"{self.key}: Token HTTP {status}")
        return body

    def _tokens(self, body: dict, old: Tokens | None = None) -> Tokens:
        exp = body.get("expires_at")
        if exp is None and body.get("expires_in") is not None:
            exp = time.time() + float(body["expires_in"])
        extra = dict(old.extra) if old else {}
        return Tokens(access=body["access_token"], refresh=body.get("refresh_token") or (old.refresh if old else None),
                      expires_at=float(exp) if exp else None, extra=extra)

    def exchange(self, cfg: dict, code: str, redirect: str, verifier: str) -> tuple[Tokens, str | None]:
        form = {"grant_type": "authorization_code", "code": code, "redirect_uri": redirect}
        if self.pkce:
            form["code_verifier"] = verifier
        if self.basic_auth:
            form["client_id"] = cfg["client_id"]
        body = self._token_call(cfg, form)
        return self._tokens(body), self.external_id(body)

    def refresh(self, cfg: dict, tok: Tokens) -> Tokens:
        form = {"grant_type": "refresh_token", "refresh_token": tok.refresh}
        return self._tokens(self._token_call(cfg, form), tok)

    def external_id(self, token_body: dict) -> str | None:
        return None

    def after_connect(self, api: Api, ext_id: str | None, user_id: str) -> str | None:
        return ext_id

    def deauthorize(self, cfg: dict, tok: Tokens, ext_id: str | None) -> bool:
        return False

    # Manche Anbieter (Withings) antworten immer mit HTTP 200 und tragen den Fehler im Inhalt
    def status_of(self, status: int, body: Any) -> int:
        return status

    def body_of(self, body: Any) -> Any:
        return body

    # ---- Daten
    def fetch(self, api: Api, since: dt.datetime) -> tuple[list[dict], dict]:
        raise NotImplementedError


# ---- Strava ------------------------------------------------------------------------------------------------
STRAVA_TYPES = {"virtualride": "bike", "ebikeride": "bike", "mountainbikeride": "bike", "gravelride": "bike",
                "emountainbikeride": "bike", "velomobile": "bike", "handcycle": "bike", "ride": "bike",
                "trailrun": "run", "virtualrun": "run", "run": "run", "swim": "swim", "walk": "walk", "hike": "walk",
                "rowing": "row", "virtualrow": "row", "weighttraining": "strength", "crossfit": "strength",
                "yoga": "yoga", "pilates": "yoga", "highintensityintervaltraining": "hiit", "workout": "other"}


class Strava(Provider):
    def authorize_params(self, cfg, redirect, state, challenge):
        return {**super().authorize_params(cfg, redirect, state, challenge), "approval_prompt": "auto"}

    def external_id(self, body):
        a = body.get("athlete") or {}
        return str(a["id"]) if a.get("id") is not None else None

    def deauthorize(self, cfg, tok, ext_id):
        status, _ = http("POST", "https://www.strava.com/oauth/deauthorize", data={"access_token": tok.access})
        return status < 400

    def fetch(self, api, since):
        acts = []
        after = int(since.timestamp())
        for page in range(1, 6):
            rows = api.get("https://www.strava.com/api/v3/athlete/activities",
                           {"after": after, "page": page, "per_page": 100}) or []
            for a in rows:
                kind = str(a.get("sport_type") or a.get("type") or "")
                sport = STRAVA_TYPES.get(kind.lower()) or sport_of(kind)
                moving, elapsed = _num(a.get("moving_time")), _num(a.get("elapsed_time"))
                x = activity(f"strava_{a.get('id')}", sport, a.get("start_date"), moving or elapsed, title=a.get("name"),
                             distance_m=a.get("distance"), avg_hr=a.get("average_heartrate"), max_hr=a.get("max_heartrate"),
                             kcal=a.get("calories"), elev_gain_m=a.get("total_elevation_gain"), moving_sec=moving,
                             elapsed_sec=elapsed)
                if x:
                    local = str(a.get("start_date_local") or "")
                    if re.match(r"\d{4}-\d{2}-\d{2}", local):
                        x["date"] = local[:10]  # Strava liefert die Ortszeit des Trainings mit
                    acts.append(x)
            if len(rows) < 100:
                break
        return acts, {}


# ---- Polar AccessLink --------------------------------------------------------------------------------------
POLAR_API = "https://www.polaraccesslink.com/v3"
POLAR_SPORTS = [("bike", ("cycl", "bike", "spinning")), ("run", ("run", "jog")), ("swim", ("swim",)),
                ("walk", ("walk", "hik", "nordic")), ("row", ("row",)), ("strength", ("strength", "weight", "core")),
                ("yoga", ("yoga", "pilates", "stretch", "mobility")), ("hiit", ("hiit", "interval")),
                ("team", ("soccer", "football", "basketball", "handball", "volley", "hockey", "tennis", "badminton"))]


class Polar(Provider):
    def external_id(self, body):
        return str(body["x_user_id"]) if body.get("x_user_id") is not None else None

    def after_connect(self, api, ext_id, user_id):
        # AccessLink verlangt eine einmalige Registrierung der Person für diesen Client (409 = schon registriert)
        status, _ = http("POST", f"{POLAR_API}/users", json_body={"member-id": crypto.b64url(crypto.digest("polar", user_id))[:32]},
                         headers={"Authorization": f"Bearer {api.tokens.access}", "Content-Type": "application/json"})
        if status not in (200, 201, 204, 409):
            raise ProviderError("anbieter", f"polar: Registrierung HTTP {status}")
        return ext_id

    def deauthorize(self, cfg, tok, ext_id):
        if not ext_id:
            return False
        status, _ = http("DELETE", f"{POLAR_API}/users/{urllib.parse.quote(ext_id)}",
                         headers={"Authorization": f"Bearer {tok.access}"})
        return status < 400

    def fetch(self, api, since):
        acts, metrics = [], {}
        for e in api.get(f"{POLAR_API}/exercises") or []:
            start = _utc(e.get("start_time"))
            off = _num(e.get("start_time_utc_offset"))
            if start and off is not None and not re.search(r"(Z|[+-]\d{2}:?\d{2})$", str(e.get("start_time") or "")):
                # start_time ist Ortszeit des Geräts; mit dem mitgelieferten Versatz (Minuten) genau umrechnen
                naive = dt.datetime.fromisoformat(str(e["start_time"]))
                start = (naive - dt.timedelta(minutes=off)).replace(tzinfo=dt.UTC)
            if not start or start < since:
                continue
            hr = e.get("heart_rate") or {}
            kind = str(e.get("detailed_sport_info") or e.get("sport") or "")
            x = activity(f"polar_{e.get('id')}", _sport_from(kind, POLAR_SPORTS), start, _iso_duration(e.get("duration")),
                         title=kind.replace("_", " ").capitalize() or None, distance_m=e.get("distance"),
                         avg_hr=hr.get("average"), max_hr=hr.get("maximum"), kcal=e.get("calories"))
            if x:
                acts.append(x)
        nights = api.get(f"{POLAR_API}/users/sleep") or {}
        for n in nights.get("nights") or []:
            secs = sum(_num(n.get(k)) or 0 for k in ("light_sleep", "deep_sleep", "rem_sleep", "unrecognized_sleep_stage"))
            if n.get("date") and n["date"] >= _day(since) and secs:
                put_metric(metrics, n["date"], "sleep_min", secs / 60)
        rech = api.get(f"{POLAR_API}/users/nightly-recharge") or {}
        for r in rech.get("recharges") or []:
            if r.get("date") and r["date"] >= _day(since):
                put_metric(metrics, r["date"], "hrv", r.get("heart_rate_variability_avg"))
        return acts, metrics


# ---- WHOOP -------------------------------------------------------------------------------------------------
WHOOP_API = "https://api.prod.whoop.com/developer/v2"


def _local_day(ts, offset: str | None) -> str | None:
    t = _utc(ts)
    if not t:
        return None
    m = re.fullmatch(r"([+-])(\d{2}):?(\d{2})", str(offset or ""))
    if m:
        delta = dt.timedelta(hours=int(m[2]), minutes=int(m[3])) * (1 if m[1] == "+" else -1)
        return (t + delta).date().isoformat()
    return _day(t)


class Whoop(Provider):
    def refresh(self, cfg, tok):
        form = {"grant_type": "refresh_token", "refresh_token": tok.refresh, "scope": "offline"}
        return self._tokens(self._token_call(cfg, form), tok)

    def after_connect(self, api, ext_id, user_id):
        prof = api.get(f"{WHOOP_API}/user/profile/basic") or {}
        return str(prof["user_id"]) if prof.get("user_id") is not None else ext_id

    def deauthorize(self, cfg, tok, ext_id):
        status, _ = http("DELETE", f"{WHOOP_API}/user/access", headers={"Authorization": f"Bearer {tok.access}"})
        return status < 400

    def _records(self, api, path, since):
        out, token = [], None
        for _ in range(40):
            params = {"start": since.strftime("%Y-%m-%dT%H:%M:%S.000Z"), "limit": 25}
            if token:
                params["nextToken"] = token
            body = api.get(f"{WHOOP_API}{path}", params) or {}
            out.extend(body.get("records") or [])
            token = body.get("next_token") or body.get("nextToken")
            if not token:
                break
        return out

    def fetch(self, api, since):
        acts, metrics = [], {}
        for w in self._records(api, "/activity/workout", since):
            sc = w.get("score") or {}
            start, end = _utc(w.get("start")), _utc(w.get("end"))
            if not start or not end:
                continue
            kj = _num(sc.get("kilojoule"))
            name = str(w.get("sport_name") or "")
            x = activity(f"whoop_{w.get('id')}", sport_of(name), start, (end - start).total_seconds(),
                         title=name.replace("-", " ").capitalize() or None, distance_m=sc.get("distance_meter"),
                         avg_hr=sc.get("average_heart_rate"), max_hr=sc.get("max_heart_rate"),
                         kcal=kj / 4.184 if kj else None, elev_gain_m=sc.get("altitude_gain_meter"))
            if x:
                acts.append(x)
        for s in self._records(api, "/activity/sleep", since):
            if s.get("nap"):
                continue
            st = ((s.get("score") or {}).get("stage_summary")) or {}
            ms = sum(_num(st.get(k)) or 0 for k in ("total_light_sleep_time_milli", "total_slow_wave_sleep_time_milli",
                                                    "total_rem_sleep_time_milli"))
            day = _local_day(s.get("end"), s.get("timezone_offset"))
            if day and ms:
                put_metric(metrics, day, "sleep_min", ms / 60000)
        for r in self._records(api, "/recovery", since):
            sc = r.get("score") or {}
            day = _local_day(r.get("created_at"), r.get("timezone_offset"))
            if day and r.get("score_state", "SCORED") == "SCORED":
                put_metric(metrics, day, "rhr", sc.get("resting_heart_rate"))
                put_metric(metrics, day, "hrv", sc.get("hrv_rmssd_milli"))
        return acts, metrics


# ---- Oura --------------------------------------------------------------------------------------------------
OURA_API = "https://api.ouraring.com/v2/usercollection"


class Oura(Provider):
    def after_connect(self, api, ext_id, user_id):
        info = api.get(f"{OURA_API}/personal_info") or {}
        return str(info["id"]) if info.get("id") else ext_id

    def deauthorize(self, cfg, tok, ext_id):
        status, _ = http("GET", "https://api.ouraring.com/oauth/revoke", params={"access_token": tok.access})
        return status < 400

    def _list(self, api, name, since):
        out, token = [], None
        end = (dt.datetime.now(TZ).date() + dt.timedelta(days=1)).isoformat()
        for _ in range(20):
            params = {"start_date": _day(since), "end_date": end}
            if token:
                params["next_token"] = token
            body = api.get(f"{OURA_API}/{name}", params) or {}
            out.extend(body.get("data") or [])
            token = body.get("next_token")
            if not token:
                break
        return out

    def fetch(self, api, since):
        acts, metrics = [], {}
        main: dict[str, dict] = {}
        for s in self._list(api, "sleep", since):
            day = s.get("day")
            if not day or s.get("type") not in ("long_sleep", "sleep"):
                continue
            prev = main.get(day)
            if not prev or (_num(s.get("total_sleep_duration")) or 0) > (_num(prev.get("total_sleep_duration")) or 0):
                main[day] = s  # Hauptschlaf des Tages = längste Phase
        for day, s in main.items():
            if _num(s.get("total_sleep_duration")):
                put_metric(metrics, day, "sleep_min", _num(s["total_sleep_duration"]) / 60)
            put_metric(metrics, day, "hrv", s.get("average_hrv"))
            put_metric(metrics, day, "rhr", s.get("lowest_heart_rate"))
        for a in self._list(api, "daily_activity", since):
            if a.get("day"):
                put_metric(metrics, a["day"], "steps", a.get("steps"))
        for w in self._list(api, "workout", since):
            start, end = _utc(w.get("start_datetime")), _utc(w.get("end_datetime"))
            if not start or not end:
                continue
            name = str(w.get("label") or w.get("activity") or "")
            x = activity(f"oura_{w.get('id')}", sport_of(str(w.get("activity") or "")), start, (end - start).total_seconds(),
                         title=name.replace("_", " ").capitalize() or None, distance_m=w.get("distance"),
                         kcal=w.get("calories"))
            if x:
                acts.append(x)
        return acts, metrics


# ---- Fitbit ------------------------------------------------------------------------------------------------
FITBIT_API = "https://api.fitbit.com"


class Fitbit(Provider):
    def external_id(self, body):
        return str(body["user_id"]) if body.get("user_id") else None

    def deauthorize(self, cfg, tok, ext_id):
        status, _ = http("POST", f"{FITBIT_API}/oauth2/revoke", data={"token": tok.access},
                         auth=(cfg["client_id"], cfg["client_secret"]))
        return status < 400

    def fetch(self, api, since):
        acts, metrics = [], {}
        url, params = f"{FITBIT_API}/1/user/-/activities/list.json", {"afterDate": _day(since - dt.timedelta(days=1)),
                                                                      "sort": "asc", "offset": 0, "limit": 100}
        for _ in range(5):
            body = api.get(url, params) or {}
            for a in body.get("activities") or []:
                dist = _num(a.get("distance"))
                unit = str(a.get("distanceUnit") or "Kilometer").lower()
                if dist is not None:
                    dist *= 1609.344 if unit.startswith("mile") else 1000.0
                dur = _num(a.get("activeDuration")) or _num(a.get("duration"))
                name = str(a.get("activityName") or "")
                x = activity(f"fitbit_{a.get('logId')}", sport_of(name), a.get("startTime"), dur / 1000 if dur else None,
                             title=name or None, distance_m=dist, avg_hr=a.get("averageHeartRate"), kcal=a.get("calories"))
                if x:
                    acts.append(x)
            nxt = (body.get("pagination") or {}).get("next")
            if not nxt or len(body.get("activities") or []) < 100:
                break
            url, params = nxt, None
        for a, b in _windows(since, 100):
            body = api.get(f"{FITBIT_API}/1.2/user/-/sleep/date/{_ymd(a)}/{_ymd(b)}.json") or {}
            for s in body.get("sleep") or []:
                if s.get("isMainSleep", True) and s.get("dateOfSleep"):
                    put_metric(metrics, s["dateOfSleep"], "sleep_min", s.get("minutesAsleep"))
        for a, b in _windows(since, 365):
            body = api.get(f"{FITBIT_API}/1/user/-/activities/heart/date/{_ymd(a)}/{_ymd(b)}.json") or {}
            for h in body.get("activities-heart") or []:
                put_metric(metrics, h.get("dateTime"), "rhr", (h.get("value") or {}).get("restingHeartRate"))
            body = api.get(f"{FITBIT_API}/1/user/-/activities/steps/date/{_ymd(a)}/{_ymd(b)}.json") or {}
            for s in body.get("activities-steps") or []:
                if s.get("dateTime"):
                    put_metric(metrics, s["dateTime"], "steps", s.get("value"))
        for a, b in _windows(since, 30):
            body = api.get(f"{FITBIT_API}/1/user/-/hrv/date/{_ymd(a)}/{_ymd(b)}.json") or {}
            for h in body.get("hrv") or []:
                if h.get("dateTime"):
                    put_metric(metrics, h["dateTime"], "hrv", (h.get("value") or {}).get("dailyRmssd"))
            body = api.get(f"{FITBIT_API}/1/user/-/body/log/weight/date/{_ymd(a)}/{_ymd(b)}.json") or {}
            for w in body.get("weight") or []:
                if w.get("date"):
                    put_metric(metrics, w["date"], "weight", w.get("weight"))
                    put_metric(metrics, w["date"], "body_fat_pct", w.get("fat"))
        # Fehlende Tage (z. B. Ruhepuls ohne Messung) liefert Fitbit als leere Einträge – put_metric lässt sie weg
        return acts, {d: v for d, v in metrics.items() if v}


# ---- Withings ----------------------------------------------------------------------------------------------
WITHINGS_API = "https://wbsapi.withings.net"
WITHINGS_CATEGORIES = {1: "walk", 3: "walk", 306: "walk", 2: "run", 307: "run", 6: "bike", 308: "bike", 7: "swim",
                       16: "strength", 17: "strength", 19: "yoga", 28: "yoga", 187: "row",
                       **{k: "team" for k in (12, 13, 14, 15, 20, 21, 22, 23, 24, 25, 191, 192, 193, 194)}}


class Withings(Provider):
    def authorize_params(self, cfg, redirect, state, challenge):
        return {"response_type": "code", "client_id": cfg["client_id"], "redirect_uri": redirect, "state": state,
                "scope": self.scope}

    def _token_call(self, cfg, form):
        status, body = http("POST", self.token_url, data={"action": "requesttoken", **form, "client_id": cfg["client_id"],
                                                          "client_secret": cfg["client_secret"]})
        st = self.status_of(status, body)
        if st >= 400 or not isinstance(body, dict) or not (body.get("body") or {}).get("access_token"):
            raise ProviderError("getrennt" if st in (400, 401) else "anbieter", f"withings: Token {st}")
        return body["body"]

    def external_id(self, body):
        return str(body["userid"]) if body.get("userid") is not None else None

    def status_of(self, status, body):
        if status >= 400 or not isinstance(body, dict) or "status" not in body:
            return status
        s = body.get("status")
        if s == 0:
            return 200
        if s in (100, 101, 102, 200, 401):  # Token ungültig/abgelaufen
            return 401
        if s == 601:  # zu viele Anfragen
            return 429
        if s in (503, 2554):  # ungültige Parameter u. Ä.
            return 400
        return 502

    def body_of(self, body):
        return body.get("body") if isinstance(body, dict) and "status" in body else body

    def _paged(self, api, url, form, key):
        out, offset = [], 0
        for _ in range(20):
            b = api.request("POST", url, data={**form, **({"offset": offset} if offset else {})}) or {}
            out.extend(b.get(key) or [])
            if not b.get("more") or not b.get("offset"):
                break
            offset = b["offset"]
        return out

    def fetch(self, api, since):
        acts, metrics = [], {}
        start_ymd = _day(since)
        end_ymd = (dt.datetime.now(TZ).date() + dt.timedelta(days=1)).isoformat()
        grps = self._paged(api, f"{WITHINGS_API}/measure", {"action": "getmeas", "meastypes": "1,6,76", "category": 1,
                                                            "startdate": int(since.timestamp()),
                                                            "enddate": int(time.time()) + 3600}, "measuregrps")
        for g in sorted(grps, key=lambda g: _num(g.get("date")) or 0):
            t = _utc(_num(g.get("date")))
            if not t:
                continue
            for m in g.get("measures") or []:
                v = (_num(m.get("value")) or 0) * 10 ** (_num(m.get("unit")) or 0)
                field = {1: "weight", 6: "body_fat_pct", 76: "muscle_kg"}.get(int(_num(m.get("type")) or 0))
                if field:
                    put_metric(metrics, _day(t), field, v)
        for a in self._paged(api, f"{WITHINGS_API}/v2/measure", {"action": "getactivity", "startdateymd": start_ymd,
                                                                 "enddateymd": end_ymd, "data_fields": "steps"}, "activities"):
            if a.get("date"):
                put_metric(metrics, a["date"], "steps", a.get("steps"))
        for s in self._paged(api, f"{WITHINGS_API}/v2/sleep", {"action": "getsummary", "startdateymd": start_ymd,
                                                               "enddateymd": end_ymd,
                                                               "data_fields": "total_sleep_time,hr_min"}, "series"):
            d = s.get("data") or {}
            if s.get("date"):
                if _num(d.get("total_sleep_time")):
                    put_metric(metrics, s["date"], "sleep_min", _num(d["total_sleep_time"]) / 60)
                put_metric(metrics, s["date"], "rhr", d.get("hr_min"))
        for w in self._paged(api, f"{WITHINGS_API}/v2/measure", {
                "action": "getworkouts", "startdateymd": start_ymd, "enddateymd": end_ymd,
                "data_fields": "calories,distance,hr_average,hr_max,elevation"}, "series"):
            start, end = _utc(_num(w.get("startdate"))), _utc(_num(w.get("enddate")))
            if not start or not end:
                continue
            d = w.get("data") or {}
            x = activity(f"withings_{w.get('id') or int(start.timestamp())}", WITHINGS_CATEGORIES.get(int(_num(w.get("category")) or 0), "other"),
                         start, (end - start).total_seconds(), distance_m=d.get("distance"), avg_hr=d.get("hr_average"),
                         max_hr=d.get("hr_max"), kcal=d.get("calories"), elev_gain_m=d.get("elevation"))
            if x:
                acts.append(x)
        return acts, metrics


PROVIDERS: dict[str, Provider] = {p.key: p for p in (
    Strava("strava", "Strava", "https://www.strava.com/oauth/authorize", "https://www.strava.com/oauth/token",
           "read,activity:read_all", ("Trainings",)),
    Polar("polar", "Polar", "https://flow.polar.com/oauth2/authorization", "https://polarremote.com/v2/oauth2/token",
          "accesslink.read_all", ("Trainings", "Schlaf", "HRV"), basic_auth=True),
    Whoop("whoop", "WHOOP", "https://api.prod.whoop.com/oauth/oauth2/auth", "https://api.prod.whoop.com/oauth/oauth2/token",
          "offline read:profile read:workout read:sleep read:recovery", ("Trainings", "Schlaf", "Ruhepuls", "HRV")),
    Oura("oura", "Oura", "https://cloud.ouraring.com/oauth/authorize", "https://api.ouraring.com/oauth/token",
         "personal daily heartrate workout", ("Trainings", "Schlaf", "Ruhepuls", "HRV", "Schritte")),
    Fitbit("fitbit", "Fitbit", "https://www.fitbit.com/oauth2/authorize", "https://api.fitbit.com/oauth2/token",
           "activity heartrate sleep weight profile",
           ("Trainings", "Schlaf", "Ruhepuls", "HRV", "Schritte", "Gewicht", "Körperfett"), pkce=True, basic_auth=True,
           api_headers={"Accept-Language": "de_DE"}),
    Withings("withings", "Withings", "https://account.withings.com/oauth2_user/authorize2",
             "https://wbsapi.withings.net/v2/oauth2", "user.info,user.metrics,user.activity",
             ("Gewicht", "Körperfett", "Muskelmasse", "Schlaf", "Ruhepuls", "Schritte", "Trainings")),
)}


def configured() -> list[str]:
    return [k for k, p in PROVIDERS.items() if p.config()]


# ------------------------------------------------------------------ Speichern im Konto
def _tok_aad(user_id: str, provider: str) -> str:
    return f"verbindung|{user_id}|{provider}"


def load_tokens(row: dict, user_id: str, provider: str) -> Tokens:
    d = crypto.decrypt_json(row["tokens"], _tok_aad(user_id, provider))
    return Tokens(access=d["access"], refresh=d.get("refresh"), expires_at=d.get("expires_at"), extra=d.get("extra") or {})


def save_tokens(user_id: str, provider: str, tok: Tokens) -> None:
    with db.conn() as c:
        c.execute("UPDATE connections SET tokens = %s WHERE user_id = %s AND provider = %s",
                  (crypto.encrypt_json(tok.dump(), _tok_aad(user_id, provider)), user_id, provider))


def merge_activities(c, user_id: str, provider: Provider, acts: list[dict]) -> dict:
    """Trainings des Anbieters übernehmen – ohne Doppel: gleiche Zeitspanne wie eine STRIVON-Einheit → dort anhängen,
    wie eine vorhandene Aktivität (z. B. dasselbe Garmin-Training über Apple Health) → dort nur Fehlendes ergänzen."""
    if not acts:
        return {"neu": 0, "doppelt": 0, "bekannt": 0, "verknuepft": 0}
    # Schon vorhanden – auch von Hand gelöschte (Grabstein): nie wiederbeleben
    known = dedupe.known_ids(c, user_id, "activities", [a["ext_id"] for a in acts])
    idx = dedupe.Index(c, user_id)
    new = dup = old = linked = 0
    for a in sorted(acts, key=lambda x: x["start"])[-MAX_ACTIVITIES:]:
        if a["ext_id"] in known:
            old += 1
            continue
        m = idx.match(a["start"], a["duration_sec"], a["sport"])
        if m:
            coll, doc = m
            idx.attach(coll, doc, dedupe.extern_entry(a["ext_id"], quelle=provider.name, ueber=None, art=a["title"],
                                                      sport=a["sport"], start=a["start"], duration_sec=a["duration_sec"],
                                                      distance_m=a["distance_m"], stats=a["stats"]))
            if coll == "sessions":
                linked += 1
            else:
                dup += 1  # dasselbe Training schon aus einer anderen Quelle (z. B. Apple Health oder GPX)
            continue
        now = data.iso_now()
        doc = {"id": a["ext_id"], "sport": a["sport"], "title": a["title"], "date": a.get("date") or _day(a["start"]),
               "start": a["start"].strftime("%Y-%m-%dT%H:%M:%S.000Z"), "duration_sec": a["duration_sec"],
               "distance_m": a["distance_m"], "rpe": None, "notes": "", "source": provider.name, "stats": a["stats"],
               "created_at": now, "updated_at": now, "rev": 1}
        if not doc["title"]:
            del doc["title"]
        data.write_doc(c, user_id, "activities", a["ext_id"], doc)
        idx.add_activity(doc)
        known.add(a["ext_id"])
        new += 1
    return {"neu": new, "doppelt": dup, "bekannt": old, "verknuepft": linked}


def _imported_values(doc: dict) -> dict:
    """Alle Werte, die ein Import (Apple Health oder eine verbundene App) zuletzt geschrieben hat."""
    vals = dict(((doc.get("import") or {}).get("werte")) or {})
    for imp in (doc.get("imports") or {}).values():
        for k, v in (imp.get("werte") or {}).items():
            vals.setdefault(k, v)
    return vals


def merge_metrics(c, user_id: str, provider: Provider, metrics: dict) -> dict:
    days = 0
    for day, vals in sorted(metrics.items()):
        if not vals or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(day)):
            continue
        cur = data.read_doc(c, user_id, "metrics", day) or {}
        imported = _imported_values(cur)
        imports = dict(cur.get("imports") or {})
        mine = dict((imports.get(provider.key) or {}).get("werte") or {})
        taken = {}
        for k, v in vals.items():
            have = cur.get(k)
            # Von Hand eingetragen (weicht von jedem importierten Wert ab) → bleibt stehen
            if have not in (None, "") and have != v and imported.get(k) != have and mine.get(k) != have:
                continue
            if have == v and mine.get(k) == v:
                continue
            taken[k] = v
        if not taken:
            continue
        now = data.iso_now()
        mine.update(taken)
        imports[provider.key] = {"quelle": provider.name, "felder": sorted(mine), "werte": mine, "am": now}
        doc = {**cur, "id": day, "date": day, **taken, "imports": imports, "updated_at": now,
               "rev": int(cur.get("rev") or 0) + 1}
        doc.setdefault("source", provider.name)
        doc.setdefault("created_at", now)
        data.write_doc(c, user_id, "metrics", day, doc)
        days += 1
    return {"tage": days}


def remove_imported(c, user_id: str, provider: Provider) -> dict:
    """Beim Trennen mit „Daten löschen“: Trainings dieser Quelle und ihre unveränderten Tageswerte entfernen."""
    acts = 0
    for row in c.execute("SELECT doc_id FROM docs WHERE user_id = %s AND coll = 'activities' AND NOT deleted AND doc_id LIKE %s",
                         (user_id, f"{provider.key}\\_%")).fetchall():
        data.delete_doc(c, user_id, "activities", row["doc_id"])
        acts += 1
    days = 0
    for doc in data.all_docs(c, user_id, "metrics"):
        imp = (doc.get("imports") or {}).get(provider.key)
        if not imp:
            continue
        new = {k: v for k, v in doc.items() if k != "imports"}
        for k, v in (imp.get("werte") or {}).items():
            if new.get(k) == v:
                new.pop(k, None)
        rest = {k: v for k, v in (doc.get("imports") or {}).items() if k != provider.key}
        if rest:
            new["imports"] = rest
        new["updated_at"] = data.iso_now()
        new["rev"] = int(doc.get("rev") or 0) + 1
        data.write_doc(c, user_id, "metrics", doc["id"], new)
        days += 1
    return {"trainings": acts, "tage": days}


# ------------------------------------------------------------------ Abruf
_running: set[tuple[str, str]] = set()
_running_lock = threading.Lock()


def sync(user_id: str, key: str) -> dict:
    """Holt neue Daten einer Verbindung und schreibt sie ins Konto. Wirft ProviderError/ApiError."""
    p = PROVIDERS[key]
    cfg = p.config()
    if not cfg:
        raise ApiError(503, "nicht_eingerichtet", f"{p.name} ist auf diesem Server nicht eingerichtet.")
    with _running_lock:
        if (user_id, key) in _running:
            raise ApiError(409, "laeuft", "Der Abruf läuft schon.")
        _running.add((user_id, key))
    try:
        with db.conn() as c:
            row = c.execute("SELECT tokens, external_id, last_sync_at FROM connections WHERE user_id = %s AND provider = %s",
                            (user_id, key)).fetchone()
        if not row:
            raise ApiError(404, "nicht_verbunden", f"{p.name} ist nicht verbunden.")
        since = (row["last_sync_at"] - dt.timedelta(days=OVERLAP_DAYS)) if row["last_sync_at"] else \
            dt.datetime.now(dt.UTC) - dt.timedelta(days=FIRST_DAYS)
        api = Api(p, cfg, load_tokens(row, user_id, key), lambda t: save_tokens(user_id, key, t))
        try:
            acts, metrics = p.fetch(api, since)
        except ProviderError as e:
            with db.conn() as c:
                c.execute("UPDATE connections SET last_error = %s, last_try_at = now() WHERE user_id = %s AND provider = %s",
                          (e.code, user_id, key))
            raise
        except requests.RequestException as e:
            with db.conn() as c:
                c.execute("UPDATE connections SET last_error = 'netz', last_try_at = now() WHERE user_id = %s AND provider = %s",
                          (user_id, key))
            raise ProviderError("netz", type(e).__name__) from e
        with db.conn() as c:
            a = merge_activities(c, user_id, p, acts)
            m = merge_metrics(c, user_id, p, metrics)
            result = {**a, **m}
            c.execute("""UPDATE connections SET last_sync_at = now(), last_try_at = now(), last_error = NULL,
                         last_result = %s WHERE user_id = %s AND provider = %s""",
                      (crypto.encrypt_json(result, _tok_aad(user_id, key) + "|ergebnis"), user_id, key))
        return result
    finally:
        with _running_lock:
            _running.discard((user_id, key))


def sync_due(limit: int = 20) -> int:
    """Hintergrund: Verbindungen, deren letzter Abruf älter als 6 Stunden ist (getrennte nicht)."""
    keys = configured()
    if not keys:
        return 0
    with db.conn() as c:
        rows = c.execute("""SELECT user_id, provider FROM connections WHERE provider = ANY(%s)
                            AND coalesce(last_error, '') <> 'getrennt'
                            AND coalesce(last_try_at, 'epoch'::timestamptz) < now() - make_interval(secs => %s)
                            ORDER BY coalesce(last_try_at, 'epoch'::timestamptz) LIMIT %s""",
                         (keys, BACKGROUND_EVERY_S, limit)).fetchall()
    done = 0
    for r in rows:
        try:
            sync(r["user_id"], r["provider"])
            done += 1
        except (ProviderError, ApiError) as e:
            log.info("Abruf %s fehlgeschlagen: %s", r["provider"], getattr(e, "code", e))
        except Exception:  # noqa: BLE001
            log.exception("Abruf %s fehlgeschlagen", r["provider"])
    return done


class Background:
    def __init__(self, interval_s: float = 900.0):
        self.interval = interval_s
        self.stop_event = threading.Event()
        self.thread = threading.Thread(target=self._loop, name="strivon-verbindungen", daemon=True)

    def start(self) -> None:
        self.thread.start()

    def stop(self) -> None:
        self.stop_event.set()
        self.thread.join(timeout=5)

    def _loop(self) -> None:
        while not self.stop_event.wait(self.interval):
            try:
                sync_due()
                with db.conn() as c:
                    c.execute("DELETE FROM connect_flows WHERE created_at < now() - interval '1 hour'")
            except Exception:  # noqa: BLE001
                log.exception("Hintergrund-Abruf fehlgeschlagen")


_background: Background | None = None


def start_background() -> None:
    global _background
    if _background is None and configured():
        _background = Background()
        _background.start()


def stop_background() -> None:
    global _background
    if _background:
        _background.stop()
        _background = None


# ------------------------------------------------------------------ Endpunkte
def _provider(key: str) -> Provider:
    p = PROVIDERS.get(key)
    if not p:
        raise ApiError(404, "unbekannt", "Unbekannte App.")
    return p


def _redirect_uri(request: Request, key: str) -> str:
    return f"{origin_of(request)}/konto/verbindungen/{key}/rueckruf"


def _back(ok: bool, key: str, code: str = "") -> RedirectResponse:
    # Zurück in die Web-App auf die Seite „Verbundene Apps“; sie liest das Ergebnis aus der Adresse
    target = f"/#verbindungen/ok-{key}" if ok else f"/#verbindungen/fehler-{urllib.parse.quote(code or 'unbekannt')}-{key}"
    return RedirectResponse(target, status_code=303, headers={"Cache-Control": "no-store"})


def _app_back(key: str, **query: str) -> RedirectResponse:
    """Zurück in die iOS-App: strivon://verbindung?app=…&state=…&code=… bzw. ?app=…&fehler=…"""
    q = urllib.parse.urlencode({"app": key, **query})
    return RedirectResponse(f"{APP_CALLBACK}?{q}", status_code=303, headers={"Cache-Control": "no-store"})


def _iso(t) -> str | None:
    return t.isoformat() if t else None


@router.get("/konto/verbindungen")
def overview(request: Request):
    user = require_user(request)
    with db.conn() as c:
        rows = {r["provider"]: r for r in c.execute(
            "SELECT provider, created_at, last_sync_at, last_try_at, last_error, last_result FROM connections WHERE user_id = %s",
            (user["id"],)).fetchall()}
    out = []
    for key, p in PROVIDERS.items():
        r = rows.get(key)
        result = None
        if r and r["last_result"]:
            try:
                result = crypto.decrypt_json(r["last_result"], _tok_aad(user["id"], key) + "|ergebnis")
            except ValueError:
                result = None
        out.append({"id": key, "name": p.name, "eingerichtet": bool(p.config()), "verbunden": bool(r),
                    "seit": _iso(r["created_at"]) if r else None, "letzter_abruf": _iso(r["last_sync_at"]) if r else None,
                    "fehler": r["last_error"] if r else None, "ergebnis": result, "liefert": list(p.liefert)})
    return JSONResponse({"anbieter": out}, headers={"Cache-Control": "no-store"})


def _new_flow(request: Request, user: dict, key: str, p: Provider, cfg: dict, *, nativ: bool) -> str | None:
    """Einmaligen Vorgang anlegen → Adresse beim Anbieter (None: zu viele Versuche)."""
    host = host_of(request)
    with db.conn() as c:
        if not rate_ok(c, f"verbinden:{user['id']}", 20, 3600) or not rate_ok(c, f"verbinden-ip:{client_ip(request)}", 40, 3600):
            return None
        c.execute("DELETE FROM connect_flows WHERE created_at < now() - interval '1 hour'")
        state = (NATIVE_STATE if nativ else "") + crypto.token(24)
        verifier, challenge = crypto.pkce_pair()
        c.execute("INSERT INTO connect_flows(state_hash, user_id, provider, verifier, host) VALUES (%s, %s, %s, %s, %s)",
                  (crypto.digest("verbindung", state), user["id"], key, verifier, host))
    params = p.authorize_params(cfg, _redirect_uri(request, key), state, challenge)
    return f"{p.authorize_url}?{urllib.parse.urlencode(params)}"


@router.get("/konto/verbindungen/{key}/verbinden")
def connect(key: str, request: Request):
    p = _provider(key)
    user = current_user(request)
    if not user:
        return _back(False, key, "anmelden")
    cfg = p.config()
    if not cfg:
        return _back(False, key, "nicht-eingerichtet")
    url = _new_flow(request, user, key, p, cfg, nativ=False)
    if not url:
        return _back(False, key, "zu-oft")
    return RedirectResponse(url, status_code=302, headers={"Cache-Control": "no-store"})


def _complete(request: Request, key: str, user: dict | None, code: str, state: str) -> str:
    """Vorgang einlösen (nur einmal, frisch, dieselbe Person, derselbe Server-Name), Code tauschen, Tokens speichern,
    erste Daten holen. Rückgabe: "" bei Erfolg, sonst Fehlercode."""
    p = _provider(key)
    cfg = p.config()
    if not cfg:
        return "nicht-eingerichtet"
    with db.conn() as c:
        flow = c.execute("""DELETE FROM connect_flows WHERE state_hash = %s AND provider = %s
                            RETURNING user_id, verifier, host, created_at > now() - make_interval(secs => %s) AS fresh""",
                         (crypto.digest("verbindung", state), key, FLOW_TTL_S)).fetchone()
    if not flow or not flow["fresh"]:
        return "abgelaufen"
    # Nur die Person, die den Vorgang begonnen hat (verhindert untergeschobene Verbindungen)
    if not user or not hmac.compare_digest(user["id"], flow["user_id"]) or flow["host"] != host_of(request):
        return "sitzung"
    redirect = _redirect_uri(request, key)
    try:
        tok, ext = p.exchange(cfg, code, redirect, flow["verifier"])
        api = Api(p, cfg, tok, lambda t: None)
        ext = p.after_connect(api, ext, user["id"])
        tok = api.tokens
    except ProviderError as e:
        log.info("Verbinden %s fehlgeschlagen: %s", key, e.detail)
        return "anbieter" if e.code != "limit" else "zu-oft"
    except requests.RequestException:
        return "anbieter"
    with db.conn() as c:
        c.execute("""INSERT INTO connections(user_id, provider, tokens, scope, external_id)
                     VALUES (%s, %s, %s, %s, %s)
                     ON CONFLICT (user_id, provider) DO UPDATE SET tokens = excluded.tokens, scope = excluded.scope,
                       external_id = excluded.external_id, last_error = NULL""",
                  (user["id"], key, crypto.encrypt_json(tok.dump(), _tok_aad(user["id"], key)), p.scope, ext))
    try:  # gleich die ersten Daten holen – ein Fehler hier trennt die Verbindung nicht
        sync(user["id"], key)
    except (ProviderError, ApiError) as e:
        log.info("Erster Abruf %s: %s", key, getattr(e, "code", e))
    except Exception:  # noqa: BLE001
        log.exception("Erster Abruf %s fehlgeschlagen", key)
    return ""


def _cancel_code(error: str) -> str:
    return "abgebrochen" if error in ("access_denied", "user_cancelled", "consent_required") else "anbieter"


def _finish(request: Request, key: str, code: str | None, state: str | None, error: str | None) -> RedirectResponse:
    _provider(key)
    if error:
        return _back(False, key, _cancel_code(error))
    if not code or not state:
        return _back(False, key, "sitzung")
    fehler = _complete(request, key, current_user(request), code, state)
    return _back(not fehler, key, fehler)


def _from_app(request: Request, state: str | None) -> bool:
    """Vorgang aus der iOS-App? Am state erkennbar; fehlt er (manche Abbrüche), hat der Browser der App kein Cookie."""
    return (state or "").startswith(NATIVE_STATE) or (not state and not request.cookies.get(cookie_name()))


@router.get("/konto/verbindungen/{key}/rueckruf")
async def callback(key: str, request: Request, code: str | None = None, state: str | None = None, error: str | None = None):
    if _from_app(request, state):
        # Nichts einlösen: state und Code gehen zurück in die App, die sie mit ihrer Sitzung abschließt
        _provider(key)
        if error:
            return _app_back(key, fehler=_cancel_code(error))
        if not code or not state:
            return _app_back(key, fehler="sitzung")
        return _app_back(key, state=state, code=code)
    return await run_in_threadpool(_finish, request, key, code, state, error)


class NativeDoneIn(BaseModel):
    state: str = Field(min_length=10, max_length=200)
    code: str = Field(min_length=1, max_length=2000)


NATIVE_ERRORS = {
    "nicht-eingerichtet": (409, "Diese App ist noch nicht verfügbar."),
    "abgelaufen": (400, "Der Vorgang ist abgelaufen. Bitte noch einmal verbinden."),
    "sitzung": (403, "Die Verbindung gehörte zu einer anderen Anmeldung. Bitte noch einmal verbinden."),
    "anbieter": (502, "Der Anbieter hat die Verbindung nicht bestätigt. Bitte später erneut versuchen."),
    "zu-oft": (429, "Zu viele Versuche. Bitte in einer Stunde erneut versuchen."),
}


def _native_error(code: str) -> ApiError:
    status, msg = NATIVE_ERRORS.get(code, (400, "Verbinden hat nicht geklappt."))
    return ApiError(status, code, msg)


@router.post("/konto/verbindungen/{key}/nativ")
def connect_native(key: str, request: Request):
    """iOS-App: Vorgang anlegen → {url} beim Anbieter, die App öffnet sie in ASWebAuthenticationSession."""
    check_csrf(request)
    user = require_user(request)
    p = _provider(key)
    cfg = p.config()
    if not cfg:
        raise _native_error("nicht-eingerichtet")
    url = _new_flow(request, user, key, p, cfg, nativ=True)
    if not url:
        raise _native_error("zu-oft")
    return JSONResponse({"url": url}, headers={"Cache-Control": "no-store"})


@router.post("/konto/verbindungen/{key}/nativ/abschliessen")
def finish_native(key: str, body: NativeDoneIn, request: Request):
    """iOS-App: state und Code aus strivon://verbindung mit der eigenen Sitzung einlösen."""
    check_csrf(request)
    user = require_user(request)
    _provider(key)
    if not body.state.startswith(NATIVE_STATE):
        raise _native_error("sitzung")
    fehler = _complete(request, key, user, body.code, body.state)
    if fehler:
        raise _native_error(fehler)
    return JSONResponse({"ok": True}, headers={"Cache-Control": "no-store"})


def _sync_response(user_id: str, keys: list[str]) -> dict:
    out = {}
    for key in keys:
        try:
            out[key] = {"ok": True, **sync(user_id, key)}
        except ProviderError as e:
            out[key] = {"ok": False, "code": e.code}
        except ApiError as e:
            out[key] = {"ok": False, "code": e.code}
    return {"ergebnis": out}


@router.post("/konto/verbindungen/abrufen")
def sync_all(request: Request, auto: bool = False):
    """Alle verbundenen Apps abrufen; mit ?auto=1 (App geöffnet) nur, wenn der letzte Versuch über 1 h her ist."""
    check_csrf(request)
    user = require_user(request)
    keys = configured()
    with db.conn() as c:
        if not rate_ok(c, f"abrufen:{user['id']}", 30, 3600):
            raise ApiError(429, "rate_limited", "Zu viele Abrufe in kurzer Zeit. Bitte später erneut versuchen.")
        rows = c.execute("""SELECT provider FROM connections WHERE user_id = %s AND provider = ANY(%s)
                            AND coalesce(last_error, '') <> 'getrennt'
                            AND (%s = false OR coalesce(last_try_at, 'epoch'::timestamptz) < now() - make_interval(secs => %s))""",
                         (user["id"], keys, auto, AUTO_MIN_S)).fetchall()
    return JSONResponse(_sync_response(user["id"], [r["provider"] for r in rows]),
                        headers={"Cache-Control": "no-store"})


@router.post("/konto/verbindungen/{key}/abrufen")
def sync_one(key: str, request: Request):
    check_csrf(request)
    user = require_user(request)
    p = _provider(key)
    with db.conn() as c:
        if not rate_ok(c, f"abrufen:{user['id']}", 30, 3600):
            raise ApiError(429, "rate_limited", "Zu viele Abrufe in kurzer Zeit. Bitte später erneut versuchen.")
    try:
        result = sync(user["id"], key)
    except ProviderError as e:
        msg = {"getrennt": f"{p.name} hat den Zugriff beendet. Bitte neu verbinden.",
               "limit": f"{p.name} begrenzt gerade die Anfragen. Bitte später erneut versuchen.",
               "netz": f"{p.name} ist gerade nicht erreichbar."}.get(e.code, f"{p.name} hat den Abruf abgelehnt.")
        raise ApiError(502, e.code, msg) from e
    return JSONResponse({"ok": True, **result}, headers={"Cache-Control": "no-store"})


@router.delete("/konto/verbindungen/{key}")
def disconnect(key: str, request: Request, loeschen: bool = False):
    """Trennt die Verbindung: Zugriff beim Anbieter beenden (wo möglich), Tokens löschen; importierte Daten bleiben,
    außer mit ?loeschen=1."""
    check_csrf(request)
    user = require_user(request)
    p = _provider(key)
    with db.conn() as c:
        row = c.execute("DELETE FROM connections WHERE user_id = %s AND provider = %s RETURNING tokens, external_id",
                        (user["id"], key)).fetchone()
    beendet = False
    if row:
        cfg = p.config()
        try:
            beendet = bool(cfg) and p.deauthorize(cfg, load_tokens(row, user["id"], key), row["external_id"])
        except (ProviderError, requests.RequestException, ValueError):
            beendet = False
    removed = None
    if loeschen:
        with db.conn() as c:
            removed = remove_imported(c, user["id"], p)
    return {"ok": True, "beim_anbieter_beendet": beendet, "geloescht": removed}


def export_rows(c, user_id: str) -> list[dict]:
    """Für den Datenexport: welche Apps verbunden sind (ohne Tokens)."""
    rows = c.execute("""SELECT provider, external_id, scope, created_at, last_sync_at, last_error FROM connections
                        WHERE user_id = %s ORDER BY provider""", (user_id,)).fetchall()
    return [{k: (v.isoformat() if isinstance(v, dt.datetime) else v) for k, v in r.items()} for r in rows]
