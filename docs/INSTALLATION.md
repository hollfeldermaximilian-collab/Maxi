# malinpaulainvestieren auf einem eigenen Server installieren

Diese Anleitung ist für alle, die malinpaulainvestieren öffentlich unter einer eigenen Domain betreiben wollen,
ohne Server-Profi zu sein. Den Großteil erledigt **ein einziger Befehl**. Was du selbst tun musst,
steht unten in **Fett**.

Beispielwerte in dieser Anleitung: Domain `malinpaulainvestieren.com`, Server-IP `45.142.112.74`.
Ersetze sie durch deine eigenen.

---

## 1. Was du brauchst

| Was | Empfehlung |
|---|---|
| Server (VPS) | mindestens **4 GB RAM**, 2 Kerne, 40 GB SSD |
| Betriebssystem | **Ubuntu 24.04** oder **22.04 LTS** oder **Debian 12** (andere Systeme lehnt das Skript ab) |
| Domain | z. B. bei Nexthosting; du musst ihre DNS-Einträge ändern können |
| E-Mail-Adresse | für Let's Encrypt. Dorthin gehen nur Hinweise, falls ein HTTPS-Zertifikat abläuft |
| Optional | Zugangsdaten eines E-Mail-Postfachs (SMTP) für Registrierung und „Passwort vergessen“ |
| Optional | API-Schlüssel eines Kursdaten-Anbieters (für Live-Kurse; ohne ihn zeigt die Seite keine Live-Kurse an) |

## 2. Server bestellen (Nexthosting)

1. Im Nexthosting-Kundenbereich einen **VPS** mit Ubuntu 24.04 oder 22.04 bestellen.
2. Nach der Einrichtung bekommst du die **IP-Adresse** und das **root-Passwort**, meist per E-Mail
   oder im Kundenbereich.
3. Das root-Passwort gibst du nirgends weiter, auch nicht in einem Chat. Wer es kennt, hat vollen
   Zugriff auf den Server.

## 3. Mit dem Server verbinden

- **Mac:** Programm „Terminal“ öffnen (Spotlight: `Terminal`).
- **Windows 10/11:** „PowerShell“ öffnen.
- **Ohne eigenes Programm:** die Web-Konsole (VNC/Konsole) im Nexthosting-Kundenbereich.

Dann eingeben und Enter drücken:

```bash
ssh root@45.142.112.74
```

Beim ersten Mal fragt das Programm, ob du dem Server vertraust. Antworte mit `yes`. Danach das
root-Passwort eingeben. Beim Tippen erscheint **nichts**, das ist normal. Verbunden bist du, wenn
die Zeile mit `root@…:~#` beginnt.

## 4. Installieren – ein Befehl

```bash
curl -fsSL https://raw.githubusercontent.com/hollfeldermaximilian-collab/maxi/main/scripts/install-server.sh | bash
```

Das Skript fragt Folgendes ab. Steht ein Wert in eckigen Klammern, reicht Enter, um ihn zu übernehmen.

| Frage | Was eintragen |
|---|---|
| Domain der Seite | Enter für `malinpaulainvestieren.com`; `www.` leitet automatisch dorthin um |
| E-Mail für das HTTPS-Zertifikat | deine E-Mail-Adresse |
| E-Mail-Versand jetzt einrichten? | `n`, falls du keine SMTP-Daten hast. Das geht später auch noch |
| Benutzername für dein Admin-Konto | z. B. `admin` oder dein Name |
| Passwort (zweimal) | mindestens 12 Zeichen, drei Zeichenarten (klein, groß, Ziffer, Sonderzeichen). Beim Tippen ist nichts zu sehen |

Danach läuft alles von selbst weiter. Beim ersten Mal dauert es **10–20 Minuten**, vor allem das
Bauen der Web-App. Das Skript erledigt dabei:

- Systemaktualisierung und Docker (vorhandenes Docker wird erkannt und weiterverwendet)
- Firewall: offen sind nur SSH, 80 (HTTP) und 443 (HTTPS)
- Schutz vor Passwort-Raten bei SSH (fail2ban)
- automatische Sicherheitsupdates
- 2 GB Auslagerungsspeicher
- Code nach `/opt/sharevane`
- Konfigurationsdatei `/opt/sharevane/.env`. Die Geheimnisse darin erzeugt das Skript selbst, und
  nur root kann die Datei lesen.
