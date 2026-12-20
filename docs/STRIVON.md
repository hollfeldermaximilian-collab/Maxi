# STRIVON auf dem Server

STRIVON ist eine kostenlose Fitness-App (Training, Ernährung, Ausdauer, Gesundheit). Sie läuft auf demselben
Server wie malinpaulainvestieren und kann die Hauptdomain (`MI_DOMAIN`, malinpaulainvestieren.com) übernehmen.
Technisch bleibt sie davon getrennt:

- **Nur statische Dateien** unter `apps/strivon/`. Caddy liefert sie direkt aus; kein eigener Container, keine
  Datenbank, kein Zugriff auf API, Worker oder Daten der Finanzseite.
- **Daten bleiben auf dem Gerät.** Training, Ernährung und Einstellungen speichert die App im Browser
  (localStorage). Der Server speichert davon nichts.
- **Keine Dritten.** Schriften, three.js und ZXing kommen vom eigenen Server; strenge CSP (`script-src 'self'`).
- **Ohne Backend gibt es noch nicht:** Konten/Sync über Geräte, Google-/Apple-Anmeldung, KI-Coach und
  Essensfoto-Analyse, WhatsApp-Coach, Push. Die App zeigt das ehrlich an.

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
von STRIVON (gleiche Adresse); STRIVON übernimmt dabei sofort und beendet ein altes Push-Abo – STRIVON verschickt
keine Push-Nachrichten. Wird die Hauptdomain wieder auf die Finanzseite gestellt, tauscht der Browser den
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
ein deutlicher Hinweis. Die Datenschutzhinweise der Web-Fassung beschreiben, was tatsächlich passiert
(Zugriffsprotokolle von Caddy, keine Cookies, kein Tracking, Daten nur im Browser). Vor dem öffentlichen Start
rechtlich prüfen lassen.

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
