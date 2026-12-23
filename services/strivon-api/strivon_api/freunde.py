"""Freunde finden: Suche nach Namen und Benutzernamen im Reiter „Freunde“.

Gesucht wird im Benutzernamen (@jonas, siehe benutzername.py) und
- bei Community-Mitgliedern im selbst gewählten Anzeigenamen ihres Profils,
- bei allen anderen Konten NUR im Vornamen (erstes Wort des Kontonamens, z. B. „Jonas“ beim Code JONAS) – angezeigt
  wird auch nur dieser Vorname, nie Nachname oder E-Mail-Adresse.
Treffer sind nur Konten, die auffindbar sind (users.auffindbar, Standard an, im Konto abschaltbar). Nicht gezeigt:
die eigene Person und Blockierte (in beide Richtungen).
Die Suche verzeiht: Teilwörter, gleich klingende Schreibweisen (Benny/Benni, Holly/Holli, Meyer/Maier) und Tippfehler
finden die Person auch (siehe passt(); bester Treffer zuerst). Schon Befreundete erscheinen mit Status „freund“.
Hinzufügen läuft über den bestehenden Mechanismus der Community (eigene Freundesliste in shared/social); die Kennung im
Treffer ist die zufällige Konto-ID (u_ + 24 Hex-Zeichen), die Mitglieder ohnehin als Dokument-ID sehen.

Profile liegen verschlüsselt (AES-GCM, STRIVON_DATA_SECRET); für die Suche werden sie wie beim Laden der Community
entschlüsselt (höchstens 5000) – bei der Größe dieser Instanz einfacher und sicherer als ein zusätzlicher Suchindex,
der Namen als Prüfsumme dauerhaft auswertbar machen würde.
"""
from __future__ import annotations

import datetime as dt
import unicodedata

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from psycopg import errors
from pydantic import BaseModel, Field

from . import benutzername, community, crypto, db, wortfilter
from .chat import _Graph, _social
from .config import settings
from .security import ApiError, check_csrf, rate_ok, require_user

router = APIRouter()

MIN_LEN, MAX_TREFFER, MAX_DOCS = 2, 20, 5000
SUCHE_LIMIT, SUCHE_FENSTER_S = 150, 600  # die App sucht beim Tippen (entprellt)
OHNE_NAMEN = {"testkonto"}  # Platzhalter-Namen von Testkonten nicht auflisten


def _check() -> None:
    if not settings().community_enabled:
        raise ApiError(503, "unavailable", "Die Community ist auf diesem Server ausgeschaltet.")


def norm(text: str | None) -> str:
    """Klein, ohne Akzente, Leerzeichen zusammengefasst („Bénni “ → „benni“)."""
    t = unicodedata.normalize("NFKD", text or "")
    t = "".join(ch for ch in t if not unicodedata.combining(ch))
    return " ".join(t.casefold().split())


# Laut-Schlüssel: gleich klingende Schreibweisen werden gleich („Benny“ = „Benni“, „Holly“ = „Holli“, „Maier“ = „Meyer“,
# „Juergen“ = „Jürgen“). Reihenfolge zählt (erst „ae“ → „a“, „ai“/„ey“ → „ei“, dann „ie“ → „i“); doppelte Buchstaben
# zählen einfach.
LAUT = (("ß", "ss"), ("ae", "a"), ("oe", "o"), ("ue", "u"), ("ay", "ei"), ("ey", "ei"), ("ai", "ei"), ("ph", "f"),
        ("ck", "k"), ("tz", "z"), ("th", "t"), ("dt", "t"), ("chr", "kr"), ("chl", "kl"), ("ie", "i"), ("y", "i"))
GENAU_HANDLE, GENAU_NAME, ANFANG, WORTANFANG, TEILWORT, LAUTGLEICH, TIPPFEHLER = 7, 6, 5, 4, 3, 2, 1


