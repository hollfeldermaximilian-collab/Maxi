"""STRIVON Premium: Gutscheincodes, Berechtigungen und Bezahlung über Stripe (ohne SDK, nur HTTPS).

Kostenlos: Konto und alles rund ums Training. Premium: Ernährung (Essen, Rezepte, Essensplan) und Freunde/Community.

Beta: Der Verkauf ist aus (STRIVON_VERKAUF=aus, Standard). Zugang gibt es dann nur über Codes, die nur der Betreiber
hat. Jeder Code wirkt genau einmal. Gespeichert wird nur sha256(normalisierter Code) – nie der Klartext.
Normalisierung: Großbuchstaben, alles außer A–Z und 0–9 entfernt (STRV-35TR-MUF2 → STRV35TRMUF2, niklas → NIKLAS).

Stripe (erst nach `strivon bezahlung` und `strivon verkauf an`): Checkout (Abo Monat/Jahr, Lifetime als Einmalzahlung),
Webhook mit HMAC-Prüfung der Stripe-Signatur, Kundenportal zum Kündigen (§ 312k BGB).

iOS-App: Käufe über Apple (StoreKit 2, appstore.py) sind eine eigene Quelle ('apple') und unabhängig vom Beta-Schalter
`verkauf` – gekündigt/verwaltet wird ein Apple-Abo nur in den iPhone-Einstellungen, nie vom Server.
"""
from __future__ import annotations

import calendar
import datetime as dt
import hashlib
import hmac
import json
import logging
import re
import secrets
import time
from pathlib import Path
from typing import Any

import requests
from fastapi import APIRouter, Request
from starlette.concurrency import run_in_threadpool

from . import appstore, data, db
from .config import settings
from .data import json_body
from .security import ApiError, check_csrf, client_ip, origin_of, rate_ok, require_user

log = logging.getLogger("strivon.billing")
router = APIRouter()

PREISE = {"monat": 9.99, "jahr": 84.0, "lifetime": 199.99}  # Euro, inkl. MwSt.
PREMIUM_COLLS = data.PREMIUM_COLLS  # Schreiben nur mit Premium; Lesen/Export/Löschen immer
ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"  # ohne 0/O und 1/I/L – beim Abschreiben eindeutig
SEED_FILE = Path(__file__).with_name("seed_codes.json")
STRIPE_API = "https://api.stripe.com/v1"
TOLERANZ_S = 300  # Stripe-Signatur: höchstens 5 min alt
TIMEOUT_S = 20
MAX_WEBHOOK_BYTES = 512 * 1024
AKTIV = ("active", "trialing", "past_due")
EREIGNISSE = ("checkout.session.completed", "checkout.session.async_payment_succeeded", "customer.subscription.updated",
              "customer.subscription.deleted", "invoice.paid")
NICHT_VERFUEGBAR = ("Kaufen ist in der Beta noch nicht verfügbar – es wurde nichts abgebucht. "
                    "Du kannst Premium mit einem Code freischalten.")


# ------------------------------------------------------------------ Codes
def normalize(code: str) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(code or "").upper())


def code_hash(code: str) -> str:
    return hashlib.sha256(normalize(code).encode()).hexdigest()


def new_code() -> str:
    raw = "".join(secrets.choice(ALPHABET) for _ in range(8))
    return f"STRV-{raw[:4]}-{raw[4:]}"


def create_codes(c, kind: str, count: int, note: str | None = None) -> list[str]:
    """Neue Einmal-Codes; der Klartext wird nur zurückgegeben (einmal anzeigen), gespeichert ist nur der Hash."""
    if kind not in ("monat", "lifetime") or not 1 <= count <= 500:
        raise ValueError("art/anzahl")
    out: list[str] = []
    while len(out) < count:
        code = new_code()
        row = c.execute("""INSERT INTO codes(hash, prefix, kind, max_uses, note) VALUES (%s, %s, %s, 1, %s)
                           ON CONFLICT (hash) DO NOTHING RETURNING hash""", (code_hash(code), code[:9], kind, note)).fetchone()
        if row:
            out.append(code)
    return out


