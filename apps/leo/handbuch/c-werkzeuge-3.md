# Werkzeuge, Teil 3

Ein Werkzeug ist ein Handgriff, den das Modell auslösen darf. Name, Beschreibung und Angaben stehen hier so, wie das Modell sie sieht.

## uhr zeigen

Uhrzeit, laufender Timer oder Stoppuhr als große Ziffern aus Lichtpunkten in der Mitte. Beim Timer rieselt Sand heraus.

- **art** (nötig): string Erlaubt: uhrzeit, timer, stoppuhr.

*wirkt nur in L.E.O. · Zeitgrenze 30 Sekunden · liegt auf dem Bildschirm*

## nachrichten

Holt echte aktuelle Schlagzeilen (Tagesschau, Bild und andere), auch zu Thema oder Ort, und listet sie rechts oben.

- **quelle**: string
- **thema**: string

*wirkt nur in L.E.O. · Zeitgrenze 2 Minuten · spricht das Ergebnis selbst*

## beobachten

Behält etwas im Netz im Auge, meldet sich nur bei belegter Änderung. Themen, Verkaufsstart, Ergebnis, Frist. Nicht für Preise und nichts auf dem Gerät.

- **aktion** (nötig): string Erlaubt: starten, zeigen, nachsehen, beenden.
- **was**: Thema oder Ereignis als ganzer Satz, ohne Privates
- **bis_eintritt**: endet, sobald es eintritt
- **stunden**: number

*darf nicht doppelt laufen · Zeitgrenze 90 Sekunden · spricht das Ergebnis selbst*

## tiefenrecherche

Gründliche Recherche in mehreren Suchrunden, jeder Satz im Bericht mit Quelle. Schließt Lücken und Widersprüche, meldet sich nach ein paar Minuten. Nur, wenn der Nutzer es gründlich will.

- **frage** (nötig): die ganze Frage, ohne Privates

*darf nicht doppelt laufen · Zeitgrenze 20 Minuten · spricht das Ergebnis selbst*

## ablauf

Eigene Abläufe des Nutzers, mehrere Befehle unter einem Namen auf Zuruf. Anlegen nur auf ausdrücklichen Wunsch; jeder Schritt ist ein Satz, wie der Nutzer ihn sagen würde.

- **aktion** (nötig): string Erlaubt: starten, anlegen, zeigen, loeschen.
- **name**: string
- **schritte**: array

*darf nicht doppelt laufen · Zeitgrenze 10 Minuten · spricht das Ergebnis selbst*

## programmieren

Arbeitet am offenen Programmierprojekt des Nutzers: Code lesen, erklären, Fehler suchen, Änderungen vorschlagen, Tests laufen lassen. auftrag startet die Arbeit im Hintergrund, das Ergebnis meldet sich von selbst; geschrieben wird erst nach seinem Ja. Sag nie, es sei schon geändert oder behoben.

- **tun** (nötig): auftrag für alles am Code, sonst Erlaubt: auftrag, pruefen, oeffnen, stand, zuruecknehmen, anhalten.
- **auftrag**: Der ganze Wunsch in einem Satz, mit allem, was der Nutzer dazu gesagt hat

*wirkt nur in L.E.O. · Freigabe: programme · Zeitgrenze 30 Minuten · spricht das Ergebnis selbst · nur Mac und PC*

## boerse ansehen

Echte Börsendaten mit Quelle und Zeitpunkt. aktion kurs (ein bis sechs werte), wert (alles zu einem: Kurs, Technik, Kennzahlen, Risiko, Score, Modellwert; öffnet die Ansicht), vergleich (zwei bis vier), bericht (was an der Börse los war), merkliste, depot (nur was der Nutzer selbst eingetragen hat, keine Bank), alarme. Werte als Name oder Kürzel: DAX, Apple, NVDA, Bitcoin, Gold, Euro. Nie zum Kauf oder Verkauf raten, keine Prognose, keine Zahl ohne dieses Werkzeug.

- **aktion** (nötig): string Erlaubt: kurs, wert, vergleich, bericht, merkliste, depot, alarme.
- **werte**: array
- **zeitraum**: string Erlaubt: 1T, 1W, 1M, 6M, 1J, 5J.

*wirkt nur in L.E.O. · Zeitgrenze 90 Sekunden · liegt auf dem Bildschirm*

## boerse merken

Börse, eigene Listen des Nutzers. aktion merken und entmerken (Merkliste), alarm (sagt Bescheid, wenn ein Kurs eine Schwelle erreicht: richtung ueber oder unter mit zahl; oder prozent am Tag: richtung auf oder ab), alarm_weg, eintragen (Depotbuch: was der Nutzer nach eigenen Worten gekauft oder verkauft hat, zahl ist der Preis je Stück in Euro). Es wird nie etwas gekauft.

