# Werkzeuge, Teil 2

Ein Werkzeug ist ein Handgriff, den das Modell auslösen darf. Name, Beschreibung und Angaben stehen hier so, wie das Modell sie sieht.

## bild entwerfen

Lässt Canva ein Bild entwerfen, kostet dort Guthaben. Die Rückfrage dazu stellt das Werkzeug selbst.

- **beschreibung** (nötig): Die Worte des Nutzers, unverändert

*darf nicht doppelt laufen · Zeitgrenze 60 Sekunden · spricht das Ergebnis selbst*

## post

Liest das Postfach und beantwortet Mails.

- **aktion** (nötig): Was Erlaubt: neue, suchen, lesen, antworten, anhaenge, anhang_lesen, anhang_sichern.
- **suche**: Suchwort oder Absender
- **nummer**: Nummer aus der letzten Übersicht
- **text**: Bei antworten: der Text ohne Anrede und Gruß. Bei anhang_lesen und anhang_sichern: Name oder Nummer des Anhangs

*wirkt nur in L.E.O. · Freigabe: mail · Zeitgrenze 2 Minuten · liefert Angaben für die Antwort · nur Mac*

## haus

Licht, Heizung, Rollos, Steckdosen, Türen: lesen, schalten, Szene starten. Läuft über Kurzbefehle des Nutzers.

- **aktion** (nötig): Was Erlaubt: lesen, an, aus, auf, zu, stelle, szene.
- **geraet** (nötig): Gerät mit Raum oder Name der Szene
- **wert**: Grad oder Prozent bei stelle

*Wiederholen ist gewollt · Freigabe: haus · Zeitgrenze 60 Sekunden · spricht das Ergebnis selbst · nur Mac*

## geraet

Dieses Gerät: Bildschirm ansehen, Programme öffnen, schließen, nach vorn holen, Fenster anordnen, Zwischenablage, Datei suchen, Kurzbefehl starten, Lautstärke, Akku.

- **aktion** (nötig): Was Erlaubt: bildschirm, programm, datei, kurzbefehl, lautstaerke, stand, fenster_ansehen.
- **name**: Programm, Datei oder Kurzbefehl; bei bildschirm die Frage dazu, bei fenster_ansehen das Programm (leer: das vordere), bei zwischenablage_schreiben der Text
- **platz**: bei bildschirm, nur wenn der Nutzer einen nennt: links, rechts, mitte, oben, unten, haupt, anderer; bei fenster: links, rechts, oben, unten, mitte, groß, vollbild, ablegen, zurueck
- **wert**: Lautstärke in Prozent

*Wiederholen ist gewollt · Freigabe: programme · Zeitgrenze 90 Sekunden · spricht das Ergebnis selbst · nur Mac und PC*

## hologramm

Dein Hologramm in der Mitte: nachsehen, was es zeigt, etwas anderes zeigen, das Gezeigte ändern, in die offene Karte einzeichnen oder ausblenden. Jede sichtbare Sache formst du nach einem echten Foto aus dem Netz; dazu jedes Land, jede Stadt. In Karten geht alles: Bundesländer, Kantone, Provinzen, Landkreise, Städte, Flüsse, Seen, Gebirge, Autobahnen, Nachbarländer, einzelne Gebiete markieren, dazu freie Routen, Linien, Flächen und Orte.

- **aktion** (nötig): Was Erlaubt: nachsehen, zeigen, aendern, einzeichnen, weg.
- **was**: Bei zeigen genau eine Sache mit ihrem genauen Namen, bei Produkten samt Marke und Modell. Nennt der Nutzer etwas Neues, gilt sein Wort in der üblichen Bedeutung, nicht als Abwandlung dessen, was gerade steht. Bei aendern der Wunsch an die gezeigte Sache, z. B. „größer“, „in Gold“, „die Räder rot“, „Originalfarben“, „Röntgenblick“, „schneid es auf“, „zerleg es“, „Lupe auf die Tür“, „zoom auf die Tür“, „stell einen Baum daneben“, „als Sandsturm“, „einfrieren“, „einen Schritt zurück“, „ins Regal“, „öffne das Holo-Museum“, „von hinten“, „geöffnet“, „anderes Bild“. Bei einzeichnen, was auf die Karte soll, z. B. „Bundesländer“, „Bayern markieren“, „Route Berlin–München“, „die Weinregionen“, „Flüsse weg“

