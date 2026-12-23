# STRIVON auf dem Server

STRIVON ist eine kostenlose Fitness-App (Training, Ernährung, Ausdauer, Gesundheit, Freunde) – ohne Käufe, ohne
Abo. Testkonten melden sich mit einem Zugangscode an (siehe „Testzugänge per Code“). Sie läuft auf demselben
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

**Finanzseite an der Wurzel, STRIVON unter `/strivon/` (Standard `MI_SEITE=finanz`):** Die Hauptdomain zeigt die
Finanzseite. Caddy leitet dort `/konto/*` an `strivon-api` und liefert unter `https://<Domain>/strivon/` die volle
Web-App (mit Anmeldung; auf Android über „Zum Startbildschirm hinzufügen“ installierbar, eigener Service Worker mit
Bereich `/strivon/`). Dort liegen auch die Datenschutzerklärung (`/strivon/datenschutz.html`, Datenschutz-URL für
App Store Connect) und `/strivon/legal.json` (Betreiberangaben). `/strivon` ohne Schrägstrich leitet auf `/strivon/`
um. Mit `MI_SEITE=strivon` gilt `/strivon/` ebenso. Umschalten von STRIVON zurück:
`malinpaulainvestieren strivon hauptdomain --aus`.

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
malinpaulainvestieren update                         # bringt STRIVON auf den Server und schaltet automatische Updates ein
malinpaulainvestieren autoupdate status              # automatische Updates: an/aus, letzte Prüfung, letztes Update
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

## Automatische Updates

Nach dem ersten `malinpaulainvestieren update` mit dieser Version kommt jede neue Version von GitHub (`main`) von selbst
auf den Server – ohne weiteren Befehl. Ein systemd-Timer (`malinpaulainvestieren-autoupdate.timer`) schaut alle
10 Minuten nach (`scripts/autoupdate.sh`):

- **Nur Web-App, Doku oder iOS-Projekt geändert** (`apps/strivon/`, `apps/strivon-ios/`, `docs/`, `tests/`,
  `.github/`, `*.md`): Code holen genügt. Caddy liefert `apps/strivon` direkt aus dem Ordner aus (Bind-Mount),
  kein Neustart, die Finanzseite bleibt unberührt.
- **Sonst:** komplettes Update wie von Hand (`update-server.sh`: Bauen, Migrieren, Neustart, Gesundheitsprüfung).
  Eine Sicherung davor gibt es immer bei Datenbank-Änderungen (`migrations/`, STRIVON-`db.py`, Compose-Datei),
  sonst höchstens einmal am Tag – so verdrängen häufige Updates die aufbewahrten Sicherungen (`BACKUP_KEEP`) nicht.
  Die tägliche Sicherung um 02:30 läuft unverändert.
- **Sicher:** nur Vorspulen (`git merge --ff-only`); bei lokalen Änderungen, einem anderen Zweig, einem festen Stand
  nach `update --rollback` oder ohne Verbindung zu GitHub passiert nichts. Eine Sperre (`.update/update.lock`)
  verhindert, dass zwei Updates gleichzeitig laufen – ein `malinpaulainvestieren update` von Hand wartet, bis ein
  laufendes automatisches fertig ist (und umgekehrt).
- **Fehler:** Schlägt ein Update fehl und die Seite antwortet weiter (z. B. Bauen fehlgeschlagen), laufen die alten
  Dienste weiter; derselbe Stand wird höchstens dreimal versucht (mit 30 Minuten Abstand). Antwortet die Seite nicht
  mehr, setzt die Automatik auf den vorherigen Stand zurück (`update --rollback`) und wartet auf den nächsten Stand
  auf GitHub. Datenbank-Migrationen werden dabei nicht zurückgenommen (siehe `update --rollback`).

```
malinpaulainvestieren autoupdate status   # an/aus, nächste und letzte Prüfung, letztes Update, Fehler
malinpaulainvestieren autoupdate aus      # ausschalten – bleibt aus, auch nach „malinpaulainvestieren update“
malinpaulainvestieren autoupdate an       # wieder einschalten
malinpaulainvestieren autoupdate jetzt    # sofort nachschauen statt auf den Timer zu warten
journalctl -u malinpaulainvestieren-autoupdate -n 100 --no-pager   # Protokoll
```

