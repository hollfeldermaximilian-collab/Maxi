# API – malinpaulainvestieren

Versionierte REST-API unter `/v1` (im Browser über dieselbe Herkunft: `/api/v1/...`; Caddy bzw. das Next-Rewrite
leiten `/api/*` an die API weiter). Maschinenlesbar: [`packages/contracts/openapi.json`](../packages/contracts/openapi.json),
TypeScript-Typen: `packages/contracts/api.d.ts`. Die interaktive Dokumentation liegt unter `/api/v1/docs` und ist
nur mit gültiger Sitzung erreichbar.

## Konventionen

* **Anmeldung:** `POST /v1/auth/login` setzt das Cookie `mi_session` (HttpOnly, SameSite=Strict, Secure bei HTTPS) und
  `mi_csrf`. Danach ggf. `POST /v1/auth/totp` mit dem Bestätigungscode. Es gibt keine Registrierung, der Owner wird per CLI angelegt.
  Private Seite (`PRIVATE_MODE`, Standard): Passwort-Anmeldung nur für Inhaber/Admin; Gäste lösen einmalig einen Börsenpass
  ein (`POST /v1/auth/code`). Ohne gültige Sitzung antworten alle Routen außer `/v1/auth/*` und `/v1/system/health` mit 401.
* **CSRF:** Jede ändernde Anfrage (POST/PUT/PATCH/DELETE) sendet den Header `X-CSRF-Token` mit dem Wert des Cookies `mi_csrf`.
* **Fehlerformat:** `{"error": {"code": "…", "message": "…", "details": {…}}}`. Die Meldung ist deutsch, der Code maschinenlesbar.
* **Paginierung:** `?limit=…&cursor=…` → `{"items": [...], "next_cursor": "…" | null, "total": n}`.
* **Zeit:** ISO 8601 in UTC mit `Z`. Werte mit Herkunft tragen ein `freshness`-Objekt:
  `provider`, `license`, `event_time`, `received_at`, `delay_minutes`, `status`
  (`live` | `verzoegert` | `schluss` | `veraltet` | `keine_quelle` | `demo`) und `label`.
* **Lange Vorgänge** (Backtest, Analyse, Bericht) antworten mit `202` und einer Job-ID. Fortschritt kommt über den Stream.
* **Live-Stream:** `GET /v1/stream?channels=quotes,alerts,…&ids=…` (Server-Sent Events). Jedes Ereignis hat eine
  fortlaufende `id` (seq). Nach einem Abbruch holt der Browser über `Last-Event-ID` nach. Ist das Fenster abgelaufen,
  kommt `event: resync`. Heartbeat alle 15 s.
* **Rate-Limits:** Anmeldung 10/min pro IP, teure Endpunkte gesondert. Überschreitung → `429` mit Code `zu_viele_anfragen`.

## Kern-Endpunkte laut Pflichtenheft (Kap. 05)

| Methode | Pfad | Zweck |
|---|---|---|
| GET | `/v1/markets` | Leitindizes mit Frische, Marktstatus je MIC |
| GET | `/v1/instruments/{iid}/bars` | Kurskerzen 1D…MAX (bereinigt/unbereinigt) |
| GET | `/v1/analyses/{analysis_id}` | Analyse mit aufgelösten Belegen |
| GET | `/v1/rankings` | Ranglisten (Top 10 u. a.), gesperrt bei Abdeckung < 70 % |
| POST | `/v1/portfolio/transactions` | Buchung erfassen (409 bei Dublette) |
| POST | `/v1/alerts` | Alarmregel anlegen |
| POST | `/v1/backtests` | Backtest starten (201 direkt bzw. 202 als Job) |

## Alle Endpunkte