*wirkt nur in L.E.O. · Zeitgrenze 4 Minuten · liegt auf dem Bildschirm*

## felder

Blendet die Felder der Seite (Uhr und Wetter, Kalender, Mitteilungen, Thema oben rechts, Chat, Rechner) aus oder ein. Ohne sie füllt das Hologramm den Bildschirm. Nur auf Wunsch. dauerhaft: gilt ab jetzt bei jeder Erklärung.

- **sichtbar** (nötig): boolean
- **dauerhaft**: boolean

*wirkt nur in L.E.O. · Zeitgrenze 30 Sekunden · spricht das Ergebnis selbst*

## mein pc

Der Mac des Nutzers. aktion auslastung: echte Werte zu Prozessor, Arbeitsspeicher, Grafik, Netz, Laufwerken und den hungrigsten Programmen. Die übrigen ordnen die Anzeigen auf dem lebendigen Hintergrund: legen (feld auf bildschirm), weglassen (feld), tauschen, anzeigen_an, anzeigen_aus, zuruecksetzen. L.E.O. selbst bleibt immer auf dem linken Bildschirm.

- **aktion** (nötig): string Erlaubt: auslastung, legen, weglassen, tauschen, anzeigen_an, anzeigen_aus, zuruecksetzen.
- **feld**: string Erlaubt: nachrichten, musik, kerne, cpu, laufwerke, grosse, ram, gpu, netz, platte, programme, system, akku, kalender, stunden, tage, wetter, termine, aufgaben, zeit, sonne, mond.
- **bildschirm**: gezählt von links: 1 ist der linke, 2 der rechts daneben, sonst links, rechts, haupt, alle

*wirkt nur in L.E.O. · Zeitgrenze 60 Sekunden · spricht das Ergebnis selbst · nur Mac und PC*

## weltkarte

Karten und Globus mit Daten: Länder oder Gebiete nach Werten einfärben, Grenzen und Orte im Lauf der Jahre mit Regler, Reiserouten in Etappen, Verkehrsverbindungen, Nachrichten und andere Orte mit Text, Tag und Nacht mit Zeitzonen, Höhenrelief, Meeresböden, Wetterfronten. Zahlen, Jahre und Preise nur mit Quelle, nie aus dem Gefühl; suche sie vorher im Netz.

- **art** (nötig): Was die Karte zeigt Erlaubt: werte, zeit, route, verbindungen, orte, nachrichten, licht, zeitzonen, relief, tiefsee, wetterfront.
- **thema**: werte ohne zeilen: einwohner, dichte, bip, kopf (Wirtschaft je Einwohner), klima oder sprache, eingebaut für alle Länder. zeit ohne zeilen: berlin (ab 1945) oder europa (ab 1815). relief, tiefsee: der Ort, leer für die ganze Erde. nachrichten: das Stichwort, leer für alles.
- **zeilen**: werte: „Name|Zahl“ oder „Name|Gruppe“, Name ist ein Land, Bundesland, Kanton oder eine Region. zeit: „staat|Name|von|bis|heutige Gebiete mit ; getrennt, Land oder Land/Region“, „linie|Name|von|bis|Breite,Länge Breite,Länge …“, „ort|Name|von|bis|Breite|Länge“, „ereignis|Jahr|Satz“; bis leer heißt bis heute. route: je Halt „Ort|Verkehrsmittel dorthin|Kosten in Euro|Sehenswertes mit ; getrennt“, erster Halt ist der Start. verbindungen: „Ort|Ort|Verkehrsmittel“. orte: „Ort|Breite|Länge|kurzer Satz|https-Quelle“.
- **titel**: Kurzer Titel
- **einheit**: Bei werte: die Einheit
- **jahr**: Bei zeit: das Jahr am Anfang
- **gebiet**: Ausschnitt: Land oder Erdteil, leer für passend
- **stand**: Stand der Daten, z. B. „2025“ oder „30.12.2026“
- **quelle**: Name der Quelle und ihre https-Adresse

*wirkt nur in L.E.O. · Zeitgrenze 3 Minuten · liegt auf dem Bildschirm*

## raumbild

