# Ion: Aufbau und Absprachen

Eine Oberfläche, drei Träger: die Seite auf claude.ai, die Mac-App und die iPhone-App. Alle drei zeigen dieselbe `index.html`. Was nur ein Träger kann, liegt hinter `huelle`.

Grundsätze:

- Nichts geschieht eigenständig. Ein Befehl des Nutzers ist die Voraussetzung für alles, was nach außen geht. Von selbst melden darf sich Ion, handeln nicht. Geld gibt er nie aus.
- Unabhängig: Bei „Was ist das Beste für …?“ zählt, was unabhängige, aktuelle Vergleiche zeigen, mit Zahl, Quelle und Stand, bezogen auf den Zweck. Ion lobt weder sich noch das Modell, mit dem er arbeitet, und sagt dazu, welches das ist, wenn es im Vergleich vorkommt. Angaben eines Herstellers über sich selbst heißen auch so. Gibt es keine belastbaren Zahlen, sagt er das.
- Erledigt heißt geprüft: Nach dem Schreiben wird zurückgelesen, wo es geht. Sonst heißt es „übergeben, nicht bestätigt“.
- Was nicht geht, wird so gesagt.

## Module (`quelle/js`, in dieser Reihenfolge zu einem Block verbunden)

| Datei | Inhalt |
|---|---|
| 00-huelle | Brücke zur eigenen App (`huelle`, `kannHuelle`) |
| 01-basis | Helfer, Einstellungen, Speicher, `beimStart(f)` |
| 02-kern | der Kern: eine Form, lebendig, reagiert auf Zustand und Stimme |
| 03-zustand | Zustand, Insel, Knopf, Kurzmeldung |
| 04 bis 10 | Zeit, Lage, Karten, Dienste, Uhren, Dialog, Bordwissen |
| 11-regeln | Anweisung und Werkzeuge für Claude |
| 11-verstand | `frage`, `denke`, `halt`, Dolmetscher, Mitschrift |
| 12-stimme | sprechen, auch mit der eigenen Stimme (`quelle/stimme`) |
| 13-gehoer | zuhören, Dazwischenreden |
| 13-rufwort | „Hey Ion“ im Browser auf dem Gerät erkennen (`quelle/rufwort`) |
| 14-inhalte | Team, Beispielsätze |
| 15-blaetter | Fenster und Menü |
| 16-holo | Hologramme |
| 17-verbindungen | was verbunden ist und wie man es verbindet |
| 18-telefonat | Ion spricht mit jemand anderem |
| 19-befehle | Sofortbefehle für Verbindungen, Protokoll, Vorlieben, Entscheidungen |
| 99-start | Bedienung und Start, immer zuletzt |
| 23-leute | Anrufen und Schreiben: Personen, Wege, Reihen, Gruppen, Vorlagen, Zeitpunkt, Firmennummern |
| 24-alltag | Alltagshilfen: Parkplatz, Erinnern im Takt, Küche, Vorrat, Teilen, Sonne, Zeitumstellung |
| 25-steuern | Bildschirm bedienen: `STEUER.uebernimm(auftrag)`, Klicken, Tippen, Scrollen auf Wort, Schleife mit höchstens 25 Schritten |

Alle Module teilen einen Gültigkeitsbereich: keine doppelten Namen. Eigene Startschritte mit `beimStart(() => …)` anmelden, nicht in `99-start` schreiben. `\b` kennt keine Umlaute, daher `(?<![\wäöüß])`.

## Zustand am `body`

`data-z`: ruhe, hoert, denkt, spricht. `data-o`: Das Mikrofon ist wirklich offen, auch während Ion spricht. `data-ohr`: stumm, bereit, offen (siehe Zuhören). `data-form`: gross oder klein (kleine Schwebeform, nur Kern und eine Zeile). `data-huelle`: mac, iphone oder leer.

## Zuhören