def load_seed(c, path: Path = SEED_FILE) -> int:
    """Start-Codes (nur Hashes) aus seed_codes.json: fehlende ergänzen, Nutzungen nie zurücksetzen. Rückgabe: neu angelegt."""
    if not path.exists():
        return 0
    try:
        entries = json.loads(path.read_text(encoding="utf-8")).get("codes") or []
    except (OSError, ValueError, AttributeError):
        log.warning("seed_codes.json ist nicht lesbar – keine Start-Codes geladen")
        return 0
    neu = 0
    for e in entries:
        if not isinstance(e, dict):
            continue
        h, kind = str(e.get("hash", "")).lower(), e.get("art")
        if not re.fullmatch(r"[0-9a-f]{64}", h) or kind not in ("monat", "lifetime"):
            continue
        try:
            max_uses = max(1, int(e.get("max", 1)))
        except (TypeError, ValueError):
            max_uses = 1
        row = c.execute("""INSERT INTO codes(hash, kind, max_uses, note) VALUES (%s, %s, %s, %s)
                           ON CONFLICT (hash) DO NOTHING RETURNING hash""",
                        (h, kind, max_uses, str(e.get("notiz") or "")[:200] or None)).fetchone()
        neu += bool(row)
    return neu


def startup() -> None:
    try:
        with db.conn() as c:
            n = load_seed(c)
    except Exception:  # noqa: BLE001 – der Dienst startet trotzdem; Codes lassen sich per CLI anlegen
        log.exception("Start-Codes konnten nicht geladen werden")
        return
    if n:
        log.info("%d Start-Code(s) übernommen", n)


def find_code(c, text: str, lock: bool = False) -> dict | None:
    """Code per Klartext, Hash oder Anzeige-Präfix (STRV-XXXX bzw. die ersten Zeichen des Hashes) finden."""
    norm = normalize(text)
    cands = [norm] + ([f"STRV{norm}"] if len(norm) == 8 and not norm.startswith("STRV") else [])
    q = "SELECT hash, prefix, kind, max_uses, uses, expires_at, disabled, note, created_at FROM codes WHERE hash = %s"
    for n in cands:
        row = c.execute(q + (" FOR UPDATE" if lock else ""), (hashlib.sha256(n.encode()).hexdigest(),)).fetchone()
        if row:
            return row
    return None


# ------------------------------------------------------------------ Berechtigungen
def _now() -> dt.datetime:
    return dt.datetime.now(dt.UTC)


def _iso(t: dt.datetime | None) -> str | None:
    return t.astimezone(dt.UTC).isoformat().replace("+00:00", "Z") if t else None


def plus_month(t: dt.datetime) -> dt.datetime:
    y, m = divmod(t.month, 12)
    year, month = t.year + y, m + 1
    return t.replace(year=year, month=month, day=min(t.day, calendar.monthrange(year, month)[1]))


def _rows(c, user_id: str) -> list[dict]:
    return c.execute("""SELECT source, plan, until, status, kuendigt, stripe_customer, stripe_subscription, updated_at
                        FROM entitlements WHERE user_id = %s""", (user_id,)).fetchall()


def _active(r: dict, now: dt.datetime) -> bool:
    return r["until"] is None or r["until"] > now


def state(c, user_id: str) -> dict:
    """{premium, plan, bis, quelle, …}: Lifetime schlägt alles, sonst das späteste Ende."""
    now = _now()
    rs = _rows(c, user_id)
    act = [r for r in rs if _active(r, now)]
    best = next((r for r in act if r["until"] is None), None) or (max(act, key=lambda r: r["until"]) if act else None)
    st = next((r for r in rs if r["source"] == "stripe"), None)
    renewing = bool(st and st["plan"] in ("monat", "jahr") and st["stripe_subscription"] and st["status"] in AKTIV
                    and not st["kuendigt"] and _active(st, now))
    return {
        "premium": best is not None,
        "plan": best["plan"] if best else None,
        "lifetime": bool(best and best["until"] is None),
        "bis": _iso(best["until"]) if best else None,
        "quelle": best["source"] if best else None,
        "abo_laeuft": renewing,  # verlängert sich automatisch (Stripe)
        "kuendigt_zum": _iso(st["until"]) if st and st["kuendigt"] and st["until"] and _active(st, now) else None,
        "verwaltbar": bool(st and st["stripe_customer"]),
        "apple": _apple(c, user_id, rs, now),
    }


