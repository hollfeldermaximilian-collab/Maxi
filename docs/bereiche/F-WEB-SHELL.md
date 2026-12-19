# Web-Shell (F-WEB-SHELL)

Dieses Dokument beschreibt das Grundgerüst der Weboberfläche unter `apps/web`. Dazu gehören:

- Design-Tokens
- App-Rahmen mit Anmeldeprüfung
- Navigation, Topbar und Befehlspalette
- die Übersicht als Modulraster
- die gemeinsamen Bibliotheken (`lib/**`) und UI-Bausteine (`components/ui/**`)

Die Signaturen in `docs/CONTRACTS.md` §6 sind verbindlich. Andere Forks programmieren dagegen.

## Prüfen und Starten

```bash
cd apps/web
npx tsc --noEmit -p .                     # Typen
npx eslint app components lib e2e proxy.ts
npx vitest run                            # Unit-Tests (jsdom)
NEXT_DIST_DIR=.next-shell npx next dev -p 3104
PLAYWRIGHT_BASE_URL=http://127.0.0.1:3104 npx playwright test --trace off   # E2E (375/768/1440)
```

Die E2E-Tests in `e2e/` bilden die API über `page.route` nach. Alle Antworten sind synthetisch (`e2e/mock.ts`), es werden keine Marktdaten erfunden. Sie prüfen:

- die Weiterleitung ohne Sitzung
- die Navigation
- die Befehlspalette
- das Speichern des Quellen-Schalters

**Hinweis:** `next dev` trägt bei abweichendem `NEXT_DIST_DIR` eigenständig `.<dist>/types/**` in `tsconfig.json` ein und legt `AGENTS.md` an. Beides habe ich nach jedem Lauf wieder entfernt. Das ist harmlos, weil `exclude: [".next*"]` gilt. Wer es unterbinden will, setzt `agentRules: false` in `next.config.ts` (Datei des Koordinators).

## Dateien

| Pfad | Inhalt |
|---|---|
| `app/layout.tsx` | Wurzel-Layout, `lang="de"`, Geist Sans/Mono, `robots: noindex,nofollow`, `referrer: no-referrer`, Manifest. Das Theme-Init-Skript im `<head>` verhindert Flackern. |
| `app/providers.tsx` | TanStack Query (staleTime 15 s, kein Retry bei 4xx) |
| `app/globals.css` | Tailwind 4, Design-Tokens (dunkel/hell), Fokusring, `num`, `skeleton`, `sr-only-focusable`, reduzierte Bewegung |
| `app/(app)/layout.tsx` | `<AppShell>` für alle angemeldeten Seiten |
| `app/(app)/page.tsx` | Übersicht (`components/dashboard/Dashboard.tsx`) |
| `app/(app)/error.tsx`, `loading.tsx`, `app/not-found.tsx`, `app/global-error.tsx` | Fehler-, Lade- und 404-Seiten auf Deutsch |
| `proxy.ts` | UX-Weiterleitung ohne Cookie `mi_session` nach `/login?next=…`. Ersetzt `middleware.ts`, siehe Abweichungen. |
| `public/robots.txt` | `Disallow: /` |
| `public/manifest.webmanifest` | PWA-Manifest |
| `public/icon.svg`, `public/icon-maskable.svg` | Symbole |
| `eslint.config.mjs`, `vitest.config.ts`, `vitest.setup.ts`, `playwright.config.ts` | Werkzeuge. Playwright-Projekte: `telefon-375`, `tablet-768`, `desktop-1440`. Basis-URL aus `PLAYWRIGHT_BASE_URL`, Trace aus. |
| `components/shell/*` | AppShell, Sidebar, MobileNav, Topbar, Banners, CommandPalette, PageLayout, nav |
| `components/dashboard/*` | `types.ts` (Vertrag), `registry.ts`, `layout.ts` (reine Logik), `Dashboard.tsx`, `ModuleBoundary.tsx` |
| `components/ui/*` | UI-Bausteine, siehe Referenz unten |
| `lib/*` | api, format, stream, stream-core, prefs, session, theme, browser, cn, `types/core.ts` |

## Bibliotheken (`@/lib/...`)

### `api.ts`

