# L.E.O. für den PC

Dieselbe Seite wie auf dem Mac und im Browser, dazu alles, was nur der PC kann: „Hey Leo“ aus jeder Lage, Stimme und Gehör auf dem Gerät, Programme, Dateien, Bildschirm, Musik, WhatsApp.

Windows 11 oder Windows 10 ab Fassung 2004, 64 Bit.

## Einrichten

Die Testversion ist nicht unterschrieben. Windows warnt deshalb einmal je Fassung.

1. `Leo-Testversion-PC.zip` mit Rechtsklick, „Alle extrahieren“ entpacken.
2. `Leo-auspacken.exe` doppelklicken. Windows meldet „Der Computer wurde durch Windows geschützt“: „Weitere Informationen“, dann „Trotzdem ausführen“. Fehlt der Knopf: Rechtsklick auf die Datei, „Eigenschaften“, „Zulassen“ anhaken, OK.
3. „Extract“ anklicken und das Kennwort eingeben.
4. Im neuen Ordner „Leo“ die Datei `Leo.exe` starten und auf „Einrichten“ klicken. Administratorrechte braucht es nicht.
5. Der Start hat vier Schritte: Über Sie (Name, Alter, Standort, Land), Ihr Alltag, Denken und Dienste (Claude, Kalender), Mitarbeiten (Mikrofon, Mitteilungen). Die ersten beiden sind Pflicht, der Rest geht auch später unter „Verbindungen und Erlaubnisse“.

L.E.O. liegt danach unter `%LOCALAPPDATA%\Programs\Leo`, seine Daten unter `%LOCALAPPDATA%\Leo`. Entfernen: Einstellungen, „Installierte Apps“, L.E.O. Dabei fragt es, ob auch die Daten weg sollen.

Bei „Smart App Control“ (Windows 11, neu aufgesetzte Rechner) sperrt Windows jede nicht unterschriebene App ganz. Dann läuft diese Testversion dort nicht.

## Benutzen

- **„Hey Leo“** holt das Hologramm in die Ecke, auf den Bildschirm mit dem Mauszeiger. Danach verschwindet es wieder. Es kommt auch, wenn das große Fenster ganz verdeckt ist, in der Taskleiste oder auf einem anderen Desktop liegt. Der Ton bleibt auf dem Gerät.
- **Tasten:** Strg+Alt+Leertaste spricht L.E.O. an, Strg+Alt+Umschalt+Leertaste schaltet es stumm. Beides lässt sich im Infobereich neben der Uhr ändern, dort steht auch, ob L.E.O. zuhört.
- **Denken:** über das Claude Code, das auf dem PC angemeldet ist, oder einen eigenen API-Schlüssel. Der Schlüssel liegt mit DPAPI verschlüsselt auf dem PC und kommt nie in die Seite.
- **Programme und Dateien:** „Öffne den Editor“, „Fenster nach links“, „Räum die Downloads auf“. Beim Ordnen zeigt L.E.O. erst, was wohin käme. Gelöscht wird nie, höchstens nach einem Ja in den Papierkorb gelegt.
- **Bildschirm bedienen:** Vor dem ersten Mal fragt L.E.O. selbst um Erlaubnis, weil Windows das nicht tut. Esc, eine eigene Mausbewegung oder irgendeine Taste hält sofort an. Kaufen, bezahlen, Kennwörter, Bank- und Kennwortprogramme, Eingabeaufforderung und Systemabfragen fasst es nie an.
- **Musik:** steuert, was gerade spielt. „Bei welcher Minute ist das Lied?“, „Spring zu Minute 2“. Ein bestimmtes Lied öffnet es in Spotify.
- **Auslastung:** „Wie ausgelastet ist mein PC?“, „Was braucht am meisten Leistung?“, „Wie viel Arbeitsspeicher ist frei?“
- **Startet der PC,** wird nach der Anmeldung jeder Bildschirm schwarz, und L.E.O. fährt darin hoch. Danach gleitet das Bild weg, und er steht im großen Fenster. Windows startet Programme nach der Anmeldung mit etwas Abstand, so lange ist der Schreibtisch zu sehen. Esc oder ein Klick überspringt; hängt etwas, verschwindet es nach wenigen Sekunden von selbst. „Startbild aus“ schaltet es ab.
- **L.E.O. als Hintergrund:** Auf dem PC ist er an, bis Sie ihn ausschalten, und bleibt dann aus. Hinter den Symbolen läuft auf dem linken Bildschirm L.E.O. selbst, auf jedem weiteren ein eigenes Motiv. Beim Start hat jeder Bildschirm seine eigene Animation, alle im Takt des Lieds. Links und rechts stehen je mindestens vier Anzeigen: Uhr, Wetter, Termine, Aufgaben, Speicher, Grafik, Netz und mehr. Der zweite Bildschirm zeigt die Musik mit Cover, laufender Minute und Knöpfen, dazu Prozessor, Kerne und Programme. Er kommt nach der Anmeldung als Erstes. Es gibt fünf (Hologramm, Seide, Erde, Gebirge, Glas), der Hauptbildschirm behält das Hologramm, ein Lichtstrom läuft über alle durch. Die Knöpfe der Musik sind anklickbar, wo weder Fenster noch Symbol darüberliegt. Umstellen: „Musik auf Bildschirm zwei“, „Zeig den Prozessor auf dem Hauptbildschirm“, „Tausch die Bildschirme“, „Nimm den Mond vom Hintergrund“, „Anzeigen aus“. Wechseln und ausschalten: Einstellungen, „Wechsle den Hintergrund“, „Hintergrund aus“ oder Infobereich („L.E.O. als Hintergrund“). Ihr eigenes Hintergrundbild ändert L.E.O. nicht, es ist gleich wieder zu sehen, auch wenn Sie L.E.O. beenden. Unter einem Vollbild, bei gesperrtem PC und im Stromsparmodus steht er still.
- **WhatsApp** (zurzeit abgeschaltet, `NACHRICHTEN_AN`): öffnet den Chat mit fertigem Text und schickt nach Ihrem Ja ab, wenn das Bedienen erlaubt ist. Sonst drücken Sie dort selbst auf Senden. „Gesendet“ sagt L.E.O. nur, wenn es den Text im Verlauf wiederfindet.