def _apple(c, user_id: str, rs: list[dict], now: dt.datetime) -> dict:
    """Für die iOS-App: Käufe über Apple möglich?, Produkt-IDs, appAccountToken (uuid5 je Konto) und Stand des Apple-Abos."""
    ap = next((r for r in rs if r["source"] == "apple" and _active(r, now)), None)
    return {**appstore.info(c, user_id), "premium": ap is not None,
            "laeuft": bool(ap and ap["plan"] in ("monat", "jahr") and not ap["kuendigt"]),
            "kuendigt_zum": _iso(ap["until"]) if ap and ap["kuendigt"] and ap["until"] else None}


def is_premium(c, user_id: str) -> bool:
    now = _now()
    return any(_active(r, now) for r in _rows(c, user_id))


def require_premium(c, user_id: str) -> None:
    if not is_premium(c, user_id):
        raise ApiError(402, "premium_noetig", "Dafür brauchst du STRIVON Premium. Deine bisherigen Einträge bleiben "
                                              "sichtbar und exportierbar.")


def grant(c, user_id: str, kind: str, source: str = "code") -> None:
    """Monat: ab dem spätesten laufenden Ende (sonst ab jetzt) um einen Kalendermonat verlängern. Lifetime: unbegrenzt."""
    if kind == "lifetime":
        plan, until = "code-lifetime", None
    else:
        now = _now()
        ends = [r["until"] for r in _rows(c, user_id) if r["until"] and r["until"] > now]
        plan, until = "code-monat", plus_month(max([now, *ends]))
    c.execute("""INSERT INTO entitlements(user_id, source, plan, until, updated_at) VALUES (%s, %s, %s, %s, now())
                 ON CONFLICT (user_id, source) DO UPDATE SET plan = excluded.plan, until = excluded.until, updated_at = now()""",
              (user_id, source, plan, until))


def revoke(c, user_id: str, sources: tuple[str, ...] = ("code", "betreiber")) -> int:
    return c.execute("DELETE FROM entitlements WHERE user_id = %s AND source = ANY(%s)", (user_id, list(sources))).rowcount


def redeem(c, user_id: str, text: str) -> dict:
    """Einmal-Code einlösen (Zeile gesperrt, Zähler nur bei uses < max_uses erhöht – gleichzeitige Versuche: einer gewinnt)."""
    norm = normalize(text)
    if not 4 <= len(norm) <= 64:
        raise ApiError(400, "code_ungueltig", "Dieser Code ist ungültig. Bitte prüfe die Schreibweise.")
    row = find_code(c, norm, lock=True)
    if not row or row["disabled"]:
        raise ApiError(400, "code_ungueltig", "Dieser Code ist ungültig. Bitte prüfe die Schreibweise.")
    if row["expires_at"] and row["expires_at"] <= _now():
        raise ApiError(410, "code_abgelaufen", "Dieser Code ist abgelaufen.")
    if row["uses"] >= row["max_uses"]:
        raise ApiError(409, "code_verbraucht", "Dieser Code wurde bereits eingelöst. Jeder Code funktioniert nur einmal.")
    st = state(c, user_id)
    if st["lifetime"]:
        raise ApiError(409, "schon_lifetime", "Du hast bereits Premium Lifetime – der Code bleibt unverbraucht.")
    if row["kind"] == "monat" and st["abo_laeuft"]:
        raise ApiError(409, "abo_laeuft", "Du hast ein laufendes Abo. Kündige es unter „Abo verwalten“ – danach kannst "
                                          "du den Code einlösen; bis dahin bleibt er unverbraucht.")
    if not c.execute("UPDATE codes SET uses = uses + 1 WHERE hash = %s AND uses < max_uses AND NOT disabled RETURNING uses",
                     (row["hash"],)).fetchone():
        raise ApiError(409, "code_verbraucht", "Dieser Code wurde bereits eingelöst. Jeder Code funktioniert nur einmal.")
    c.execute("INSERT INTO code_uses(hash, user_id) VALUES (%s, %s)", (row["hash"], user_id))
    grant(c, user_id, row["kind"], "code")
    hinweis = None
    if row["kind"] == "lifetime" and st["abo_laeuft"]:
        hinweis = ("Dein Stripe-Abo wird zum Ende des bezahlten Zeitraums gekündigt." if cancel_renewal(c, user_id)
                   else "Bitte kündige dein laufendes Abo unter „Abo verwalten“ – Lifetime gilt ab jetzt.")
    return {"art": row["kind"], "hinweis": hinweis}


