# L.E.O.

*Learn. Evolve. Optimize.* Persönlicher Sprachassistent auf Deutsch für Mac und PC, dazu im Browser als privates Claude-Artefakt. Alle zeigen dieselbe eine Seite: in der Mitte ein Hologramm aus Lichtpunkten, das zuhört, denkt, spricht und jede genannte Sache nachbildet, ringsum Glasfelder. Gezeigt werden nur wirkliche Werte.

`index.html` ist die fertige Oberfläche, gebaut aus [`quelle`](quelle). Die Apps liegen in [`nativ`](nativ/README.md). Wer womit spricht, steht in [`ABSPRACHEN.md`](ABSPRACHEN.md), Fremdes in [`LIZENZEN.md`](LIZENZEN.md).

## Bedienung

Mikrofon anklicken oder „Hey Leo“ sagen und reden.

- **Dazwischenreden** geht jederzeit. „Nee, das ist nicht richtig“ lässt ihn sofort verstummen, eine Ergänzung nimmt er mit auf.
- **Mithören:** Ist er bereit, reagiert er nur auf „Hey Leo“ am Satzanfang. Alles andere wird verworfen. Das Mikrofonzeichen schaltet ihn stumm.
- **Die Seite:** links Uhr mit Wetter, Kalender und Mitteilungen, rechts Heute wichtig, Chat und Rechner (im Browser die nächsten Tage). Erklärt L.E.O. etwas, stehen die Stichpunkte dazu im Feld „Heute wichtig“. Einstellungen: das Reglerzeichen oben links.
- **Auftakt** bei jedem Öffnen: achtzehn Sekunden Bild und Musik im Takt des Lieds, ohne Stimme und ohne Schrift. Ein Reaktorkern zündet, seine Ringe stellen sich zur Kugel auf, ringsum klappen Felder auf. Aus der Kugel wird die Erde mit Lichtbögen in alle Welt. In der Pause stürzt der Blick auf Deutschland, und mit dem nächsten Schlag zerspringt die Erde in die Bauteile eines Reaktors. Sie schweben im Raum, fliegen Schlag für Schlag heran und rasten ein, jedes glüht kurz golden nach. Dann zündet er, und aus seinem Licht wird eine große Kugel aus Lichtfäden. Sie zieht sich zum Kern der Seite zusammen, und ihre Punkte zeichnen ringsum die Ränder der Felder. Zuletzt geht vom Kern eine Welle aus, hinter ihr steht die echte Seite. Ist das Lied ausgeklungen, grüßt L.E.O. und sagt das Wetter dort, wo man gerade ist: „Guten Tag, Sir. Das Wetter in Hamburg ist heute bewölkt. Es sind 4 Grad, die Regenwahrscheinlichkeit liegt bei 20 Prozent.“ Den Ort liest die App vom Gerät; im Browser gilt der genannte Ort oder der Wohnort. Ein Klick überspringt.
- **Tagesbericht** einmal am Tag beim ersten Öffnen: Wetter, Pläne, Offenes.
- **Alles aus einer Hand:** L.E.O. sammelt Zahlen mit Quelle und Stand, nennt höchstens drei nächste Schritte („Was empfiehlst du mir heute?“), geht die Post durch und entwirft Antworten („Beantworte meine Mails“). Wörtliche Standardantworten stehen unter Einstellungen, Freigaben.

Beispiele: „Ruf Papa an“, „Schreib Mama eine Mail, dass ich später komme“, „Neue Mails?“, „Verschieb den Zahnarzt auf Montag“, „Wie ist das Wetter?“, „Erzähl mir etwas über Indien“, „Zeig mir eine Badewanne“, „Was kannst du?“.

## Was wo geht

| | Browser | Mac | PC |
| --- | --- | --- | --- |
| Anruf | mit einem Klick | über FaceTime oder ein iPhone als Leitung | über den Smartphone-Link, dort bestätigst du |
| WhatsApp (zurzeit aus) | vorbereitet, ein Klick zum Senden | ja, nach Vorlesen und Ja | ja, nach Vorlesen und Ja, wenn das Bedienen erlaubt ist |
| SMS (zurzeit aus) | vorbereitet, ein Klick zum Senden | ja, nach Vorlesen und Ja | – |
| Selbst telefonieren und Termin vereinbaren | über Lautsprecher daneben | im laufenden Anruf | über Lautsprecher daneben |
| Mail | Gmail, Microsoft 365 nur lesend | Mail-Programm | eigenes Postfach (IMAP) lesen und senden, nach „Verbinde mein Postfach“; ohne: Entwurf im Mailprogramm |
| Kalender | Google Kalender | Kalender des Geräts | eigene Termine in L.E.O., fremde nur lesend, nach „Verbinde meinen Kalender“ |
| Training und Schlaf | Strava, athletedata | – | – |
| Licht und Geräte | – | Kurzbefehl „Leo Haus“ | – |
| Bildschirm sehen und bedienen | – | nur auf Befehl | nur auf Befehl |
| „Hey Leo“ | solange die Seite offen ist, auch in einem anderen Tab | immer, ab der Anmeldung | immer, ab der Anmeldung |
| Musik | Spotify | Spotify, Musik | was gerade läuft, ein bestimmtes Lied öffnet Spotify |

Was fehlt, sagt L.E.O. selbst, samt dem, was es bräuchte.

## Grenzen, die L.E.O. einhält

- **Nur, was erlaubt ist.** Vier Stufen: „Nie“, „Erst fragen“, „Auf Befehl“ und „Immer“ (auch von selbst). Ab Werk geht der Kalender immer, Anrufe, Musik und der Bildschirm auf ein Wort, Mails, Zusagen, Türen, Server und Löschen erst nach Vorlesen und Ja. Geld gibt er nie aus. Mails zu Geld, Recht, Beschwerden und Preisen bleiben im Postdurchgang immer Entwurf. Einstellbar unter Freigaben.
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

- Speicher: `data/users/<id>/lists/<liste>` in der Artefakt-Datenbank, in den Apps auf dem Rechner, sonst `localStorage`.
- Fähigkeiten des Artefakts: `sample` (Bilder, Websuche), `mcp`, `db`, `user`, `tts`, `speech`, `dictation`, `microphone`, `downloads`, `ui`.
- Ein vidIQ-Abruf für TikTok kostet Credits. L.E.O. fragt vorher.
