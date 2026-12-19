# Konten, Rollen und Lizenz-Schranke

Stand: 19.12.2026 · Migration `0002` (`migrations/versions/20261219_0002_konten.py`, down_revision `0001`)

## Private Seite mit Börsenpass (`PRIVATE_MODE`, Standard: an)

* **Ohne gültige Sitzung kein Zugang:** Die API antwortet außerhalb von `/v1/auth/*` und `/v1/system/health` mit 401;
  die Oberfläche leitet jede Seite auf `/zugang` (Börsenpass-Eingabe). Es gibt kein Benutzername/Passwort-Feld.
* **Inhaber:** meldet sich unter `/login` an („Inhaber-Anmeldung“, kein Link vom Börsenpass-Bildschirm). Passwort-
  Anmeldung ist nur für Eigentümer/Admin möglich; Registrierung ist geschlossen; alte Nutzerkonten sind gesperrt.
* **Börsenpass:** `MPI-XXXX-XXXX-XXXX` (12 Zeichen Crockford-Base32, ~60 Bit, `secrets`). Gespeichert als HMAC-SHA256,
  verschlüsselt nur solange frei. Einlösen ist atomar und genau einmal möglich (`POST /v1/auth/code`, 5/min, 30/h je IP).
  Es entsteht ein Gastzugang `gast-<id>` ohne Passwort und E-Mail; das Gerät wird über das Sitzungs-Cookie gemerkt
  (`GUEST_SESSION_DAYS`, Standard 365, gleitend verlängert).
* **Verwaltung (nur Inhaber):** Einstellungen › Zugangscodes oder `malinpaulainvestieren codes [--neu N] [--name X]
  [--sperren NR]`. Beim ersten Öffnen entstehen `START_ACCESS_CODES` (10) Codes. Sperren beendet sofort alle Sitzungen
  des Geräts.
* **Gäste sehen alle Daten** (Rolle für die Lizenz-Schranke: `mitglied`), auch Yahoo-Kurse und den Quellen-Check;
  Eigentümerfunktionen (Scores, Top 10, KI, Verwaltung) bleiben beim Inhaber.
* Abschalten: `PRIVATE_MODE=false` (öffentliche Info-Seite wie zuvor) und `NEXT_PUBLIC_PRIVATE_SITE=0` beim Web-Build.

## Rollen und Zugriff

| Bereich | Besucher | Nutzer (`user`) | Eigentümer/Admin |
|---|---|---|---|
| Startseite (öffentliche Variante ohne Top 10, Ideen, KI, persönliche Module) | ✓ | ✓ + Watchlists/Portfolio/Alarme | alles |
| Märkte, Aktien, ETFs, Krypto, Devisen & Anleihen, Rohstoffe, Wirtschaft, Kalender | lesen | lesen | ✓ |
| Nachrichten | Titel, Quelle, Zeit, Link | wie Besucher | + KI-Zusammenfassung, Bewertung, Cluster, Trends, Stimmung, Quellen |
| Instrument: Chart, Kennzahlen, News | ✓ | ✓ + eigene Position | + Score, Ideen, KI-Analysen |
| Screener, Vergleich, Suche | ✓ (ohne Score-Felder, ohne KI) | + gespeicherte Screens | + Score-Felder, KI-Vorschlag |
| Watchlists, Portfolio, Alarme, Einstellungen | → Anmeldung | eigene Daten (Speichern erst nach E-Mail-Bestätigung) | ✓ |
| Ideen, Top 10, Rankings, KI-Analysen, Assistent, Berichte, Strategien/Backtests, Admin | → Anmeldung | unsichtbar (404/403) | ✓ |

Durchsetzung im Backend (`services/api/mi_api/deps.py`): öffentliche Lese-Router mit `optional_user`,
Eigentümer-Router mit `require_admin`, persönliche Router mit `require_verified_writes`. Das Frontend
spiegelt das in `apps/web/lib/access.ts` (Navigation, `proxy.ts`, 404 für Eigentümer-Seiten).
Fremde IDs liefern 404; jede Abfrage persönlicher Tabellen filtert nach `user_id`.

## Registrierung und Konto