def laut(text: str) -> str:
    """Laut-Schlüssel eines schon normierten Textes (siehe norm)."""
    t = text
    for a, b in LAUT:
        t = t.replace(a, b)
    t = "".join("k" if ch == "c" and t[i + 1:i + 2] != "h" else ch for i, ch in enumerate(t))
    return "".join(ch for i, ch in enumerate(t) if i == 0 or ch != t[i - 1])


def abstand(a: str, b: str, grenze: int) -> int:
    """Tippfehler-Abstand (Einfügen, Löschen, Ersetzen, zwei Buchstaben vertauscht); über der Grenze → grenze + 1."""
    if abs(len(a) - len(b)) > grenze:
        return grenze + 1
    vor, akt = None, list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        neu = [i] + [0] * len(b)
        for j in range(1, len(b) + 1):
            neu[j] = min(akt[j] + 1, neu[j - 1] + 1, akt[j - 1] + (a[i - 1] != b[j - 1]))
            if vor and i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                neu[j] = min(neu[j], vor[j - 2] + 1)
        if min(neu) > grenze:
            return grenze + 1
        vor, akt = akt, neu
    return min(akt[-1], grenze + 1)


def passt(q: str, name: str, *handles: str | None) -> int:
    """Wie gut passt die Suche? 0 = gar nicht; sonst höher = besser: Benutzername genau (7) > Name genau (6) >
    Name/Benutzername beginnt damit (5) > ein Wort beginnt damit (4) > irgendwo enthalten (3, ab 3 Zeichen) >
    klingt gleich (2, ab 3 Zeichen) > Tippfehler (1: ein Fehler ab 4 Zeichen, zwei ab 7)."""
    q = norm(q.replace("@", ""))
    if not q:
        return 0
    hs = [h for h in (norm(h.replace("@", "")) for h in handles if h) if h]
    n = norm(name)
    woerter = n.split()
    if q in hs:
        return GENAU_HANDLE
    if q == n or q in woerter:
        return GENAU_NAME
    if (n and n.startswith(q)) or any(h.startswith(q) for h in hs):
        return ANFANG
    if any(w.startswith(q) for w in woerter):
        return WORTANFANG
    if len(q) < 3:
        return 0
    if q in n or any(q in h for h in hs):
        return TEILWORT
    teile = {t for h in hs for t in h.replace(".", " ").replace("_", " ").split()}
    ziele = [z for z in dict.fromkeys([*woerter, n, *hs, *teile]) if z]
    kq = laut(q)
    for z in ziele:
        kz = laut(z)
        if kz == kq or kz.startswith(kq):
            return LAUTGLEICH
    if len(q) < 4:
        return 0
    grenze = 2 if len(q) >= 7 else 1
    for z in ziele:
        kz = laut(z)
        paare = [(q, z), (kq, kz)] + ([(q, z[:len(q)]), (kq, kz[:len(kq)])] if len(q) >= 5 else [])  # beim Tippen
        for a, b in paare:
            if len(b) >= 3 and abstand(a, b, grenze) <= grenze:
                return TIPPFEHLER
    return 0


def vorname(name: str | None) -> str:
    teile = (name or "").split()
    return teile[0][:40] if teile else ""


def auffindbar(c, uid: str) -> bool:
    row = c.execute("SELECT auffindbar FROM users WHERE id = %s", (uid,)).fetchone()
    return bool(row and row["auffindbar"])


def _no_store(payload) -> JSONResponse:
    return JSONResponse(payload, headers={"Cache-Control": "no-store"})


class SucheIn(BaseModel):
    q: str = Field(max_length=100)


class AuffindbarIn(BaseModel):
    an: bool


class NameIn(BaseModel):
    name: str = Field(max_length=40)


