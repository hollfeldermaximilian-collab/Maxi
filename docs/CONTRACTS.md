# Verträge, Zuständigkeiten und Regeln für die parallele Entwicklung

Maßgeblich ist das Pflichtenheft `Market_Intelligence_Masterprompt.pdf` (Kap. 01–19) samt
Master-Prompt. Dieses Dokument legt fest, **wer welche Dateien besitzt** und **welche
Schnittstellen stabil sind**, damit alle Forks gleichzeitig arbeiten können.

## 0. Grundregeln (gelten für jeden Fork)

1. **Keine erfundenen Daten.** Kurse, Nachrichten, Kennzahlen stammen aus einer Quelle mit
   Provenienz (provider, event_time, received_at, license). Fehlt eine Quelle: Status
   `keine_quelle` bzw. „nicht verfügbar“, niemals Nullen oder Platzhalterwerte. Synthetische
   Daten nur in Tests und im klar markierten Demo-Modus (`provider="synthetic"`, `license="demo"`).
2. **Keine Funktionsattrappen.** Jeder Button tut etwas oder erscheint nicht. Fehlt ein Schlüssel oder
   eine Lizenz, zeigt die Funktion den Konfigurationszustand mit Erklärung („Finnhub-Schlüssel fehlt –
   in Einstellungen › Datenquellen hinterlegen“).
3. **Sprache:** Oberfläche, Fehlermeldungen und Doku auf Deutsch (Zahlen im Format de-DE).
   Code-Bezeichner englisch.
4. **Dateibesitz:** Ein Fork ändert NUR Dateien in seinen Pfaden (Abschnitt 2). Braucht er etwas
   von einem anderen Bereich, programmiert er gegen den Vertrag in diesem Dokument und notiert
   Wünsche in `docs/requests/<FORK>.md`. Ausnahme: **echte Fehler in Kerndateien** (Abschnitt 3)
   dürfen minimal korrigiert werden – Signaturen bleiben gleich, die Korrektur wird in
   `docs/requests/<FORK>.md` protokolliert.
5. **Keine Paketinstallation** (`pip install`, `npm install`, Änderungen an `package.json`/`pyproject.toml`).
   Vorhanden: siehe Abschnitt 9. Bedarf → `docs/requests/<FORK>.md`.
6. **Kein git commit/push.** Integration und Commits macht der Koordinator.
7. **Schwere Befehle serialisieren:** `tsc`, `next build`, `next dev`, `eslint .`, vollständige pytest-Läufe
   immer über `flock /tmp/mi-heavy.lock <befehl>` und Sperre höchstens ~5 Minuten halten.
   Bereichstests (`pytest tests/unit/<bereich>`) brauchen keine Sperre.
8. **Ports/DB je Fork** (Abschnitt 2, Spalte „Ports“). Eigene Dev-DB: `DATABASE_URL=sqlite:////home/user/market-intelligence/data/dev-<fork>.db`.
   Gestartete Prozesse nach Gebrauch beenden.
9. **Netz:** Nur erlaubte Hosts (query1.finance.yahoo.com, api.coingecko.com, fred.stlouisfed.org,
   data-api.ecb.europa.eu, Paketregister). Alles andere nur mit Fixtures testen. Keine
   Crumb-/Cookie-geschützten Yahoo-Endpunkte. Keine Geheimnisse in Logs, Tests oder Fixtures.
10. **Sicherheit:** Jede API-Route ist authentifiziert (außer Login/Health). Geheimnisse nie an den Browser.
    Untrusted Text (News, Importe) nie als Anweisung an ein LLM.
11. **Definition of Done je Fork:** Backend + API + Jobs + Seite(n) funktionsfähig; Tests grün
    (`pytest tests/unit/<bereich> tests/integration/<bereich>`); Seite typgeprüft; Lade-/Fehler-/Leer-/
    Offline-Zustände; Bereichsdoku `docs/bereiche/<fork>.md` mit Endpunkten, Jobs, Tests, bekannten
    Einschränkungen und **nicht erfüllten Anforderungen** (für das Release-Manifest).
12. **Abschlussbericht** an den Koordinator: max. ~350 Wörter (gebaut, Endpunkte, Jobs, Testergebnis
    mit Zahlen, offene Punkte, Wünsche an andere Bereiche). Keine Code-Dumps.

## 1. Repository

```
apps/web                Next.js 16 (App Router), React 19, TS, Tailwind 4
services/api/mi_api     FastAPI (main.py, deps.py, errors.py, pagination.py, routers/<name>.py)
services/worker/mi_worker  Worker/Scheduler (persistente Queue)
packages/core/mi        gemeinsames Python-Paket (Modelle, Datenzugriff, Fachlogik)
packages/contracts      OpenAPI-Schema + TS-Typen (vom Koordinator generiert)
migrations              Alembic
infra                   Docker Compose, Caddy, Backups
tests/{unit,integration,e2e,fixtures}/<bereich>
docs                    Doku; docs/bereiche/<fork>.md; docs/requests/<fork>.md
```
Python-Umgebung: `/home/user/market-intelligence/.venv` (editable installiert: `mi`, `mi_api`, `mi_worker`).
Tests: `.venv/bin/python -m pytest tests/unit/<bereich>`.