- Datenbank, Admin-Konto, Start aller Dienste
- tägliche verschlüsselte Sicherung

Am Ende zeigt das Skript eine Zusammenfassung mit den nächsten Schritten.

> Bricht das Skript ab (z. B. weil die Internetverbindung kurz weg war), einfach **denselben Befehl
> noch einmal** ausführen. Bereits Erledigtes überspringt es, vorhandene Geheimnisse bleiben erhalten.

## 5. Domain auf den Server zeigen lassen (DNS)

**Das musst du selbst tun.** Lege im Nexthosting-Kundenbereich unter *Domains → DNS* für deine
Domain diese Einträge an oder ändere sie:

| Typ | Name | Wert |
|---|---|---|
| A | `@` (die Domain selbst) | `45.142.112.74` |
| A | `www` | `45.142.112.74` |
| AAAA | `@` und `www` | nur falls dein Server eine IPv6-Adresse hat: diese Adresse |

Alte A- oder AAAA-Einträge, die auf etwas anderes zeigen (z. B. Webspace oder Parkseite), **löschen**.

Die Änderung braucht meist wenige Minuten, selten bis zu 24 Stunden. Sobald sie wirkt, holt der
Webserver (Caddy) das HTTPS-Zertifikat **von selbst**. Du musst nichts neu starten.
Wenn es nach mehr als einer Stunde immer noch nicht klappt: `malinpaulainvestieren restart caddy`.

**Vorher schon ansehen:** Unter `http://45.142.112.74/` ist die Seite sofort erreichbar, aber nur
zum Lesen. Anmelden und Ändern geht absichtlich nur über HTTPS mit der Domain, damit Passwörter
nie unverschlüsselt übertragen werden.

## 6. Erste Anmeldung

1. `https://malinpaulainvestieren.com` öffnen und mit dem Admin-Konto anmelden.
2. **Zwei-Faktor-Anmeldung einrichten** (Pflicht für das Admin-Konto): Den QR-Code mit einer
   Authenticator-App scannen (z. B. Aegis, Google Authenticator, 2FAS) und die
   Wiederherstellungscodes sicher aufbewahren.
3. **Impressum** unter *Einstellungen › Persönliches* eintragen. Eine öffentliche Seite in
   Deutschland braucht ein Impressum, und malinpaulainvestieren erfindet keine Angaben.
4. **Kursanbieter-Schlüssel** unter *Einstellungen › Datenquellen & Schlüssel* eintragen. Der
   Schlüssel bleibt verschlüsselt auf dem Server und wird nie an Browser ausgeliefert.
   Kurse öffentlich anzeigen darfst du nur mit einem Tarif, der das erlaubt (meist „Business“).
5. **Geheimnisse sichern:** Auf dem Server ausführen:

   ```bash
   grep -E '^(SECRET_KEY|BACKUP_PASSPHRASE)=' /opt/sharevane/.env
   ```

   Die beiden Zeilen in einem Passwortmanager speichern. Ohne `BACKUP_PASSPHRASE` lassen sich
   Sicherungen nicht entschlüsseln. Ohne `SECRET_KEY` gehen gespeicherte Schlüssel und
   2FA-Einrichtungen verloren.

### E-Mail-Versand nachträglich einrichten

```bash
nano /opt/sharevane/.env      # SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM ausfüllen
sharevane up -d               # übernimmt die Änderung
```

In `nano` speicherst du mit Strg+O und Enter und beendest mit Strg+X.

## 7. Bedienung im Alltag

Nach der Installation gibt es auf dem Server den Kurzbefehl `sharevane`:

| Befehl | Wirkung |
|---|---|
| `malinpaulainvestieren status` | Zustand aller Dienste und ob die Seite antwortet |
| `malinpaulainvestieren logs` | laufende Protokolle aller Dienste (Strg+C beendet) |
| `malinpaulainvestieren logs caddy` | Protokoll des Webservers, z. B. zum HTTPS-Zertifikat |
| `malinpaulainvestieren restart api` | einen Dienst neu starten |
| `malinpaulainvestieren update` | neue Version einspielen |
| `malinpaulainvestieren backup jetzt` | Sicherung sofort erstellen |

