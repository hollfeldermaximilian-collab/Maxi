"""Verwaltungs-CLI (Kap. 18) – es gibt keine öffentliche Registrierung.

    python -m mi_api.cli create-owner --username alice      # Passwort per Eingabe oder MI_OWNER_PASSWORD
    python -m mi_api.cli reset-password --username alice
    python -m mi_api.cli reset-2fa --username alice
    python -m mi_api.cli revoke-sessions [--username alice | --all]
    python -m mi_api.cli list-users
    python -m mi_api.cli init-db                            # nur Entwicklung/Demo (Betrieb: alembic upgrade head)
    python -m mi_api.cli seed-instruments                   # Instrumentenstamm anlegen (idempotent)
    python -m mi_api.cli codes                              # Börsenpass-Codes zeigen (legt die 10 Start-Codes an)
    python -m mi_api.cli codes --neu 3 --name Jonas         # weitere Codes erzeugen
    python -m mi_api.cli codes --sperren 4                  # Code Nr. 4 sperren (Gerät wird abgemeldet)
"""
from __future__ import annotations

import argparse
import getpass
import os
import sys

from mi.db import create_all, session_scope
from mi.models import RecoveryCode, User, UserSession, utcnow
from mi.platform.audit import audit
from mi.platform.security import hash_password, password_problems
from sqlalchemy import delete, select

PASSWORD_ENV = "MI_OWNER_PASSWORD"  # noqa: S105 – Name der Umgebungsvariable, kein Passwort


def _read_password(username: str) -> str:
    pw = os.environ.get(PASSWORD_ENV)
    if pw:
        problems = password_problems(pw, username)
        if problems:
            raise SystemExit("Passwort erfüllt die Richtlinie nicht: " + "; ".join(problems))
        return pw
    if not sys.stdin.isatty():
        raise SystemExit(f"Kein Terminal: Passwort über die Umgebungsvariable {PASSWORD_ENV} übergeben.")
    while True:
        pw = getpass.getpass("Neues Passwort: ")
        problems = password_problems(pw, username)
        if problems:
            print("Passwort erfüllt die Richtlinie nicht: " + "; ".join(problems), file=sys.stderr)
            continue
        if getpass.getpass("Passwort wiederholen: ") != pw:
            print("Passwörter stimmen nicht überein.", file=sys.stderr)
            continue
        return pw


def _user(s, username: str) -> User:
    u = s.scalar(select(User).where(User.username == username))
    if u is None:
        raise SystemExit(f"Benutzer {username!r} existiert nicht.")
    return u


def _revoke(s, user_id: int | None) -> int:
    q = select(UserSession).where(UserSession.revoked_at.is_(None))
    if user_id is not None:
        q = q.where(UserSession.user_id == user_id)
    n = 0
    for sess in s.scalars(q):
        sess.revoked_at = utcnow()
        n += 1
    return n


def cmd_create_owner(args) -> int:
    username = args.username.strip()
    if not username or len(username) > 64:
        raise SystemExit("Ungültiger Benutzername.")
    with session_scope() as s:
        if s.scalar(select(User).where(User.role == "owner")) is not None:
            raise SystemExit("Es existiert bereits ein Eigentümer – dieses Terminal ist für genau eine Person.")
        if s.scalar(select(User).where(User.username == username)) is not None:
            raise SystemExit("Benutzername ist bereits vergeben.")
    pw = _read_password(username)
    with session_scope() as s:
        u = User(username=username, email=args.email, password_hash=hash_password(pw), role="owner",
                 password_changed_at=utcnow(), prefs={})
        s.add(u)
        s.flush()
        audit(s, "cli.create_owner", user_id=u.id, target=username)
    print(f"Eigentümer {username!r} angelegt. Bitte nach der ersten Anmeldung die Zwei-Faktor-Anmeldung einrichten.")
    return 0