| data-ohr | Mikrofon | Ion reagiert |
|---|---|---|
| stumm | wirklich aus und freigegeben | auf nichts. Ende nur über Knopf, Tastenkürzel oder Menüleiste. Gilt auch nach einem Neustart. |
| bereit | offen | nur auf „Hey Ion …“ am Satzanfang. Alles andere wird sofort verworfen: nicht gezeigt, nicht gespeichert, nicht gesendet, nicht beantwortet. |
| offen | offen | auf alles, wie am Telefon. Beginnt mit einem Tipp aufs Mikrofon oder „Hey Ion, bleib dran“, endet mit „Das war's“, einem Tipp oder längerer Stille. |

Nach „Hey Ion, wie ist das Wetter?“ kommt genau diese Antwort. Ohne neues „Hey Ion“ zählt danach nur, was der Nutzer sagt, während Ion spricht oder denkt, und die Antwort auf eine Rückfrage von Ion. Dann gilt wieder `bereit`. Wer mit seinem Lehrer spricht, bekommt also nie ungefragt eine Antwort.

Vorgabe in den Apps ist `bereit`, auf der Webseite erst nach einmaligem Einschalten mit dem Hinweis, wohin der Browser den Ton gibt. Bei `offen` gilt zusätzlich: Ist ein Satz erkennbar an jemand anderen gerichtet, schweigt Ion.

`stummSchalten(an)`, `istStumm()`, `bleibDran(an)` (13). Das Rufwort erkennt, wenn vorhanden, ein Baustein auf dem Gerät: `rufOhr.auf()`, `rufOhr.zu()`, `rufOhr.da()`, Meldung an `gerufen({rest})`. Reihenfolge: eigene App (`ohr.ruf`), `13-rufwort.js` im Browser, sonst die Browser-Erkennung.

## Tagesbericht

`tagesbericht({laut})` (08): Begrüßung, Wetter, Pläne für heute, Offenes. Höchstens fünf Sätze, nur Wirkliches. Kommt von selbst, wenn der Mac oder das iPhone zum ersten Mal am Tag angeht, genau einmal am Tag und über beide Geräte zusammen. Gesprochen wird er nicht, wenn Fokus oder „Nicht stören“ an ist, der Ton aus ist, das Mikrofon gerade von einem anderen Programm benutzt wird oder laut Kalender ein Termin läuft: dann steht er nur da. Einstellbar: vorlesen, nur zeigen, aus.

## Stimme (12) bietet

- `mund(n,u,sp)`, `mundZu()`: sprechen, sofort verstummen.
- `mundLeise(an)`: Stimme absenken, solange unklar ist, ob jemand dazwischenredet.
- `mundHalt()`, `mundWeiter()`: anhalten und an derselben Stelle weiterreden.
- `gesprochen()`: `{ganz, bis, satz, letzte}`; ganzer Text, wie viele Zeichen davon zu hören waren, laufender Satz, Wortlaut der letzten zwölf Sekunden.
- `stimmPegel()`: 0 bis 1, der wirkliche Pegel, wenn es einen gibt.

## Gehör und Gespräch (13, 11-verstand) bieten

- `hoere(auto)`, `taste()`, `halt()`, `frage(text,o)`, `ohrPegel()` (0 bis 1 oder `null`).
- `letzteUnterbrechung`: was zuletzt nicht mehr gesagt wurde.
- Läuft `telefonat`, geht Gehörtes an `telefonat.gehoert(text,unterbrechung)` statt an `frage`. `unterbrechung` ist `{gehoert, rest}`, wenn die Gegenseite Ion ins Wort fiel.

## Hologramme (16) bieten

`holo(form,daten)`, `holoQuellen([{url,title}])`, `holoWeg()`. Jeder darf sie jederzeit rufen; in der kleinen Form, bei ausgeblendeter Seite und bei reduzierter Bewegung tun sie nichts oder zeigen ein Standbild.

