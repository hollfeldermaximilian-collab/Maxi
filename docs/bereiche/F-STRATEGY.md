# F-STRATEGY – Screener, Strategie-Editor, Backtester, Paper-Trading (Kap. 13, 16)

## Module
| Pfad | Inhalt |
|---|---|
| `mi/models_strategy.py` | Tabellen `strategies`, `backtest_runs`, `saved_screens`, `paper_accounts`, `paper_orders` |
| `mi/screener/fields.py` | Feldkatalog (Whitelist: Typ, Einheit, Quelle, Operatoren, DE/EN-Synonyme) |
| `mi/screener/filters.py` | Validierung `{field, op, value}` (kein freies SQL), Beschreibung, Auswertung |
| `mi/screener/engine.py` | Werte je Instrument (Stammdaten, Kurs, Score inkl. Faktoren, Technik aus Tageskerzen, Fundamentaldaten über `mi.analytics.fundamental.snapshot` → Fallback `read.latest_fundamentals` → `scores.metrics`), Filter, Sortierung, CSV |
| `mi/screener/nl.py` | Deterministischer DE/EN-Parser; optional KI-Vorschlag (`mi.ai.llm.structured`, Eingabe als untrusted) |
| `mi/strategy/rules.py` | Regelsprache: Indikatorbedingungen (SMA, EMA, RSI, MACD, Bollinger, ATR, Momentum, Hoch/Tief der *vorherigen* n, Ø-Volumen, Volatilität, Drawdown), `crosses_above/below`, Parametergrenzen, Gitter |
| `mi/strategy/indicators.py` | nutzt `mi.analytics.technical` (defensiv), sonst lokale kausale Referenz |
| `mi/strategy/backtest.py` | Tagesschleife, Engine `bt-1.0` |
| `mi/strategy/validation.py` | Sensitivität, Train/Val/Test (60/20/20), Walk-forward (expandierend), Deflated Sharpe |
| `mi/strategy/service.py` | Läufe, Versionen (`ModelVersion kind="strategy"`), Promote/Rollback |
| `mi/strategy/paper.py` | Virtuelles Depot, `submit_order(...)` (§5), Ideen-Folger |
| `mi/strategy/jobs.py` | `strategy.backtest` (OnEvent), `strategy.paper_process` (60 s), `strategy.paper_follow_ideas` (Mo–Fr 09:20/16:20 Berlin) |

## Backtest-Regeln
* Signal am Kerzenschluss *d* (kausale Indikatoren) → Ausführung frühestens zur **Eröffnung des nächsten Handelstags** mit Slippage + halbem Spread; nie zum bekannten Schluss (Test `test_execution_at_next_open_never_at_known_close`, `test_future_data_does_not_change_past_trades`).
* Fundamentaldaten nur mit `filed_at < d`; Scores nur mit `as_of < d`; KGV bei EPS ≤ 0 = nicht sinnvoll.
* Ausführung auf unbereinigten Kursen; Split → Stückzahl angepasst (nur wenn der Kurssprung in den Rohdaten sichtbar ist, sonst Zähler/Warnung); Dividenden werden gutgeschrieben (nur gleiche Währung).
* Inaktive (delistete) Titel werden einbezogen; Kursende > 5 Handelstage → Auflösung zum letzten Schluss.
* Liquidität: max. `max_adv_pct` % des Ø-Volumens der 20 *vorherigen* Tage; ohne Volumen keine Ausführung (abschaltbar).
* Indexuniversum = nur aktuelle Mitgliedschaft → **Survivorship-Warnung** im Ergebnis.
* Indizes/Kennzahlen sind nicht handelbar (nur Benchmark). Fremdwährungen über FX-Instrumente; fehlt FX → Titel ausgeschlossen (sichtbar).
* Kennzahlen: Rendite, CAGR, Volatilität, Sharpe, Sortino, max. Drawdown, Calmar, Trefferquote, Profit-Faktor, Turnover p. a., Exposure, Alpha/Beta/TE/IR, Gebühren. Baselines: Benchmark-Buy&Hold, gleichgewichtetes Buy&Hold.
* Negative Ergebnisse / Underperformance erzeugen sichtbare Warnungen; fehlgeschlagene Läufe werden mit Fehler gespeichert.
* Läufe unveränderlich, `config_hash` + `data_fingerprint`; gleicher Hash + gleiche Daten → Vergleich des Ergebnis-Digests (`reproduction.identical`).

