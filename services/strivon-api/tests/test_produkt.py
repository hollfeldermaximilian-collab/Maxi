from types import SimpleNamespace

import pytest
import requests

from conftest import login_email

NUTELLA = {"product_name": "Nutella", "product_name_de": "Nutella Nuss-Nougat-Creme", "brands": "Ferrero, Nutella",
           "quantity": "450 g", "serving_size": "15 g", "nutrition_data_per": "100g",
           "nutriments": {"energy-kcal_100g": 539, "proteins_100g": 6.3, "carbohydrates_100g": 57.5, "fat_100g": 30.9,
                          "saturated-fat_100g": 10.6, "sugars_100g": 56.3, "salt_100g": 0.107}}


@pytest.fixture()
def off(monkeypatch):
    from strivon_api import produkt
    calls = []
    answers = {}

    def get(url, params, headers, timeout):
        calls.append((url, params, headers))
        a = answers.get(url.rsplit("/", 1)[1].split(".")[0], {"status": 0})
        if isinstance(a, Exception):
            raise a
        return SimpleNamespace(status_code=200, json=lambda: a)
    monkeypatch.setattr(produkt.requests, "get", get)
    return SimpleNamespace(calls=calls, answers=answers)


@pytest.mark.parametrize("code,ok", [("3017620422003", True), ("3017620422004", False), ("40084015", True),
                                     ("40084016", False), ("036000291452", True), ("12345", False), ("abc", False)])
def test_pruefziffer(code, ok):
    from strivon_api.produkt import valid_gtin
    assert valid_gtin(code) is ok


def test_gefunden_normalisiert_und_zwischengespeichert(client, off):
    off.answers["3017620422003"] = {"status": 1, "product": NUTELLA}
    r = client.get("/konto/produkt/3017620422003")
    assert r.status_code == 200
    p = r.json()
    assert p == {"found": True, "gtin": "3017620422003", "name": "Nutella Nuss-Nougat-Creme", "brand": "Ferrero",
                 "quantity": "450 g", "serving_g": 15.0, "per": "100g", "kcal": 539, "protein": 6.3, "carbs": 57.5,
                 "fat": 30.9, "satfat": 10.6, "sugar": 56.3, "fiber": None, "salt": 0.11, "source": "Open Food Facts",
                 "license": "ODbL 1.0 (Datenbank), Inhalte CC BY-SA",
                 "url": "https://world.openfoodfacts.org/product/3017620422003"}
    url, params, headers = off.calls[0]
    assert url == "https://world.openfoodfacts.org/api/v2/product/3017620422003.json"
    assert "nutriments" in params["fields"] and headers["User-Agent"] == "STRIVON/1.0 (self-hosted)"
    assert client.get("/konto/produkt/3017620422003").json() == p
    assert len(off.calls) == 1  # zweiter Aufruf aus dem Zwischenspeicher


def test_fehlende_werte_bleiben_null(client, off):
    off.answers["40084015"] = {"status": 1, "product": {"product_name": "Wasser", "quantity": "1,5 l",
                                                        "nutriments": {"energy-kj_100g": 0, "fat_100g": "", "salt_100g": -1}}}
    p = client.get("/konto/produkt/40084015").json()
    assert p["per"] == "100ml" and p["kcal"] == 0 and p["fat"] is None and p["salt"] is None and p["protein"] is None
    assert p["brand"] is None and p["serving_g"] is None


def test_nicht_gefunden_und_upc(client, off):
    p = client.get("/konto/produkt/036000291452").json()
    assert p["found"] is False and p["gtin"] == "036000291452"
    assert [c[0].rsplit("/", 1)[1] for c in off.calls] == ["036000291452.json", "0036000291452.json"]


def test_ungueltig_und_nicht_erreichbar(client, off):
    assert client.get("/konto/produkt/3017620422004").json()["code"] == "gtin"
    off.answers["4006381333931"] = requests.ConnectionError("weg")
    r = client.get("/konto/produkt/4006381333931")
    assert r.status_code == 503 and r.json()["code"] == "unavailable"


