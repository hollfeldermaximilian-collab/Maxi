"""Kommandozeile im Container (aufgerufen von scripts/strivon.sh):

  python -m strivon_api.cli status            Einrichtung als JSON (ohne Geheimnisse)
  python -m strivon_api.cli bericht           dasselbe als lesbare Übersicht (für `malinpaulainvestieren strivon konten`)
  python -m strivon_api.cli gesund            Datenbank erreichbar? (Exit-Code 0/1)
  python -m strivon_api.cli testmail ADRESSE  Test-E-Mail über das eingetragene Postfach
  python -m strivon_api.cli vapid-neu         neue Push-Schlüssel (alle Geräte müssen Push neu einschalten)
  python -m strivon_api.cli code neu ANZAHL [NOTIZ]      neue Zugangscodes für Testkonten (Klartext nur jetzt sichtbar)
  python -m strivon_api.cli code liste        alle Codes (Kennung, Zustand, Konto, zuletzt, erratbar, Notiz) – ohne Klartext
  python -m strivon_api.cli code sperren KENNUNG|CODE    Code sperren (Kennung aus `code liste`)
  python -m strivon_api.cli code zuruecksetzen CODE      Code wieder frei (Testkonto dazu wird gelöscht)
  python -m strivon_api.cli chat meldungen [alle]        gemeldete Chat-Nachrichten und Einmal-Fotos (offene bzw. alle)
  python -m strivon_api.cli chat meldung ID loeschen|erledigt   gemeldete Nachricht löschen bzw. Meldung abhaken
  python -m strivon_api.cli chat meldung ID bild         gemeldetes Foto als Bilddaten ausgeben (> datei.jpg)
  python -m strivon_api.cli konto sperren E-MAIL|KONTO-ID [GRUND]   Konto löschen und dauerhaft sperren (Null Toleranz)
  python -m strivon_api.cli konto entsperren E-MAIL|KENNUNG          Sperre aufheben
  python -m strivon_api.cli konto gesperrt     alle Sperren (Kennung, seit, Grund) – ohne Adressen
  python -m strivon_api.cli ios               Stand der iOS-App: Bundle-ID, Push (APNs), Anmeldung mit Apple
  python -m strivon_api.cli apns-test E-MAIL  Test-Mitteilung an alle iPhones dieses Kontos (über APNs)
  python -m strivon_api.cli admin konto E-MAIL   gibt es ein Konto mit dieser Adresse? (vor dem Eintragen als Admin)
"""
from __future__ import annotations

import datetime as dt
import json
import sys

from . import apns, chat, codes, db, integrations, mail, push, sperren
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
        "health_kurzbefehl": bool(s.health_shortcut_url),
        "moderatoren": len(s.moderators),
        "admins": len(s.admins),
        "verbindungen": integrations.configured(),
        "codes": {},
        "ios": {"bundle_id": s.ios_bundle_id, "apns": s.apns, "apns_sandbox": s.apns_sandbox,
                "apple_anmeldung": s.configured and bool(s.ios_bundle_id), "apple_web": s.apple},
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
                out["verbunden"] = {r["provider"]: r["n"] for r in c.execute(
                    "SELECT provider, count(*) AS n FROM connections GROUP BY provider").fetchall()}
                liste = codes.listing(c)
                out["codes"] = {"aktiv": sum(r["zustand"] == "aktiv" for r in liste),
                                "mit_konto": sum(r["gebunden"] for r in liste),
                                "erratbar_aktiv": sum(r["erratbar"] and r["zustand"] == "aktiv" for r in liste)}
                out["chat_meldungen_offen"] = c.execute(
                    "SELECT count(*) AS n FROM chat_meldungen WHERE erledigt_at IS NULL").fetchone()["n"]
                out["ios"]["iphones"] = c.execute(
                    "SELECT count(*) AS n FROM push_subs WHERE art = 'apns' AND aktiv").fetchone()["n"]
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
        f"Admin-Panel (Web-App › Profil › Admin): {st.get('admins', 0)} Person(en) · eintragen: strivon admin E-MAIL",
        f"Health-Import (Kurzbefehl): {'an' if st['health_import'] else 'aus'}"
        + (f" · fertiger Kurzbefehl: {'hinterlegt' if st.get('health_kurzbefehl') else 'keiner (Bauanleitung in der App; strivon kurzbefehl LINK)'}"
           if st["health_import"] else ""),
    ]
    k = st.get("codes") or {}
    if k:
        zeilen.append(f"Testzugänge per Code: {k['aktiv']} aktiv, {k['mit_konto']} mit Konto"
                      + (f" · {k['erratbar_aktiv']} davon erratbar (reine Namen – besser sperren: strivon code liste)"
                         if k["erratbar_aktiv"] else "") + " · neue: strivon code neu ANZAHL")
    if st["community"] and "chat_meldungen_offen" in st:
        zeilen.append(f"Freunde-Chats: an · offene Meldungen: {st['chat_meldungen_offen']}"
                      + (" (strivon chat meldungen)" if st["chat_meldungen_offen"] else ""))
    i = st.get("ios") or {}
    if i:
        zeilen.append(f"iOS-App ({i['bundle_id']}): Push {'eingerichtet' if i['apns'] else 'nicht eingerichtet'}"
                      + (f" ({i.get('iphones', 0)} iPhone(s))" if i["apns"] else "") + " · einrichten: strivon ios")
    alle = integrations.PROVIDERS
    an = [f"{alle[k].name} ({st.get('verbunden', {}).get(k, 0)} verbunden)" for k in st.get("verbindungen", [])]
    zeilen.append("Verbundene Apps: " + (", ".join(an) if an else "keine eingerichtet")
                  + " · einrichten: strivon verbindung " + "|".join(alle))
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
    if cmd == "code":
        return code_cmd(argv[1:])
    if cmd == "chat":
        return chat_cmd(argv[1:])
    if cmd == "konto":
        return konto_cmd(argv[1:])
    if cmd == "admin":
        return admin_cmd(argv[1:])
    if cmd == "ios":
        print(ios_bericht(status()))
        return 0
    if cmd == "apns-test":
        return apns_test(argv[1] if len(argv) > 1 else "")
    print(__doc__)
    return 2


