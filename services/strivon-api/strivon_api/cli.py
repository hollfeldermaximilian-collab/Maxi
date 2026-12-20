"""Kommandozeile im Container (aufgerufen von scripts/strivon.sh):

  python -m strivon_api.cli status            Einrichtung als JSON (ohne Geheimnisse)
  python -m strivon_api.cli bericht           dasselbe als lesbare Übersicht (für `malinpaulainvestieren strivon konten`)
  python -m strivon_api.cli gesund            Datenbank erreichbar? (Exit-Code 0/1)
  python -m strivon_api.cli testmail ADRESSE  Test-E-Mail über das eingetragene Postfach
  python -m strivon_api.cli vapid-neu         neue Push-Schlüssel (alle Geräte müssen Push neu einschalten)
"""
from __future__ import annotations

import datetime as dt
import json
import sys

from . import db, mail, push
from .config import settings


def status() -> dict:
    s = settings()
    out = {
        "konten": s.configured, "hosts": list(s.hosts),
        "anmeldung": {"google": s.google, "apple": s.apple, "email": s.email,
                      "email_eingeschaltet": s.email_login, "smtp": s.smtp,
                      "passwort": s.configured, "passwort_reset": s.configured and s.smtp},
        "ki": {"schluessel": s.ki, "modell": s.ki_model, "tageslimit": s.ki_daily_requests,
               "monatsbudget_usd": s.ki_monthly_budget_usd},
        "push": s.push_enabled, "community": s.community_enabled, "health_import": s.health_import_enabled,
        "moderatoren": len(s.moderators),
    }
    if s.configured:
        try:
            with db.conn() as c:
                db.migrate(c)
                out["nutzer"] = c.execute("SELECT count(*) AS n FROM users").fetchone()["n"]
                out["push_abos"] = c.execute("SELECT count(*) AS n FROM push_subs WHERE aktiv").fetchone()["n"]
                m = c.execute("SELECT requests, cost_usd FROM ki_month WHERE month = %s",
                              (dt.date.today().strftime("%Y-%m"),)).fetchone()
                out["ki"]["monat_anfragen"] = m["requests"] if m else 0
                out["ki"]["monat_kosten_usd"] = round(float(m["cost_usd"]), 2) if m else 0.0
            out["datenbank"] = True
        except Exception as e:  # noqa: BLE001
            out["datenbank"] = False
            out["fehler"] = type(e).__name__
    return out


def bericht(st: dict) -> str:
    ja = lambda b: "eingerichtet" if b else "nicht eingerichtet"  # noqa: E731
    if not st["konten"]:
        return "Konten: aus (STRIVON_DB_PASSWORD/STRIVON_DATA_SECRET fehlen – `malinpaulainvestieren update` erzeugt sie)"
    a, k = st["anmeldung"], st["ki"]
    zeilen = [
        f"Datenbank: {'erreichbar' if st.get('datenbank') else 'NICHT erreichbar (' + st.get('fehler', '?') + ')'}"
        + (f" · {st.get('nutzer', 0)} Konto/Konten" if st.get("datenbank") else ""),
        f"Adressen: {', '.join(st['hosts']) or 'alle (keine Domain gesetzt)'}",
        f"Anmeldung Google: {ja(a['google'])}",
        f"Anmeldung Apple: {ja(a['apple'])}",
        "Konto mit E-Mail + Passwort: an (ohne Einrichtung) · „Passwort vergessen“: "
        + ("per E-Mail-Code" if a["passwort_reset"] else "nicht möglich (kein Postfach)"),
        "Anmeldung E-Mail-Code: " + ("an" if a["email"] else
                                     "aus (kein Postfach)" if a["email_eingeschaltet"] else "ausgeschaltet"),
        "KI: " + (f"eingerichtet ({k['modell']}, {k['tageslimit']} Anfragen/Tag je Person, Budget {k['monatsbudget_usd']:.0f} $/Monat,"
                  f" diesen Monat {k.get('monat_anfragen', 0)} Anfragen ≈ {k.get('monat_kosten_usd', 0):.2f} $)"
                  if k["schluessel"] else "aus (kein Schlüssel)"),
        f"Push (Coach-Nachricht): {'an' if st['push'] else 'aus'}" + (f" · {st.get('push_abos', 0)} Gerät(e)" if st["push"] else ""),
        f"Community: {'an' if st['community'] else 'aus'} · Moderation: {st['moderatoren']} Person(en)",
        f"Health-Import (Kurzbefehl): {'an' if st['health_import'] else 'aus'}",
    ]
    return "\n".join(zeilen)


def main(argv: list[str]) -> int:
    cmd = argv[0] if argv else "status"
    if cmd == "status":
        print(json.dumps(status(), ensure_ascii=False, indent=2))
        return 0
    if cmd == "bericht":
        print(bericht(status()))
        return 0
    if cmd == "gesund":
        st = status()
        return 0 if st.get("datenbank") else 1
    if cmd == "testmail":
        if len(argv) < 2:
            print("Adresse fehlt.", file=sys.stderr)
            return 2
        try:
            mail.send(argv[1], "STRIVON: Test-E-Mail", "Diese Test-E-Mail zeigt: der Versand der Anmeldecodes funktioniert.\n")
        except mail.MailError as e:
            print(f"Versand fehlgeschlagen: {e}", file=sys.stderr)
            return 1
        print("Gesendet.")
        return 0
    if cmd == "vapid-neu":
        if not settings().configured:
            print("Konten nicht eingerichtet.", file=sys.stderr)
            return 1
        with db.conn() as c:
            db.migrate(c)
            v = push.vapid(c, regenerate=True)
        print(v["public_key"])
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