def cmd_reset_password(args) -> int:
    with session_scope() as s:
        _user(s, args.username)
    pw = _read_password(args.username)
    with session_scope() as s:
        u = _user(s, args.username)
        u.password_hash = hash_password(pw)
        u.password_changed_at = utcnow()
        u.failed_logins = 0
        u.locked_until = None
        n = _revoke(s, u.id)
        audit(s, "cli.reset_password", user_id=u.id, sessions_revoked=n)
    print(f"Passwort zurückgesetzt, {n} Sitzung(en) beendet.")
    return 0


def cmd_reset_2fa(args) -> int:
    with session_scope() as s:
        u = _user(s, args.username)
        u.totp_enabled = False
        u.totp_secret = None
        s.execute(delete(RecoveryCode).where(RecoveryCode.user_id == u.id))
        n = _revoke(s, u.id)
        audit(s, "cli.reset_2fa", user_id=u.id, sessions_revoked=n)
    print(f"Zwei-Faktor-Anmeldung deaktiviert, {n} Sitzung(en) beendet. Bitte nach der Anmeldung neu einrichten.")
    return 0


def cmd_revoke_sessions(args) -> int:
    with session_scope() as s:
        uid = None
        if not args.all:
            if not args.username:
                raise SystemExit("--username oder --all angeben.")
            uid = _user(s, args.username).id
        n = _revoke(s, uid)
        audit(s, "cli.revoke_sessions", user_id=uid, count=n)
    print(f"{n} Sitzung(en) beendet.")
    return 0


def cmd_list_users(args) -> int:
    with session_scope() as s:
        for u in s.scalars(select(User).order_by(User.id)):
            print(f"{u.id}\t{u.username}\t{u.role}\t2FA={'ja' if u.totp_enabled else 'nein'}\t"
                  f"letzte Anmeldung={u.last_login_at or '–'}")
    return 0


def cmd_init_db(args) -> int:
    create_all()
    print("Tabellen angelegt (nur Entwicklung/Demo – im Betrieb: alembic upgrade head).")
    return cmd_seed_instruments(args)


def cmd_seed_instruments(args) -> int:
    """Handelsplätze und Instrumentenstamm anlegen (idempotent, ohne Kurse – die liefern die Datenjobs)."""
    from mi.data.universe import ensure_instruments

    with session_scope() as db:
        res = ensure_instruments(db)
    print("Instrumentenstamm: " + ", ".join(f"{k}={v}" for k, v in res.items() if isinstance(v, (int, str))))
    return 0


def cmd_codes(args) -> int:
    """Börsenpass-Codes anzeigen, erzeugen oder sperren (private Seite)."""
    from mi.platform import access_codes

    with session_scope() as db:
        if args.sperren is not None:
            from mi.models_platform import AccessCode

            row = db.get(AccessCode, args.sperren)
            if row is None:
                print(f"Code Nr. {args.sperren} gibt es nicht.", file=sys.stderr)
                return 1
            ended = access_codes.revoke(db, row)
            audit(db, "code.revoke", target=f"code:{row.id}", sessions=ended, via="cli")
            print(f"Code Nr. {row.id} gesperrt" + (f" – {ended} Gerät abgemeldet." if ended else "."))
            return 0
        created = access_codes.ensure_start_codes(db)
        if created:
            audit(db, "code.start", count=created, via="cli")
            print(f"{created} Start-Codes angelegt.")
        if args.neu:
            made = access_codes.create_codes(db, args.neu, label=args.name)
            audit(db, "code.create", count=len(made), via="cli")
            print(f"{len(made)} neue Codes angelegt.")
        rows = access_codes.list_codes(db)
        status_text = {"frei": "frei", "eingeloest": "eingelöst", "gesperrt": "gesperrt"}
        print(f"\n{access_codes.NAME} – {len(rows)} Codes (jeder Code funktioniert genau einmal, auf einem Gerät)\n")
        for r in rows:
            v = access_codes.view(db, r)
            shown = v["code"] or f"…{r.hint}"
            extra = ""
            if v["device"]:
                extra = f"  Gerät: {v['device']['name']}, zuletzt {v['device']['last_seen_at'] or '–'}"
            print(f"  Nr. {r.id:>3}  {shown:<20} {status_text[v['status']]:<10} {r.label or ''}{extra}")
    return 0


