# Werkzeuge, Teil 4

Ein Werkzeug ist ein Handgriff, den das Modell auslösen darf. Name, Beschreibung und Angaben stehen hier so, wie das Modell sie sieht.

## mailverlauf

Ganze Mailverläufe: auswerten (worum, offene Fragen, Zusagen, letzter Stand), warten (meldet sich, wenn jemand bis zu einer Frist nicht antwortet, und legt einen Entwurf bereit; sendet nie), ausstehend (worauf gewartet wird), unbeantwortet (eigene Mails ohne Antwort), nachfragen (Entwurf zum Nachhaken), entwurf_ablegen (den offenen Mailentwurf im Postfach speichern), archivieren (fragt vorher).

- **aktion** (nötig): string Erlaubt: auswerten, warten, ausstehend, unbeantwortet, nachfragen, entwurf_ablegen, archivieren.
- **wer**: Name oder Adresse des anderen
- **thema**: Stichwort aus dem Betreff
- **bis**: Bei warten: die Frist in den Worten des Nutzers

*wirkt nur in L.E.O. · Zeitgrenze 2 Minuten · spricht das Ergebnis selbst · nur Mac*

## pc profil

Startprofile auf dem Rechner des Nutzers: gemerkte Programme öffnen und ihre Fenster an gemerkte Plätze legen. merken hält fest, was gerade offen ist, nur auf ausdrücklichen Wunsch. Sag nur, was zurückkommt.

- **aktion** (nötig): string Erlaubt: starten, merken, zeigen, loeschen.
- **name**: string

*wirkt nur in L.E.O. · Zeitgrenze 3 Minuten · spricht das Ergebnis selbst · nur Mac und PC*

## pc spielstand

Spielstände, Spielzeit und Einstellungen je installiertem Spiel auf dem Rechner des Nutzers. sichern: Kopie anlegen. liste: gesicherte Stände. zurueck: Stand zurückholen, fragt den Nutzer selbst. spielzeit: gezählte Zeit. einstellung: was beim Start dieses Spiels gelten soll, als Satz in text, nur auf ausdrücklichen Wunsch. Sag nur, was zurückkommt.

- **aktion** (nötig): string Erlaubt: sichern, liste, zurueck, spielzeit, einstellung.
- **spiel**: string
- **text**: Zeitraum, Tag oder Einstellung

*wirkt nur in L.E.O. · Zeitgrenze 3 Minuten · spricht das Ergebnis selbst · nur Mac und PC*

## wochenrueckblick

Rückblick auf eine Woche aus Kalender, Aufgaben und Protokoll: Termine, Erledigtes, Liegengebliebenes, Hinausgegangenes. Nur echte Zahlen.

- **woche**: string Erlaubt: diese, letzte, vorletzte.

*wirkt nur in L.E.O. · Zeitgrenze 2 Minuten · spricht das Ergebnis selbst*

## befristet merken

Merkt etwas nur bis zu einem Zeitpunkt; danach verschwindet es von selbst. Nur, wenn der Nutzer ein Ende nennt. bis als JJJJ-MM-TT oder JJJJ-MM-TTTHH:MM.

- **text** (nötig): string
- **bis** (nötig): string

*darf nicht doppelt laufen · Zeitgrenze 30 Sekunden · spricht das Ergebnis selbst*

## checkliste

Wiederverwendbare Checklisten des Nutzers. anlegen (name, punkte), zeigen, abhaken und dazu und streichen (name, punkte), zuruecksetzen, packliste (satz mit Ziel, Dauer, Abreise, Art; das Wetter holt die App selbst). Nicht für Einkauf und einzelne Aufgaben.

- **aktion** (nötig): string Erlaubt: anlegen, zeigen, abhaken, dazu, streichen, zuruecksetzen, packliste.
- **name**: string
- **punkte**: array
- **satz**: string

*wirkt nur in L.E.O. · Zeitgrenze 2 Minuten · spricht das Ergebnis selbst*