### admin

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/admin/alerts` | Get Alert Stats |
| GET | `/v1/admin/analysis-quality` | Get Analysis Quality |
| GET | `/v1/admin/audit` | Audit Log |
| GET | `/v1/admin/backups` | Get Backups |
| GET | `/v1/admin/budget` | Get Budget |
| GET | `/v1/admin/data-age` | Get Data Age |
| GET | `/v1/admin/db` | Get Db Stats |
| GET | `/v1/admin/freshness` | Aktualität je Anlageklasse, älteste Kurse, Instrumente ohne Daten |
| GET | `/v1/admin/jobs` | Get Jobs |
| GET | `/v1/admin/logs` | Logs |
| GET | `/v1/admin/models` | Get Models |
| GET | `/v1/admin/overview` | Overview |
| GET | `/v1/admin/providers` | Datenquellen: Lizenz, öffentliche Anzeige, Schlüssel konfiguriert (ja/nein), Nutzung, letzter Erfolg |
| GET | `/v1/admin/quality` | Datenqualität: quality_check, Quarantäne, Ausreißer |
| GET | `/v1/admin/reconcile` | Datenabgleich: letzter/gewählter Lauf, Befunde, Prüfungen, Schwellen |
| GET | `/v1/admin/reconcile/runs/{run_id}` | Datenabgleich: ein Lauf mit allen Befunden |
| GET | `/v1/admin/security` | Fehlgeschlagene Anmeldungen, Sperren, Sicherheitsereignisse |
| GET | `/v1/admin/sources` | Get Sources |
| GET | `/v1/admin/system` | API, Worker-Heartbeats, Warteschlangen, fehlgeschlagene Jobs |
| GET | `/v1/admin/usage` | Usage |
| GET | `/v1/admin/users` | Nutzerzahlen, Registrierungen je Tag, aktive Sitzungen, gesperrte Konten |

### access-codes (nur Inhaber)

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/access-codes` | Börsenpässe auflisten (legt beim ersten Aufruf die Start-Codes an) |
| POST | `/v1/access-codes` | Neue Börsenpässe erzeugen (`count` 1–20, `label`) |
| PATCH | `/v1/access-codes/{id}` | Bezeichnung ändern |
| POST | `/v1/access-codes/{id}/revoke` | Pass sperren und Sitzungen des Geräts beenden |

### alerts

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/alerts` | Feed |
| POST | `/v1/alerts` | Create Rule |
| POST | `/v1/alerts/deliveries/{delivery_id}/retry` | Retry Delivery |
| GET | `/v1/alerts/push/public-key` | Push Public Key |
| DELETE | `/v1/alerts/push/subscription` | Push Unsubscribe |
| POST | `/v1/alerts/push/subscription` | Push Subscribe |
| POST | `/v1/alerts/read-all` | Read All |
| GET | `/v1/alerts/rules` | List Rules |
| GET | `/v1/alerts/rules/meta` | Rules Meta |
| DELETE | `/v1/alerts/rules/{rule_id}` | Delete Rule |
| GET | `/v1/alerts/rules/{rule_id}` | Get Rule |
| PUT | `/v1/alerts/rules/{rule_id}` | Update Rule |
| POST | `/v1/alerts/rules/{rule_id}/check` | Check Rule |
| GET | `/v1/alerts/settings` | Get Settings  |
| PUT | `/v1/alerts/settings` | Put Settings |
| POST | `/v1/alerts/test` | Test Message |
| GET | `/v1/alerts/unread-count` | Unread Count |
| GET | `/v1/alerts/{alert_id}` | Get Alert |
| POST | `/v1/alerts/{alert_id}/read` | Mark Read |

### analyses

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/analyses` | List Analyses |
| GET | `/v1/analyses/market` | Market |
| GET | `/v1/analyses/quality` | Quality |
| POST | `/v1/analyses/run` | Run |
| GET | `/v1/analyses/status` | Ai Status |
| GET | `/v1/analyses/{analysis_id}` | Get Analysis |

### analytics

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/analytics/compare` | Get Compare |
| POST | `/v1/analytics/dcf` | Post Dcf |
| GET | `/v1/analytics/dcf/defaults/{iid}` | Get Dcf Defaults |
| GET | `/v1/analytics/dcf/models` | List Models |
| POST | `/v1/analytics/dcf/models` | Save Model |
| DELETE | `/v1/analytics/dcf/models/{mid}` | Delete Model |
| GET | `/v1/analytics/multiples/{iid}` | Get Multiples |

### assistant

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/assistant/status` | Status |
| GET | `/v1/assistant/threads` | Threads |
| POST | `/v1/assistant/threads` | Create Thread |
| DELETE | `/v1/assistant/threads/{thread_id}` | Delete Thread |
| GET | `/v1/assistant/threads/{thread_id}` | Get Thread |
| PATCH | `/v1/assistant/threads/{thread_id}` | Rename Thread |
| POST | `/v1/assistant/threads/{thread_id}/messages` | Post Message |

### auth