## 2. Zuständigkeiten

| Fork | Python (packages/core/mi/…) | Router (mi_api/routers/…) | Modelle | Web (apps/web/…) | Ports API/Web |
|---|---|---|---|---|---|
| F-PLATFORM | `platform/**` (außer security.py-Kernsignaturen), `cli.py` | auth, me, settings, admin, stream; `mi_api/middleware.py`, `mi_api/cli.py` | models_platform.py | `app/login/**`, `app/rechtliches/**`, `app/(app)/einstellungen/**`, `app/(app)/admin/**`, `components/platform/**`, `lib/types/platform.ts` | 8101/3101 |
| F-OPS | `ops/**` | system | models_ops.py | `components/ops/**` | 8102 |
| — | `services/worker/**`, `migrations/**`, `infra/**`, `.github/**`, `Makefile`, `docs/BETRIEB.md`, `docs/adr/**`, `.env.example`, `tests/*/ops/**` | | | | |
| F-DATA | `data/**` (Kernfunktionen s. §3 stabil), `providers/**`, `universe.py` | search, data | models_data.py | `components/data/**` | 8103 |
| F-WEB-SHELL | – | – | – | alles unter `apps/web` außer den Bereichsordnern anderer Forks und `components/charts/**`; insbesondere `app/layout.tsx`, `app/(app)/layout.tsx`, `app/(app)/page.tsx`, `app/globals.css`, `components/{shell,ui,dashboard}/**`, `lib/**` (außer `lib/types/<bereich>.ts`), `middleware.ts`, Konfigurationen (eslint, vitest, playwright) | 3104 |
| F-WEB-CHARTS | – | – | – | `components/charts/**`, `app/(dev)/diagramme/**` | 3105 |
| F-MARKETS | `markets/**` | markets | models_markets.py | `app/(app)/{maerkte,etfs,krypto,rohstoffe,devisen-anleihen}/**`, `components/markets/**`, `lib/types/markets.ts` | 8106/3106 |
| F-INSTRUMENT | `analytics/**`, `instruments/**` | instruments, analytics | models_instrument.py | `app/(app)/{aktien,instrumente,vergleich}/**`, `components/instrument/**`, `lib/types/instrument.ts` | 8107/3107 |
| F-RANKING | `scoring/**` | rankings, ideas | models_ranking.py | `app/(app)/ideen/**`, `components/ranking/**`, `lib/types/ranking.ts` | 8108/3108 |
| F-AI | `ai/**` | analyses, assistant | models_ai.py | `app/(app)/{ki-analysen,assistent}/**`, `components/ai/**`, `lib/types/ai.ts` | 8109/3109 |
| F-NEWS | `news/**` | news | models_news.py | `app/(app)/nachrichten/**`, `components/news/**`, `lib/types/news.ts` | 8110/3110 |
| F-MACRO | `macro/**`, `reports/**` | macro, calendar, reports | models_macro.py | `app/(app)/{wirtschaft,kalender,berichte}/**`, `components/macro/**`, `lib/types/macro.ts` | 8111/3111 |
| F-PORTFOLIO | `portfolio/**`, `risk/**` | portfolio, risk | models_portfolio.py | `app/(app)/portfolio/**`, `components/portfolio/**`, `lib/types/portfolio.ts` | 8112/3112 |
| F-ALERTS | `alerts/**` (notify.py-Signatur stabil) | watchlists, alerts | models_alerts.py | `app/(app)/{watchlists,alerts}/**`, `components/alerts/**`, `public/sw.js`, `lib/types/alerts.ts` | 8113/3113 |
| F-STRATEGY | `strategy/**`, `screener/**` | strategies, screener | models_strategy.py | `app/(app)/{strategien,screener}/**`, `components/strategy/**`, `lib/types/strategy.ts` | 8114/3114 |

Tests: `tests/unit/<bereich>/`, `tests/integration/<bereich>/`, Fixtures `tests/fixtures/<bereich>/` –
`<bereich>` = platform, ops, data, markets, instrument, ranking, ai, news, macro, portfolio, alerts, strategy, web.
Jobs: `mi/<bereich>/jobs.py` (Liste `mi.jobs.JOB_MODULES`). Einstellungen: `settings_store.register_defaults("<bereich>", {...})`
in einem Modul des Bereichs (Schlüssel muss neu sein).

## 3. Kerndateien (Koordinator; stabile Signaturen)

