"""Ein Training nur einmal – egal, woher es kommt.

Garmin Connect schreibt nach Apple Health und oft zusätzlich nach Strava; dazu kommen in STRIVON erfasste Einheiten.
Gleiche Zeitspanne heißt gleiches Training (dieselben Regeln in der App: js/core/dedupe.js):

· Die Zeiträume überschneiden sich zu mindestens 50 % des kürzeren – bei deutlich anderer Sportart (z. B. Laufen
  gegen Krafttraining) zu mindestens 80 %; oder
· der Start liegt höchstens 10 min auseinander und die Dauer weicht höchstens 25 % ab (verträgliche Sportart);
· fehlt bei einem der beiden die Dauer, zählt wie bisher nur der Start (höchstens 2 min auseinander).

Eine in STRIVON erfasste Einheit („sessions“, abgeschlossen) geht vor: das importierte Training wird als „extern“ an sie
gehängt, statt eine eigene Aktivität anzulegen. Überschneidet es eine vorhandene Aktivität, werden dort nur fehlende
Werte ergänzt (Dauer, Distanz, kcal, Puls) – nie überschrieben.
"""
from __future__ import annotations

import datetime as dt
from zoneinfo import ZoneInfo

from . import data

TZ = ZoneInfo("Europe/Berlin")
START_ONLY_S = 120          # ohne Dauer: Start höchstens 2 min auseinander
NEAR_START_S = 600          # Start höchstens 10 min auseinander …
NEAR_DURATION = 0.25        # … und Dauer höchstens 25 % verschieden
SAME_KIND = 0.5             # Anteil Überschneidung (am kürzeren) bei verträglicher Sportart
OTHER_KIND = 0.8            # … bei deutlich anderer Sportart
MAX_EXTERN = 5
STAT_KEYS = ("kcal", "avg_hr", "max_hr", "elev_gain_m")

# Sportarten in Gruppen; Unbekanntes („other“) passt zu allem
GROUP = {"strength": "kraft", "hiit": "kraft", "mobility": "kraft", "yoga": "kraft",
         "run": "lauf", "walk": "lauf", "hike": "lauf", "bike": "rad", "swim": "schwimmen", "row": "rudern",
         "team": "team"}

# Quelle (App/Gerät) in Apple Health → sauberer Name. Gerätenamen („iPhone von …“) nie übernehmen.
APPS = (
    (("com.garmin.",), ("garmin",), "Garmin Connect"),
    (("com.strava",), ("strava",), "Strava"),
    (("fi.polar.", "com.polar"), ("polar",), "Polar Flow"),
    (("com.suunto",), ("suunto",), "Suunto"),
    (("com.coros",), ("coros",), "COROS"),
    (("com.wahoofitness",), ("wahoo",), "Wahoo"),
    (("com.ouraring",), ("oura",), "Oura"),
    (("com.whoop",), ("whoop",), "WHOOP"),
    (("com.fitbit",), ("fitbit",), "Fitbit"),
    (("com.withings",), ("withings", "health mate"), "Withings"),
    (("com.zwift",), ("zwift",), "Zwift"),
    (("com.nike.",), ("nike run",), "Nike Run Club"),
    (("com.runtastic", "com.adidas"), ("runtastic", "adidas running"), "adidas Running"),
    (("com.samsung",), ("samsung",), "Samsung Health"),
)


def app_name(name: str | None, bundle: str | None = None) -> str | None:
    """Anzeigename der App, die das Training aufgezeichnet hat („Connect“ von Garmin → „Garmin Connect“)."""
    n = (name or "").strip()
    b = (bundle or "").strip().lower()
    low = n.lower()
    for prefixes, words, label in APPS:
        if b and any(b.startswith(p) for p in prefixes):
            return label
        if any(w in low for w in words):
            return label
    if b.startswith("com.apple.health."):
        return "Apple Watch"        # Name wäre der Gerätename (oft mit Vornamen)
    if b == "com.apple.health":
        return "Health-App"
    if b.startswith("com.apple."):
        return "Apple"
    if low == "connect" and not b:
        return "Garmin Connect"     # so heißt Garmin Connect als Quelle in Health
    if not n or any(w in low for w in ("iphone", "ipad", "watch von", "von ")):
        return None
    return n[:40]


def utc(v) -> dt.datetime | None:
    """ISO-Zeit (ohne Zone = Europa/Berlin) oder datetime → UTC."""
    if isinstance(v, dt.datetime):
        t = v
    elif isinstance(v, str) and v.strip():
        try:
            t = dt.datetime.fromisoformat(v.strip().replace(" ", "T", 1).replace("Z", "+00:00"))
        except ValueError:
            return None
    else:
        return None
    if t.tzinfo is None:
        t = t.replace(tzinfo=TZ)
    return t.astimezone(dt.UTC)


def _num(v) -> float | None:
    if isinstance(v, bool):
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if f == f and f not in (float("inf"), float("-inf")) else None


def compatible(a: str | None, b: str | None) -> bool:
    ga, gb = GROUP.get(a or ""), GROUP.get(b or "")
    return ga is None or gb is None or ga == gb


