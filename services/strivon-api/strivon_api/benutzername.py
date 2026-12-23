"""Benutzernamen: eindeutig, klein, 3–20 Zeichen a–z, 0–9, Punkt und Unterstrich (z. B. „jonas“, „max2“).

Jedes Konto bekommt automatisch einen – beim Anlegen (Code, E-Mail, Passwort, Apple, Google), ältere Konten beim Start
des Dienstes bzw. beim nächsten Abruf von /konto/status. Grundlage ist der Vorname (erstes Wort des Kontonamens,
Umlaute ausgeschrieben), bei Namens-Codes der Code selbst (JONAS → jonas); wer schon ein Community-Profil hat, behält
dessen Kurznamen, wenn er passt und frei ist. Bei Doppelten wird hochgezählt (max, max2, max3 …); ohne Namen „mitglied2“.
Namen, die einem Namens-Code entsprechen (JONAS, NIKLAS …), bekommen andere Konten nicht: Sie bleiben dem Code-Konto.
Im Konto änderbar (POST /konto/benutzername, siehe freunde.py).
"""
from __future__ import annotations

import logging
import re
import unicodedata

from psycopg import errors

from . import db

log = logging.getLogger("strivon")

NAME_RE = re.compile(r"[a-z0-9][a-z0-9._]{1,18}[a-z0-9_]")  # 3–20 Zeichen, nicht mit Punkt beginnen oder enden
RESERVIERT = {"admin", "administrator", "strivon", "support", "moderator", "moderation", "team", "hilfe", "help", "root",
              "system", "official", "offiziell", "mitglied", "testkonto"}
UMLAUTE = str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss"})


def normalize(raw: str | None) -> str:
    return unicodedata.normalize("NFKC", raw or "").strip().lower().lstrip("@")


def gueltig(name: str) -> bool:
    return bool(NAME_RE.fullmatch(name)) and ".." not in name and name not in RESERVIERT


def fehler(name: str) -> str | None:
    """Verständlicher Grund, warum ein (schon normierter) Benutzername nicht geht – None, wenn er gültig ist."""
    if len(name) < 3:
        return "Mindestens 3 Zeichen."
    if len(name) > 20:
        return "Höchstens 20 Zeichen."
    if not re.fullmatch(r"[a-z0-9._]+", name):
        return "Nur a–z, 0–9, Punkt und Unterstrich (keine Leerzeichen, Umlaute oder @)."
    if name.startswith(".") or name.endswith(".") or ".." in name:
        return "Nicht mit Punkt beginnen oder enden, keine zwei Punkte hintereinander."
    if name in RESERVIERT:
        return "Dieser Name ist reserviert."
    return None if gueltig(name) else "Nur a–z, 0–9, Punkt und Unterstrich."


def basis(name: str | None) -> str:
    """Vorname → Grundform („Jürgen Müller“ → „juergen“); leer, wenn nichts Brauchbares übrig bleibt."""
    teile = (name or "").split()
    t = teile[0].lower().translate(UMLAUTE) if teile else ""
    t = unicodedata.normalize("NFKD", t)
    return "".join(ch for ch in t if ch.isascii() and ch.isalnum())[:16]


def _namens_code(c, name: str) -> bool:
    from .codes import NAME_CODE, code_hash
    return bool(c.execute("SELECT 1 FROM codes WHERE hash = %s AND note = %s", (code_hash(name), NAME_CODE)).fetchone())


def frei(c, name: str, uid: str | None = None) -> bool:
    return not c.execute("SELECT 1 FROM users WHERE benutzername = %s AND id IS DISTINCT FROM %s", (name, uid)).fetchone()


def vorschlag(c, b: str, namens_code: bool = False) -> str:
    """Freier Name aus der Grundform: b, b2, b3 … (kurze Grundformen ab b1; leer → mitglied2 …)."""
    b = b or "mitglied"
    vergeben = {r["benutzername"] for r in c.execute("SELECT benutzername FROM users WHERE benutzername LIKE %s",
                                                     (b + "%",)).fetchall()}
    if len(b) >= 3 and b not in vergeben and b not in RESERVIERT and (namens_code or not _namens_code(c, b)):
        return b
    n = 2 if len(b) >= 3 else 1
    while f"{b}{n}" in vergeben:
        n += 1
    return f"{b}{n}"


def vergeben(c, uid: str, name: str | None = None, wunsch: str | None = None, namens_code: bool = False) -> str | None:
    """Benutzernamen setzen, falls das Konto noch keinen hat (gleiche Transaktion wie das Anlegen). Rückgabe: der Name."""
    row = c.execute("SELECT benutzername, name FROM users WHERE id = %s", (uid,)).fetchone()
    if not row:
        return None
    if row["benutzername"]:
        return row["benutzername"]
    w = normalize(wunsch)
    for _ in range(5):
        if w and gueltig(w) and frei(c, w) and (namens_code or not _namens_code(c, w)):
            kandidat = w
        else:
            kandidat = vorschlag(c, basis(name if name is not None else row["name"]), namens_code)
        w = ""
        try:
            with c.transaction():  # Sicherungspunkt: bei gleichzeitig vergebenem Namen nur diesen Schritt wiederholen
                c.execute("UPDATE users SET benutzername = %s WHERE id = %s AND benutzername IS NULL", (kandidat, uid))
            return kandidat
        except errors.UniqueViolation:
            continue
    log.warning("Kein Benutzername vergeben (Konto %s)", uid)
    return None


def nachziehen(c) -> int:
    """Alle Konten ohne Benutzernamen versorgen – Namens-Code-Konten zuerst, dann nach Alter."""
    from .codes import NAME_CODE
    from .community import _read
    rows = c.execute("""SELECT u.id, u.name, EXISTS (SELECT 1 FROM identities i JOIN codes k ON k.hash = i.subject
                               WHERE i.user_id = u.id AND i.provider = 'code' AND k.note = %s) AS namens_code
                        FROM users u WHERE u.benutzername IS NULL ORDER BY namens_code DESC, u.created_at""",
                     (NAME_CODE,)).fetchall()
    n = 0
    for r in rows:
        try:
            handle = (_read(c, "profiles", r["id"]) or {}).get("handle")
        except ValueError:
            handle = None
        n += bool(vergeben(c, r["id"], r["name"], handle if isinstance(handle, str) else None, r["namens_code"]))
    return n


def startup() -> None:
    try:
        with db.conn() as c:
            n = nachziehen(c)
    except Exception:  # noqa: BLE001 – der Dienst startet trotzdem; Namen folgen beim nächsten Abruf
        log.exception("Benutzernamen konnten nicht vergeben werden")
        return
    if n:
        log.info("%d Benutzername(n) vergeben", n)
    try:
        from .freunde import handles_angleichen
        with db.conn() as c:
            m = handles_angleichen(c)
    except Exception:  # noqa: BLE001
        log.exception("Community-Handles konnten nicht angeglichen werden")
        return
    if m:
        log.info("%d Community-Handle(s) an den Benutzernamen angeglichen", m)