| Datei | Inhalt |
|---|---|
| `mi/config.py` | `get_settings()` (Umgebungsvariablen) |
| `mi/db.py` | `Base`, `configure(url)`, `get_engine()`, `session_scope()`, `new_session()`, `get_db()`, `create_all()`, `is_sqlite()`. **Nie** `engine`/`SessionLocal` importieren. |
| `mi/models.py` | Kerntabellen (Kap. 05). Neue Tabellen nur in `mi/models_<bereich>.py`; Zusatzfelder über vorhandene JSON-Spalten (`meta`, `data`, `details`). |
| `mi/models_all.py` | registriert alle Bereichsmodelle |
| `mi/settings_store.py` | `get(key)`, `put(key, value)`, `register_defaults`, `get_secret/set_secret/secret_status`, `provider_enabled(name)` |
| `mi/jobs.py` | `@job(name, queue=, schedule=Every/Cron/OnEvent, timeout=, max_attempts=, market_hours=, provider=, cost_category=)`, `enqueue(db, name, payload, idem_key=)`, `backoff_seconds`, `REGISTRY`, `JOB_MODULES` |
| `mi/bus.py` | `publish(db, channel, payload) -> seq`, `since`, `latest_seq`, `oldest_seq`, `prune`; Kanäle: quotes, alerts, jobs, rankings, news, analyses, system, portfolio |
| `mi/data/read.py` | `instrument(db, id|ticker|isin)`, `instruments(db, asset_class=, membership=)`, `by_provider_symbol`, `provider_symbol`, `quote_view(q, inst)`, `quotes(db, ids) -> {id: QuoteView}`, `last_price`, `bars(db, id, interval="1d", start, end, adjusted=True, complete_only=False, limit=None) -> DataFrame`, `daily_closes(db, ids, start)`, `fundamentals(db, id, metrics, as_of)`, `latest_fundamentals(db, id, as_of)`, `fx_rate(db, from, to, at=None)`, `venue` |
| `mi/data/freshness.py` | `assess(event_time, received_at, provider, license, delay_minutes, mic, now, max_age) -> Freshness` |
| `mi/data/calendar.py` | `market_state(mic, at) -> MarketState`, `any_open(mics)`; Pseudo-MICs `CRYPTO`, `FX` |
| `mi/platform/security.py` | Argon2id, `create_session`, `resolve_session`, `revoke_session`, Cookie-/Header-Namen |
| `mi/platform/audit.py` | `audit(db, action, user_id=, target=, ip=, **details)` |
| `mi/platform/budget.py` | `status(db, category)`, `allow(db, category, expensive)`, `record(db, provider, cost_usd, …)` |
| `mi/alerts/notify.py` | `raise_alert(db, category=markt|daten|system, kind, title, message, dedupe_key, priority=niedrig|normal|hoch|kritisch, instrument_id, rule_id, user_id, data, cooldown_minutes)` |
| `mi/ai/llm.py` | `available(db)`, `structured(db, task, prompt_version, system, user, schema, untrusted=[…], effort, max_tokens, expensive) -> LLMResult` (Interna: F-AI) |
| `mi/scoring/types.py` | `FactorScore` (siehe §5) |
| `mi/testing.py` | synthetische Fabriken: `make_instrument`, `make_bars`, `make_quote`, `make_owner`, `make_venue` |
| `mi_api/main.py` | Router-Registry `ROUTER_MODULES`, Präfix `/v1` |
| `mi_api/deps.py` | `get_db`, `current_user` (Cookie + 2FA + CSRF bei Mutationen), `require_admin`, `require_owner`, `rate_limit(name, limit, window)`, `client_ip` |
| `mi_api/errors.py` | `ApiError(status, code, message, details)`, `not_found(what)` |
| `mi_api/pagination.py` | `Page` (Depends) → `page.offset`, `page.limit`, `page.result(items, total)` |
| `tests/conftest.py` | Fixtures `db`, `engine`, `client` (angemeldeter Eigentümer, CSRF gesetzt), `anon`, `owner` |

## 4. API-Konventionen

* Basis `/v1`; Router: `router = APIRouter(prefix="/<pfad>", tags=["<Bereich>"], dependencies=[Depends(current_user)])`.
  Pflichtpfade lt. Pflichtenheft: `GET /v1/markets`, `GET /v1/instruments/{id}/bars`, `GET /v1/analyses/{id}`,
  `GET /v1/rankings`, `POST /v1/portfolio/transactions`, `POST /v1/alerts` (Regel anlegen), `POST /v1/backtests`.
* Fehler: `{"error": {"code", "message", "details"}}` über `ApiError`. Listen: `{"items", "next_cursor", "total"}`.
* Zeitstempel ISO-8601 UTC mit `Z` (`mi.util.iso`). Marktdaten als JSON-Zahlen. **Geldbeträge aus Portfolio/Steuer als
  Dezimal-Strings** (`"1234.56"`), Berechnung mit `Decimal`.
