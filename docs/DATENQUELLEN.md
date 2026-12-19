# Datenquellen (F-DATA, Kap. 04)

Stand: 19.12.2026. Alle Angaben stammen aus der öffentlichen Dokumentation der Anbieter und **müssen mit dem
eigenen Tarif abgeglichen werden**. Sie sind in `GET/PUT /v1/data/config` → `entitlement_overrides` je Anbieter
überschreibbar (z. B. `{"finnhub": {"delays": {"US": 15}}}`). Es gibt **keine pauschale Echtzeitannahme**:
Ist eine Verzögerung unbekannt, gilt konservativ **15 Minuten**. Maschinenlesbar: `mi/providers/registry.py`,
im Admin-Bereich „Datenquellen“ bzw. `GET /v1/data/entitlements`.

Lizenzklassen: `licensed` (eigener Schlüssel, Anbieterbedingungen), `public` (amtliche/offene Daten mit
Quellenangabe), `unofficial` (inoffiziell, keine Lizenz – nur Opt-in), `demo` (synthetisch).
Rangfolge bei Widersprüchen: licensed > public > unofficial; gleichrangige Widersprüche → Quarantäne.

## Matrix Anbieter × Datenart

| Anbieter | Schlüssel | Kurse | Tageskerzen | Intraday | Fundamentaldaten | Profil | Kapitalmaßn. | News/Medien | Makro/FX | Sonstiges |
|---|---|---|---|---|---|---|---|---|---|---|
| Finnhub | `FINNHUB_API_KEY` (Pflicht) | US 0 Min., sonst 15 | nur Bezahltarif | – | ✓ (Kennzahlen, Aktienanzahl) | ✓ | – | ✓ (allg./Firma) | – | Termine, IPO, Insider, Peers, Suche |
| Alpha Vantage | `ALPHAVANTAGE_API_KEY` | Tagesende | ✓ (Free: 100 Tage) | – | ✓ (Overview) | ✓ | – | – | FX-Tageswerte | – |
| Twelve Data | `TWELVEDATA_API_KEY` | US/EU 15, FX/Krypto 0 | ✓ | ✓ | – | – | – | – | – | Suche |
| FMP | `FMP_API_KEY` | 15 Min. | ✓ | – | ✓ (GuV/Bilanz/CF) | ✓ | ✓ (Kalender) | – | – | Termine, Dividenden-/Split-Kalender, Suche |
| Massive (Polygon) | `POLYGON_API_KEY` | Free: nur Vortagesschluss | ✓ (≈2 J., unbereinigt) | – | – | ✓ | ✓ (Splits/Dividenden) | – | – | – |
| CoinGecko | optional `COINGECKO_API_KEY` | ≈1 Min. | ✓ (≤365 T.) | – | – | – | – | – | – | Gesamtmarkt (`data:crypto_global`) |
| FRED | optional `FRED_API_KEY` | – | – | – | – | – | – | – | ✓ (CSV ohne Schlüssel; Vintages nur mit Schlüssel) | – |
| EZB Data Portal | – | – | Referenzkurse (14:15 MEZ) | – | – | – | – | – | ✓ (SDMX, EUR-Referenzkurse) | – |
| Bundesbank | – | – | – | – | – | – | – | – | ✓ (SDMX-CSV) | – |
| SEC EDGAR | `SEC_USER_AGENT` (Name + E-Mail, Pflicht) | – | – | – | ✓ (XBRL companyfacts, point-in-time, Restatements) | – | – | – | – | Form 4 (Insider), 13F, Einreichungen |
| RSS (Herausgeber) | – | – | – | – | – | – | – | ✓ (Titel, Anreißer, Link) | – | – |
| YouTube | optional `YOUTUBE_API_KEY` | – | – | – | – | – | – | ✓ Videos (Metadaten) | – | Kanal-RSS ohne Schlüssel |
| Podcasts/Blogs/Newsletter | – | – | – | – | – | – | – | ✓ (Feed-Metadaten) | – | – |
| Reddit (optional, Standard aus) | `REDDIT_CLIENT_ID` + `REDDIT_CLIENT_SECRET` | – | – | – | – | – | – | ✓ Forum (nur lesend) | – | – |
| Yahoo Finance (inoffiziell) | – (Opt-in `ENABLE_YAHOO_PUBLIC`) | US 0, sonst 15 | ✓ | ✓ (7–60 T.) | ✓ (GuV/Bilanz/CF, Aktienanzahl) | – | ✓ | – | – | Suche |
| X / Twitter | – | **kostenpflichtige API, nicht implementiert** | | | | | | | | |