- **aktion** (nötig): string Erlaubt: merken, entmerken, alarm, alarm_weg, eintragen.
- **wert** (nötig): string
- **richtung**: string Erlaubt: ueber, unter, auf, ab.
- **zahl**: number
- **waehrung**: string Erlaubt: EUR, USD, CHF, GBP.
- **stueck**: number
- **art**: string Erlaubt: kauf, verkauf, dividende.
- **tag**: JJJJ-MM-TT

*wirkt nur in L.E.O. · Zeitgrenze 60 Sekunden · spricht das Ergebnis selbst*

## spiele

Spiele auf dem Rechner des Nutzers. liste: was installiert ist, mit Laden und zuletzt gespielt. starten: ein Spiel aus dieser Liste. aufnehmen: ein Programm zu den Spielen nehmen. ausblenden: aus der Liste nehmen, installiert bleibt es.

- **aktion** (nötig): string Erlaubt: liste, starten, aufnehmen, ausblenden.
- **name**: Name des Spiels

*wirkt nur in L.E.O. · Zeitgrenze 2 Minuten · spricht das Ergebnis selbst · nur Mac und PC*

## pc leistung

Tempo und Ordnung auf dem Rechner des Nutzers, nur mit gemessenen Werten; versprich nie Bilder je Sekunde oder Prozente. lage: was gerade bremst. spielmodus_an, spielmodus_aus. programme_schliessen: namen, fragt den Nutzer selbst nach. aufraeumen: Zwischenspeicher zählen und nach einem Ja leeren. autostart_zeigen, autostart_aus, autostart_an: name eines Programms.

- **aktion** (nötig): string Erlaubt: lage, spielmodus_an, spielmodus_aus, programme_schliessen, aufraeumen, autostart_zeigen, autostart_aus, autostart_an.
- **namen**: array

*wirkt nur in L.E.O. · Zeitgrenze 2 Minuten · spricht das Ergebnis selbst · nur Mac und PC*

## training

Der Trainingsbereich des Nutzers (STRIVON): Einheiten starten und Sätze mitschreiben, Wochenplan erstellen, Übungen erklären, Auswertung. Alle Zahlen kommen von hier, nenn keine eigenen. Bei Schmerz, Atemnot oder Schwindel: aufhören, ärztlich abklären, Notfall 112. Keine Diagnosen.

- **tun** (nötig): was Erlaubt: starten, satz, naechste_uebung, pause, beenden, stand, plan_erstellen, plan_zeigen, uebung_erklaeren, ersatz, woche, erholung, rekorde, hinweise, oeffnen.
- **was**: Bei starten: Push, Pull, Beine, Ganzkörper, der Name einer Vorlage oder leer für den heutigen Plan. Bei Übungen der Name
- **kg**: Gewicht
- **wiederholungen**: je Satz
- **sekunden**: Dauer eines Satzes oder der Pause
- **minuten**: Dauer der Einheit
- **tage**: Trainingstage je Woche
- **ziel**: für den Plan Erlaubt: strength, hypertrophy, endurance, general, hybrid.
- **ort**: wo Erlaubt: gym, home, travel.
- **erfahrung**: wie erfahren Erlaubt: beginner, intermediate, advanced.

*wirkt nur in L.E.O. · Zeitgrenze 60 Sekunden · spricht das Ergebnis selbst*

## essen tagebuch

Essenstagebuch des Nutzers: eintragen, was er gegessen oder getrunken hat, und zeigen, was am Tag zusammenkam. Nährwerte kommen aus der Lebensmitteltabelle oder werden mit Quelle nachgeschlagen, erfinde keine. Nenne nie von dir aus Kalorienziele oder Diäten, unter 18 gar nicht.

- **tun** (nötig): was Erlaubt: eintragen, zeigen, wasser, letzten_loeschen.
- **text**: Bei eintragen: Lebensmittel mit Mengen, durch Komma getrennt
- **mahlzeit**: wozu Erlaubt: breakfast, lunch, dinner, snack.
- **ml**: Bei wasser: Milliliter
- **datum**: JJJJ-MM-TT, leer für heute

*wirkt nur in L.E.O. · Zeitgrenze 60 Sekunden · spricht das Ergebnis selbst*

## kontrollraum

Ein Blick auf alles Laufende als Hologramm: Werte des Rechners, eigene Arbeiten und Beobachtungen, Server. Probleme pulsieren. Nur gemessene Werte. rechner: nur der Rechner, mit der Ursache, wenn er langsam ist.

- **was**: string Erlaubt: alles, rechner.

*wirkt nur in L.E.O. · Zeitgrenze 90 Sekunden · liegt auf dem Bildschirm*

