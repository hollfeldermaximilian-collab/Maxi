# Werkzeuge, Teil 1

Ein Werkzeug ist ein Handgriff, den das Modell auslösen darf. Name, Beschreibung und Angaben stehen hier so, wie das Modell sie sieht.

## befehl ausfuehren

Führt einen festen Befehl aus, so formuliert, wie der Nutzer ihn sagen würde. Dafür nehmen: Timer, Wecker, Stoppuhr, Wochentage, Feiertage, Weltzeit, exaktes Rechnen und Umrechnen, Listen vorlesen, Tagesbericht, „Was zählt heute“, „Was empfiehlst du mir heute“, „Beantworte meine Mails“, Protokoll, Übersetzen und Dolmetschen, auch für Dritte, Mitschrift, Atemübung, Anrufreihen, Anruf oder Nachricht zu einer Uhrzeit, Firmennummer suchen und anrufen, Auskunft, was gesendet wurde.

- **befehl** (nötig): z. B. „Timer Nudeln auf neun Minuten“, „17 Prozent von 349“, „Sag ihm auf Spanisch, dass …“

*Wiederholen ist gewollt · Zeitgrenze 3 Minuten · spricht das Ergebnis selbst*

## anrufen

Ruft jemanden an, der Nutzer spricht selbst.

- **name**: Name
- **nummer**: Nummer
- **weg**: Standard telefon Erlaubt: telefon, facetime, whatsapp.

*darf nicht doppelt laufen · Freigabe: anruf · Zeitgrenze 60 Sekunden · spricht das Ergebnis selbst*

## telefonat

L.E.O. spricht selbst am Telefon: vereinbart einen Termin oder richtet etwas aus. Das Telefon liegt dabei auf Lautsprecher neben dem Gerät.

- **name** (nötig): Wen
- **zweck** (nötig): Was Erlaubt: termin, ausrichten.
- **auftrag** (nötig): Bei termin: was, Zeitraum, Uhrzeiten, Dauer. Bei ausrichten: Sätze von L.E.O. an die Person

*darf nicht doppelt laufen · Freigabe: anruf · Zeitgrenze 30 Minuten · spricht das Ergebnis selbst*

## nachricht schreiben

Setzt eine WhatsApp oder SMS auf. An den Nutzer selbst mit name „mich“.

- **name**: Name
- **nummer**: Nummer
- **text** (nötig): Text
- **weg**: Standard whatsapp Erlaubt: whatsapp, sms.

*darf nicht doppelt laufen · Freigabe: nachricht · Zeitgrenze 60 Sekunden · spricht das Ergebnis selbst*

## email schreiben

Setzt eine E-Mail auf, mit Anrede und Gruß.

- **an**: Name oder Adresse
- **betreff** (nötig): Betreff
- **text** (nötig): Text

*darf nicht doppelt laufen · Freigabe: mail · Zeitgrenze 90 Sekunden · spricht das Ergebnis selbst*

## schreiben aufsetzen

Setzt ein Schreiben auf: Kündigung, Reklamation, Bewerbung, Antrag, Rede, Bericht, Lernplan. Fehlende Angaben als [Platzhalter].

- **titel** (nötig): Titel
- **text** (nötig): Vollständiger Text

*darf nicht doppelt laufen · Zeitgrenze 60 Sekunden · spricht das Ergebnis selbst*

## kalender

Termine lesen, freie Zeiten finden, eintragen, verschieben, absagen. Vorlieben und Puffer werden geprüft.

- **aktion** (nötig): Was Erlaubt: lesen, frei, eintragen, verschieben, absagen.
- **titel**: Titel
- **beginn**: Ortszeit JJJJ-MM-TTTHH:MM; ganztägig, bei lesen und frei nur JJJJ-MM-TT
- **ende**: letzter Tag JJJJ-MM-TT, bei lesen und frei
- **dauer_minuten**: integer
- **ort**: Ort
- **nummer**: aus TERMINE, bei verschieben und absagen