| Methode | Pfad | Beschreibung |
|---|---|---|
| POST | `/v1/auth/code` | Börsenpass einlösen (nur private Seite; einmalig, merkt das Gerät) |
| GET | `/v1/auth/legal` | Legal Info |
| POST | `/v1/auth/login` | Login |
| POST | `/v1/auth/logout` | Logout |
| POST | `/v1/auth/password` | Change Password |
| GET | `/v1/auth/password/policy` | Password Policy |
| POST | `/v1/auth/recovery-codes` | Regenerate Recovery Codes |
| GET | `/v1/auth/session` | Session Info |
| GET | `/v1/auth/sessions` | List Sessions |
| POST | `/v1/auth/sessions/revoke-others` | Revoke Others |
| DELETE | `/v1/auth/sessions/{session_id}` | Delete Session |
| POST | `/v1/auth/totp` | Totp Verify |
| POST | `/v1/auth/totp/disable` | Totp Disable |
| POST | `/v1/auth/totp/enable` | Totp Enable |
| POST | `/v1/auth/totp/setup` | Totp Setup |
| GET | `/v1/auth/totp/status` | Totp Status |

### backtests

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/backtests` | List Backtests |
| POST | `/v1/backtests` | Create Backtest |
| GET | `/v1/backtests/{rid}` | Get Backtest |

### calendar

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/calendar` | List Events |
| POST | `/v1/calendar/manual` | Add Manual |
| DELETE | `/v1/calendar/manual/{event_id}` | Delete Manual |
| POST | `/v1/calendar/refresh` | Refresh |
| GET | `/v1/calendar/upcoming` | Upcoming |

### data

| Methode | Pfad | Beschreibung |
|---|---|---|
| POST | `/v1/data/backfill/{instrument_id}` | Backfill |
| GET | `/v1/data/config` | Get Config |
| PUT | `/v1/data/config` | Put Config |
| GET | `/v1/data/entitlements` | Entitlements |
| GET | `/v1/data/instruments/{instrument_id}/provenance` | Provenance |
| GET | `/v1/data/quarantine` | Quarantine List |
| GET | `/v1/data/quotes/{instrument_id}/raw` | Quote Raw |
| POST | `/v1/data/social/test` | Social Test |
| GET | `/v1/data/social/youtube/channels` | Youtube Channels |
| GET | `/v1/data/sources` | Sources |
| GET | `/v1/data/status` | Status |

### graph

| Methode | Pfad | Beschreibung |
|---|---|---|
| POST | `/v1/graph/edges` | Post Edge |
| DELETE | `/v1/graph/edges/{edge_id}` | Delete Edge |
| GET | `/v1/graph/{instrument_id}` | Get Graph |

### ideas

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/ideas` | List Ideas |
| POST | `/v1/ideas/calculator` | Calculator |
| GET | `/v1/ideas/radar` | Radar |
| GET | `/v1/ideas/{idea_id}` | Get Idea |
| POST | `/v1/ideas/{idea_id}/status` | Change Status |

### institutional

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/institutional` | Get Institutional |
| GET | `/v1/institutional/filers/{cik}` | Get Filer |

### instruments

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/instruments` | List Instruments |
| GET | `/v1/instruments/facets` | Get Facets |
| GET | `/v1/instruments/{iid}` | Get Instrument |
| GET | `/v1/instruments/{iid}/bars` | Get Bars |
| GET | `/v1/instruments/{iid}/fundamentals` | Get Fundamentals |
| GET | `/v1/instruments/{iid}/quellen-check` | Bis zu drei seriöse, unabhängige Quellen mit Seriositätseinordnung |
| GET | `/v1/instruments/{iid}/signals` | Get Signals |
| GET | `/v1/instruments/{iid}/technicals` | Get Technicals |

### macro

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/macro/dashboard` | Macro Dashboard |
| POST | `/v1/macro/refresh` | Refresh |
| GET | `/v1/macro/regime` | Get Regime |
| GET | `/v1/macro/regime/history` | Regime History |
| GET | `/v1/macro/series` | List Series |
| GET | `/v1/macro/series/{series_id}` | Get Series |
| GET | `/v1/macro/yield-curve` | Yield Curve |