## seite merken

Merkt eine Webadresse samt Titel, findet und öffnet gemerkte Seiten. Nur Adressen, die der Nutzer nennt oder die gerade gezeigt wurden, nie erfundene.

- **aktion** (nötig): string Erlaubt: merken, suchen, oeffnen.
- **adresse**: string
- **name**: string

*darf nicht doppelt laufen · Zeitgrenze 90 Sekunden · spricht das Ergebnis selbst*

## playlist

Bearbeitet die eigenen Spotify-Playlists. dazu, raus (titel), schieben (titel, ziel: anfang, ende, platz 3, vor X), sortieren (nach: Tempo, Titel, Künstler, Album, Länge; umgekehrt), doppelte, zeigen, liste, umbenennen (neu), anlegen (neu). Rückfragen stellt das Werkzeug selbst.

- **aktion** (nötig): string Erlaubt: dazu, raus, schieben, sortieren, doppelte, zeigen, liste, umbenennen, anlegen.
- **name**: Name der Playlist
- **titel**: array
- **ziel**: string
- **nach**: string
- **umgekehrt**: boolean
- **neu**: string

*darf nicht doppelt laufen · Zeitgrenze 5 Minuten · spricht das Ergebnis selbst*

## post ueberwachen

Achtet im verbundenen Postfach auf eine bestimmte Mail eines Absenders, prüft ihren Inhalt und meldet sich genau einmal, auch nach Neustart oder Schlaf. Antwortet nie selbst. Ist die App beendet oder der Rechner aus, läuft nichts; danach holt es nach.

- **aktion** (nötig): string Erlaubt: starten, zeigen, beenden.
- **absender**: Name oder Mailadresse, nie geraten; fehlt er, frag danach
- **ereignis**: was eintreten soll, in den Worten des Nutzers, etwa „Vodafone meine Kündigung bestätigt“
- **bis**: JJJJ-MM-TT, nur wenn genannt

*darf nicht doppelt laufen · Zeitgrenze 2 Minuten · spricht das Ergebnis selbst · nur Mac*

## arbeitsliste

Die verbindliche Liste dessen, was du für den Nutzer ausarbeitest (Flug, Reise, Logo, Trainingsplan, Präsentation, anderes). stand: nachsehen. anlegen: etwas, das mehr als diese eine Antwort braucht. aendern: genau ein feld eines Eintrags, nur wenn der Nutzer es gesagt hat. ergebnis: mit beleg, woran man sieht, dass es fertig ist. streichen. Nicht für seine eigenen To-dos.

- **tun** (nötig): string Erlaubt: stand, anlegen, aendern, ergebnis, streichen.
- **nr**: integer
- **art**: string Erlaubt: reise, logo, training, praesentation, allgemein.
- **text**: Anlegen: was verlangt ist, mit allen Angaben wörtlich. Ergebnis: kurz, was vorliegt
- **projekt**: string
- **feld**: string Erlaubt: ziel, start, budget, datum, personen, naechte, stil, farben, name, tage, minuten, thema, folien, projekt.
- **wert**: der neue Wert, wie der Nutzer ihn nannte
- **beleg**: Datei, Werkzeugmeldung oder Bestätigung des Nutzers

*darf nicht doppelt laufen · Zeitgrenze 90 Sekunden · liefert Angaben für die Antwort*

## gemeinsames gedaechtnis

Dasselbe Gedächtnis auf Mac und PC, verschlüsselt über einen Cloud-Ordner des Nutzers. Das Kennwort kennst du nicht; es erscheint nur in einem Fenster des Systems.

- **aktion** (nötig): string Erlaubt: stand, einrichten, abgleichen, ausschalten.

*darf nicht doppelt laufen · Zeitgrenze 90 Sekunden · liefert Angaben für die Antwort · nur Mac und PC*

## bilder zeigen

