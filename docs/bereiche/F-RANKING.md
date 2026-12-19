# F-RANKING – Score, Ranglisten, Investmentideen, Positionsrechner, Erfolgsbilanz

Pflichtenheft Kap. 09, 10 und Teile von 16. Code: `packages/core/mi/scoring/`, `mi/models_ranking.py`,
Router `services/api/mi_api/routers/{rankings,ideas}.py`, Web `apps/web/app/(app)/ideen`, `apps/web/components/ranking/`.

## Gesamtscore (`engine.py`, `weights.py`, `factors.py`)

* `Score = Σ(w_i·s_i) / Σ(w_i)` über **verfügbare** Faktoren, `Coverage = Σ verfügbare Gewichte / Σ Gewichte`.
  Keine neutrale Imputation. Gewichte aus `settings_store["score_weights"]` (15/15/15/15/10/8/7/10/5).
* Faktor-Lieferanten werden defensiv importiert (`factors.SOURCES`); fehlend → Faktor `None` mit Grund,
  Ausnahme → Faktor fehlt, Fehler in `provider_errors`, Datenqualität sinkt. Ungültige Werte (NaN, außerhalb 0–100) → fehlend.
* Ranglistenfähig nur bei Coverage ≥ `ranking.min_coverage` (0,70), aktuellem Kurs (live/verzögert/Schluss;
  Demo nur im Demo-Modus), Liquidität ≥ `ranking.min_avg_volume_eur` (Ø Tagesumsatz in EUR) und Datenqualität ≥ 0,5.
* Getrennt ausgewiesen: Risiko (100 − Risikoqualität, sonst 60-Tage-Volatilität), Konfidenz (gewichtete
  Lieferanten-Konfidenz × Coverage), Datenqualität (0–1). Klasse nach §7. Hinweis „keine Erfolgswahrscheinlichkeit“.
* `scores.metrics`: Screener-Snapshot (Kurs, Marktkapitalisierung, Liquidität, Volatilität, `factor.<name>`,
  Faktor-Kennzahlen, Fundamentalquoten von F-INSTRUMENT samt `units`).
* Versionierung: `ModelVersion(kind="score")`, Version `s<n>`; jede Änderung von Gewichten/Ranglistenparametern →
  neue Version (Champion), vorherige `retired`; Rückkehr zu alten Parametern reaktiviert die alte Version.
  Diff in `comparison.changes`.

## Ranglisten (`lists.py`, `rankings.py`)

| Liste | Horizont | Mindestwert | Regel |
|---|---|---|---|
| top10 | 1m | 70 | Gesamtscore (Aktien, ETFs, Fonds) |
| tag | 1d | 65 | Technik .6, Nachrichten .2, Stimmung .2; Technik ≥ 60 Pflicht |
| woche | 1w | 62 | Technik .5, Stimmung .2, Nachrichten .15, Score .15 |
| langfrist | 1y | 65 | Fundament, Wachstum, Bewertung, Stabilität, Risikoqualität |
| value | 1y | 65 | Bewertung ≥ 65 |
| growth | 1y | 65 | Wachstum ≥ 65 |
| dividende | 1y | 60 | Dividendenrendite vorhanden, Ausschüttung ≤ 80 %, Stabilität/Fundament + Rendite |
| qualitaet | 1y | 65 | Fundament ≥ 65, Stabilität ≥ 60 |
| turnaround | 6m | 55 | 90-Tage-Tief ≤ 45, ≥ 10 Punkte darüber, Technik ≥ 55 |
| defensiv | 6m | 60 | defensiver Sektor oder Risikoqualität ≥ 70; Stabilität ≥ 60 |
| etf | 1y | 60 | ETFs/Fonds nach Score |
| spekulativ | 3m | 55 | Risiko ≥ 60 und (Technik ≥ 65 oder Wachstum ≥ 70) |
| verschlechterung | 1m | – | Score −8 Punkte in 7 Tagen (Warnliste, keine Ideen) |

