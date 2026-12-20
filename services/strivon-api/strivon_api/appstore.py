"""Käufe in der iOS-App (StoreKit 2) und App Store Server Notifications V2.

Die App kauft über Apple (Richtlinie 3.1.1) und schickt die signierte Transaktion (JWS) an POST /konto/abo/apple.
Geprüft wird ohne Netz: Zertifikatskette im Header (x5c: Blatt → Apple Worldwide Developer Relations → Apple Root CA
– G3, gepinnt in apple_root_ca_g3.pem), Gültigkeit der Zertifikate, Apples Kennungen (OID 1.2.840.113635.100.6.11.1
im Blatt, …6.2.1 im Zwischenzertifikat), ES256-Signatur, Bundle-ID, Umgebung und Produkt. Zuordnung zum Konto über
appAccountToken (uuid5 je Konto, die App gibt ihn beim Kauf mit) bzw. originalTransactionId.

Premium-Logik wie bei Codes und Stripe (Tabelle entitlements, Quelle 'apple'): Lifetime unbegrenzt, Abos bis
expiresDate; Rückerstattung/Widerruf (revocationDate) entzieht. Käufe aus der Sandbox (App-Prüfung, TestFlight)
gelten nur so lange, wie Apple sie laufen lässt – Lifetime aus der Sandbox höchstens 7 Tage.
"""
from __future__ import annotations

import base64
import datetime as dt
import hashlib
import json
import logging
import uuid
from pathlib import Path

import jwt
from cryptography import x509
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtensionOID
from fastapi import APIRouter, Request
from starlette.concurrency import run_in_threadpool

from . import db
from .config import settings
from .data import json_body
from .security import ApiError, check_csrf, client_ip, rate_ok, require_user

log = logging.getLogger("strivon.appstore")
router = APIRouter()

PRODUKTE = {"strivon_premium_monat": "monat", "strivon_premium_jahr": "jahr", "strivon_premium_lifetime": "lifetime"}
ROOT_FILE = Path(__file__).with_name("apple_root_ca_g3.pem")
ROOT_SHA256 = "63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179"
OID_LEAF = x509.ObjectIdentifier("1.2.840.113635.100.6.11.1")
OID_INTERMEDIATE = x509.ObjectIdentifier("1.2.840.113635.100.6.2.1")
NAMESPACE = uuid.UUID("6f1c2d4e-6a59-5b8e-9c1a-5354524956ce")  # fest: gleiche Konto-ID → gleicher appAccountToken
SANDBOX_LIFETIME = dt.timedelta(days=7)
MAX_JWS = 64 * 1024
MAX_NOTIFICATION = 256 * 1024


def _load_roots() -> list[x509.Certificate]:
    cert = x509.load_pem_x509_certificate(ROOT_FILE.read_bytes())
    fp = hashlib.sha256(cert.public_bytes(serialization.Encoding.DER)).hexdigest()
    if fp != ROOT_SHA256:  # Datei verändert: lieber keine Käufe annehmen als falschen trauen
        raise RuntimeError("Apple-Wurzelzertifikat stimmt nicht mit dem gepinnten Fingerabdruck überein")
    return [cert]


ROOTS: list[x509.Certificate] = _load_roots()  # in Tests durch eine eigene Test-CA ersetzt


def _now() -> dt.datetime:
    return dt.datetime.now(dt.UTC)


def _ms(v) -> dt.datetime | None:
    try:
        return dt.datetime.fromtimestamp(int(v) / 1000, dt.UTC) if v not in (None, "") else None
    except (TypeError, ValueError, OverflowError):
        return None


def _bad(msg: str = "Der Kauf konnte nicht bestätigt werden.") -> ApiError:
    return ApiError(400, "apple_signatur", msg)


