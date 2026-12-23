"""Motivation unter Freunden: Trainings-Serien und Anfeuern.

Trainings-Serie (je Freundespaar): Anzahl Kalenderwochen (Mo–So) in Folge, in denen BEIDE mindestens einmal trainiert
haben – wöchentlich statt täglich, damit Ruhetage nie bestraft werden. Die laufende Woche zählt mit, sobald beide in ihr
trainiert haben; sonst hält die Serie bis Sonntag („läuft heute ab“ am Sonntag, „läuft bald ab“ ab Freitag).

Daten: Die App meldet nur die Tage, an denen trainiert wurde (Datum, keine Inhalte), höchstens die letzten 120 Tage.
Sichtbar wird daraus nur die Serien-Zahl – und nur für gegenseitige Freunde, nie für Blockierte. Wer „Serien teilen“
ausschaltet, dessen Tage werden gelöscht, und Serien mit ihr/ihm werden nicht mehr berechnet.

Anfeuern: Ein gegenseitiger Freund kann jemanden, der gerade trainiert, mit 👍 anfeuern (je Paar höchstens alle
2 Minuten). Es kommt in der App beim Training als Hinweis an und als Mitteilung (Kategorie „Freunde“).
Alles hängt per Fremdschlüssel am Konto und verschwindet mit ihm.
"""
from __future__ import annotations

import datetime as dt
import logging

from fastapi import APIRouter, BackgroundTasks, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import db
from .chat import _Graph, _name
from .config import settings
from .security import ApiError, check_csrf, rate_ok, require_user

log = logging.getLogger("strivon.motivation")
router = APIRouter()

MAX_TAGE = 120
ANFEUERN_ABSTAND_S = 120
ANFEUERN_LIMIT, ANFEUERN_FENSTER_S = 30, 3600


def _check() -> None:
    if not settings().community_enabled:
        raise ApiError(503, "unavailable", "Die Community ist auf diesem Server ausgeschaltet.")


def _no_store(payload) -> JSONResponse:
    return JSONResponse(payload, headers={"Cache-Control": "no-store"})


def _datum(s: str | None) -> dt.date | None:
    try:
        return dt.date.fromisoformat(str(s)[:10])
    except (TypeError, ValueError):
        return None


def woche(d: dt.date) -> dt.date:
    """Montag der Kalenderwoche."""
    return d - dt.timedelta(days=d.weekday())


def serie(meine: set[dt.date], deine: set[dt.date], heute: dt.date) -> dict:
    """Serie zweier Personen aus ihren Trainingstagen (siehe Moduldoku)."""
    a, b = {woche(d) for d in meine}, {woche(d) for d in deine}
    w = woche(heute)
    beide_jetzt = w in a and w in b
    n, k = 0, w if beide_jetzt else w - dt.timedelta(days=7)
    while k in a and k in b:
        n += 1
        k -= dt.timedelta(days=7)
    ablauf = None
    if n and not beide_jetzt:
        ablauf = "heute" if heute.weekday() == 6 else "bald" if heute.weekday() >= 4 else None
    return {"wochen": n, "diese_woche": {"ich": w in a, "du": w in b}, "ablauf": ablauf}


def _aus(c, uid: str) -> bool:
    return bool(c.execute("SELECT 1 FROM motivation_aus WHERE user_id = %s", (uid,)).fetchone())


def _tage(c, uids: list[str], ab: dt.date) -> dict[str, set[dt.date]]:
    out: dict[str, set[dt.date]] = {u: set() for u in uids}
    for r in c.execute("SELECT user_id, tag FROM motivation_tage WHERE user_id = ANY(%s) AND tag >= %s", (uids, ab)).fetchall():
        out[r["user_id"]].add(r["tag"])
    return out


class TageIn(BaseModel):
    tage: list[str] = Field(default_factory=list, max_length=400)
    heute: str | None = None


class AusIn(BaseModel):
    aus: bool


class AnfeuernIn(BaseModel):
    an: str = Field(max_length=64)


def _heute(raw: str | None) -> dt.date:
    """Lokales Datum der App (Zeitzone der Person), höchstens einen Tag neben dem Server-Datum."""
    srv = dt.datetime.now(dt.UTC).date()
    d = _datum(raw)
    return d if d and abs((d - srv).days) <= 1 else srv