## Champion/Challenger
Jede Konfigurationsänderung = neue Version (Status `challenger`). `POST /strategies/{id}/promote {version_id, confirm:true, note}` nur mit abgeschlossenem Lauf der Version und – falls Champion existiert – Lauf des Champions mit identischem Vergleichsschlüssel (Universum, Zeitraum, Benchmark, Kosten, Kapital, Liquidität). Vergleich + Begründung werden in `ModelVersion.comparison` dokumentiert, Audit `strategy.promote`. `rollback` stellt den vorherigen Champion samt Konfiguration wieder her (Audit). Kein Job verändert Strategien.

## API (/v1)
`GET /strategies/meta`, `POST /strategies/validate`, `GET|POST /strategies`, `GET|PATCH|DELETE(archiv) /strategies/{id}`, `POST /strategies/{id}/promote`, `POST /strategies/{id}/rollback`, `POST /backtests` (201 synchron bis 120 000 Instrument-Tage×Varianten, sonst 202 `{job_id, run_id}`; `force_async`, `kind=validierung`, `align_with_run_id` für Vergleichsläufe), `GET /backtests`, `GET /backtests/{id}`, `GET|POST /paper/portfolios`, `GET|PATCH /paper/portfolios/{id}`, `POST|GET /paper/orders`, `POST /paper/orders/{id}/cancel`, `POST /paper/follow-ideas/run`, `GET /paper/history/{id}`, `GET /screener/fields`, `POST /screener/parse`, `POST /screener/run` (Cursor-Paginierung), `GET|POST /screener/saved`, `GET|PATCH|DELETE /screener/saved/{id}`, `GET /screener/export?saved_id=|definition=` (CSV `;`, Dezimalkomma, UTF-8-BOM, Stand-Zeile).

## Paper-Trading
Market/Limit; Fill zum nächsten gültigen Kurs (Brief/Geld, sonst ± halber Spread) + Slippage + Gebühren (fix + bp). Ablehnung bei: kein Kurs, keine Quelle, veraltetem Kurs, fehlendem FX, Cash, Bestand, Lotgröße (`meta.lot_size`, Aktien ganzzahlig, Krypto 1e-8), Index. Kurs mit Status `schluss` → Order `wartend`, Ausführung erst mit Kurs **nach** Ordererteilung; Gültigkeit 5 Tage. Buchung als `Transaction(source="paper")`. Ideen-Folger: aktive Ideen der Listen `list_kinds`, Größe via `mi.scoring.calculator.position_size` (Fallback Kap.-10-Formel), Ausstieg bei Rückzug/Ablauf/Stop/Ziel; idempotent.

## Web
`/strategien` (Editor, Ergebnis mit Equity vs. Benchmark, Drawdown, Kennzahlen, Baselines, Trades, Train/Val/Test, Walk-forward, Sensitivität, Deflated Sharpe, Warnungen, Reproduzierbarkeit; Läufe; Versionen mit Freigabe-/Rollback-Dialog; Tab Musterdepot), `/screener` (NL-Vorschau + Bestätigen, Filterbaukasten, Ergebnistabelle, gespeicherte Screens, CSV). Übersicht-Module `strategy.paper`, `strategy.backtests`.

## Tests
`tests/unit/strategy` (47) und `tests/integration/strategy` (6), ohne Netzwerk: Lookahead, Zukunftsdaten-Unabhängigkeit, negative Ergebnisse, Determinismus, Split/Dividende, Delisting, Liquidität, PIT-Fundamentaldaten/Scores, Survivorship, Validierung/DSR, Reproduzierbarkeit, Promote/Rollback (umkehrbar), NL-Parser inkl. Ablehnung unbekannter Felder/SQL, Whitelist, Screener-FX/fehlende Werte/CSV, Paper-Ablehnungen, Markt geschlossen → wartend, Positionsgröße (5 000 / 1 % / 100 / 95 → 10 Stück), API-Abläufe.

## Grenzen / offen
* Nur Tageskerzen; keine Intraday-Backtests, keine Leerverkäufe/Hebel.
* Historische Indexzusammensetzungen fehlen (Survivorship-Bias nur gewarnt, nicht behoben).
* Fundamental-Einheiten: `pct`/`%` = Prozentpunkte, `ratio`/ohne Einheit bei |x| ≤ 1,5 = Anteil (×100) – Annahme.
* NL-Parser: deutsche „Billion“ = 10¹², englisch „billion“ = 10⁹; USD-Beträge werden nur mit FX-Kurs umgerechnet.
* Screener rechnet Technik/Fundamental je Anfrage (kein Cache), Universum max. 3 000 Titel.
* Keine Broker-Anbindung (Paper ausschließlich virtuell).