*darf nicht doppelt laufen · Zeitgrenze 90 Sekunden · spricht das Ergebnis selbst*

## erinnerung stellen

Erinnerung, Timer oder Wecker. Genau eines von in_minuten oder zeitpunkt.

- **text** (nötig): Woran
- **in_minuten**: number
- **zeitpunkt**: Ortszeit JJJJ-MM-TTTHH:MM
- **art**: Standard erinnerung Erlaubt: erinnerung, timer, wecker.

*darf nicht doppelt laufen · Zeitgrenze 30 Sekunden · spricht das Ergebnis selbst*

## aufgaben anlegen

Legt Aufgaben an, auch Teilschritte eines Projekts oder die Einkaufsliste (projekt Einkauf).

- **projekt**: Projektname, leer wenn keines
- **aufgaben** (nötig): array

*darf nicht doppelt laufen · Zeitgrenze 30 Sekunden · spricht das Ergebnis selbst*

## frist eintragen

Merkt alles mit Datum: Vertrag, Rechnung, Versicherung, TÜV, Ausweis, Garantie, Rückgabe, Mitgliedschaft, Geburtstag, Abgabe. L.E.O. meldet sich rechtzeitig.

- **art** (nötig): Art Erlaubt: Termin, Vertrag, Rechnung, Versicherung, Fahrzeug, Ausweis, Garantie, Rückgabe, Mitgliedschaft, Geburtstag, Abgabe, Wartung, Sonstiges.
- **name** (nötig): Bezeichnung
- **datum** (nötig): JJJJ-MM-TT, bei Verträgen der letzte Kündigungstag

*darf nicht doppelt laufen · Zeitgrenze 30 Sekunden · spricht das Ergebnis selbst*

## routine anlegen

Legt einen wiederkehrenden Auftrag an. Nach außen wirkt eine Routine nie.

- **auftrag** (nötig): z. B. Lagebericht
- **uhrzeit** (nötig): HH:MM
- **tage**: Tage Erlaubt: alle, werktags, wochenende, montag, dienstag, mittwoch, donnerstag, freitag, samstag, sonntag.
- **art**: auftrag: L.E.O. führt aus. erinnerung oder wecker: klingelt Erlaubt: auftrag, erinnerung, wecker.

*darf nicht doppelt laufen · Zeitgrenze 30 Sekunden · spricht das Ergebnis selbst*

## eintrag aendern

Ändert, erledigt oder löscht einen Eintrag nach seiner Nummer. Löschen nur auf ausdrücklichen Wunsch.

- **liste** (nötig): Liste Erlaubt: aufgaben, termine, erinnerungen, gedaechtnis, vorlieben, routinen, entscheidungen, projekte, gewohnheiten.
- **nummer** (nötig): integer
- **aktion** (nötig): Was Erlaubt: aendern, erledigen, loeschen.
- **text**: Neuer Text
- **zeitpunkt**: JJJJ-MM-TT oder JJJJ-MM-TTTHH:MM

*wirkt nur in L.E.O. · Zeitgrenze 90 Sekunden · spricht das Ergebnis selbst*

## kontakt speichern

Speichert Name, Nummer oder Mailadresse.

- **name** (nötig): Name
- **nummer**: Nummer
- **mail**: Mailadresse
- **spitzname**: z. B. Papa

*darf nicht doppelt laufen · Zeitgrenze 30 Sekunden · spricht das Ergebnis selbst*

## merken

Merkt sich dauerhaft etwas. Ruf es von selbst, sobald der Nutzer von sich erzählt: Person, Menschen, Arbeit, Gewohnheiten, Vorhaben, Vorlieben für Termine, Entscheidungen mit Grund.

- **art** (nötig): Was Erlaubt: tatsache, vorliebe, entscheidung.
- **text** (nötig): Kurzer Satz in seinen Worten: „Ich …“ oder „Meine Schwester …“
- **thema**: Stichwort, z. B. „wohnort“ oder „auto“. Gleiches Thema ersetzt den alten Eintrag
- **sicher** (nötig): true nur, wenn der Nutzer es selbst gesagt hat; false bei einer Vermutung
- **grund**: Bei Entscheidungen: warum
- **alternativen**: Was sonst möglich war