@router.post("/konto/freunde/suche")
def suche(body: SucheIn, request: Request):
    """POST statt GET: der gesuchte Name landet so nicht in Server-Protokollen (URL)."""
    check_csrf(request)
    user = require_user(request)
    _check()
    q = norm(body.q.replace("@", ""))  # ein eingetipptes @ zählt nicht
    if len(q) < MIN_LEN:
        raise ApiError(400, "zu_kurz", f"Bitte mindestens {MIN_LEN} Zeichen eingeben.")
    me = user["id"]
    with db.conn() as c:  # Zählung bleibt gespeichert, Fehler erst nach dem Commit
        erlaubt = rate_ok(c, f"freunde-suche:{me}", SUCHE_LIMIT, SUCHE_FENSTER_S)
    if not erlaubt:
        raise ApiError(429, "rate_limited", "Zu viele Suchen. Bitte in ein paar Minuten erneut versuchen.")
    kandidaten: list[tuple[int, str, dict]] = []
    with db.conn() as c:
        for r in c.execute("""SELECT s.owner_id, s.body, u.benutzername FROM shared s JOIN users u ON u.id = s.owner_id
                              WHERE s.coll = 'profiles' AND u.auffindbar AND s.owner_id <> %s LIMIT %s""",
                           (me, MAX_DOCS)).fetchall():
            try:
                p = crypto.decrypt_json(r["body"], community._aad("profiles", r["owner_id"])) or {}
            except ValueError:
                continue
            name = str(p.get("display_name") or "").strip()[:40]
            handle = r["benutzername"] or str(p.get("handle") or "")[:24] or None
            wert = passt(q, name, handle, p.get("handle") if isinstance(p.get("handle"), str) else None) if name else 0
            if wert:
                kandidaten.append((wert, name, {"id": r["owner_id"], "name": name, "handle": handle,
                                                "avatar_v": p.get("avatar_v"), "mitglied": True}))
        for r in c.execute("""SELECT id, name, benutzername FROM users u WHERE auffindbar AND id <> %s
                              AND (name IS NOT NULL OR benutzername IS NOT NULL)
                              AND NOT EXISTS (SELECT 1 FROM shared s WHERE s.coll = 'profiles' AND s.owner_id = u.id)
                              LIMIT %s""", (me, MAX_DOCS)).fetchall():
            name = vorname(r["name"])
            if norm(name) in OHNE_NAMEN:
                continue  # Testkonten ohne eigenen Namen nicht auflisten
            wert = passt(q, name, r["benutzername"])
            if wert and not name and wert < GENAU_HANDLE:
                continue  # Konten ohne Namen („mitglied7“) nur bei genauem Benutzernamen
            if wert:
                kandidaten.append((wert, name or r["benutzername"], {"id": r["id"], "name": name or r["benutzername"],
                                                                     "handle": r["benutzername"], "avatar_v": None,
                                                                     "mitglied": False}))
        kandidaten.sort(key=lambda k: (-k[0], norm(k[1]), k[2]["id"]))
        g = _Graph(c)
        meine_freunde, meine_blockierten = g.of(me)
        treffer = []
        for _, _, t in kandidaten:
            uid = t["id"]
            if uid in meine_blockierten or me in g.of(uid)[1]:
                continue
            ich, sie = uid in meine_freunde, me in g.of(uid)[0]
            t["status"] = "freund" if ich and sie else "angefragt" if ich else "anfrage" if sie else "neu"
            treffer.append(t)
            if len(treffer) >= MAX_TREFFER:
                break
    return _no_store({"treffer": treffer})