def ios_bericht(st: dict) -> str:
    i, s = st["ios"], settings()
    host = (st["hosts"] or ["<deine-domain>"])[0]
    zeilen = [
        f"Bundle-ID: {i['bundle_id']} (muss der App in Xcode/App Store Connect entsprechen)",
        "Push an die App (APNs): " + ("eingerichtet" if i["apns"] else
                                      "nicht eingerichtet – fehlt: " + ", ".join(
                                          n for n, v in (("Key-ID", s.apns_key_id), ("Team-ID", s.apns_team_id),
                                                         (".p8-Schlüssel", s.apns_private_key)) if not v))
        + (f" · {i.get('iphones', 0)} iPhone(s) registriert" if "iphones" in i else "")
        + (" · ALLE Geräte über die Sandbox (STRIVON_APNS_SANDBOX=an)" if i["apns_sandbox"] else ""),
        "Mit Apple anmelden in der App: " + ("an (App ID braucht „Sign in with Apple“)" if i["apple_anmeldung"] else "aus")
        + " · im Web: " + ("eingerichtet" if i["apple_web"] else "nicht eingerichtet (strivon anmeldung apple)"),
        f"Datenschutzerklärung für App Store Connect: https://{host}/strivon/datenschutz.html",
    ]
    if not st["konten"]:
        zeilen.insert(0, "Konten: aus – zuerst Konten einrichten (malinpaulainvestieren update).")
    return "\n".join(zeilen)


def apns_test(email: str) -> int:
    if not email:
        print("E-Mail-Adresse fehlt: strivon apns test E-MAIL", file=sys.stderr)
        return 2
    if not _db_bereit():
        return 1
    if not settings().apns:
        print("APNs ist nicht eingerichtet (strivon ios).", file=sys.stderr)
        return 1
    with db.conn() as c:
        db.migrate(c)
        u = c.execute("SELECT id FROM users WHERE lower(email) = lower(%s)", (email.strip(),)).fetchone()
        subs = c.execute("SELECT endpoint, sandbox FROM push_subs WHERE user_id = %s AND art = 'apns'",
                         (u["id"],)).fetchall() if u else []
    if not u:
        print("Kein Konto mit dieser E-Mail-Adresse.", file=sys.stderr)
        return 1
    if not subs:
        print("Für dieses Konto ist kein iPhone registriert (in der App Mitteilungen einschalten).", file=sys.stderr)
        return 1
    msg = {"title": "STRIVON", "body": "Test-Mitteilung: Push an die iPhone-App funktioniert.", "url": "/",
           "tag": "strivon-test"}
    ok = 0
    for sub in subs:
        res = apns.send(sub["endpoint"][5:], msg, sandbox=bool(sub["sandbox"]))
        art = "Sandbox" if sub["sandbox"] else "Produktion"
        if res.ok:
            ok += 1
            print(f"iPhone …{sub['endpoint'][-6:]} ({art}): zugestellt")
        else:
            print(f"iPhone …{sub['endpoint'][-6:]} ({art}): NICHT zugestellt ({res.status} {res.reason or ''})".rstrip())
            if res.gone:
                with db.conn() as c:
                    c.execute("DELETE FROM push_subs WHERE endpoint = %s", (sub["endpoint"],))
                print("  → Gerät ist bei Apple nicht mehr gültig und wurde entfernt.")
    return 0 if ok else 1


