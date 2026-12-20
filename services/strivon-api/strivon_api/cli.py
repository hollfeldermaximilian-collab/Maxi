"""Kommandozeile im Container (aufgerufen von scripts/strivon.sh):

  python -m strivon_api.cli status            Einrichtung als JSON (ohne Geheimnisse)
  python -m strivon_api.cli bericht           dasselbe als lesbare Übersicht (für `malinpaulainvestieren strivon konten`)
  python -m strivon_api.cli gesund            Datenbank erreichbar? (Exit-Code 0/1)
  python -m strivon_api.cli testmail ADRESSE  Test-E-Mail über das eingetragene Postfach
  python -m strivon_api.cli vapid-neu         neue Push-Schlüssel (alle Geräte müssen Push neu einschalten)
  python -m strivon_api.cli code neu monat|lifetime [ANZAHL] [NOTIZ]   neue Einmal-Codes (Klartext nur jetzt sichtbar)
  python -m strivon_api.cli code liste        alle Codes (Kennung, Art, benutzt, angelegt, Notiz) – ohne Klartext
  python -m strivon_api.cli code sperren KENNUNG|CODE                   Code sperren (Kennung aus `code liste`)
  python -m strivon_api.cli premium E-MAIL monat|lifetime|aus           Premium von Hand vergeben oder entziehen
  python -m strivon_api.cli bezahlung         Stand von Stripe/Verkauf (ohne Geheimnisse)
  python -m strivon_api.cli ios               Stand der iOS-App: Bundle-ID, Push (APNs), Käufe über Apple
  python -m strivon_api.cli apns-test E-MAIL  Test-Mitteilung an alle iPhones dieses Kontos (über APNs)
"""
from __future__ import annotations

import datetime as dt
import json
import sys

from . import apns, appstore, billing, db, integrations, mail, push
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
        "verbindungen": integrations.configured(),
        "premium": {"verkauf": s.verkauf, "stripe": s.stripe, "preise": billing.PREISE},
        "ios": {"bundle_id": s.ios_bundle_id, "apns": s.apns, "apns_sandbox": s.apns_sandbox,
                "apple_anmeldung": s.configured and bool(s.ios_bundle_id), "apple_web": s.apple, "iap": s.apple_iap, "iap_umgebung": s.apple_iap_umgebung,
                "produkte": list(appstore.PRODUKTE)},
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
                out["premium"].update(c.execute(
                    """SELECT (SELECT count(DISTINCT user_id) FROM entitlements WHERE until IS NULL OR until > now()) AS aktiv,
                              (SELECT count(*) FROM codes WHERE NOT disabled AND uses < max_uses) AS codes_frei,
                              (SELECT count(*) FROM codes WHERE uses > 0) AS codes_benutzt""").fetchone())
                out["ios"].update(c.execute(
                    """SELECT (SELECT count(*) FROM push_subs WHERE art = 'apns' AND aktiv) AS iphones,
                              (SELECT count(*) FROM apple_transactions WHERE revoked_at IS NULL
                                 AND (expires_at IS NULL OR expires_at > now())) AS apple_kaeufe_aktiv""").fetchone())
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
        f"Health-Import (Kurzbefehl): {'an' if st['health_import'] else 'aus'}"
        + (f" · fertiger Kurzbefehl: {'hinterlegt' if st.get('health_kurzbefehl') else 'keiner (Bauanleitung in der App; strivon kurzbefehl LINK)'}"
           if st["health_import"] else ""),
    ]
    p = st.get("premium") or {}
    zeilen.append("Premium: Verkauf " + ("an" if p.get("verkauf") else "aus (Beta – Zugang nur per Code)")
                  + f" · Stripe {'eingerichtet' if p.get('stripe') else 'nicht eingerichtet'}"
                  + (f" · {p['aktiv']} Person(en) mit Premium · Codes: {p['codes_frei']} frei, {p['codes_benutzt']} benutzt"
                     if "aktiv" in p else ""))
    i = st.get("ios") or {}
    if i:
        zeilen.append(f"iOS-App ({i['bundle_id']}): Push {'eingerichtet' if i['apns'] else 'nicht eingerichtet'}"
                      + (f" ({i.get('iphones', 0)} iPhone(s))" if i["apns"] else "")
                      + " · Käufe über Apple " + (f"an ({i['iap_umgebung']})" if i["iap"] else "aus")
                      + " · einrichten: strivon ios")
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
    if cmd in ("code", "premium", "bezahlung"):
        return premium_cmd(cmd, argv[1:])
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
        "Käufe über Apple (StoreKit 2): " + (f"an – Umgebung: {i['iap_umgebung']}" if i["iap"] else "aus")
        + (f" · {i.get('apple_kaeufe_aktiv', 0)} laufende(r) Kauf/Käufe" if "apple_kaeufe_aktiv" in i else ""),
        "Produkt-IDs (in App Store Connect anlegen): " + ", ".join(i["produkte"]),
        f"Adresse für App Store Server Notifications (V2): https://{host}/konto/abo/apple/benachrichtigung",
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