@router.post("/konto/motivation/tage")
def tage_melden(body: TageIn, request: Request):
    check_csrf(request)
    user = require_user(request)
    _check()
    heute = _heute(body.heute)
    ab = heute - dt.timedelta(days=MAX_TAGE)
    tage = sorted({d for d in map(_datum, body.tage) if d and ab <= d <= heute})
    with db.conn() as c:
        if _aus(c, user["id"]):
            return _no_store({"aus": True, "tage": 0})
        c.execute("DELETE FROM motivation_tage WHERE user_id = %s", (user["id"],))
        if tage:
            with c.cursor() as cur:
                cur.executemany("INSERT INTO motivation_tage(user_id, tag) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                                [(user["id"], d) for d in tage])
    return _no_store({"aus": False, "tage": len(tage)})


@router.get("/konto/motivation")
def uebersicht(request: Request, heute: str | None = None):
    """Serien mit allen gegenseitigen Freunden (ohne Blockierte, ohne Personen mit „Serien teilen“ aus)."""
    user = require_user(request)
    _check()
    me, tag = user["id"], _heute(heute)
    with db.conn() as c:
        aus = _aus(c, me)
        serien = []
        if not aus:
            g = _Graph(c)
            freunde = sorted(u for u in g.of(me)[0] if g.friends(me, u) and not g.blocked(me, u))
            if freunde:
                ohne = {r["user_id"] for r in c.execute("SELECT user_id FROM motivation_aus WHERE user_id = ANY(%s)",
                                                        (freunde,)).fetchall()}
                freunde = [u for u in freunde if u not in ohne]
                t = _tage(c, [me, *freunde], tag - dt.timedelta(days=MAX_TAGE))
                for u in freunde:
                    s = serie(t[me], t[u], tag)
                    if s["wochen"] or s["diese_woche"]["ich"] or s["diese_woche"]["du"]:
                        serien.append({"id": u, **s})
        neu = c.execute("SELECT count(*) AS n FROM motivation_anfeuern WHERE an = %s AND NOT gesehen", (me,)).fetchone()["n"]
    return _no_store({"aus": aus, "serien": serien, "anfeuern_neu": neu})


@router.post("/konto/motivation/aus")
def aus_setzen(body: AusIn, request: Request):
    check_csrf(request)
    user = require_user(request)
    with db.conn() as c:
        if body.aus:
            c.execute("INSERT INTO motivation_aus(user_id) VALUES (%s) ON CONFLICT DO NOTHING", (user["id"],))
            c.execute("DELETE FROM motivation_tage WHERE user_id = %s", (user["id"],))
        else:
            c.execute("DELETE FROM motivation_aus WHERE user_id = %s", (user["id"],))
    return _no_store({"aus": body.aus})


def _anfeuern_push(an: str, name: str) -> None:
    from . import push
    try:
        push.an_personen([an], "freunde", {"title": "STRIVON", "body": f"{name} feuert dich an 👍",
                                           "url": "./#training", "tag": "strivon-anfeuern"})
    except Exception:  # noqa: BLE001 – Mitteilung darf nie stören
        log.exception("Anfeuern-Mitteilung fehlgeschlagen")


@router.post("/konto/motivation/anfeuern")
def anfeuern(body: AnfeuernIn, request: Request, background: BackgroundTasks):
    check_csrf(request)
    user = require_user(request)
    _check()
    me, an = user["id"], body.an
    if an == me:
        raise ApiError(400, "selbst", "Dich selbst kannst du nicht anfeuern.")
    with db.conn() as c:
        g = _Graph(c)
        if not g.friends(me, an) or g.blocked(me, an):
            raise ApiError(403, "keine_freunde", "Anfeuern geht nur unter Freunden.")
        if not rate_ok(c, f"anfeuern:{me}", ANFEUERN_LIMIT, ANFEUERN_FENSTER_S):
            raise ApiError(429, "rate_limited", "Genug angefeuert – gleich wieder.")
        kurz = c.execute("""SELECT 1 FROM motivation_anfeuern WHERE von = %s AND an = %s
                            AND at > now() - make_interval(secs => %s)""", (me, an, ANFEUERN_ABSTAND_S)).fetchone()
        if kurz:
            return _no_store({"ok": True, "neu": False})
        c.execute("INSERT INTO motivation_anfeuern(von, an) VALUES (%s, %s)", (me, an))
        c.execute("DELETE FROM motivation_anfeuern WHERE at < now() - interval '7 days'")
        name = _name(c, me)
    background.add_task(_anfeuern_push, an, name)
    return _no_store({"ok": True, "neu": True})


@router.post("/konto/motivation/anfeuern/abholen")
def anfeuern_abholen(request: Request):
    """Ungesehene Anfeuerungen an mich (Name, Zeit) – und als gesehen vermerken. Blockierte fallen weg."""
    check_csrf(request)
    user = require_user(request)
    me = user["id"]
    with db.conn() as c:
        rows = c.execute("""UPDATE motivation_anfeuern SET gesehen = true WHERE an = %s AND NOT gesehen
                            RETURNING von, at""", (me,)).fetchall()
        g = _Graph(c)
        out = [{"von": r["von"], "name": _name(c, r["von"]), "at": r["at"].astimezone(dt.UTC).isoformat().replace("+00:00", "Z")}
               for r in sorted(rows, key=lambda r: r["at"]) if not g.blocked(me, r["von"])]
    return _no_store({"anfeuern": out[-10:]})