## formcheck

Zählt über die Kamera Kniebeugen, Liegestütze, Curls oder Schulterdrücken und nennt danach eine Auffälligkeit zur Ausführung. Nur auf ausdrücklichen Wunsch, denn die Kamera geht an.

- **uebung**: string Erlaubt: kniebeuge, liegestuetz, curl, druecken.

*wirkt nur in L.E.O. · Zeitgrenze 15 Minuten · spricht das Ergebnis selbst*

## geist modus

Lässt die eigene letzte Leistung als Vergleich mitlaufen, beim Laufen oder Radfahren (lauf, rad) oder im Krafttraining (training).

- **wobei** (nötig): string Erlaubt: lauf, rad, training.
- **kilometer**: number

*wirkt nur in L.E.O. · Zeitgrenze 10 Minuten · liegt auf dem Bildschirm*

## vortrag ueben

Hört einem Vortrag, Referat oder einer Rede zu und nennt danach drei Punkte: Tempo, Füllwörter, Pausen oder Blickkontakt. Kamera nur, wenn ausdrücklich gewünscht.

- **kamera**: boolean

*wirkt nur in L.E.O. · Zeitgrenze 30 Minuten · spricht das Ergebnis selbst*

## ueben

Gespräche mit fester Form. meinungen (Optimist, Kritiker, Praktiker und ein Fazit zu einer Frage), erklaeren (er erklärt dir ein Thema, die App fragt nach und findet Lücken), rollenspiel (Übungsgespräch, auch in einer Fremdsprache, mit szene), person (nachgestelltes Gespräch mit einem Menschen der Geschichte), karten (Karteikarten zu einem Thema oder aus der vorliegenden Unterlage), abfragen (fällige Karten). Die App führt das Gespräch danach selbst; sag nichts dazu.

- **art** (nötig): string Erlaubt: meinungen, erklaeren, rollenspiel, person, karten, abfragen.
- **thema**: Frage, Thema oder Name
- **szene**: rollenspiel: z. B. im Restaurant
- **sprache**: rollenspiel: z. B. Spanisch

*wirkt nur in L.E.O. · Zeitgrenze 10 Minuten · spricht das Ergebnis selbst*

## kochen

Kochmodus: führt Schritt für Schritt durch ein Rezept, mit umgerechneten Mengen und benannten Timern. gericht leer lassen, wenn ein Rezept als Dokument oder Foto vorliegt. Die App liest danach selbst vor, wiederhol das Rezept nicht.

- **gericht**: string
- **personen**: integer

*wirkt nur in L.E.O. · Zeitgrenze 2 Minuten · spricht das Ergebnis selbst*

## app vorschau

Entwirft einen einzelnen App-Bildschirm und zeigt ihn im Handyrahmen; aendern=true ändert den stehenden Entwurf.

- **wunsch** (nötig): string
- **aendern**: boolean

*wirkt nur in L.E.O. · Zeitgrenze 5 Minuten · liegt auf dem Bildschirm*

## dateien

Dateien auf dem Mac des Nutzers. auswahl: was im Finder gerade markiert ist. Auf die markierten Dateien wirken lesen (Inhalt ansehen und die Frage dazu beantworten), umbenennen (name), verschieben (ordner), kopieren (ordner freiwillig), packen (Zip, name freiwillig), papierkorb. Ohne Auswahl: doppelte (gleicher Inhalt mehrfach) und grosse (größte Dateien; monate: so lange nicht geändert), beide auf Wunsch nur in ordner. Endgültig löschen geht nicht.

- **was** (nötig): string Erlaubt: auswahl, lesen, umbenennen, verschieben, kopieren, packen, papierkorb, doppelte, grosse.
- **ordner**: Name des Ordners, etwa Downloads
- **name**: string
- **monate**: integer

*wirkt nur in L.E.O. · Zeitgrenze 3 Minuten · spricht das Ergebnis selbst · nur Mac und PC*

## pc ton

Ton auf dem Rechner des Nutzers. geraete: was angeschlossen ist. waehlen: Ausgabegerät nach Name oder Art (Kopfhörer, Lautsprecher, Fernseher). programme und programm_laut (wert 0 bis 100): Lautstärke einzelner Programme, nur auf dem PC. Sag nur, was zurückkommt.

- **aktion** (nötig): string Erlaubt: geraete, waehlen, programme, programm_laut.
- **name**: string
- **wert**: number

*Wiederholen ist gewollt · Zeitgrenze 60 Sekunden · spricht das Ergebnis selbst · nur Mac und PC*

---

[Übersicht](https://github.com/hollfeldermaximilian-collab/maxi/blob/claude/intelligent-dirac-mwzjgz/apps/leo/handbuch/README.md)
