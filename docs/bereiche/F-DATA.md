# F-DATA – Datenanbindung, Normalisierung, Instrumentenstamm

Pflichtenheft Kap. 03, 04, 17 · Quellenmatrix: [`docs/DATENQUELLEN.md`](../DATENQUELLEN.md).
Grundsatz: **niemals Daten erfinden**. Fehlende Werte bleiben fehlend, ohne Quelle kein Live-Status,
widersprüchliche/unplausible Werte gehen in die Quarantäne und fließen nicht in Analysen ein.

## Module
| Pfad | Inhalt |
|---|---|
| `mi/providers/base.py` | `HttpProvider`, Rate-Limiter, Retry/Backoff (429 → `RateLimited`, `Retry-After`), Circuit-Breaker über `mi.ops.circuit`, Nutzungszähler (`usage`, inkl. `add_units` für Kontingente), `mask_secrets` (Schlüssel in Fehlertexten → `***`) |
| `mi/providers/registry.py` | Entitlements je Anbieter (Datenarten, Verzögerung je Segment, Historie, Limits, Kosten, Lizenz, Nutzungsrechte, getestet) |
| `mi/providers/*.py` | finnhub, alphavantage, twelvedata, fmp, polygon, coingecko, fred, ecb, bundesbank, sec, rss, podcasts, youtube, reddit, yahoo_public (Opt-in) – je Adapter reine `parse_*`-Funktionen + Abruffunktionen |
| `mi/data/settings.py` | Einstellungen `data` (Prioritäten, Toleranzen, Ausreißerschwellen, Demo-Modus, Batchgrößen) |
| `mi/data/validate.py`, `normalize.py` | Schema-/Preis-/Zeit-/Währungsprüfungen, Duplikate/Reihenfolge, ISIN-Prüfziffer; Untereinheiten (GBp, ILA, ZAc, USX), UTC-Normalisierung, Handelstag je Börsen-Zeitzone |
| `mi/data/store.py` | zentrale Schreibwege: `upsert_quote`, `upsert_bars`, `upsert_corporate_actions`, `recompute_adjusted`, `upsert_fundamentals`, `upsert_profile`, `rename_symbol`, Quarantäne, Provenienz, `refresh_derived` |
| `mi/data/calendar.py` | `market_state` (unverändert) + `session_phase`, `holidays`, `venue_info`, `session_close_utc`, `expected_sessions` |
| `mi/data/universe.py` | `ensure_instruments(db)` (idempotent), Handelsplätze, Indizes, ETF-Proxys, Rohstoffe, Zinsen, FX, Krypto |
| `mi/data/ingest.py`, `jobs.py` | Abruflogik mit Rückfall und 15 Jobs |
| `mi/data/demo.py` | Demo-Modus (synthetisch, getrennt) |
| `mi/data/metrics.py` | Kennzahlenkatalog |
| `mi_api/routers/search.py`, `data.py` | API |
| `apps/web/components/data/*` | `AdminDataSources`, `InstrumentProvenance` |

## Endpunkte (alle angemeldet; Schreibzugriffe Admin + CSRF + Audit)
| Methode | Pfad | Zweck |
|---|---|---|
| GET | `/v1/search?q=&limit=&asset_class=&remote=` | Ticker/ISIN/Name, Präfix und unscharf (Tippfehler); `remote=true` fragt aktive Anbieter-Suchen |
| GET | `/v1/data/sources` | Anbieter mit Entitlements, aktiv/konfiguriert, Schlüssel nur „gesetzt“+Herkunft, Nutzung heute/7 T., 429-Zähler, Circuit, YouTube-Kontingent |
| – | (entfernt) | Quelle an/aus nur noch per `python -m mi_api.ops_cli source-enable|source-disable NAME` (Admin-Bereich nur lesend) |
| GET | `/v1/data/entitlements` | Matrix Anbieter × Datenart |
| GET/PUT | `/v1/data/config` | Prioritäten, Overrides, Top-N Krypto, Backfill-Jahre, YouTube-Tageskontingent, Demo-Modus (validiert) |
| GET | `/v1/data/quarantine?status=open|resolved|all&instrument_id=&kind=` | Quarantäne (Seiten) |
| – | (entfernt) | Quarantäne entscheiden nur per `python -m mi_api.ops_cli quarantine-resolve ID accept|reject` |
| GET | `/v1/data/instruments/{id}/provenance` | Kursquelle, Lizenz, Verzögerung, Kerzenbestände, Symbole, Kapitalmaßnahmen, offene Quarantäne |
| GET | `/v1/data/status` | Instrumente, Frische-Verteilung, offene Quarantäne, aktive Quellen |
| – | (entfernt) | Instrument anlegen nur per `python -m mi_api.ops_cli instrument-add SYMBOL` – nur nach Bestätigung durch eine aktive Quelle (sonst 422), Börsencode → MIC, Backfill wird eingereiht |
| POST | `/v1/data/backfill/{id}?years=` | Backfill einreihen |
| GET | `/v1/data/social/youtube/channels?q=` | Kanal per @Handle/ID/URL (1 Einheit) oder Suche (100 Einheiten) |
| POST | `/v1/data/social/test` | Quelle testen (YouTube-Kanal, Podcast-/RSS-Feed, Subreddit) |
| GET | `/v1/data/quotes/{id}/raw` | Diagnose: gespeicherter Kurs mit Provenienz |