@router.get("/konto/freunde/anfragen")
def anfragen(request: Request):
    """Offene Freundschaftsanfragen an mich (für Personen, die der Community noch nicht beigetreten sind)."""
    user = require_user(request)
    _check()
    me = user["id"]
    namen: list[str] = []
    with db.conn() as c:
        meine_freunde, meine_blockierten = _social(c, me)
        for r in c.execute("SELECT owner_id, body FROM shared WHERE coll = 'social' AND owner_id <> %s LIMIT %s",
                           (me, MAX_DOCS)).fetchall():
            if r["owner_id"] in meine_freunde or r["owner_id"] in meine_blockierten:
                continue
            try:
                d = crypto.decrypt_json(r["body"], community._aad("social", r["owner_id"])) or {}
            except ValueError:
                continue
            if me not in (d.get("friends") or []) or me in (d.get("blocked") or []):
                continue
            try:
                p = community._read(c, "profiles", r["owner_id"])
            except ValueError:
                p = None
            if p:  # nur Anfragen von Mitgliedern (nur sie haben einen Anzeigenamen)
                namen.append(str(p.get("display_name") or "")[:40])
    return _no_store({"anzahl": len(namen), "namen": sorted(namen, key=norm)[:3]})


MAX_VORSCHLAEGE = 30  # die App blendet Ausgeblendete aus und zeigt höchstens 10
VORSCHLAG_LIMIT = 60
GEWICHT = {"freunde": 3, "gruppe": 2, "challenge": 1}


def _alle(c, coll: str) -> dict[str, dict]:
    """Alle Community-Dokumente eines Bereichs (entschlüsselt, höchstens MAX_DOCS)."""
    out: dict[str, dict] = {}
    for r in c.execute("SELECT owner_id, body FROM shared WHERE coll = %s LIMIT %s", (coll, MAX_DOCS)).fetchall():
        try:
            d = crypto.decrypt_json(r["body"], community._aad(coll, r["owner_id"]))
        except ValueError:
            continue
        if isinstance(d, dict):
            out[r["owner_id"]] = d
    return out


def _ids(d: dict | None, key: str) -> set[str]:
    return {x for x in ((d or {}).get(key) or []) if isinstance(x, str)}


