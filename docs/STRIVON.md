# STRIVON auf dem Server

STRIVON ist eine kostenlose Fitness-App (Training, Ernährung, Ausdauer, Gesundheit). Sie läuft auf demselben
Server wie malinpaulainvestieren und kann die Hauptdomain (`MI_DOMAIN`, malinpaulainvestieren.com) übernehmen.
Technisch bleibt sie davon getrennt:

- **App = statische Dateien** unter `apps/strivon/`. Caddy liefert sie direkt aus; kein Zugriff auf API, Worker
  oder Daten der Finanzseite.
- **Konten-Dienst `strivon-api`** (eigener Container, `services/strivon-api`): Anmeldung, Synchronisierung über
  alle Geräte, KI, Push, Community, Health-Import, Produktsuche. Er speichert in einem **eigenen Schema `strivon`**
  der vorhandenen Datenbank mit eigener Rolle `strivon` (kein Zugriff auf Tabellen der Finanzseite). Er läuft
  nur, wenn er eingerichtet ist; ohne ihn funktioniert die App wie bisher nur im Browser.
- **Ohne Konto bleiben die Daten auf dem Gerät** (localStorage). Mit Konto liegen sie zusätzlich verschlüsselt
  auf diesem Server – nirgends sonst – und werden an niemanden weitergegeben (Ausnahme KI, siehe unten).
- **Keine Dritten beim Seitenaufruf.** Schriften, three.js und ZXing kommen vom eigenen Server; strenge CSP
  (`script-src 'self'`, `connect-src 'self'`). Dritte kommen nur ins Spiel, wenn die Funktion genutzt wird
  (Anmeldung bei Google/Apple, KI, Push-Dienst des Browsers, Open Food Facts) – siehe „Datenschutz“.

`apps/strivon/` wird aus dem STRIVON-Quellprojekt gebaut (`tools/build-web.sh`) und nicht von Hand geändert.

## Adressen

| Zustand | Adresse |
|---|---|
| immer | `http://<Server-IP>/strivon/` (Vorschau, nur HTTP, nicht für Suchmaschinen) |
| `MI_SEITE=strivon` | `https://<MI_DOMAIN>/` zeigt STRIVON statt der Finanzseite (`www.` und `http://` leiten dorthin um) |
| optional eigene Domain | `https://<STRIVON_DOMAIN>/` (`www.` und `http://` leiten dorthin um) |

**Folgen von `MI_SEITE=strivon` für die Finanzseite** (geprüft mit der Finanz-Sitzung; `hauptdomain` zeigt sie vor
der Rückfrage an):

1. Sie ist praktisch nicht mehr nutzbar: Anmelden (Börsenpass, Inhaber, Gäste) geht nur über `https://MI_DOMAIN`;
   der `:80`-Block weist alles außer GET/HEAD ab, und sein Hinweis „Anmelden … über https://MI_DOMAIN“ zeigt dann
   auf STRIVON. `malinpaulainvestieren codes` erzeugt weiter Codes, die nichts nützen.
2. Links in Mails und Push-Nachrichten (`PUBLIC_BASE_URL/alerts?id=…`, `/email-bestaetigen`,
   `/passwort-zuruecksetzen`, `/passwort-vergessen`) landen über die Weiterleitung unbekannter Pfade auf der
   STRIVON-Startseite.
3. Worker und Jobs laufen weiter (Yahoo-Abrufe bis 90/Min., Nachrichten, Alarme, Sicherungen) und kosten Last.
   Ob die Finanz-Dienste gestoppt werden, ist eine eigene Entscheidung.

Hinweis: Wird Caddy außerhalb von Compose gestartet, darf `MI_SEITE` nicht leer gesetzt sein (`{$MI_SEITE:finanz}`
greift nur, wenn die Variable fehlt; leer → „File to import not found: seite_“). Compose fängt das mit
`${MI_SEITE:-finanz}` ab.

