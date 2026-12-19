# Architektur – malinpaulainvestieren

Private Markt- und Investmentplattform für genau eine Person. Dieses Dokument beschreibt den Aufbau.
Für Installation, Backup und Wiederherstellung siehe [BETRIEB.md](BETRIEB.md), für Quellen und Lizenzen
[DATENQUELLEN.md](DATENQUELLEN.md), für die Schnittstellen zwischen den Bereichen [CONTRACTS.md](CONTRACTS.md).
Begründete Einzelentscheidungen stehen in [adr/](adr/).

## Überblick

```
 Browser (nur im VPN/LAN)
    │  HTTPS
    ▼
 Caddy (TLS, privat gebunden) ──/api/*──▶ FastAPI  (services/api, mi_api)  ──┐
    │                                       │ SSE /v1/stream (seq, Replay)   │
    └──────────── /* ──────────▶ Next.js (apps/web)                         │
                                                                             ▼
 Worker (services/worker, mi_worker)  ◀── Jobs-Tabelle ──▶  PostgreSQL/TimescaleDB
   Scheduler (Every/Cron), Claimer,       (SKIP LOCKED)        (SQLite in Entwicklung/Tests)
   Retry mit Backoff, Dead-Letter,                               Redis (optional: Cache/Limits)
   Circuit Breaker je Anbieter
    │
    ▼
 Anbieter-Adapter (mi/providers): Finnhub, Alpha Vantage, Twelve Data, FMP, Massive/Polygon,
 CoinGecko, FRED, EZB, Bundesbank, SEC EDGAR, RSS, YouTube, Podcasts, Reddit, Yahoo (nur Opt-in)
 + Claude API (mi/ai/llm.py) für Texte; alle Zahlen entstehen deterministisch im Code.
```

Die Daten aktualisieren sich **serverseitig**. Der Worker läuft unabhängig davon, ob ein Browser offen ist.
Die Weboberfläche liest nur über die API. API-Schlüssel und Secrets verlassen den Server nie.

## Repository

| Pfad | Inhalt |
|---|---|
| `apps/web` | Next.js 16, React 19, TypeScript, Tailwind 4, TanStack Query, Lightweight Charts, D3 |
| `services/api/mi_api` | FastAPI-App, Router je Bereich (`/v1/...`), Auth/CSRF, Fehlerformat, Pagination, CLI |
| `services/worker/mi_worker` | Scheduler, Job-Claimer, Retries, Dead-Letter, eingebetteter Modus |
| `packages/core/mi` | Fachlogik: Modelle, Datenzugriff, Analysen, Scores, KI, News, Makro, Portfolio, Risiko, Strategien |
| `packages/contracts` | OpenAPI-Schema (`openapi.json`) und daraus erzeugte TypeScript-Typen |
| `migrations` | Alembic-Migrationen (Postgres; TimescaleDB-Hypertable für `bars`) |
| `infra` | Docker Compose, Dockerfiles, Caddy, verschlüsselte Backups |
| `tests` | Pytest: `unit/` und `integration/` je Bereich, ohne Netzwerk; `live`-Tests nur mit `MI_LIVE_TESTS=1` |
| `docs` | Betrieb, Datenquellen, Architektur, Verträge, ADRs, Testbericht, Release-Manifest |

## Kernbausteine (`packages/core/mi`)

| Modul | Aufgabe |
|---|---|
| `models*.py` | SQLAlchemy-2-Modelle aller Bereiche. Jeder Wert trägt Provenienz: Anbieter, Lizenz, Ereignis- und Empfangszeit, Verzögerung |
| `db.py` | Engine/Session-Fabrik (`session_scope`, `get_db`), Timescale-Aktivierung |
| `jobs.py` | `@job`-Registry, `Every`/`Cron`, idempotentes `enqueue` (eindeutiger `idem_key`) |
| `bus.py` | Ereignisse für den Live-Stream (`stream_events`, fortlaufende `seq`, 6 h Aufbewahrung) |
| `settings_store.py` | Laufzeit-Einstellungen in der DB, Secrets mit Fernet verschlüsselt |
| `data/` | Ingest, Validierung mit Quarantäne, Normalisierung, Frische-Bewertung, Börsenkalender je MIC, Lesehelfer |
| `providers/` | Austauschbare Adapter mit Berechtigungsprüfung (Entitlements), Rate-Limits, Retry, Circuit Breaker |
| `markets/` | Indizes, Heatmap, Marktbreite, Sektorrotation, Movers, Krypto/Rohstoffe/FX/Anleihen |
| `analytics/` | Technik (Indikatoren, Niveaus, Muster, Mehrfach-Zeiteinheiten, Einstiegsstatus), Fundamental, DCF, Vergleich |
| `scoring/` | Gesamtscore 15/15/15/15/10/8/7/10/5, Abdeckung ≥ 70 % für Ranglisten, Top-10-Listen, Ideen, Positionsrechner, Prognose-Auswertung |
| `ai/` | Claude-Anbindung, Schutz gegen Prompt-Injection, Analysekomponenten bis Chef-Analyst, Veröffentlichungssperre, Assistent mit Lese-Tools |
| `news/` | Pipeline, Dubletten und Ereigniscluster, Seriositätsbewertung, Trend Scout, Unternehmensgraph |
| `macro/`, `reports/` | Makroreihen mit Vintages, Regime, Stimmungsradar, institutionelle Daten, Kalender, Berichte |
| `portfolio/`, `risk/` | Journal, Ledger, TWR/MWR, CSV-Import, deutscher Steuerschätzer, VaR/CVaR, Stress, Monte Carlo |
| `screener/`, `strategy/` | Filterkatalog und Sprachparser, Backtester ohne Lookahead, Walk-Forward, Paper Trading, Champion/Challenger |
| `alerts/` | Regeln mit Hysterese und Abkühlzeit, Frühwarnsystem, Zustellung intern/E-Mail/Web-Push |
| `platform/` | Argon2id, TOTP, Sitzungen, Audit, Budget (weiche/harte Grenze) |
| `ops/` | Jobmodul-Registry, Circuit Breaker, Metriken, strukturierte Logs ohne Secrets, Wartungsjobs |