`api<T>(path, {method, body, query, signal})` ruft `/api` + `path` auf, also z. B. `/api/v1/…` (gleiche Herkunft, Rewrite in `next.config.ts`).

- **CSRF:** Bei Nicht-GET-Anfragen wird `X-CSRF-Token` aus dem Cookie `mi_csrf` gesetzt.
- **Body:** `FormData` wird unverändert gesendet.
- **Leere Antwort:** `204` ergibt `undefined`.
- **Nicht-JSON:** Erfolgreiche Antworten ohne JSON (z. B. CSV) kommen als Text zurück.
- **Fehler:** Antworten der Form `{error:{code,message,details}}` werden zu `ApiError(status, code, message, details)`. Ein Netzwerkfehler ergibt `status 0`.
- **401:** Außerhalb von `/v1/auth/*` wird mit vollständigem Neuladen zu `/login?next=` weitergeleitet.

Weitere Exporte:

- `useApi<T>(path|null, {query, refetchInterval, enabled})`: Query-Key `[path, query]`, `keepPreviousData`, kein Retry bei 4xx.
- `useApiMutation(method, path|fn, {invalidate: string[]})`: invalidiert Keys mit passendem Pfadpräfix.
- `keyMatches`, `buildUrl`, `errorMessage`, `readCookie`.

### `format.ts`

Alle Funktionen formatieren deutsch und geben `–` für null, undefined oder NaN zurück.

- `fmtNumber`, `fmtPrice` (Stellen nach Größe: < 0,01 → 6, < 1 → 4, sonst 2), `fmtPct` (Eingabe in Prozentpunkten, Vorzeichen), `fmtSigned`
- `fmtMoney` (Dezimal-Strings exakt), `fmtCompact`
- `fmtDate` (`YYYY-MM-DD` ohne Zeitzonenverschiebung), `fmtDateTime`, `fmtTime`, `fmtRelative`, `fmtAge`
- `toneOf`

### `stream-core.ts` / `stream.ts`

Ein einziger EventSource je Tab bündelt alle Abonnements. Änderungen werden 150 ms entprellt.

- **Ablauf:** `snapshot` setzt `lastSeq` und mischt die Kurse. Danach werden Ereignisse nach `seq` dedupliziert. `resync` verbindet ohne `since` neu.
- **Abbruch:** Fehler mit CLOSED führen zu Backoff von 1 bis 30 s, die Wiederverbindung nutzt `since=lastSeq`.
- **Störung:** Ist eine bestehende Verbindung länger als 15 s getrennt, setzt der Manager `isDegraded()`. Das steuert den Banner „Live-Verbindung getrennt“.

Hooks:

- `useStream(channels, onEvent, {ids})`: verwendet `useEffectEvent`, damit sich die Callback-Identität ändern darf.
- `useLiveQuotes(ids)`
- `useStreamStatus()`
- `useStreamDegraded()`

Reine Funktionen: `mergeQuote` (niedrigere `seq` oder älteres `event_time` wird ignoriert), `mergeSnapshot`, `streamUrl`.

### `prefs.ts`

`GET/PUT /v1/me/prefs` mit Rückfall auf localStorage (`mi-prefs`), wenn die API fehlt oder fehlschlägt.

- **PUT** sendet immer das **vollständige** zusammengeführte Objekt. Das funktioniert, ob der Server mischt oder ersetzt.
- Der globale Zustand liegt im React-Query-Cache und ist damit über den Kontext des `QueryClientProvider` geteilt.
- Hooks:
  - `usePrefs()` → `{prefs, loaded, remote, setPref(key, value)}`
  - `usePref<T>(key, fallback)`
  - `useSourcePrefs()` (siehe §10 unten)

Genutzte Schlüssel:

| Schlüssel | Inhalt |
|---|---|
| `dashboard` | `{order, hidden, sizes, shown}` |
| `theme` | `dark` \| `light` \| `system` |
| `sources` | `{show, min_credibility}` |

### `session.ts`

- `useSession()` liefert `SessionInfo | null`, über den Kontext der AppShell.
- `isAdmin(session)` gilt für die Rollen owner und admin.

### `theme.ts`