Mit `MI_SEITE=strivon` laufen API, Worker und Datenbank der Finanzseite unverändert weiter; nur die Hauptdomain
leitet nicht mehr zu ihnen. Über die Server-IP (`http://<Server-IP>/`, nur lesen) und für den Gesundheitscheck
von `update-server.sh` bleibt die Finanzseite erreichbar. Unbekannte Pfade (alte Links wie `/alerts`) leiten auf
der STRIVON-Domain zum Start. Den Push-Service-Worker der Finanzseite (`/sw.js`) ersetzt der Browser durch den
von STRIVON (gleiche Adresse); STRIVON übernimmt dabei sofort und beendet ein altes Push-Abo der Finanzseite
(eigene STRIVON-Abos für die Coach-Nachricht bleiben erhalten). Wird die Hauptdomain wieder auf die Finanzseite gestellt, tauscht der Browser den
Worker beim nächsten Aufruf automatisch zurück: Wer STRIVON offline gespeichert hat, sieht beim ersten Öffnen danach
noch einmal STRIVON, ab dem nächsten Aufruf die Finanzseite. Push-Benachrichtigungen der Finanzseite müssen dann in
deren Einstellungen neu eingeschaltet werden.

## Einstellen (auf dem Server, als root)

```
malinpaulainvestieren update                         # bringt STRIVON auf den Server (einmalig bzw. bei jeder neuen Version)
malinpaulainvestieren strivon                        # Stand: Vorschau, Hauptdomain, Domain, DNS, Impressum, Sichtbarkeit
malinpaulainvestieren strivon hauptdomain            # STRIVON auf malinpaulainvestieren.com (zeigt die Folgen, fragt nach,
                                                     # fragt fehlendes Impressum ab; --ja = ohne Rückfrage)
malinpaulainvestieren strivon hauptdomain --aus      # Hauptdomain zeigt wieder die Finanzseite
malinpaulainvestieren strivon domain strivon-app.de  # optional zusätzliche eigene Domain (DNS: A-Einträge @ und www → Server-IP)
malinpaulainvestieren strivon impressum              # Impressum eintragen (Name, Anschrift, E-Mail …)
malinpaulainvestieren strivon sichtbar ja            # Suchmaschinen erlauben (erst nach dem Impressum möglich)
```

Jede Änderung prüft Caddy vorher (`caddy validate`); startet der Webserver danach nicht, nimmt der Befehl sie
zurück. `hauptdomain` prüft zusätzlich, dass die Hauptdomain danach wirklich STRIVON (bzw. wieder die Finanzseite)
ausliefert. `MI_DOMAIN` als `STRIVON_DOMAIN` wird abgelehnt (doppelter Caddy-Block) – dafür gibt es `hauptdomain`. Die Werte stehen in `/opt/sharevane/.env` (`STRIVON_*`, siehe `.env.production.example`).

## Auf dem Handy installieren

STRIVON ist eine **Web-App (PWA)**: Man legt sie aus dem Browser auf den Home-Bildschirm, sie startet dann im
Vollbild mit eigenem Symbol und nach dem ersten Öffnen auch ohne Internet. Kein App Store, kein Konto.

- **iPhone/iPad:** Seite in Safari öffnen → Teilen-Symbol → „Zum Home-Bildschirm“ → „Hinzufügen“.
- **Android:** Seite in Chrome öffnen → Menü ⋮ → „App installieren“ (die App bietet dort auch einen Knopf an).

Die App erklärt das selbst unter Profil › „App auf dem Handy installieren“ (nur Web-Version, ausgeblendet, sobald sie
installiert läuft); auf dem iPhone in Safari erscheint einmalig ein Hinweis, der sich schließen lässt.

Wichtig:

- **Nur über https** (Hauptdomain oder eigene Domain). Über `http://<Server-IP>/strivon/` lässt sie sich zwar
  hinzufügen, funktioniert dann aber nicht offline (Service Worker gibt es nur mit https).
- **Eigener Speicher:** Die Home-Bildschirm-App hat auf dem iPhone einen eigenen Speicher, getrennt von Safari.
  Daten aus dem Safari-Tab sind dort nicht automatisch da – erst installieren, dann loslegen, oder unter
  Datenschutz & Daten exportieren und in der App importieren. Die App bittet den Browser, ihren Speicher als
  dauerhaft zu behandeln (`navigator.storage.persist()`), und zeigt an, ob er zugestimmt hat.
- **Updates:** Bei einer neuen Version (`malinpaulainvestieren update`) erscheint in der App oben „Neue Version
  verfügbar – Neu laden“; nie während eines laufenden Trainings, und neu geladen wird nur auf Knopfdruck.
- **Kein App Store:** Eine direkte Installation als echte iPhone-App außerhalb des App Store (EU-Webvertrieb)
  setzt u. a. ein bezahltes Apple-Entwicklerkonto, zwei Jahre Mitgliedschaft und über eine Million Installationen
  in der EU voraus. Das ist hier nicht vorgesehen.

