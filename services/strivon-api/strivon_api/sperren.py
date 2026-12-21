"""Konten sperren – Null Toleranz bei Verstößen gegen die Community-Regeln (App-Store-Richtlinie 1.2).

Nur für den Betreiber (CLI `strivon konto sperren|entsperren|gesperrt`). Sperren löscht das Konto mit allen Daten –
genau wie „Konto löschen“ in der App – und merkt sich danach nur Prüfsummen (HMAC, nicht umkehrbar) der E-Mail-Adressen
und Anmelde-Identitäten (Google, Apple, E-Mail-Code, Testcode). Wer damit wiederkommt (Registrieren, E-Mail-Code,
Google, Apple im Web und in der App), erhält 403 `konto_gesperrt`. Testcodes des Kontos werden zusätzlich gesperrt.
"""
from __future__ import annotations

import secrets

from . import accounts, chat, codes

MAX_GRUND = 200


def _merkmale(c, uid: str) -> dict[bytes, str]:
    out: dict[bytes, str] = {}
    u = c.execute("SELECT email FROM users WHERE id = %s", (uid,)).fetchone()
    emails = {u["email"]} if u and u["email"] else set()
    for i in c.execute("SELECT provider, subject, email FROM identities WHERE user_id = %s", (uid,)).fetchall():
        if i["provider"] != "passwort":  # deren subject ist die Konto-ID; die Adresse zählt unten
            out[accounts.merkmal_identitaet(i["provider"], i["subject"])] = "identitaet"
        if i["email"]:
            emails.add(accounts.normalize_email(i["email"]))
    out.update({accounts.merkmal_email(e): "email" for e in emails if e})
    return out


def sperren(c, ziel: str, grund: str | None = None) -> dict | None:
    """Konto (per ID) bzw. alle Konten einer Adresse sperren. None, wenn es keine solche Konto-ID gibt.
    Eine Adresse ohne Konto wird trotzdem gesperrt (künftige Anmeldungen damit scheitern)."""
    ziel = ziel.strip()
    merkmale: dict[bytes, str] = {}
    if "@" in ziel:
        email = accounts.normalize_email(ziel)
        uids = [r["id"] for r in c.execute("SELECT id FROM users WHERE email = %s", (email,)).fetchall()]
        uids += [r["user_id"] for r in c.execute("SELECT DISTINCT user_id FROM identities WHERE lower(email) = %s",
                                                 (email,)).fetchall()]
        merkmale[accounts.merkmal_email(email)] = "email"
    elif c.execute("SELECT 1 FROM users WHERE id = %s", (ziel,)).fetchone():
        uids = [ziel]
    else:
        return None
    uids = list(dict.fromkeys(uids))
    codes_gesperrt = 0
    for uid in uids:
        merkmale.update(_merkmale(c, uid))
        codes_gesperrt += c.execute("""UPDATE codes SET disabled = true, note = coalesce(note, '') || ' – Konto gesperrt'
                                       WHERE NOT disabled AND hash IN (SELECT subject FROM identities
                                       WHERE user_id = %s AND provider = %s)""", (uid, codes.PROVIDER)).rowcount
        chat.forget(c, uid)
        accounts.delete_user(c, uid)
    kennung = "S" + secrets.token_hex(4).upper()
    neu = 0
    for m, art in merkmale.items():
        neu += c.execute("""INSERT INTO sperren(merkmal, sperre, art, grund) VALUES (%s, %s, %s, %s)
                            ON CONFLICT (merkmal) DO NOTHING""", (m, kennung, art, (grund or "")[:MAX_GRUND] or None)).rowcount
    return {"kennung": kennung if neu else None, "konten": len(uids), "merkmale": neu, "codes": codes_gesperrt}


def entsperren(c, ziel: str) -> int:
    """Sperre aufheben – per E-Mail-Adresse oder Kennung aus `konto gesperrt`. Liefert die Zahl gelöschter Merkmale.
    (Gesperrte Testcodes bleiben gesperrt; neue gibt es mit `code neu`.)"""
    ziel = ziel.strip()
    if "@" in ziel:
        return c.execute("""DELETE FROM sperren WHERE sperre IN (SELECT sperre FROM sperren WHERE merkmal = %s)""",
                         (accounts.merkmal_email(accounts.normalize_email(ziel)),)).rowcount
    return c.execute("DELETE FROM sperren WHERE sperre = %s", (ziel.upper(),)).rowcount


def liste(c) -> list[dict]:
    return c.execute("""SELECT sperre AS kennung, min(created_at) AS seit, count(*) AS merkmale,
                               bool_or(art = 'email') AS mit_email, max(grund) AS grund
                        FROM sperren GROUP BY sperre ORDER BY min(created_at)""").fetchall()
