# F-MACRO – Wirtschaft, Marktregime, Stimmungsradar, Institutionelle, Kalender, Berichte

## Dateien
| Pfad | Inhalt |
|---|---|
| `packages/core/mi/models_macro.py` | `macro_snapshots`, `institutional_holdings`, `insider_transactions`, `reports` (unveränderlich, ORM-Sperre) |
| `packages/core/mi/macro/` | `catalog` (Serienkatalog), `ingest` (Vintages), `read` (point-in-time, Revisionen, Zinskurven), `marketdata`, `regime`, `sentiment`, `events` (Kalender), `institutional`, `dashboard`, `settings` (`macro`), `jobs` |
| `packages/core/mi/reports/` | `builder` (Perioden, Abschnitte, Abendvergleich, KI-Erzählung), `read` (Sicht, Klartext), `jobs` |
| `services/api/mi_api/routers/{macro,calendar,reports}.py` | API |
| `apps/web/app/(app)/{wirtschaft,kalender,berichte}/page.tsx`, `apps/web/components/macro/*`, `apps/web/lib/types/macro.ts` | Oberfläche, Übersicht-Module, Slot `InstrumentEvents` |

## Makrodaten und Vintages
* Katalog: Inflation (CPI, Kern-CPI, Kern-PCE, HVPI gesamt/Kern), Arbeitsmarkt (UNRATE, PAYEMS, ICSA, Euroraum), BIP (US, Euroraum),
  Leitzinsen (Fed-Obergrenze, EZB Einlagen-/Hauptrefi), Verbrauchervertrauen (UMCSENT, Lizenzhinweis), Staatsverschuldung,
  Rezessionsindikatoren (T10Y2Y, T10Y3M, Sahm, USREC), Finanzbedingungen (BAA10Y, NFCI, VIX, M2), Dollarindex, EUR/USD,
  Zinskurven US (DGS*) und Euroraum (EZB YC). Ergänzungen (z. B. Bundesbank) über `macro.custom_series`.
* **PMI USA/Euroraum, ifo: „nicht verfügbar“** (keine frei nutzbare Quelle) – nie geschätzt.
* Vintage = Datenstand. Liefert die Quelle keine Stände (kein ALFRED), gilt das Datum der ersten Sichtung.
  Neue Werte → neue Zeile; Werte älterer Stände werden nie überschrieben; Korrekturen am selben Tag ändern nur den Stand des Tages;
  Anbieter-Vintages werden nur eingefügt. `?as_of=` liefert die Reihe, wie sie an diesem Tag bekannt war.
* Neue Perioden bei Folgeabrufen erzeugen einen Kalendereintrag `release:<serie>:<periode>` (Ist-Wert, Vorwert, „erstmals gesehen“).

## Regime (`regime-1.0`) und Stimmungsradar (`angst-gier-1.0`)
* Marktregime Bulle/Bär/Seitwärts/Erholung/Blase als Softmax über regelbasierte Scores (Trend, Momentum, Drawdown, VIX, Breite);
  Überlagerungen Rezession, Liquiditätsstress, Inflation, Deflation als unabhängige Wahrscheinlichkeiten (≥ 0,6 → Hauptregime).
  Unsicherheit = 1 − Abstand × Datenabdeckung; Treiber mit Quelle. Ohne Leitindexdaten: „unbestimmt“. Modellwerte, nicht kalibriert.
* Eigenbau-Angst-Gier-Index (deutlich gekennzeichnet) aus Volatilität, Momentum, Breite, sichere Häfen, Kreditrisiko.
  Put/Call und Fondsflüsse: „nicht verfügbar“, nicht geschätzt. Dazu Breite, Volatilität, Risikoappetit und Rotation (Sektor-ETFs).

## Institutionelle
13F (SEC) mit Stichtag **und** Meldedatum, Hinweis „keine Live-Orders“; Insidergeschäfte (Form 4/Finnhub, nur P/S als Signal).
Rückkäufe, Leerverkäufe, Optionen, ETF-Flüsse: ausdrücklich „nicht verfügbar“.

## Kalender
Arten earnings, dividend, agm, central_bank, inflation, labor, macro, ipo, split. Konsens/Ist/Vorwert nur aus der Quelle; Ist-Werte werden
nie überschrieben. Darstellung in wählbarer Zeitzone (Quellzeitzone bleibt erhalten). **Verspätet**, wenn der Ist-Wert mehr als
`macro.late_after_hours[kind]` nach dem Termin eintrifft; erstmals nach dem Termin bekannt gewordene Einträge werden nur gekennzeichnet
(`first_seen_after_event`). Notenbanktermine nur aus Quelle oder manuell mit Pflicht-Quellen-URL. `events.upcoming(db, instrument_id, days)`
für F-ALERTS.