## Impressum und Datenschutz

Betreiberangaben werden **nie erfunden**. Caddy füllt `apps/strivon/legal.json` als Vorlage aus den
Einstellungen `STRIVON_LEGAL_*`; die App zeigt sie unter Profil › Hilfe › Rechtliches. Fehlen sie, steht dort
ein deutlicher Hinweis. Die Datenschutzhinweise der Web-Fassung müssen beschreiben, was tatsächlich passiert;
mit Konten gilt der Text unter „Konten › Datenschutz“ (Cookies nur für die Anmeldung, Server-Speicherung, KI,
Push). Vor dem öffentlichen Start rechtlich prüfen lassen.

## Konten (Dienst strivon-api)

Alles unter `https://<Domain>/konto/*` leitet Caddy (Snippet `strivon_seite`, vor allen anderen Regeln) an den
Container `strivon-api` weiter. Die IP-Vorschau (`http://<Server-IP>/strivon/`) bekommt **keine** Anmeldung:
Sitzungs-Cookies sind `Secure` und gehen nur über https.

### Einrichten (auf dem Server, als root)

`malinpaulainvestieren update` baut den Dienst mit und erzeugt beim ersten Mal die beiden Geheimnisse
`STRIVON_DB_PASSWORD` (Datenbank-Rolle `strivon`) und `STRIVON_DATA_SECRET` (Schlüssel für die Verschlüsselung der
Nutzerdaten). **`STRIVON_DATA_SECRET` zusammen mit `BACKUP_PASSPHRASE` sicher aufbewahren**: Ohne ihn sind die
gesicherten STRIVON-Daten nicht lesbar. `SECRET_KEY` und `BACKUP_PASSPHRASE` der Finanzseite werden nicht verändert.

```
malinpaulainvestieren strivon konten               # Stand: Dienst, Anmeldewege, KI, Push, Nutzerzahl
malinpaulainvestieren strivon anmeldung google     # fragt Client-ID und Client-Secret
malinpaulainvestieren strivon anmeldung apple      # fragt Services ID, Team ID, Key ID und den .p8-Schlüssel
malinpaulainvestieren strivon anmeldung email      # fragt das SMTP-Postfach (oder nimmt das der Finanzseite)
malinpaulainvestieren strivon anmeldung google --aus
malinpaulainvestieren strivon ki                   # Claude-API-Schlüssel, Tageslimit je Nutzer, Monatsbudget
malinpaulainvestieren strivon ki --aus
malinpaulainvestieren strivon push an|aus|neu      # tägliche Coach-Nachricht (neu = neue Schlüssel, alle Abos neu)
malinpaulainvestieren strivon moderation a@b.de    # wer Community-Beiträge entfernen darf (Komma-getrennt)
malinpaulainvestieren strivon testmail a@b.de      # prüft das Postfach für die Anmeldecodes
```

**Konto mit E-Mail + Passwort ist ohne Einrichtung verfügbar:** Direkt nach `malinpaulainvestieren update` kann man
sich in der App mit E-Mail-Adresse und Passwort ein Konto anlegen – ohne Postfach, Google oder Apple. Sobald ein
SMTP-Postfach da ist (eigenes über `strivon anmeldung email` oder das der Finanzseite, `SMTP_*`), kommen „Passwort
vergessen“ (Code per E-Mail) und die Anmeldung per E-Mail-Code automatisch dazu (`STRIVON_EMAIL_LOGIN=auto`,
Standard; `strivon anmeldung email --aus` schaltet nur den E-Mail-Code ab).

Die Befehle erklären Schritt für Schritt, was einzutragen ist, schreiben `.env` (Rechte 600), starten nur
`strivon-api` neu und zeigen danach den Stand. Es werden nie Werte erfunden: Ein Weg, der nicht eingerichtet
ist, wird in der App als „nicht verfügbar“ gezeigt.

### Was man wo beantragen muss

