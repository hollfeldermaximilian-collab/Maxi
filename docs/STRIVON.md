# STRIVON auf dem Server

STRIVON ist eine kostenlose Fitness-App (Training, Ernährung, Ausdauer, Gesundheit). Sie läuft auf demselben
Server wie malinpaulainvestieren, ist aber davon getrennt:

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
| ohne eigene Domain | `http://<Server-IP>/strivon/` (Vorschau, nur HTTP, nicht für Suchmaschinen) |
| mit Domain | `https://<STRIVON_DOMAIN>/` (`www.` und `http://` leiten dorthin um) |

## Einstellen (auf dem Server, als root)

```
malinpaulainvestieren update                         # bringt STRIVON auf den Server (einmalig bzw. bei jeder neuen Version)
malinpaulainvestieren strivon                        # Stand: Vorschau, Domain, DNS, Impressum, Sichtbarkeit
malinpaulainvestieren strivon domain strivon-app.de  # eigene Domain (danach DNS: A-Einträge @ und www → Server-IP)
malinpaulainvestieren strivon impressum              # Impressum eintragen (Name, Anschrift, E-Mail …)
malinpaulainvestieren strivon sichtbar ja            # Suchmaschinen erlauben (erst nach dem Impressum möglich)
```

Jede Änderung prüft Caddy vorher (`caddy validate`); startet der Webserver danach nicht, nimmt der Befehl sie
zurück. Die Domain der Finanzseite (`MI_DOMAIN`) kann nicht für STRIVON gesetzt werden – das würde beide Seiten
stören. Die Werte stehen in `/opt/sharevane/.env` (`STRIVON_*`, siehe `.env.production.example`).

## Impressum und Datenschutz

Betreiberangaben werden **nie erfunden**. Caddy füllt `apps/strivon/legal.json` als Vorlage aus den
Einstellungen `STRIVON_LEGAL_*`; die App zeigt sie unter Profil › Hilfe › Rechtliches. Fehlen sie, steht dort
ein deutlicher Hinweis. Die Datenschutzhinweise der Web-Fassung beschreiben, was tatsächlich passiert
(Zugriffsprotokolle von Caddy, keine Cookies, kein Tracking, Daten nur im Browser). Vor dem öffentlichen Start
rechtlich prüfen lassen.

## Technik

- Caddy: Snippets `strivon_dateien` (Dateien, CSP, Cache) und `strivon_seite` (Domain, robots), Block für
  `STRIVON_DOMAIN` (Standard `strivon.localhost` mit internem Zertifikat = keine Domain) und `/strivon/` im
  `:80`-Block für die Vorschau.
- `docker-compose.yml`: Caddy bekommt `../apps/strivon` nur lesend unter `/srv/strivon` und den Ordner
  `infra/caddy` (statt der Einzeldatei), damit eine neue Caddyfile nach `git pull` sichtbar ist;
  `update-server.sh` lädt Caddy danach neu.
- Caching: alles `no-cache` mit ETag (Updates sofort sichtbar), Schriften ein Jahr.