Moodboard: hängt echte Fotos aus dem Netz in die Mitte, jedes aus einem anderen Blickwinkel. Nur wenn er Bilder, Fotos oder ein Moodboard sehen will; sonst nimm das Hologramm. Nie für Privates.

- **sache** (nötig): Genauer Name der Sache, des Orts oder der Stimmung
- **ansichten**: Nur wenn er bestimmte Ansichten oder Teile will
- **mehr**: Das hängende Moodboard ergänzen

*wirkt nur in L.E.O. · Zeitgrenze 2 Minuten · liegt auf dem Bildschirm*

## dienst oeffnen

Öffnet einen Dienst im Netz oder legt den Link bereit.

- **dienst** (nötig): Dienst Erlaubt: karten, route, google, youtube, spotify, netflix, amazon, wikipedia, bahn, instagram, tiktok, ebay, maps, tagesschau, gmail, whatsapp, telegram, disney, prime, twitch, github, paypal, dhl, kleinanzeigen, kicker, kalender, icloud, discord, x, reddit, steam, zalando, lieferando, booking, canva, chefkoch, wetter.
- **suche**: Suchbegriff oder Ziel

*wirkt nur in L.E.O. · Zeitgrenze 30 Sekunden · spricht das Ergebnis selbst*

## datei speichern

Legt eine Datei zum Sichern bereit, etwa eine Tabelle als csv oder einen Text.

- **dateiname** (nötig): mit Endung txt, md, csv, json, html oder ics
- **inhalt** (nötig): Vollständiger Inhalt

*darf nicht doppelt laufen · Zeitgrenze 60 Sekunden · spricht das Ergebnis selbst*

## einstellung aendern

Ändert eine Einstellung von L.E.O. oder den Arbeitsmodus auf Wunsch des Nutzers. Freigaben gehören nicht dazu.

- **einstellung** (nötig): Welche Erlaubt: name, anrede, duzen, alter, land, lebenssituation, interessen, ton, wohnort, tempo, antwortlaenge, humor, signaltoene, tagesbericht, modus.
- **wert** (nötig): Neuer Wert, bei modus: normal, arbeit, fokus, lernen, training, reise, besprechung, privat, urlaub, schlaf, notfall, einsatz, klartext, gegenmeinung, simulation, rolle_aus

*wirkt nur in L.E.O. · Zeitgrenze 30 Sekunden · spricht das Ergebnis selbst*

## ansicht zeigen

Öffnet eine Übersicht auf dem Bildschirm.

- **ansicht** (nötig): Welche Erlaubt: Zentrale, Chat, Heute, Plan, Kontakte, Gedächtnis, Mitteilungen, Dienste, Einstellungen, Routinen, Verbindungen, Protokoll.

*wirkt nur in L.E.O. · Zeitgrenze 30 Sekunden · liegt auf dem Bildschirm*

## vergleichen

Zwei bis fünf sichtbare Dinge zugleich als Hologramm, jedes aus einem echten Bild. art groesse: im wahren Größenverhältnis auf einer Standfläche (Mensch, Turm, Dinosaurier …); hoehe_m ist die sichtbare Höhe in Metern und muss belegt sein, bei Unsicherem vorher nachsehen. art reihe: gleich groß nebeneinander, etwa Produkte, gern mit tabelle (erste Zeile Kopf: Merkmal und Namen; Unbekanntes null). art kreis: die erste Sache in der Mitte, die übrigen klein darum, etwa Zutaten oder Duftnoten.

- **art** (nötig): string Erlaubt: groesse, reihe, kreis.
- **dinge** (nötig): array
- **titel**: string
- **tabelle**: array
- **quellen**: array
- **stand**: Datum der Angaben

*wirkt nur in L.E.O. · Zeitgrenze 4 Minuten · liegt auf dem Bildschirm · nur Browser*

---

[Übersicht](https://github.com/hollfeldermaximilian-collab/maxi/blob/claude/intelligent-dirac-mwzjgz/apps/leo/handbuch/README.md)