### markets

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/markets` | Get Overview |
| GET | `/v1/markets/analysis` | Get Analysis |
| GET | `/v1/markets/assets/{asset_class}` | Get Assets |
| GET | `/v1/markets/breadth` | Get Breadth |
| GET | `/v1/markets/crypto/global` | Get Crypto Global |
| GET | `/v1/markets/fx/matrix` | Get Fx Matrix |
| GET | `/v1/markets/heatmap` | Get Heatmap |
| GET | `/v1/markets/hours` | Get Hours |
| GET | `/v1/markets/movers` | Get Movers |
| GET | `/v1/markets/sectors` | Get Sectors |
| GET | `/v1/markets/universes` | Get Universes |

### me

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/me` | Me |
| PUT | `/v1/me` | Update Me |
| POST | `/v1/me/delete` | Delete Me |
| GET | `/v1/me/export` | Export |
| GET | `/v1/me/prefs` | Get Prefs |
| PATCH | `/v1/me/prefs` | Put Prefs |
| PUT | `/v1/me/prefs` | Put Prefs |
| POST | `/v1/me/prefs/reset` | Reset Prefs |

### news

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/news` | List News |
| GET | `/v1/news/clusters` | List Clusters |
| GET | `/v1/news/clusters/{cluster_id}` | Get Cluster |
| POST | `/v1/news/ingest` | Trigger Ingest |
| GET | `/v1/news/sentiment` | News Sentiment |
| GET | `/v1/news/sources` | List Sources |
| GET | `/v1/news/sources/feeds` | List Feeds |
| GET | `/v1/news/sources/youtube/search` | Youtube Channel Search |
| PUT | `/v1/news/sources/{source_key}` | Put Source |
| GET | `/v1/news/{news_id}` | Get News |

### paper

| Methode | Pfad | Beschreibung |
|---|---|---|
| POST | `/v1/paper/follow-ideas/run` | Run Follow Ideas |
| GET | `/v1/paper/history/{pid}` | Paper History |
| GET | `/v1/paper/orders` | List Paper Orders |
| POST | `/v1/paper/orders` | Submit Paper Order |
| POST | `/v1/paper/orders/{oid}/cancel` | Cancel Paper Order |
| GET | `/v1/paper/portfolios` | List Paper |
| POST | `/v1/paper/portfolios` | Create Paper |
| GET | `/v1/paper/portfolios/{pid}` | Get Paper |
| PATCH | `/v1/paper/portfolios/{pid}` | Update Paper |

### portfolio

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/portfolio` | List Portfolios |
| POST | `/v1/portfolio` | Create Portfolio |
| POST | `/v1/portfolio/import/{batch_id}/commit` | Import Commit |
| POST | `/v1/portfolio/import/{batch_id}/rollback` | Import Rollback |
| GET | `/v1/portfolio/instrument/{instrument_id}` | Instrument Position |
| GET | `/v1/portfolio/journal` | Get Journal |
| POST | `/v1/portfolio/journal` | Create Journal |
| DELETE | `/v1/portfolio/journal/{entry_id}` | Delete Journal |
| PUT | `/v1/portfolio/journal/{entry_id}` | Update Journal |
| GET | `/v1/portfolio/tax/rules` | Get Tax Rules |
| PUT | `/v1/portfolio/tax/rules` | Put Tax Rules |
| GET | `/v1/portfolio/transactions` | List Transactions |
| POST | `/v1/portfolio/transactions` | Create Transaction |
| DELETE | `/v1/portfolio/transactions/{transaction_id}` | Delete Transaction |
| PUT | `/v1/portfolio/transactions/{transaction_id}` | Update Transaction |
| DELETE | `/v1/portfolio/{portfolio_id}` | Delete Portfolio |
| GET | `/v1/portfolio/{portfolio_id}` | Get Portfolio |
| PUT | `/v1/portfolio/{portfolio_id}` | Update Portfolio |
| GET | `/v1/portfolio/{portfolio_id}/allocations` | Get Allocations |
| GET | `/v1/portfolio/{portfolio_id}/export` | Export |
| POST | `/v1/portfolio/{portfolio_id}/import/preview` | Import Preview |
| GET | `/v1/portfolio/{portfolio_id}/imports` | List Imports |
| GET | `/v1/portfolio/{portfolio_id}/insights` | Get Insights |
| GET | `/v1/portfolio/{portfolio_id}/performance` | Get Performance |
| GET | `/v1/portfolio/{portfolio_id}/tax` | Get Tax |
| PUT | `/v1/portfolio/{portfolio_id}/tax-profile` | Put Tax Profile |

### predictions

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/predictions` | List Predictions |
| GET | `/v1/predictions/stats` | Prediction Stats |

### rankings

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/rankings` | Get Rankings |
| GET | `/v1/rankings/history` | Ranking History |
| POST | `/v1/rankings/rebuild` | Rebuild |
| GET | `/v1/rankings/{ranking_id}` | Get Ranking |