## 8. Updates

```bash
malinpaulainvestieren update
```

Das Update läuft so ab:

1. Sicherung der Datenbank
2. neuer Code von GitHub
3. neue Einstellungen mit Standardwerten ergänzen (deine Werte und Geheimnisse bleiben unverändert)
4. bauen
5. Datenbank anpassen
6. neu starten
7. prüfen

Deine Daten bleiben dabei erhalten.

**Wenn nach einem Update etwas nicht geht:**

```bash
malinpaulainvestieren update --rollback
```

Damit kommt der vorherige Code-Stand zurück. Hat das Update die Datenbank umgebaut und die alte
Version startet nicht mehr, spielst du die Sicherung von vor dem Update ein (siehe unten).

## 9. Sicherungen und Wiederherstellung

- **Automatisch:** jeden Tag um 02:30 Uhr. Die Sicherung ist verschlüsselt (AES-256) und
  komprimiert. 14 Stück werden aufgehoben. Einmal pro Woche läuft automatisch eine
  Probe-Wiederherstellung in eine Wegwerf-Datenbank.
- Uhrzeit und Anzahl stellst du in `.env` ein (`BACKUP_TIME`, `BACKUP_KEEP`).

| Befehl | Wirkung |
|---|---|
| `malinpaulainvestieren backup liste` | vorhandene Sicherungen anzeigen |
| `malinpaulainvestieren backup jetzt` | sofort sichern |
| `malinpaulainvestieren backup test` | Probe-Wiederherstellung (die echten Daten bleiben unberührt) |
| `malinpaulainvestieren backup kopieren /root/sicherungen` | Sicherungen in einen Ordner auf dem Server kopieren |
| `malinpaulainvestieren backup wiederherstellen latest` | **Datenbank durch die neueste Sicherung ersetzen** (fragt vorher nach) |

**Kopie außer Haus (wichtig, nicht automatisiert):** Die Sicherungen liegen auf demselben Server.
Fällt der Server komplett aus, sind sie mit weg. Hol dir deshalb regelmäßig eine Kopie auf deinen
eigenen Rechner. Auf dem Server:

```bash
malinpaulainvestieren backup kopieren /root/sicherungen
```

Danach auf deinem Rechner, im Terminal bzw. in der PowerShell, *nicht* auf dem Server:

```bash
scp -r root@45.142.112.74:/root/sicherungen .
```

**Auf einem neuen Server wiederherstellen:**

1. Dort malinpaulainvestieren wie oben installieren.
2. In `/opt/sharevane/.env` die alten Werte von `SECRET_KEY` und `BACKUP_PASSPHRASE` eintragen.
3. `sharevane up -d` ausführen.
4. Die Sicherungsdatei in den Sicherungsdienst kopieren:
   `docker cp mi-….dump.enc $(malinpaulainvestieren ps -q backup):/backups/`
   Die `.sha256`-Datei mit kopieren.
5. `malinpaulainvestieren backup wiederherstellen mi-….dump.enc` ausführen.

## 10. Fehlerbehebung

| Problem | Lösung |
|---|---|
| `Permission denied` beim SSH-Login | Passwort falsch. Im Kundenbereich ein neues root-Passwort setzen oder die Web-Konsole nutzen |
| „Nicht unterstütztes System“ | Server im Kundenbereich mit Ubuntu 24.04/22.04 oder Debian 12 neu aufsetzen |
| Domain zeigt eine andere Seite oder gar nichts | DNS prüfen (Abschnitt 5). Auf dem Server zeigt `getent hosts malinpaulainvestieren.com` die IP, auf die die Domain gerade zeigt |
| Browser meldet „unsicher“ / kein Zertifikat | DNS stimmt noch nicht oder ist noch nicht verbreitet. `malinpaulainvestieren logs caddy` zeigt den Grund |
| Seite lädt nicht, `malinpaulainvestieren status` zeigt „unhealthy“ | `malinpaulainvestieren logs api` bzw. `malinpaulainvestieren logs web` ansehen, dann `malinpaulainvestieren restart api` |
| Anmelden über `http://<IP>` geht nicht | Absicht: Anmelden nur über `https://<Domain>` |
| Admin-Passwort vergessen | `sharevane run --rm api python -m mi_api.cli reset-password --username admin` |
| 2FA-Gerät verloren | Wiederherstellungscode nutzen. Ohne Code: `sharevane run --rm api python -m mi_api.cli reset-2fa --username admin` |
| Speicher voll | `df -h` zeigt den Platz, `docker system prune` räumt alte Images auf (Daten bleiben) |
| Port 80/443 belegt | Das Skript bietet an, Apache oder nginx zu stoppen. Sonst zeigt `ss -ltnp` das Programm |

