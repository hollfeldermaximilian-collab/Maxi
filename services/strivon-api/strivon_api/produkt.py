"""Produktsuche per Strichcode über Open Food Facts (für den Barcode-Weg der App).

Der Server fragt Open Food Facts (offene Datenbank, ODbL 1.0; Inhalte CC BY-SA) und gibt einheitliche Werte je
100 g bzw. 100 ml zurück. Fehlende Angaben bleiben null – es wird nie 0 eingesetzt oder geschätzt. Antworten werden
24 Stunden zwischengespeichert (nicht gefunden: 6 Stunden); gespeichert wird nur die öffentliche Produktantwort,
nicht wer gefragt hat. An Open Food Facts geht nur der Strichcode, mit einer Kennung ohne persönliche Daten.
"""
from __future__ import annotations

import datetime as dt
import json
import math
import re

import requests
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from . import db
from .security import ApiError, client_ip, current_user, rate_ok

router = APIRouter()

OFF_URL = "https://world.openfoodfacts.org/api/v2/product/{gtin}.json"
OFF_FIELDS = ("product_name,product_name_de,brands,quantity,serving_size,serving_quantity,nutriments,"
              "nutrition_data_per")
USER_AGENT = "STRIVON/1.0 (self-hosted)"
SOURCE = "Open Food Facts"
LICENSE = "ODbL 1.0 (Datenbank), Inhalte CC BY-SA"
CACHE_FOUND = dt.timedelta(hours=24)
CACHE_MISSING = dt.timedelta(hours=6)
LIMIT_USER = (120, 3600)
LIMIT_IP = (30, 3600)

# Feld der Antwort → (Schlüssel in nutriments, Obergrenze je 100 g, Nachkommastellen)
NUTRIENTS = {
    "kcal": ("energy-kcal_100g", 900, 0),
    "protein": ("proteins_100g", 100, 1),
    "carbs": ("carbohydrates_100g", 100, 1),
    "fat": ("fat_100g", 100, 1),
    "satfat": ("saturated-fat_100g", 100, 1),
    "sugar": ("sugars_100g", 100, 1),
    "fiber": ("fiber_100g", 100, 1),
    "salt": ("salt_100g", 100, 2),
}


def valid_gtin(code: str) -> bool:
    """EAN-8, UPC-A (12), EAN-13, GTIN-14 mit gültiger Prüfziffer."""
    if not re.fullmatch(r"\d{8}|\d{12,14}", code):
        return False
    digits = [int(c) for c in code]
    body, check = digits[:-1], digits[-1]
    total = sum(d * (3 if i % 2 == 0 else 1) for i, d in enumerate(reversed(body)))
    return (10 - total % 10) % 10 == check


def _num(v, hi: float):
    if isinstance(v, bool) or v is None or v == "":
        return None
    try:
        f = float(str(v).replace(",", "."))
    except ValueError:
        return None
    if not math.isfinite(f) or f < 0 or f > hi:
        return None
    return f


def _grams(text: str | None, quantity=None) -> float | None:
    q = _num(quantity, 5000)
    if q:
        return q
    if not text:
        return None
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*(g|ml)\b", str(text).lower())
    return _num(m.group(1), 5000) if m else None


def normalize(gtin: str, product: dict | None) -> dict:
    base = {"gtin": gtin, "source": SOURCE, "license": LICENSE, "url": f"https://world.openfoodfacts.org/product/{gtin}"}
    if not product:
        return {"found": False, **base}
    n = product.get("nutriments") or {}
    out = {"found": True, **base}
    out["name"] = (product.get("product_name_de") or product.get("product_name") or "").strip()[:200] or None
    brands = [b.strip() for b in str(product.get("brands") or "").split(",") if b.strip()]
    out["brand"] = brands[0][:120] if brands else None
    out["quantity"] = (str(product.get("quantity") or "").strip()[:60]) or None
    out["serving_g"] = _grams(product.get("serving_size"), product.get("serving_quantity"))
    liquid = bool(re.search(r"\d\s*(ml|cl|l)\b", (out["quantity"] or "").lower()))
    out["per"] = "100ml" if liquid else "100g"
    for key, (field, hi, dec) in NUTRIENTS.items():
        v = _num(n.get(field), hi)
        if v is None and key == "kcal":
            kj = _num(n.get("energy-kj_100g"), 3800)  # nur Umrechnung kJ → kcal, keine Schätzung
            v = kj / 4.184 if kj is not None else None
        out[key] = (round(v) if dec == 0 else round(v, dec)) if v is not None else None
    return out


def fetch(gtin: str) -> dict | None:
    """Fragt Open Food Facts; None = nicht gefunden. Wirft ApiError, wenn der Dienst nicht erreichbar ist."""
    try:
        r = requests.get(OFF_URL.format(gtin=gtin), params={"fields": OFF_FIELDS},
                         headers={"User-Agent": USER_AGENT, "Accept": "application/json"}, timeout=10)
    except requests.RequestException as e:
        raise ApiError(503, "unavailable", "Open Food Facts ist gerade nicht erreichbar.") from e
    if r.status_code == 404:
        return None
    if r.status_code != 200:
        raise ApiError(503, "unavailable", "Open Food Facts ist gerade nicht erreichbar.")
    try:
        body = r.json()
    except ValueError as e:
        raise ApiError(503, "unavailable", "Open Food Facts hat unlesbar geantwortet.") from e
    if body.get("status") in (0, "0", "failure") or not isinstance(body.get("product"), dict):
        return None
    return body["product"]


def lookup(gtin: str) -> dict:
    with db.conn() as c:
        row = c.execute("SELECT body, fetched_at FROM produkt_cache WHERE gtin = %s", (gtin,)).fetchone()
    if row:
        cached = row["body"] if isinstance(row["body"], dict) else json.loads(row["body"])
        ttl = CACHE_FOUND if cached.get("found") else CACHE_MISSING
        if dt.datetime.now(dt.UTC) - row["fetched_at"] < ttl:
            return cached
    product = fetch(gtin)
    if product is None and len(gtin) == 12:
        product = fetch("0" + gtin)  # UPC-A ist bei Open Food Facts oft als EAN-13 mit führender 0 hinterlegt
    result = normalize(gtin, product)
    with db.conn() as c:
        c.execute("""INSERT INTO produkt_cache(gtin, body, fetched_at) VALUES (%s, %s, now())
                     ON CONFLICT (gtin) DO UPDATE SET body = excluded.body, fetched_at = now()""",
                  (gtin, json.dumps(result, ensure_ascii=False)))
    return result


@router.get("/konto/produkt/{gtin}")
def produkt(gtin: str, request: Request):
    gtin = gtin.strip()
    if not valid_gtin(gtin):
        raise ApiError(400, "gtin", "Ungültiger Strichcode (Prüfziffer stimmt nicht).")
    user = current_user(request)
    with db.conn() as c:
        ok = (rate_ok(c, f"produkt-nutzer:{user['id']}", *LIMIT_USER) if user
              else rate_ok(c, f"produkt-ip:{client_ip(request)}", *LIMIT_IP))
    if not ok:
        raise ApiError(429, "rate_limited", "Zu viele Produktabfragen. Bitte später erneut versuchen.")
    return JSONResponse(lookup(gtin), headers={"Cache-Control": "no-store"})