def export(c, user_id: str) -> dict:
    rs = _rows(c, user_id)
    uses = c.execute("SELECT used_at FROM code_uses WHERE user_id = %s ORDER BY used_at", (user_id,)).fetchall()
    return {"berechtigungen": [{"quelle": r["source"], "plan": r["plan"], "bis": _iso(r["until"]), "status": r["status"],
                                "kuendigt": r["kuendigt"], "stripe_kunde": r["stripe_customer"],
                                "stripe_abo": r["stripe_subscription"], "geaendert": _iso(r["updated_at"])} for r in rs],
            "eingeloeste_codes": [_iso(u["used_at"]) for u in uses],
            "apple_kaeufe": appstore.export(c, user_id)}


def forget(c, user_id: str) -> None:
    """Vor dem Löschen eines Kontos: laufendes Stripe-Abo sofort beenden (best effort), Berechtigungen entfernen."""
    st = next((r for r in _rows(c, user_id) if r["source"] == "stripe"), None)
    if st and st["stripe_subscription"] and st["plan"] in ("monat", "jahr") and st["status"] in AKTIV and settings().stripe_secret_key:
        try:
            stripe("DELETE", f"/subscriptions/{st['stripe_subscription']}")
        except ApiError:
            log.warning("Konto gelöscht, Stripe-Abo konnte nicht beendet werden (bitte im Stripe-Dashboard prüfen)")
    c.execute("DELETE FROM entitlements WHERE user_id = %s", (user_id,))


# ------------------------------------------------------------------ Stripe (HTTP in Tests ersetzbar)
def http(method: str, url: str, *, data: dict | None = None, headers: dict | None = None) -> tuple[int, Any]:
    r = requests.request(method, url, data=data, timeout=TIMEOUT_S,
                         headers={"Accept": "application/json", "User-Agent": "STRIVON", **(headers or {})})
    try:
        body = r.json()
    except ValueError:
        body = None
    return r.status_code, body


def stripe(method: str, path: str, data: dict | None = None) -> dict:
    key = settings().stripe_secret_key
    if not key:
        raise ApiError(503, "verkauf_aus", NICHT_VERFUEGBAR)
    try:
        status, body = http(method, f"{STRIPE_API}{path}", data=data, headers={"Authorization": f"Bearer {key}"})
    except requests.RequestException as e:
        log.warning("Stripe nicht erreichbar: %s", type(e).__name__)
        raise ApiError(502, "zahlung", "Stripe ist gerade nicht erreichbar. Es wurde nichts abgebucht.") from e
    if status >= 400 or not isinstance(body, dict):
        msg = ((body or {}).get("error") or {}).get("message") if isinstance(body, dict) else None
        log.warning("Stripe %s %s → %s %s", method, path.split("?")[0], status, msg or "")
        raise ApiError(502, "zahlung", "Stripe hat die Anfrage abgelehnt. Es wurde nichts abgebucht.")
    return body


def verify_signature(raw: bytes, header: str, secret: str, now: float | None = None) -> None:
    """Stripe-Signature: t=<Unix-Zeit>,v1=<HMAC-SHA256(secret, "t.payload")> – höchstens 5 min alt."""
    ts, sigs = None, []
    for part in (header or "").split(","):
        k, _, v = part.strip().partition("=")
        if k == "t":
            ts = v
        elif k == "v1":
            sigs.append(v)
    if not ts or not ts.isdigit() or not sigs:
        raise ApiError(400, "signatur", "Ungültige Signatur.")
    if abs((time.time() if now is None else now) - int(ts)) > TOLERANZ_S:
        raise ApiError(400, "signatur", "Signatur zu alt.")
    expected = hmac.new(secret.encode(), ts.encode() + b"." + raw, hashlib.sha256).hexdigest()
    if not any(hmac.compare_digest(expected, s) for s in sigs):
        raise ApiError(400, "signatur", "Ungültige Signatur.")


def _id(v) -> str | None:
    return v if isinstance(v, str) else (v or {}).get("id") if isinstance(v, dict) else None


def _ts(v) -> dt.datetime | None:
    try:
        return dt.datetime.fromtimestamp(int(v), dt.UTC)
    except (TypeError, ValueError, OverflowError):
        return None


def _stripe_row(c, user_id: str) -> dict | None:
    return c.execute("SELECT * FROM entitlements WHERE user_id = %s AND source = 'stripe'", (user_id,)).fetchone()


