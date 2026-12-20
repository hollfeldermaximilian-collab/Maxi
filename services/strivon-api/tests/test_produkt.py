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