* Schwaches Marktumfeld (technische Breite < 30 % bei ≥ 10 Werten oder Makro-Regime Bär/Rezession/Liquiditätsstress)
  hebt die Schwelle bullischer Listen um 5 Punkte. Weniger als zehn Einträge sind zulässig; Begründung in `market_context.notes`.
* Deterministisch: Sortierung (Rangwert auf 6 Stellen, Instrument-ID). Gleiche Eingaben + Version → gleiche Liste.
* Rangänderungen (`prev_rank`, Gründe „Rangänderung: …“, `market_context.dropped`) werden gespeichert;
  unveränderte Listen erzeugen keine neue Zeile.
* Sperre: Anteil veralteter Kandidaten/Scores > `ranking.critical_stale_share` (0,5) → Rangliste `locked`, ohne Einträge,
  keine Ideen/Prognosen; API liefert `last_valid`.

## Jobs (`jobs.py`)

| Job | Zeitplan | Inhalt |
|---|---|---|
| `scoring.morning_run` | Cron `30 7 * * 1-5` Europe/Berlin | Scores, Ideen-Lebenszyklus, alle Ranglisten (`publish`), Ideen, Prognosearchiv, Aufräumen |
| `scoring.compute_scores` | stündlich (`intervals.scores`), ereignisbasiert `{instrument_ids}` | Scores → stößt `build_rankings` an |
| `scoring.build_rankings` | ereignisbasiert | Ranglisten nur bei Änderung |
| `scoring.evaluate_predictions` | stündlich (`intervals.tracking`) | fällige Prognosen aller Quellen, Lebenszyklus |

## Investmentideen (`ideas.py`)

Entstehen nur im Morgenlauf aus Ranglisten (nicht „verschlechterung“) und nur bei CRV ≥ `scoring.min_crv` (1,5).
Inhalt: Kurs + Aktualität, regelbasierte These, Einstiegszone (ATR/Unterstützung aus `mi.analytics.technical.snapshot`,
sonst eigene ATR(14)), modellierte Zielspanne (0,75–1,5 σ über Horizont, begrenzt durch Widerstand), Stopspanne,
Horizont, CRV (Mitte und ungünstigster Fall), Treiber +/− (nur Kennzahlen mit Seriosität ≥
`credibility.min_score_for_signals`; Video/Social/Forum/Podcast/Blog nur als „meinung“, nie als Fakt), Quellen/Evidenz,
Invalidierung, Szenarien bull/base/bear mit Annahmen und Renditeband, Wahrscheinlichkeit nur bei validierter
Kalibrierung (sonst „nicht kalibriert“), Referenzposition. Vor Veröffentlichung `mi.risk.checks.pre_publication`;
blockierende Befunde → Status `in_pruefung`, keine Prognose. Neue Version nur bei wesentlicher Änderung (> 2 % oder
Score ±3). Status `aktiv/in_pruefung/zurueckgezogen/abgelaufen`, Verlauf in `idea_status_events`; abgeschlossene Ideen
werden nicht reaktiviert. `idea_versions` und `predictions` sind per Session-Guard unveränderlich (nur Auswertungsfelder).

## Positionsrechner (`calculator.py`)

Decimal: Risikobudget = Kapital × Risikoanteil; Stück = ⌊min(Kapital/Einstieg, Budget/(Einstieg − Stop))⌋ (FX-umgerechnet),
dann Gebühren (Kauf+Verkauf), Slippage (je Stück, beide Seiten) und Lotgröße; CRV = (Ziel − Einstieg)/(Einstieg − Stop);
nie Hebel. Abnahme 5.000 €/1 %/100/95/115 → 10 Stück, 1.000 €, 50 €, 150 €, CRV 3,00.

## Prognosearchiv und Erfolgsbilanz (`predictions.py`)

* Archiv: jede aktive Ideenversion (`source="idea"`), jede veröffentlichte Ranglistenposition einmal je Tag
  (`source="ranking"`, Erwartung outperform/underperform ggü. regionalem Benchmark), F-NEWS-Kursaussagen (`source="quelle"`).