* Jede Marktdatenantwort trägt Provenienz/Aktualität: `freshness` (Objekt aus `freshness.assess`).
  Statuswerte: `live | verzoegert | schluss | veraltet | keine_quelle | demo`.
* Berechnungen serverseitig. Request-Pfade lesen nur die DB (keine Anbieteraufrufe im Request); teure
  Neuberechnungen per `enqueue` (Antwort `202 {"job_id"}`), günstige deterministische Rechnungen
  (DCF mit Nutzerannahmen, Positionsrechner) direkt.
* Konfigurationszustand statt Fehler: `{"status": "nicht_konfiguriert", "reason": "...", "action": "Einstellungen › Datenquellen"}`.
* Pydantic-Modelle für Request-Bodies; Antworten dürfen Dicts sein, müssen aber JSON-sicher sein (`mi.util.clean`).

### Stream (SSE, Eigentümer F-PLATFORM; Produzenten alle)
`GET /v1/stream?channels=quotes,alerts&ids=1,2,3&since=<seq>` (text/event-stream)
* Erstes Ereignis `event: snapshot` – `{"seq": <latest>, "quotes": {"<id>": QuoteView}}` (nur bei channel quotes + ids).
* Danach `id: <seq>` + `data: {"seq","channel","ts","data"}`; bei zu alter Sequenz `event: resync`.
* Heartbeat-Kommentar alle 15 s. Reconnect: Browser sendet `Last-Event-ID`.
* Kursänderungen veröffentlicht F-DATA: `bus.publish(db, "quotes", read.quote_view(q, inst))`.

## 5. Fachliche Querschnittsverträge (Python)

**Faktor-Scores (Kap. 09).** `mi/scoring/types.py`:
```python
@dataclass
class FactorScore:
    score: float            # 0..100, höher = besser (bei risk_quality: höher = geringeres Risiko)
    reason: str             # deutscher Satz, warum
    metrics: list[dict]     # [{"name","value","unit","source","as_of","period"}]
    confidence: float = 1.0 # 0..1 (Datenlage)
    as_of: datetime | None = None
```
Lieferanten (geben `None`, wenn Daten fehlen – **keine neutrale Ersatzbewertung**):
| Faktor | Funktion | Fork |
|---|---|---|
| technical | `mi.analytics.technical.factor_score(db, iid) -> FactorScore | None` | F-INSTRUMENT |
| fundamental, growth, valuation, stability | `mi.analytics.fundamental.factor_scores(db, iid) -> dict[str, FactorScore | None]` | F-INSTRUMENT |
| sentiment, news | `mi.news.scoring.factor_scores(db, iid) -> dict[str, FactorScore | None]` (`sentiment`, `news`) | F-NEWS |
| sector | `mi.markets.scoring.sector_factor(db, iid) -> FactorScore | None` | F-MARKETS |
| risk_quality | `mi.risk.metrics.risk_quality_factor(db, iid) -> FactorScore | None` | F-PORTFOLIO |
F-RANKING aggregiert: `Score = Σ(w_i·s_i)/Σ(w_i)` über verfügbare Faktoren, `Coverage = Σ verfügbare Gewichte / Σ alle`,
Bewertungsklassen 85–100 sehr positiv, 70–84 positiv, 50–69 neutral, 30–49 negativ, 0–29 sehr negativ.
Bis Lieferanten fertig sind, testet F-RANKING mit monkeypatch; fehlende Module → Faktor `None`.

**Weitere Lesefunktionen (stabil, vom genannten Fork bereitzustellen):**
* F-INSTRUMENT `mi.analytics.technical`: `rsi(close, n=14)`, `macd(close, 12, 26, 9) -> DataFrame[macd,signal,hist]`,
  `sma`, `ema`, `bollinger(close, 20, 2) -> DataFrame[mid,upper,lower]`, `atr(df, 14)`, `vwap(df)`,
  `momentum(close, n)`, `snapshot(db, iid, timeframe="1d") -> dict` (Indikatoren, Signale, Einstiegsstatus).
  Einstiegsstatus: `attraktiv | ruecksetzer_abwarten | bestaetigung_abwarten | beobachten | keine_gelegenheit`.
* F-INSTRUMENT `mi.analytics.fundamental`: `snapshot(db, iid) -> dict`, `dcf(inputs: dict) -> dict`.
* F-RANKING `mi.scoring.read`: `latest_score(db, iid) -> dict | None`, `latest_ranking(db, list_kind) -> dict | None`;
  `mi.scoring.calculator.position_size(capital, risk_fraction, entry, stop, target=None, fees=0, slippage=0, fx_rate=1, lot_size=1) -> dict`.
* F-MACRO `mi.macro.regime.current(db) -> dict` (`regime`, `probabilities`, `uncertainty`, `as_of`, `drivers`);
  `mi.macro.events.upcoming(db, instrument_id=None, days=14) -> list[dict]`.