## Was auf dem PC nicht geht

- SMS, FaceTime und Auflegen. Anrufe gehen an den Smartphone-Link, dort bestätigen Sie sie.
- Kalender, Kontakte und Mails des PCs lesen. L.E.O. führt eigene Termine und Kontakte, Mails öffnet es als Entwurf im Mailprogramm.
- Licht und Geräte. Kurzbefehle gibt es unter Windows nicht.
- Temperaturen und Lüfter. Windows nennt sie ohne Zusatzprogramm nicht, deshalb stehen sie auch nicht auf dem Hintergrund.
- Die Warteschlange von Spotify auf dem Hintergrund. Die Mediensteuerung von Windows kennt nur das laufende Lied.
- Andere Sprachen als Deutsch verstehen.
- Programme bedienen, die mit Administratorrechten laufen, und die Sicherheitsabfrage von Windows.

## Bauen

Mit dem [.NET-SDK 10](https://dotnet.microsoft.com/download), Python 3, Git-Bash und gcc (MinGW-w64). Übersetzt auch unter Linux.

```sh
skripte/bauen.sh             # Ergebnis: fertig/Leo/Leo.exe
skripte/bauen.sh pruefung    # Prüffassung: bau/pruefung/Leo
skripte/pruefen.sh logik     # Regeln und Modelle, läuft überall
skripte/pruefen.sh app       # Selbsttest, nur unter Windows; fragt nichts, sendet nichts, beendet sich
```

Nichts wird ungefragt geladen. Stimme (129 MB), Gehör (58 MB) und das Netz für „Hey Leo“ (1,3 MB) gehören nach `beilage`, dazu die Ordner `auge` (106 MB, Hologramme aus Bildern, entsteht mit `quelle/auge/hole.py`) und `haende` (15 MB, Steuerung mit den Händen und Formcheck, entsteht mit `quelle/haende/hole.py`); fehlt etwas, nennt das Skript Adresse und Größe. Nur mit `LEO_LADEN=ja` holt es die Dateien selbst, so läuft es auf GitHub. Jede wird an ihrer Prüfsumme erkannt.

| Ordner | Inhalt |
| --- | --- |
| `Kern` | alle Regeln und das Rechnen, ohne Windows, mit `Proben` geprüft |
| `App` | Fenster, Ton, Programme, Bildschirm, Hintergrund |
| `Attrappe` | stellt Claude Code für die Prüfungen nach |

**Nur unter Windows prüfbar**, deshalb im Selbsttest: Fenster und Durchsichtigkeit, Mikrofon und Echounterdrückung, Tastenkürzel, Mitteilungen, Bedienen fremder Fenster und ob der Hintergrund wirklich hinter den Symbolen hängt. Mehrere Bildschirme hat der Rechner auf GitHub nicht; dafür ist nur die Rechnung geprüft.

Der Ablauf auf GitHub baut, prüft und legt die Testversion verschlüsselt ab. Das Kennwort steht nur als Chiffretext in den Anmerkungen des Laufs.