def _resolve_user(c, uid: str | None, sub_id: str | None = None, customer: str | None = None) -> str | None:
    if uid and c.execute("SELECT 1 FROM users WHERE id = %s", (uid,)).fetchone():
        return uid
    for col, val in (("stripe_subscription", sub_id), ("stripe_customer", customer)):
        if val:
            r = c.execute(f"SELECT user_id FROM entitlements WHERE source = 'stripe' AND {col} = %s", (val,)).fetchone()
            if r:
                return r["user_id"]
    return None


def _plan_of(sub: dict) -> str | None:
    s = settings()
    prices = {s.stripe_price_monat: "monat", s.stripe_price_jahr: "jahr"}
    for it in ((sub.get("items") or {}).get("data") or []):
        p = prices.get(_id((it or {}).get("price")))
        if p:
            return p
    p = (sub.get("metadata") or {}).get("plan")
    return p if p in ("monat", "jahr") else None


def _period_end(sub: dict) -> dt.datetime | None:
    # Ältere API-Versionen: am Abo; neuere (ab 2025-03): je Abo-Position
    ends = [_ts(sub.get("current_period_end"))] + [_ts((it or {}).get("current_period_end"))
                                                   for it in ((sub.get("items") or {}).get("data") or [])]
    ends = [e for e in ends if e]
    return max(ends) if ends else None


def sync_subscription(c, sub_id: str, uid_hint: str | None = None) -> str:
    """Abo frisch bei Stripe abrufen und übernehmen (unabhängig von der Reihenfolge der Ereignisse)."""
    sub = stripe("GET", f"/subscriptions/{sub_id}")
    customer = _id(sub.get("customer"))
    uid = _resolve_user(c, (sub.get("metadata") or {}).get("user_id") or uid_hint, sub_id, customer)
    if not uid:
        log.warning("Stripe-Abo ohne zugeordnetes Konto – ignoriert")
        return "unbekannt"
    row = _stripe_row(c, uid)
    if row and row["plan"] == "lifetime":
        return "lifetime"  # Lifetime gekauft: Abo-Ereignisse ändern nichts mehr
    status = str(sub.get("status") or "")
    end = _period_end(sub)
    now = _now()
    if status in AKTIV:
        if not end:
            raise RuntimeError("Stripe-Abo ohne Laufzeitende")  # 500 → Stripe wiederholt das Ereignis
        until = end
    else:  # canceled, unpaid, incomplete, incomplete_expired, paused: kein Zugang mehr
        if not row:
            return "ignoriert"
        until = min(end or now, now)
    kuendigt = bool(sub.get("cancel_at_period_end")) or bool(sub.get("cancel_at"))
    c.execute("""INSERT INTO entitlements(user_id, source, plan, until, status, kuendigt, stripe_customer, stripe_subscription,
                                          updated_at)
                 VALUES (%s, 'stripe', %s, %s, %s, %s, %s, %s, now())
                 ON CONFLICT (user_id, source) DO UPDATE SET plan = excluded.plan, until = excluded.until,
                   status = excluded.status, kuendigt = excluded.kuendigt,
                   stripe_customer = coalesce(excluded.stripe_customer, entitlements.stripe_customer),
                   stripe_subscription = excluded.stripe_subscription, updated_at = now()""",
              (uid, _plan_of(sub) or (row or {}).get("plan") or "monat", until, status, kuendigt, customer, sub_id))
    return status


def cancel_renewal(c, user_id: str) -> bool:
    """Laufendes Abo zum Periodenende kündigen (z. B. nach Lifetime). True = Stripe hat es bestätigt."""
    row = _stripe_row(c, user_id)
    if not (row and row["stripe_subscription"] and settings().stripe_secret_key):
        return False
    try:
        stripe("POST", f"/subscriptions/{row['stripe_subscription']}", {"cancel_at_period_end": "true"})
    except ApiError:
        return False
    c.execute("UPDATE entitlements SET kuendigt = true, updated_at = now() WHERE user_id = %s AND source = 'stripe'", (user_id,))
    return True