@router.get("/konto/freunde/vorschlaege")
def vorschlaege(request: Request):
    """„Vielleicht kennst du“: Freunde meiner Freunde (mit Zahl gemeinsamer Freunde), Leute aus gemeinsamen Gruppenchats
    und Challenges; gibt es davon niemanden, neue Mitglieder. Nur auffindbare Community-Mitglieder; nie die eigene Person,
    nie Blockierte (in beide Richtungen) und niemand, mit dem schon eine Freundschaft oder Anfrage besteht (eingehende
    Anfragen stehen schon unter „Anfragen“). Gemeinsame Freunde sind immer auch meine Freunde – deshalb dürfen bis zu zwei
    davon namentlich genannt werden. Ausblenden merkt sich die App."""
    user = require_user(request)
    _check()
    me = user["id"]
    with db.conn() as c:
        erlaubt = rate_ok(c, f"freunde-vorschlaege:{me}", VORSCHLAG_LIMIT, SUCHE_FENSTER_S)
    if not erlaubt:
        raise ApiError(429, "rate_limited", "Zu viele Abrufe. Bitte in ein paar Minuten erneut versuchen.")
    with db.conn() as c:
        social = _alle(c, "social")
        fr = lambda u: _ids(social.get(u), "friends")  # noqa: E731
        bl = lambda u: _ids(social.get(u), "blocked")  # noqa: E731
        meine = fr(me)
        freunde = {f for f in meine if me in fr(f)}
        kand: dict[str, dict] = {}

        def merken(uid: str, grund: str, via: str | None = None) -> None:
            k = kand.setdefault(uid, {"gruende": set(), "via": []})
            k["gruende"].add(grund)
            if via:
                k["via"].append(via)

        for f in freunde:
            for x in fr(f):
                if f in fr(x):  # nur gegenseitige Freundschaften zählen
                    merken(x, "freunde", f)
        for r in c.execute("""SELECT DISTINCT m2.user_id FROM chat_mitglieder m1
                              JOIN chats ch ON ch.id = m1.chat_id AND ch.art = 'gruppe'
                              JOIN chat_mitglieder m2 ON m2.chat_id = m1.chat_id
                              WHERE m1.user_id = %s AND m2.user_id <> %s""", (me, me)).fetchall():
            merken(r["user_id"], "gruppe")
        chparts = _alle(c, "chparts")
        meine_ch = set(((chparts.get(me) or {}).get("joined") or {}).keys())
        if meine_ch:
            for u, d in chparts.items():
                if u != me and meine_ch & set((d.get("joined") or {}).keys()):
                    merken(u, "challenge")

        def erlaubt_fuer(uid: str) -> bool:
            return uid != me and uid not in meine and me not in fr(uid) and uid not in bl(me) and me not in bl(uid)

        kand = {u: k for u, k in kand.items() if erlaubt_fuer(u)}
        neu = not kand
        if neu:  # noch nichts Persönliches: die neuesten Mitglieder
            for r in c.execute("""SELECT s.owner_id FROM shared s JOIN users u ON u.id = s.owner_id
                                  WHERE s.coll = 'profiles' AND u.auffindbar AND s.owner_id <> %s
                                  ORDER BY u.created_at DESC LIMIT %s""", (me, MAX_VORSCHLAEGE * 2)).fetchall():
                if erlaubt_fuer(r["owner_id"]):
                    kand[r["owner_id"]] = {"gruende": {"neu"}, "via": []}
        konten = {r["id"]: r for r in c.execute("SELECT id, auffindbar, benutzername FROM users WHERE id = ANY(%s)",
                                                 (list(kand),)).fetchall()} if kand else {}
        namen_von = lambda u: str((community._read(c, "profiles", u) or {}).get("display_name") or "")[:40]  # noqa: E731
        liste = []
        for uid, k in kand.items():
            konto = konten.get(uid)
            if not konto or not konto["auffindbar"]:
                continue
            try:
                p = community._read(c, "profiles", uid)
            except ValueError:
                p = None
            name = str((p or {}).get("display_name") or "").strip()[:40] if isinstance(p, dict) else ""
            if not name:
                continue  # nur Mitglieder mit Anzeigenamen
            gemeinsam = len(set(k["via"]))
            punkte = sum(GEWICHT.get(g, 0) for g in k["gruende"]) + 3 * max(0, gemeinsam - 1)
            grund = "freunde" if "freunde" in k["gruende"] else "gruppe" if "gruppe" in k["gruende"] else \
                "challenge" if "challenge" in k["gruende"] else "neu"
            eintrag = {"id": uid, "name": name, "handle": konto["benutzername"] or str(p.get("handle") or "")[:24] or None,
                       "avatar_v": p.get("avatar_v"), "mitglied": True, "status": "neu", "grund": grund}
            if gemeinsam:
                eintrag["gemeinsam"] = gemeinsam
                via_namen = []
                for f in sorted(set(k["via"]))[:2]:
                    try:
                        via_namen.append(namen_von(f))
                    except ValueError:
                        continue
                eintrag["gemeinsam_namen"] = [n for n in via_namen if n]
            liste.append((punkte, norm(name), eintrag))
        if not neu:
            liste.sort(key=lambda x: (-x[0], x[1], x[2]["id"]))
    return _no_store({"vorschlaege": [e for _, _, e in liste[:MAX_VORSCHLAEGE]]})


@router.post("/konto/freunde/auffindbar")
def auffindbar_setzen(body: AuffindbarIn, request: Request):
    check_csrf(request)
    user = require_user(request)
    with db.conn() as c:
        c.execute("UPDATE users SET auffindbar = %s WHERE id = %s", (body.an, user["id"]))
    return _no_store({"ok": True, "auffindbar": body.an})


def _profil_nachziehen(c, uid: str, neu: str) -> None:
    """Community-Profil (falls vorhanden) zeigt denselben @Namen wie das Konto."""
    try:
        p = community._read(c, "profiles", uid)
    except ValueError:
        return
    if isinstance(p, dict) and p.get("handle") != neu:
        p["handle"] = neu
        c.execute("UPDATE shared SET body = %s, updated_at = now() WHERE coll = 'profiles' AND owner_id = %s",
                  (crypto.encrypt_json(p, community._aad("profiles", uid)), uid))