# ------------------------------------------------------------------ JWS prüfen
def verify_jws(token: str, now: dt.datetime | None = None) -> dict:
    """Signiertes Objekt von Apple (Transaktion, Verlängerungsinfo, Benachrichtigung) prüfen und Inhalt zurückgeben."""
    if not isinstance(token, str) or token.count(".") != 2 or len(token) > MAX_NOTIFICATION:
        raise _bad()
    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError as e:
        raise _bad() from e
    if header.get("alg") != "ES256":
        raise _bad()
    chain = header.get("x5c")
    if not isinstance(chain, list) or not 2 <= len(chain) <= 3:
        raise _bad()
    try:
        certs = [x509.load_der_x509_certificate(base64.b64decode(c)) for c in chain[:3]]
    except (ValueError, TypeError) as e:
        raise _bad() from e
    leaf, inter = certs[0], certs[1]
    now = now or _now()
    root = None
    for r in ROOTS:
        try:
            inter.verify_directly_issued_by(r)
            root = r
            break
        except Exception:  # noqa: BLE001 – InvalidSignature, falscher Schlüsseltyp …
            continue
    if root is None:
        raise _bad("Der Kauf stammt nicht von Apple (Zertifikatskette).")
    if len(certs) > 2 and certs[2] != root:
        raise _bad("Der Kauf stammt nicht von Apple (Zertifikatskette).")
    try:
        leaf.verify_directly_issued_by(inter)
    except Exception as e:  # noqa: BLE001
        raise _bad("Der Kauf stammt nicht von Apple (Zertifikatskette).") from e
    try:
        bc = inter.extensions.get_extension_for_oid(ExtensionOID.BASIC_CONSTRAINTS).value
        if not bc.ca:
            raise _bad()
        leaf.extensions.get_extension_for_oid(OID_LEAF)
        inter.extensions.get_extension_for_oid(OID_INTERMEDIATE)
    except x509.ExtensionNotFound as e:
        raise _bad("Der Kauf stammt nicht von Apple (Kennung fehlt).") from e
    key = leaf.public_key()
    if not isinstance(key, ec.EllipticCurvePublicKey):
        raise _bad()
    try:
        raw = jwt.PyJWS().decode(token, key=key, algorithms=["ES256"])
        payload = json.loads(raw)
    except (jwt.PyJWTError, ValueError) as e:
        raise _bad() from e
    if not isinstance(payload, dict):
        raise _bad()
    # Gültigkeit der Zertifikate zum Signaturzeitpunkt (wie Apples App-Store-Server-Bibliothek); Zeitpunkt in der
    # Zukunft ist unplausibel.
    signed = _ms(payload.get("signedDate")) or now
    if signed > now + dt.timedelta(minutes=5):
        raise _bad()
    for cert in (leaf, inter, root):
        if not (cert.not_valid_before_utc <= signed <= cert.not_valid_after_utc):
            raise _bad("Zertifikat des Kaufs ist abgelaufen oder noch nicht gültig.")
    return payload


# ------------------------------------------------------------------ Konto ↔ appAccountToken
def account_token(user_id: str) -> str:
    return str(uuid.uuid5(NAMESPACE, user_id))


def ensure_token(c, user_id: str) -> str:
    """Token für dieses Konto merken (damit Benachrichtigungen von Apple zugeordnet werden können)."""
    tok = account_token(user_id)
    c.execute("INSERT INTO apple_tokens(token, user_id) VALUES (%s, %s) ON CONFLICT DO NOTHING", (tok, user_id))
    return tok


def info(c, user_id: str) -> dict:
    s = settings()
    return {"aktiv": bool(s.configured and s.apple_iap), "produkte": list(PRODUKTE),
            "app_account_token": ensure_token(c, user_id) if s.configured else account_token(user_id)}


def _user_for_token(c, token) -> str | None:
    if not token:
        return None
    try:
        tok = str(uuid.UUID(str(token)))
    except ValueError:
        return None
    r = c.execute("SELECT user_id FROM apple_tokens WHERE token = %s", (tok,)).fetchone()
    return r["user_id"] if r else None


# ------------------------------------------------------------------ Transaktion übernehmen
def _check_tx(tx: dict) -> tuple[str, str, str]:
    """(originalTransactionId, Plan, Umgebung) – oder Fehler bei fremder App, Umgebung oder Produkt."""
    s = settings()
    if not s.apple_iap:
        raise ApiError(503, "apple_aus", "Käufe über Apple werden auf diesem Server nicht angenommen.")
    if tx.get("bundleId") != s.ios_bundle_id:
        raise ApiError(400, "apple_app", "Der Kauf gehört zu einer anderen App.")
    env = str(tx.get("environment") or "")
    if env not in ("Production", "Sandbox") or (s.apple_iap_umgebung in ("Production", "Sandbox")
                                                 and env != s.apple_iap_umgebung):
        raise ApiError(400, "apple_umgebung", "Kauf aus einer nicht freigegebenen Umgebung.")
    plan = PRODUKTE.get(str(tx.get("productId") or ""))
    if not plan:
        raise ApiError(400, "apple_produkt", "Unbekanntes Produkt.")
    otid = str(tx.get("originalTransactionId") or tx.get("transactionId") or "")
    if not otid or len(otid) > 64:
        raise _bad()
    return otid, plan, env