def _db_bereit() -> bool:
    if not settings().configured:
        print("Konten nicht eingerichtet.", file=sys.stderr)
        return False
    return True


def code_cmd(args: list[str]) -> int:
    """Zugangscodes für Testkonten (nur für den Betreiber, im Container)."""
    if not _db_bereit():
        return 1
    sub = args[0] if args else ""
    with db.conn() as c:
        db.migrate(c)
        codes.load_seed(c)
        if sub == "neu":
            try:
                anzahl = int(args[1]) if len(args) > 1 else 1
            except ValueError:
                anzahl = 0
            if not 1 <= anzahl <= 500:
                print("Aufruf: code neu ANZAHL [NOTIZ]  (ANZAHL 1–500)", file=sys.stderr)
                return 2
            for code in codes.create_codes(c, anzahl, " ".join(args[2:])[:200] or None):
                print(code)
            return 0
        if sub == "liste":
            rows = codes.listing(c)
            print(f"{'Kennung':<12} {'Zustand':<10} {'Konto':<6} {'zuletzt':<11} {'angelegt':<11} Notiz")
            for r in rows:
                zuletzt = f"{r['zuletzt']:%Y-%m-%d}" if r["zuletzt"] else "-"
                print(f"{r['kennung']:<12} {r['zustand']:<10} {'ja' if r['gebunden'] else 'nein':<6} {zuletzt:<11} "
                      f"{r['angelegt']:%Y-%m-%d}  {r['notiz']}{'  ⚠ ERRATBAR (reiner Name)' if r['erratbar'] else ''}")
            print(f"{len(rows)} Code(s); Klartext ist nirgends gespeichert. Ein Code meldet immer dasselbe Testkonto an.")
            if any(r["erratbar"] and r["zustand"] == "aktiv" for r in rows):
                print("Hinweis: Erratbare Codes (reine Vornamen) sind als Anmeldung unsicher – sperren mit: code sperren KENNUNG")
            return 0
        if sub == "zuruecksetzen":
            ziel = args[1] if len(args) > 1 else ""
            row = codes.find_for_cli(c, ziel) if ziel else None
            if row == "mehrdeutig":
                print("Mehrdeutig – bitte mehr Zeichen angeben.", file=sys.stderr)
                return 1
            if not row:
                print("Kein solcher Code.", file=sys.stderr)
                return 1
            r = codes.zuruecksetzen(c, row["hash"])
            print(f"Zurückgesetzt: Code ist wieder frei ({r['geloescht']} Testkonto gelöscht"
                  + (f", {r['geloest']} Konto nur gelöst" if r["geloest"] else "") + ").")
            return 0
        if sub == "sperren":
            ziel = args[1] if len(args) > 1 else ""
            row = codes.find_for_cli(c, ziel) if ziel else None
            if row == "mehrdeutig":
                print("Mehrdeutig – bitte mehr Zeichen angeben.", file=sys.stderr)
                return 1
            if not row:
                print("Kein solcher Code.", file=sys.stderr)
                return 1
            c.execute("UPDATE codes SET disabled = true WHERE hash = %s", (row["hash"],))
            c.execute("""DELETE FROM sessions WHERE user_id IN (SELECT user_id FROM identities
                         WHERE provider = %s AND subject = %s)""", (codes.PROVIDER, row["hash"]))
            print("Gesperrt (laufende Sitzungen dieses Testkontos beendet).")
            return 0
    print(__doc__)
    return 2