# ------------------------------------------------------------------ Automatisches Community-Profil
# Wer ein Konto hat, ist in der Community: Das Profil (Anzeigename = Vorname bzw. Benutzername, Handle = Benutzername)
# legt die App beim Anmelden bzw. beim nächsten Start still an. Wer die Community verlassen hat, bekommt eine Markierung
# im nicht geteilten Bereich `verlassen` der Tabelle shared (für niemanden über die Community-API lesbar) und wird nicht
# wieder eingetragen, bis die Person selbst „Wieder beitreten“ wählt.
VERLASSEN = "verlassen"


class ProfilIn(BaseModel):
    aktion: str = Field(pattern="^(auto|beitreten|verlassen)$")


def _verlassen(c, uid: str) -> bool:
    return bool(c.execute("SELECT 1 FROM shared WHERE coll = %s AND owner_id = %s", (VERLASSEN, uid)).fetchone())


def _anzeigename(name: str | None, handle: str) -> str:
    """Vorname aus dem Konto (nie Nachname oder E-Mail); fehlt er oder ist er unzulässig: der Benutzername."""
    v = vorname(name)
    if len(v) < 2:
        return handle
    try:
        wortfilter.pruefen(v)
    except ApiError:
        return handle
    return v


def _profil_schreiben(c, uid: str, p: dict) -> None:
    c.execute("""INSERT INTO shared(coll, owner_id, body, updated_at) VALUES ('profiles', %s, %s, now())
                 ON CONFLICT (coll, owner_id) DO UPDATE SET body = excluded.body, updated_at = now()""",
              (uid, crypto.encrypt_json(p, community._aad("profiles", uid))))


def profil_angleichen(c, uid: str, doc: dict) -> dict:
    """Beim Speichern des eigenen Profils: Der @Name ist immer der Konto-Benutzername (ändern nur über /konto/benutzername)."""
    row = c.execute("SELECT benutzername FROM users WHERE id = %s", (uid,)).fetchone()
    if row and row["benutzername"] and isinstance(doc, dict):
        doc["handle"] = row["benutzername"]
    return doc


def handles_angleichen(c) -> int:
    """Bestehende Profile mit abweichendem (oder doppeltem) @Namen auf den eindeutigen Konto-Benutzernamen setzen."""
    rows = c.execute("""SELECT s.owner_id, s.body, u.benutzername FROM shared s JOIN users u ON u.id = s.owner_id
                        WHERE s.coll = 'profiles' AND u.benutzername IS NOT NULL""").fetchall()
    n = 0
    for r in rows:
        try:
            p = crypto.decrypt_json(r["body"], community._aad("profiles", r["owner_id"]))
        except ValueError:
            continue
        if isinstance(p, dict) and p.get("handle") != r["benutzername"]:
            p["handle"] = r["benutzername"]
            _profil_schreiben(c, r["owner_id"], p)
            n += 1
    return n


