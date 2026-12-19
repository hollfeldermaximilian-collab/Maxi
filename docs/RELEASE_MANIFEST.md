# Release-Manifest – malinpaulainvestieren 1.0.0

Stand 19.12.2026. Nach Pflichtenheft Kap. 01 gehört jede nicht oder nur teilweise erfüllte Anforderung hierher,
mit Begründung und nächstem Schritt. Behauptet wird nur, was ein Test oder ein Live-Lauf belegt. Die Nachweise stehen in
[TESTBERICHT.md](TESTBERICHT.md).

Legende: **P0** muss vor produktiver Nutzung geklärt sein · **P1** wichtig · **P2** Ausbau.
„Betreiber“ bedeutet: braucht eine Entscheidung, einen Vertrag oder einen Schlüssel des Eigentümers, nicht nur Code.

## 1. Vom Betreiber zu erledigen (vor dem ersten echten Einsatz)

| Prio | Punkt | Warum | Nächster Schritt |
|---|---|---|---|
| P0 | **Anbieter-Schlüssel für Aktien, ETFs, Indizes und Rohstoffe** | Ohne Schlüssel zeigen diese Kurse „keine Quelle“ (es wird nichts erfunden). Ohne Kurse gibt es keine Scores, also auch keine Top-10-Listen: Die Rangliste ist dann zu Recht gesperrt. Live ohne Schlüssel laufen nur Krypto (CoinGecko) und EZB-Referenzkurse. | Mindestens einen Kursanbieter wählen (z. B. Twelve Data, FMP oder Finnhub) und den Schlüssel unter *Einstellungen › Datenquellen* eintragen. Tarif und Lizenz prüfen, Matrix siehe [DATENQUELLEN.md](DATENQUELLEN.md). |
| P0 | **Benchmarks/Indizes** (`^GDAXI`, `^GSPC`, …) | Kostenlose lizenzierte Tarife liefern meist keine Indexkurse. ETF-Proxys werden nie als Index ausgegeben. | Tarif mit Indexdaten wählen oder Yahoo-Opt-in bewusst aktivieren (inoffiziell, nur Privatnutzung, siehe ADR 0005). |
| P0 | **Hosting** | Die Plattform braucht einen dauerhaft laufenden Rechner mit Docker. Ein reiner Webspace genügt nicht, weil Python-API, Worker und Datenbank als Dienste laufen müssen. | VPS oder Heimserver, Zugang nur über VPN (z. B. Tailscale). Anleitung: [BETRIEB.md](BETRIEB.md). |
| P0 | **Zwei-Faktor-Anmeldung einrichten** | Ist Pflicht (`REQUIRE_2FA=true`). Bis zur Einrichtung fordert die Oberfläche dazu auf. | Nach der ersten Anmeldung *Einstellungen › Sicherheit*: TOTP einrichten, Wiederherstellungscodes sichern. |
| P1 | **Claude-API-Schlüssel** | Ohne Schlüssel laufen KI-Texte und Assistent nicht. Analysen erscheinen dann in der regelbasierten Fassung. | `ANTHROPIC_API_KEY` setzen und das Budget prüfen (Standard: weich 40 $, hart 60 $ pro Monat). |
| P1 | **Basiszins 2026** (Vorabpauschale) | Der BMF-Wert ist nicht hinterlegt. Die Oberfläche meldet „Basiszins nicht hinterlegt – bitte eintragen“. | Wert nach Veröffentlichung unter *Einstellungen › Steuern* eintragen. |
| P1 | **Impressum/Datenschutz** | Die Rechtstexte sind Vorlagen und keine Rechtsberatung. | Eigene Angaben eintragen (nur nötig, wenn die Seite je anderen zugänglich wird). |
| P1 | **YouTube-/Reddit-Zugang** | Kanal-RSS funktioniert ohne Schlüssel. Suche und Details brauchen `YOUTUBE_API_KEY`, Reddit eigene App-Zugangsdaten (standardmäßig aus). | Schlüssel in der Google Cloud Console anlegen (YouTube Data API v3). |
| P1 | **SMTP für E-Mail-Alarme** | Ohne SMTP gibt es nur interne Meldungen und Web-Push (Web-Push braucht HTTPS). | SMTP-Daten unter *Einstellungen › Benachrichtigungen* eintragen. |
| P2 | **Offsite-Backup** | Die Sicherungen sind verschlüsselt und lokal. Eine Kopie auf einen anderen Rechner ist beschrieben, aber nicht automatisiert. | restic/rsync laut BETRIEB.md einrichten. Die Backup-Passphrase im Passwortmanager ablegen. |

