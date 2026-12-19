# Bereich Watchlists, Alarme, Frühwarnsystem (F-ALERTS)

Pflichtenheft Kap. 13. Es gibt **eine** Regel-Engine: auch Watchlist-Benachrichtigungen sind Zeilen in
`alert_rules` (verwaltet, `params.managed_by = "watchlist:<id>"`). Jeder Alarm ist damit abschaltbar und
nachvollziehbar (Regel-Schnappschuss, Werte beim Auslösen, Datenzeit, Anbieter/Lizenz, Zustellungen).

## Backend `mi/alerts/`

| Modul | Inhalt |
|---|---|
| `notify.py` | Vertrag `raise_alert(...)` (unverändert); ruft `delivery.schedule_deliveries` |
| `config.py` | Einstellungen `alert_delivery`, `early_warning`; Ruhezeiten (über Mitternacht, Zeitzone), Prioritätsordnung, SMTP-Konfiguration |
| `engine.py` | Regelarten, Auswertung, Zustand in `alert_rules.state`, Validierung |
| `delivery.py` | Zustellung intern/E-Mail/Web-Push, Ruhezeiten, Mindestpriorität, Retry mit Backoff, VAPID, Testnachricht |
| `watchlists.py` | Listen, Einträge, Optionen (`watchlist_settings`), Abgleich der verwalteten Regeln |
| `early_warning.py` | regelbasiertes Frühwarnsystem, Zustand in `alert_engine_state` |
| `jobs.py` | Jobs (siehe unten) |
| `../models_alerts.py` | Tabellen `watchlist_settings`, `alert_engine_state` |

### Regelarten (`GET /v1/alerts/rules/meta`)

| Art | Schwelle | Richtung | Fenster | Hysterese | Modus |
|---|---|---|---|---|---|
| `price_cross` | Kurs | above/below/both | – | ja | Schwelle (both: Ereignis je Seitenwechsel) |
| `pct_move` | % | above/below/both | Minuten (Kerzen 1m/5m/15m/1h bzw. 1d), sonst Tagesveränderung | ja | Schwelle |
| `volume_spike` | × Ø-Volumen 20 T. | above | – | ja | Schwelle |
| `news` | Mindestrelevanz 0–1 | – | – | – | Ereignis je neuer Meldung |
| `score_change` | Punkte ggü. Basis | above/below/both | – | – | Ereignis, Basis wird nach Auslösung neu gesetzt |
| `technical_signal` | Mindeststärke 0–1, optional `params.kinds` | bullisch/bärisch/alle | – | – | Ereignis, nur Status `bestaetigt` |
| `earnings_reminder` | Tage vorher | – | – | – | einmal je Termin (`events.uid`) |
| `data_quality` | – | – | – | – | Kategorie `daten` |

### Auswertung – Regeln

- **Nur gültige Daten:** Kurs-Status `live|verzoegert|schluss` (`demo` nur im Demo-Modus). Veraltete,
  fehlende oder Demo-Daten setzen `state.data_issue`; beim Übergang **ein** Alarm Kategorie `daten`
  (`regel_daten`, Priorität niedrig), **nie** ein Marktalarm.
- **Hysterese:** Nach dem Auslösen ist die Regel „entschärft“, bis der Wert um die Hysterese zurückkehrt.
- **Bereits erfüllt bei Anlage** (`price_cross`): kein Alarm, erst nach erneutem Kreuzen – außer
  `params.fire_if_already_met` (so bei Watchlist-Kurszielen).
- **Abkühlzeit:** `cooldown_minutes`; unterdrückte Auslösungen werden gezählt (`state.suppressed`).
- **Keine Wiederholung bei unveränderter Lage:** Schwellenregeln feuern nur beim Übergang, Ereignisregeln
  je neuer Situation; zusätzlich Deduplizierung über `dedupe_key` (`rule:<id>` bzw. `rule:<id>:<situation>`).
- **Neustart:** Der Zustand liegt in `alert_rules.state` (JSON) und überlebt Neustarts.
- **Fehler einer Regel** stoppen die anderen nicht (Savepoint je Regel, `state.last_error`).

### Nachrichten und Seriosität (CONTRACTS §10)

News-Alarme nur bei `credibility ≥ credibility.min_score_for_signals` (Standard 40). Unbewertete Meldungen
(`credibility = null`) lösen **nicht** aus. `video|forum|social|podcast` nur, wenn `info_type = bestaetigt`
oder im selben Cluster eine seriöse Nicht-Social-Meldung liegt. Übersprungene Meldungen zählt
`state.news_skipped_low_credibility`. Die Alarmnachricht nennt Titel, Informationsart und Seriosität,
aber keine Quellennamen. Quellen stehen in `data.observation.details.sources` und werden nur angezeigt bzw.
versendet, wenn `prefs.sources.show = true` (E-Mail: Liste mit Links, Push: erste Quelle). In der Oberfläche
blendet `SourceList` sie sonst aus. `CredibilityBadge` ist immer sichtbar.

### Frühwarnsystem (alle 5 min, Einstellung `early_warning`)

Indexeinbruch (`asset_class=index`, Stufe 2 bei doppelter Schwelle → kritisch), Volatilitätsniveau/-sprung
(`volatility`), Breiteneinbruch (Anteil fallender Aktien, Mindestanzahl), Renditesprung (`rate`, Änderung in
Bp.), Portfolio-Positionen (`mi.portfolio.read.held_instrument_ids`), Datenveraltung (Kategorie `daten`, je
Übergang), Systemereignisse (Dead-Letter-Jobs `job_dead:<id>`, neue Quarantäne-Einträge). Jede Warnung
höchstens einmal je Tag und Stufe (`ew:<key>`).