**Geöffnete Apps und Browserfenster** holen sich die neue Version ebenfalls selbst (`js/pwa.js`): Der Browser lädt
die neue `sw.js` im Hintergrund (beim Öffnen, alle 15 Minuten, beim Zurückkehren in die App). Übernommen wird sie
ohne Knopfdruck in einem ruhigen Moment – App im Hintergrund, beim Wechsel der Ansicht, gleich nach dem Öffnen
(solange noch nichts angetippt wurde) oder nach einigen Minuten ohne Bedienung. Nie während eines Trainings, bei
offenem Fenster/Dialog, Kamera, Diktat, Timer, Anmeldung oder angefangener Eingabe; gespeicherte Daten werden vorher
weggeschrieben. Danach erscheint kurz „STRIVON ist auf dem neuesten Stand.“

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
- **Updates:** Neue Versionen übernimmt die App von selbst in einem ruhigen Moment (siehe
  [Automatische Updates](#automatische-updates)); nie während eines laufenden Trainings oder mitten in einer Eingabe.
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
malinpaulainvestieren strivon gifs                 # optional: GIF-Suche im Chat (GIPHY-API-Schlüssel), --aus = abschalten
malinpaulainvestieren strivon push an|aus|neu      # tägliche Coach-Nachricht (neu = neue Schlüssel, alle Abos neu)
malinpaulainvestieren strivon moderation a@b.de    # wer Community-Beiträge entfernen darf (Komma-getrennt)
malinpaulainvestieren strivon admin a@b.de         # Admin-Panel für dieses (bestehende) Konto freischalten
malinpaulainvestieren strivon admin --aus a@b.de   # wieder entfernen; ohne Adresse: Liste zeigen
malinpaulainvestieren strivon testmail a@b.de      # prüft das Postfach für die Anmeldecodes
malinpaulainvestieren strivon kurzbefehl LINK      # fertiger Apple-Health-Kurzbefehl (iCloud-Link) für alle
malinpaulainvestieren strivon verbindung strava    # App zum Verbinden: strava|polar|whoop|oura|fitbit|withings
malinpaulainvestieren strivon verbindung strava --aus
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
> **Freunde-Chats und Einmal-Fotos.** Chatten geht nur mit Freunden (beide haben sich hinzugefügt) und nie mit
> jemandem, den einer von beiden blockiert hat. Nachrichten liegen verschlüsselt auf unserem Server; eigene kannst du
> jederzeit löschen, mit deinem Konto löschen wir alle. Ein Einmal-Foto kann jeder Empfänger genau einmal ansehen; sobald alle es gesehen
> haben – spätestens nach 7 Tagen – löschen wir das Bild endgültig, übrig bleibt nur der Vermerk „angesehen“. Die App
> bietet kein Speichern an und blendet das Bild bei Bildschirmaufnahmen aus. Ganz verhindern lassen sich Screenshots
> nicht (im Browser gar nicht); erkennt die App einen, erfährt es der Absender. Meldest du eine Nachricht, bekommt nur
> der Betreiber eine verschlüsselte Kopie (bei Fotos das Bild, das du gesehen hast); nach der Prüfung löschen wir die
> Kopie. Push-Mitteilungen nennen nur den Absender, nie den Inhalt.
>
> **Sprachnachrichten, Fotos im Chat, GIFs, Pläne.** Sprachnachrichten werden nur aufgenommen, solange du die
> Aufnahme startest, und nach 30 Tagen gelöscht. Fotos „im Chat behalten“ bleiben (verschlüsselt), bis du sie
> löschst; alle im Chat können sie speichern. Geteilte Pläne enthalten nur Übungen, Sätze und Zeiten. Ist die
> GIF-Suche eingeschaltet, schickt unser Server den Suchbegriff ohne deine IP-Adresse und ohne Kontobezug an GIPHY
> (USA) und lädt die GIFs selbst – GIPHY erfährt nicht, wer sucht oder ansieht.
>
> **Profilbild.** Ein Profilbild, das du aus deinen Fotos wählst, sehen nur angemeldete Nutzer; du kannst es jederzeit
> entfernen.
>
> **Testzugang per Code.** Mit einem Zugangscode legen wir ein Testkonto ohne E-Mail-Adresse an; gespeichert ist nur
> eine Prüfsumme des Codes.
>
> **Health-Import (Apple Health).** Nur wenn du es einrichtest und iOS den Zugriff erlaubst: Mit deinem persönlichen
> Import-Schlüssel schickt ein iOS-Kurzbefehl die freigegebenen Tageswerte und Trainings direkt an unseren Server; sie
> liegen verschlüsselt in deinem Konto. Wir geben sie an niemanden weiter. Du kannst den Schlüssel jederzeit widerrufen
> (in STRIVON „Verbindung trennen“) und den Health-Zugriff in iOS (Einstellungen › Health › Datenzugriff) entziehen.
>
> **Verbundene Apps (Strava, Polar, WHOOP, Oura, Fitbit, Withings).** Nur wenn du eine App verbindest und dort
> zustimmst: Wir lesen die freigegebenen Trainings und Tageswerte (z. B. Schlaf, Ruhepuls, HRV, Schritte, Gewicht) und
> speichern sie verschlüsselt in deinem Konto; die Zugangsschlüssel (Tokens) der App liegen ebenfalls nur
> verschlüsselt bei uns. Wir schreiben nichts zurück und geben nichts weiter. Du kannst jede Verbindung jederzeit
> trennen (auf Wunsch mitsamt den importierten Daten); dabei beenden wir den Zugriff, wo der Anbieter das erlaubt.
>
> **Produktsuche.** Für unbekannte Barcodes fragt unser Server Open Food Facts nach dem Produkt (nur die
> Barcode-Nummer, ohne Daten über dich).

### Health-Import per iOS-Kurzbefehl (Apple Health, Apple Watch, Garmin)

Eine Web-App kann Apple Health nicht direkt lesen (HealthKit gibt es nur in nativen Apps, dafür bräuchte es einen Mac
mit Xcode und den App Store). Der ehrliche Weg: Ein **Kurzbefehl** auf dem iPhone liest die Werte und schickt sie an
den Server. Beim ersten Ausführen fragt iOS selbst „Zugriff auf Health erlauben?“ – mit einem Schalter je Datentyp;
das ist die Bestätigung. Danach läuft eine tägliche Automation ohne Rückfrage. Apple-Watch-Trainings stehen in Health
und kommen mit; Garmin Connect schreibt (Garmin-App: Einstellungen › Apple Health) ebenfalls in Health.

**In der App:** Gesundheit bzw. Profil › **„Mit Apple Health verbinden“** (`#applehealth`) führt in fünf Schritten
durch Einwilligung, Schlüssel, Kurzbefehl, ersten Test (die App wartet sichtbar auf die erste Übertragung und zeigt,
welche Werte ankamen oder was fehlte) und die tägliche Automation. `GET /konto/health/status` liefert dafür Schlüssel,
letzte Übertragung, übertragene Felder und den letzten Fehler; der Stand liegt zusätzlich als meta-Dokument
`health_import` verschlüsselt im Konto (synchronisiert, im Export enthalten, mit dem Konto gelöscht).

**Fertiger Kurzbefehl für alle (empfohlen):** Einmal nach der Anleitung in der App bauen, in der Text-Aktion
„Schlüssel“ eine **Importfrage** einrichten (so fragt iOS beim Laden jede Person nach ihrem eigenen Schlüssel; dein
Schlüssel wird nicht mitgeteilt), dann teilen › „iCloud-Link kopieren“ und eintragen:

```
malinpaulainvestieren strivon kurzbefehl https://www.icloud.com/shortcuts/…    # --aus = entfernen
```

Die App zeigt dann statt der Bauanleitung einen Knopf „Kurzbefehl laden“ (Feld `health_kurzbefehl_url` in
`/konto/status`; Variable `STRIVON_HEALTH_SHORTCUT_URL`, nur echte iCloud-Kurzbefehl-Links).

Von Hand (so steht es auch im Assistenten):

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

Auch erlaubt: `schlaf_min`, `schlaf_sek`, `schlaf` (Dauer in beliebiger Form: „7 Std., 12 Min.“, „7:12“, Sekunden-,
Minuten- oder Stundenlisten – an der Summe erkannt), `aktive_energie` (kcal, summiert), `vo2max`, `gehstrecke_km`
(summiert), englische Namen (`steps`, `resting_hr`, `weight`, `body_fat`, `active_kcal`, `distance_km` …), Listen –
auch als Text mit einer Zeile je Wert, wie Kurzbefehle sie in Textfelder schreiben (Schritte, Schlaf, Energie und
Strecke werden summiert, HRV gemittelt, sonst der letzte Wert), Dezimalkomma und Einheiten im Text („78,4 kg“),
Körperfett als Anteil (0,182). Trainings: `start` und `ende` (ISO 8601 oder „20.12.2026, 07:10“ bzw. „20. Dez. 2026
um 07:10“) oder `dauer` mit Einheit („1 Std., 5 Min.“). Datum: letzte 60 Tage. Werte, die man in STRIVON von Hand geändert hat, werden nicht
überschrieben; Trainings mit gleichem Start (±2 Min.) nicht doppelt angelegt. Grenze: 60 Sendungen pro Stunde.

### Startseite: Apple Health heute (iPhone-App)

Mit verbundenem Apple Health zeigt die Startseite Schritte (Ring zum Tagesziel, Standard 10.000, antippen zum Ändern),
aktive Kilokalorien, Schlaf der letzten Nacht und den **STRIVON-Schlafindex** (0–100) – eine eigene, einfache Schätzung,
kein medizinischer Wert: Dauer 50 % (8 Std. = voll), Tief- und REM-Anteil 25 % (40 % = voll; nur wenn Phasen mindestens
die Hälfte der Nacht abdecken), Regelmäßigkeit der Einschlafzeit 25 % (Streuung über bis zu 7 Nächte, mind. 3).
Fehlende Teile fallen weg, fehlende Werte zeigen „–“ (`core/nativehealth.js`: `todayHealth`, `sleepIndex`). Gelesen
wird beim Öffnen der Startseite und bei Rückkehr in die App, nur auf dem iPhone; ohne Freigabe steht dort eine kleine
Karte „Apple Health verbinden“. Im Web gibt es die Karte nicht. Das Plugin liefert dafür je Nacht zusätzlich
`schlaf_kern_min`, `schlaf_tief_min`, `schlaf_rem_min`, `schlaf_wach_min` (aus der Quelle mit den meisten
Phasen-Minuten) sowie `schlaf_beginn_min`/`schlaf_ende_min` (Minuten relativ zur Mitternacht des Aufwachtags).

### Verbundene Apps (Strava, Polar, WHOOP, Oura, Fitbit, Withings; Garmin, Suunto, COROS über Apple Health)

Jede Person verbindet in der App (Profil › Verbundene Apps, `#verbindungen`) ihr eigenes Konto beim Anbieter und
bestätigt dort, was STRIVON lesen darf. STRIVON liest nur, schreibt nie zurück. Vorher registriert der Betreiber
STRIVON **einmal je Anbieter** (offene Entwicklerprogramme, kostenlos) und trägt Client-ID und Secret ein:
`malinpaulainvestieren strivon verbindung <app>` erklärt die Schritte und zeigt die Rückruf-Adresse
`https://<Domain>/konto/verbindungen/<app>/rueckruf` (bei Strava nur die Domain als „Authorization Callback Domain“).

| App | Wo registrieren | Was ankommt | Hinweise |
|---|---|---|---|
| Strava | strava.com/settings/api | Trainings (Art, Start, Dauer, Strecke, Höhenmeter, Puls) | Neue Apps erlauben erst 1 Person (dich); mehr Personen bei Strava beantragen. **Garmin, Suunto, Coros, Wahoo, Zwift** laden automatisch zu Strava hoch – so kommen auch sie an. Strava-Daten werden nur der jeweiligen Person gezeigt und nicht für KI genutzt (Strava-API-Bedingungen). |
| Polar | admin.polaraccesslink.com | Trainings, Schlaf, HRV (Nightly Recharge) | Polar liefert Trainings der letzten 30 Tage; die Person wird beim Verbinden bei AccessLink registriert und beim Trennen abgemeldet. |
| WHOOP | developer-dashboard.whoop.com | Trainings, Schlaf, Ruhepuls, HRV | API v2; Scopes `offline read:profile read:workout read:sleep read:recovery`. |
| Oura | cloud.ouraring.com/oauth/applications | Trainings, Schlaf, niedrigster Puls im Schlaf (als Ruhepuls), HRV, Schritte | Ohne Oura-Mitgliedschaft liefert die API je nach Ring weniger Daten. |
| Fitbit | dev.fitbit.com/apps/new (Typ „Server“) | Trainings, Schlaf, Ruhepuls, HRV, Schritte, Gewicht, Körperfett | PKCE; Google stellt Fitbit schrittweise auf die Google-Health-API um – fällt die alte Schnittstelle weg, zeigt die App den Fehler statt Daten. |
| Withings | developer.withings.com/dashboard | Gewicht, Körperfett, Muskelmasse, Schlaf, Puls im Schlaf, Schritte, Trainings | Withings kennt keinen Widerruf ohne Signatur: Beim Trennen löscht STRIVON die Tokens; den Zugriff entfernt man zusätzlich in der Withings-App (Partner-Apps). |

**In der iPhone-App** (ohne Webseite): „Verbinden“ legt mit der Sitzung der App einen Vorgang an
(`POST /konto/verbindungen/<app>/nativ` → Anbieter-Adresse), die App öffnet den Anbieter in
`ASWebAuthenticationSession`, der Anbieter kommt über die normale Rückruf-Adresse zurück, und der Server leitet nach
`strivon://verbindung?app=…&state=…&code=…` weiter (Vorgänge der App tragen `state` mit `n.`; der Rückruf löst nichts
ein). Die App löst den Code mit **derselben** Sitzung ein (`POST …/<app>/nativ/abschliessen`) – nur die Person, die
den Vorgang begonnen hat, kann so eine Verbindung anlegen; einmalig, 10 Minuten gültig, Tokens nur auf dem Server.

**Apple Health als Sammelstelle (iPhone-App):** Garmin Connect, Polar Flow, Oura, WHOOP, Withings, Suunto, COROS und
Strava schreiben auf Wunsch nach Apple Health; STRIVON liest Apple Health direkt (HealthKit). Ist für eine Marke keine
direkte Verbindung eingerichtet, zeigt „Verbinden“ zwei Schritte: (1) in der Hersteller-App Apple Health einschalten
(Menüpfad je Marke in `app/js/brands.js`), (2) STRIVON den Zugriff auf Apple Health erlauben. Danach steht dort „über
Apple Health verbunden“ bzw. „Daten von Garmin erhalten“, sobald HealthKit die Marke als Quelle meldet
(`HKSourceQuery`, Feld `quellen` von `healthLesen`). **Garmin** gibt seine Schnittstelle nur Partnern mit Freigabe –
in der App deshalb immer über Apple Health, im Web über Strava. **Fitbit** schreibt nicht nach Apple Health: nur direkt,
sonst „bald verfügbar“. Nicht eingerichtete Anbieter zeigen in App und Web nur „bald verfügbar“ – nie Befehle.

Logos: Strava, Garmin und Fitbit aus Simple Icons (CC0); für Polar, WHOOP, Oura, Withings, Suunto und COROS gibt es keine
frei nutzbare Datei – dort steht der Name als Schriftzug, bis offizielle Logodateien (mit Erlaubnis) in `brands.js`
eingetragen sind. **Health Connect** (Android) braucht eine native Android-App und ist nicht dabei.

Ablauf und Sicherheit: OAuth2-Code-Flow mit einmaligem `state` (10 Minuten, nur für dieselbe angemeldete Person im
selben Browser – ein untergeschobener Rückweg wird abgelehnt), Fitbit zusätzlich PKCE (S256). Tokens liegen nur
verschlüsselt in der Tabelle `connections` (AES-256-GCM, an Person und App gebunden), werden bei Ablauf bzw. 401
erneuert und sofort gespeichert; nimmt man den Zugriff beim Anbieter zurück, zeigt die App „getrennt – neu
verbinden“. Abgerufen wird beim Verbinden (letzte 90 Tage), beim Öffnen der App (höchstens stündlich), auf Knopfdruck
und alle 6 Stunden im Hintergrund (`STRIVON_PLANER`), jeweils mit 3 Tagen Überlappung. Trainings landen in
`activities` mit der Kennung `<app>_<id>` und Quelle (z. B. „Strava“) – nie doppelt, ein Training mit gleichem Start
(±2 Min.) aus einer anderen Quelle wird übersprungen, von Hand gelöschte kommen nicht wieder. Tageswerte landen je
Datum in `metrics` (Feld `imports.<app>` merkt sich, was importiert wurde); von Hand eingetragene Werte werden nie
überschrieben. Trennen beendet den Zugriff beim Anbieter (wo möglich) und löscht die Tokens; die importierten Daten
bleiben, außer man wählt „auch importierte Daten löschen“. Konto löschen entfernt auch alle Verbindungen.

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

### Testzugänge per Code

STRIVON hat keine Käufe und kein Abo – alles ist für alle frei. Für Testerinnen und Tester (z. B. TestFlight, App-Prüfung
bei Apple) gibt es **Zugangscodes**: App › Anmelden › „Mit Testcode anmelden“. Ein Code meldet immer **dasselbe
Testkonto** an (Name „Testkonto“, ohne E-Mail), auf beliebig vielen Geräten; das erste Anmelden legt es an.

- Gespeichert ist nur `sha256(normalisierter Code)`, nie der Klartext (Großbuchstaben, nur A–Z/0–9:
  `strv-7kqp 2wxe` = `STRV-7KQP-2WXE`; `7KQP2WXE` ohne `STRV` geht auch). Neue Codes: `STRV-XXXX-XXXX` aus 31 Zeichen
  ohne Verwechsler (≈ 40 Bit).
- Start-Codes: `services/strivon-api/strivon_api/seed_codes.json` (nur Hashes) wird bei jedem Start ergänzt, nie
  zurückgesetzt. Frühere Premium-Codes gelten weiter – jetzt als Zugangscodes.
- Schutz gegen Raten: nach 5 Fehlversuchen je IP in 15 Min. bzw. 100 insgesamt `rate_limited` 429; höchstens 30
  Versuche je IP und Stunde. Falsch → 401 `code_ungueltig`, gesperrt/abgelaufen → 403 `code_gesperrt`.
- **Erratbare Codes** (reine Vornamen aus der Beta, Notiz „Name-Code“) markiert `code liste` mit „⚠ ERRATBAR“ und
  `strivon konten` warnt. Sie gelten **nur einmal**: Ist das Konto angelegt (Name „Jonas“ bei JONAS), lehnt der Code
  jede weitere Anmeldung ab (403 `code_benutzt`); wer schon angemeldet ist, bleibt es. `code zuruecksetzen` gibt einen
  Code wieder frei und löscht das reine Testkonto dazu (Konten mit E-Mail oder anderer Anmeldung werden nur gelöst).
  Zufalls-Codes (`STRV-…`, z. B. für die App-Prüfung) melden weiter immer dasselbe Konto an.

```bash
malinpaulainvestieren strivon code neu 5 TestFlight   # 5 neue Codes (Notiz optional) – nur jetzt sichtbar, notieren
malinpaulainvestieren strivon code liste              # Kennung, Zustand, Konto, zuletzt, angelegt, Notiz, erratbar
malinpaulainvestieren strivon code sperren STRV-AB12  # Code sperren, Testkonto sofort abmelden
malinpaulainvestieren strivon code zuruecksetzen JONAS  # Namens-Code wieder frei (Testkonto dazu wird gelöscht)
```

Für die App-Prüfung bei Apple einen eigenen Code anlegen und in App Store Connect › App-Prüfung › Anmeldedaten
eintragen (nie ins Repo). Frühere Freischaltungen (Codes, Stripe, Apple) bleiben in der Datenbank und erscheinen im
Export unter `fruehere_freischaltungen`; sie schalten nichts mehr frei.

### Freunde-Chats, Einmal-Fotos, Profilbilder

Gehören zur Community (`STRIVON_COMMUNITY=aus` schaltet sie mit ab, dann 503). Freundschaft und Blockieren kommen aus
den Community-Daten (`social`): Einzelchats und neue Gruppenmitglieder nur mit gegenseitigen Freunden; Blockierte
(egal in welche Richtung) sehen einander in Gruppen nicht, Einzelchats mit ihnen verschwinden aus der Liste.

- Texte (bis 2000 Zeichen), Gruppennamen und Fotos liegen AES-256-GCM-verschlüsselt (an Chat bzw. Nachricht
  gebunden). Gruppen bis 20 Personen. Grenzen: 60 Nachrichten in 10 Min., 30 Fotos bzw. 30 neue Chats je Stunde.
- **Einmal-Foto:** JPEG oder WebP bis 1,5 MB (Dateikopf geprüft), Anzeigedauer 3/5/10 s oder bis zum Schließen.
  `…/oeffnen` liefert das Bild genau einmal je Empfänger (`no-store`), danach 410 `foto_weg`; der Absender bekommt es
  nie (403). Haben alle es gesehen oder ist es 7 Tage alt, löscht der Server die Bilddaten (auch stündlich im
  Planer); übrig bleiben Prüfsumme und Status. Bildschirmfotos meldet die App (`…/screenshot`), der Chat zeigt es.
- **Melden:** `POST /konto/freunde/melden` legt eine verschlüsselte Kopie für die Moderation ab; bei Fotos schickt die App
  das gesehene Bild mit, der Server nimmt es nur, wenn seine sha256 zur gespeicherten passt (sonst 400
  `bild_passt_nicht`). Ist eine Meldung bearbeitet (`loeschen` oder `erledigt`), wird die Kopie gelöscht, nur der
  Grund bleibt. Prüfen:

```bash
malinpaulainvestieren strivon chat meldungen          # offene Meldungen (alle: chat meldungen alle)
malinpaulainvestieren strivon chat meldung 3 bild > /root/meldung-3.jpg   # gemeldetes Foto ansehen, danach löschen
malinpaulainvestieren strivon chat meldung 3 loeschen # Nachricht löschen und Meldung schließen (erledigt = nur schließen)
```

- **Profilbild:** JPEG/WebP bis 300 KB (die App verkleinert vorher), nur für angemeldete Nutzer abrufbar.
- **Konto löschen** löscht Einzelchats, verlässt Gruppen, entfernt eigene Nachrichten, Fotos, Profilbild und
  Meldungen über die Person; der Export enthält Chats, eigene Texte, die Zahl gesendeter Einmal-Fotos und den
  Zeitpunkt des Profilbilds.
- Push nennt nur den Absender („Neue Nachricht von …“, „… hat dir ein Einmal-Foto geschickt“), nie den Inhalt.

**Chat-Medien** (`chat_medien.py`, Migration 15) – gleiche Regeln wie Texte (nur Mitglieder, Blockierte sehen nichts,
neue Gruppenmitglieder erst ab Beitritt), alles verschlüsselt:

- **Sprachnachrichten:** bis 2 Minuten und 1,5 MB, AAC/MP4 (iPhone, Safari, Chrome) oder WebM/Ogg-Opus (Firefox),
  Dateikopf geprüft. Nach 30 Tagen löscht der Server die Audiodaten (die Nachricht bleibt als „abgelaufen“). Im Web
  braucht das Mikrofon `Permissions-Policy: microphone=(self)` (Caddy, Block `strivon_dateien`).
- **Foto „im Chat behalten“:** JPEG/WebP bis 1,5 MB mit Bildunterschrift (bis 300 Zeichen, Wortfilter; kommt im
  Header `X-Bildtext`, nicht in der Adresse). Beliebig oft ansehbar und speicherbar, bis die Absenderin/der
  Absender es löscht. Melden wie bei Einmal-Fotos (sha256-Abgleich); `chat meldung ID bild` zeigt auch gemeldete
  Sprachnachrichten (dann Audio).
- **Sticker:** nur die eigenen, selbst gezeichneten STRIVON-Sticker (feste Liste, keine Fremddateien).
- **Trainingsplan/Training teilen:** bereinigte Kopie (Übungen, Sätze, Zeiten – ohne Verlauf, Gewichte, Angaben zur
  Person), höchstens 48 KB, Texte durch den Wortfilter. Empfänger übernehmen einen Plan als neue Planversion (die alte
  bleibt) oder ein Training als eigenes Workout.
- **GIFs (optional):** nur mit `STRIVON_GIPHY_KEY` (`strivon gifs`). Suche (`POST`, Begriff nicht in Protokollen) und
  GIF-Dateien laufen über den Server – GIPHY sieht weder IP-Adresse noch Konto der Nutzer. Jugendschutz „g“,
  anstößige Suchbegriffe liefern nichts, nur Dateien von `*.giphy.com`, höchstens 4 MB, kleiner Zwischenspeicher
  (8 MB). Ohne Schlüssel ist die GIF-Suche in der App ausgeblendet.
- Export: eigene Sticker, GIF-Kennungen, Pläne, Bildunterschriften und die Zahl gesendeter Sprachnachrichten.

### Admin-Panel (Kennzahlen für den Betreiber)

- **Einrichten:** Zuerst in der App oder Web-App ein Konto mit der gewünschten Adresse anlegen, dann
  `malinpaulainvestieren strivon admin du@beispiel.de` (prüft, dass es das Konto gibt, trägt die Adresse in
  `STRIVON_ADMIN_EMAILS` ein und startet den Konten-Dienst neu). Entfernen: `strivon admin --aus du@beispiel.de`.
- **Ansehen:** In der Web-App (am Mac im Browser) mit diesem Konto anmelden › Profil › Admin, oder die Adresse mit
  `#admin` am Ende öffnen. `/konto/status` liefert für Admins `user.admin = true`.
- **Daten:** `GET /konto/admin/uebersicht` (nur Admins, sonst 401/403, `Cache-Control: no-store`): Konten gesamt und neu
  (heute/7/30 Tage), aktiv (jetzt = letzte 15 Minuten, heute, 7/30 Tage), Anmeldewege, Verlauf der letzten 30 Tage
  (neue und aktive Konten je Tag), Funktionen (Health-Import, Push-Geräte, verbundene Apps, Beiträge im Freunde-Feed,
  offene Chat-Meldungen, Sperren) und die 20 neuesten Konten mit gekürzter Adresse (`m***@beispiel.de`). Keine Inhalte,
  keine Trainings-, Ernährungs- oder Gesundheitsdaten.
- **Aktivität:** Je Konto wird die letzte Nutzung gespeichert (höchstens alle 10 Minuten, Spalte `last_active_at`), je
  Tag nur die Anzahl aktiver Konten (Tabelle `aktiv_tage`, Tagesgrenze Europe/Berlin). Gezählt wird ab dem Update mit
  Migration 11; frühere Tage zeigen keinen Wert. Zeitpunkte gelten als „zuletzt aktiv“, nicht als Protokoll.

### Moderation: Regeln, Wortfilter, Konten sperren (App-Store-Richtlinie 1.2)

- **Community-Regeln:** Mit Konto ist man automatisch in der Community (Profil: nur Anzeigename, Benutzername,
  Profilbild). Der Zustimmung zu den Regeln (keine Beleidigungen/Belästigung, kein Hass, keine Gewalt, keine
  Nacktheit/sexuellen Inhalte, nichts Illegales, Fotos anderer nur mit Einverständnis; Null Toleranz) dient der Satz
  auf dem Anmelde-/Registrieren-Bildschirm; ältere Konten sehen beim ersten Öffnen von „Freunde“ einmal das Fenster
  „Community-Regeln“ mit „Verstanden“ (`meta/social.regeln` = `REGELN_STAND`). Verlassen: Profil › Konto. Nachlesen: App › Hilfe ›
  Community-Regeln (`#help-regeln`), auch unter Rechtliches und in der Datenschutzerklärung verlinkt.
- **Wortfilter** (`strivon_api/wortfilter.py`): kleine deutsch/englische Liste eindeutig anstößiger Begriffe, nur ganze
  Wörter bzw. Wortfolgen (kein „Scunthorpe“-Problem), nach Vereinheitlichung (Umlaute, 0/1/3/4/5/@/$, gedehnte
  Buchstaben). Geprüft werden Chat-Texte, Gruppennamen und neue Texte in `profiles`, `posts`, `comments`,
  `sharedplans`, `challenges` (nur Textfelder, nur was neu dazukommt) → 422 `inhalt_unzulaessig`, die App zeigt die
  Meldung. Der Filter ersetzt Melden/Blockieren und Moderation nicht.
- **Ablauf binnen 24 Stunden** (so steht es in den Regeln – bitte täglich prüfen):
  1. `malinpaulainvestieren strivon chat meldungen` (Chats, mit Konto-ID der gemeldeten Person) und in der App
     Freunde › Moderation (Beiträge; sichtbar für `strivon moderation`-Adressen).
  2. Inhalt entfernen: `chat meldung ID loeschen` bzw. „Beitrag entfernen“ im Moderations-Reiter.
  3. Bei schwerem oder wiederholtem Verstoß das Konto sperren:

```bash
malinpaulainvestieren strivon konto sperren KONTO-ID "Beleidigungen im Chat"   # oder statt der ID die E-Mail-Adresse
malinpaulainvestieren strivon konto gesperrt                                   # Liste (Kennung, seit, Grund)
malinpaulainvestieren strivon konto entsperren S1A2B3C4                        # Kennung oder E-Mail-Adresse
```

  `konto sperren` löscht das Konto mit allen Daten (wie „Konto löschen“ in der App, laufende Sitzungen enden) und
  merkt sich in der Tabelle `sperren` nur HMAC-Prüfsummen der E-Mail-Adressen und Anmelde-Kennungen (Google, Apple,
  E-Mail-Code, Testcode) mit Grund und Datum. Registrieren, E-Mail-Code, Google und Apple (Web und App) damit → 403
  `konto_gesperrt` (beim Rückweg von Google/Apple `#konto=fehler-konto-gesperrt` bzw. `strivon://…?fehler=konto-gesperrt`).
  Testcodes des Kontos werden mitgesperrt (bleiben auch nach `entsperren` gesperrt). Die Prüfsummen hängen an
  `STRIVON_DATA_SECRET` – wie die übrigen Daten.

### iOS-App: Server-Einstellungen

Die iPhone-App (Capacitor, siehe `docs/IOS.md`) spricht dieselbe API wie die Web-App. Der Server unterscheidet sie
am `Origin` `capacitor://localhost` (bzw. `ionic://localhost`) oder am Kopf `X-Strivon-Client: ios…`.

**Einrichten (als root):** `malinpaulainvestieren strivon ios` fragt Bundle-ID, Team ID, APNs Key ID und den
APNs-Schlüssel (Pfad zur `.p8`-Datei auf dem Server oder `e` = Inhalt einfügen, ohne Anzeige); danach startet der
Konten-Dienst neu und zeigt den Stand (`strivon ios stand`).
`strivon ios --aus` entfernt den APNs-Schlüssel.
`strivon apns test <E-Mail>` schickt eine Test-Mitteilung an alle iPhones dieses Kontos.

**APNs-Schlüssel anlegen – Schritt für Schritt** (einmalig; ohne ihn kommen Nachrichten und Freundschaftsanfragen
nicht aufs iPhone, die lokalen Erinnerungen der App gehen trotzdem):

1. developer.apple.com › Account › **Certificates, IDs & Profiles** › **Keys** › **+**.
2. Einen Namen eintragen (z. B. „STRIVON Push“), **Apple Push Notifications service (APNs)** ankreuzen
   (Umgebung „Sandbox & Production“), **Continue** › **Register**.
3. **Download** – die `.p8`-Datei gibt es nur dieses eine Mal; sicher aufbewahren (nie ins Repo, nie in einen Chat).
4. Die **Key ID** (10 Zeichen) steht auf derselben Seite, die **Team ID** unter Account › **Membership details**.
5. Auf dem Server als root: `malinpaulainvestieren strivon ios` – Bundle-ID (`de.strivon.app`), Team ID, Key ID
   eingeben, bei der Frage nach der `.p8` `e` tippen, die geöffnete `.p8` (Texteditor) komplett kopieren und
   einfügen. Die Sandbox-Frage mit `nein` beantworten (TestFlight und App Store laufen über Produktion).
6. Prüfen: `malinpaulainvestieren strivon ios stand`, dann in der App Profil › Mitteilungen › „Test-Mitteilung
   senden“ oder `malinpaulainvestieren strivon apns test <deine E-Mail>`.

Die TestFlight-/App-Store-Builds bekommen `aps-environment = production` automatisch: Der Export in
`.github/workflows/ios.yml` signiert mit dem Distributionsprofil (`app-store-connect`), Xcode setzt den Wert dabei
aus dem Profil (in `App.entitlements` steht für Builds aus Xcode `development`).

**Mitteilungen in der App** (Profil › Mitteilungen, Karte „Mitteilungen aktivieren?“ auf Start): Ein Tipp holt die
Erlaubnis von iOS bzw. des Browsers, meldet das Gerät beim Server an und plant die lokalen Erinnerungen. Gezeigt
wird ehrlich: an · in iOS verboten (Knopf öffnet die iPhone-Einstellungen) · Server noch nicht bereit. Einstellungen
liegen synchronisiert in `meta/mitteilungen` (keine eigene Tabelle):

| Kategorie | Standard | Woher |
|---|---|---|
| Nachrichten (`chat`) | an | Server (APNs/Web-Push); stummgeschaltete Chats nie |
| Freundschaftsanfragen (`freunde`) | an | Server, sobald jemand in `shared/social.friends` dazukommt (Anfrage bzw. „angenommen“); nicht bei Blockade, je Paar höchstens einmal am Tag |
| Gruppen (`gruppen`) | an | Server, wenn dich jemand zu einer Gruppe hinzufügt |
| Training (`training`) | an | iPhone lokal bzw. Server für Browser: 0/15/30/60 min vor der Uhrzeit im Plan |
| Essen eintragen (`essen`) | an | lokal bzw. Server: abends (Standard 19:30), wenn heute nichts eingetragen ist |
| Wasser (`wasser`) | aus | lokal bzw. Server: zu gewählten Uhrzeiten, bis das Trinkziel erreicht ist |
| Nahrungsergänzung (`supps`) | an | wie bisher (Uhrzeiten je Eintrag) |
| Wochenfazit (`wochenfazit`) | an | lokal bzw. Server: sonntags (Standard 18:00), öffnet `#wochenfazit` |

„Nachrichtentext zeigen“ (`vorschau`) ist aus: Dann nennt eine Mitteilung nur, von wem etwas kam. Ruhezeit
(Standard 22–7 Uhr): keine Erinnerungen, Nachrichten und Anfragen kommen ohne Ton (APNs `interruption-level:
passive`, Web-Push `silent`). Tippen öffnet den Chat (`#chat/<id>`) bzw. Freunde (`#community/friends`); die Zahl am
App-Symbol ist die Zahl ungelesener Nachrichten. Training, Essen, Wasser und Wochenfazit schickt der Server nur an
Browser – das iPhone plant sie lokal (`core/erinnerungen.js`, höchstens 64 geplante Mitteilungen, Nahrungsergänzung
zuerst), damit nichts doppelt kommt.

| Variable (`.env`) | Bedeutung |
|---|---|
| `STRIVON_GIPHY_KEY` | Optional: GIPHY-API-Schlüssel für die GIF-Suche im Chat (`strivon gifs`; nur in `.env`, nie im Repo). Leer = GIF-Suche aus |
| `STRIVON_IOS_BUNDLE_ID` | Bundle-ID der App (Standard `de.strivon.app`) – APNs-Topic, `aud` bei „Mit Apple anmelden“ in der App |
| `STRIVON_APNS_KEY_ID`, `STRIVON_APNS_TEAM_ID` | APNs-Key (developer.apple.com › Keys, „Apple Push Notifications service“); Team ID fällt auf `STRIVON_APPLE_TEAM_ID` zurück |
| `STRIVON_APNS_KEY_P8` | Inhalt der `.p8`-Datei, base64 (macht `strivon ios`; nur in `.env`, nie im Repo) |
| `STRIVON_APNS_KEY_HOST_FILE` | Alternative: Pfad der `.p8` auf dem Server; wird nur lesend als `/run/strivon/apns.p8` eingebunden (`STRIVON_APNS_KEY_FILE`). Für den Dienst lesbar machen: `chown 10002 DATEI && chmod 0400 DATEI` |
| `STRIVON_APNS_SANDBOX` | `an` = alle Geräte über die APNs-Sandbox (nur für Builds direkt aus Xcode). Sonst meldet die App selbst, ob ihr Gerät Sandbox ist (`sandbox` beim Registrieren); TestFlight und App Store = Produktion |

Auch ohne Variablen (Kurzformen `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_KEY_FILE`, `APNS_SANDBOX` werden
ebenfalls gelesen) läuft alles andere; `/konto/status` meldet ehrlich `push.apns: false`.

**Sitzung in der App:** Statt des Cookies schickt die App `Authorization: Bearer <sitzung>` (Health-Schlüssel
`stv_…` zählen nicht als Sitzung). Jede Anmeldung aus der App (Passwort, Registrieren, E-Mail-Code, Testcode,
Einmal-Code, Apple) liefert `"sitzung"` im JSON statt eines Cookies; `POST /konto/abmelden` löscht auch eine Bearer-Sitzung.
CSRF: `X-Strivon: 1` bleibt Pflicht; der Origin der App ist erlaubt, reine Bearer-Anfragen ohne Cookie brauchen
keinen CSRF-Schutz. CORS gibt es nur für die App-Origins (Preflight `OPTIONS` wird vor der Host-Prüfung
beantwortet; Methoden GET/POST/PUT/PATCH/DELETE, Köpfe `authorization, content-type, x-strivon, x-strivon-client`,
sichtbar `Content-Disposition, X-Dauer`, ohne Credentials, `Vary: Origin`, `Cross-Origin-Resource-Policy: cross-origin`).

**Google-Anmeldung in der App:** Die App öffnet `GET /konto/anmelden/google?nativ=1` im System-Browser
(ASWebAuthenticationSession). Nach dem Rückruf leitet der Server auf `strivon://anmeldung?code=<Einmal-Code>`
(60 s gültig, einmal benutzbar, nur als Hash gespeichert) bzw. `strivon://anmeldung?fehler=<code>`; die App tauscht
den Code mit `POST /konto/anmelden/nativ {code}` gegen `{ok, sitzung, user}`. Bei Google ist nichts zusätzlich
einzutragen (die Rückruf-Adresse bleibt die der Web-Anmeldung). **Mit Apple anmelden** in der App läuft nativ:
`POST /konto/anmelden/apple/nativ {identity_token, nonce, name?}` – geprüft werden Apples Schlüssel (JWKS), `iss`,
`aud` = Bundle-ID, Ablauf und `nonce` = sha256-hex des gesendeten Nonce; dafür muss die App ID „Sign in with Apple“
haben, die Web-Einrichtung (`strivon anmeldung apple`) ist dafür nicht nötig.

**Push an die App (APNs):** HTTP/2 an `api.push.apple.com` (bzw. `api.sandbox.push.apple.com`), Anmeldung per
ES256-JWT (50 min zwischengespeichert), Topic = Bundle-ID. Coach-Nachricht, Chat- und Freunde-Mitteilungen gehen an
Web-Push **und** iPhones, Erinnerungen nur an Web-Push (das iPhone plant sie lokal). Meldet Apple 410/`BadDeviceToken`/`Unregistered`, wird das
Gerät entfernt. Geräte stehen in `push_subs` (`endpoint = apns:<token>`, `art = 'apns'`).

### API (Kurzfassung)

Alle Antworten JSON, Fehler als `{"code": "…", "message": "…"}`. Ändernde Anfragen: `X-Strivon: 1` + `Origin`.

| Endpunkt | Zweck |
|---|---|
| `GET /konto/status` | `{verfuegbar, providers{google,apple,email,passwort,code}, passwort_reset, ki, push{vapid_public_key, apns}, ios{bundle_id, apple_anmeldung}, community, chat, health_import, verbindungen[], user}` – `passwort` ist immer `true`, `passwort_reset` nur mit Postfach, `code` mit mindestens einem aktiven Zugangscode |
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
| `POST /konto/freunde/suche` `{q}` | Freunde per Name finden (ab 2 Zeichen, 150 Suchen/10 Min., `@` wird ignoriert): Benutzername, Anzeigename (Mitglieder) bzw. Vorname (andere Konten), auch Teilwort, gleich klingend (Benny/Benni, Meyer/Maier) und mit Tippfehlern; Rang genau > Anfang > Laut/Tippfehler; nur `auffindbar`, Befreundete mit `status: "freund"`, ohne Blockierte, keine E-Mail |
| `GET /konto/freunde/vorschlaege` | „Vielleicht kennst du“: Freunde von Freunden (`gemeinsam`, Namen nur, wenn auch meine Freunde), gemeinsame Gruppenchats und Challenges, sonst neue Mitglieder; nur auffindbare, nicht befreundete, nicht blockierte |
| `POST /konto/freunde/profil` `{aktion: auto\|beitreten\|verlassen}` | Automatisches Community-Profil (Anzeigename = Vorname bzw. Benutzername, `handle` = Benutzername; idempotent). Nach `verlassen` legt `auto` nichts mehr an (Markierung im nicht abrufbaren Bereich `verlassen`), erst `beitreten` |
| `POST /konto/benutzername/pruefen` `{name}` | Beim Tippen: `{name, gueltig, frei, eigener, fehler, vorschlag}` (z. B. `jonas2`; 120/10 Min.) |
| `POST /konto/freunde/spitzname/pruefen` `{name}` | Spitzname prüfen (höchstens 30 Zeichen, Wortfilter). Gespeichert wird er nur privat in `meta/spitznamen` der App, nie geteilt |
| `GET /konto/freunde/anfragen` · `POST /konto/freunde/auffindbar` `{an}` | Offene Anfragen an mich (auch vor dem Beitritt) · in der Suche auffindbar (Standard an) |
| `POST /konto/benutzername` `{name}` | Eigenen Benutzernamen ändern (eindeutig, 3–20 Zeichen a–z 0–9 . _, `@` wird ignoriert; 400 mit Grund, 409 `benutzername_vergeben` mit freiem Vorschlag, höchstens 10× am Tag); das Community-Profil zieht mit – der `handle` im Profil ist immer der Benutzername (beim Speichern und beim Start angeglichen). Jedes Konto bekommt automatisch einen (Namens-Code JONAS → `jonas`, sonst Vorname, Doppelte `max2`; ältere Konten beim Start) |
| `POST /konto/ki` `{messages, bilder[], websuche, json, max_tokens}` → `{text}` · `GET /konto/ki` | KI (`unavailable` 503, `rate_limited` 429 mit `grund: tageslimit\|monatsbudget\|anbieter`, `refused`, `image_rejected`) |
| `GET/POST/DELETE /konto/push` · `POST /konto/push/test` | Push-Abo mit `uhrzeit` (HH:MM), `zeitzone`, `aktiv` |
| `GET/POST/DELETE /konto/health/token` · `POST /konto/health` | Health-Import (Health-Schlüssel oder normale Sitzung; optional `{tage: [{datum, …}]}` bis 14 Tage, `quelle: "ios-app"`) |
| `GET /konto/produkt/{gtin}` | Produktsuche (siehe oben) |
| `GET /konto/verbindungen` | je App `{id, name, eingerichtet, verbunden, seit, letzter_abruf, fehler, ergebnis, liefert[]}` |
| `GET /konto/verbindungen/{app}/verbinden` · `GET …/{app}/rueckruf` | Web: Weiterleitung zum Anbieter; zurück auf `/#verbindungen/ok-<app>` oder `/#verbindungen/fehler-<code>-<app>` (`abgebrochen`, `anbieter`, `sitzung`, `abgelaufen`, `nicht-eingerichtet`, `anmelden`, `zu-oft`). App-Vorgänge (`state` mit `n.`): Rückruf → `strivon://verbindung?app=…&state=…&code=…` bzw. `?app=…&fehler=…` |
| `POST /konto/verbindungen/{app}/nativ` · `POST …/{app}/nativ/abschliessen` `{state, code}` | iPhone-App: Vorgang anlegen → `{url}`; mit derselben Sitzung einlösen → `{ok}`. Fehler `nicht-eingerichtet` 409, `abgelaufen` 400, `sitzung` 403, `anbieter` 502, `zu-oft` 429 |
| `POST /konto/verbindungen/{app}/abrufen` · `POST /konto/verbindungen/abrufen[?auto=1]` | jetzt abrufen → `{neu, doppelt, bekannt, tage}`; Fehler 502 `getrennt`/`limit`/`netz`/`anbieter` |
| `DELETE /konto/verbindungen/{app}[?loeschen=1]` | trennen → `{beim_anbieter_beendet, geloescht}` |
| `POST /konto/code/anmelden` `{code}` | Testkonto per Zugangscode → `{ok, user, neu}` + Sitzung (App: `sitzung`); `code_ungueltig` **401**, `code_gesperrt` 403, `rate_limited` 429 |
| `GET/POST /konto/freunde/chats` `{mitglieder[], name?}` · `PATCH /konto/freunde/chats/{id}` `{name}` | Chats (1 Mitglied ohne Name = Einzelchat, sonst Gruppe; `nicht_befreundet`/`blockiert` 403, `mitglieder` 400) |
| `POST /konto/freunde/chats/{id}/verlassen` · `…/gelesen` `{bis}` · `GET …/nachrichten?vor=&n=` · `POST …/nachrichten` `{text}` · `DELETE /konto/freunde/nachrichten/{id}` | Nachrichten (nur eigene löschen) |
| `POST /konto/freunde/chats/{id}/fotos?dauer=3\|5\|10\|0` (Bild als Body) · `POST /konto/freunde/fotos/{id}/oeffnen` · `…/screenshot` | Einmal-Fotos (`bildformat` 415, `zu_gross` 413, `keine_empfaenger` 409, `eigenes_foto` 403, `foto_weg` 410, `nicht_geoeffnet` 409) |
| `POST /konto/freunde/melden` `{nachricht_id, grund, bild_base64?}` | Melden (`nicht_meldbar`, `bild_passt_nicht` 400) |
| (Chat-Texte, Gruppennamen, Texte in `/konto/gemeinsam/…`) | Wortfilter: 422 `inhalt_unzulaessig`; gesperrte Konten bei jeder Anmeldung 403 `konto_gesperrt` |
| `PUT/DELETE /konto/freunde/profilbild` (Bild als Body) · `GET /konto/freunde/profilbild/{uid}` | Profilbild (`kein_bild` 404) |
| `GET /konto/anmelden/{google\|apple}?nativ=1` · `POST /konto/anmelden/nativ` `{code}` | App: Anmeldung im System-Browser → `strivon://anmeldung?code=…\|fehler=…`; Code (60 s, einmal) → `{ok, sitzung, user}` (`code_ungueltig` 400) |
| `POST /konto/anmelden/apple/nativ` `{identity_token, nonce, name?}` | App: Mit Apple anmelden → `{ok, sitzung, user, neu}` |
| `POST /konto/push` `{apns_token, sandbox, uhrzeit, zeitzone, aktiv, coach}` · `DELETE /konto/push` `{apns_token}` · `GET /konto/push?apns_token=` | iPhone registrieren (`apns_aus` 503 ohne APNs-Schlüssel) |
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
