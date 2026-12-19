# F-NEWS – Nachrichten, Seriosität, Trend Scout, Unternehmensgraph

## Umfang

| Teil | Dateien |
| --- | --- |
| Modelle | `packages/core/mi/models_news.py` (GraphEdge, NewsTheme, NewsThemeObservation, NewsFeedState, NewsSource) |
| Pipeline | `mi/news/{text,lexicon,entities,themes,pipeline,credibility,registry,graph,sources,scoring,read,config,jobs,testing}.py` |
| API | `services/api/mi_api/routers/news.py` |
| Web | `app/(app)/nachrichten/page.tsx`, `components/news/*`, `lib/types/news.ts` |
| Tests | `tests/unit/news/*`, `tests/integration/news/*`, Fixtures `tests/fixtures/news/articles.json` (synthetisch) |

## Ablauf

1. **Abruf** (`news.ingest`, alle 3 Min.; jede Quelle mit eigenem Mindestabstand nach Lizenz/Kontingent:
   RSS 5 Min. bzw. `interval_seconds`, Finnhub 3 Min., Kanal-RSS 15 Min., YouTube-Suche 6 Std., Podcasts
   60 Min., Reddit 15 Min.). Adapter werden defensiv importiert; Zustand je Quelle in `news_feed_state`,
   ab 5 Fehlern in Folge ein Datenalarm (`newsfeed:<key>`). Fehlertexte werden von Schlüsseln bereinigt.
   `news.company` holt alle 15 Min. Finnhub-Unternehmensnachrichten für Watchlist/Portfolio (rotierend, ≤ 25).
2. **Deduplizierung:** normierte URL (ohne Tracking-Parameter, `www`, Fragment) als Hash; zusätzlich gleicher
   Titel derselben Quelle binnen 48 h. Quelle und Veröffentlichungszeit bleiben immer erhalten
   (unplausible Zukunftszeiten werden markiert, nicht übernommen).
3. **Analyse** (`news.analyze`, alle 5 Min.): Entitäten (Name, Varianten, Ticker-Muster) → Branchen, Themen,
   Stimmung (DE/EN-Lexikon mit Verneinung), Informationsart (bestätigt/Gerücht/Meinung/Prognose),
   Ereignisgröße, **Ereigniscluster** (Titelähnlichkeit + gemeinsame Unternehmen/Ereignisart, beidseitiges
   48-h-Fenster), **Seriosität**, Relevanz `0,30·Neuigkeit + 0,25·Exposition + 0,20·Seriosität +
   0,25·Ereignisgröße` (bei Injection-Verdacht halbiert). KI optional über `mi.ai.llm.structured` – Artikeltext
   nur als `untrusted`, verdächtige Texte gar nicht; Zusammenfassungen mit Zahlen, die nicht im Quelltext
   stehen, werden verworfen.
4. **Alarme** `raise_alert(category="markt", kind="news")` nur für Watchlist/Portfolio, Relevanz ≥ 0,75,
   signalfähig, je Cluster und Instrument dedupliziert (24 h). Quelle/Link nur in `data.sources`.
5. **Trend Scout** (`news.trends`, 30 Min.): 12 Startthemen + automatisch entdeckte Themen
   (Begriffe/Bigramme mit ≥ 3 Meldungen, ≥ 2 Quellen, ≥ 2 Ereignissen, Häufigkeit ≥ 4× Basis; Firmennamen
   ausgeschlossen). Wachstum 7 T. ÷ Vorwoche, Status, Unternehmen, Gegenargumente (gegenläufige Stimmung),
   rückwirkende Themenmarkierung – **neue Themen ohne Codeänderung**.
6. **Unternehmensgraph** (`news.graph`, täglich): Kanten mit Quelle, Gültigkeit, Unsicherheit. Herkunft
   Anbieter (Finnhub-Peers → Wettbewerber), manuell (Beleg Pflicht) = bestätigt; aus Nachrichten
   (Lieferformulierungen, gemeinsame Nennungen) = **immer unbestätigt** (Unsicherheit ≥ 0,7, nie in `facts`).
   Effekte 1./2./3. Ordnung mit Pfadsicherheit; Hinweis „Korrelation ≠ Kausalität“.

## Seriosität (CONTRACTS §10)