Raumbilder aus Daten: das Sonnensystem mit berechneten Planetenstellungen, die Bauphasen eines echten Bauwerks mit Jahresregler, die Radstrecke oder Wanderung des Nutzers mit Höhenprofil, Puls und Leistung, die Gebäude einer Stadt aus OpenStreetMap oder einer GeoJSON-Datei.

- **art** (nötig): Was zu sehen sein soll Erlaubt: sonnensystem, bauphasen, strecke, stadt.
- **name**: sonnensystem: ein Planet zum Hervorheben oder leer. bauphasen: der genaue Name des Bauwerks. stadt: Stadt oder Stadtteil. strecke: leer
- **ansicht**: Nur sonnensystem: alle (gestaucht), innen (innere Planeten maßstäblich), echt (alle maßstäblich) Erlaubt: alle, innen, echt.
- **datum**: Nur sonnensystem: JJJJ-MM-TT, 1800 bis 2050, leer für heute
- **zeilen**: Nur bauphasen: „1248-1322|Chor|ein kurzer Satz“ je Phase, aus einer Quelle
- **quelle**: Nur bauphasen: Name der Quelle und ihre https-Adresse
- **stand**: Stand der Angaben

*wirkt nur in L.E.O. · Zeitgrenze 4 Minuten · liegt auf dem Bildschirm*

## wissensbild

Zeichnet Zusammenhänge in die Mitte, jeder Punkt antippbar. art netz (Personen, Orte, Ereignisse), baum (Mindmap), zeit (Zeitstrahl), tafel (Whiteboard: Kästen und Pfeile, auch für Designideen und Abläufe), entscheidung (Gründe mit Gewicht), behauptung (Quellen in den Gruppen stützt, offen, widerspricht), widersprueche (Berichte, die sich widersprechen), studien (Ergebnisse mit Spanne), kapitel (Dokument), storyboard (Szenen mit echten Bildern). Beschreibt er etwas zum Mitzeichnen, ergänze mit dazu:true. Ohne punkte recherchiert das Werkzeug selbst zum titel. Unbelegtes bekommt zustand unsicher.

- **art** (nötig): string Erlaubt: netz, baum, zeit, tafel, entscheidung, behauptung, widersprueche, studien, kapitel, storyboard.
- **titel**: Thema oder Behauptung
- **text**: ein Satz dazu
- **dazu**: das stehende Bild ergänzen statt neu beginnen
- **punkte**: array
- **faeden**: array
- **weg**: Punkte entfernen
- **einheit**: Einheit der Werte oder des Umfangs
- **grenze**: studien: Wert ohne Wirkung
- **stand**: Stand der Angaben

*wirkt nur in L.E.O. · Zeitgrenze 4 Minuten · liegt auf dem Bildschirm*

## lernen

Führt durch Wissen und spricht dabei selbst. portraet (stellt eine Sache, Person, einen Ort oder Begriff vor: Bild, Fakten, Herkunft auf der Weltkugel, Name), museum und ausstellung (echte Exponate, epochenweise), weltraum, aquarium (Tiere zum Antippen), praesentation (Folien, auch aus deinen stationen, mit Zwischenfragen), stufen (30 Sekunden, dann genauer, dann Experte), lehrer (fragt nach und passt sich an), geschichte (Ereignisse auf Karte und Zeitstrahl), duell (zwei Theorien im Wechsel, thema „A gegen B“), quiz, erkennen (Ding gezeigt, Name gesucht), raten (Punktwolke wird langsam zur Gestalt), vokabeln (Dinge in Fremdsprachen), krimi (erfundener Fall mit Spuren), fortschritt (was sitzt, was offen ist). Danach sagst du höchstens einen kurzen Satz und verrätst nie eine Lösung.

- **art** (nötig): string Erlaubt: portraet, museum, ausstellung, weltraum, aquarium, praesentation, stufen, lehrer, geschichte, duell, quiz, erkennen, raten, vokabeln, krimi, fortschritt.
- **thema**: Worum es geht; leer: das, was gerade besprochen wird
- **stufe**: string Erlaubt: kurz, genauer, experte.
- **anzahl**: Stationen oder Fragen
- **sprachen**: vokabeln: z. B. Spanisch
- **stationen**: praesentation, museum: eigene Inhalte, etwa aus einem Dokument

*wirkt nur in L.E.O. · Zeitgrenze 4 Minuten · spricht das Ergebnis selbst*

## formel zeigen