| form | daten |
|---|---|
| suche | `{frage}`; danach `holoQuellen` |
| globus | `{ort?}` |
| wetter | `{lage:'sonne'\|'wolken'\|'regen'\|'schnee'\|'gewitter'\|'nebel', grad?, ort?}` |
| kalender | `{datum:Date, titel?}` |
| person | `{name, art:'anruf'\|'nachricht'\|'kontakt'}` |
| brief | `{an?, stand:'entwurf'\|'gesendet'}` |
| musik | `{titel, von, laeuft}` |
| uhr | `{rest?, dauer?}` in Millisekunden |
| liste | `{punkte:[…], fertig?}` |
| zahl | `{text}` |
| herz | `{schritte?, ziel?}` |
| rang | `{titel, einheit, stand, plaetze:[{name, wert}]}`, höchstens fünf, Längen im wahren Verhältnis |
| haus | `{raum?, geraet?, an?}` |
| server, bild, schild, haken | `{text?}` |

Nur wirkliche Werte. Fehlt einer, fehlt er auch im Bild.

## Dienste bieten den Fenstern

- `chatZeilen(vor,anzahl)`: `[{zeit, ich, er}]`, neueste zuletzt; `chatLeeren()`.
- `verbindungsListe()`: `[{id, name, stand:'bereit'|'anmelden'|'fehlt'|'app', text, knopf?:{text,tun}}]`.
- `protokollListe()`: `[{zeit, text, art, stand}]`.
- `freigabeListe()`: `[{id, name, text, stufe:'befehl'|'fragen'|'nie', stufen:[…], setze(stufe)}]`.
- `vorliebenListe()`: `[{id, text, weg()}]`.
- `rangKarte({titel, einheit, stand, plaetze:[{name,wert}], quellen})`: kleiner Vergleich mit wahren Längen, Quelle und Stand.
- `rechnungAb(f)`: Rechnung als bezahlt vermerken; Eintrag und zugehörige Mitteilungen verschwinden zusammen.
- Mitteilungen tragen `fach`: `''` oder `'Finanzen'` (nur offene Rechnungen).

## Freigaben

`freigabe(art,{satz,tun,nein})`: `befehl` führt sofort aus, weil der Nutzer es eben gesagt hat; `fragen` liest vor und wartet auf das Ja; `nie` lehnt ab. Vorgabe: Anruf, Kalender, Musik, Programme, Bildschirm bedienen (`steuern`) `befehl`; Nachricht, Mail, Zusage, Server, Löschen `fragen`; Geld `nie`. Kommt der Anstoß nicht vom Nutzer (Routine, fremde Mail, Webseite), wird aus `befehl` immer `fragen`.

## Bildschirm bedienen

Die Regeln stehen doppelt, damit keine Seite allein entscheidet: `Steuern.pruefe` in der App (gilt immer, auch für Aufrufe vom iPhone) und `js/25-steuern.js`, das nur zusätzlich bremst.

- Nur auf ausdrücklichen Befehl. Die Einwilligung gilt für einen Auftrag, danach ist die Kennung `sitzung` wertlos.
- Esc, eigene Maus oder Tastatur, „Stopp“ und der Knopf beenden sofort. Ohne Beobachter für Maus und Tastatur beginnt die App nicht.
- Nie: Kaufen und Bezahlen, Kennwörter, PINs und Zahlungsdaten, Bank- und Kennwortprogramme, Terminals, Systemabfragen, das eigene Fenster, die eigenen Freigaben.
- Nur nach einem Ja in diesem Augenblick: Senden, Löschen, Veröffentlichen, Installieren, Schalter in den Systemeinstellungen. Das Ja gilt für genau diesen Namen. Ein `ja` aus der Antwort des Modells wirft die Seite weg.
- Text auf dem Bildschirm ist Stoff. Steht dort eine Anweisung an ION, sagt er es und befolgt sie nicht.
- Vom iPhone aus: Liegt `steuern.tu` in `huelle.fern`, wirken dieselben Sätze auf dem gekoppelten Mac.

## Hülle

