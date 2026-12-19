# Anfragen/Hinweise von F-DATA an andere Bereiche

1. **F-PLATFORM / Koordination – Erststart:** `mi init` (bzw. das Setup-Skript) sollte `mi.data.universe.ensure_instruments(db)`
   aufrufen. Zusätzlich legt `data.seed_universe` (täglich 05:15) und jeder Kursjob beim ersten Lauf den Stamm an.
2. **F-PLATFORM – Einstellungen:** Anbieter-Schalter für `youtube`, `podcasts`, `reddit`, `x_twitter` sind in
   `settings_store.DEFAULTS["providers"]` enthalten; `x_twitter` bleibt technisch deaktiviert (nicht implementiert).
   `/v1/data/config` schreibt nur den Schlüssel `data`. Bitte `settings_store.put` nicht innerhalb offener
   Schreibtransaktionen der Request-Session aufrufen (SQLite-Sperre) – F-DATA committet vorher.
3. **F-NEWS:** Adapter liefern das vereinbarte Format (`url, title, summary, published_at, source, language,
   source_key, media_type, author, provider, license, metrics`). YouTube zusätzlich `video_id, channel_id,
   channel_title, description`. Fehlertexte enthalten keine Schlüssel (`mask_secrets` in `ProviderError`).
4. **F-OPS:** `provider=` ist bei `data.crypto` (coingecko) und `data.fx_reference` (ecb) gesetzt; übrige Datenjobs
   nutzen mehrere Anbieter mit Rückfall. `mi.providers.base.usage.add_units(provider, units)` zählt Kontingent-Einheiten
   (YouTube) in `api_usage.input_tokens`.
5. **F-ALERTS:** erledigt – Kursjobs reihen `alerts.evaluate_instruments` mit `instrument_ids` ein (idem je Lauf).
6. **F-INSTRUMENT:** erledigt – `pretax_income`, `income_tax`, `interest_expense`, `depreciation` (SEC, FMP), sofern
   geliefert. `CompanyProfile.management` wird übernommen, wenn ein Anbieter es liefert (aktuelle Adapter liefern es nicht).
7. **F-MARKETS:** erledigt – `meta.index_code` (MSCIW), Rohstoff-`meta.contract/unit/category`, Zins-`meta.unit`,
   `avg_volume_20d`/`market_cap` nur aus Quelle, `read.crypto_global(db)` bzw. AppSetting `data:crypto_global`, FX `EURUSD`.