### Zustellung

`schedule_deliveries` legt je Kanal eine Zeile in `alert_deliveries` an: `intern` sofort `gesendet`;
`email`/`push` `offen` (Job `alerts.deliver`) oder `unterdrueckt` mit Grund (Kanal aus, unter
Mindestpriorität, Ruhezeit; kritisch optional durchgelassen). Kanäle: Regel-Kanäle, sonst
`alert_delivery.default_channels`. Fehler → `offen` mit `next_attempt_at` (exponentieller Backoff mit
Jitter), nach `retry.max_attempts` bzw. bei dauerhaftem Fehler (nicht konfiguriert, SMTP-Anmeldung) →
`fehler`. Fehlermeldungen enthalten keine Geheimnisse. Web-Push: VAPID-Schlüssel werden beim ersten Bedarf
erzeugt (privat verschlüsselt im Secret-Store `VAPID_PRIVATE_KEY`, öffentlich in Einstellung
`alert_push_vapid_public` bzw. `VAPID_PUBLIC_KEY`); abgelaufene Abonnements (404/410) werden entfernt.
SMTP: Einstellungen in der Oberfläche haben Vorrang vor `SMTP_*`; Passwort nur über
`PUT /v1/settings/secrets/SMTP_PASSWORD`.

## Jobs

| Job | Takt | Zweck |
|---|---|---|
| `alerts.evaluate` | alle 60 s (Einstellung `intervals.alerts`) | alle aktiven Regeln |
| `alerts.evaluate_instruments` | Ereignis, Payload `{"instrument_ids": [...]}` | Sofortauswertung nach Kursaktualisierung |
| `alerts.deliver` | alle 30 s + je Alarm eingereiht | E-Mail/Push mit Retry |
| `alerts.early_warning` | alle 300 s | Frühwarnsystem |
| `alerts.watchlist_analyses` | Mo–Fr 07:40 Europe/Berlin | reiht `ai.analyze_instrument` für Listen mit „Automatische Analysen“ ein (auch nach einem Watchlist-Alarm) |

## API

`/v1/alerts`: `GET` Feed (Filter `category`, `priority`, `unread`, `instrument_id`, `kind`; Paginierung),
**`POST` Regel anlegen** (Pflichtpfad; Antwort mit `observation.hint`), `GET /unread-count` → `{count, by_priority}`,
`POST /read-all`, `GET /rules` (`instrument_id`, `active`, `managed`), `GET /rules/meta`, `GET|PUT|DELETE /rules/{id}`
(verwaltete Regeln: nur Aktivierung, Priorität, Kanäle, Abkühlzeit, Notiz; Löschen → 409), `POST /rules/{id}/check`,
`GET|PUT /settings` (`delivery`, `early_warning`; validiert), `POST /test`, `GET /push/public-key`,
`POST|DELETE /push/subscription`, `POST /deliveries/{id}/retry`, `GET /{id}` (Nachvollzug), `POST /{id}/read` (`?unread=true`).

`/v1/watchlists`: `GET`, `POST`, `GET|PUT|DELETE /{id}`, `GET /containing/{instrument_id}`,
`POST /{id}/items` (`instrument_id` oder `ticker`; Duplikat → 409), `PUT|DELETE /{id}/items/{item_id}`.
Detail liefert je Wert QuoteView inkl. `freshness`, Veränderung seit Aufnahme, Abstand zum Kursziel, nächste
Quartalszahlen, Score und alle Regeln des Werts.

## Web

`/watchlists` (Listen als Tabs, Live-Kurse über `useLiveQuotes`, Notizen, Kursziele, Benachrichtigungsoptionen,
Alarm je Wert), `/alerts` (Feed mit Filtern, Nachvollzug `?id=`, Regeln, Formular `?neu=regel`,
Benachrichtigungen und Frühwarnsystem `?tab=einstellungen`), Slots `InstrumentActions`,
`SettingsNotifications`, Übersicht-Module `alerts.watchlist` und `alerts.latest`, `public/sw.js`.

## Tests

`tests/unit/alerts` (Engine: Hysterese, Abkühlung, keine Wiederholung, Neustart, Datenfehler/Demo/veraltet,
Seriosität, Score/Signal/Termin; Zustellung: Ruhezeiten, Mindestpriorität, Retry/Backoff/Status, SMTP und
Push gemockt inkl. echter VAPID-Signatur, Quellen nur nach Nutzerwunsch; Watchlists, Frühwarnsystem, Jobs),
`tests/integration/alerts` (API inkl. Pflichtpfad, Feed, Einstellungen, Push, Watchlists, Ende-zu-Ende-Nachvollzug).

## Grenzen

- `volume_spike` vergleicht das bisherige Tagesvolumen mit dem 20-Tage-Durchschnitt ohne Hochrechnung
  auf den Handelstag (früh am Tag zurückhaltend).
- Renditesprünge nur für Instrumente `asset_class = "rate"` mit Kursänderung in Prozentpunkten.
- News ohne Seriositätsbewertung lösen keine Alarme aus.
- Web-Push benötigt HTTPS und erreichbare Push-Dienste des Browsers (Netzfreigabe im Betrieb).
- Der E-Mail-Versand wurde nur gemockt getestet (kein SMTP im Testsystem).