## 2. In dieser Umgebung nicht nachweisbar

| Punkt | Stand |
|---|---|
| Docker-Images bauen und starten | Nicht möglich, weil `deb.debian.org` und `dl-cdn.alpinelinux.org` hier gesperrt sind. Geprüft: `docker compose config` (8 Dienste) und die Dockerfiles. Gestartet wurde derselbe Code ohne Container (API, Worker, Web standalone, PostgreSQL 16). Den Image-Build übernimmt die CI. |
| FRED live | `fred.stlouisfed.org` antwortet hier mit HTTP 403. Mit Schlüssel nutzt der Adapter `api.stlouisfed.org`, das hier nicht freigegeben ist. Nur gegen Testdaten geprüft. |
| Nachrichten-Feeds, SEC, Bundesbank, Finnhub, FMP, Twelve Data, Alpha Vantage, Polygon, YouTube-API, Reddit | Hosts oder Schlüssel in der Testumgebung nicht verfügbar, daher nur mit Testdaten und nachgebildeten Antworten geprüft. Im Betrieb zuerst *Admin › Datenquellen* kontrollieren. |
| Claude API live | Kein Schlüssel vorhanden. Geprüft mit einem nachgebildeten Client: Budget, Refusal, serverseitige Fallbacks, Tool-Schleife, nur lesende Werkzeuge. |
| E-Mail-Versand, Web-Push-Zustellung | Mit nachgebildeten Servern geprüft. Verschlüsselung und Signatur beim Push liefen echt mit. |
| TimescaleDB-Hypertable | Die Migration legt sie an, falls die Erweiterung vorhanden ist. Geprüft wurde gegen PostgreSQL 16 ohne Timescale; die CI nutzt das Timescale-Image. |

## 3. Nicht oder nur teilweise umgesetzt