`credibility.rate()` – Faktoren: Quellentyp (offiziell 95 … Social 20; bekannte Domains), Transparenz (Autor),
Interessenkonflikte (Werbung/Affiliate/Rabattcode, je −15), Reißerischkeit (Clickbait, Großschreibung,
„!!!“, je −10), Bestätigung durch seriöse Quelle im Cluster (+10), Trefferbilanz (ab 5 ausgewerteten
Aussagen: (Quote − 0,5)·40), manuelle Übersteuerung (`credibility.overrides`). Video/Podcast/Blog/Newsletter/
Forum/Social sind Meinung bzw. Gerücht, bis eine seriöse Quelle bestätigt. Unter
`credibility.min_score_for_signals` (40) fließt nichts in Faktor-Scores, Alarme oder Ideen ein.
Kursaussagen solcher Quellen → `predictions` (`source="quelle"`, 1 Monat), Auswertung durch F-RANKING,
`news.sources` schreibt Trefferquoten ins Register. Seriosität ist eine Einordnung, kein Wahrheitsurteil.

## API (alle mit Anmeldung)

* `GET /v1/news` – Filter `instrument_id` (exakt), `sector`, `topic`, `info_type`, `media_type` (kommagetrennt),
  `provider`, `min_relevance`, `min_credibility` (mind. `credibility.min_score_for_feed`), `cluster_id`, `hours`,
  `q`, `collapse` (je Cluster eine Meldung); paginiert. Jede Meldung mit `credibility`.
* `GET /v1/news/{id}` (Relevanzdetails, Cluster-Meldungen, abgeleitete Beziehungen)
* `GET /v1/news/clusters`, `GET /v1/news/clusters/{id}`
* `GET /v1/news/sentiment?instrument_id=&days=` (nur signalfähige Meldungen; je Cluster eine)
* `GET /v1/news/sources`, `PUT /v1/news/sources/{source_key}` (Admin; Übersteuerung + Neubewertung),
  `GET /v1/news/sources/feeds`, `GET /v1/news/sources/youtube/search?q=` (Admin), `POST /v1/news/ingest` (Admin)
* `GET /v1/trends`, `GET /v1/trends/{id}`
* `GET /v1/graph/{instrument_id}?depth=1..3&include_unconfirmed=`, `POST /v1/graph/edges` (Admin, Beleg Pflicht),
  `DELETE /v1/graph/edges/{id}` (nur manuelle)
* Verwaltung YouTube-Kanäle/Suchbegriffe, Podcasts, Reddit über `PUT /v1/settings/social_sources` (F-PLATFORM).

Python-Verträge: `mi.news.scoring.factor_scores(db, iid)`, `mi.news.read.latest(db, instrument_id=None, limit=20)`.

## Web

`/nachrichten` mit Tabs Feed (Badges, Filter Medientyp/Seriosität/Art/Relevanz/Zeitraum, „je Ereignis“),
Ereigniscluster, Trend Scout, Unternehmensgraph (SVG, unbestätigt gestrichelt, Legende, manuelle Erfassung),
Stimmung, Quellen (Anzeige-Einstellungen, Register mit Trefferbilanz/Übersteuerung, Abrufzustand,
Quellenverwaltung). `CredibilityBadge` immer sichtbar; Quelle/Link/Autor nur bei `useSourcePrefs().showSources`
oder per „Quellen anzeigen“ je Eintrag. Übersicht-Module „Wichtige Nachrichten“, „Trend-Radar“; Slot
`InstrumentNews`.

## Tests

`.venv/bin/python -m pytest tests/unit/news tests/integration/news` – 40 Tests: Deduplizierung, ein Cluster je
Ereignis, Relevanzfaktoren, Informationsarten, Injection (nicht ans Modell, keine Signale), KI nur `untrusted`,
erfundene Zahlen verworfen, neues Thema ohne Codeänderung, unbestätigte Lieferbeziehung kein Fakt, Werbe-/
Clickbait-Video niedrig, Bestätigung hebt Seriosität, niedrige Seriosität nie in Scores/Alarme,
Kursaussage → Prognose, Trefferbilanz wirkt, Quellenabruf mit Adapter-Attrappen, API inkl. Rechte.

## Grenzen / nicht umgesetzt

* X/Twitter nicht angebunden (kostenpflichtige API). YouTube nur Titel/Beschreibung/Metadaten – keine
  Transkripte fremder Videos. Reddit nur mit eigenem Zugang (standardmäßig aus).
* Nachrichtenhosts liegen außerhalb der Test-Netzfreigaben: Abruf nur mit Fixtures/Attrappen getestet.
* Trefferbilanz hängt von der Prognoseauswertung durch F-RANKING ab; ohne Kursdaten keine Aussage-Erfassung.
* Stimmung/Klassifikation regelbasiert (Lexikon); mit KI-Zugang optional verfeinert. Entitätenerkennung über
  Namen/Ticker – Mehrdeutigkeiten möglich (häufige Wörter werden ausgeschlossen).
