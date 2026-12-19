# Bereich Märkte (F-MARKETS)

Pflichtenheft Kap. 03 und die Übersicht-Module des Bereichs. Marktdaten kommen ausschließlich über
`mi.data.read`; nichts wird geschätzt oder ergänzt. Fehlende Werte bleiben leer und werden mit Grund
ausgewiesen.

## Backend `mi/markets/`

| Modul | Inhalt |
|---|---|
| `config.py` | Einstellungen `markets` (Mindestumsatz Movers 1 Mio. €, Universen, RRG-Fenster 50/10 T., Sektorfaktor-Fenster 63 T.), Leitindex-Liste mit Ticker-Kandidaten, Handelsplätze |
| `common.py` | Referenzschluss, Veränderung, Periodenrenditen, Umsatz in EUR, Kurszeile `row_view` (QuoteView + Referenz + Aktualität) |
| `overview.py` | Leitindizes DAX, MDAX, S&P 500, NASDAQ 100, Dow Jones, MSCI World, EURO STOXX 50, FTSE 100, Nikkei 225, Hang Seng, dazu weitere Indizes und Volatilität |
| `heatmap.py` | Kachelgröße nach Marktkap./Umsatz/gleich, Farbe nach Rendite 1T/1W/1M/3M/YTD/1J, Sektoraggregation, Ausschlussliste |
| `breadth.py` | Steiger/Fallende, % über SMA 50/200, neue 52-W-Hochs/-Tiefs, A/D-Linie |
| `rotation.py` | Sektorrotation (RRG-Logik) |
| `movers.py` | Gewinner/Verlierer/Umsatzstärkste mit Mindestliquidität |
| `hours.py` | Handelszeiten, Status, nächste Öffnung/Schließung, Feiertage/verkürzte Tage (60 Tage) |
| `assets.py` | Listen je Anlageklasse, Krypto-Globalwerte, FX-Kreuzmatrix |
| `analysis.py`, `jobs.py` | regelbasierte Marktanalyse (Job `markets.analysis`, alle 15 min, Einstellung `market_analysis`) |
| `scoring.py` | `sector_factor(db, iid) -> FactorScore \| None` |

### Wichtige Definitionen

- **Referenzschluss:** (1) `quotes.reference_close` des Anbieters (`anbieter`). Fehlt er, (2) der letzte
  vollständige Tagesschluss **vor** dem Handelstag des Kurses laut Börsenkalender (`tageskerze`).
  Feiertage und Wochenenden werden übersprungen. Fehlt beides, gibt es keine Veränderung. Die Definition
  steht in jeder Zeile (`reference_definition`).
- **Index ≠ ETF:** Leitindizes werden nur aus Instrumenten mit `asset_class="index"` gebildet, in dieser
  Reihenfolge erkannt: `meta.index_code`, dann Ticker-Kandidat, dann Name. Wird kein Index gefunden, erscheint
  die Zeile als „nicht konfiguriert“ mit dem Status `keine_quelle`. Ein ETF-Ersatz wird nie verwendet.
- **Aktualität:** Jede Kurszeile trägt `freshness` (`mi.data.freshness.assess`, bewertet zum
  Auswertungszeitpunkt). Ohne Quelle gibt es keinen Live-Status. Veraltete Kurse fließen nicht in die Movers ein und sind
  in der Heatmap als `stale` markiert.
- **Periodenrendite:** Basis ist der letzte Schluss am oder vor dem Periodenbeginn, bei YTD der letzte
  Schluss vor dem 1. Januar. Bei zu kurzer Historie ist die Rendite `None`.
- **Umsatz (Liquidität):** `avg_volume_20d` oder der Mittelwert der letzten 20 Tagesvolumina (mindestens 5) × Kurs × FX in EUR. Bei
  unbekanntem Wechselkurs gilt der Umsatz als unbekannt, und der Wert wird ausgeschlossen.
