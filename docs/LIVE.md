# Live-Aktualisierung (sekündlich)

Kurse, Charts und Datenstatus aktualisieren sich im Browser ohne Neuladen. Grundsatz bleibt:
**kein erfundener Wert, kein „Live“ ohne Quelle**. Was nicht aktuell ist, wird als verzögert, veraltet oder
„Nur mit lizenzierter Datenquelle verfügbar“ (`nicht_lizenziert`) markiert, nie überdeckt.

```
Anbieter-WebSocket ──► Worker: Stream-Dienst ──► LiveAggregator (1×/s) ──► quotes + 1-Min-Kerzen + Ereignisbus
(Twelve Data / Massive)   (Lease: genau einer)       Plausibilität, Börsenzeiten        │  (stream_events, seq)
                                                                                         ▼
Browser ◄── SSE /v1/stream ◄── StreamHub je API-Prozess: 1 DB-Abfrage alle 0,25 s, Verteilung an alle Verbindungen
   │                              (Kanalrechte, Lizenz-Schranke, je Instrument nur der neueste Stand)
   └── REST-Abgleich /v1/stream/quotes alle 60 s, Wiederaufnahme per Last-Event-ID/since
```

## 1. Quelle: Stream-Dienst im Worker

`services/worker/mi_worker/stream_service.py`, startet mit dem Worker (`python -m mi_worker`).

| Schalter | Wirkung |
|---|---|
| `--no-stream` oder `LIVE_STREAM=0` | Worker ohne Stream-Dienst (Abfrage-Jobs laufen weiter) |
| `--stream-only` | nur der Stream-Dienst (eigener Prozess/Container möglich) |
| `--once` | einmaliger Joblauf, kein Stream |

* **Genau ein Leader:** Lease in `app_settings` (`live_stream_lease`, 30 s, Erneuerung alle 10 s, Zeilensperre).
  Laufen mehrere Worker, verbindet sich nur einer mit dem Anbieter.
* **Plan (alle 60 s neu, Neustart nur bei Änderung):**
  * Demo-Modus → synthetische Ticks (`provider synthetic`, Lizenz `demo`) nur für Demo-Instrumente.
  * Einstellung `stream_provider` (`auto` | `twelvedata` | `massive` | `aus`).
  * `auto`: Twelve Data, wenn `TWELVEDATA_API_KEY` gesetzt ist, sonst Massive mit `POLYGON_API_KEY`
    (Cluster stocks/forex/crypto), sonst **keine Verbindung** → Kurse kommen weiter aus den Abfrage-Jobs
    (Polling-Rückfall), der Status zeigt „kein Schlüssel“.
  * Abonniert werden nur Werte **geöffneter Märkte**, in dieser Reihenfolge: Watchlists/Depots, Indizes/Devisen/Krypto,
    Kernindex-Mitglieder, dann nach Marktkapitalisierung. Höchstens `stream_max_symbols` (Standard 100, Twelve Data
    zusätzlich durch das Tarif-Limit begrenzt).
* **Verbindung:** Anmeldung, Abo in 100er-Blöcken, Heartbeat, Wiederverbindung mit Backoff 1–60 s (Jitter),
  nach Anmeldefehler 300 s. Fehlermeldungen werden vor dem Speichern um den Schlüssel bereinigt; der Schlüssel
  steht nie im Status, Log oder Frontend.
* **Massive:** Aktien standardmäßig über den verzögerten Endpunkt (15 Min, `delay_minutes` wird gespeichert und
  angezeigt); Echtzeit nur mit `massive_realtime = true` **und** passendem Vertrag. Devisen/Krypto sind Echtzeit.
  Devisen-Kurse aus Geld/Brief werden als Mittelkurs mit Flag `geldbrief_mitte` gekennzeichnet.

### LiveAggregator (`packages/core/mi/data/live.py`)

Sammelt Ticks und schreibt **einmal pro Sekunde** je Instrument (höchstens ein Kurs-Ereignis je Instrument und
Sekunde):