def test_mengenbegrenzung_ohne_und_mit_anmeldung(client, off, monkeypatch):
    from strivon_api import produkt
    monkeypatch.setattr(produkt, "LIMIT_IP", (2, 3600))
    monkeypatch.setattr(produkt, "LIMIT_USER", (3, 3600))
    codes = [client.get("/konto/produkt/40084015").status_code for _ in range(3)]
    assert codes == [200, 200, 429]
    login_email(client, "a@example.org")
    codes = [client.get("/konto/produkt/40084015").status_code for _ in range(4)]
    assert codes == [200, 200, 200, 429]


def test_upce_gtin14_und_varianten():
    from strivon_api.produkt import canonical, expand_upce, valid_gtin, variants
    assert expand_upce("04252614") == "042100005264" and valid_gtin("042100005264")
    assert expand_upce("04252615") is None and expand_upce("40084015") is None
    assert canonical("0425261-4") == "042100005264"  # UPC-E von kleinen Packungen (z. B. Süßigkeiten)
    assert canonical("40084015") == "40084015"  # EAN-8 bleibt
    assert canonical("04006381333931") == "4006381333931"  # GTIN-14 mit führender 0
    assert canonical("4006381333932") is None
    assert variants("036000291452") == ["036000291452", "0036000291452"]
    assert variants("0036000291452") == ["0036000291452", "036000291452"]
    assert variants("40084015") == ["40084015", "0000040084015"]
    assert variants("4006381333931") == ["4006381333931"]


def test_upce_sucht_als_upc_a(client, off):
    off.answers["0042100005264"] = {"status": 1, "product": {"product_name": "Kaugummi", "quantity": "14 g",
                                                             "nutriments": {"energy-kcal_100g": 160}}}
    p = client.get("/konto/produkt/04252614").json()
    assert p["found"] is True and p["gtin"] == "042100005264" and p["kcal"] == 160
    assert [c[0].rsplit("/", 1)[1] for c in off.calls] == ["042100005264.json", "0042100005264.json"]


def test_portion_kj_und_getraenk(client, off):
    # nur pro Portion angegeben → mit Portionsgröße auf 100 g umgerechnet
    off.answers["4006381333931"] = {"status": 1, "product": {
        "product_name": "Schokoriegel", "quantity": "4 x 30 g", "serving_quantity": 30,
        "nutriments": {"energy-kcal_serving": 150, "proteins_serving": 1.5, "fat_serving": 7.2}}}
    p = client.get("/konto/produkt/4006381333931").json()
    assert p["kcal"] == 500 and p["protein"] == 5.0 and p["fat"] == 24.0 and p["per"] == "100g"
    # Energie nur als „energy_100g“ (kJ); Getränk ohne Mengenangabe an der Kategorie erkannt
    off.answers["5000112637922"] = {"status": 1, "product": {
        "product_name": "Milch 1,5 %", "categories_tags": ["en:dairies", "en:milks"],
        "nutriments": {"energy_100g": 197, "energy_unit": "kJ", "proteins_100g": 3.4}}}
    p = client.get("/konto/produkt/5000112637922").json()
    assert p["kcal"] == 47 and p["per"] == "100ml" and p["protein"] == 3.4
    # Werte „wie verkauft“ bei Tabelle pro 100 g
    off.answers["40084015"] = {"status": 1, "product": {
        "product_name_en": "Gummy bears", "nutrition_data_per": "100g", "quantity": "200 g",
        "nutriments": {"energy-kcal": 343, "sugars": 46}}}
    p = client.get("/konto/produkt/40084015").json()
    assert p["name"] == "Gummy bears" and p["kcal"] == 343 and p["sugar"] == 46.0


def test_alter_fehltreffer_wird_neu_gefragt(client, off):
    import json
    from strivon_api import db
    with db.conn() as c:
        c.execute("""INSERT INTO produkt_cache(gtin, body, fetched_at) VALUES (%s, %s, now())
                     ON CONFLICT (gtin) DO UPDATE SET body = excluded.body, fetched_at = now()""",
                  ("4006381333931", json.dumps({"found": False, "gtin": "4006381333931"})))
    off.answers["4006381333931"] = {"status": 1, "product": {"product_name": "Gefunden",
                                                             "nutriments": {"energy-kcal_100g": 100}}}
    assert client.get("/konto/produkt/4006381333931").json()["found"] is True
    assert len(off.calls) == 1