def _checkout_done(c, obj: dict) -> str:
    meta = obj.get("metadata") or {}
    uid = meta.get("user_id") or obj.get("client_reference_id")
    customer = _id(obj.get("customer"))
    if obj.get("mode") == "subscription":
        sub_id = _id(obj.get("subscription"))
        return sync_subscription(c, sub_id, uid) if sub_id else "ignoriert"
    if obj.get("mode") != "payment" or obj.get("payment_status") != "paid":
        return "offen"  # z. B. SEPA: kommt später als async_payment_succeeded
    uid = _resolve_user(c, uid, None, customer)
    if not uid:
        log.warning("Lifetime-Zahlung ohne zugeordnetes Konto – bitte im Stripe-Dashboard prüfen")
        return "unbekannt"
    row = _stripe_row(c, uid)
    renewing = bool(row and row["plan"] in ("monat", "jahr") and row["status"] in AKTIV and not row["kuendigt"]
                    and _active(row, _now()))
    c.execute("""INSERT INTO entitlements(user_id, source, plan, until, status, stripe_customer, updated_at)
                 VALUES (%s, 'stripe', 'lifetime', NULL, 'bezahlt', %s, now())
                 ON CONFLICT (user_id, source) DO UPDATE SET plan = 'lifetime', until = NULL, status = 'bezahlt',
                   stripe_customer = coalesce(excluded.stripe_customer, entitlements.stripe_customer), updated_at = now()""",
              (uid, customer))
    if renewing:
        cancel_renewal(c, uid)
    return "lifetime"


def handle_event(event: dict) -> str:
    typ = str(event.get("type") or "")
    obj = (event.get("data") or {}).get("object") or {}
    if typ not in EREIGNISSE or not isinstance(obj, dict):
        return "ignoriert"
    with db.conn() as c:
        if typ.startswith("checkout.session."):
            return _checkout_done(c, obj)
        if typ.startswith("customer.subscription."):
            return sync_subscription(c, obj["id"]) if obj.get("id") else "ignoriert"
        # invoice.paid: Abo-ID je nach API-Version direkt oder unter parent.subscription_details
        sub_id = _id(obj.get("subscription")) or _id(((obj.get("parent") or {}).get("subscription_details") or {})
                                                     .get("subscription"))
        return sync_subscription(c, sub_id) if sub_id else "ignoriert"


def bezahlung() -> dict:
    s = settings()
    return {"verfuegbar": bool(s.configured and s.verkauf and s.stripe), "preise": dict(PREISE), "waehrung": "EUR",
            "inkl_mwst": True}


def create_checkout(user: dict, plan: str, origin: str, consent_at: str) -> str:
    s = settings()
    price = {"monat": s.stripe_price_monat, "jahr": s.stripe_price_jahr, "lifetime": s.stripe_price_lifetime}[plan]
    with db.conn() as c:
        row = _stripe_row(c, user["id"])
    data = {
        "mode": "payment" if plan == "lifetime" else "subscription",
        "line_items[0][price]": price, "line_items[0][quantity]": "1",
        "success_url": f"{origin}/#premium=ok", "cancel_url": f"{origin}/#premium=abbruch",
        "client_reference_id": user["id"], "locale": "de",
        "metadata[user_id]": user["id"], "metadata[plan]": plan,
        "metadata[sofortbeginn_zugestimmt]": consent_at,  # Zustimmung zum sofortigen Beginn (Widerrufsrecht erlischt)
    }
    if row and row["stripe_customer"]:
        data["customer"] = row["stripe_customer"]
    elif user.get("email"):
        data["customer_email"] = user["email"]
    if plan == "lifetime":
        if "customer" not in data:
            data["customer_creation"] = "always"  # damit Rechnungen im Kundenportal stehen
        data["payment_intent_data[metadata][user_id]"] = user["id"]
    else:
        data["subscription_data[metadata][user_id]"] = user["id"]
        data["subscription_data[metadata][plan]"] = plan
    url = stripe("POST", "/checkout/sessions", data).get("url")
    if not isinstance(url, str) or not url.startswith("https://"):
        raise ApiError(502, "zahlung", "Stripe hat keine Bezahlseite geliefert. Es wurde nichts abgebucht.")
    return url