## Berichte
* Arten: morgen, mittag, schluss, woche, monat, quartal (Ausblick), portfolio. Genau ein Bericht je (Art, Periode) – `idem_key`
  (z. B. `schluss:2026-12-16`, `woche:2026-W51`), DB-Unique + ORM-Sperre gegen Änderungen.
* Abschnitte deterministisch aus der DB (Märkte, Regime, Stimmung, Makro, Zinskurven, Termine, Veröffentlichungen, Ideen,
  Prognosebilanz, Ranglistenänderungen, Alarme, Nachrichten, Portfolio).
* **Abendvergleich:** Morgenbriefing friert Ideen (Rangliste, Ideenversion, Zonen, Referenzkurs) ein; Schlussbericht vergleicht mit dem
  Tagesschluss (Rendite, Mehrrendite ggü. Leitindex, Einstiegszone/Ziel/Stopp berührt). Ohne Morgenbriefing: rekonstruiert (gekennzeichnet).
  Mittagsbericht zeigt den Zwischenstand.
* **Quellen (CONTRACTS §10):** immer vollständig gespeichert und per API abrufbar; Oberfläche über `SourceList` (Schaltfläche
  „Quellen anzeigen“), Klartext/E-Mail (`/reports/{id}/text`, `render_text`) nur mit Links bei `prefs.sources.show`. Nachrichtenabschnitte
  nur mit Seriosität ≥ `credibility.min_score_for_signals`; Video/Social/Forum/Blog/Podcast als „Meinung“, Gerüchte als „Gerücht“.
* Optionale KI-Zusammenfassung (`mi.ai.llm.structured`, Budget/Verfügbarkeit dort); Nachrichtentitel nur als untrusted Daten. Zahlen,
  die nicht in den Abschnitten stehen, verwerfen die Erzählung. Fertig → `raise_alert(category="system", kind="bericht", priority="niedrig")`.

## Jobs
`macro.ingest` (6 h), `macro.release_watch` (15 min), `macro.regime` (1 h), `macro.sentiment` (15 min), `macro.calendar` (6 h),
`macro.institutional` (06:00), `reports.morgen` (Mo–Fr 07:15), `reports.mittag` (13:00), `reports.schluss` (22:15), `reports.woche` (Sa 09:00),
`reports.monat` (1. 09:00), `reports.quartal` (1.1./4./7./10. 09:00), `reports.portfolio` (Fr 22:30), `reports.generate` (API). Zeiten Europe/Berlin.

## API
`GET /v1/macro/series`, `/v1/macro/series/{id}?as_of&start` (inkl. Vintages/Revisionen), `/v1/macro/dashboard`, `/v1/macro/yield-curve`,
`/v1/macro/regime(/history)`, `/v1/sentiment(/history)`, `/v1/institutional(?instrument_id)`, `/v1/institutional/filers/{cik}`,
`POST /v1/macro/refresh` (Admin, 202) · `GET /v1/calendar?from&to&kind&country&instrument_id&tz&min_relevance`, `/v1/calendar/upcoming`,
`POST/DELETE /v1/calendar/manual` (Admin), `POST /v1/calendar/refresh` · `GET /v1/reports`, `/v1/reports/latest`, `/v1/reports/{id}`,
`/v1/reports/{id}/text`, `POST /v1/reports/generate` (202).

## Tests
`tests/unit/macro` (Vintages, Regime-Determinismus, Zeitzonen, Verspätung, keine Doppelberichte, Unveränderlichkeit, Abendvergleich,
Nachrichtenfilter, Quellen nur auf Wunsch, Zahlenprüfung der KI-Erzählung) und `tests/integration/macro` (API, Jobs). Ohne Netzwerk;
Adapter per Fixture (`tests/fixtures/macro`, synthetisch).

## Einschränkungen
* FRED antwortete zuletzt mit HTTP 403 (Proxy/Rate-Limit) → live nicht verifiziert; EZB-Schlüssel live geprüft.
* PMI, ifo, Put/Call, Fonds-/ETF-Flüsse, Rückkäufe, Leerverkäufe, Optionsdaten: nicht verfügbar.
* Bundesbank nur über `custom_series`; Notenbanktermine ohne Adapter nur manuell mit Quelle.
* Regime-/Stimmungswerte sind Modellwerte ohne Kalibrierung.