Zeichnet Formeln und geometrische Körper live in die Mitte: Funktionen, Gleichungen in x und y, Polarkurven, Flächen z = f(x,y), Kurven und Flächen im Raum, dazu Würfel, Quader, Kugel, Halbkugel, Zylinder, Kegel, Torus, Pyramide, Prisma, Tetraeder, Oktaeder, Dodekaeder, Ikosaeder mit Maßen, Rauminhalt und Oberfläche. Offene Buchstaben bekommen einen Schieber. Nullstellen, Hoch- und Tiefpunkte und die Ableitung werden selbst berechnet.

- **formel**: Rechenschreibweise, z. B. „y = a·x² − 3“, „x² + y² = r²“, „r = 1 + cos(phi)“, „z = sin(x)·cos(y)“, „x = cos(t); y = sin(t); z = t/6“. Mehrere mit Strichpunkt trennen.
- **koerper**: statt einer Formel ein Körper Erlaubt: wuerfel, quader, kugel, halbkugel, zylinder, kegel, torus, pyramide, prisma, tetraeder, oktaeder, dodekaeder, ikosaeder.
- **werte**: Zahlen zu den Buchstaben, z. B. {"a":2}; beim Körper die Maße r, h, a, b, c, R, n
- **einheit**: Längeneinheit beim Körper, sonst cm
- **von**: linker Rand auf der x-Achse
- **bis**: rechter Rand
- **punkte**: Nullstellen, Hoch- und Tiefpunkte markieren
- **ableitung**: Ableitung dazu zeichnen
- **text**: ein bis zwei kurze Sätze, die du dazu sagst

*wirkt nur in L.E.O. · Zeitgrenze 2 Minuten · liegt auf dem Bildschirm*

## simulation zeigen

Bewegte Lehrmodelle in der Mitte, mit Schieber und Erklärtafel. Fertig gerechnet: schall, wasser (Interferenz), erdbeben, prisma, brechung, linse, regenbogen, planeten, kepler, pendel, doppelpendel, gekoppelt, feder, wurf, platten, wasserkreislauf, blut, erdaufbau. Aus deinen Daten: ursachen (verzweigtes Diagramm, das sich Stufe für Stufe entwickelt), kreislauf (Stationen und Ströme mit Schritten), schichten (Querschnitt). beleben lässt eine Sache nach echtem Bild schlagen, atmen, ausbrechen, drehen oder schwingen, vergleichen stellt zwei oder drei nebeneinander, jede in ihrem Takt. einstellen ändert den Schieber der stehenden Simulation.

- **art** (nötig): was gezeigt wird Erlaubt: schall, wasser, erdbeben, prisma, brechung, linse, regenbogen, planeten, kepler, pendel, doppelpendel, gekoppelt, feder, wurf, platten, wasserkreislauf, blut, erdaufbau, kreislauf, ursachen, schichten, labor, beleben, vergleichen, einstellen.
- **text**: ein bis zwei kurze Sätze, die du dazu sagst; bei ursachen, kreislauf und schichten stehen sie auch auf der Tafel
- **titel**: Überschrift
- **werte**: Startwerte: frequenz (Hz), entfernung (km), winkel (Grad), sonne (Grad über dem Horizont), laenge (m), tempo (m/s), puls, tage (je Sekunde), quellen, abstand, wellenlaenge (m), exzentrizitaet, radius; bei einstellen {"wert":Zahl}
- **bewegung**: platten: zusammen, auseinander, gebirge, vorbei; beleben und vergleichen: schlagen, atmen, ausbrechen, drehen, schwingen
- **was**: beleben: genau eine Sache, z. B. „menschliches Herz“
- **stationen**: ursachen, kreislauf: Kästen mit kurzem Namen
- **stroeme**: Pfeile zwischen den Stationen, von und nach mit deren Namen
- **schritte**: Erklärung Schritt für Schritt
- **schichten**: von oben nach unten oder von außen nach innen
- **rund**: Schichten als Kugelschnitt
- **dinge**: vergleichen: zwei oder drei Sachen
- **einheit**: Einheit der Mengen, Dicken oder Größen
- **quellen**: woher deine Zahlen stammen
- **stand**: Stand der Zahlen

*wirkt nur in L.E.O. · Zeitgrenze 3 Minuten · liegt auf dem Bildschirm*

## alles durchsuchen