# ------------------------------------------------------------------ Routen
@router.post("/konto/code")
async def code_einloesen(request: Request):
    check_csrf(request)
    body = await json_body(request, 2048)
    code = body.get("code") if isinstance(body, dict) else None
    if not isinstance(code, str):
        raise ApiError(400, "code_ungueltig", "Bitte einen Code eingeben.")

    def run():
        user = require_user(request)
        with db.conn() as c:  # eigene Transaktion: Fehlversuche zählen auch, wenn das Einlösen scheitert
            if not (rate_ok(c, f"code|{user['id']}", 10, 3600) and rate_ok(c, f"code-ip|{client_ip(request)}", 30, 3600)):
                raise ApiError(429, "zu_viele", "Zu viele Versuche. Bitte in einer Stunde erneut versuchen.")
        with db.conn() as c:
            res = redeem(c, user["id"], code)
            return {"ok": True, **res, "abo": state(c, user["id"])}
    return await run_in_threadpool(run)


@router.get("/konto/abo")
def abo(request: Request):
    user = require_user(request)
    with db.conn() as c:
        return {"abo": state(c, user["id"]), "bezahlung": bezahlung()}


@router.post("/konto/abo/kaufen")
async def kaufen(request: Request):
    check_csrf(request)
    body = await json_body(request, 2048)
    body = body if isinstance(body, dict) else {}

    def run():
        user = require_user(request)
        if not bezahlung()["verfuegbar"]:
            raise ApiError(503, "verkauf_aus", NICHT_VERFUEGBAR)
        plan = body.get("plan")
        if plan not in PREISE:
            raise ApiError(400, "plan", "Bitte Monat, Jahr oder Lifetime wählen.")
        if body.get("zustimmung") is not True:
            raise ApiError(400, "zustimmung_fehlt", "Bitte stimme dem sofortigen Beginn zu – sonst kann der Kauf nicht starten.")
        with db.conn() as c:
            if not rate_ok(c, f"kauf|{user['id']}", 10, 3600):
                raise ApiError(429, "zu_viele", "Zu viele Versuche. Bitte später erneut versuchen.")
        with db.conn() as c:
            st = state(c, user["id"])
        if st["lifetime"]:
            raise ApiError(409, "schon_lifetime", "Du hast bereits Premium Lifetime.")
        if plan != "lifetime" and st["abo_laeuft"]:
            raise ApiError(409, "abo_laeuft", "Du hast bereits ein laufendes Abo – ändern oder kündigen unter „Abo verwalten“.")
        return {"url": create_checkout(user, plan, origin_of(request), _iso(_now()))}
    return await run_in_threadpool(run)


@router.post("/konto/abo/verwalten")
def verwalten(request: Request):
    """Kundenportal von Stripe: Abo kündigen, Zahlungsart ändern, Rechnungen (Kündigungsbutton nach § 312k BGB)."""
    check_csrf(request)
    user = require_user(request)
    with db.conn() as c:
        row = _stripe_row(c, user["id"])
    if not (row and row["stripe_customer"] and settings().stripe_secret_key):
        raise ApiError(404, "kein_abo", "Es gibt kein gekauftes Abo zu verwalten. Mit Codes freigeschaltetes Premium "
                                        "verlängert sich nicht und muss nicht gekündigt werden.")
    sess = stripe("POST", "/billing_portal/sessions", {"customer": row["stripe_customer"],
                                                        "return_url": f"{origin_of(request)}/#premium", "locale": "de"})
    url = sess.get("url")
    if not isinstance(url, str) or not url.startswith("https://"):
        raise ApiError(502, "zahlung", "Stripe hat keine Verwaltungsseite geliefert.")
    return {"url": url}


@router.post("/konto/abo/webhook")
async def webhook(request: Request):
    secret = settings().stripe_webhook_secret
    if not secret:
        raise ApiError(503, "unavailable", "Bezahlung ist auf diesem Server nicht eingerichtet.")
    if int(request.headers.get("content-length") or 0) > MAX_WEBHOOK_BYTES:
        raise ApiError(413, "zu_gross", "Zu groß.")
    raw = await request.body()
    if len(raw) > MAX_WEBHOOK_BYTES:
        raise ApiError(413, "zu_gross", "Zu groß.")
    verify_signature(raw, request.headers.get("stripe-signature", ""), secret)
    try:
        event = json.loads(raw)
    except ValueError as e:
        raise ApiError(400, "json", "Ungültiges JSON.") from e
    if not isinstance(event, dict):
        raise ApiError(400, "json", "Ungültiges Ereignis.")
    ergebnis = await run_in_threadpool(handle_event, event)
    return {"ok": True, "ergebnis": ergebnis}