- `useThemePref()` → `[pref, set]`. `set` speichert in localStorage und in den Prefs.
- `useThemeSync()` übernimmt das serverseitige Theme von anderen Geräten. Es wird einmal in der AppShell aufgerufen.
- Weitere Exporte: `applyTheme`, `resolveTheme`, `cssVar(name)` (für Canvas-Diagramme), `THEME_INIT_SCRIPT`.

### `browser.ts`

Hydrationssichere externe Stores, ohne `setState` in Effekten:

- `useLocalStorage`, `writeLocal`
- `useMediaQuery`
- `useOnline`
- `useIsMac`

### `types/core.ts`

`Freshness`, `FreshnessStatus`, `QuoteView`, `Page<T>`, `StreamEvent` (`data: any` laut Vertrag), `ApiErrorBody`, `SessionUser`, `SessionInfo`, `NotConfiguredBody`, `SearchItem`.

## App-Rahmen (`components/shell`)

### AppShell

Ablauf:

1. Lädt `GET /v1/auth/session` und prüft alle 5 Minuten erneut.
2. Bei 401 oder `authenticated=false` folgt die Weiterleitung nach `/login?next=…`. Bei `mfa_required` lautet sie `/login?step=totp&next=…`.
3. Ist der Anmeldedienst nicht erreichbar, erscheint eine Fehlerseite mit „Erneut versuchen“. Während des Ladens wird ein Ladebildschirm gezeigt.

Weitere Bestandteile:

- Skip-Link „Zum Inhalt“ und `<main id="inhalt">`.
- `SessionContext`.
- Tastenkürzel: `⌘K` / `Strg+K` und `/` öffnen die Befehlspalette.
- Abmelden: `POST /v1/auth/logout`, danach vollständiges Neuladen von `/login`.

### Navigation (`nav.ts`)

Die 20 Bereiche stehen in der Reihenfolge von Kap. 02, jeweils mit lucide-Symbol. Admin ist nur für owner und admin sichtbar. Darunter folgen die Nebenlinks **Berichte**, **Vergleich** und **Rechtliches** (`/rechtliches/risikohinweise`).

| Gerät | Verhalten |
|---|---|
| Desktop | Linke Seitenleiste (224 px), einklappbar auf 56 px. Die Wahl liegt in localStorage `mi-sidebar-collapsed`. Standard: unter 1024 px eingeklappt. |
| Tablet | Seitenleiste eingeklappt (nur Symbole, Tooltips per `title`, `aria-label`). |
| Telefon | Untere Leiste mit Übersicht, Märkte, Ideen, Portfolio und „Mehr“. „Mehr“ öffnet ein Schubfach (native `<dialog>`) mit allen Einträgen. |

### Topbar

Von links nach rechts:

- **Suchfeld:** öffnet die Palette und zeigt `⌘K` bzw. `Strg K` an.
- **Stream-Status:** Punkt + Text „Verbunden“/„Verbinde“/„Getrennt“; Text ab `xl`, darunter unterscheidbar durch gefüllten bzw. hohlen bzw. pulsierenden Punkt sowie `title`/`aria-label`.
- **Quellen-Schalter** (§10)
- **Alarmglocke:** `GET /v1/alerts/unread-count` → `{count}`. Abfrage alle 60 s und zusätzlich bei Stream-Kanal `alerts`. Bei 404/405 wird die Glocke ausgeblendet.
- **Farbschema:** Wechsel dunkel → hell → System.
- **Benutzermenü:** Einstellungen, Admin, Abmelden.

### Banner (`Banners.tsx`, `aria-live`)

Mehrere Hinweise können gleichzeitig erscheinen:

- **Demo-Modus** („Demo-Daten – synthetisch …“), wenn `app.demo_mode` gesetzt ist.
- **Offline**
- **Live-Verbindung getrennt**, nach 15 s Störung.
- **2FA nicht eingerichtet**, wenn `app.require_2fa_setup` gesetzt ist. Der Link führt zu `/einstellungen?tab=sicherheit`.

### Befehlspalette (`CommandPalette.tsx`, cmdk)