@router.post("/konto/freunde/profil")
def community_profil(body: ProfilIn, request: Request):
    """auto: Profil anlegen bzw. angleichen (idempotent, nie doppelt; nicht nach „verlassen“).
    beitreten: ausdrücklich wieder beitreten. verlassen: Profil löschen und merken, dass nichts automatisch zurückkommt."""
    check_csrf(request)
    user = require_user(request)
    uid = user["id"]
    with db.conn() as c:
        if not rate_ok(c, f"freunde-profil:{uid}", 30, SUCHE_FENSTER_S):
            raise ApiError(429, "rate_limited", "Zu viele Versuche. Bitte in ein paar Minuten erneut versuchen.")
        if body.aktion == "verlassen":
            c.execute("""INSERT INTO shared(coll, owner_id, body, updated_at) VALUES (%s, %s, %s, now())
                         ON CONFLICT (coll, owner_id) DO UPDATE SET body = excluded.body, updated_at = now()""",
                      (VERLASSEN, uid, crypto.encrypt_json({"verlassen": True}, community._aad(VERLASSEN, uid))))
            c.execute("DELETE FROM shared WHERE coll = 'profiles' AND owner_id = %s", (uid,))
            return _no_store({"profil": None, "verlassen": True})
        if body.aktion == "auto" and _verlassen(c, uid):
            return _no_store({"profil": None, "verlassen": True})
        if body.aktion == "beitreten":
            c.execute("DELETE FROM shared WHERE coll = %s AND owner_id = %s", (VERLASSEN, uid))
        row = c.execute("SELECT name, benutzername FROM users WHERE id = %s", (uid,)).fetchone()
        handle = row["benutzername"] or benutzername.vergeben(c, uid, row["name"])
        if not handle:
            raise ApiError(503, "benutzername_fehlt", "Dein Benutzername ist noch nicht vergeben. Bitte gleich noch einmal versuchen.")
        try:
            p = community._read(c, "profiles", uid)
        except ValueError:
            p = None
        neu = not isinstance(p, dict) or not p.get("display_name")
        if neu:
            p = {**(p if isinstance(p, dict) else {}), "uid": uid, "display_name": _anzeigename(row["name"], handle),
                 "handle": handle, "auto": True, "updated_at": dt.datetime.now(dt.UTC).isoformat()}
            _profil_schreiben(c, uid, p)
        elif p.get("handle") != handle:
            p["handle"] = handle
            _profil_schreiben(c, uid, p)
    return _no_store({"profil": {k: p.get(k) for k in ("display_name", "handle", "avatar_v") if p.get(k) is not None},
                      "neu": neu, "verlassen": False})


SPITZNAME_MAX = 30


class SpitznameIn(BaseModel):
    name: str = Field(max_length=200)


@router.post("/konto/freunde/spitzname/pruefen")
def spitzname_pruefen(body: SpitznameIn, request: Request):
    """Spitzname für einen Freund prüfen (Länge, Wortfilter). Gespeichert wird er NICHT hier und nie in einem geteilten
    Dokument, sondern nur in den privaten Nutzerdaten der App (meta/spitznamen) – nur die Person selbst sieht ihn."""
    check_csrf(request)
    user = require_user(request)
    name = " ".join(body.name.split())
    if not name:
        return _no_store({"ok": True, "name": ""})
    if len(name) > SPITZNAME_MAX:
        return _no_store({"ok": False, "fehler": f"Höchstens {SPITZNAME_MAX} Zeichen."})
    with db.conn() as c:
        if not rate_ok(c, f"spitzname:{user['id']}", 60, SUCHE_FENSTER_S):
            raise ApiError(429, "rate_limited", "Zu viele Versuche. Bitte kurz warten.")
    try:
        wortfilter.pruefen(name)
    except ApiError as e:
        return _no_store({"ok": False, "fehler": e.message})
    return _no_store({"ok": True, "name": name})


def _schon_vergeben(c, neu: str, uid: str) -> bool:
    """Gehört der Name schon einem anderen Konto – oder einem Namens-Code (JONAS …), der nicht der eigene ist?"""
    from .codes import PROVIDER, code_hash
    eigener_code = c.execute("SELECT 1 FROM identities WHERE provider = %s AND subject = %s AND user_id = %s",
                             (PROVIDER, code_hash(neu), uid)).fetchone()
    return not benutzername.frei(c, neu, uid) or (benutzername._namens_code(c, neu) and not eigener_code)


def _vorschlag(c, neu: str, uid: str) -> str | None:
    """Freie Alternative zu einem vergebenen Namen: name2, name3 … (höchstens 20 Zeichen)."""
    basis = neu[:17].rstrip(".")
    for n in range(2, 100):
        k = f"{basis}{n}"
        if benutzername.gueltig(k) and not _schon_vergeben(c, k, uid):
            return k
    return None