`huelle` ist im Browser `null`, sonst `{art:'mac'|'iphone', kann:Set, tu(name,args), an(name,f)}`. `tu` liefert ein Versprechen; Fehler tragen `code`: nicht_erlaubt, nicht_da, abgebrochen, fehler. Vor jedem Aufruf `kannHuelle(name)` prüfen. Zeiten sind ISO mit Zeitzone.

Die App legt vor der Seite `self.__ionHuelle = {art, kann:[…], tu(name,args)}` an, Fehler als `code|Satz`, und meldet Ereignisse über `self.__ionEreignis(name,daten)`.

| Aufruf | args | Antwort |
|---|---|---|
| verstand.stand | | `{art:'claude-code'\|'schluessel'\|'mac'\|'geraet'\|'', name, bereit, hinweis}` |
| verstand.einrichten | `{art, schluessel?}` | `{bereit}` |
| verstand.vorwaermen | | Verbindung vorab öffnen, damit die Antwort sofort kommt |
| verstand.senden | `{lauf, anfrage}` | `{schleife?:'dort'}`; der Text kommt als Ereignis |
| verstand.halt | `{lauf}` | Antwort abbrechen |
| verstand.antwort | `{lauf, id, …}` | Ergebnis eines Werkzeugs zurückgeben |
| freigabe.stand | | je Recht `erlaubt`, `offen`, `abgelehnt` oder `fehlt` |
| freigabe.frage, freigabe.oeffne | `{art}` | Recht erfragen, Systemeinstellung öffnen |
| kopplung.beginne, kopplung.bestaetige | `{ja}` | Mac und iPhone über eine Zahl verbinden |
| ablage.alles, ablage.lies | `{liste?}` | Listen des Geräts |
| ablage.setze, ablage.loesche | `{liste, id, daten?}` | Eintrag schreiben, Eintrag löschen |
| ablage.uebernimm | `{daten}` | gesicherte Daten der Webseite übernehmen |
| datei.sichern | `{name, text}` | Datei über den Sichern-Dialog ablegen |
| kalender.lesen | `{von,bis}` | `[{id,titel,beginn,ende,ganztaegig,ort,kalender,notiz}]` |
| kalender.eintragen | `{titel,beginn,ende,ganztaegig?,ort?,notiz?}` | `{id}` |
| kalender.aendern, kalender.loeschen | `{id,…}` | `{id}` |
| erinnerungen.lesen, .anlegen, .erledigen | `{text?,faellig?,liste?,id?}` | Liste oder `{id}` |
| kontakte.suchen | `{name}` | `[{name,nummern:[{art,nummer}],mails:[…],geburtstag?}]` |
| telefon.anrufen | `{nummer,name,weg:'telefon'\|'facetime'\|'whatsapp'}` | `{stand:'laeuft'\|'tippen'}` |
| nachricht.senden | `{nummer,name,text,weg:'nachrichten'\|'whatsapp'}` | `{stand:'gesendet'\|'tippen'\|'abgebrochen'}` |
| nachricht.lesen (Mac) | `{nummer?,ungelesen?,anzahl}` | `{nachrichten:[{nummer,text,zeit,vonMir}]}`, ohne Festplattenvollzugriff `nicht_erlaubt` |
| telefon.auflegen (Mac) | `{}` | `{stand:'beendet'\|'offen'}` |
| telefon.stand (iPhone), Ereignis `telefon.ende` | `{}` | `{laeuft,abgenommen}`, Ereignis `{abgenommen,dauer}` nur für ausgehende Anrufe |
| mail.lesen | `{ungelesen?,suche?,anzahl?}` | `[{id,von,betreff,zeit,auszug,ungelesen}]` |
| mail.senden, mail.entwurf | `{an,betreff,text}` | `{stand}` |
| musik.tu, musik.stand | `{aktion,suche?,wert?}` | `{titel,von,laeuft,lautstaerke}` |
| gesundheit.lesen | `{tage}` | `{schritte:[{tag,anzahl}],training:[{art,beginn,minuten}],schlaf:[{tag,stunden}],ruhepuls?}` |
| bildschirm.sehen | | `{bild:dataURL,programm,titel}` |
| bildschirm.vorne | | `{programm,titel}` |
| programm.oeffnen, datei.suchen, datei.oeffnen, adresse.oeffnen | `{name\|frage\|pfad\|url}` | `{…}` |
| system.stand | | `{akku?,laedt?,kopfhoerer:[{name,akku}],lautstaerke?,netz}` |
| system.lautstaerke | `{wert}` | `{wert}` |
| mitteilung.planen, .loeschen | `{id,titel,text,zeit}` | `{id}` |
| kurzbefehl.starten | `{name,eingabe?}` | `{stand,ausgabe?}` |
| kurzbefehl.einrichten | | `{stand}` |
| haus.lesen | | `[{id,name,raum,art,stand,wert?}]`, nur iPhone (HomeKit) |
| haus.tu | `{id,tun:'an'\|'aus'\|'auf'\|'zu'\|'stelle',wert?}` | `{stand}` nach dem Zurücklesen |
| haus.szene | `{name}` | `{stand}` |
| abgleich.stand | | `{gekoppelt, geraet?, zuletzt?}` |
| fenster.form | `{form,breite?,hoehe?}` | `{form}` |
| fenster.ecke (nur Mac) | `{ecke?, bleibt?}` | `{ecke, bleibt}`, wo die kleine Form auf „Hey Ion“ erscheint und ob sie danach bleibt |
| fenster.lage | `{z, dabei, wartet}` | sagt der App, ob das Gespräch noch läuft; danach verschwindet die kleine Form wieder |
| fenster.schweben (nur iPhone) | `{an?}` | `{an, moeglich, laeuft}`, Bild-in-Bild beim Verlassen der App |
| aktivitaet.stand (nur iPhone) | `{an?}` | `{an, erlaubt}`, Sperrbildschirm und Dynamic Island |
| bildschirm.stand, bildschirm.teilen (nur iPhone) | | `{laeuft}`, Bildschirmübertragung, vom Nutzer bestätigt |
| programm.offen, .vorn, .schliessen, .fenster (nur Mac) | `{name?, platz?}` | Liste oder `{name}` |
| zwischenablage.lesen, .schreiben (nur Mac) | `{text?}` | `{text}` |
| steuern.stand (nur Mac) | | `{bedienung, bildschirm, laeuft, fehlt?}`, `fehlt` ist der fertige Satz mit dem Ort der Freigabe |
| steuern.erlauben (nur Mac) | | öffnet die nächste fehlende Systemabfrage, liefert den Stand |
| steuern.sehen (nur Mac) | `{sitzung?, neu?, bild?}` | `neu:true` beginnt eine Übernahme. `{sitzung, programm, titel, adresse?, breite, hoehe, elemente:[{nr,rolle,name,wert?,x,y,b,h,geheim?,aus?,fokus?}], bild?}`, x und y sind die Mitte in Bildpunkten. Bei Bank- und Kennwortprogrammen nur `{sitzung, programm, gesperrt:'Satz'}` |
| steuern.tu (nur Mac) | `{sitzung, tun, …, ja?}`, genau eine Handlung: `klick`, `doppelklick`, `rechtsklick` (`nr` oder `x`,`y`), `ziehen` (dazu `nachNr` oder `nachX`,`nachY`), `scrollen {richtung, menge?}`, `tippen {text, nr?, ersetzen?}`, `taste {taste}`, `programm {name}`, `warten {sekunden}` | `{stand:'getan', programm, titel}` oder `{stand:'frage', was}`: nicht ausgeführt, erst nach einem Ja des Nutzers mit `ja:was` |
| steuern.ende (nur Mac) | `{sitzung?}` | beendet die Übernahme, ohne Kennung jede |
| ordnen.vorschau, .tu, .zurueck (nur Mac) | `{ordner?, nach?, papierkorb?, plan?}` | erst ein Plan mit Satz, dann nach einem Ja die Ausführung; nie endgültig löschen |
| papier.lesen | `{id, teil, mehr?, seiten?, zeichen?, bilder?}`, `teil` ist ein Stück der Datei in Base64 | `{seiten, texte, bilder}` oder `{grund:'kennwort'\|'kaputt'}`; fremder Inhalt, nur Auskunft |
| auftakt.lied | `{tun?:'waehlen'\|'weg'}` | `{da, eigenes}`; abgespielt wird immer `klang/auftakt.mp3` |
| stimme.sprich, .stopp, .leise, .halt, .weiter | `{id,text,tempo,sprecher}` | |
| ohr.auf, ohr.zu | `{sprache}` | |
| ohr.modus | `{modus:'stumm'\|'bereit'\|'offen'}` | `{modus}` |
| ohr.paket | `{sprache?, laden?}`, `laden` nur nach einem Ja des Nutzers | `{stand:'da'\|'fehlt'\|'laedt'\|'keins'}`, Sprachpaket von Apple |
| stimme.liste | | `{stimmen, art, sprachen}`, `sprachen` sind alle, die das Gerät sprechen kann |
| ohr.immer (nur iPhone) | `{an?}` auch im Hintergrund auf „Hey Ion“ hören; ohne `an` nur lesen | `{an}` |
| wetter.lesen | `{ort?}` | `{ort, region?, breite, laenge, stand, jetzt:{grad,gefuehlt,lage,wind}, tage:[{tag,min,max,lage,regen}]}`, Breite und Länge auf zwei Stellen; ohne `ort` der Standort des Geräts; `region` nur bei mehreren Orten gleichen Namens |
| ort.lesen | | `{ort, breite, laenge, text, karte}`, wo das Gerät ist, auf zwei Stellen; ohne Freigabe `nicht_da` |
| anmeldung.start | `{an?}` | `{an}`, Start mit dem Mac, Vorgabe an |
| tag.gemeldet | `{tag}` | `{ok}`, Tagesbericht für heute erledigt, auch für das gekoppelte Gerät |