| Funktion | Wo | Kosten | Einzutragen |
|---|---|---|---|
| Konto mit E-Mail + Passwort | nichts – geht sofort | kostenlos | – („Passwort vergessen“ braucht das Postfach aus der Zeile E-Mail-Code) |
| Google-Anmeldung | Google Cloud Console → APIs & Dienste → OAuth-Zustimmungsbildschirm (Typ „Extern“, App-Name, Support-Mail, Datenschutz-Link) → Anmeldedaten → OAuth-Client-ID, Typ „Webanwendung“ | kostenlos | Autorisierte Weiterleitungs-URI: `https://<Domain>/konto/anmelden/google/zurueck` (je Domain eine); Bereiche `openid email profile` |
| Apple-Anmeldung | Apple Developer Program (Mitgliedschaft nötig) → Certificates, IDs & Profiles: App ID mit „Sign in with Apple“, **Services ID** (= Client-ID), Domain + Return URL `https://<Domain>/konto/anmelden/apple/zurueck`; **Key** mit „Sign in with Apple“ (.p8, nur einmal herunterladbar) | 99 €/Jahr | Services ID, Team ID, Key ID, Inhalt der .p8-Datei |
| E-Mail-Code | ein SMTP-Postfach (z. B. beim Domain-Anbieter, `noreply@<Domain>`) mit SPF/DKIM für die Absenderdomain | je nach Anbieter | Server, Port (587 STARTTLS oder 465), Benutzer, Passwort, Absender |
| KI | console.anthropic.com → API Keys (Abrechnung nach Nutzung, Guthaben vorher aufladen) | pro Anfrage: Standardmodell 4 $ je 1 Mio. Eingabe- und 20 $ je 1 Mio. Ausgabe-Token, Websuche 0,01 $ je Suche; ein Essensfoto kostet grob 2–5 Cent | Schlüssel `sk-ant-…`, Tageslimit je Nutzer (Standard 40), Monatsbudget gesamt (Standard 20 $) |
| Push | nichts zu beantragen: die VAPID-Schlüssel erzeugt der Dienst selbst | kostenlos | – |

Hinweise: Google zeigt bis zur Überprüfung des Zustimmungsbildschirms „Google hat diese App nicht überprüft“ für
mehr als 100 Nutzer; für `openid email profile` reicht die einfache Veröffentlichung. Apple meldet bei „E-Mail
verbergen“ eine `@privaterelay.appleid.com`-Adresse – damit an Mails zu kommen, muss die Absenderdomain bei Apple
unter „Sign in with Apple for Email Communication“ eingetragen werden (für die Anmeldung selbst nicht nötig).

### Sicherheit

- Google: OpenID-Connect-Code-Flow mit PKCE (S256), `state` und `nonce` serverseitig; Apple: Code-Flow mit
  `response_mode=form_post`, `state`, `nonce`, Client-Secret als ES256-JWT. ID-Token werden gegen die JWKS des
  Anbieters geprüft (Signatur, `iss`, `aud`, `exp`, `nonce`).
- E-Mail-Code: 6 Ziffern, 10 Minuten gültig, nur gehasht gespeichert, nach 5 Fehlversuchen ungültig; Grenzen je
  Adresse (3 in 15 Min., 10 am Tag) und je IP.
- Gleiche E-Mail bei mehreren Anbietern → dasselbe Konto, aber nur wenn der Anbieter die Adresse als bestätigt
  meldet.
- Passwort: nur als scrypt-Hash gespeichert (n=2^15, r=8, p=1, 16 Byte Salz), 8–200 Zeichen. Falsche Anmeldung
  antwortet immer gleich (`falsche_daten`, HTTP 400) und gleich schnell, ob es die Adresse gibt oder nicht; nach
  10 Fehlversuchen je Adresse bzw. 20 je IP in 15 Min. `zu_viele_versuche`; höchstens 10 neue Konten je IP und
  Stunde. Ändern verlangt das bisherige Passwort (Konten ohne Passwort dürfen eins setzen) und beendet alle anderen
  Sitzungen; Zurücksetzen per Code (wie E-Mail-Code) beendet alle Sitzungen und bestätigt die Adresse.
- Die Adresse eines Passwort-Kontos gilt als unbestätigt. Meldet sich jemand mit derselben Adresse per E-Mail-Code,
  Google oder Apple an, landet er im selben Konto, die Adresse gilt als bestätigt – und weil offen ist, wer das
  Passwort gesetzt hat (Schutz gegen vorab mit fremder Adresse angelegte Konten), wird es entfernt und alle anderen
  Sitzungen enden; ein neues Passwort lässt sich danach ohne das alte setzen.
- Sitzung: Cookie `__Host-strivon-sitzung` (HttpOnly, Secure, SameSite=Lax), 180 Tage, verlängert sich bei
  Nutzung; nur der Hash liegt in der Datenbank. Ändernde Anfragen brauchen den Header `X-Strivon: 1` und eine
  passende `Origin`.
