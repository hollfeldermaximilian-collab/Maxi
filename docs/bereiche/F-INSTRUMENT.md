# F-INSTRUMENT – Instrument, Technik, Fundamental, Bewertung, Vergleich (Kap. 06, 07)

## Backend
| Modul | Inhalt |
|---|---|
| `mi/analytics/technical/` | Technik-Bibliothek `LIB_VERSION = "ta-1.0.0"`: `sma`, `ema` (SMA-Start), `rsi` (Wilder 14), `macd` (12/26/9), `bollinger` (20, 2, Populations-σ), `atr` (Wilder 14), `vwap` (je Sitzung, nur Intraday), `momentum` (ROC %), `fibonacci`, `support_resistance`, `trendlines`, `volume_profile` (nur 1m–1h, sonst „nicht verfügbar“), Muster-Kandidaten (Doppeltop/-boden, (inverse) SKS), Divergenzen. Parameter editierbar (`params.resolve`, Grenzen validiert). |
| `technical/timeframes.py` | 1m, 5m, 15m, 1h, 4h, 1D, 1W, 1M; Aggregation sitzungsverankert über `exchange_calendars` (4h-Kerzen ab Sitzungsbeginn, am Schluss gekappt; Woche Mo, Monat 1.). Zukunftskerzen werden verworfen, laufende Kerzen `complete=False`. |
| `technical/signals.py`, `service.py` | Signale mit Status `bestaetigt | provisorisch | aufwaermphase`; Ausbrüche nur gegen Niveaus aus Daten **vor** der Kerze; Divergenzen/Muster werden auf die Kerze gestempelt, ab der sie bekannt sind (Swing + k bzw. Bruch). `snapshot`, `overlays`, `entry_status` (5 Zustände mit deutscher Begründung, nur abgeschlossene Kerzen), `factor_score` (≥ 60 Tageskerzen: Trend 45 %, Momentum 35 %, MACD 20 %). |
| `analytics/fundamental/` | `snapshot` (Kennzahlen je Periode, Veröffentlichung, Währung, Quelle, Revision; Bank/Versicherer/REIT nur mit Daten; Profil qualitativ), `factor_scores` (fundamental/growth/valuation/stability, lineare Schwellen, je ≥ 2 Teilkennzahlen, sonst `None`), `dcf`, `dcf_defaults` (CAPM-WACC mit Beta ggü. Index, Herleitung je Annahme), `multiples` (aktuell, historisches KGV ohne Perioden vor letztem Split, Peers Branche/Sektor), `explain` (deterministische Abweichungssätze). KGV bei negativem Ergebnis „KGV nicht sinnvoll“. Währungen über `read.fx_rate`. |
| `analytics/compare.py` | ≤ 10 Werte, Total Return aus `adj_close` normiert auf 100 am gemeinsamen Start, Tabelle, Radar (`mi.scoring.read.latest_score`, sonst eigene Teilscores). |
| `instruments/service.py`, `jobs.py` | Liste/Detail/Kerzen je Zeitraum; Jobs `instruments.signals_intraday` (Intervall `technical`, nur Handelszeit), `instruments.signals_daily` (Mo–Fr 18:15/23:15 Berlin), `instruments.analyze` (Ereignis), `instruments.fundamentals` (06:40, Cache für Peers). |
| `models_instrument.py` | `technical_snapshots`, `fundamental_snapshots`, `dcf_models`. |

## API (/v1, Anmeldung erforderlich)
`GET /instruments` (asset_class, membership, sector, q, sort, Cursor) · `GET /instruments/facets` · `GET /instruments/{id}` · `GET /instruments/{id}/bars?range=1D|1W|1M|3M|6M|YTD|1Y|5Y|MAX&interval=&adjusted=` (Intraday → Tageskerzen-Fallback mit Hinweis) · `GET /instruments/{id}/technicals?timeframe=&range=&<param>=` · `GET /instruments/{id}/signals` · `GET /instruments/{id}/fundamentals` · `POST /analytics/dcf` · `GET /analytics/dcf/defaults/{id}` · `GET|POST /analytics/dcf/models`, `DELETE /analytics/dcf/models/{id}` · `GET /analytics/multiples/{id}` · `GET /analytics/compare?ids=&range=`. Ungültige Eingaben → 422 `validierung`.

## Web
`/aktien` (Mitgliedschafts-Tabs, Suche, Sektor, Sortierung, Score, Aktualität), `/instrumente/[id]` (Kopf mit Kurs/FreshnessBadge/Marktstatus, PriceChart 1D…MAX, Kerze/Linie, Overlays SMA/EMA/Bollinger/VWAP, RSI/MACD-Unterfenster, Vergleich, Niveaus, Signale, PNG/CSV-Export; Tabs Überblick/Technik/Fundamental/Bewertung (DCF-Editor, Sensitivitätsmatrix, Multiples, gespeicherte Modelle)/Profil; Fundamental/Bewertung nur für Aktien; alle §6-Slots eingebunden), `/vergleich?ids=`.

## Tests
`tests/unit/instrument` (Wilder-RSI gegen StockCharts ±0,1 und exakt gegen naive Implementierung, EMA/MACD/Bollinger/ATR/VWAP-Referenzen, Kausalität, Lookahead je Signal, unvollständige/zukünftige Kerzen, Aggregation, Einstiegsstatus, DCF per Hand, Sensitivität, Validierung, fehlende Daten, negative Gewinne, Währungen, Multiples, Vergleich, Jobs-Idempotenz), `tests/integration/instrument` (alle Endpunkte, 401, 404, 422).

## Grenzen
* Muster sind heuristische Kandidaten. Volumenprofil nur aus Intraday-Kerzen.
* ROIC/WACC nutzen 25 % Steuerquote, wenn `income_tax`/`pretax_income` fehlen (gekennzeichnet); siehe docs/requests/F-INSTRUMENT.md.
* Peer-Multiples nur aus Werten mit Fundamentaldaten in der DB; < 3 Peers wird als wenig belastbar ausgewiesen.
* Synthetische Fundamentaldaten (`mi.instruments.testing`) ausschließlich für Tests.
