"""Admin-Panel für den Betreiber: Kennzahlen zu Konten, Aktivität, Anmeldewegen und Funktionen.

Nur für Konten aus STRIVON_ADMIN_EMAILS (CLI: `malinpaulainvestieren strivon admin E-MAIL`). Gezeigt werden Zahlen
und die neuesten Konten mit gekürzter E-Mail-Adresse – keine Inhalte, keine Trainings-, Ernährungs- oder
Gesundheitsdaten. Aktivität: letzte Nutzung je Konto (höchstens alle 10 Minuten gespeichert, security.aktivitaet)
und je Tag nur die Anzahl aktiver Konten (Tabelle aktiv_tage, Zählung ab Migration 11)."""
from __future__ import annotations

import datetime as dt
import logging

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from . import community, crypto, db
from .security import TZ, ApiError, is_admin, now, require_user

log = logging.getLogger("strivon.admin")
router = APIRouter()

# Anmeldewege: Name in identities → Schlüssel der Übersicht bzw. Anzeige
WEGE = {"passwort": "passwort", "apple": "apple", "google": "google", "email": "email_code", "code": "testcode"}
WEG_NAME = {"passwort": "Passwort", "apple": "Apple", "google": "Google", "email": "E-Mail-Code", "code": "Testcode"}
TAGE = 30
LETZTE = 20


def maskiert(email: str | None) -> str | None:
    """m***@beispiel.de – genug zum Wiedererkennen, ohne die ganze Adresse zu zeigen."""
    if not email or "@" not in email:
        return None
    lokal, domain = email.rsplit("@", 1)
    return f"{lokal[:1]}***@{domain}"


def _iso(v) -> str | None:
    return v.isoformat() if isinstance(v, (dt.date, dt.datetime)) else None


def _beitraege(c) -> int | None:
    """Anzahl der Beiträge im Freunde-Feed (je Person ein verschlüsseltes Dokument mit einer Liste)."""
    n = 0
    try:
        for r in c.execute("SELECT owner_id, body FROM shared WHERE coll = 'posts'").fetchall():
            doc = crypto.decrypt_json(r["body"], community._aad("posts", r["owner_id"])) or {}
            items = doc.get("items") if isinstance(doc, dict) else None
            n += len(items) if isinstance(items, list) else 0
    except Exception:  # noqa: BLE001 – Kennzahl fehlt lieber, als dass die Übersicht scheitert
        log.exception("Admin: Beiträge nicht zählbar")
        return None
    return n