## Details je Anbieter

| Anbieter | Historie | Limits | Kosten | Lizenz / Nutzungsrechte | Getestet |
|---|---|---|---|---|---|
| Finnhub | Kennzahlen mehrjährig; Kerzen nur bezahlt | 60/Min. (Free) | Free; international kostenpflichtig | licensed – persönliche, nicht-kommerzielle Nutzung | Fixture |
| Alpha Vantage | 20+ J. (Premium), Free „compact“ | 25/Tag (Free) | Free stark limitiert | licensed | Fixture |
| Twelve Data | tarifabhängig | 8 Credits/Min., 800/Tag (Basic) | Basic frei (US, FX, Krypto) | licensed – private Nutzung | Fixture |
| FMP | mehrjährig; Free eingeschränkt | 250/Tag (Free) | Starter/Premium kostenpflichtig | licensed – persönliche Nutzung | Fixture |
| Massive (Polygon) | Free ≈2 J. Tagesaggregate | 5/Min. (Free) | Echtzeit/verzögert kostenpflichtig | licensed – nicht-professionell | Fixture |
| CoinGecko | ≤365 T. (öffentlich/Demo) | ≈5–15/Min. öffentlich | frei | public – Quellenangabe „Data provided by CoinGecko“ | **Live ✓** |
| FRED | vollständig | 120/Min. (API) | frei | public – Quellenangabe, Rechte Dritter je Reihe | Fixture; Live-Test: HTTP 403 in dieser Umgebung (siehe unten) |
| EZB | vollständig | kein veröffentlichtes Limit | frei | public – Wiederverwendung mit Quellenangabe | **Live ✓** |
| Bundesbank | vollständig | kein veröffentlichtes Limit | frei | public – Quellenangabe | Fixture |
| SEC EDGAR | XBRL ab 2009 | ≤10/s (Fair Access) | frei | public – User-Agent mit Kontakt Pflicht | Fixture |
| RSS | aktuelle Feed-Einträge | je Feed alle 2–5 Min. | frei | public – nur Überschrift, Anreißer, Link | Fixture |
| YouTube | API: beliebig; Kanal-RSS: 15 neueste | 10 000 Einheiten/Tag; **search = 100**, videos/channels/playlistItems = 1; Reserve 1 000 Einheiten | frei im Standardkontingent | licensed – nur Metadaten, keine Transkript-Scraper, keine Downloads | Fixture |
| Podcasts/Blogs | Feed-Einträge | je Feed alle 15–60 Min. | frei | public – nur Metadaten, keine Audio-Downloads | Fixture |
| Reddit | ≈1000 Beiträge je Sortierung | ≈100/Min. je OAuth-Client | frei (nicht-kommerziell) | licensed – nur lesend, eindeutiger User-Agent | Fixture |
| Yahoo (inoffiziell) | Jahrzehnte (Tag), 7–60 T. (Intraday) | unbekannt; konservativ 90/Min. | frei | **unofficial** – keine Lizenz, keine Gewähr; nur Opt-in, nur Endpunkte ohne Crumb/Cookie | **Live ✓** (Opt-in-Test) |
| X / Twitter | – | – | Basic/Pro kostenpflichtig | X Developer Agreement | nicht implementiert |

### Live-Testlauf (19.12.2026, `MI_LIVE_TESTS=1`, `tests/integration/data/test_live.py`)
* CoinGecko Märkte + Gesamtmarkt: bestanden.
* EZB Referenzkurse (USD/GBP/CHF) + HVPI-Reihe: bestanden.
* Yahoo (nur im Test freigeschaltet): bestanden; Cent-notierte Futures (z. B. `ZW=F`) melden Währung **`USX`** →
  wird auf USD ÷ 100 normalisiert (Flag `untereinheit_umgerechnet`).