| Prio | Anforderung (Kapitel) | Stand | Begründung, nächster Schritt |
|---|---|---|---|
| P1 | Passkeys/WebAuthn (18) | fehlt | Keine geprüfte WebAuthn-Bibliothek eingebunden. TOTP und Wiederherstellungscodes sind umgesetzt. Nächster Schritt: `webauthn` (py_webauthn) plus Browser-API. |
| P1 | Broker-Anbindung nur lesend (14) | fehlt | Ohne dokumentierte Schnittstelle der eigenen Bank nicht umsetzbar. Stattdessen CSV-Import mit Dublettenschutz und Rollback. Broker-Orders sind wie gefordert deaktiviert und nicht implementiert. |
| P1 | X/Twitter als Quelle (11, Nachtrag) | fehlt | Die API ist kostenpflichtig. Der Schalter existiert, ist aber technisch gesperrt. |
| P1 | YouTube-Transkripte (Nachtrag) | bewusst nicht | Transkripte fremder Videos gibt es nur über inoffizielle Wege. Genutzt werden Titel, Beschreibung und Metadaten (Data API v3 bzw. Kanal-RSS). |
| P1 | Historische Indexzusammensetzung (03, 16) | fehlt | Keine lizenzfreie Quelle. Marktbreite, Rotation und Backtests auf Indexuniversen tragen deshalb einen Survivorship-Bias; die Oberfläche warnt davor. |
| P2 | Auktions-, Vor- und Nachbörsenzeiten (03) | teilweise | Die Börsenkalender (`exchange_calendars`) liefern nur reguläre Sitzungen. Der Marktstatus ist für den Kernhandel korrekt. |
| P2 | Harte Job-Timeouts (17) | teilweise | Ein Timeout verwirft das Ergebnis und plant den Job neu, der Thread läuft aber zu Ende. Harte Abbrüche bräuchten Prozess-Isolation. |
| P2 | Redis-Pub/Sub für den Live-Stream (05) | ersetzt | Der Stream fragt die Datenbank ab (`stream_events` mit fortlaufender `seq`). Wiederholung nach Abbruch ist exakt, für einen Nutzer genügt das (ADR 0003). Redis bleibt optional. |
| P2 | PMI, ifo, Put/Call, Fonds-/ETF-Flüsse, Rückkäufe, Leerverkäufe, Optionsdaten (12) | nicht verfügbar | Keine frei nutzbare Quelle. Die Oberfläche zeigt „nicht verfügbar“ und schätzt nichts. |
| P2 | Notenbanktermine automatisch (12) | teilweise | Ohne passenden Adapter nur als manuelle Einträge mit Pflicht-Quellen-URL. |
| P2 | Steuer: Quellensteueranrechnung, Günstigerprüfung, Termingeschäfte (14) | fehlt | Der Schätzer deckt Pauschbetrag, Verlusttöpfe, Teilfreistellung, Kirchensteuer und Vorabpauschale ab. Er ist ausdrücklich keine Steuerberatung. |
| P2 | Token-Streaming im Assistenten (08) | teilweise | Gestreamt werden Fortschritt und die Antwort je Modellaufruf, nicht jedes einzelne Token. |
| P2 | Kalibrierte Wahrscheinlichkeiten für Ideen und Szenarien (09, 10) | bewusst nicht | Erst ab ≥ 50 ausgewerteten Ideen je Liste und Horizont. Bis dahin keine Prozentangaben. |
| P2 | Intraday-Backtests, Leerverkäufe/Hebel im Backtest (16) | fehlt | Nur Tageskerzen, nur Long. |
| P2 | Prometheus-Scrape mit Token (17) | fehlt | `/v1/system/metrics` verlangt eine Sitzung, wie es für einen Einzelnutzer gedacht ist. |
| P2 | Q4-Werte aus SEC (06) | fehlt | Nur berichtete Perioden. Q4 wird nicht aus FY minus 9M abgeleitet. |

## 4. Bewusste Abweichungen vom Pflichtenheft

| Punkt | Abweichung | Grund |
|---|---|---|
| Farbe „faint“ dunkel | #858585 statt #6B6B6B | #6B6B6B erreicht auf #090909 nur 3,7:1 Kontrast (WCAG AA verlangt 4,5:1). |
| Gewinn/Verlust-Farben | Rot/Grün wie vorgegeben | Für Farbenblinde nicht unterscheidbar, deshalb stehen Vorzeichen, Pfeil und Wert immer als Text daneben. |
| `middleware.ts` | heißt `proxy.ts` | Next.js 16 hat die Datei umbenannt. Sie leitet nur zur Anmeldung weiter. Die Sicherheitsprüfung macht die API bei jeder Anfrage. |
| SSE statt WebSocket | nur SSE | Datenfluss nur Richtung Browser, Proxy-freundlich, automatische Wiederaufnahme (ADR 0003). |
| SQLite | nur Entwicklung und Tests | Betrieb mit PostgreSQL/TimescaleDB (ADR 0001). Die Testsuite läuft auf beiden. |
| Assistent | Messages API mit eigener Tool-Schleife statt Managed Agents | Die Werkzeuge lesen die eigene Datenbank auf dem eigenen Server. Daten und Schlüssel verlassen den Server nur als Modellanfrage, die Nur-Lese-Garantie ist per Test belegt. |