* Auswertung generisch für jede Quelle aus `expectation`: Richtung als Text (long/up/outperform…) oder Zahl (+1/−1),
  Ziel `target_low|target|target_price`, Stop `stop_high|stop|stop_price`; unplausible Ziele (falsche Seite, Faktor > 10)
  werden ignoriert (Hinweis in `outcome.notes`). Bereinigte Tageskurse, Stop vor Ziel; ohne Ziel: Vorzeichen der
  (Mehr-)Rendite, ±0,25 % neutral. Fehlen Kurse 10 Tage nach Fälligkeit → neutral, `evaluable: false`.
* Statistik: Trefferquote mit Wilson-95 %-Intervall, Ø/Median-Rendite, Mehrrendite, Zuverlässigkeit nach Score-Klasse,
  letzte 25 Fehlschläge; Filter `source`, `list_kind`, `horizon`, Gruppierung inkl. `source_key`.
* Kalibrierung: ≥ `scoring.calibration_min_samples` (50) ausgewertete Ideen; 70/30-Zeitsplit, Brier < 0,25 und
  Abweichung ≤ 10 Pp. → „kalibriert“, sonst keine Wahrscheinlichkeit.

## API (alle Routen angemeldet)

`GET /v1/rankings` (Übersicht; `?kind=` vollständige Liste) · `GET /v1/rankings/history?kind=` · `GET /v1/rankings/{id}` ·
`POST /v1/rankings/rebuild` (Admin, 202) · `GET/PUT /v1/scores/weights` (PUT Admin, Audit, neue Version) ·
`GET /v1/scores/versions` · `GET /v1/scores/{instrument_id}` (+Verlauf) · `POST /v1/scores/{instrument_id}/recompute` ·
`GET /v1/ideas` · `GET /v1/ideas/radar` · `POST /v1/ideas/calculator` · `GET /v1/ideas/{id}` · `POST /v1/ideas/{id}/status` ·
`GET /v1/predictions` · `GET /v1/predictions/stats`. Lesefunktionen: `mi.scoring.read.latest_score`, `latest_ranking`.

## Web

`/ideen` mit Tabs Top 10 & Listen, Ideen (Detail, Versionen, Szenarien, Statuswechsel), Chancen-Radar (ScatterPlot,
Filter Horizont/Konfidenz), Positionsrechner, Erfolgsbilanz (Filter Quelle). Übersicht-Module `ranking.top10`,
`ranking.radar`, `ranking.trackrecord`. Slots `InstrumentScore`, `InstrumentIdeas`, `SettingsScoring`.
Quellen über `SourceList` (nur bei `sources.show`, sonst „Quellen (n) anzeigen“ mit Seriositäts-Badges).

## Tests

`tests/unit/ranking` (Formel, Coverage, keine Imputation, Klassen, Versionen, Listenregeln, Determinismus, < 10,
schwacher Markt, Rechner-Abnahme, Prognoseauswertung inkl. `quelle`, Unveränderlichkeit) und
`tests/integration/ranking` (Pipeline Score → Liste → Idee → Archiv, Sperre, Lebenszyklus, Risikoprüfung, API).
Lieferanten werden per monkeypatch ersetzt (`tests/fixtures/ranking/ranking_helpers.py`).

## Grenzen / offen

* Kurzfrist-Ideen (1 Tag) erreichen mit ATR-Stops selten CRV ≥ 1,5 – dann bewusst keine Idee.
* Dividendenliste braucht Dividendenrendite aus F-INSTRUMENT (`ratios.dividend_yield`, Einheit %).
* Kalibrierte Wahrscheinlichkeiten erst nach ≥ 50 ausgewerteten Ideen je Liste/Horizont.
* Benchmarks: regionale Indizes (`^GDAXI`, `^GSPC`, …) müssen als Instrumente mit Tageskursen vorhanden sein.