* FRED `fredgraph.csv`: **HTTP 403** aus dieser Ausführungsumgebung (Proxy/Anbieter-Sperre); nicht als live
  bestätigt. Mit `FRED_API_KEY` wird die offizielle API (`api.stlouisfed.org`) verwendet – Host muss erreichbar sein.

## Was ohne Schlüssel funktioniert
* **CoinGecko** (Krypto-Kurse, Gesamtmarkt), **EZB** (EUR-Referenzkurse als `referenzkurs`, Makroreihen),
  **FRED-CSV** (aktueller Datenstand), **Bundesbank**, **RSS/Podcasts/Blogs**, **YouTube-Kanal-RSS**.
* Öffentlich sichtbar ohne Konto (Stand Dez. 2026, live geprüft):
  * **Devisen:** 13 EUR-Paare als EZB-Referenzkurs (`referenzkurs`), 5 Kreuzkurse (z. B. USD/JPY = EUR/JPY ÷ EUR/USD)
    daraus berechnet (`berechnet`); Job `data.fx_reference` stündlich.
  * **US-Renditen** (^IRX, ^FVX, ^TNX, ^TYX): Tageswerte der Fed (H.15: DGS3MO, DGS5, DGS10, DGS30) als `tageswert`,
    Lizenz `public_domain`; Job `data.rates_reference` stündlich, nur ohne aktive Marktquelle.
  * **Deutschland** (EZB): HVPI `HICP/M.DE.N.000000.4D0.ANR`, Arbeitslosenquote `LFSI/M.DE.S.UNEHRT.TOTAL0.15_74.T`,
    BIP `MNA/Q.Y.DE.W2.S1.S1.B.B1GQ._Z._Z._Z.XDC.LR.GY`, Rendite Bundesanleihen 10 J. `IRS/M.DE.L.L40.CI.0000.EUR.N.Z`
    (Monatsdurchschnitt); **€STR** `EST/B.EU000A2X2A25.WT`.
  * **Rohstoffe:** Spotpreise der EIA über FRED (DCOILBRENTEU, DCOILWTICO, DHHNGSP) – Marktanalyse/Makro, nicht in
    der Futures-Tabelle.
  * **Krypto:** CoinGecko mit Pflichtangabe „Data provided by CoinGecko“.
* `fredgraph.csv` sperrt schnelle Abruffolgen kurzzeitig (HTTP 403): Abstand ≥ 4 s je Abruf; gescheiterte und neue
  Reihen holt `macro.ingest_pending` alle 30 Minuten nach.
* Aktien/ETF/Indizes/Rohstoff-Futures haben ohne Schlüssel **keine lizenzierte Quelle** → Status `keine_quelle`
  (kein Live-Status ohne Quelle). Yahoo kann bewusst per `ENABLE_YAHOO_PUBLIC=true` bzw. Schalter freigegeben
  werden; Kurse sind dann als „inoffiziell“ markiert.

## Private Seite: Yahoo Finance, Nachrichten und Quellen-Check

* Im privaten Modus schaltet `mi.platform.private.apply_private_defaults()` einmalig `providers.yahoo_public` ein
  (Stufe 1) und legt zwei geprüfte YouTube-Kanäle von Nachrichtensendern (CNBC Television, Bloomberg Television – mit
  Namensprüfung des Feeds) sowie die Wirtschaftsfeeds von FAZ, SPIEGEL und n-tv an (Stufe 2). Alles bleibt in den
  Einstellungen abschaltbar und wird danach nicht erneut eingeschaltet.
* Stufe 3 ergänzt `yahoo_public` hinten in **gespeicherten** Prioritätslisten (`data.quote_priority`, `bars_priority`,
  `fundamentals_priority`); die Standardwerte enthalten es bereits.
* **Geschäftszahlen von Yahoo** (`yahoo_public.fundamentals`): öffentlicher Endpunkt
  `/ws/fundamentals-timeseries/v1/finance/timeseries/{symbol}` – ohne Anmeldung, Cookie oder Crumb (geprüft). Jahres-
  und Quartalswerte: Umsatz (`TotalRevenue`, ersatzweise `OperatingRevenue` – Yahoo liefert `TotalRevenue`, `EBITDA`
  und EPS ohne Anmeldung derzeit leer), Brutto-/operatives Ergebnis, EBITDA (`NormalizedEBITDA`), Jahresüberschuss,
  EBT, Steuern, Zinsaufwand, Abschreibungen, Aktienanzahl (`OrdinarySharesNumber`), Bilanz, Cashflow, Capex, FCF,
  Dividenden. Perioden `FY<Jahr des GJ-Endes>` und `Q<n>-<GJ>` (GJ-Ende aus den Jahreswerten). Job `data.fundamentals`:
  Werte mit Yahoo als erster Quelle in Stapeln zu 40, je Wert höchstens alle 20 Std. Bei mehreren Quellen gewinnt
  die mit Einreichungsdatum (SEC).
