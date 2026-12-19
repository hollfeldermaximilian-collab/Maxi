# F-PLATFORM – Anmeldung, Sicherheit, Einstellungen, Admin, Stream

Pflichtenheft Kap. 18, 02, 05 · Verträge docs/CONTRACTS.md §3–§7, §10.

## Backend (`/v1`)

| Router | Zweck |
|---|---|
| `routers/auth.py` (`/auth`) | `POST /login` (10/min/IP, Sperre nach 5 Fehlversuchen, Dauer 1·2^n min bis 24 h, Audit `login.ok/fail/locked`, Argon2id-Rehash, Dummy-Hash gegen Timing), `POST /totp` (Code oder `recovery_code`, Sitzung wird nach MFA rotiert), `GET /session`, `POST /logout`, `GET /legal` (öffentlich, Impressumsdaten). Angemeldet: `POST /password` (andere Sitzungen widerrufen), `GET /password/policy`, `GET /totp/status`, `POST /totp/setup` (QR als SVG-Data-URI, Geheimnis Fernet-verschlüsselt), `POST /totp/enable` (10 Wiederherstellungscodes, einmalig, Argon2id), `POST /totp/disable` (Passwort + Code), `POST /recovery-codes`, `GET /sessions`, `DELETE /sessions/{id}`, `POST /sessions/revoke-others`. |
| `routers/me.py` (`/me`) | Profil, `GET/PUT/PATCH /me/prefs` (dashboard inkl. `shown`, `sources = {show:false, min_credibility:0}`, theme, risk_tolerance, horizons, preferred_sectors, strategies, notes; weitere Schlüssel anderer Bereiche erlaubt: Name `^[a-z][a-z0-9_]{0,40}$`, ≤ 20 KB, ≤ 30), `POST /me/prefs/reset`, `GET /me/export?format=zip|json` (ohne Hashes/Geheimnisse), `POST /me/delete` (Passwort + „LÖSCHEN“, `scope=daten|konto`). |
| `routers/settings.py` (`/settings`) | `GET /settings`, `GET/PUT /settings/{key}`, `POST /settings/{key}/reset` (Schreiben nur Admin, Pydantic-Validierung, Deep-Merge, Audit `settings.change`). Schemas: llm, budget (inkl. `fixed_costs.hosting_usd/speicher_usd`), ranking, ideas, valuation, alerts, universe, legal, intervals, providers, **social_sources** (YouTube-Kanäle/-Suchbegriffe, Podcast-/Blog-Feeds nur http/https, Subreddits), **credibility** (overrides, min_score_for_signals, min_score_for_feed). Schlüssel anderer Bereiche werden strukturell gegen `DEFAULTS` geprüft; `score_weights` nur lesbar (F-RANKING versioniert). `GET /settings/secrets` (nur Status), `PUT /settings/secrets/{name}`. |
| `routers/admin.py` (`/admin`, require_admin) | overview, sources (Key-Status, Quoten, Kosten), usage, budget, db, backups (`DATA_DIR/backups/last.json`, sonst „kein_backup“), jobs, logs, audit, models, analysis-quality, data-age, alerts. |
| `routers/stream.py` (`/stream`) | SSE nach §4: `event: snapshot`, `id:` = seq, `Last-Event-ID`/`since`, `event: resync`, Heartbeat 15 s, DB-Polling ~1 s im Threadpool, `channels`/`ids`-Filter, `once=true` für Tests. `GET /stream/status`. |
| `middleware.py` | Reines ASGI (puffert SSE nicht): X-Request-ID, nosniff, X-Frame-Options DENY, Referrer-Policy no-referrer, X-Robots-Tag noindex, CSP (API restriktiv, Docs eigene), COOP/CORP, Permissions-Policy, `Cache-Control: no-store`, HSTS bei `cookie_secure`. Zugriffslog nur Methode/Pfad/Status/Dauer/ID. `/v1/docs` und `/v1/openapi.json` nur mit Sitzung. |
| `deps.py` (erweitert) | **2FA-Pflicht** `REQUIRE_2FA` (Standard true): ohne TOTP → 403 `zweiter_faktor_einrichten` außer `/v1/auth/*`, `/v1/me`, `/v1/me/*`, `/v1/system/health`. |

Core: `mi/models_platform.py` (`user_security`), `mi/platform/{policy,totp,defaults}.py`, `mi/platform/budget.py` (Kategorien daten/ki/hosting/speicher, Fixkosten, `breakdown`).

## CLI
`python -m mi_api.cli create-owner | reset-password | reset-2fa | revoke-sessions [--username|--all] | list-users | init-db`.
Keine öffentliche Registrierung; nur ein Eigentümer. Passwort per `getpass` (zweimal) oder Env `MI_OWNER_PASSWORD`. Alles auditiert.

## Web
`/login` (Passwort → TOTP/Wiederherstellungscode, Sperr-/Ratenmeldungen, sichere `next`-Weiterleitung) ·
`/rechtliches/{impressum,datenschutz,nutzungsbedingungen,risikohinweise}` (öffentlich; Impressum nur aus Einstellung `legal`, Lücken sichtbar) ·
`/einstellungen?tab=` Sicherheit, Darstellung, **Quellen & Seriosität** (`useSourcePrefs`, Mindestseriosität, YouTube/Podcasts/Reddit, Schwellen, Übersteuerungen), Datenquellen & Schlüssel, Intervalle, KI & Budget, Bewertung/Benachrichtigungen/Steuern (Slots), Persönliches (inkl. Impressum), Daten (Export/Löschung) ·
`/admin?tab=` Übersicht, Datenquellen (+AdminDataSources), Betrieb (+AdminOperations), KI-Qualität (+AdminAiQuality), Audit.
Code: `components/platform/**`, `lib/types/platform.ts`.

## Tests
`tests/unit/platform`, `tests/integration/platform` (38): Login/Sperre/Rate-Limit, TOTP inkl. Replay, Recovery-Code einmalig, CSRF, alle Routen aller geladenen Router ohne Anmeldung → 401, Docs geschützt, Sicherheitsheader, Geheimnisse nie in Antworten, Budget-Grenzen/Fixkosten, Settings-Validierung (social_sources, credibility), Prefs, SSE Snapshot+Replay+Resync, Export/Löschung, CLI.
Hinweis: Testdateien heißen `test_platform_*.py` und haben kein `__init__.py` (Paketname `platform` kollidiert mit der Standardbibliothek).

## Nicht erfüllt / Grenzen
* **Passkeys/WebAuthn:** keine WebAuthn-Bibliothek installiert → nicht umgesetzt (UI weist darauf hin).
* **Stream:** DB-Polling statt Redis-Pub/Sub (exakte Wiederholung über `seq`); Redis optional nicht angebunden.
* **Passwort vergessen:** nur per CLI (`reset-password`), kein E-Mail-Verfahren.
* **REQUIRE_2FA:** Tests setzen `REQUIRE_2FA=false` in `tests/conftest.py`; eigene Tests schalten es ein.
* Rechtstexte sind sachliche Vorlagen, keine Rechtsberatung; Impressumsdaten muss der Betreiber eintragen.