- Nutzerdaten (Sammlungen, Community-Beiträge, VAPID-Schlüssel) liegen AES-256-GCM-verschlüsselt in der Datenbank;
  Schlüssel aus `STRIVON_DATA_SECRET`. Die verschlüsselten Datenbank-Sicherungen (`backup.sh`, ganze Datenbank)
  enthalten das Schema `strivon` automatisch.
- Container: nur lesbares Dateisystem, keine Linux-Capabilities, 256 MB, eigener Nutzer; keine Zugriffsprotokolle
  (`--no-access-log`).

### Datenschutz (Text für die App, vor dem Start rechtlich prüfen lassen)

> **Konto (freiwillig).** Ohne Konto bleiben alle Daten im Browser. Mit Konto speichern wir Trainings-, Ernährungs-,
> Körper- und Einstellungsdaten, deine eigenen Übungen und deine Fortschrittsfotos verschlüsselt auf unserem eigenen
> Server (Betreiber und Hoster: siehe Impressum), damit sie auf allen deinen Geräten gleich sind. Wir geben sie an niemanden weiter und werten sie
> nicht aus. Für die Anmeldung setzen wir ein notwendiges Cookie; es gibt kein Tracking. Unter Profil kannst du
> alles exportieren und dein Konto samt aller Daten sofort löschen.
>
> **Anmeldung.** Bei Google bzw. Apple erfahren wir deine E-Mail-Adresse und deinen Namen (bei Apple ggf. eine
> weitergeleitete Adresse). Beim E-Mail-Code verschicken wir den Code über unser Postfach. Bei der Anmeldung mit
> E-Mail und Passwort speichern wir deine Adresse und das Passwort nur als nicht umkehrbaren Hash (scrypt) – dein
> Passwort selbst kennt niemand, auch wir nicht. Codes zum Zurücksetzen schicken wir über unser Postfach.
>
> **KI (Coach, Essensfoto, Nährwerttabelle, Ziele).** Nur wenn du eine KI-Funktion nutzt, senden wir deinen Text
> bzw. dein Foto und die dafür nötigen Angaben an Anthropic PBC (USA) zur Verarbeitung (Claude-API). Laut Anthropic
> werden API-Daten standardmäßig nicht zum Training genutzt. **STRIVON speichert und protokolliert weder die an die KI
> geschickten Fotos noch die Inhalte deiner KI-Anfragen und Antworten**; wir zählen nur Anzahl der Anfragen und verbrauchte Token, um Limits und Kosten
> einzuhalten. Die KI gibt Schätzungen und Tipps, keine medizinischen Diagnosen.
>
> **Push.** Wenn du die tägliche Coach-Nachricht einschaltest, speichern wir dein Browser-Abo, die gewählte Uhrzeit
> und Zeitzone. Zugestellt wird über den Push-Dienst deines Browsers (z. B. Apple, Google, Mozilla); der Inhalt
> ist Ende-zu-Ende verschlüsselt.
>
> **Community.** Was du in der Community teilst, sehen andere angemeldete Nutzer. Du kannst es jederzeit löschen;
> gemeldete Beiträge können Moderatoren entfernen.
>
> **Health-Import.** Mit deinem persönlichen Import-Schlüssel schickt ein iOS-Kurzbefehl Tageswerte direkt an
> unseren Server. Du kannst den Schlüssel jederzeit widerrufen.
>
> **Produktsuche.** Für unbekannte Barcodes fragt unser Server Open Food Facts nach dem Produkt (nur die
> Barcode-Nummer, ohne Daten über dich).

### Health-Import per iOS-Kurzbefehl (Apple Health, Garmin)

Eine Web-App kann Apple Health nicht lesen. Der ehrliche Weg: Ein **Kurzbefehl** auf dem iPhone liest die Werte und
schickt sie an den Server. Garmin Connect schreibt (in der Garmin-App: Einstellungen › Apple Health) in Apple
Health, damit kommen Garmin-Werte mit.

1. In STRIVON (angemeldet) den **persönlichen Import-Schlüssel** erzeugen (`stv_…`, wird nur einmal angezeigt;
   „Widerrufen“ macht ihn sofort ungültig).