- **Instrumente:** `GET /v1/search?q=&limit=8`, entprellt um 180 ms. Akzeptiert ein Array oder `{items}`. Ein Treffer führt zu `/instrumente/{id}`.
- **Assistent:** Ab 3 Zeichen führt die Eingabe zu `/assistent?q=…`.
- **Aktionen:**
  - Transaktion erfassen (`/portfolio?neu=transaktion`)
  - Alarm anlegen (`/alerts?neu=regel`)
  - Instrumente vergleichen (`/vergleich`)
  - Screener öffnen
  - **Quellen ein-/ausblenden**
  - Farbschema
  - Übersicht anpassen (`/?anpassen=1`)
  - Abmelden
- **Navigation:** alle Bereiche und Nebenlinks.
- **Suchlogik:** Die Suche ignoriert Groß-/Kleinschreibung, Akzente und Umlaute. „maerkte“ findet „Märkte“.

### PageLayout

`PageLayout({children, context?, contextTitle?})` setzt Inhalt und Kontextpanel. Ab `xl` steht das Kontextpanel rechts, darunter folgt es dem Inhalt. Bereiche nutzen es optional.

## Übersicht (`components/dashboard`)

**Vertrag (`types.ts`):**

```ts
DashboardModule = {id, title, description, size: "s"|"m"|"l"|"xl", defaultEnabled, Component}
```

Jeder Bereich exportiert `modules` aus `components/<bereich>/dashboard.tsx`. Die Registry sammelt sie in dieser Reihenfolge: Märkte, Ranking, KI, Portfolio, Alerts, News, Makro, Strategie. Doppelte IDs werden verworfen.

**Raster:** 1 Spalte, ab `md` 6 Spalten, ab `xl` 12 Spalten.

| Größe | Bezeichnung | Spalten |
|---|---|---|
| s | Klein | 3/3 |
| m | Mittel | 3/4 |
| l | Groß | 6/6 |
| xl | Volle Breite | 6/12 |

**Anpassen** (Schaltfläche oder `/?anpassen=1`):

- Module ein- und ausblenden
- Größe wählen
- Reihenfolge per **Drag&Drop** oder per **Tastatur** (Schaltflächen „nach oben“/„nach unten“)
- „Standard“ setzt alles zurück

Gespeichert wird unter dem Prefs-Schlüssel `dashboard = {order, hidden, sizes, shown}`. Module mit `defaultEnabled=false` sind nur sichtbar, wenn sie in `shown` stehen. Unbekannte IDs werden ignoriert, neue Module hinten angehängt. Die Logik steht in `layout.ts` und ist getestet.

**Fehlergrenze:** `ModuleBoundary` umschließt jedes Modul. Ein defektes Modul zeigt „Modul … konnte nicht dargestellt werden“ mit „Erneut versuchen“. Die übrigen Module laufen weiter.

## Quellen auf Wunsch und Seriosität (CONTRACTS §10)

Quellen werden immer gespeichert, aber **nur angezeigt, wenn der Nutzer das will**. Die **Seriositätseinordnung** ist dagegen immer sichtbar.

### `useSourcePrefs()` (`@/lib/prefs`)

```ts
{showSources: boolean; setShowSources(v: boolean): void; minCredibility: number; setMinCredibility(n: number): void}
```

- Prefs-Schlüssel `sources = {show: false, min_credibility: 0}`. Der Standard ist **ausgeblendet**.
- Fällt die API aus, greift localStorage.
- Der Zustand ist global geteilt. `setMinCredibility` begrenzt den Wert auf 0–100.

### `SourceList({sources, title?, forceVisible?})`

- **Bei `showSources=false`:** Nur die Schaltfläche „Quellen (n) anzeigen“ ist sichtbar (`aria-expanded`, `aria-controls`), je Instanz aufklappbar. Daneben steht die **Seriositätsübersicht**, z. B. „Seriosität hoch“, „Seriosität niedrig ×2“ (`credibilitySummary`).
- **Bei `showSources=true` oder aufgeklappt:** Die Liste zeigt Quelle (Link, `rel="noopener noreferrer nofollow"`), Datum, Art (Fakt/bestätigt/Gerücht/Meinung/Prognose) und `CredibilityBadge`, sofern vorhanden.
- **`forceVisible`** ist nur für Stellen gedacht, an denen der Nutzer die Quellen ausdrücklich angefordert hat.

### `CredibilityBadge({score: number|null, label?, compact?})`

