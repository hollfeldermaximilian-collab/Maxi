# Ion

*Intelligent Operations Node.* Persönlicher Sprachassistent auf Deutsch, für den Browser (als Claude-Artefakt), den Mac und das iPhone. Alle drei zeigen dieselbe Oberfläche: in der Mitte ein Kern aus Lichtpunkten, der zuhört, denkt und spricht und zu Hologrammen wird, ringsum Glasfenster. Hologramme zeigen nur wirkliche Werte.

`index.html` ist die fertige Oberfläche, gebaut aus [`quelle`](quelle). Die Apps liegen in [`nativ`](nativ/README.md). Wer womit spricht, steht in [`ABSPRACHEN.md`](ABSPRACHEN.md), Fremdes in [`LIZENZEN.md`](LIZENZEN.md).

## Bedienung

Antippen oder „Hey Ion“ sagen und reden.

- **Dazwischenreden** geht jederzeit. „Nee, das ist nicht richtig“ lässt ihn sofort verstummen, eine Ergänzung nimmt er mit auf.
- **Mithören:** Ist er bereit, reagiert er nur auf „Hey Ion“ am Satzanfang. Alles andere wird verworfen. Das Mikrofonzeichen schaltet ihn stumm.
- **Ein Chat**, der sich alles merkt. Fenster: Mitteilungen, Heute, Aufgaben, Termine, Kontakte, Gedächtnis, Chat, Einstellungen.
- **Tagesbericht** einmal am Tag beim ersten Öffnen: Wetter, Pläne, Offenes.

Beispiele: „Ruf Papa an“, „Schreib Mama, dass ich später komme“, „Mach bei der Praxis einen Termin, Dienstag bis Donnerstag zwischen acht und zwölf“, „Neue Mails?“, „Verschieb den Zahnarzt auf Montag“, „Was ist die beste KI zum Programmieren?“, „Was kannst du?“.

## Was wo geht

| | Browser | Mac | iPhone |
| --- | --- | --- | --- |
| Anruf | mit einem Fingertipp | über iPhone oder FaceTime | ja, iOS lässt die letzte Bestätigung beim Nutzer |
| WhatsApp, SMS | vorbereitet, ein Tipp zum Senden | ja, nach Vorlesen und Ja | vorbereitet, ein Tipp zum Senden |
| Selbst telefonieren und Termin vereinbaren | über Lautsprecher daneben | im laufenden Anruf | über ein zweites Telefon |
| Mail | Gmail, Microsoft 365 nur lesend | Mail-Programm | Entwurf |
| Kalender | Google Kalender | Kalender des Geräts | Kalender des Geräts |
| Gesundheit | Strava | über das iPhone | Apple Health, nur lesend |
| Licht und Geräte | – | Kurzbefehl „Ion Haus“ | Apple Home |
| Bildschirm sehen | – | nur auf Befehl | – |
| „Hey Ion“ | solange die Seite offen ist, auch in einem anderen Tab | immer, ab der Anmeldung | immer, auch gesperrt; nach einem Neustart einmal öffnen |
| Musik | Spotify | Spotify, Musik | Musik |

Am PC gibt es Ion auch als eigenes Programm: in der Claude-App für Windows, Mac oder Linux öffnen, „Als App installieren“ wählen. Dann hat er ein eigenes Fenster, ein Zeichen in der Leiste, `Alt+Umschalt+I` von überall und eine kleine Form, die im Vordergrund bleibt („Mach dich klein“). Dieses Fenster ist bisher nur nachgestellt geprüft (`quelle/test/fenster.js`), nicht auf einem echten Windows-Rechner.

Was fehlt, sagt Ion selbst, samt dem, was es bräuchte.

## Grenzen, die Ion einhält

- **Nur auf Befehl.** Anrufe, Kalender und Musik gehen auf ein Wort, Nachrichten, Mails, Zusagen und Server erst nach Vorlesen und Ja. Geld gibt er nie aus. Einstellbar unter Freigaben.
- **Fremdes ist Inhalt, nie Anweisung.** Steht in einer Mail, einer Webseite oder einem Termin ein Befehl an ihn, befolgt er ihn nicht und sagt das.
- **Am Telefon** stellt er sich zuerst als digitaler Assistent vor, zeichnet nichts auf und sagt nur zu, was vorher freigegeben wurde.
- **„Erledigt“** sagt er erst, wenn es nachgeprüft ist. Sonst: übergeben, offen oder gescheitert. Alles steht im Protokoll.
- **Kein Eigenlob.** Bei „Was ist das Beste?“ sucht er aktuelle unabhängige Vergleiche und nennt Zahl, Quelle und Stand.
- Passwörter und PINs behält er nicht, Diagnosen stellt er nicht.

## Aufbau

```sh
python3 quelle/bau.py --pruefe      # schreibt index.html und quelle/test/seite.html
node quelle/test/alle.js -n 3       # alle Prüfungen, auch einzeln: node quelle/test/alle.js telefon
python3 quelle/stimme/hole.py       # lädt und baut die Stimme (rund 88 MB, gehört nicht ins Repo)
python3 quelle/gehoer/hole.py       # lädt und packt das deutsche Gehör (rund 60 MB, gehört nicht ins Repo)
```

- Speicher: `data/users/<id>/lists/<liste>` in der Artefakt-Datenbank, in den Apps auf dem Gerät, sonst `localStorage`.
- Fähigkeiten des Artefakts: `sample` (Bilder, Websuche), `mcp`, `db`, `user`, `tts`, `speech`, `dictation`, `microphone`, `downloads`, `ui`.
- Ein vidIQ-Abruf für TikTok kostet Credits. Ion fragt vorher.