> Alle Wartungsbefehle: `sharevane run --rm api python -m mi_api.cli --help` (u. a. `list-users`,
> `revoke-sessions --all`).

## 11. Was die Installation absichert

- Von außen erreichbar sind nur 80/443 und SSH. Datenbank und Redis liegen in einem internen
  Docker-Netz ohne Internetzugang.
- HTTPS mit automatisch erneuertem Zertifikat.
- HSTS, Content-Security-Policy und weitere Sicherheits-Header.
- Die API-Dokumentation ist von außen gesperrt.
- Die echte Besucher-IP übernimmt die API nur vom eigenen Webserver. Gefälschte
  `X-Forwarded-For`-Angaben werden ersetzt.
- Cookies werden nur über HTTPS gesendet.
- Die App-Container laufen ohne root-Rechte, mit schreibgeschütztem Dateisystem und ohne
  Zusatzrechte. Sie haben Speichergrenzen, und ihre Protokolle werden rotiert.
- Geheimnisse stehen nur in `/opt/sharevane/.env` (Rechte 600), nie in Images oder im Code.
- fail2ban gegen Passwort-Raten bei SSH. Sicherheitsupdates spielt der Server täglich selbst ein.
- Suchmaschinen sind standardmäßig ausgesperrt (`MI_ROBOTS_TAG=noindex, nofollow`). Willst du
  gefunden werden, in `.env` `MI_ROBOTS_TAG=all` und `MI_ROBOTS_DISALLOW=/api/` setzen und dann
  `sharevane up -d` ausführen.

**Empfohlen, aber nicht automatisch:**

- Das root-Passwort nach der Installation mit `passwd` ändern, falls es jemals weitergegeben wurde.
- Anmeldung per SSH-Schlüssel statt Passwort einrichten. Danach in `/etc/ssh/sshd_config`
  `PasswordAuthentication no` setzen.

## 12. Ehrlich: was nicht automatisiert ist

- **DNS-Einträge** setzt du selbst (Abschnitt 5).
- **Impressum, Datenschutzerklärung und Lizenz des Kursanbieters** liegen in deiner Verantwortung.
  malinpaulainvestieren bietet die Felder an, füllt sie aber nicht aus.
- **Kopien der Sicherungen außer Haus** holst du selbst (Abschnitt 9).
- **E-Mail-Versand** braucht ein Postfach mit SMTP-Zugang. Ohne ihn gibt es keine Bestätigungs-
  und Passwort-E-Mails.
- **Überwachung** (Benachrichtigung, wenn die Seite ausfällt) ist nicht eingerichtet. Empfehlung:
  ein externer Uptime-Dienst, der `https://<Domain>/api/v1/system/health` prüft.
- **Live-Kurse im Sekundentakt** laufen erst mit einer Version, die den Stream-Dienst enthält,
  und mit einem Anbieter-Schlüssel. Bis dahin wartet der Dienst `worker-stream` ruhig.
- Die Skripte sind mit shellcheck und Trockenläufen geprüft. Ein Lauf auf einem echten,
  frischen Server ersetzt das nicht: Bitte die Zusammenfassung am Ende genau lesen.

## Anhang: Optionen der Skripte

```bash
bash /opt/sharevane/scripts/install-server.sh --help
bash /opt/sharevane/scripts/update-server.sh --help
bash /opt/sharevane/scripts/backup-server.sh hilfe
```

Für Fortgeschrittene:

- Installation ohne Rückfragen:
  `SV_EMAIL=… SV_OWNER=… MI_OWNER_PASSWORD=… bash install-server.sh --non-interactive`
- Code aus einem hochgeladenen Archiv statt GitHub: `--tarball /root/sharevane.tar.gz`
- Nur zeigen, was passieren würde: `--dry-run`