def cmd_kurse(args) -> int:
    """Kurs-Prüfung: Ursache fehlender Kurse finden und sofort alle Kurse holen (private Seite)."""
    from mi.data import kurscheck

    if args.yahoo_an and kurscheck.enable_yahoo():
        print("Yahoo Finance wurde eingeschaltet.")
    with session_scope() as db:
        before = kurscheck.diagnose(db)
    print("\n".join(kurscheck.report(before)))
    if args.nur_pruefen:
        return 0 if not kurscheck.problems(before) else 1
    if before["demo_mode"] or not before["yahoo_enabled"]:
        print("\nKurse werden nicht geholt, solange das oben Gefundene nicht behoben ist.")
        return 1
    print("\nHole jetzt alle Kurse …")
    with session_scope() as db:
        res = kurscheck.catch_up(db, progress=lambda step, done, total: print(f"  {step}: {done} von {total}",
                                                                              flush=True))
    got = res["counts"].get("ok", 0)
    fund = sum(v for k, v in res["fundamentals"].items() if k in ("inserted", "revised", "updated", "unchanged"))
    print(f"Fertig: {got} Kurse gespeichert, {fund} Geschäftszahlen geprüft.")
    for prov, err in res["errors"].items():
        print(f"  Fehler bei {prov}: {err}")
    if res.get("bars_job"):
        print("Chartdaten werden jetzt im Hintergrund geladen (einige Minuten).")
    with session_scope() as db:
        after = kurscheck.diagnose(db, probe=False)
    print(f"Werte mit Kurs jetzt: {after['with_price']} von {after['instruments']}, "
          f"Marktkapitalisierung: {after['with_market_cap']} von {after['stocks']} Aktien. Seite im Browser neu laden.")
    return 0 if after["with_price"] else 1


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="python -m mi_api.cli", description="malinpaulainvestieren – Verwaltung")
    sub = p.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("create-owner", help="Eigentümer anlegen (einmalig)")
    c.add_argument("--username", required=True)
    c.add_argument("--email", default=None)
    c.set_defaults(fn=cmd_create_owner)
    r = sub.add_parser("reset-password", help="Passwort zurücksetzen")
    r.add_argument("--username", required=True)
    r.set_defaults(fn=cmd_reset_password)
    t = sub.add_parser("reset-2fa", help="Zwei-Faktor-Anmeldung zurücksetzen")
    t.add_argument("--username", required=True)
    t.set_defaults(fn=cmd_reset_2fa)
    v = sub.add_parser("revoke-sessions", help="Sitzungen beenden")
    v.add_argument("--username")
    v.add_argument("--all", action="store_true")
    v.set_defaults(fn=cmd_revoke_sessions)
    sub.add_parser("list-users", help="Benutzer auflisten").set_defaults(fn=cmd_list_users)
    sub.add_parser("init-db", help="Tabellen und Instrumentenstamm anlegen (Entwicklung)").set_defaults(fn=cmd_init_db)
    sub.add_parser("seed-instruments", help="Instrumentenstamm anlegen (idempotent)").set_defaults(
        fn=cmd_seed_instruments)
    q = sub.add_parser("kurse", help="Kurse prüfen und sofort alle Kurse holen")
    q.add_argument("--nur-pruefen", action="store_true", help="nur prüfen, nichts abrufen")
    q.add_argument("--yahoo-an", action="store_true", help="Yahoo Finance einschalten (falls ausgeschaltet)")
    q.set_defaults(fn=cmd_kurse)
    k = sub.add_parser("codes", help="Börsenpass-Codes zeigen/erzeugen/sperren")
    k.add_argument("--neu", type=int, default=0, help="so viele neue Codes erzeugen (1–20)")
    k.add_argument("--name", default=None, help="Name für die neuen Codes, z. B. Jonas")
    k.add_argument("--sperren", type=int, default=None, metavar="NR", help="Code mit dieser Nummer sperren")
    k.set_defaults(fn=cmd_codes)
    args = p.parse_args(argv)
    return int(args.fn(args) or 0)


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