- `POST /v1/auth/register` (Benutzername, E-Mail, Passwort mit Argon2id, Zustimmung zu Nutzungsbedingungen und
  Datenschutzhinweisen – Version und Zeitpunkt werden gespeichert). Spamschutz-Feld `website`, Ratenbegrenzung je IP
  (5/Stunde, 2/Minute). Antwort ist für neue und bereits registrierte E-Mail-Adressen gleich.
- E-Mail-Bestätigung: Token nur als SHA-256 gespeichert (`account_tokens`), 24 h gültig, einmalig.
  Vorher kann sich der Nutzer anmelden und lesen, aber nichts speichern (`403 email_unbestaetigt`).
- Passwort vergessen/zurücksetzen: keine Kontenaufzählung, Token 1 h gültig, danach alle Sitzungen widerrufen.
- Anmeldung per Benutzername oder E-Mail. Zwei-Faktor ist für Nutzer freiwillig; `REQUIRE_2FA` gilt nur für Eigentümer/Admin.
- Der Eigentümer entsteht weiterhin nur per CLI.
- Selbstbedienung: JSON/ZIP-Export (Art. 20 DSGVO) und Konto löschen (Art. 17 DSGVO, kaskadiert über `ON DELETE CASCADE`).
- E-Mail-Versand über das SMTP der Alarmzustellung. Ohne SMTP ist die Registrierung geschlossen (klare Meldung);
  in Entwicklung/Test landet der Link im Log.

### Umgebungsvariablen

| Variable | Standard | Wirkung |
|---|---|---|
| `REGISTRATION_OPEN` | `true` | Registrierung an/aus |
| `PUBLIC_BASE_URL` | – | Basis für Links in E-Mails |
| `USER_SESSION_DAYS` / `USER_SESSION_IDLE_MINUTES` | 30 / 4320 | Sitzungsdauer für Nutzer (Eigentümer: `SESSION_*`) |
| `IMPRESSUM_NAME`, `IMPRESSUM_ANSCHRIFT`, `IMPRESSUM_EMAIL`, `IMPRESSUM_TELEFON`, `IMPRESSUM_VERANTWORTLICH` | – | Anbieterkennzeichnung; fehlen Pflichtangaben, warnt die Oberfläche Admins und der API-Start protokolliert in Produktion einen Fehler |
| `PUBLIC_DISPLAY_PROVIDERS` | – | zusätzliche Anbieter für die öffentliche Anzeige (z. B. `coingecko` nach Abschluss eines kommerziellen Plans) |
| `PUBLIC_DISPLAY_DENY` | – | Anbieter aus der öffentlichen Anzeige nehmen (z. B. `fred`) |
| `PUBLIC_DISPLAY_DERIVED` | `false` | aus Kursdaten abgeleitete Analysen (Marktanalyse, Regime, Stimmung) öffentlich zeigen |

## Lizenz-Schranke (`mi.data.licensing`)

Werte aus Quellen, die `can_view(rolle, anbieter, lizenz)` nicht freigibt, werden nicht ausgeliefert: Listen bleiben
vollständig, Kurse/Bars/Kennzahlen sind leer und tragen den Status `nicht_lizenziert` mit dem Hinweis
„Nur mit lizenzierter Datenquelle verfügbar“. Es werden keine Ersatzwerte erzeugt. Gilt für Kurse, Charts,
Kennzahlen, Listen, Suche, Screener, Vergleich, Makroreihen und die Live-Verteilung
(`licensing.redact_quote_payload(payload, rolle)`).

Standardmäßig öffentlich (`PUBLIC_DISPLAY_DEFAULT`): `ecb`, `bundesbank`, `sec`, `coingecko`, `synthetic` (nur
Demo-Modus). Zusätzlich sind Werte mit der Lizenz `public_domain` für alle sichtbar (z. B. US-Renditen der Fed, H.15,
über FRED) – unabhängig vom Verteiler.
Inoffizielle Quellen (z. B. Yahoo) sind nie öffentlich. Bis ein bezahlter, lizenzierter Kursanbieter angebunden ist,
sehen Besucher und Nutzer deshalb keine Börsenkurse.