class PruefenIn(BaseModel):
    name: str = Field(max_length=60)


@router.post("/konto/benutzername/pruefen")
def benutzername_pruefen(body: PruefenIn, request: Request):
    """Beim Tippen: Ist der Benutzername gültig und frei? Mit verständlichem Grund und einem freien Vorschlag."""
    check_csrf(request)
    user = require_user(request)
    neu = benutzername.normalize(body.name.replace("@", ""))
    fehler = benutzername.fehler(neu)
    if fehler:
        return _no_store({"name": neu, "gueltig": False, "frei": False, "fehler": fehler, "vorschlag": None})
    with db.conn() as c:
        erlaubt = rate_ok(c, f"benutzername-pruefen:{user['id']}", 120, SUCHE_FENSTER_S)
    if not erlaubt:
        raise ApiError(429, "rate_limited", "Zu viele Prüfungen. Bitte kurz warten.")
    try:
        wortfilter.pruefen(neu)
    except ApiError as e:
        return _no_store({"name": neu, "gueltig": False, "frei": False, "fehler": e.message, "vorschlag": None})
    with db.conn() as c:
        eigener = bool(c.execute("SELECT 1 FROM users WHERE id = %s AND benutzername = %s", (user["id"], neu)).fetchone())
        vergeben = not eigener and _schon_vergeben(c, neu, user["id"])
        vorschlag = _vorschlag(c, neu, user["id"]) if vergeben else None
    return _no_store({"name": neu, "gueltig": True, "frei": not vergeben, "eigener": eigener,
                      "fehler": "Schon vergeben." if vergeben else None, "vorschlag": vorschlag})


@router.post("/konto/benutzername")
def benutzername_aendern(body: NameIn, request: Request):
    """Eigenen Benutzernamen ändern: eindeutig (auch ohne Rücksicht auf Groß/Klein), 3–20 Zeichen a–z, 0–9, Punkt,
    Unterstrich; ein eingetipptes @ zählt nicht (höchstens 10× am Tag). Das Community-Profil zieht mit."""
    check_csrf(request)
    user = require_user(request)
    neu = benutzername.normalize(body.name.replace("@", ""))
    fehler = benutzername.fehler(neu)
    if fehler:
        raise ApiError(400, "benutzername_ungueltig", f"Benutzername: {fehler}")
    wortfilter.pruefen(neu)
    with db.conn() as c:
        erlaubt = rate_ok(c, f"benutzername:{user['id']}", 10, 86400)
    if not erlaubt:
        raise ApiError(429, "rate_limited", "Heute schon oft geändert. Bitte morgen erneut versuchen.")
    err: ApiError | None = None
    with db.conn() as c:
        if c.execute("SELECT 1 FROM users WHERE id = %s AND benutzername = %s", (user["id"], neu)).fetchone():
            _profil_nachziehen(c, user["id"], neu)
            return _no_store({"ok": True, "benutzername": neu})
        if _schon_vergeben(c, neu, user["id"]):
            err = ApiError(409, "benutzername_vergeben", "Dieser Benutzername ist schon vergeben.")
        else:
            try:
                with c.transaction():
                    c.execute("UPDATE users SET benutzername = %s WHERE id = %s", (neu, user["id"]))
            except errors.UniqueViolation:
                err = ApiError(409, "benutzername_vergeben", "Dieser Benutzername ist schon vergeben.")
            else:
                _profil_nachziehen(c, user["id"], neu)
        vorschlag = _vorschlag(c, neu, user["id"]) if err else None
    if err:
        if vorschlag:
            err.message = f"{err.message} Frei wäre zum Beispiel „{vorschlag}“."
        raise err
    return _no_store({"ok": True, "benutzername": neu})