## Jobs
| Job | Plan | Inhalt |
|---|---|---|
| `data.seed_universe` | 05:15 Berlin | Stamm + Handelsplätze/Feiertage (2 J.) |
| `data.quotes_core` | 30 s (`quotes_core`) | Indizes, FX, Rohstoffe, Zinsen, Volatilität |
| `data.quotes_universe` | 180 s | rotierende Aktien/ETF-Batches (nur offene Märkte oder fehlender Schluss) |
| `data.quotes_refresh` | Ereignis | sofortige Kurse für `instrument_ids` |
| `data.crypto` | 30 s | CoinGecko Top N + Gesamtmarkt (`data:crypto_global`) |
| `data.daily_bars` | stündlich | Backfill + inkrementell + Lückenprüfung |
| `data.backfill_instrument` | Ereignis | Historie, Kapitalmaßnahmen, Fundamentaldaten, Kurs |
| `data.intraday_bars` | 5 Min. (Handelszeit) | Intraday für Leitindizes/Favoriten |
| `data.fundamentals` | 150 s | rotierende Fundamentaldaten (SEC → FMP → Finnhub → AV) |
| `data.corporate_actions` | 06:40 | Splits/Dividenden, Neuberechnung `adj_close` |
| `data.fx_reference` | stündlich | EZB-Referenzkurse (Veröffentlichung ca. 16:00 MEZ) und daraus berechnete Kreuzkurse |
| `data.rates_reference` | stündlich | US-Renditen als Tageswerte der Fed (H.15 über FRED, gemeinfrei), nur ohne aktive Marktquelle |
| `data.enrich_profiles` | 6 h | Profile/Sektoren |
| `data.quality_check` | stündlich | Lücken, veraltete Kurse → Alarm `daten` |
| `data.usage_flush` | 60 s | Nutzungszähler → `api_usage` |
| `data.demo_tick` | 30 s | nur im Demo-Modus |

Nach neuen Kursen reihen die Kursjobs `alerts.evaluate_instruments` mit den betroffenen IDs ein (Wunsch F-ALERTS).
Im Demo-Modus pausieren alle echten Abrufe.

## Regeln (Auszug)
* **Ausführung unbereinigt, Renditen bereinigt:** `close` = gehandelter Kurs, `adj_close` = rückwirkend um
  Splits (und Dividenden, sofern bekannt) bereinigt. Neuer Split → `recompute_adjusted` + erneute Prüfung der Quarantäne.
* **Verspätete Ticks** überschreiben nie neuere Kurse; gleiche Quelle/gleiche Zeit → `unchanged`.
* **Quellenkonflikt** (zeitgleich, außerhalb Toleranz je Anlageklasse) → Quarantäne, Kurs bekommt Flag `konflikt:<anbieter>`.
* **Ausreißer** (Sprung über Schwelle ohne Kapitalmaßnahme) → Quarantäne.
* **Revisionen:** gleiche Quelle, anderer Wert → `revision+1`, Flag `revidiert`; Fundamentaldaten point-in-time
  (früheste Einreichung, Restatements als weitere Zeile).
* **Tickerwechsel:** `instrument_symbols.valid_to = Stichtag−1`, neues Symbol ab Stichtag, Kapitalmaßnahme `ticker_change`,
  `meta.previous_tickers`.
* **ISIN** nur bei gültiger Prüfziffer und eindeutig. Marktkapitalisierung nur vom Anbieter oder aus Kurs × gemeldeter
  Aktienanzahl (frisch), `avg_volume_20d` nur aus 20 vollständigen eigenen Tageskerzen.
* **Demo** (`provider=synthetic`, `license=demo`, Ticker `DEMO-…`) und Echtdaten werden technisch getrennt (`_demo_guard`).
* **Datenfehler** → `raise_alert(category="daten")` (Quarantäne, Anbieterfehler, Datenqualität).