### reports

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/reports` | List Reports |
| POST | `/v1/reports/generate` | Generate |
| GET | `/v1/reports/latest` | Latest |
| GET | `/v1/reports/{report_id}` | Get Report |
| GET | `/v1/reports/{report_id}/text` | Get Report Text |

### risk

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/risk/instrument/{instrument_id}` | Get Instrument Risk |
| POST | `/v1/risk/montecarlo` | Post Montecarlo |
| GET | `/v1/risk/portfolio/{portfolio_id}` | Get Portfolio Risk |
| GET | `/v1/risk/scenarios` | Get Scenarios |
| POST | `/v1/risk/stress` | Post Stress |

### scores

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/scores/versions` | Score Versions |
| GET | `/v1/scores/weights` | Get Weights |
| PUT | `/v1/scores/weights` | Put Weights |
| GET | `/v1/scores/{instrument_id}` | Get Score |
| POST | `/v1/scores/{instrument_id}/recompute` | Recompute Score |

### screener

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/screener/export` | Export |
| GET | `/v1/screener/fields` | Fields |
| POST | `/v1/screener/parse` | Parse |
| POST | `/v1/screener/run` | Run |
| GET | `/v1/screener/saved` | List Saved |
| POST | `/v1/screener/saved` | Create Saved |
| DELETE | `/v1/screener/saved/{sid}` | Delete Saved |
| GET | `/v1/screener/saved/{sid}` | Get Saved |
| PATCH | `/v1/screener/saved/{sid}` | Update Saved |

### search

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/search` | Search |

### sentiment

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/sentiment` | Get Sentiment |
| GET | `/v1/sentiment/history` | Sentiment History |

### settings

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/settings` | All Settings |
| GET | `/v1/settings/secrets` | Secrets Status |
| PUT | `/v1/settings/secrets/{name}` | Set Secret |
| GET | `/v1/settings/{key}` | Get Setting |
| PUT | `/v1/settings/{key}` | Put Setting |
| POST | `/v1/settings/{key}/reset` | Reset Setting |

### strategies

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/strategies` | List Strategies |
| POST | `/v1/strategies` | Create Strategy |
| GET | `/v1/strategies/meta` | Strategies Meta |
| POST | `/v1/strategies/validate` | Validate Strategy |
| DELETE | `/v1/strategies/{sid}` | Archive Strategy |
| GET | `/v1/strategies/{sid}` | Get Strategy |
| PATCH | `/v1/strategies/{sid}` | Update Strategy |
| POST | `/v1/strategies/{sid}/promote` | Promote |
| POST | `/v1/strategies/{sid}/rollback` | Rollback |

### stream

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/stream` | Stream |
| GET | `/v1/stream/status` | Stream Status |

### system

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/system/circuits` | List Circuits |
| GET | `/v1/system/dead-letter` | Dead Letter |
| GET | `/v1/system/health` | Health |
| GET | `/v1/system/jobs` | List Jobs |
| GET | `/v1/system/jobs/registry` | Job Registry |
| GET | `/v1/system/jobs/{job_id}` | Get Job |
| GET | `/v1/system/metrics` | Metrics Json |
| GET | `/v1/system/metrics/prometheus` | Metrics Prometheus |
| GET | `/v1/system/schedules` | List Schedules |
| POST | `/v1/system/schedules/{name}/pause` | Pause Schedule |
| POST | `/v1/system/schedules/{name}/resume` | Resume Schedule |
| GET | `/v1/system/workers` | List Workers |

### trends

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/trends` | List Trends |
| GET | `/v1/trends/{theme_id}` | Get Trend |

### watchlists

| Methode | Pfad | Beschreibung |
|---|---|---|
| GET | `/v1/watchlists` | List Watchlists |
| POST | `/v1/watchlists` | Create Watchlist |
| GET | `/v1/watchlists/containing/{instrument_id}` | Containing |
| DELETE | `/v1/watchlists/{wl_id}` | Delete Watchlist |
| GET | `/v1/watchlists/{wl_id}` | Get Watchlist |
| PUT | `/v1/watchlists/{wl_id}` | Update Watchlist |
| POST | `/v1/watchlists/{wl_id}/items` | Add Item |
| DELETE | `/v1/watchlists/{wl_id}/items/{item_id}` | Remove Item |
| PUT | `/v1/watchlists/{wl_id}/items/{item_id}` | Update Item |