2. App **Kurzbefehle** → Automation → „+“ → **Tageszeit** (z. B. 21:30, täglich) → „Sofort ausführen“.
3. Aktionen hinzufügen:
   - „Health-Samples suchen“: Schritte, Datum heute, **Summe** (bzw. „Statistik“) → Variable *Schritte*.
     Ebenso Ruhepuls (letzter), Herzfrequenzvariabilität (Durchschnitt), Gewicht (letzter), Körperfettanteil
     (letzter), Schlafanalyse „Geschlafen“ seit gestern 18 Uhr (Summe der Dauer, in Stunden).
   - Optional „Workouts suchen“ (heute) → für jedes: Art, Startdatum, Dauer, Distanz.
   - „Inhalte von URL abrufen“: URL `https://<Domain>/konto/health`, Methode **POST**, Header
     `Authorization` = `Bearer stv_…`, Hauptteil **JSON** mit den Feldern unten (als **Zahl**, nicht als Text).
4. Einmal von Hand ausführen; die Antwort zeigt, was übernommen wurde.

JSON (alle Felder optional, mindestens eines nötig):

```
{"datum": "2026-12-20", "schritte": 9234, "schlaf_h": 7.4, "ruhepuls": 54, "hrv": 61,
 "gewicht": 78.4, "koerperfett": 18.2, "muskelmasse": 35.1,
 "trainings": [{"art": "Laufen", "start": "2026-12-20T07:10:00+01:00", "dauer_min": 42,
                "distanz_km": 8.1, "puls": 148, "kcal": 540}]}
```

Auch erlaubt: `schlaf_min`, englische Namen (`steps`, `resting_hr`, `weight`, `body_fat` …), Listen (Schritte und
Schlaf werden summiert, HRV gemittelt, sonst der letzte Wert), Dezimalkomma und Einheiten im Text („78,4 kg“),
Körperfett als Anteil (0,182). Datum: letzte 60 Tage. Werte, die man in STRIVON von Hand geändert hat, werden nicht
überschrieben; Trainings mit gleichem Start (±2 Min.) nicht doppelt angelegt. Grenze: 60 Sendungen pro Stunde.

### Produktsuche (Barcode) – Open Food Facts