## Ticker-Konventionen
Aktien/ETF: Yahoo-Stil (`SAP.DE`, `AAPL`, `BRK-B`, `NOVO-B.CO`); Indizes `^GDAXI` usw. mit `meta.index_code`
(DAX, MDAX, SDAX, TDXP, SPX, NDX, COMP, DJI, RUT, MSCIW, SX5E, SXXP, UKX, CAC, N225, HSI, SENSEX …); ETF-Proxys mit `meta.proxy_for`;
FX `EURUSD` (asset_class `fx`, MIC `FX`); Krypto `BTC-EUR` (MIC `CRYPTO`); Rohstoffe `GC=F` mit `meta.contract`,
`meta.unit`, `meta.category` (Edelmetall/Energie/Industriemetall/Agrar); Zinsen `^TNX` usw. (asset_class `rate`,
`meta.unit` „Prozent (Rendite)“). Anbieter-Symbole stehen in `instrument_symbols` (mit Gültigkeit).

## Qualitäts-Flags
`konflikt:<anbieter>`, `inoffiziell`, `quelle_gewechselt`, `market_cap_anbieter`, `untereinheit_umgerechnet`,
`revidiert`, `split_bereinigt`, `adj_berechnet`, `unvollstaendig`, `referenzkurs`, `manuell_freigegeben`.

## Kennzahlenkatalog
`mi/data/metrics.py` (deutsche Bezeichnungen, Einheit, Gruppe): GuV (revenue, gross_profit, operating_income, ebitda,
pretax_income, income_tax, interest_expense, depreciation, net_income, eps_basic, eps_diluted, shares_diluted),
Bilanz (total_assets, total_liabilities, total_equity, cash, total_debt, net_debt, long_term_debt, shares_outstanding),
Cashflow (operating_cash_flow, capex, fcf, dividends_paid, dividends_per_share), Markt-/Bewertungskennzahlen (pe_ttm,
pb, ps, roe, margins, beta, dividend_yield …). Unbekannte Kennzahlen werden verworfen, nie umbenannt geraten.

## Tests
* `tests/unit/data/test_parsers.py` – Parser je Adapter (FRED inkl. Vintages, EZB, Bundesbank, SEC companyfacts/Form 4/13F,
  RSS, Podcasts, Newsletter, YouTube inkl. Kontingent, Reddit, CoinGecko, Yahoo-Split), HTTP 429 mit Retry (respx).
* `tests/unit/data/test_store.py` – verspäteter Tick, widersprüchlicher Kurs, Ausreißer/Zukunft/Währung, Split +
  Neuberechnung + Quarantäne-Neuprüfung, Revision, Tickerwechsel, fehlende Kennzahl, ISIN, Demo-Trennung, Kalender, Stamm.
* `tests/integration/data/test_data_routers.py`, `test_jobs.py` – API und Jobs Ende-zu-Ende.
* `tests/integration/data/test_live.py` – `@pytest.mark.live` (CoinGecko, FRED, EZB, Yahoo-Opt-in).
* Fixtures: `tests/fixtures/data/` (synthetisch, siehe README dort).
Stand: 49 bestanden, 4 Live-Tests übersprungen; Live-Lauf: 3/4 bestanden (FRED 403 in dieser Umgebung).

## Einschränkungen / nicht erfüllt
* Aktien-, ETF-, Index- und Rohstoffkurse brauchen Anbieter-Schlüssel (oder Yahoo-Opt-in); ohne sie `keine_quelle`.
* Indizes (inkl. Benchmarks `^GDAXI`, `^GSPC`, `^STOXX50E`, `^FTSE`, `^N225`, `^HSI`) haben in den kostenlosen
  lizenzierten Tarifen meist keine Kurse; ETF-Proxys sind als solche gekennzeichnet, nie als Index ausgegeben.
* Q4-Werte werden aus SEC-Daten nicht abgeleitet (nur berichtete Perioden).
* YouTube-Kontingent wird je Prozess im Speicher gezählt (plus `api_usage`); mehrere Worker teilen es nicht exakt.
* Bundesbank, SEC, YouTube-API, Reddit, Finnhub, FMP, Twelve Data, Alpha Vantage, Polygon nur gegen Fixtures getestet
  (Hosts bzw. Schlüssel in der Testumgebung nicht verfügbar). FRED live: 403 aus dieser Umgebung.
* Börsenkalender aus `exchange_calendars` (Feiertage bis Kalenderende); Auktionszeiten aus eigener Tabelle.
* Kein Echtzeit-Streaming von Anbietern (Abfrage-Takt ≥ 30 s); Lizenzbedingungen müssen vom Betreiber geprüft werden.
* Keine Transkripte, keine Audio-/Video-Downloads; X/Twitter nicht implementiert (kostenpflichtige API).