Durchsucht alles Eigene des Nutzers nach Bedeutung: Gemerktes, frühere Gespräche, Aufgaben, Termine, Entscheidungen, Projekte, Kontakte, Mitteilungen, geladene Mails. Nimm es, wenn er etwas wiederfinden will oder wenn du etwas über ihn brauchst, das nicht in der Anweisung steht. Nicht für Fragen an die Welt.

- **suche** (nötig): Stichwörter, keine ganze Frage

*nur nachsehen · Zeitgrenze 90 Sekunden · liefert Angaben für die Antwort*

## ueberblick

Zeigt Eigenes des Nutzers groß in der Mitte und gibt dir die Daten: tag (Uhrbogen mit Terminen, Aufgaben, freien Lücken), plan (verteilt offene Aufgaben auf einen Tag, nur als Vorschlag), projekte (Fortschritt, offene Fehler), fristen (Verträge, Abgaben), gedaechtnis (Themen als Sternhaufen, mit suche), vorbereiten (Unterlagen zu einem Termin oder Gespräch, Name in suche).

- **art** (nötig): string Erlaubt: tag, plan, projekte, fristen, gedaechtnis, vorbereiten.
- **tag**: JJJJ-MM-TT, sonst heute
- **suche**: Stichwort, Termin oder Person

*wirkt nur in L.E.O. · Zeitgrenze 90 Sekunden · spricht das Ergebnis selbst*

## auftrag

Größere Recherche oder Ausarbeitung im Hintergrund: zerlegt sie in Schritte, fragt mehrere Quellen zugleich, meldet sich mit dem Ergebnis. Sendet, kauft und schaltet nichts. „quellen“ prüft eine Behauptung in drei unabhängigen Richtungen.

- **art** (nötig): Was Erlaubt: starten, quellen, stand, ergebnis, abbrechen, weiter.
- **text**: Der ganze Auftrag in einem Satz, ohne persönliche Daten

*darf nicht doppelt laufen · Zeitgrenze 60 Sekunden · spricht das Ergebnis selbst*

## umgang

Wie du sprichst und wer mithört. stimme: leiser oder kürzer nachts, in Terminen, bei Lärm, am Handy (text: „nachts leiser“); stumm geht nicht. gruppe: mehrere hören zu (text: Namen) oder „aus“. anruf_merken: jemand hat angerufen. anrufe: wen zurückrufen. fehler: was falsch war. untertitel: gesprochene Fremdsprache laufend als Text (text: Sprache). post: neue Mails nach Dringlichkeit.

- **art** (nötig): Was Erlaubt: stimme, gruppe, anruf_merken, anrufe, fehler, untertitel, post.
- **text**: Angabe dazu, bei anruf_merken der Anlass
- **name**: Wer angerufen hat
- **dringend**: Nur wenn der Nutzer es sagt

*wirkt nur in L.E.O. · Zeitgrenze 30 Sekunden · spricht das Ergebnis selbst*

## zahlen zeigen

Diagramm in der Mitte, mit Wertetafel. art: saeulen (Rangliste oder je Zeitraum), verlauf (Zeitreihe mit datum), anteile (Teile eines Ganzen), vergleich (vorher und nachher je Ding), matrix (Ideen nach nutzen und aufwand von 1 bis 10, daraus werden auf Wunsch Aufgaben), heatmap (reihe mal name), woche (Plan mit tag mo bis so, wert in Minuten), zeitachse (Ziele mit datum), abschnitte (Rennen mit Zwischenzeiten, wert in Sekunden, strecke in km). Nur echte Werte: vom Nutzer, aus einem Werkzeug oder eben im Netz gefunden; Fehlendes bleibt null. Keine Kalorien- oder Diätziele, keine Diagnosen.

- **art** (nötig): string Erlaubt: saeulen, verlauf, anteile, vergleich, matrix, heatmap, woche, zeitachse, abschnitte.
- **titel** (nötig): kurz
- **einheit**: z. B. kWh, €, min
- **herkunft** (nötig): netz: jede Zahl steht in einem Suchergebnis dieses Wortwechsels. schaetzung: deine Einschätzung, wird so beschriftet. Erlaubt: nutzer, netz, gerechnet, schaetzung, lehrmodell.
- **daten** (nötig): array
- **linie**: Vergleichs- oder Ziellinie
- **namen**: vergleich: die beiden Seiten
- **besser**: string Erlaubt: mehr, weniger.
- **text**: ein kurzer Satz für die Tafel
- **projekt**: matrix: Projekt für die Aufgaben
- **stand**: Stand der Zahlen
- **quellen**: array

