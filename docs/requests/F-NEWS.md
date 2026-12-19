# Anfragen von F-NEWS an andere Bereiche

1. **F-DATA – Nachrichtenadapter.** F-NEWS importiert defensiv und erwartet diese Signaturen (Rückgabe jeweils
   `list[dict]`, Zeitstempel ISO/`datetime`, keine erfundenen Felder):
   * `mi.providers.rss.fetch(url, name, lang)` → `{url, title, summary, published_at, source, language}`
     (optional `author`).
   * `mi.providers.youtube.channel_rss(channel_id)` (öffentlicher Kanal-RSS, ohne Schlüssel),
     `channel_videos(channel_id)`, `search_videos(query)`, `video_details(ids)` (Data API v3,
     `YOUTUBE_API_KEY`) → je Video `{video_id | url, title, description | summary, published_at,
     channel_id, channel_title}`. F-NEWS bildet daraus `source_key = "youtube:<channel_id>"`.
     Die Kanalsuche im UI nutzt `search_videos(q)` und leitet Kanäle aus `channel_id/channel_title` ab.
     Schlüssel bitte nie in Exception-Texten ausgeben (F-NEWS maskiert `key=`/`token=` zusätzlich).
   * `mi.providers.podcasts.fetch(url, name, lang)` → wie RSS.
   * `mi.providers.reddit.subreddit_posts(name, limit)` → `{url, title, summary, published_at, author}`.
   * `mi.providers.finnhub.general_news/company_news/peers/symbol_for` – vorhanden und genutzt.
   Fehlt ein Adapter, zeigt `/v1/news/sources/feeds` „Adapter nicht verfügbar“ – es wird nichts erzeugt.
2. **F-RANKING – Trefferbilanz.** Kursaussagen aus Video/Podcast/Blog/Forum/Social werden als
   `Prediction(source="quelle", ref_id=news.id, horizon="1m", expectation={"direction": +1|-1, "target":
   float|None, "source_key": …})` archiviert. Bitte in `evaluate_due` mit auswerten (laut `_direction` bereits
   unterstützt). Job `news.sources` liest stündlich `status` (treffer/fehler/neutral/offen) je `source_key`.
3. **F-ALERTS – Quellen in Zustellungen.** News-Alarme (`kind="news"`) enthalten Quelle/URL/Autor nur in
   `data["sources"]`, nicht im Meldungstext. E-Mail/Push bitte Links nur bei `prefs.sources.show = true`
   anhängen (CONTRACTS §10).
4. **F-PLATFORM – Einstellungen.** Die Quellenverwaltung im Tab „Nachrichten › Quellen“ schreibt
   `PUT /v1/settings/social_sources` (eure Validierung). Übersteuerungen schreibt F-NEWS über
   `PUT /v1/news/sources/{source_key}` in `credibility.overrides` als `{"score", "note"}`; reine Zahlen werden
   ebenfalls gelesen.
5. **F-INSTRUMENT.** Slot `InstrumentNews({instrumentId})` ist fertig (Meldungen je Ereignis, Stimmung,
   Faktor-Scores). `mi.news.scoring.factor_scores(db, iid)` und `mi.news.read.latest(db, instrument_id)` stehen
   bereit.
