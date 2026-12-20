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
der STRIVON-Domain zum Start. Der Push-Service-Worker der Finanzseite (`/sw.js`) verschwindet von selbst: Browser
entfernen ihn, sobald die Datei 404 liefert; er hat keine Seiten-Caches.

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
- Caching: alles `no-cache` mit ETag (Updates sofort sichtbar), Schriften ein Jahr.