- Zeigt Text **und** Symbol, nicht nur Farbe:

  | Stufe | Symbol | Schwelle |
  |---|---|---|
  | hoch | ShieldCheck | ≥ 70 |
  | mittel | Shield | ≥ 40 |
  | niedrig | ShieldAlert | < 40 |
  | unbekannt | ShieldQuestion | kein Wert |

- Ein mitgeliefertes `label` gilt vor dem Score.
- Tooltip und `aria-label` enthalten „Seriosität ist eine Einordnung, kein Wahrheitsurteil“.
- `credibilityLabelFor(score)` ist exportiert.

### Globaler Schalter

- **Topbar:** Symbolschalter mit `aria-pressed`. Ausgeblendet zeigt er ein Buch-Symbol, eingeblendet ein Buch mit Haken. Ab `lg` steht zusätzlich der Text „Quellen an/aus“.
- **Befehlspalette:** Eintrag „Quellen ein-/ausblenden“.
- **Einstellungen:** Der Schalter dort gehört F-PLATFORM, `useSourcePrefs` kann direkt genutzt werden.

### `minCredibility`

Der Wert ist für **Inhaltslisten** gedacht (News, Social, Video), die Einträge darunter ausfiltern oder zurückstellen. `SourceList` filtert bewusst **nicht**: Belege einer Aussage dürfen nicht still verschwinden.

## Komponentenreferenz (`@/components/ui/<Name>`, benannte Exporte, Barrel `index.ts`)

| Komponente | Props / Hinweise |
|---|---|
| `PageHeader` | `title, subtitle?, actions?, meta?`. `h1` mit Trennlinie. |
| `Panel` | `title?, actions?, footer?, id?, className?`. `<section>` mit Kopflinie und `aria-labelledby`. |
| `Stat` | `label, value, change?, hint?, freshness?` |
| `KeyValue` | `items[{label, value, hint?}], columns? 1\|2\|3` |
| `Change` | `value, kind "pct"\|"abs", digits`. Zeigt ▲/▼ + Vorzeichen + `aria-label`. |
| `Badge` | `tone neutral\|positive\|negative\|warning\|info, icon?, title?` |
| `FreshnessBadge` | `freshness, compact?`. Status live/verzögert/Schluss/veraltet/keine Quelle/Demo mit Symbol. Tooltip: Anbieter, Zeiten, Lizenz, Verzögerung, „inoffiziell“. |
| `ScoreBadge` | `score, rating?`. Zahl + Klasse. `ratingFor(score)` ist exportiert. |
| `CredibilityBadge` | siehe §10 |
| `SourceList` | siehe §10. Exportiert zusätzlich `type Source` und `credibilitySummary`. |
| `Button` | `variant primary\|secondary\|ghost\|danger, size sm\|md, loading?`. Ref-fähig. |
| `Input`, `Textarea`, `Select` | Ref-fähig. `Select` nimmt `options[{value,label}]` und `placeholder?`. `inputClass` ist exportiert. |
| `Field` | `label, hint?, error?, htmlFor?, required?` |
| `Toggle` | `checked, onChange, label, description?`. `role="switch"`. |
| `Tabs` | `tabs[{id,label}], value, onChange, ariaLabel?`. Pfeiltasten, Home und End. |
| `Segmented` | `options, value, onChange, ariaLabel`. `radiogroup`. |
| `Dialog` | `open, onClose, title, footer?, size sm–xl`. Natives `<dialog>`, Escape und Klick auf den Hintergrund schließen. |
| `Tooltip` | `content, side?`. CSS, bei Hover und Fokus. |
| `DataTable` | `columns[{key, header, cell, sortValue?, align?, width?, hideBelow?, srHeader?}], rows, rowKey, onRowClick?, initialSort?, dense?, empty?`. Sortierung absteigend → aufsteigend → aus, `null` zuletzt, `aria-sort`, klebriger Kopf, Zeilen mit Enter. `sortRows` ist exportiert. |
| `Loading`, `ErrorState`, `Empty`, `NotConfigured` | In `States.tsx`, zusätzlich je eine Datei. `NotConfigured` verweist standardmäßig auf `/einstellungen?tab=datenquellen`. |
| `Disclaimer` | `kind analyse\|prognose\|steuer\|backtest`. Link zu den Risikohinweisen. |
| `InstrumentLink` | `id, ticker, name?` → `/instrumente/{id}` |