* F-NEWS `mi.news.read.latest(db, instrument_id=None, limit=20) -> list[dict]`.
* F-AI `mi.ai.components.run(db, component, instrument_id=None, scope=None) -> Analysis`;
  `mi.ai.chief.analyze_instrument(db, iid) -> Analysis`.
* F-PORTFOLIO `mi.portfolio.read.holdings(db, portfolio_id) -> list[dict]`; `mi.risk.metrics.returns_stats(series) -> dict`.
* F-STRATEGY `mi.strategy.paper.submit_order(db, portfolio_id, instrument_id, side, quantity, order_type="market", limit_price=None) -> dict`.
* F-OPS `mi.ops.circuit.breaker(provider) -> CircuitBreaker` (`allow()`, `success()`, `failure()`), `mi.ops.logging.setup()` (JSON-Logs, Redaktion von Geheimnissen).
* F-DATA `mi.data.universe.ensure_instruments(db)`, Anbieter-Registry `mi.providers.registry` (Entitlements je Anbieter: Abdeckung, Verzögerung, Historie, Limits, Kosten, Lizenz).

Zuordnung Paper-Trading: Engine und „Musterdepot folgt Tagesideen“ → F-STRATEGY. Prognose-Archiv,
Trefferquoten, Kalibrierung, Erfolgsstatistik → F-RANKING. Berichte inkl. Abendvergleich → F-MACRO.

## 6. Web-Verträge (apps/web)

**Routen** (Sidebar-Reihenfolge lt. Kap. 02): `/` Übersicht · `/maerkte` · `/aktien` · `/etfs` · `/krypto` ·
`/rohstoffe` · `/devisen-anleihen` · `/ki-analysen` · `/ideen` · `/screener` · `/wirtschaft` · `/nachrichten` ·
`/kalender` · `/portfolio` · `/watchlists` · `/strategien` · `/assistent` · `/alerts` · `/einstellungen` · `/admin`.
Zusätzlich: `/instrumente/[id]` (Detailseite für jede Anlageklasse), `/vergleich?ids=…`, `/berichte`,
`/login`, `/rechtliches/{impressum,datenschutz,nutzungsbedingungen,risikohinweise}`.
Seiten liegen unter `app/(app)/<route>/page.tsx` (Shell-Layout mit Anmeldung) und sind Client-Komponenten,
die über TanStack Query laden.

