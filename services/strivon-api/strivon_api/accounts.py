"""Konten: Anmeldung über Google, Apple oder E-Mail-Code führt zu einem Konto je Person.

Verknüpfung nur über eine vom Anbieter bestätigte E-Mail-Adresse: Meldet sich jemand mit Google an und hat schon
ein Konto mit derselben bestätigten Adresse (z. B. per E-Mail-Code), landet er im selben Konto. Unbestätigte
Adressen werden nie zur Verknüpfung benutzt (sonst könnte jemand ein fremdes Konto übernehmen).

Konten mit E-Mail + Passwort haben anfangs eine unbestätigte Adresse. Meldet sich später jemand mit bestätigter
Adresse an (E-Mail-Code, Google, Apple), landet er in diesem Konto und die Adresse gilt als bestätigt. Weil nicht
feststeht, wer das Passwort damals gesetzt hat (jemand könnte ein Konto mit fremder Adresse vorab angelegt haben),
wird es dabei entfernt und alle anderen Sitzungen enden; ein neues Passwort lässt sich danach ohne das alte setzen.

Gesperrte Konten (CLI `konto sperren`, siehe sperren.py): Ihre E-Mail-Adressen und Anmelde-Identitäten stehen als
Prüfsumme in der Tabelle sperren; wer damit wiederkommt, erhält 403 `konto_gesperrt`."""
from __future__ import annotations

import re

from . import crypto
from .security import ApiError, new_id

EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,255}\.[^@\s.]{2,63}$")


def normalize_email(email: str | None) -> str | None:
    e = (email or "").strip().lower()
    return e or None


def checked_email(raw: str | None) -> str:
    """Normalisierte Adresse (getrimmt, klein) oder Fehler `email` (400)."""
    e = normalize_email(raw) or ""
    if not EMAIL_RE.match(e):
        raise ApiError(400, "email", "Bitte eine gültige E-Mail-Adresse eingeben.")
    return e


def merkmal_email(email: str) -> bytes:
    return crypto.digest("sperre", "email", email)


def merkmal_identitaet(provider: str, subject: str) -> bytes:
    return crypto.digest("sperre", "identitaet", provider, subject)


def sperre_pruefen(c, email: str | None = None, provider: str | None = None, subject: str | None = None) -> None:
    """403 `konto_gesperrt`, wenn die Adresse oder die Identität zu einem gesperrten Konto gehört."""
    e = normalize_email(email)
    merkmale = ([merkmal_email(e)] if e else []) + ([merkmal_identitaet(provider, subject)] if provider and subject else [])
    if merkmale and c.execute("SELECT 1 FROM sperren WHERE merkmal = ANY(%s) LIMIT 1", (merkmale,)).fetchone():
        raise ApiError(403, "konto_gesperrt", "Dieses Konto ist wegen Verstößen gegen die Community-Regeln gesperrt.")


def user_for_identity(c, provider: str, subject: str, email: str | None, verified: bool, name: str | None) -> str:
    email = normalize_email(email)
    sperre_pruefen(c, email, provider, subject)
    row = c.execute("SELECT user_id FROM identities WHERE provider = %s AND subject = %s", (provider, subject)).fetchone()
    if row:
        uid = row["user_id"]
        if email and verified:
            # Adresse beim Anbieter geändert: nachziehen, wenn sie nicht schon einem anderen Konto gehört
            c.execute("""UPDATE users SET email = %s, email_verified = true WHERE id = %s
                         AND NOT EXISTS (SELECT 1 FROM users WHERE email = %s AND id <> %s)""", (email, uid, email, uid))
        if name:
            c.execute("UPDATE users SET name = coalesce(name, %s) WHERE id = %s", (name[:120], uid))
        return uid
    uid = None
    if email and verified:
        found = c.execute("SELECT id, email_verified FROM users WHERE email = %s FOR UPDATE", (email,)).fetchone()
        if found:
            uid = found["id"]
            if not found["email_verified"]:
                claim_unverified(c, uid)
    if uid is None:
        uid = new_id()
        taken = email and c.execute("SELECT 1 FROM users WHERE email = %s", (email,)).fetchone()
        c.execute("INSERT INTO users(id, email, email_verified, name) VALUES (%s, %s, %s, %s)",
                  (uid, None if taken or not verified else email, bool(verified and email and not taken), (name or "")[:120] or None))
        from .benutzername import vergeben  # spät: benutzername → codes → accounts
        vergeben(c, uid, name)
    c.execute("INSERT INTO identities(provider, subject, user_id, email) VALUES (%s, %s, %s, %s)",
              (provider, subject, uid, email))
    return uid


def claim_unverified(c, user_id: str) -> None:
    """Adresse wurde gerade bestätigt: Konto übernehmen, ungeprüft gesetztes Passwort und alle Sitzungen verwerfen."""
    c.execute("UPDATE users SET email_verified = true, password_hash = NULL WHERE id = %s", (user_id,))
    c.execute("DELETE FROM identities WHERE user_id = %s AND provider = 'passwort'", (user_id,))
    c.execute("DELETE FROM sessions WHERE user_id = %s", (user_id,))


def providers_of(c, user_id: str) -> list[str]:
    return [r["provider"] for r in c.execute("SELECT provider FROM identities WHERE user_id = %s ORDER BY provider", (user_id,))]


def delete_user(c, user_id: str) -> None:
    """Löscht das Konto mit allen Daten (private Daten, geteilte Inhalte, Push, Sitzungen, Health-Token)."""
    c.execute("DELETE FROM ki_usage WHERE user_id = %s", (user_id,))
    c.execute("DELETE FROM password_codes WHERE email = (SELECT email FROM users WHERE id = %s)", (user_id,))
    c.execute("DELETE FROM users WHERE id = %s", (user_id,))
