"""Produktsuche per Strichcode über Open Food Facts (für den Barcode-Weg der App).

Der Server fragt Open Food Facts (offene Datenbank, ODbL 1.0; Inhalte CC BY-SA) und gibt einheitliche Werte je
100 g bzw. 100 ml zurück. Fehlende Angaben bleiben null – es wird nie 0 eingesetzt oder geschätzt. Antworten werden
24 Stunden zwischengespeichert (nicht gefunden: 6 Stunden); gespeichert wird nur die öffentliche Produktantwort,
nicht wer gefragt hat. An Open Food Facts geht nur der Strichcode, mit einer Kennung ohne persönliche Daten.

Gescannte Codes werden vereinheitlicht (UPC-E → UPC-A, GTIN-14 mit führender 0 → EAN-13) und in bis zu drei
Schreibweisen gesucht (z. B. UPC-A auch als EAN-13 mit führender 0). Fehlen Werte pro 100 g, werden nur eindeutige
Umrechnungen genutzt: kJ → kcal und „pro Portion“ → „pro 100 g/ml“ mit angegebener Portionsgröße.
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
OFF_FIELDS = ("product_name,product_name_de,product_name_en,generic_name_de,generic_name,abbreviated_product_name,"
              "brands,quantity,serving_size,serving_quantity,nutriments,nutrition_data_per,categories_tags")
USER_AGENT = "STRIVON/1.0 (self-hosted)"
SOURCE = "Open Food Facts"
LICENSE = "ODbL 1.0 (Datenbank), Inhalte CC BY-SA"
CACHE_FOUND = dt.timedelta(hours=24)
CACHE_MISSING = dt.timedelta(hours=6)
LIMIT_USER = (120, 3600)
LIMIT_IP = (30, 3600)
CACHE_VERSION = 2  # „nicht gefunden“ aus älteren Versionen (ohne Code-Varianten) wird neu gefragt
LIQUID_CATEGORIES = ("en:beverages", "en:milks", "en:waters", "en:juices", "en:sodas", "en:dairy-drinks",
                     "en:plant-based-milk-alternatives", "en:drinks")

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


def _check_digit(body: str) -> int:
    total = sum(int(d) * (3 if i % 2 == 0 else 1) for i, d in enumerate(reversed(body)))
    return (10 - total % 10) % 10


def expand_upce(code: str) -> str | None:
    """UPC-E (8 Ziffern: Zahlensystem 0/1, 6 Ziffern, Prüfziffer) → UPC-A (12 Ziffern); None, wenn es keiner ist."""
    if not re.fullmatch(r"[01]\d{7}", code):
        return None
    ns, d, check = code[0], code[1:7], code[7]
    last = d[5]
    if last in "012":
        body = f"{ns}{d[0:2]}{last}0000{d[2:5]}"
    elif last == "3":
        body = f"{ns}{d[0:3]}00000{d[3:5]}"
    elif last == "4":
        body = f"{ns}{d[0:4]}00000{d[4]}"
    else:
        body = f"{ns}{d[0:5]}0000{last}"
    return body + check if _check_digit(body) == int(check) else None


def canonical(raw: str) -> str | None:
    """Gescannte Ziffern → prüfbare GTIN: GTIN-14 mit führender 0 → EAN-13, UPC-E → UPC-A. None = ungültig."""
    code = re.sub(r"\D", "", raw or "")
    if len(code) == 14 and code.startswith("0") and valid_gtin(code):
        code = code[1:]
    if valid_gtin(code):
        return code
    return expand_upce(code) if len(code) == 8 else None


def variants(gtin: str) -> list[str]:
    """Schreibweisen, unter denen Open Food Facts denselben Artikel führen kann (höchstens drei Abfragen)."""
    out = [gtin]
    if len(gtin) == 12:
        out.append("0" + gtin)  # UPC-A liegt meist als EAN-13 mit führender 0 vor
    elif len(gtin) == 13 and gtin.startswith("0"):
        out.append(gtin[1:])
    elif len(gtin) == 8:
        out.append("00000" + gtin)  # EAN-8 ist teils auf 13 Stellen aufgefüllt hinterlegt
    elif len(gtin) == 14:
        out.append(gtin.lstrip("0").rjust(13, "0"))
    return list(dict.fromkeys(out))[:3]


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
    names = ("product_name_de", "product_name", "product_name_en", "generic_name_de", "generic_name",
             "abbreviated_product_name")
    out["name"] = next((str(product.get(k)).strip()[:200] for k in names if str(product.get(k) or "").strip()), None)
    brands = [b.strip() for b in str(product.get("brands") or "").split(",") if b.strip()]
    out["brand"] = brands[0][:120] if brands else None
    out["quantity"] = (str(product.get("quantity") or "").strip()[:60]) or None
    out["serving_g"] = _grams(product.get("serving_size"), product.get("serving_quantity"))
    qty = (out["quantity"] or "").lower()
    cats = product.get("categories_tags") or []
    liquid = bool(re.search(r"\d\s*(ml|cl|l|liter)\b", qty)) or (
        not re.search(r"\d\s*(g|kg)\b", qty) and isinstance(cats, list) and any(c in LIQUID_CATEGORIES for c in cats))
    out["per"] = "100ml" if liquid else "100g"
    per_100 = str(product.get("nutrition_data_per") or "").lower() in ("100g", "100ml")
    serving = out["serving_g"]
    for key, (field, hi, dec) in NUTRIENTS.items():
        stem = field[:-len("_100g")]
        v = _num(n.get(field), hi)
        if v is None and per_100:
            v = _num(n.get(stem), hi)  # Wert „wie verkauft“, wenn die Tabelle pro 100 g/ml angegeben ist
        if v is None and key == "kcal":
            kj = _num(n.get("energy-kj_100g"), 3800)
            if kj is None and str(n.get("energy_unit") or "kj").lower() == "kj":
                kj = _num(n.get("energy_100g"), 3800)  # „energy“ führt Open Food Facts in kJ
            v = kj / 4.184 if kj is not None else None  # nur Umrechnung kJ → kcal, keine Schätzung
        if v is None and serving:
            # nur pro Portion angegeben: auf 100 g/ml umrechnen, aber nur mit bekannter Portionsgröße
            per_serving = _num(n.get(f"{stem}_serving"), hi * 50)
            if per_serving is None and key == "kcal":
                kj = _num(n.get("energy-kj_serving"), 3800 * 50)
                per_serving = kj / 4.184 if kj is not None else None
            if per_serving is not None:
                v = _num(per_serving * 100 / serving, hi)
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
        cached = dict(row["body"] if isinstance(row["body"], dict) else json.loads(row["body"]))
        version = cached.pop("_v", 1)
        ttl = CACHE_FOUND if cached.get("found") else CACHE_MISSING
        if dt.datetime.now(dt.UTC) - row["fetched_at"] < ttl and (cached.get("found") or version >= CACHE_VERSION):
            return cached
    product = None
    for code in variants(gtin):
        product = fetch(code)
        if product is not None:
            break
    result = normalize(gtin, product)
    with db.conn() as c:
        c.execute("""INSERT INTO produkt_cache(gtin, body, fetched_at) VALUES (%s, %s, now())
                     ON CONFLICT (gtin) DO UPDATE SET body = excluded.body, fetched_at = now()""",
                  (gtin, json.dumps({**result, "_v": CACHE_VERSION}, ensure_ascii=False)))
    return result


@router.get("/konto/produkt/{gtin}")
def produkt(gtin: str, request: Request):
    gtin = canonical(gtin.strip())
    if not gtin:
        raise ApiError(400, "gtin", "Ungültiger Strichcode (Prüfziffer stimmt nicht).")
    user = current_user(request)
    with db.conn() as c:
        ok = (rate_ok(c, f"produkt-nutzer:{user['id']}", *LIMIT_USER) if user
              else rate_ok(c, f"produkt-ip:{client_ip(request)}", *LIMIT_IP))
    if not ok:
        raise ApiError(429, "rate_limited", "Zu viele Produktabfragen. Bitte später erneut versuchen.")
    return JSONResponse(lookup(gtin), headers={"Cache-Control": "no-store"})
