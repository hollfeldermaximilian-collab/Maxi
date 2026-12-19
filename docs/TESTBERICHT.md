# Testbericht – malinpaulainvestieren 1.0.0

Stand 19.12.2026 · Grundsatz aus Kap. 19: „Keine Behauptung vollständiger Funktion ohne Nachweis.“
Was hier nicht steht, gilt als nicht nachgewiesen. Offene Punkte stehen im [Release-Manifest](RELEASE_MANIFEST.md).

## Zusammenfassung

| Prüfung | Ergebnis |
|---|---|
| Python-Tests (Unit + Integration), SQLite | **605 Tests, alle grün** (6 übersprungen: 4 Live-Tests ohne `MI_LIVE_TESTS=1`, 2 Postgres-Queue-Tests ohne `MI_TEST_PG_URL`) |
| Dieselbe Suite gegen PostgreSQL 16 (`MI_TEST_DATABASE_URL`) | **alle grün** (Stand 602 Tests; die 3 Regressionstests aus dem Nachtrag unten liefen nur gegen SQLite) |
| Postgres-Queue (parallele Claims mit `SKIP LOCKED`) | **2/2 grün** |
| Migration: upgrade → downgrade → upgrade → `alembic check` | **bestanden** (72 Tabellen, Modelle = Migration) |
| ruff (Python-Lint) | **ohne Befund** |
| TypeScript (`tsc --noEmit`) | **ohne Fehler** |
| ESLint | **ohne Fehler** (1 Hinweis: falsch-positiver Next-Lint zu `Link` mit Anker) |
| Web-Unit-Tests (Vitest) | **68 Tests, alle grün** |
| Produktions-Build (`next build`) | **erfolgreich**, 30 Routen |
| E2E (Playwright) gegen echte Instanz, 375/768/1440 px | **81/81 grün** |
| `docker compose config` | **gültig**, 8 Dienste |
| OpenAPI-Vertrag (`packages/contracts`) | erzeugt, 216 Pfade; CI prüft Aktualität |

## Python-Tests je Bereich

| Bereich | Tests | Schwerpunkte |
|---|---|---|
| Kern (Verträge) | 5 | Lesehelfer, Stream-Sequenz, idempotentes Einreihen, Frische-Regeln, Fehlerformat |
| Daten | 53 | Split, Tickerwechsel, späte Ticks, widersprüchliche Kurse → Quarantäne, HTTP 429/Backoff, fehlende Kennzahl, Entitlements, Schlüssel-Maskierung |
| Märkte | 21 | Index ≠ ETF-Proxy, kein Live-Status bei veralteten Daten, Marktzeiten je MIC, Heatmap/Breite/Movers |
| Instrument | 74 | Indikatoren gegen Referenzwerte, **Lookahead-Test für jedes Signal**, DCF mit Sensitivität, „KGV nicht sinnvoll“, Vergleich ≤ 10 |
| Ranking/Ideen | 75 | Gewichte 15/15/15/15/10/8/7/10/5, Abdeckung < 70 % → keine Rangliste, Determinismus, **Positionsrechner 5000/1 %/100/95/115 → 10 Stück, CRV 3** |
| KI | 55 | Prompt-Injection in News (markiert, ohne Wirkung), Beleg für jede Tatsache, Sperre bei falschem Zitat, Budget, Refusal, Fallback, Nur-Lese-Garantie des Assistenten |
| Nachrichten | 40 | Dubletten, Ereigniscluster, Seriosität (Meinung bis Bestätigung), Quellen nur bei Einwilligung |
| Makro/Berichte | 36 | Vintages ohne Überschreiben, Stand-per-Abfrage, Regime deterministisch, ein Bericht je Art und Periode |
| Portfolio/Risiko | 48 | Referenzdepot centgenau (Dividende, Split 2:1, USD), TWR, CSV-Import ohne Dubletten mit Rollback, Steuerschätzer, VaR/CVaR, Monte Carlo ≥ 5000 Pfade reproduzierbar |
| Alerts | 68 | Hysterese, Abkühlzeit, keine Marktalarme bei veralteten Daten, Ruhezeiten, Zustellung mit Wiederholung |
| Strategien/Screener | 53 | **Ausführung zur nächsten Eröffnung**, Änderung zukünftiger Kurse ändert keine früheren Trades, Fundamentaldaten erst ab `filed_at`, Walk-Forward, Champion/Challenger nur mit Bestätigung |
| Plattform | 38 | Argon2id, TOTP, Sitzungen, CSRF, Rate-Limits, Audit, keine öffentliche Registrierung, Einstellungen |
| Betrieb | 36 | Scheduler, Retry mit Backoff, Dead-Letter, Circuit Breaker, Log-Redaktion, Backup-Status |

## E2E gegen eine echte Instanz

Ablauf wie bei einem neuen Betreiber, ohne Attrappen:

