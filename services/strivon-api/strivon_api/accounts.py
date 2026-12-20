"""Konten: Anmeldung über Google, Apple oder E-Mail-Code führt zu einem Konto je Person.

Verknüpfung nur über eine vom Anbieter bestätigte E-Mail-Adresse: Meldet sich jemand mit Google an und hat schon
ein Konto mit derselben bestätigten Adresse (z. B. per E-Mail-Code), landet er im selben Konto. Unbestätigte
Adressen werden nie zur Verknüpfung benutzt (sonst könnte jemand ein fremdes Konto übernehmen)."""
from __future__ import annotations

from .security import new_id


def normalize_email(email: str | None) -> str | None:
    e = (email or "").strip().lower()
    return e or None


def user_for_identity(c, provider: str, subject: str, email: str | None, verified: bool, name: str | None) -> str:
    email = normalize_email(email)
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
        found = c.execute("SELECT id FROM users WHERE email = %s AND email_verified", (email,)).fetchone()
        uid = found["id"] if found else None
    if uid is None:
        uid = new_id()
        taken = email and c.execute("SELECT 1 FROM users WHERE email = %s", (email,)).fetchone()
        c.execute("INSERT INTO users(id, email, email_verified, name) VALUES (%s, %s, %s, %s)",
                  (uid, None if taken or not verified else email, bool(verified and email and not taken), (name or "")[:120] or None))
    c.execute("INSERT INTO identities(provider, subject, user_id, email) VALUES (%s, %s, %s, %s)",
              (provider, subject, uid, email))
    return uid


def providers_of(c, user_id: str) -> list[str]:
    return [r["provider"] for r in c.execute("SELECT provider FROM identities WHERE user_id = %s ORDER BY provider", (user_id,))]


def delete_user(c, user_id: str) -> None:
    """Löscht das Konto mit allen Daten (private Daten, geteilte Inhalte, Push, Sitzungen, Health-Token)."""
    c.execute("DELETE FROM ki_usage WHERE user_id = %s", (user_id,))
    c.execute("DELETE FROM users WHERE id = %s", (user_id,))