* verworfen: unbekannte Instrumente, ungültige Preise, Zeitstempel > 2 Min in der Zukunft, Ticks außerhalb der
  Handelszeit des Börsenplatzes (Kalender inkl. Feiertage; Krypto 24/7, Devisen 24/5).
* Kurs über `store.upsert_quote` mit Quelle, Lizenz, Ereigniszeit und Verzögerung (gleiche Prüfungen wie bei
  REST-Daten: Ausreißer → Quarantäne, Konflikt mit höher priorisierter Quelle, verspätete Ticks).
* Referenzschluss: Tageskerze der Vorsitzung, sonst letzter Kurs am Schluss; Tageshoch/-tief nur, wenn die
  Sitzung vollständig belegt ist (sonst leer + Flag `tagesspanne_unvollstaendig`), ergänzt aus 1-/5-Min-Kerzen.
* 1-Minuten-Kerzen mit Flag `aus_ticks`; die laufende Kerze höchstens alle `stream_bar_write_seconds` (10 s),
  abgeschlossen bei Minutenwechsel.
* Alle 30 s werden die Alarm-Regeln der geänderten Instrumente geprüft (`alerts.evaluate_instruments`).

Status für Admins: `GET /v1/stream/status` → `live_service` (Anbieter, Verbindungen, Symbole, letzte Ticks,
Fehler ohne Geheimnisse).

## 2. Verteilung: SSE `/v1/stream`

`services/api/mi_api/streamhub.py`, `services/api/mi_api/routers/stream.py`.

* **Ein Abfrager je API-Prozess** (StreamHub) liest neue Ereignisse alle `STREAM_POLL_SECONDS` (0,25 s) und
  verteilt sie über asyncio-Warteschlangen. Ereignisse werden einmal serialisiert. Die Last auf die Datenbank
  hängt nicht von der Zahl der Verbindungen ab.
* **Zugriff:**
  * Besucher bekommen die Kanäle `quotes` und `system`.
  * Angemeldete Mitglieder bekommen zusätzlich `news`, `alerts`, `portfolio` und `jobs`, aber nur eigene
    Ereignisse (`user_id`). Ereignisse ohne `user_id` gehen nur an Inhaber/Admin.
  * Unbekannte Kanäle → 422.
  * Fehlt 2FA, obwohl sie Pflicht ist, gilt man als Besucher.
* **Lizenz-Schranke:** Kurse aus Quellen ohne Anzeigelizenz werden für Nicht-Privilegierte geschwärzt, in Snapshot,
  REST und Live-Ereignis über dieselbe Funktion (`live_access.redact_payload`, die `mi.data.licensing.redact_quote_payload`
  nutzt, sobald vorhanden). Stammdaten bleiben, alle Werte sind `null`, `restricted: true`, Status `nicht_lizenziert`
  mit Hinweis. Kein Ersatzwert. Als Ereignis geht die geschwärzte Fassung nur beim **Wechsel** in den gesperrten
  Zustand hinaus, nicht jede Sekunde.
* **Je Instrument nur der neueste Stand:** Ein langsamer Client bekommt beim nächsten Senden den aktuellen Kurs
  statt einer Warteschlange alter Kurse. Andere Ereignisse stauen sich bis `STREAM_MAX_PENDING` (500), danach
  `resync` („rueckstau“) + frischer Snapshot.
* **Wiederaufnahme:**
  * Snapshot und Ereignisse tragen eine SSE-`id`. Der Browser setzt per `Last-Event-ID` oder `since` fort.
  * Nachgeliefert wird aus dem Ringpuffer des Hubs, sonst aus der Datenbank, Kurse je Instrument nur im
    neuesten Stand.
  * Lücken über 20 000 Ereignisse oder älter als die Aufbewahrung (6 h) → `resync` + Snapshot.
* **Grenzen:** `STREAM_MAX_PER_IP` (30; Mobilfunk-CGNAT und Büros teilen sich IPs) → 429 `zu_viele_verbindungen`; `STREAM_MAX_CONNECTIONS` (2000) → 503
  `ausgelastet`; Heartbeat-Kommentar alle 15 s; `retry: 3000`.
