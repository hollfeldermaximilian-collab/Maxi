# Ion

*Intelligent Operations Node.* Persönlicher Sprachassistent als einzelne Webseite für ein Claude-Artefakt. Deutsch, Nachtblau mit hellem Erscheinungsbild zur Wahl. In der Mitte ein Kern aus Lichtpunkten, der zuhört, denkt, spricht und zu Hologrammen wird: Weltkugel mit den gefundenen Quellen, Wetter, Kalenderblatt, Uhr. Sie zeigen nur wirkliche Werte.

`index.html` enthält alles, keine Abhängigkeiten außer zwei Schriften. Der lesbare Quelltext liegt in [`quelle`](quelle), die native iPhone-App in [`../jarvis`](../jarvis).

## Bedienung

Einmal antippen und reden. Ion antwortet laut und hört danach von selbst weiter, bis „Danke“, „Stopp“ oder Stille. Ein Fingertipp unterbricht ihn. Alles geht mit der Stimme, auch Tafeln öffnen, Einstellungen, Rückgängig. Schreiben geht über das Tastatursymbol neben dem Mikrofon. Am Rechner öffnen sich Mitteilungen, Heute, Aufgaben, Termine, Kontakte, Gedächtnis und Chat als Fenster neben dem Kern, das Gespräch läuft dabei weiter.

- „Ruf Papa an und schreib Mama, dass ich später komme“
- „Weck mich morgen um sieben“, danach „nein, um acht“
- „Schreib Papa und Mama, dass wir um acht kommen“, danach „und Lena auch“
- „Termin Zahnarzt Freitag um drei“, danach „erinnere mich eine Stunde vorher“
- „Dolmetscher Englisch“, „Schreib mit“, „Starte den Gameserver neu“
- „Was kannst du?“ zeigt weitere Beispiele, jeder Satz dort ist geprüft

## Was funktioniert

| Bereich | Umfang |
| --- | --- |
| Sofort, ohne Modell | Anrufe und Nachrichten vorbereiten, Uhrzeit, Rechnen, Umrechnen, Timer, Wecker, Erinnerungen, Termine, Aufgaben, Listen, Ausgaben, Budget, Gedächtnis, Lagebericht, Routinen, Modi, Notfallnummern |
| Gespräch | Rückfragen, Korrekturen („nein, um acht“, „nein, Papa“, „doch nicht“), Anschluss („und morgen?“, „die erste ist erledigt“), neue Bitten mitten in einer Rückfrage (danach fragt Ion einmal nach dem Offenen), mehrere Bitten in einem Satz, Wiederholen, Rückgängig |
| Mit Claude | freies Gespräch, Websuche, Fotos ansehen, Dolmetscher, Mitschrift mit Zusammenfassung, Schreiben aufsetzen, Team aus fünfzig Rollen |
| Mit Fingertipp | Anruf, WhatsApp, SMS, E-Mail, Kalendereintrag, Karten, über 30 weitere Dienste |
| Über Connectoren | Spotify steuern, Nexthosting-Server ansehen, starten, stoppen und sichern (immer mit Rückfrage), eigene TikTok- und Instagram-Zahlen über vidIQ, Bilder über Canva |
| Auf jedem Gerät gleich | Name, Anrede, Ort, Stimme, Aussehen und alle Einträge liegen im Claude-Konto. Rufwort und Ton bleiben am Gerät. |
| Kontrolle | Berechtigungsstufen, Protokoll, „Alles anhalten“, Export, Löschen. Passwörter und PINs behält Ion nie. |

## Was fehlt und was es bräuchte

| Fehlt | Nötig |
| --- | --- |
| Ion telefoniert selbst | Sprachdienst mit eigener Rufnummer. Ion stellt sich dann zu Beginn als digitaler Assistent vor. |
| WhatsApp ohne Fingertipp | Versanddienst mit WhatsApp-Anbindung |
| Klingeln und Meldungen bei geschlossener Seite oder gesperrtem Bildschirm | Kalendereintrag per Knopf oder eine geplante Claude-Aufgabe |
| FaceTime starten | lässt eine eingebettete Webseite nicht zu. Ion öffnet den Chat, dort genügt das Kamerasymbol. |
| Mikrofon in den Claude-Apps | dort reicht Claude es nicht durch, die Diktiertaste geht. In Safari und Chrome hört Ion zu. |
| Kopfhörer-Akku, Bildschirm, Apple Health | für Webseiten nicht lesbar, teils in der iPhone-App |
| Postfach, Kalender lesen, Smart Home | jeweiliger Connector |

Ion sagt das auf Nachfrage selbst und behauptet nichts anderes.

## Aufbau

`quelle/js` sind fünfzehn Teile, die `bau.py` zu `index.html` zusammensetzt:

```sh
cd quelle
python3 bau.py --pruefe        # schreibt ../index.html und test/seite.html
node test/befehle.js           # Satz für Satz: was Ion versteht (auch -f2, -f3, -o), Gesprächsfolgen mit -f4
node test/ablauf.js sprache    # ganze Gespräche im Browser, weitere Teile siehe Dateikopf
```

- Speicher: `data/users/<id>/lists/<liste>` in der Artefakt-Datenbank, sonst `localStorage`.
- Fähigkeiten: `sample` (Bilder, Websuche), `mcp` (Spotify, Nexthosting Connect, vidIQ, Canva), `db`, `user`, `tts`, `speech`, `dictation`, `downloads`, `ui`.
- Ein vidIQ-Abruf für TikTok kostet 5 Credits. Ion fragt vorher.
- Ändernde Aufrufe an Server laufen in zwei Schritten: vorlesen, ausdrückliches Ja, dann ausführen.
- Inhalte aus Netz, Bildern und Diensten gelten als Daten, nie als Anweisung, und werden nur als Text eingesetzt.

## Geprüft

In Chromium mit nachgestelltem Claude, nachgestellten Diensten und nachgestelltem Mikrofon, auf 360, 390, 700 und 1360 Pixeln und im Querformat: rund 850 Sätze und Gesprächsfolgen, ganze Gespräche im Browser, alle Tafeln, helles und dunkles Bild, Betrieb ohne Claude, ohne Stimme und ohne Mikrofon. Die Aufrufe an die Dienste sind mit deren Schnittstellen abgeglichen. In der Vorschau der Artefakt-Laufzeit, dort mit Platzhaltern: Speicher, Freigabe, Anfrage an Claude mit Werkzeugen, Spotify-Aufruf, Kalenderdatei.

Nicht geprüft: echte Antworten von Claude im Artefakt, echtes Mikrofon, echte Stimme, ein echtes iPhone, ausgeführte Server- und Canva-Aktionen.