| Anbieter | Bewertung | Quelle |
|---|---|---|
| EZB | Weiterverwendung der ESZB-Statistiken mit Quellenangabe erlaubt; Drittdaten ausgenommen → öffentlich | https://www.ecb.europa.eu/stats/ecb_statistics/governance_and_quality_framework/html/usage_policy.en.html |
| Deutsche Bundesbank | ESZB-Statistiken mit „Quelle: Deutsche Bundesbank“ frei → öffentlich | https://www.bundesbank.de/de/startseite/benutzerhinweise/nutzungsbedingungen-regelung-fuer-die-weiterverwendung-von-eszb-statistiken-613500 |
| SEC EDGAR | Werke der US-Regierung, Fair-Access-Regeln (User-Agent) → öffentlich mit Quellenangabe; Restunsicherheit bei Drittinhalten in Einreichungen | https://www.sec.gov/os/accessing-edgar-data |
| FRED | Gemeinfreie Reihen frei; urheberrechtlich geschützte Reihen nur nicht-kommerziell/privat → Entscheidung je Reihe über `SeriesDef.license` (VIXCLS, SAHMREALTIME, UMCSENT, BAA10Y gesperrt) | https://fred.stlouisfed.org/docs/api/terms_of_use.html |
| CoinGecko | Kostenloser Zugang (ohne Schlüssel/Demo) erlaubt die Anzeige nur mit sichtbarer Angabe „Data provided by CoinGecko“ samt Link (steht unter jeder Krypto-Liste); kommerzielle Nutzung erst mit bezahltem Plan → öffentlich, solange die Seite nicht-kommerziell ist; sonst `PUBLIC_DISPLAY_DENY=coingecko` | https://www.coingecko.com/en/api_terms, https://docs.coingecko.com/docs/keyless-public-api |
| EIA (über FRED) | Daten der U.S. Energy Information Administration sind gemeinfrei (FRED-Kennzeichnung „copyright-public-domain“) → Spotpreise Öl/Gas öffentlich; Futures-Kurse (CL=F, BZ=F, NG=F) bleiben lizenzpflichtig | https://www.eia.gov/about/copyrights_reuse.php |

Abgeleitete Daten aus lizenzierten Kursen (Regime, Stimmung, Berechnungen der Marktanalyse wie Marktbreite
oder ETF-Gruppen) bleiben für Besucher/Nutzer gesperrt, solange `PUBLIC_DISPLAY_DERIVED` nicht gesetzt ist, weil
viele Datenlizenzen Anzeige- und „Derived Data“-Rechte trennen.

Die Gesamtmarkt-Analyse (`/v1/markets/analysis`, `mi.markets.sections`) ist öffentlich; die Schranke wirkt **je
Fakt**: Jeder Fakt speichert seine Quellen (Anbieter, Lizenz, Datenzeit, Verweis). Besucher sehen Fakten aus EZB,
Bundesbank, SEC, CoinGecko (mit Pflichtangabe), gemeinfreien FRED-Reihen (z. B. Fed H.15, EIA) und Nachrichtentitel; Fakten aus Quellen ohne öffentliches Anzeigerecht
werden je Bereich gezählt („n nur mit Lizenz“) und nie durch Ersatzwerte ersetzt. Berechnungen nur aus EZB-Reihen
(z. B. Zinskurve 10 J. − 2 J., realer Einlagesatz) sind öffentlich.

## Hinweise für die Live-Verteilung (Fork B)

- Alarm- und Portfolio-Ereignisse tragen `data.user_id`; Ereignisse ohne `user_id` sind nur für Eigentümer/Admin.
- Kursereignisse je Empfänger mit `licensing.redact_quote_payload` filtern.
- Nachrichten-Ereignisse enthalten Relevanz/Bewertung und bleiben deshalb Eigentümer/Admin vorbehalten.

## Migration 0002

Fügt `users.email_verified_at`, `terms_version`, `privacy_version`, `consented_at` und den eindeutigen Index
`ix_users_email` hinzu (E-Mails werden normalisiert, Dubletten auf NULL gesetzt, bestehende Konten gelten als
bestätigt), legt `account_tokens` an und ergänzt Fremdschlüssel `user_id → users.id ON DELETE CASCADE` für
`alerts`, `dcf_models`, `backtest_runs`. Bestehende Zeilen ohne Besitzer gehen an den ersten Eigentümer;
Alarme aus Regeln an den Besitzer der Regel, Systemalarme bleiben ohne Besitzer. Getestet auf SQLite hoch und
runter (`tests/integration/platform/test_migration_0002.py`, PostgreSQL mit `MI_TEST_DATABASE_URL`).
