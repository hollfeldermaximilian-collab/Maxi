# Orion

*Operational Reasoning Intelligence and Organizational Network.* Persönlicher Assistent zum Sprechen, als einzelne Webseite für ein Claude-Artefakt. Deutsch, Schwarz, Weiß und Grau, Blau nur als Akzent.

`index.html` enthält alles: kein Bauschritt, keine Abhängigkeiten außer zwei Schriften. Die native iPhone-App liegt in [`../jarvis`](../jarvis).

## Bedienung

Ring antippen und reden. Orion antwortet laut und hört danach von selbst weiter, bis „Danke Orion“, „Stopp“ oder dreimal Stille. Tippen geht über das Tastatursymbol.

## Was funktioniert

| Bereich | Umfang |
| --- | --- |
| Sofort, ohne Modell | Begrüßung, Uhrzeit, Rechnen, Timer, Wecker, Erinnerungen, Aufgaben, Einkaufsliste, Fristen, Termine, Ausgaben, Budget, Lagebericht, Abendbriefing, Wochenvorschau, Modi, Notfallpläne |
| Mit Claude | freies Gespräch, Websuche, Bilder, Schreiben aufsetzen, Vorhaben zerlegen, Entscheidungen abwägen, Team aus fünfzig Rollen (höchstens drei gleichzeitig, danach Gegenprüfung) |
| Mit Fingertipp | Anruf, WhatsApp, SMS, E-Mail, Kalendereintrag, über 50 Dienste |
| Über Connectoren | Spotify steuern, Nexthosting lesen, eigene TikTok- und Instagram-Zahlen über vidIQ lesen |
| Mitteilungen | eigener Verlauf für Fristen, Akku, Routinen, Vorschläge, Server, TikTok und Instagram; jede Meldung lässt sich an die eigene WhatsApp-Nummer übergeben |
| Kontrolle | Berechtigungsstufen 0 bis 4, Vorgänge mit Stand, Protokoll, „Stopp alles“, Export, Löschen |

## Was fehlt und was es bräuchte

| Fehlt | Nötig |
| --- | --- |
| Orion telefoniert selbst | Sprachdienst mit eigener Rufnummer, etwa ElevenLabs mit Twilio. Orion stellt sich dann zu Beginn als digitaler Assistent vor. |
| WhatsApp ohne Fingertipp | Versanddienst mit WhatsApp-Anbindung |
| Meldungen bei geschlossener App | geplante Claude-Aufgabe oder eigener Dienst; deshalb ist Stufe 5 gesperrt |
| Kopfhörer-Akku | für Webseiten nicht lesbar |
| Kalender, Postfach, Smart Home | jeweiliger Connector |
| Bildschirm, Apple Health | nur in der iPhone-App |

Orion zeigt das unter *Einstellungen, Verbindungen* selbst an und behauptet nichts anderes.

## Aufbau des Skripts

Kopf und Einstellungen, Ring, Zustand und Speicher, Karten und Vorgänge, Dienste und Mitteilungen, `bord()` für Sofortantworten, `werkzeuge()` und `frage()` für Claude, Stimme, Gehör, Oberfläche.

- Speicher: `data/users/<id>/lists/<liste>` in der Artefakt-Datenbank, sonst `localStorage`.
- Nötige Fähigkeiten: `sample` (Bilder, Websuche), `mcp` (Spotify, Nexthosting Connect, vidIQ), `db`, `user`, `tts`, `speech`, `dictation`, `ui`.
- Ein vidIQ-Abruf kostet 5 Credits. Er läuft nur auf Tipp oder einmal täglich, wenn die Quelle eingeschaltet ist; ab Werk ist sie aus.
- Inhalte aus Netz, Bildern und Diensten gelten als Daten, nie als Anweisung, und werden nur als Text eingesetzt.

## Geprüft

Mit nachgestelltem Claude in Chromium bei 360, 390 und 1360 Pixeln Breite: Gesprächsschleife, Sofortantworten, Anruf- und Nachrichtenkarten, Alarm, Mitteilungen, alle Blätter, helles Bild, Betrieb ohne Claude. Nicht geprüft: echtes Mikrofon, echte Stimme und ein echtes iPhone.