## Platzhalter anderer Bereiche

Die Shell hat folgende Dateien nur angelegt, wenn sie fehlten. Sie geben `null` zurück bzw. `modules = []`. Eigentümer ist der jeweils im Kommentar genannte Fork.

- **Slots mit Prop `{instrumentId}`:** `ranking/InstrumentScore`, `ranking/InstrumentIdeas`, `ai/InstrumentAnalyses`, `news/InstrumentNews`, `macro/InstrumentEvents`, `alerts/InstrumentActions`, `portfolio/InstrumentPosition`, `data/InstrumentProvenance`
- **Slots ohne Props:** `data/AdminDataSources`, `ops/AdminOperations`, `ai/AdminAiQuality`, `ranking/SettingsScoring`, `alerts/SettingsNotifications`, `portfolio/SettingsTax`
- **Übersicht:** `components/{markets,ranking,ai,news,macro,portfolio,alerts,strategy}/dashboard.tsx`

## Design-Tokens und Barrierefreiheit

- **Farbschemata:** dunkel (Standard) und hell als CSS-Variablen `--mi-*`. Tailwind-Klassen: `bg`, `surface`, `surface-2`, `line`, `line-strong`, `fg`, `muted`, `faint`, `up`, `down`, `accent`, `warn`, jeweils mit `*-soft`.
- **Kontraste:**

  | Schema | Hintergrund | Farbe | Kontrast |
  |---|---|---|---|
  | dunkel | #090909 | fg | 18,3 |
  | dunkel | #090909 | muted | 7,6 |
  | dunkel | #090909 | faint #858585 | 5,0 |
  | dunkel | #090909 | up | 8,7 |
  | dunkel | #090909 | down | 5,3 |
  | dunkel | #090909 | accent | 5,4 |
  | hell | weiß | muted | 7,8 |
  | hell | weiß | faint | 4,9 |
  | hell | weiß | up #15803d | 5,0 |
  | hell | weiß | down #b91c1c | 6,5 |
  | hell | weiß | accent #1d4ed8 | 6,7 |

- **Farbe nie allein:** Kursveränderung mit ▲/▼ + Vorzeichen, Seriosität mit Text + Symbol, Aktualität mit Symbol + Text, Schalter mit `aria-pressed` + Symbolwechsel.
- **Fokus und Bewegung:** sichtbarer Fokusring (`--mi-focus`), Skip-Link, `prefers-reduced-motion` wird beachtet.
- **Schriften:** Zahlen durchgehend tabellarisch (`tabular-nums`). Schrift Geist bzw. Geist Mono.

## Abweichungen vom Vertrag (bewusst)

1. **`proxy.ts` statt `middleware.ts`:** Next 16.5 hat `middleware` abgekündigt und in `proxy` umbenannt (`node_modules/next/dist/docs/app/api-reference/file-conventions/proxy.md`). Das Verhalten ist unverändert. Es ist nur eine UX-Weiterleitung, keine Sicherheitsgrenze. Der Matcher schließt aus: `api/`, `_next/`, `login`, `rechtliches`, öffentliche Dateien und `sw.js`.
2. **Dunkles `faint` = #858585 statt #6B6B6B:** #6B6B6B erreicht auf #090909 nur 3,7:1 und verfehlt damit WCAG AA.
3. **`useSourcePrefs` mit `setMinCredibility`:** gemäß Nachtrag des Koordinators.

## Bekannte Grenzen

- `/login`, `/rechtliches/*` und `/einstellungen` liefert F-PLATFORM. Die Shell verlinkt nur dorthin.
- `/v1/alerts/unread-count`, `/v1/search` und `/v1/me/prefs` müssen von den jeweiligen Forks bereitgestellt werden. Fehlt eine Route, gilt:
  - Die Alarmglocke wird ausgeblendet.
  - Die Suche zeigt einen Fehlerhinweis in der Palette.
  - Die Prefs werden nur lokal gespeichert.
- Es gibt keinen Offline-Cache für Daten. Der Offline-Banner weist nur darauf hin.
