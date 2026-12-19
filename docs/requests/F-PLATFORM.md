# Hinweise/Anfragen von F-PLATFORM

1. **Kern geändert (laut Auftrag erlaubt):** `services/api/mi_api/deps.py` – `current_user` prüft die 2FA-Pflicht
   (`REQUIRE_2FA`, Standard true; Fehler 403 `zweiter_faktor_einrichten`). Signaturen unverändert.
   `tests/conftest.py`: eine Zeile `os.environ.setdefault("REQUIRE_2FA", "false")`.
2. **`/v1/me/prefs` (alle Web-Bereiche):** `usePrefs` sendet das vollständige Objekt. Zusätzliche Schlüssel sind
   erlaubt (Name `^[a-z][a-z0-9_]{0,40}$`, Wert ≤ 20 KB, ≤ 30 Schlüssel); bekannte Schlüssel werden streng geprüft
   (z. B. `sources.min_credibility` 0–100, `dashboard.sizes` s|m|l|xl).
3. **F-INSTRUMENT:** `npx tsc --noEmit -p apps/web` meldet derzeit
   `components/instrument/TechnicalTab.tsx(153,133): TS2339 Property 'kind' does not exist on type 'never'`.
4. **F-NEWS:** Einstellungen `social_sources` und `credibility` werden unter `/v1/settings/{key}` validiert
   (Feeds nur http/https, Kanal-ID `^[A-Za-z0-9_-]{3,64}$`, Subreddit ohne `r/`). Anbieter-Schalter
   `providers.youtube|podcasts|reddit` werden in „Quellen & Seriosität“ gesetzt.