* REST: `GET /v1/stream/quotes?ids=` (öffentlich, gleiche Schranke, Rate-Limit), `GET /v1/stream/data-status`
  (öffentlich), `GET /v1/stream/status` (nur Admin).

Reverse-Proxy: Der mitgelieferte Caddy (`infra/caddy/Caddyfile`) leitet `/api/*` ungepuffert weiter
(`flush_interval -1`, `read_timeout 0`, keine Komprimierung) und setzt `X-Forwarded-For`, woraus die API die
Besucher-IP für die Grenzen liest. Bei nginx: `proxy_buffering off; proxy_read_timeout 1h;`. Die API setzt
zusätzlich `X-Accel-Buffering: no`. Die API selbst darf nicht direkt aus dem Internet erreichbar sein, sonst wäre
`X-Forwarded-For` fälschbar.

Mehrere API-Prozesse sind möglich. Jeder hat seinen eigenen Hub, jeder fragt die Datenbank einmal je 0,25 s ab.

## 3. Oberfläche

* `lib/stream-core.ts`:
  * Eine EventSource je Tab für alle Komponenten.
  * Doppelte Ereignisse werden über `seq` verworfen.
  * Ein REST-Abgleich alle 60 s fängt Lücken ab.
  * Ist der Tab länger als 30 s verborgen, wird die Verbindung **pausiert**. Beim Zurückkehren holt sie ab der
    letzten Sequenz nach. Eine Pause ist keine Störung.
* **„vor X s“ tickt im Browser** (`lib/live.ts`):
  * „Live“ altert ohne neue Daten nach 120 s zu „Verzögert“ und nach 600 s zu „Veraltet“.
  * Verzögerte Quellen werden nach Verzögerung + 600 s zu „Veraltet“.
  * Der Browser behauptet nie selbst „Live“; den Status vergibt der Server nach Quelle und Alter.
* Kurse leuchten bei Änderung kurz grün oder rot auf (`LivePrice`; aus bei „Bewegung reduzieren“).
* **Chart live** (`components/charts/lib/live.ts`, `PriceChart`):
  * Die letzte Kerze wird per `series.update` fortgeschrieben, bei neuer Periode beginnt eine neue.
  * Tageskerzen übernehmen Eröffnung, Hoch und Tief des Anbieters.
  * Wochen- und Monatskerzen werden nur fortgeschrieben; ältere Ticks werden ignoriert.
* Ohne Anzeigelizenz: Hinweis statt Kurs (Kopf, Tabellen, Chart bleibt ohne Live-Tick).
* Hinweisleiste des Veraltet-Wächters für alle Besucher (`DataStatusBanner`).

## 4. Veraltet-Wächter

Job `data.staleness_watch` (jede Minute, `packages/core/mi/data/watchdog.py`). Er prüft je Marktgruppe (Xetra,
NYSE/Nasdaq, Devisen, Krypto, …):

| Status | Bedingung |
|---|---|
| `veraltet` | Markt geöffnet (nach Anlaufzeit), neuester Kurs älter als Verzögerung + 10 Min |
| `schluss_fehlt` | Markt zu, > 3 h nach Schluss, kein Kurs nach Handelsschluss |
| `kerzen_fehlen` | > 6 h nach Schluss, keine Tageskerze für den Handelstag |

* Das Ergebnis steht in `app_settings.data_health`.
* Bei einer Änderung gibt es ein öffentliches Systemereignis `daten_status`; die Hinweisleiste erscheint sofort.
* Für neu betroffene Gruppen gibt es eine Admin-Meldung (Kategorie `daten`, Priorität hoch, Entprellung).
* Ist die Prüfung älter als 5 Min, meldet die Seite „Datenprüfung läuft nicht“ (`waechter_aus`) statt „alles in
  Ordnung“.
* So zeigt die Seite **nie tagelang stillschweigend alte Kurse**.

## 5. Tests