def same_training(a: tuple, b: tuple, sport_a: str | None = None, sport_b: str | None = None) -> float:
    """a, b: (start, ende oder None). Rückgabe: Stärke des Treffers (0 = verschieden, sonst Überschneidungs-Anteil)."""
    (s1, e1), (s2, e2) = a, b
    if e1 is None or e2 is None:
        return 1.0 if abs((s1 - s2).total_seconds()) <= START_ONLY_S else 0.0
    d1, d2 = (e1 - s1).total_seconds(), (e2 - s2).total_seconds()
    if d1 <= 0 or d2 <= 0:
        return 0.0
    ov = (min(e1, e2) - max(s1, s2)).total_seconds()
    frac = max(0.0, ov) / min(d1, d2)
    same = compatible(sport_a, sport_b)
    if frac >= (SAME_KIND if same else OTHER_KIND):
        return frac
    if same and abs((s1 - s2).total_seconds()) <= NEAR_START_S and abs(d1 - d2) <= NEAR_DURATION * max(d1, d2):
        return max(frac, 0.5)
    return 0.0


def activity_span(doc: dict) -> tuple | None:
    s = doc.get("start")
    if doc.get("source") == "manuell" and isinstance(s, str) and s.endswith("T12:00:00"):
        return None                 # von Hand ohne Uhrzeit erfasst: Zeitpunkt unbekannt
    t = utc(s)
    if not t:
        return None
    dur = _num(doc.get("duration_sec"))
    return (t, t + dt.timedelta(seconds=dur) if dur and dur > 0 else None)


def session_span(doc: dict) -> tuple | None:
    if doc.get("status") != "done":
        return None
    a, b = utc(doc.get("started_at")), utc(doc.get("ended_at"))
    return (a, b) if a and b and b > a else None


def extern_entry(ext_id: str, *, quelle: str | None, ueber: str | None, art: str | None, sport: str | None,
                 start: dt.datetime, duration_sec, distance_m=None, stats: dict | None = None) -> dict:
    """Kurzfassung eines importierten Trainings zum Anhängen an eine Einheit/Aktivität."""
    dur = int(round(_num(duration_sec) or 0))
    e = {"id": ext_id, "quelle": quelle or ueber, "ueber": ueber if ueber and ueber != quelle else None,
         "art": (art or None), "sport": sport, "start": start.astimezone(dt.UTC).strftime("%Y-%m-%dT%H:%M:%S.000Z"),
         "dauer_sec": dur or None, "distanz_m": int(distance_m) if distance_m else None}
    for k in STAT_KEYS:
        v = (stats or {}).get(k)
        if v is not None:
            e[k] = v
    return {k: v for k, v in e.items() if v is not None}


class Index:
    """Einheiten und Aktivitäten einer Person mit ihren Zeiträumen – einmal je Import laden."""

    def __init__(self, c, user_id: str):
        self.c, self.user_id = c, user_id
        self.sessions = [[sp, d] for d in data.all_docs(c, user_id, "sessions") if (sp := session_span(d))]
        self.acts = [[sp, d] for d in data.all_docs(c, user_id, "activities") if (sp := activity_span(d))]

    def match(self, start: dt.datetime, duration_sec, sport: str | None) -> tuple[str, dict] | None:
        dur = _num(duration_sec)
        span = (start, start + dt.timedelta(seconds=dur) if dur and dur > 0 else None)
        best = None
        for coll, items in (("sessions", self.sessions), ("activities", self.acts)):
            for sp, d in items:
                other = d.get("sport") or ("strength" if coll == "sessions" else None)
                if coll == "sessions" and span[1] is None:
                    continue        # ohne Dauer nie an eine Einheit hängen
                f = same_training(span, sp, sport, other)
                if f and (best is None or f > best[0]):
                    best = (f, coll, d)
            if best:                # Einheit vor Aktivität
                return best[1], best[2]
        return None

    def add_activity(self, doc: dict) -> None:
        sp = activity_span(doc)
        if sp:
            self.acts.append([sp, doc])

    def _replace(self, coll: str, doc: dict) -> None:
        for item in (self.sessions if coll == "sessions" else self.acts):
            if item[1].get("id") == doc.get("id"):
                item[1] = doc

    def attach(self, coll: str, doc: dict, entry: dict) -> bool:
        """Hängt entry an (bei Aktivitäten: fehlende Werte ergänzen). False, wenn es nichts Neues gab."""
        ext = [e for e in (doc.get("extern") or []) if isinstance(e, dict)]
        changed = False
        new = dict(doc)
        if not any(e.get("id") == entry["id"] for e in ext):
            ext = (ext + [entry])[-MAX_EXTERN:]
            new["extern"] = ext
            changed = True
        if coll == "activities":
            if not doc.get("duration_sec") and entry.get("dauer_sec"):
                new["duration_sec"] = entry["dauer_sec"]
                changed = True
            if not doc.get("distance_m") and entry.get("distanz_m"):
                new["distance_m"] = entry["distanz_m"]
                changed = True
            stats = dict(doc.get("stats") or {})
            for k in STAT_KEYS:
                if stats.get(k) is None and entry.get(k) is not None:
                    stats[k] = entry[k]
                    changed = True
            if stats:
                new["stats"] = stats
        if not changed:
            return False
        new["updated_at"] = data.iso_now()
        new["rev"] = int(doc.get("rev") or 0) + 1
        data.write_doc(self.c, self.user_id, coll, str(doc["id"]), new)
        self._replace(coll, new)
        return True


def known_ids(c, user_id: str, coll: str, ids: list[str]) -> set[str]:
    """Schon vorhandene IDs – auch von Hand gelöschte (Grabstein): die werden nie wiederbelebt."""
    if not ids:
        return set()
    return {r["doc_id"] for r in c.execute(
        "SELECT doc_id FROM docs WHERE user_id = %s AND coll = %s AND doc_id = ANY(%s)", (user_id, coll, ids)).fetchall()}
