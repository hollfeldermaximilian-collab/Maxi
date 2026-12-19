# F-PORTFOLIO – Portfolio, Steuern, Risiko (Pflichtenheft Kap. 14, 15)

## Module (`packages/core/mi`)

| Modul | Inhalt |
|---|---|
| `models_portfolio.py` | `TaxRule` (datierte Steuerregeln), `PortfolioImportFile` (Rohinhalt eines Imports) |
| `portfolio/ledger.py` | Reine Buchhaltung (Decimal): FIFO-Partien, Durchschnittskosten, Realisierungen, Erträge, Kasse, externe Zahlungen, implizite Einzahlungen |
| `portfolio/service.py` | Bestände mit Bewertung (Kurs × aktueller Devisenkurs), Übersicht, Allokationen, Korrelation |
| `portfolio/performance.py` | Tageswerte, zeitgewichtete Rendite (TWR), XIRR, Benchmark |
| `portfolio/tax.py` | Steuerschätzer Abgeltungsteuer (Schätzung, keine Steuerberatung) |
| `portfolio/csv_import.py` | CSV-Import: Kodierung, Trennzeichen, Dezimalkomma, Datumsformat, Mapping, Vorschau, Duplikate, Commit, Rollback |
| `portfolio/insights.py` | Klumpenrisiko-Hinweise (Einzelposition > 20 %, Sektor > 40 %, Fremdwährung > 50 %, Korrelationscluster) + optionale KI-Umformulierung (nur im Job, geprüft) |
| `portfolio/journal.py` | Tagebuch mit unveränderlichem Analyse-Snapshot, Export CSV/JSON (CSV wieder importierbar) |
| `portfolio/read.py` | Vertrag `holdings(db, portfolio_id)`, `held_instrument_ids` |
| `portfolio/jobs.py` | `portfolio.daily_check` (Mo–Fr 18:15 Berlin): Klumpenrisiken als Alerts (Kategorie markt, 7 Tage Cooldown) |
| `portfolio/config.py` | settings_store „portfolio“: Schwellen, Prüfungen vor Veröffentlichung, Szenario-Überschreibungen, `llm_wording` |
| `risk/metrics.py` | `returns_stats`, `var_cvar`, `max_drawdown`, `hhi`, `liquidity_days`, `instrument_risk`, `risk_quality_factor` |
| `risk/stress.py` | 12 Szenarien (Markt −10/−20/−40, Rezession, Banken-, Immobilien-, Energiekrise, Zinsanstieg, Sektorcrash, Währungsschock, Handelskrieg, Geopolitik) |
| `risk/montecarlo.py` | ≥ 5.000 reproduzierbare Pfade (Seed), normal/Student-t/Block-Bootstrap, Rebalancing, Sparrate, Kosten |
| `risk/portfolio_risk.py` | Portfolio-Kennzahlen, VaR-Beträge, Risikobeiträge, Liquidität, FX, historische Ereignisse |
| `risk/checks.py` | Vertrag `pre_publication(db, instrument_id, position_value, portfolio_id=None)` |

## Konventionen

* `price`/`amount` in Transaktionswährung, umgerechnet mit `fx_rate` (Basis je Einheit); `fees`/`taxes` in Basiswährung.
* Geld in der API als Dezimal-String mit 2 Stellen, Stückzahlen exakt, Kurse/Devisenkurse bis 6 Stellen, Prozente als Zahl.
* Positionen ohne Kurs/Devisenkurs werden nicht mit 0 bewertet, sondern markiert (`complete=false`).
* TWR: Zahlungen zum Tagesende; Bewertung mit unbereinigten Schlusskursen (Splits als Transaktion), Benchmark bereinigt.

## API (`/v1`)

`GET|POST /portfolio`, `GET|PUT|DELETE /portfolio/{id}` (Löschen mit `confirm=<Name>`),
`GET|POST /portfolio/transactions` (Filter `portfolio_id, instrument_id, kind, from, to`, Cursor), `PUT|DELETE /portfolio/transactions/{id}` (409 `duplikat`, `allow_duplicate`),
`GET /portfolio/{id}/performance?range=&benchmark_id=`, `/allocations`, `/insights`, `/tax?year=`, `PUT /portfolio/{id}/tax-profile`,
`GET|PUT /portfolio/tax/rules`, `POST /portfolio/{id}/import/preview` (multipart `file`, optional `mapping`), `POST /portfolio/import/{batch}/commit|rollback`, `GET /portfolio/{id}/imports`,
`GET|POST /portfolio/journal`, `PUT|DELETE /portfolio/journal/{id}`, `GET /portfolio/{id}/export?format=csv|json`, `GET /portfolio/instrument/{iid}`;
`GET /risk/portfolio/{id}`, `GET /risk/scenarios`, `POST /risk/stress`, `POST /risk/montecarlo` (Depot oder eigene Annahmen), `GET /risk/instrument/{iid}`.

## Web

`/portfolio` (Reiter Übersicht, Positionen, Transaktionen – `?neu=transaktion[&instrument=ID]`, Import, Performance, Allokation, Risiko & Stresstest, Monte Carlo, Steuern, Journal; Export, Löschen),
`components/portfolio/dashboard.tsx` (Module „Portfolio“, „Portfolio-Risiko“), Slots `InstrumentPosition`, `SettingsTax` (Steuerprofil je Depot, Regeltabelle inkl. Basiszins).

## Tests

`tests/unit/portfolio/test_portfolio_{ledger,tax,risk,csv_import,performance}.py`, `tests/integration/portfolio/test_portfolio_{api,contracts}.py` (48 Tests):
Referenzportfolio (Dividende, Teilverkauf, Split, USD) centgenau – rein und über die API; TWR = Benchmark trotz Zu-/Abflüssen;
CSV idempotent (Dateihash, Dedupe-Schlüssel mit Vorkommenszähler) + Rollback + Rundreise Export→Import; Pauschbetrag (801/1.000/2.000), Verlusttöpfe, Teilfreistellung, Kirchensteuer, Vorabpauschale;
Nullvolatilität deterministisch, gleicher Seed = gleiche Simulation, Stressverlust = gewichtete Schocks; Verträge und Job.

## Grenzen / nicht umgesetzt

* Brokeranbindung (nur lesend): ohne dokumentierte Schnittstelle nicht umgesetzt – CSV-Export der Bank nutzen.
* Steuer: keine Anrechnung ausländischer Quellensteuer, keine Günstigerprüfung, keine Termingeschäfte; Krypto nur informativ (§ 23 EStG); Centbruchteile abgerundet.
* Basiszins voreingestellt 2018–2025 (BMF); **2026 fehlt bewusst** – Hinweis „Basiszins nicht hinterlegt – bitte eintragen“.
* Fondsart (Teilfreistellung) aus `instrument.meta.fund_type` oder Steuerprofil; unbekannt → 0 % mit Warnung.
* Historische Ereignisvergleiche nur mit vorhandener Historie (Survivorship-/Datenlücken möglich); Monte Carlo nimmt stabile Verteilungen an.
* Performance-Endpunkt endet am letzten Handelstag mit Schlusskurs (Intraday-Wert nur in der Übersicht).