- **Sektorrotation:** Gleichgewichtete Sektorkörbe werden mit dem gleichgewichteten Universum verglichen. RS = Sektor/Benchmark,
  RS-Ratio = 100·RS/SMA(RS, 50), RS-Momentum = 100·Ratio/Ratio(−10 T.). Die Quadranten liegen um 100/100:
  führend, abschwächend, nachlaufend, verbessernd. Ein Sektor braucht mindestens 3 Werte.
- **Sektorfaktor:** Score = 0,7·(50+50·tanh(Überrendite 63 T./15)) + 0,3·(50+50·tanh((RS-Ratio−100)/5)).
  Verglichen wird innerhalb der Region, sonst über alle. Konfidenz = min(1, Werte/10). Ergebnis ist `None` ohne Sektor, für Nicht-Aktien
  oder bei unter 3 Werten. Der Cache gilt 10 min.
- **Marktanalyse:** Fakten mit `Evidence` aus Indizes, VIX, Marktbreite (DAX, S&P 500), Rotation und Movers. Wird nur
  erzeugt, wenn verwertbare Daten vorliegen. Inhaltsgleiche Analysen werden über `facts_hash` dedupliziert. Das Ergebnis ist
  `Analysis(component="market", model_version="deterministisch:markets-v1")` und wird auf dem Bus `analyses` veröffentlicht.
  F-AI kann Text ergänzen.

## API (`/v1`, Login erforderlich)

`GET /markets` (Übersicht) · `/markets/universes` · `/markets/heatmap?universe=&period=&weight=` ·
`/markets/breadth?universe=&days=` · `/markets/sectors?universe=&tail=` · `/markets/movers?universe=&min_volume=&limit=`
(`min_volume` = Mindest-Tagesumsatz in EUR) · `/markets/hours` · `/markets/assets/{asset_class}` (kommagetrennt,
z. B. `bond,rate`) · `/markets/fx/matrix?currencies=` · `/markets/crypto/global` · `/markets/analysis`.
Ungültige Periode, Gewichtung oder Währung führt zu 422, eine unbekannte Anlageklasse zu 404.

## Web

Seiten: `/maerkte` mit Leitindizes (Live über `useLiveQuotes`), Analyse, weiteren Indizes/Volatilität, Heatmap mit Sektor-Drilldown,
Marktbreite, Sektorrotation, Top-Bewegungen und Handelszeiten. Dazu `/etfs`, `/krypto` (inkl. globaler Kennzahlen),
`/rohstoffe` (als Futures gekennzeichnet, mit Kontrakt und Einheit) und `/devisen-anleihen` (Kreuzmatrix, Renditen in Bp.).
Übersicht-Module: `markets.indices`, `markets.heatmap`, `markets.movers`, `markets.breadth`, `markets.rotation` und
`markets.hours` (Komponenten in `components/markets/`).

## Tests

`tests/unit/markets` (Referenzschluss inkl. Feiertag, Periodenrenditen, kein ETF-Ersatz, kein Live ohne Quelle,
Heatmap-Gewichte/Ausschlüsse, Marktbreite, Movers-Liquidität/veraltet/FX, Rotation, Sektorfaktor, Analyse und
Deduplizierung, Krypto-Normalisierung) und `tests/integration/markets` (API mit `client`). Ergebnis: 21 bestanden.
Web: `components/markets/live.test.ts` (Vitest, 2 Tests).

## Grenzen

- Auktions- sowie Vor- und Nachbörsenzeiten sind nicht modelliert; die Kalender liefern nur reguläre Sitzungen.
- Indexmitgliedschaft gilt nach aktuellem Stand, ohne historische Zusammensetzung. Breite und Rotation enthalten daher
  einen Survivorship-Bias.
- Die Rotation beruht auf gleichgewichteten Mitgliedern, nicht auf offiziellen Sektorindizes.
- Krypto-Globalwerte fallen ohne Anbieterdaten auf die Summe der erfassten Coins zurück; sie sind als „berechnet“ gekennzeichnet.
- Die Heatmap-Gesamtgröße wird bei gemischten Währungen nicht umgerechnet; Größen innerhalb eines Universums sind in der Regel
  einwährig.