def store_tx(c, user_id: str, tx: dict, auto_renew: bool | None = None, unrevoke: bool = False) -> str:
    """Transaktion speichern – nie rückwärts: eine ältere Transaktion (erneut geschickt) ändert nichts, ein Widerruf
    bleibt bestehen (nur REFUND_REVERSED hebt ihn auf), das Ablaufdatum derselben Transaktion wird nur verlängert."""
    otid, plan, env = _check_tx(tx)
    tid = str(tx.get("transactionId") or "")[:64] or None
    purchased = _ms(tx.get("purchaseDate"))
    expires = None if plan == "lifetime" else _ms(tx.get("expiresDate"))
    revoked = _ms(tx.get("revocationDate"))
    old = c.execute("SELECT * FROM apple_transactions WHERE original_transaction_id = %s FOR UPDATE", (otid,)).fetchone()
    if old is None:
        c.execute("""INSERT INTO apple_transactions(original_transaction_id, user_id, product_id, plan, umgebung,
                       transaction_id, purchased_at, expires_at, revoked_at, auto_renew)
                     VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                  (otid, user_id, str(tx["productId"]), plan, env, tid, purchased, expires, revoked, auto_renew))
    else:
        same = tid is not None and old["transaction_id"] == tid
        older = (not same and old["purchased_at"] is not None and purchased is not None
                 and purchased < old["purchased_at"])
        if older:
            if auto_renew is not None:  # Verlängerungsinfo ist immer der aktuelle Stand
                c.execute("UPDATE apple_transactions SET auto_renew = %s, updated_at = now() "
                          "WHERE original_transaction_id = %s", (auto_renew, otid))
        else:
            if same:
                revoked = None if unrevoke else (revoked or old["revoked_at"])
                if expires and old["expires_at"]:
                    expires = max(expires, old["expires_at"])
            elif unrevoke:
                revoked = None
            c.execute("""UPDATE apple_transactions SET product_id = %s, plan = %s, umgebung = %s, transaction_id = %s,
                           purchased_at = %s, expires_at = %s, revoked_at = %s,
                           auto_renew = coalesce(%s, auto_renew), updated_at = now()
                         WHERE original_transaction_id = %s""",
                      (str(tx["productId"]), plan, env, tid, purchased or old["purchased_at"], expires, revoked,
                       auto_renew, otid))
    recompute(c, old["user_id"] if old else user_id)
    return otid


def recompute(c, user_id: str) -> None:
    """Berechtigung 'apple' aus allen Apple-Käufen dieses Kontos neu bilden."""
    now = _now()
    best = None  # (until|None, plan, kuendigt)
    for t in c.execute("SELECT * FROM apple_transactions WHERE user_id = %s", (user_id,)).fetchall():
        if t["revoked_at"]:
            continue
        if t["plan"] == "lifetime":
            if t["umgebung"] == "Sandbox":
                until = (t["purchased_at"] or t["updated_at"]) + SANDBOX_LIFETIME
                if until > now and (best is None or (best[0] is not None and until > best[0])):
                    best = (until, "lifetime", False)
                continue
            best = (None, "lifetime", False)
            break
        if t["expires_at"] and t["expires_at"] > now and (best is None or (best[0] is not None and t["expires_at"] > best[0])):
            best = (t["expires_at"], t["plan"], t["auto_renew"] is False)
    if best is None:
        c.execute("DELETE FROM entitlements WHERE user_id = %s AND source = 'apple'", (user_id,))
        return
    until, plan, kuendigt = best
    c.execute("""INSERT INTO entitlements(user_id, source, plan, until, status, kuendigt, updated_at)
                 VALUES (%s, 'apple', %s, %s, 'aktiv', %s, now())
                 ON CONFLICT (user_id, source) DO UPDATE SET plan = excluded.plan, until = excluded.until,
                   status = excluded.status, kuendigt = excluded.kuendigt, updated_at = now()""",
              (user_id, plan, until, kuendigt))


def link_purchase(c, user_id: str, tx: dict) -> None:
    """Kauf aus der App dem angemeldeten Konto zuordnen – nie einem fremden Konto wegnehmen."""
    otid, _, _ = _check_tx(tx)
    tok = tx.get("appAccountToken")
    if tok and str(tok).lower() != account_token(user_id):
        raise ApiError(409, "apple_fremdes_konto", "Dieser Kauf gehört zu einem anderen STRIVON-Konto. Bitte mit dem "
                                                   "Konto anmelden, mit dem gekauft wurde.")
    row = c.execute("SELECT user_id FROM apple_transactions WHERE original_transaction_id = %s FOR UPDATE",
                    (otid,)).fetchone()
    if row and row["user_id"] != user_id:
        raise ApiError(409, "apple_fremdes_konto", "Dieser Kauf ist bereits mit einem anderen STRIVON-Konto verknüpft.")
    store_tx(c, user_id, tx)


def export(c, user_id: str) -> list[dict]:
    iso = lambda t: t.isoformat() if t else None  # noqa: E731
    return [{"produkt": r["product_id"], "plan": r["plan"], "umgebung": r["umgebung"], "gekauft": iso(r["purchased_at"]),
             "bis": iso(r["expires_at"]), "widerrufen": iso(r["revoked_at"]), "verlaengert_sich": r["auto_renew"]}
            for r in c.execute("SELECT * FROM apple_transactions WHERE user_id = %s ORDER BY purchased_at", (user_id,))]


# ------------------------------------------------------------------ Benachrichtigungen (V2)
def handle_notification(payload: dict) -> str:
    typ = str(payload.get("notificationType") or "")
    if typ == "TEST":
        return "test"
    d = payload.get("data") or {}
    if not isinstance(d, dict):
        return "ignoriert"
    s = settings()
    if d.get("bundleId") and d.get("bundleId") != s.ios_bundle_id:
        return "andere_app"
    stx = d.get("signedTransactionInfo")
    if not stx:
        return "ignoriert"
    tx = verify_jws(stx)
    renewal = None
    if d.get("signedRenewalInfo"):
        try:
            renewal = verify_jws(d["signedRenewalInfo"])
        except ApiError:
            renewal = None
    auto_renew = None
    if isinstance(renewal, dict) and renewal.get("autoRenewStatus") in (0, 1):
        auto_renew = renewal["autoRenewStatus"] == 1
        grace = _ms(renewal.get("gracePeriodExpiresDate"))
        if grace and (_ms(tx.get("expiresDate")) or grace) < grace:
            tx = {**tx, "expiresDate": int(grace.timestamp() * 1000)}  # Kulanzfrist bei Zahlungsproblemen
    if typ in ("REFUND", "REVOKE") and not tx.get("revocationDate"):
        tx = {**tx, "revocationDate": int(_now().timestamp() * 1000)}
    unrevoke = typ == "REFUND_REVERSED"
    with db.conn() as c:
        try:
            otid, _, _ = _check_tx(tx)
        except ApiError as e:
            return e.code
        row = c.execute("SELECT user_id FROM apple_transactions WHERE original_transaction_id = %s", (otid,)).fetchone()
        uid = row["user_id"] if row else _user_for_token(c, tx.get("appAccountToken"))
        if not uid:
            log.info("Apple-Benachrichtigung %s ohne zugeordnetes Konto", typ)
            return "unbekannt"
        store_tx(c, uid, tx, auto_renew, unrevoke)
    return typ.lower() or "ok"


# ------------------------------------------------------------------ Routen
@router.post("/konto/abo/apple")
async def apple_kauf(request: Request):
    """Kauf aus der iOS-App bestätigen: {jws: "<signedTransaction>"} → Abo-Stand."""
    check_csrf(request)
    body = await json_body(request, MAX_JWS)
    token = body.get("jws") if isinstance(body, dict) else None
    if not isinstance(token, str):
        raise ApiError(400, "eingabe", "Signierte Transaktion fehlt.")

    def run():
        from . import billing
        user = require_user(request)
        if not settings().apple_iap:
            raise ApiError(503, "apple_aus", "Käufe über Apple werden auf diesem Server nicht angenommen.")
        with db.conn() as c:
            if not (rate_ok(c, f"apple-kauf:{user['id']}", 60, 3600) and rate_ok(c, f"apple-kauf-ip:{client_ip(request)}", 120, 3600)):
                raise ApiError(429, "zu_viele", "Zu viele Versuche. Bitte später erneut versuchen.")
        tx = verify_jws(token)
        with db.conn() as c:
            ensure_token(c, user["id"])
            link_purchase(c, user["id"], tx)
            return {"ok": True, "abo": billing.state(c, user["id"])}
    return await run_in_threadpool(run)


@router.post("/konto/abo/apple/benachrichtigung")
async def apple_benachrichtigung(request: Request):
    """App Store Server Notifications V2 (Adresse in App Store Connect › App › App-Informationen eintragen)."""
    if not settings().configured:
        raise ApiError(503, "unavailable", "Konten sind auf diesem Server noch nicht eingerichtet.")
    body = await json_body(request, MAX_NOTIFICATION)
    signed = body.get("signedPayload") if isinstance(body, dict) else None
    if not isinstance(signed, str):
        raise ApiError(400, "eingabe", "signedPayload fehlt.")

    def run():
        payload = verify_jws(signed)
        return {"ok": True, "ergebnis": handle_notification(payload)}
    return await run_in_threadpool(run)