*darf nicht doppelt laufen · Zeitgrenze 30 Sekunden · spricht das Ergebnis selbst*

## projekt gewohnheit

Legt ein Projekt oder eine Gewohnheit an oder bringt sie auf den neuen Stand. Bestehendes wird über den Namen gefunden, nur Genanntes ändert sich.

- **art** (nötig): Was Erlaubt: projekt, gewohnheit.
- **name** (nötig): Name
- **ziel**: Projekt: das Ziel. Gewohnheit: wie oft, z. B. „3 mal pro Woche“
- **frist**: JJJJ-MM-TT
- **naechster_schritt**: Nächster Schritt
- **status**: z. B. läuft, wartet, erledigt
- **heute_erledigt**: Gewohnheit: heute gemacht

*darf nicht doppelt laufen · Zeitgrenze 30 Sekunden · spricht das Ergebnis selbst*

## chat durchsuchen

Findet, was früher im Chat gesagt wurde.

- **suche**: Stichworte, leer für alles im Zeitraum
- **von**: JJJJ-MM-TT
- **bis**: JJJJ-MM-TT, einschließlich

*nur nachsehen · Zeitgrenze 45 Sekunden · liefert Angaben für die Antwort*

## im netz suchen

Deine Websuche. Für alles, was du nicht sicher weißt oder was sich ändert: Firmen, Personen, Orte, Produkte, Preise, Webseiten, Nachrichten.

- **frage** (nötig): Vollständige Suchfrage ohne private Angaben

*nur nachsehen · Zeitgrenze 2 Minuten · liefert Angaben für die Antwort*

## vergleich zeigen

Zeigt eine kleine Rangliste. Nur Zahlen, die eben gefunden wurden.

- **titel** (nötig): Titel
- **einheit** (nötig): Einheit, z. B. Punkte
- **stand** (nötig): Stand der Zahlen
- **plaetze** (nötig): array

*wirkt nur in L.E.O. · Zeitgrenze 30 Sekunden · liegt auf dem Bildschirm*

## gruendlich pruefen

Durchdenkt eine verwickelte Frage aus bis zu drei Blickwinkeln zugleich. Nur, wenn viel daran hängt, es dauert länger.

- **frage** (nötig): Aufgabe mit allen nötigen Angaben, nichts darüber hinaus
- **blickwinkel** (nötig): array

*wirkt nur in L.E.O. · Zeitgrenze 5 Minuten · liefert Angaben für die Antwort*

## musik

Steuert die Musik.

- **aktion** (nötig): Was Erlaubt: spielen, warteschlange, pause, weiter, naechstes, vorheriges, lautstaerke, lauter, leiser, was_laeuft, speichern, playlist, schlaftimer, zufall_an, zufall_aus, geraet.
- **suche**: Titel, Künstler, Stimmung oder Gerät
- **wert**: Prozent oder Minuten

*Wiederholen ist gewollt · Freigabe: musik · Zeitgrenze 60 Sekunden · spricht das Ergebnis selbst*

## server und konten

Liest oder steuert die eigenen Server bei Nexthosting und liest die Zahlen des eigenen TikTok- oder Instagram-Kontos. Ändern fragt vorher nach.

- **aktion** (nötig): Was Erlaubt: ueberblick, auslastung, spieler, stoerungen, sicherungen, domains, domains_pruefen, starten, stoppen, neustarten, sichern, tiktok, instagram.
- **name**: Name des Servers, falls genannt

*darf nicht doppelt laufen · Freigabe: server · Zeitgrenze 2 Minuten · spricht das Ergebnis selbst*

---

[Übersicht](https://github.com/hollfeldermaximilian-collab/maxi/blob/claude/intelligent-dirac-mwzjgz/apps/leo/handbuch/README.md)