* **Marktkapitalisierung** = Kurs × jüngste Aktienanzahl (≤ 400 Tage, gleiche Währung wie das Instrument), nur wenn
  sie mindestens 2 % des letzten Jahresumsatzes beträgt (`store._cap_plausible`, Währung umgerechnet). Fängt Firmen
  mit mehreren Aktiengattungen ab (Berkshire: Yahoo zählt A-Aktien → B-Kurs × A-Anzahl wäre um den Faktor 1500 zu klein).
* **Abrufstapel mit Yahoo**: Werte, deren erste Quelle Yahoo ist, werden nicht in den kleinen Stapeln der
  Kontingent-Anbieter geholt (`ingest.pick_batch`): Kurse bis 400 je Lauf (20 je Anfrage), Kerzen 150 je Lauf beim
  Erststart. Schlägt jede Yahoo-Anfrage eines Abrufs fehl, wird der Fehler gemeldet statt still leer zu bleiben.
* **`malinpaulainvestieren kurse`** (Server): Prüfung in Klartext (Demo-Modus, Yahoo an/aus, Test-Abruf Apple, Werte
  mit Kurs/Chartdaten/Marktkapitalisierung, letzte Läufe der Abrufjobs) und danach Sofortabruf: alle Kurse (≈ 10 s),
  Geschäftszahlen aller Aktien (≈ 3 Min.), Chartdaten als Hintergrundjob. `--nur-pruefen` ändert nichts,
  `--yahoo-an` schaltet Yahoo ein.
* **Anzeige**: In der Oberfläche heißt die Quelle schlicht „Yahoo Finance“ – ohne Zusatz „inoffiziell“ und ohne
  eigenes Abzeichen. Intern bleibt die Lizenz `unofficial` (Lizenzschranke, Qualitäts-Flag `inoffiziell`, das
  `qualityFlagLabels` ausblendet). Der fehlende Lizenzvertrag steht nur unter Rechtliches › Quellen.
* Job `news.yahoo` (alle 10 Min., je Wert höchstens alle 30 Min., ≤ 20 Abrufe je Lauf): Yahoo-Suche mit Nachrichten je
  Aktie (Watchlist/Portfolio zuerst). Gespeichert werden nur Titel, Herausgeber, Zeit, Link. Bewertet wird der
  **Herausgeber** (`source_key = domain:<Herausgeber>`), nicht der Yahoo-Link: Agentur > Zeitung/Fachmedium >
  Pressemitteilung (Firmenangabe) > Blog (Meinung).
* `GET /v1/instruments/{id}/quellen-check` (`mi.news.quellencheck`): bis zu drei seriöse, voneinander unabhängige
  Quellen der letzten 14 Tage (Agentur, Zeitung, Fachmedium, offizielle Stelle; Seriosität hoch/mittel; je Herausgeber
  eine Meldung), mit Gründen der Einordnung, Hinweisen zum Hinterfragen, Bestätigung durch andere Herausgeber,
  getrennt davon Firmenangaben und Meinungen (Blogs, Videos), sowie die Kursquelle mit Link zu Yahoo Finance.
  Öffentlich (ohne `PRIVATE_MODE`) nur für den Inhaber.

## Priorität und Rückfall
Reihenfolgen je Segment in `data.quote_priority` / `bars_priority` / `fundamentals_priority` (Standard
Fundamentaldaten: SEC → FMP → Finnhub → Alpha Vantage). Rückfall nur bei kompatibler Semantik und Lizenz:
unbereinigte Kerzen werden nie mit bereinigten gemischt (`split_bereinigt`), EOD-Werte tragen Schlusszeit,
Referenzkurse ersetzen keinen Marktkurs.