`GET /konto/produkt/{GTIN}` sucht Produkte, die nicht in den eigenen Lebensmitteln stehen, bei
[Open Food Facts](https://world.openfoodfacts.org). Der Server fragt nur mit der Barcode-Nummer
(User-Agent `STRIVON/1.0 (self-hosted)`, ohne Nutzerdaten), prüft die Prüfziffer, speichert Treffer 24 Stunden
zwischen und liefert Nährwerte je 100 g bzw. 100 ml; fehlende Werte bleiben leer (`null`), nie 0. Ohne
Anmeldung 30 Abfragen/Stunde je IP, angemeldet 120.

**Namensnennung (Pflicht):** Daten von Open Food Facts – Datenbank unter Open Database License (ODbL 1.0),
Inhalte unter Creative Commons BY-SA; Link auf die Produktseite
`https://world.openfoodfacts.org/product/<GTIN>`. Die App zeigt das beim Produkt an. Werte sind von Nutzern
eingetragen und können fehlen oder falsch sein.

### API (Kurzfassung)

Alle Antworten JSON, Fehler als `{"code": "…", "message": "…"}`. Ändernde Anfragen: `X-Strivon: 1` + `Origin`.

| Endpunkt | Zweck |
|---|---|
| `GET /konto/status` | `{verfuegbar, providers{google,apple,email,passwort}, passwort_reset, ki, push{vapid_public_key}, community, health_import, user}` – `passwort` ist immer `true`, `passwort_reset` nur mit Postfach |
| `POST /konto/registrieren` `{email, passwort, name?}` | Konto mit Passwort anlegen + Sitzung → `{ok}` (`email` 400, `passwort_schwach` 400, `email_vergeben` 409, `rate_limited` 429) |
| `POST /konto/passwort/anmelden` `{email, passwort}` | Anmelden + Sitzung → `{ok}` (`falsche_daten` **400**, nicht 401; `zu_viele_versuche` 429) |
| `POST /konto/passwort/aendern` `{alt?, neu}` | angemeldet; `alt` nötig, wenn schon ein Passwort gesetzt ist (`altes_passwort` 400, `passwort_schwach`, `keine_email`, `zu_viele_versuche`); beendet andere Sitzungen |
| `POST /konto/passwort/vergessen` `{email}` · `POST /konto/passwort/zuruecksetzen` `{email, code, neu}` | nur mit Postfach, sonst `unavailable` 503; `vergessen` antwortet immer `{ok}`; Zurücksetzen wie E-Mail-Code (`falscher_code` + `rest`, `zu_viele_versuche`, `abgelaufen`, `passwort_schwach`), beendet alle Sitzungen, setzt eine neue |
| `GET /konto/anmelden/{google\|apple}` | Weiterleitung zum Anbieter; zurück auf `/#konto=angemeldet` oder `/#konto=fehler-<code>` |
| `POST /konto/email/start` `{email}` · `POST /konto/email/pruefen` `{email, code}` | E-Mail-Code (`rate_limited`, `falscher_code` + `rest`, `zu_viele_versuche`, `abgelaufen`) |
| `POST /konto/abmelden` `{ueberall}` · `GET /konto/export` · `DELETE /konto` `{bestaetigt: true}` | Konto |
| `GET /konto/daten?seit=N` | Änderungen seit Stand N `{changes[{coll,id,data\|null}], seq, mehr}` |
| `GET/PUT/DELETE /konto/daten/{coll}[/{id}]` | Dokumente der Sammlungen aus `store.js`; neuere `updated_at` gewinnt (`behalten: neu\|server`) |
| `GET/PUT/DELETE /konto/gemeinsam/{coll}[/{uid}]` | Community (nur eigene Dokumente; Moderatoren dürfen Beiträge entfernen) |
| `POST /konto/ki` `{messages, bilder[], websuche, json, max_tokens}` → `{text}` · `GET /konto/ki` | KI (`unavailable` 503, `rate_limited` 429 mit `grund: tageslimit\|monatsbudget\|anbieter`, `refused`, `image_rejected`) |
| `GET/POST/DELETE /konto/push` · `POST /konto/push/test` | Push-Abo mit `uhrzeit` (HH:MM), `zeitzone`, `aktiv` |
| `GET/POST/DELETE /konto/health/token` · `POST /konto/health` | Health-Import |
| `GET /konto/produkt/{gtin}` | Produktsuche (siehe oben) |
| `GET /konto/gesund` | Gesundheitscheck des Containers |

Häufige Codes: 401 `session_expired`, 403 `csrf`/`permission_denied`, 413 `zu_gross`/`speicher_voll`
(Standard 200 MB je Nutzer), 503 `unavailable`/`nicht_eingerichtet`.

Tests: `services/strivon-api/README.md` (pytest mit eigener Test-Datenbank, Anbieter und Anthropic gemockt).

## Technik

- Caddy: `{$MI_DOMAIN}` importiert `seite_{$MI_SEITE:finanz}` – `seite_finanz` (bisherige Snippets `sicherheit`
  + `app`) oder `seite_strivon` (HSTS + `strivon_seite`).
- Caddy: Snippets `strivon_dateien` (Dateien, CSP, Cache) und `strivon_seite` (Domain, robots), Block für
  `STRIVON_DOMAIN` (Standard `strivon.localhost` mit internem Zertifikat = keine Domain) und `/strivon/` im
  `:80`-Block für die Vorschau.
- `docker-compose.yml`: Caddy bekommt `../apps/strivon` nur lesend unter `/srv/strivon` und den Ordner
  `infra/caddy` (statt der Einzeldatei), damit eine neue Caddyfile nach `git pull` sichtbar ist;
  `update-server.sh` lädt Caddy danach neu.
- Caching: alles `no-cache` mit ETag (Updates sofort sichtbar), Schriften ein Jahr; `sw.js`, Startseite und
  Manifest ausdrücklich `no-cache`, Manifest als `application/manifest+json`.
- Web-App: `sw.js` erzeugt `tools/build-web.sh` aus `web/sw.js`. Er speichert nur die App-Dateien (keine
  Nutzerdaten), Version = Prüfsumme aller Dateien; `legal.json` immer zuerst vom Server. Alle Pfade relativ, daher
  gleich unter `/` und `/strivon/`. Registriert wird er nur in der Web-Version (`<meta name="strivon:build">`), nie
  in der Claude-Fassung.
- Konten-Dienst: `services/strivon-api` (FastAPI, Python 3.13, ein Prozess mit Planer-Thread für Push und
  Aufräumen), Container `strivon-api` im Netz `data` + `edge`; `strivon-db-init` legt beim Start Rolle und Schema
  an (`infra/strivon/strivon-db-init.sh`, idempotent). Caddy hängt nicht von ihm ab.