def premium_cmd(cmd: str, args: list[str]) -> int:
    """Codes und Premium von Hand (nur für den Betreiber, im Container)."""
    if cmd == "bezahlung":
        s = settings()
        print(json.dumps({"verkauf": s.verkauf, "stripe": s.stripe, "schluessel": bool(s.stripe_secret_key),
                          "testmodus": s.stripe_secret_key.startswith(("sk_test_", "rk_test_")),
                          "webhook_geheimnis": bool(s.stripe_webhook_secret),
                          "preise": {"monat": bool(s.stripe_price_monat), "jahr": bool(s.stripe_price_jahr),
                                     "lifetime": bool(s.stripe_price_lifetime)},
                          "webhook_pfad": "/konto/abo/webhook", "ereignisse": list(billing.EREIGNISSE)},
                         ensure_ascii=False, indent=2))
        return 0
    if not _db_bereit():
        return 1
    sub = args[0] if args else ""
    with db.conn() as c:
        db.migrate(c)
        billing.load_seed(c)
        if cmd == "code" and sub == "neu":
            art = args[1] if len(args) > 1 else ""
            try:
                anzahl = int(args[2]) if len(args) > 2 else 1
            except ValueError:
                anzahl = 0
            if art not in ("monat", "lifetime") or not 1 <= anzahl <= 500:
                print("Aufruf: code neu monat|lifetime [ANZAHL 1–500] [NOTIZ]", file=sys.stderr)
                return 2
            notiz = " ".join(args[3:])[:200] or None
            for code in billing.create_codes(c, art, anzahl, notiz):
                print(code)
            return 0
        if cmd == "code" and sub == "liste":
            rows = c.execute("SELECT hash, prefix, kind, max_uses, uses, disabled, expires_at, note, created_at FROM codes "
                             "ORDER BY created_at, hash").fetchall()
            print(f"{'Kennung':<12} {'Art':<9} {'benutzt':<8} {'Zustand':<10} {'angelegt':<11} Notiz")
            for r in rows:
                zustand = ("gesperrt" if r["disabled"] else "verbraucht" if r["uses"] >= r["max_uses"]
                           else "abgelaufen" if r["expires_at"] and r["expires_at"] <= dt.datetime.now(dt.UTC) else "frei")
                print(f"{(r['prefix'] or r['hash'][:10]):<12} {r['kind']:<9} {r['uses']}/{r['max_uses']:<6} {zustand:<10} "
                      f"{r['created_at']:%Y-%m-%d}  {r['note'] or ''}")
            print(f"{len(rows)} Code(s); Klartext ist nirgends gespeichert.")
            return 0
        if cmd == "code" and sub == "sperren":
            ziel = args[1] if len(args) > 1 else ""
            row = billing.find_code(c, ziel) if ziel else None
            if not row and ziel:
                h = ziel.strip().lower()
                treffer = c.execute("SELECT hash FROM codes WHERE prefix = %s OR (length(%s) >= 6 AND hash LIKE %s)",
                                    (ziel.strip().upper(), h, h + "%")).fetchall()
                if len(treffer) > 1:
                    print("Mehrdeutig – bitte mehr Zeichen angeben.", file=sys.stderr)
                    return 1
                row = treffer[0] if treffer else None
            if not row:
                print("Kein solcher Code.", file=sys.stderr)
                return 1
            c.execute("UPDATE codes SET disabled = true WHERE hash = %s", (row["hash"],))
            print("Gesperrt.")
            return 0
        if cmd == "premium":
            email, art = (args + ["", ""])[:2]
            u = c.execute("SELECT id FROM users WHERE lower(email) = lower(%s)", (email.strip(),)).fetchone()
            if not u or art not in ("monat", "lifetime", "aus"):
                print("Aufruf: premium E-MAIL monat|lifetime|aus (Konto mit dieser E-Mail muss existieren)", file=sys.stderr)
                return 1 if art in ("monat", "lifetime", "aus") else 2
            if art == "aus":
                n = billing.revoke(c, u["id"])
                print(f"Premium entzogen ({n} Freischaltung(en) per Code/Betreiber entfernt).")
            else:
                billing.grant(c, u["id"], art, "betreiber")
            st = billing.state(c, u["id"])
            print("Stand: " + ("Premium Lifetime" if st["lifetime"] else f"Premium bis {st['bis']}" if st["premium"] else "Free"))
            if st["abo_laeuft"]:
                print("Hinweis: Es läuft ein bezahltes Stripe-Abo – kündigen/erstatten nur im Stripe-Dashboard.")
            return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