def uebersicht_daten(c) -> dict:
    k = c.execute("""SELECT count(*) AS gesamt,
          count(*) FILTER (WHERE (created_at AT TIME ZONE %(tz)s)::date = (now() AT TIME ZONE %(tz)s)::date) AS neu_heute,
          count(*) FILTER (WHERE created_at > now() - interval '7 days') AS neu_7t,
          count(*) FILTER (WHERE created_at > now() - interval '30 days') AS neu_30t,
          count(*) FILTER (WHERE last_active_at > now() - interval '15 minutes') AS jetzt,
          count(*) FILTER (WHERE (last_active_at AT TIME ZONE %(tz)s)::date = (now() AT TIME ZONE %(tz)s)::date) AS heute,
          count(*) FILTER (WHERE last_active_at > now() - interval '7 days') AS a7,
          count(*) FILTER (WHERE last_active_at > now() - interval '30 days') AS a30
          FROM users""", {"tz": TZ}).fetchone()

    wege = {v: 0 for v in WEGE.values()}
    for r in c.execute("SELECT provider, count(DISTINCT user_id) AS n FROM identities GROUP BY provider").fetchall():
        if r["provider"] in WEGE:
            wege[WEGE[r["provider"]]] = r["n"]

    # Verlauf: neue Konten je Tag (aus dem Anlegedatum) und aktive Konten je Tag (erst ab Beginn der Zählung)
    start = c.execute("SELECT (applied_at AT TIME ZONE %s)::date AS tag FROM schema_version WHERE version = %s",
                      (TZ, db.AKTIV_TAGE_VERSION)).fetchone()
    start = start["tag"] if start else None
    rows = c.execute("""WITH heute AS (SELECT (now() AT TIME ZONE %(tz)s)::date AS d),
          tage AS (SELECT (h.d - g)::date AS tag FROM heute h, generate_series(0, %(n)s - 1) AS g),
          neu AS (SELECT (created_at AT TIME ZONE %(tz)s)::date AS tag, count(*) AS n FROM users
                  WHERE created_at > now() - make_interval(days => %(n)s + 1) GROUP BY 1)
          SELECT t.tag, coalesce(neu.n, 0) AS neu, a.anzahl FROM tage t
          LEFT JOIN neu ON neu.tag = t.tag LEFT JOIN aktiv_tage a ON a.tag = t.tag ORDER BY t.tag""",
                     {"tz": TZ, "n": TAGE}).fetchall()
    verlauf = [{"tag": r["tag"].isoformat(), "neu": r["neu"],
                "aktiv": (r["anzahl"] or 0) if start and r["tag"] >= start else None} for r in rows]

    verbindungen = {r["provider"]: r["n"] for r in c.execute(
        "SELECT provider, count(*) AS n FROM connections GROUP BY provider ORDER BY provider").fetchall()}
    funktionen = {
        # Konten, die schon Werte aus Apple Health übertragen haben (App oder Kurzbefehl) bzw. einen Schlüssel haben
        "health_import": c.execute("""SELECT count(*) AS n FROM (
              SELECT user_id FROM docs WHERE coll = 'meta' AND doc_id = 'health_import' AND NOT deleted
              UNION SELECT user_id FROM health_tokens) x""").fetchone()["n"],
        "push_geraete": c.execute("SELECT count(*) AS n FROM push_subs WHERE aktiv").fetchone()["n"],
        "verbindungen": verbindungen,
        "freunde_beitraege": _beitraege(c),
        "chat_meldungen_offen": c.execute("SELECT count(*) AS n FROM chat_meldungen WHERE erledigt_at IS NULL").fetchone()["n"],
        "gesperrt": c.execute("SELECT count(DISTINCT sperre) AS n FROM sperren").fetchone()["n"],
    }

    letzte = []
    for r in c.execute("""SELECT u.name, u.email, u.created_at, u.last_active_at,
          coalesce(array_agg(i.provider ORDER BY i.provider) FILTER (WHERE i.provider IS NOT NULL), '{}') AS wege
          FROM users u LEFT JOIN identities i ON i.user_id = u.id
          GROUP BY u.id ORDER BY u.created_at DESC LIMIT %s""", (LETZTE,)).fetchall():
        letzte.append({"name": r["name"], "email": maskiert(r["email"]), "erstellt": _iso(r["created_at"]),
                       "zuletzt_aktiv": _iso(r["last_active_at"]),
                       "weg": ", ".join(WEG_NAME.get(p, p) for p in r["wege"]) or None})

    server = {"schema": c.execute("SELECT coalesce(max(version), 0) AS v FROM schema_version").fetchone()["v"]}
    try:
        b = c.execute("""SELECT coalesce(sum(pg_total_relation_size(cl.oid)), 0) AS b FROM pg_class cl
                         JOIN pg_namespace n ON n.oid = cl.relnamespace
                         WHERE n.nspname = %s AND cl.relkind IN ('r', 'm')""", (db.SCHEMA,)).fetchone()["b"]
        server["datenbank_mb"] = round(int(b) / 1_000_000, 1)
    except Exception:  # noqa: BLE001
        log.exception("Admin: Größe der Datenbank nicht lesbar")

    return {
        "stand": now().isoformat(),
        "konten": {"gesamt": k["gesamt"], "neu_heute": k["neu_heute"], "neu_7t": k["neu_7t"], "neu_30t": k["neu_30t"]},
        "aktiv": {"jetzt": k["jetzt"], "heute": k["heute"], "7t": k["a7"], "30t": k["a30"]},
        "anmeldewege": wege,
        "verlauf": verlauf,
        "funktionen": funktionen,
        "letzte": letzte,
        "server": server,
    }


@router.get("/konto/admin/uebersicht")
def uebersicht(request: Request):
    user = require_user(request)
    if not is_admin(user):
        raise ApiError(403, "kein_admin", "Nur für Admins.")
    with db.conn() as c:
        body = uebersicht_daten(c)
    return JSONResponse(body, headers={"Cache-Control": "no-store"})