| Bereich | Datei |
|---|---|
| Zugriff/Schwärzung | `tests/unit/data/test_live_access.py` |
| Wächter (eingefrorene Uhr) | `tests/unit/data/test_watchdog.py` |
| Anbieter-Protokolle (Fixtures) | `tests/unit/data/test_streaming_adapters.py`, `tests/fixtures/streaming/*.jsonl` |
| Aggregator | `tests/unit/data/test_live_aggregator.py` |
| Stream-Dienst Ende-zu-Ende (lokaler WS-Server, Reconnect, Leader) | `tests/integration/data/test_stream_service.py` |
| SSE öffentlich, Grenzen, Hub, Wiederaufnahme | `tests/integration/platform/test_stream_public.py` |
| Browser-Logik | `lib/live.test.ts`, `lib/stream-live.test.ts`, `components/charts/__tests__/live.test.ts`, `components/markets/live.test.ts` |
| E2E | `apps/web/e2e/live.spec.ts` |

**Lasttest:** `python scripts/loadtest_stream.py --connections 300` (eigener API-Prozess, Wegwerf-SQLite,
synthetische Ereignisse). Ergebnisse siehe Abschnitt 6.

## 6. Lasttest-Ergebnis

Lauf vom 19.12.2026 im Entwicklungs-Container (4 Kerne, SQLite/WAL, 1 uvicorn-Prozess, Clients auf derselben
Maschine): `python scripts/loadtest_stream.py --connections 300 --instruments 100 --ids-per-client 20 --duration 30`

| Messgröße | Wert |
|---|---|
| Verbindungen aufgebaut / fehlgeschlagen | 300 / 0 (Snapshot nach p50 20 ms, p95 30 ms) |
| Ereignisse veröffentlicht | 3 100 (100 Instrumente × 1/s, ein Commit je Sekunde, p50 13 ms) |
| Zustellungen | 186 000 von 186 000 erwartet (100 %), 0 resync, 0 Fehler |
| Latenz Veröffentlichung → Client | p50 160 ms, p95 275 ms, p99 290 ms, max 302 ms |
| DB-Abfragen des Verteilers | 3,9/s, unabhängig von der Zahl der Verbindungen (max. 203 ms bei Schreibsperre) |
| API-Prozess | CPU Ø 4,7 %, Spitze 24 %, Speicher max. 246 MB |

Die Latenz ergibt sich im Wesentlichen aus dem Abfragetakt (0,25 s). Ein Kurs ist damit spätestens etwa
0,3 s nach dem Schreiben im Browser, zusätzlich zur Sekunden-Bündelung im Worker. Für PostgreSQL und den
Ziel-Server sollte der Lauf vor dem Start wiederholt werden (`--base-url`/`--database-url` nur gegen eine
Test-Instanz).

## 7. Offene Punkte

* **Twelve-Data- und Massive-Adapter sind nicht live getestet.** Sie sind gegen dokumentierte
  Nachrichtenformate (Fixtures) und einen lokalen WebSocket-Server geprüft. Vor dem Produktivbetrieb mit echtem
  Schlüssel prüfen: Anmeldung, Symbolschreibweise je Börse (z. B. `SAP:XETR`), Tarif-Limit, Lizenz zur
  öffentlichen Anzeige.
* Ereignisse der Kanäle `portfolio` und `jobs` tragen noch keine `user_id`. Mitglieder erhalten sie deshalb noch
  nicht (nur Inhaber/Admin); die Ereignisquellen müssen sie ergänzen.
* Eingebetteter Worker (`RUN_WORKER_IN_API`) startet den Stream-Dienst nicht, dafür gibt es `--stream-only`.
* Tagesbuckets von Börsen mit Sitzung über Mitternacht UTC (z. B. Sydney) können im Live-Chart der Tageskerze
  um einen Tag versetzt beginnen. Der Wert bleibt korrekt, nur die Kerzenzuordnung ist betroffen.
* Die Abfrage-Jobs (`quotes_core`) fragen auch Werte ab, die gerade gestreamt werden. Das ist unschädlich, weil
  die neuere Ereigniszeit gewinnt, verbraucht aber Kontingent.