1. Leere PostgreSQL-16-Datenbank, `alembic upgrade head`.
2. `python -m mi_api.cli seed-instruments`: 21 Handelsplätze, 360 Instrumente.
3. `python -m mi_api.cli create-owner` mit einem Zufallspasswort.
4. API (uvicorn), Worker (62 Jobs geladen) und Web (Next standalone) gestartet.
5. `E2E_USERNAME=… E2E_PASSWORD=… npx playwright test` (`e2e/real.spec.ts` und `e2e/shell.spec.ts`).

Geprüft wird je Seite und Breite: Überschrift sichtbar, keine 5xx-Antwort der API, kein „Laden fehlgeschlagen“,
kein waagerechtes Überlaufen. Dazu die Detailseite eines Instruments. Ergebnis: **81/81 grün**.

Gefunden und behoben:
- Auf 375 px waren die Seiten Märkte und Strategien zu breit. Ursache: Panel-Aktionen brachen nicht um. Behoben in `components/ui/Panel.tsx`.
- In der Indextabelle stand der Handelsplatz doppelt.

## Abnahmekriterium Kap. 01 (Live-Nachweis)

> „Ein neuer Betreiber installiert, meldet sich an, konfiguriert eine Quelle und sieht deren echte Daten mit Zeitstempel;
> ohne Quelle wird kein Live-Status behauptet.“

Nachgewiesen am 19.12.2026 auf der frisch eingerichteten Instanz:
- **CoinGecko (öffentlich, ohne Schlüssel):** 20 Kryptowerte mit Kurs in EUR. Beispiel BTC-EUR: Status
  `verzoegert` („Verzögert 1 min“), `event_time` 06:18:50Z, `received_at` 06:19:30Z, Anbieter `coingecko`,
  Lizenz `public`. Dazu Gesamtmarkt, Marktkapitalisierung und Dominanz mit Quelle und Stand.
- **Ohne Quelle:** Die übrigen 360 Instrumente zeigen `keine_quelle`. Indizes zeigen „–“, die Heatmap erklärt
  „42 Mitglieder, 42 ausgeschlossen“, die Top-10-Rangliste ist gesperrt („Kritische Datenveraltung“).
  Es wurde nichts geschätzt oder erfunden.
- **Live-Tests der Adapter** (`MI_LIVE_TESTS=1`, Daten-Fork): CoinGecko, EZB-Referenzkurse und Yahoo (nur im Test
  freigeschaltet) bestanden. FRED antwortete aus dieser Umgebung mit HTTP 403.

## Reproduzieren

```bash
make venv                                   # .venv + npm ci
make test                                   # Python + Vitest
make lint typecheck
MI_TEST_DATABASE_URL=postgresql+psycopg://…/wegwerf_db .venv/bin/pytest tests/unit tests/integration
DATABASE_URL=postgresql+psycopg://…/leer make migration-check
MI_LIVE_TESTS=1 .venv/bin/pytest tests/integration/data/test_live.py   # echte Quellen (Netz nötig)
# E2E: API, Worker und Web starten, Owner anlegen, dann
cd apps/web && E2E_USERNAME=owner E2E_PASSWORD=… E2E_SCREENSHOTS=../../data/screens npx playwright test
```

Die CI (`.github/workflows/ci.yml`) führt Lint, Typprüfung, Unit- und Integrationstests (SQLite und PostgreSQL), den
Migrationstest, den Backup- und Restore-Test, E2E, einen Sicherheitsscan (pip-audit, bandit, npm audit, gitleaks) und
den Image-Build aus.

## Nachtrag: Befunde beim Bau der Vorschau (Demo-Modus)

Beim Betrieb einer frischen Instanz im Demo-Modus fielen drei Fehler auf, die behoben und mit Tests abgesichert sind:

| Befund | Ursache | Behebung / Test |
|---|---|---|
| Tagesberichte (Morgen/Mittag/Schluss) endeten als „dead“ | `ctx.log(…, created=…)` überschrieb das reservierte `LogRecord.created` → `KeyError` | Job-Logfelder werden umbenannt, wenn sie mit LogRecord-Attributen kollidieren (`safe_log_fields`); `tests/unit/ops/test_runner.py` |
| Ranglisten im Demo-Modus dauerhaft gesperrt | echte Instrumente (Abrufe pausieren im Demo-Modus) zählten als veraltete Kandidaten | im Demo-Modus nur Demo-Instrumente ranken, sonst nie; `tests/integration/ranking/test_ranking_pipeline.py` |
| Ranglisten im Demo-Modus leer | Demo-Aktien hatten nur Kursdaten (Abdeckung 25 % < 70 %) | synthetische, als `synthetic` gekennzeichnete Jahresabschlüsse für Demo-Aktien; `tests/unit/data/test_demo_fundamentals.py` |

Die statische Vorschau (`apps/web/preview`, siehe README) wurde mit Playwright geprüft: 22 Seiten in 1440 und 375 px
ohne Skriptfehler, ohne waagerechten Überlauf und ohne fehlende Aufzeichnungen.