def chat_cmd(args: list[str]) -> int:
    """Moderation der Freunde-Chats: gemeldete Texte und Einmal-Fotos."""
    if not _db_bereit():
        return 1
    with db.conn() as c:
        db.migrate(c)
        if args[:1] == ["meldungen"]:
            rows = chat.meldungen(c, alle=args[1:2] == ["alle"])
            for r in rows:
                inhalt = (f"Text: {r['text']}" if r["text"] is not None
                          else "Einmal-Foto (anzeigen: chat meldung ID bild)" if r["bild"]
                          else f"{'Einmal-Foto' if r['art'] == 'foto' else 'Text'} – Kopie nach der Prüfung gelöscht")
                print(f"#{r['id']} {r['zeit']:%Y-%m-%d %H:%M} · gemeldet: {r['gemeldet'] or '-'}"
                      + (f" (Konto-ID {r['gemeldet_id']})" if r["gemeldet_id"] else "") + f" · Grund: {r['grund'] or '-'}"
                      + (" · erledigt" if r["erledigt"] else "") + ("" if r["nachricht_noch_da"] else " · Nachricht schon gelöscht"))
                print(f"    {inhalt}")
            print(f"{len(rows)} Meldung(en)." + (" Bearbeiten: chat meldung ID loeschen|erledigt · Konto sperren:"
                                                   " konto sperren KONTO-ID GRUND" if rows else ""))
            return 0
        if args[:1] == ["meldung"] and len(args) >= 3 and args[1].isdigit():
            rid, aktion = int(args[1]), args[2]
            if aktion == "bild":
                bild = chat.meldung_bild(c, rid)
                if not bild:
                    print("Zu dieser Meldung gibt es kein Bild.", file=sys.stderr)
                    return 1
                sys.stdout.buffer.write(bild[1])
                return 0
            if aktion in ("loeschen", "erledigt"):
                if not chat.meldung_erledigen(c, rid, loeschen=aktion == "loeschen"):
                    print("Keine solche Meldung.", file=sys.stderr)
                    return 1
                print("Nachricht gelöscht, Meldung erledigt." if aktion == "loeschen" else "Meldung erledigt.")
                return 0
    print(__doc__)
    return 2


def konto_cmd(args: list[str]) -> int:
    """Konten sperren (Null Toleranz): löschen und künftige Anmeldungen mit Adresse/Identität verhindern."""
    if not _db_bereit():
        return 1
    sub, ziel = (args + ["", ""])[:2]
    with db.conn() as c:
        db.migrate(c)
        if sub == "sperren" and ziel:
            r = sperren.sperren(c, ziel, " ".join(args[2:]) or None)
            if r is None:
                print("Kein Konto mit dieser ID (Konto-ID aus dem Moderations-Reiter bzw. `chat meldungen`).", file=sys.stderr)
                return 1
            print(f"{r['konten']} Konto/Konten gelöscht." if r["konten"] else "Kein Konto mit dieser Adresse – Adresse trotzdem gesperrt.")
            print(f"Gesperrt (Kennung {r['kennung']}, {r['merkmale']} Merkmal(e))." if r["kennung"] else "War bereits gesperrt.")
            if r["codes"]:
                print(f"{r['codes']} Testcode(s) gesperrt.")
            return 0
        if sub == "entsperren" and ziel:
            n = sperren.entsperren(c, ziel)
            print("Sperre aufgehoben." if n else "Keine solche Sperre.", file=sys.stdout if n else sys.stderr)
            return 0 if n else 1
        if sub == "gesperrt":
            rows = sperren.liste(c)
            for r in rows:
                print(f"{r['kennung']:<10} seit {r['seit']:%Y-%m-%d} · {r['merkmale']} Merkmal(e)"
                      f"{' · mit E-Mail' if r['mit_email'] else ''} · Grund: {r['grund'] or '-'}")
            print(f"{len(rows)} Sperre(n). Adressen sind nur als Prüfsumme gespeichert. Aufheben: konto entsperren KENNUNG")
            return 0
    print(__doc__)
    return 2


def admin_cmd(args: list[str]) -> int:
    """Vor dem Eintragen als Admin: Konto mit dieser Adresse zeigen (angelegt, Anmeldewege), sonst Exit-Code 1."""
    sub, email = (args + ["", ""])[:2]
    if sub != "konto" or not email:
        print(__doc__)
        return 2
    if not _db_bereit():
        return 1
    with db.conn() as c:
        db.migrate(c)
        u = c.execute("SELECT id, created_at FROM users WHERE email = %s", (email.strip().lower(),)).fetchone()
        if not u:
            print("Kein Konto mit dieser Adresse.", file=sys.stderr)
            return 1
        wege = [r["provider"] for r in c.execute("SELECT provider FROM identities WHERE user_id = %s ORDER BY provider",
                                                  (u["id"],)).fetchall()]
    print(f"Konto gefunden: angelegt {u['created_at']:%d.%m.%Y %H:%M} · Anmeldewege: {', '.join(wege) or '-'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