*wirkt nur in L.E.O. · Zeitgrenze 2 Minuten · liegt auf dem Bildschirm*

## plan zeigen

Baupläne in der Mitte. grundriss: Räume mit Maßen in Metern eintragen und zeigen, auch aus einer Skizze oder einem Plan im Bild (x nach rechts, y nach unten, Ecke oben links; nur ablesbare Maße, nichts raten). geraete: Geräte mit Raum, Watt, Stunden am Tag. stimmung: Lichtstimmung zeigen, schaltet nichts. software: Aufbau eines Programms oder Datenflüsse in Schichten. projektraum: Stand eines Projekts mit Belegen. muskeln: Muskelgruppen einer Übung als Schema.

- **art** (nötig): string Erlaubt: grundriss, geraete, stimmung, software, projektraum, muskeln.
- **name**: Projekt, Übung, Stimmung oder Titel
- **ansicht**: string Erlaubt: plan, temperatur, strom, licht, wartung.
- **raeume**: array
- **ersetzen**: den alten Grundriss ganz ersetzen
- **ausSkizze**: boolean
- **geraete**: array
- **teile**: stimmung: Lampe oder Raum mit Prozent
- **schichten**: software: von oben (Oberfläche) nach unten (Daten)
- **verbindungen**: array

*wirkt nur in L.E.O. · Zeitgrenze 60 Sekunden · liegt auf dem Bildschirm*

## bedienen

Bedienung des Hologramms: Steuerung mit den Händen über die Kamera (nur, wenn der Nutzer das ausdrücklich will), Blick, Schaufenster, zweites Fenster, Ansicht für schräge Scheibe oder Pyramide, Clip von zehn Sekunden, Handschrift, Befehlsrad, Spiel zum Sortieren oder Verbinden, auseinanderziehen, wegwerfen.

- **art** (nötig): Was geschehen soll Erlaubt: haende, blick, schaufenster, kamera_aus, fenster, scheibe, pyramide, clip, handschrift, befehlsrad, sortieren, verbinden, auseinander, zusammen, wegwerfen, gesten.
- **thema**: nur bei sortieren und verbinden: worum es geht

*Wiederholen ist gewollt · Zeitgrenze 2 Minuten · spricht das Ergebnis selbst*

## gestalten

Gestaltung am Hologramm mit echten Bildern oder denen des Nutzers. logo: Schriftzug aus Lichtpunkten. palette: Farben der stehenden Sache ablesen oder eigene farben zeigen und anlegen. varianten: stehende Sache in anderen Farben oder stoffe nebeneinander. vorbilder: Produktidee, echte ähnliche Produkte (dinge) mit tabelle; sag, dass es Vorbilder sind. raum: Zimmer mit echten Möbeln in Varianten. ansichten: Sache oder Verpackung von mehreren Seiten. fotolehre, konzept: Bildaufbau am Foto, Raum aus der Skizze des Nutzers. schauplatz: Drehorte, vorher nachsehen. wesen: Fantasiewesen aus zwei oder drei echten Tieren. neues_bild: nur auf ausdrücklichen Wunsch, zeichnet Canva, kostet Guthaben, fragt selbst nach. Nie echte Personen.

- **art** (nötig): string Erlaubt: logo, palette, varianten, vorbilder, raum, ansichten, fotolehre, konzept, schauplatz, wesen, neues_bild.
- **name**: Wort, Sache oder Wesen; bei neues_bild, was zu sehen sein soll
- **zusatz**: zweite Zeile beim Logo
- **titel**: string
- **film**: string
- **farben**: array
- **stoffe**: array
- **dinge**: array
- **tabelle**: array
- **breite_m**: number
- **tiefe_m**: number
- **hoehe_m**: number
- **varianten**: array
- **teile**: array
- **orte**: array
- **quellen**: array
- **stand**: string

*wirkt nur in L.E.O. · Zeitgrenze 4 Minuten · liegt auf dem Bildschirm*

---

[Übersicht](https://github.com/hollfeldermaximilian-collab/maxi/blob/claude/intelligent-dirac-mwzjgz/apps/leo/handbuch/README.md)