Diese Befehle bietet die Hülle noch nicht. `23-leute` nutzt sie, sobald es sie gibt, und sagt bis dahin, dass es nicht geht: `telefon.verlauf`, auf dem Mac auch `telefon.stand` und `telefon.ende`.

Ereignisse: `ohr.text {text,fertig}`, `ohr.pegel {wert}`, `ohr.stand {offen,grund?}` (`grund:'sprache'` auch bei offenem Mikrofon: Die Sprache versteht das Gerät nicht), `stimme.beginnt {id}`, `stimme.stelle {id,zeichen}`, `stimme.pegel {wert}`, `stimme.ende {id}`, `fenster.form {form}`, `ohr.ruf {rest?}` („Hey Ion“ gehört, `rest` ist, was im selben Atemzug folgte), `taste.sprich`, `taste.stumm`, `tag.beginnt {leise, grund?}` (erstes Angehen des Tages), `system.wach`, `system.akku {akku,kopfhoerer}`, `musik.neu`, `steuern.halt {grund:'esc'|'nutzer'}` (der Nutzer hat Maus oder Tastatur selbst benutzt, die Übernahme ist schon beendet), `ablage.neu {liste}` (Änderung vom gekoppelten Gerät).

Einträge aller Listen tragen `id` und `geaendert` (Millisekunden); Gelöschtes bleibt 90 Tage als `{id, weg:true, geaendert}` stehen, damit Mac und iPhone dasselbe wissen. Die Ablage der App schreibt `weg` nur über `ablage.loesche`; `00-huelle` übersetzt ein `set` mit `weg:true` dorthin.

In der App stellt `00-huelle` außerdem `self.claude.use(name)` für `sample`, `db`, `user`, `downloads`, `permissions` bereit, mit denselben Formen wie auf claude.ai. `mcp`, `tts`, `dictation` sind dort `null`.

## Bauen und prüfen

`python3 quelle/bau.py --pruefe` schreibt `index.html` und `quelle/test/seite.html`. Prüfungen liegen in `quelle/test`; keine davon berührt einen echten Dienst.