**Design-Tokens** (Tailwind-Klassen, definiert in `app/globals.css` von F-WEB-SHELL):
`bg-bg` (#090909) · `bg-surface` (#111111) · `bg-surface-2` (#171717) · `border-line` (#262626) · `text-fg` (#F5F5F5) ·
`text-muted` (#A0A0A0) · `text-faint` (#6B6B6B) · `text-up`/`bg-up` (#22C55E) · `text-down`/`bg-down` (#EF4444) ·
`text-accent`/`bg-accent` (Blau, nur neutrale Interaktion) · `text-warn`/`bg-warn` (Bernstein, veraltete Daten).
Hellmodus: weißer Hintergrund, dunklere kontrastreiche Statusfarben – gleiche Klassennamen (CSS-Variablen).
Schrift Geist/Geist Mono, Tabellenziffern global, Radius 4–8 px (`rounded`, `rounded-md`), kaum Schatten,
**dünne Trennlinien statt Kartenwände** (`border-line`, `divide-line`). Animationen 150–250 ms, `motion-safe:`.
Farbe nie allein: Vorzeichen, ▲/▼ oder Text zusätzlich.

**Bibliotheken (F-WEB-SHELL, Signaturen verbindlich):**
```ts
// @/lib/api
export class ApiError extends Error { status: number; code: string; details?: unknown }
export function api<T>(path: string, init?: { method?: "GET"|"POST"|"PUT"|"PATCH"|"DELETE"; body?: unknown;
  query?: Record<string, string|number|boolean|null|undefined>; signal?: AbortSignal }): Promise<T>
  // path beginnt mit "/v1/…"; ruft "/api/v1/…" auf; setzt X-CSRF-Token aus Cookie mi_csrf; 401 → /login
export function useApi<T>(path: string | null, opts?: { query?: Record<string, …>; refetchInterval?: number;
  enabled?: boolean }): UseQueryResult<T, ApiError>   // behält vorherige Daten beim Nachladen
export function useApiMutation<TBody = unknown, TRes = unknown>(method: "POST"|"PUT"|"PATCH"|"DELETE",
  path: string | ((body: TBody) => string), opts?: { invalidate?: string[] }): UseMutationResult<TRes, ApiError, TBody>
// @/lib/format  (de-DE, "–" für null/undefined)
fmtNumber(v, digits?) fmtPrice(v, currency?, digits?) fmtPct(v, digits = 2, signed = true) fmtSigned(v, digits?)
fmtMoney(v: number|string, currency = "EUR") fmtCompact(v) /* 1,2 Mrd. */ fmtDate(iso) fmtDateTime(iso) fmtTime(iso)
fmtRelative(iso) /* vor 3 Min. */ fmtAge(seconds)
// @/lib/stream
useStream(channels: string[], onEvent: (ev: StreamEvent) => void, opts?: { ids?: number[] }): void
useLiveQuotes(ids: number[]): Record<number, QuoteView>   // Snapshot + Updates, reconnect-sicher
useStreamStatus(): "verbunden" | "verbinde" | "getrennt"
// @/lib/types/core
type Freshness = { status: "live"|"verzoegert"|"schluss"|"veraltet"|"keine_quelle"|"demo"; label: string;
  provider: string|null; license: string|null; event_time: string|null; received_at: string|null;
  delay_minutes: number|null; age_seconds: number|null; unofficial: boolean; market_state: string|null }
type QuoteView = { instrument_id: number; ticker: string; name: string; asset_class: string; mic: string|null;
  currency: string|null; price: number|null; reference_close: number|null; reference_date: string|null;
  change: number|null; change_pct: number|null; open, day_high, day_low, volume, avg_volume_20d, market_cap,
  high_52w, low_52w, bid, ask: number|null; market_state: string|null; seq: number|null;
  quality_flags: string[]; freshness: Freshness }
type Page<T> = { items: T[]; next_cursor: string|null; total: number|null }
type StreamEvent = { seq: number; channel: string; ts: string; data: any }
```
**UI-Komponenten** `@/components/ui/<Name>` (benannte Exporte, F-WEB-SHELL):
`PageHeader({title, subtitle?, actions?, meta?})` · `Panel({title?, actions?, footer?, children, className?, id?})` ·
`Stat({label, value, change?, hint?, freshness?})` · `Change({value, kind?: "pct"|"abs", digits?})` ·
`Badge({tone: "neutral"|"positive"|"negative"|"warning"|"info", children, icon?})` · `FreshnessBadge({freshness, compact?})` ·
`ScoreBadge({score, rating?})` · `DataTable<T>({columns, rows, rowKey, onRowClick?, initialSort?, dense?, empty?, loading?, caption})`
mit `Column<T> = {key, header, cell(row), sortValue?(row), align?, width?, hideBelow?: "sm"|"md"|"lg"}` ·
`Tabs({tabs: {id,label,badge?}[], value, onChange})` · `Segmented({options:{value,label}[], value, onChange, ariaLabel})` ·
`Button({variant?: "primary"|"secondary"|"ghost"|"danger", size?: "sm"|"md", loading?, …})` · `Input` · `Textarea` ·
`Select({options, …})` · `Toggle({checked, onChange, label})` · `Field({label, hint?, error?, children})` ·
`Dialog({open, onClose, title, children, footer?})` · `Tooltip({content, children})` · `Loading({rows?})` ·
`ErrorState({error, retry?})` · `Empty({title, hint?, action?})` · `NotConfigured({reason, action?, href?})` ·
`Disclaimer({kind?: "analyse"|"prognose"|"steuer"|"backtest"})` · `InstrumentLink({id, ticker, name?})` (→ `/instrumente/{id}`) ·
`SourceList({sources: {label, url?, as_of?, kind?}[]})` · `KeyValue({items: {label, value, hint?}[]})`.
Offline-Banner, Stream-Status, Demo-Modus-Banner und CMD/STRG+K stellt die Shell global bereit.

**Diagramme** `@/components/charts/<Name>` (F-WEB-CHARTS; Regeln aus dem dataviz-Skill: 2-px-Linien,
dezente Gitter, keine Doppelachsen, Legende ab 2 Serien, Crosshair-Tooltip, Tabellenansicht/aria):
`PriceChart({data: {time, open, high, low, close, volume?}[], type?: "candle"|"line"|"area", overlays?: Overlay[],
lowerPanes?: Pane[], comparison?: {label, data: {time, value}[]}[], levels?: {price, label, tone?}[],
markers?: {time, position: "above"|"below", text, tone?}[], height?, showVolume?, currency?, exportName?})`
(lightweight-charts; Zoom, Crosshair, synchronisierte Unterfenster, PNG-Export; `time` = ISO-String oder Unix-Sekunden),
`Overlay = {id, label, kind: "line"|"band"|"histogram", data, visible?}`, `Pane = {id, label, height?, series: Overlay[]}` ·
`Sparkline({values, ariaLabel, width?, height?})` · `Treemap({items: {id, label, sublabel?, size, value, href?}[], height?, valueDomain?})` ·
`RadarChart({axes: {key,label}[], series: {label, values: Record<string, number|null>}[], max?})` ·
`Gauge({value, min?, max?, label, bands?})` · `ScatterPlot({points: {id, x, y, size?, label, href?, group?}[], xLabel, yLabel, xFormat?, yFormat?, quadrantLabels?})` ·
`BarChart({data: {label, value, href?}[], horizontal?, valueFormat?, diverging?})` ·
`LineChart({series: {label, data: {x, y}[]}[], xType?: "time"|"category", yFormat?, height?, area?, baseline?})` ·
`FanChart({history: {time, value}[], bands: {time, p5, p25, p50, p75, p95}[], yFormat?})` ·
`Histogram({values, bins?, xFormat?, markers?: {x, label}[]})` · `CorrelationMatrix({labels, matrix})` ·
`StackedBar({items: {label, value}[], valueFormat?})` (Allokationen).

**Slot-Komponenten** (Fremdbereiche liefern Inhalte für fremde Seiten; Props wie angegeben, Default-Export
nicht verwenden – benannter Export gleich Dateiname). F-WEB-SHELL legt sie als `return null`-Stub an,
**nur falls die Datei noch nicht existiert**; danach gehört die Datei dem genannten Fork.
| Datei | Props | Fork | eingebunden in |
|---|---|---|---|
| `components/ranking/InstrumentScore.tsx` | `{instrumentId}` | F-RANKING | Detailseite |
| `components/ranking/InstrumentIdeas.tsx` | `{instrumentId}` | F-RANKING | Detailseite |
| `components/ai/InstrumentAnalyses.tsx` | `{instrumentId}` | F-AI | Detailseite |
| `components/news/InstrumentNews.tsx` | `{instrumentId}` | F-NEWS | Detailseite |
| `components/macro/InstrumentEvents.tsx` | `{instrumentId}` | F-MACRO | Detailseite |
| `components/alerts/InstrumentActions.tsx` | `{instrumentId}` | F-ALERTS | Detailseite (Watchlist/Alarm) |
| `components/portfolio/InstrumentPosition.tsx` | `{instrumentId}` | F-PORTFOLIO | Detailseite |
| `components/data/InstrumentProvenance.tsx` | `{instrumentId}` | F-DATA | Detailseite |
| `components/data/AdminDataSources.tsx` | – | F-DATA | /admin |
| `components/ops/AdminOperations.tsx` | – | F-OPS | /admin |
| `components/ai/AdminAiQuality.tsx` | – | F-AI | /admin |
| `components/ranking/SettingsScoring.tsx` | – | F-RANKING | /einstellungen |
| `components/alerts/SettingsNotifications.tsx` | – | F-ALERTS | /einstellungen |
| `components/portfolio/SettingsTax.tsx` | – | F-PORTFOLIO | /einstellungen |
| `components/<bereich>/dashboard.tsx` | exportiert `modules: DashboardModule[]` | markets, ranking, ai, news, macro, portfolio, alerts, strategy | `/` |
`DashboardModule = {id: string; title: string; description: string; size: "s"|"m"|"l"|"xl"; defaultEnabled: boolean; Component: React.ComponentType}`
(Typ aus `@/components/dashboard/types`). Anordnung/Ausblenden speichert die Shell in den Benutzereinstellungen
(`GET/PUT /v1/me/prefs`, Schlüssel `dashboard`).

**Zustände:** Jede Seite behandelt Laden (Skeleton), Fehler (mit Wiederholen), leer (mit Hinweis), nicht
konfiguriert und veraltet. Breakpoints 375/768/1440 px prüfen. Tastatur und sichtbarer Fokus.
**Typprüfung:** `flock /tmp/mi-heavy.lock npx tsc --noEmit -p apps/web` (erst wenn `apps/web/.shell-ready` existiert).

## 7. Status- und Begriffswerte (verbindlich)

* Bewertungsklasse (`rating`): `sehr_positiv | positiv | neutral | negativ | sehr_negativ`.
* Idee-Status: `aktiv | in_pruefung | zurueckgezogen | abgelaufen`. Horizonte: `1d 1w 1m 3m 6m 1y 5y`.
* Ranglisten (`list_kind`): `top10 tag woche langfrist value growth dividende qualitaet turnaround defensiv etf spekulativ verschlechterung`.
* Informationsart (News/Fakten): `fakt | geruecht | meinung | prognose` (News-Feld `info_type`: `bestaetigt|geruecht|meinung|prognose`).
* Signalstatus: `provisorisch | bestaetigt | aufwaermphase`.
* Alarmkategorie `markt|daten|system`, Priorität `niedrig|normal|hoch|kritisch`.
* Anlageklassen (`asset_class`): `stock etf fund index crypto commodity fx bond rate volatility`.

## 8. Tests

* Unit-/Integrationstests ohne Netz; Fixtures unter `tests/fixtures/<bereich>/` (echte Antworten nur, wenn
  rechtlich unbedenklich und ohne Geheimnisse; sonst nachgebaute Strukturen, klar als Fixture benannt).
* Live-Tests mit `@pytest.mark.live` (laufen nur mit `MI_LIVE_TESTS=1`).
* Web: Vitest-Tests für Logik (`*.test.ts(x)` neben dem Code). E2E (Playwright) übernimmt der Koordinator.

## 9. Verfügbare Pakete

Python: fastapi, uvicorn, sqlalchemy 2.1, alembic, pydantic-settings, httpx, curl_cffi, pandas 3, numpy 2, scipy,
exchange_calendars, apscheduler 3, feedparser, argon2-cffi, pyotp, qrcode, cryptography, psutil, anthropic 2.23,
pywebpush, redis, psycopg, python-multipart, pytest, freezegun, respx, hypothesis, ruff, mypy, bandit, pip-audit.
Web: next 16.5, react 19.3, typescript 6, tailwindcss 4.3, @tanstack/react-query 5, lightweight-charts 5.4,
d3-array/-hierarchy/-scale/-shape, lucide-react, clsx, cmdk, geist (Schriften), zod 4, vitest, @testing-library/react,
jsdom, @playwright/test 1.63, eslint 9 + eslint-config-next.

## 10. Nachtrag: Weitere Quellen (YouTube usw.), Seriosität, Quellenanzeige auf Wunsch

Anforderung des Eigentümers: Informationen auch aus YouTube, Podcasts, Blogs/Newslettern, Foren beziehen,
**nach Seriosität einordnen** und weitergeben; **Quellen nur anzeigen, wenn der Nutzer das will.**

* **Rechtmäßige Zugänge:** YouTube Data API v3 (`YOUTUBE_API_KEY`; Metadaten: Titel, Beschreibung, Kanal,
  Veröffentlichung, Aufrufe) und öffentliche Kanal-RSS-Feeds; **keine** Transkript-Scraper oder inoffiziellen
  Endpunkte (Untertitel fremder Videos sind über die offizielle API nicht abrufbar → nur Titel/Beschreibung,
  optional vom Nutzer eingefügtes Transkript). Podcasts/Blogs/Newsletter über RSS. Reddit nur über offizielle
  API mit eigenen Zugangsdaten (optional, standardmäßig aus). X/Twitter: kostenpflichtige API → nicht
  implementiert (Release-Manifest). Konfiguration in `settings_store` `social_sources`.
* **Datenablage:** alles in `news` (Felder `provider` = youtube|podcast|reddit|rss…, `media_type`, `author`,
  `source_key`, `credibility` 0–100, `credibility_label` hoch|mittel|niedrig|unbekannt, `credibility_factors`).
* **Seriosität** (`mi/news/credibility.py`, F-NEWS): `rate(db, *, source_key, media_type, source, author=None,
  text=None, url=None) -> dict(score, label, factors)`. Faktoren: Quellentyp (offiziell/Behörde/Unternehmen >
  Agentur/etabliertes Wirtschaftsmedium > Fachmedium > Blog/Newsletter/Podcast > Video/Forum/Social),
  Transparenz (Autor, Impressum), Interessenkonflikte (Werbung/Sponsoring/Affiliate/„Anzeige“, Eigenwerbung für
  Kurse/Depots), Reißerischkeit (Clickbait-Sprache, Kursversprechen), Bestätigung durch seriöse Quellen
  (Cluster), **Trefferbilanz** der Quelle (über Zeit: frühere Aussagen vs. Kursverlauf, aus `predictions`
  mit `source="quelle"`), manuelle Übersteuerung (`credibility.overrides`). Social/Video/Forum-Inhalte sind
  immer `meinung`/`geruecht`, bis eine seriöse Quelle bestätigt; unter `credibility.min_score_for_signals`
  fließen sie nie in Scores, Alarme oder Ideen ein. Seriosität ist eine Einordnung, kein Wahrheitsurteil.
* **Quellenanzeige auf Wunsch:** Quellen und Evidenz werden IMMER gespeichert und sind per API abrufbar
  (Pflichtenheft Kap. 08). Die Oberfläche zeigt sie nur nach Nutzerwunsch: Benutzereinstellung
  `GET/PUT /v1/me/prefs` Schlüssel `sources = {"show": false, "min_credibility": 0}` (Standard: ausgeblendet).
  Web: `@/lib/prefs` → `useSourcePrefs(): {showSources: boolean; setShowSources(v): void; minCredibility: number}`;
  `SourceList` zeigt bei `showSources=false` nur eine Schaltfläche „Quellen (n) anzeigen“ (pro Eintrag
  aufklappbar). Neue UI-Komponente `CredibilityBadge({score, label})` – die Seriositätseinordnung ist auch
  bei ausgeblendeten Quellen sichtbar. Globaler Schalter „Quellen anzeigen“ in Topbar/Einstellungen.
  E-Mail/Push-Alarme und Berichte enthalten Quellenlinks nur bei `sources.show = true`.