## Grundsätze

1. **Keine erfundenen Daten.** Fehlt eine Quelle, zeigt die Oberfläche „keine Quelle“ bzw. „nicht verfügbar“.
   Ein Live-Status erscheint nur bei frischen Daten. Der Demo-Modus ist klar markiert und nutzt nur synthetische Werte.
2. **Provenienz und Frische an jedem Wert:** Status `live`, `verzoegert`, `schluss`, `veraltet`, `keine_quelle` oder `demo`.
   Grundlage sind Börsenzeiten je MIC und die Verzögerung laut Anbietertarif.
3. **Validierung vor Speicherung:** Splits, Tickerwechsel, späte Ticks, widersprüchliche Kurse, HTTP 429 und fehlende Kennzahlen
   sind getestet. Verdächtige Werte gehen in die Quarantäne statt in die Anzeige.
4. **Deterministische Zahlen, KI nur für Text.** Scores, Bewertungen und Risiken rechnet der Code. Das Sprachmodell formuliert.
   Jede Tatsache braucht einen Beleg aus der Evidenztabelle, sonst wird die KI-Fassung gesperrt und die regelbasierte veröffentlicht.
   Nachrichtentexte gelten als nicht vertrauenswürdig und werden nie als Anweisung behandelt.
5. **Kein Blick in die Zukunft.** Indikatoren, Signale, Fundamentaldaten (ab `filed_at`) und Backtests (Ausführung zur nächsten
   Eröffnung) sind point-in-time und per Test abgesichert.
6. **Seriosität und Quellen (Nachtrag §10).** Jede Quelle hat einen Seriositätswert. Video-, Forums- und Social-Inhalte zählen als
   Meinung, bis eine seriöse Quelle bestätigt. Quellenangaben werden immer gespeichert, aber nur angezeigt, wenn die
   Quellenanzeige eingeschaltet ist (Standard: aus).
7. **Sicherheit:** Single-User ohne Registrierung, Argon2id, TOTP-Pflicht, HttpOnly-Cookie mit SameSite=Strict, CSRF-Doppel-Token,
   Rate-Limits, Audit-Log, Secrets nur serverseitig und verschlüsselt, Budgetgrenzen für bezahlte APIs. Broker-Orders sind
   deaktiviert und nicht implementiert.

## Ablauf einer Kursaktualisierung

1. Der Scheduler reiht `data.quotes_core` ein (alle 30 s, einstellbar). Der Eintrag ist idempotent über den Zeitschlitz.
2. Ein Worker übernimmt den Job (`SKIP LOCKED`). Ist der Circuit Breaker des Anbieters offen, wird der Job ohne Versuchsverbrauch zurückgestellt.
3. Der Adapter ruft den Anbieter ab. Bei HTTP 429 oder 5xx gibt es einen Retry mit Backoff und Jitter, nach dem letzten Versuch die Dead-Letter-Queue samt Systemalarm.
4. Validierung, danach Speicherung mit Provenienz. Auffällige Werte gehen in die Quarantäne.
5. `bus.publish("quotes", …)` erhöht `seq`. Offene Browser erhalten das Ereignis per SSE. Nach einem Verbindungsabbruch holt der
   Client über `Last-Event-ID` alles Verpasste nach. Ist das Fenster zu alt, kommt ein `resync` mit neuem Snapshot.
6. `alerts.evaluate_instruments` prüft die betroffenen Regeln sofort.

## Zeitpläne (Auszug)

| Job | Takt |
|---|---|
| Kurse Kernliste / Universum | 30 s / 180 s (je Anbieterkontingent) |
| Alarmprüfung, Frühwarnsystem | 60 s |
| Marktanalyse (KI) | 15 min |
| Signale intraday / nach Handelsschluss | stündlich / täglich |
| Scores, Ranglisten, Top 10 | täglich vor Börsenstart und nach Schluss |
| Morgenbriefing / Schlussbericht mit Vergleich | 07:30 / 22:30 Europe/Berlin |
| Makro, Kalender, Nachrichten | je Quelle (Lizenz und Kontingent) |
| Backup / Restore-Test | täglich / wöchentlich |

Alle Takte sind unter *Einstellungen › Intervalle* änderbar. Die aktuelle Übersicht liefert *Admin › Betrieb*.
