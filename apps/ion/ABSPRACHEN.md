# Ion: Aufbau und Absprachen

Eine Oberfläche, drei Träger: die Seite auf claude.ai, die Mac-App und die iPhone-App. Alle drei zeigen dieselbe `index.html`. Was nur ein Träger kann, liegt hinter `huelle`.

Grundsatz: Nichts geschieht eigenständig. Ein Befehl des Nutzers ist die Voraussetzung für alles, was nach außen geht. Geld gibt Ion nie aus. Was nicht geht, wird so gesagt.

## Module (`quelle/js`, in dieser Reihenfolge zu einem Block verbunden)

| Datei | Inhalt |
|---|---|
| 00-huelle | Brücke zur eigenen App (`huelle`, `kannHuelle`) |
| 01-basis | Helfer, Einstellungen, Speicher, `beimStart(f)` |
| 02-ring | der Kern: eine Form, lebendig, reagiert auf Zustand und Stimme |
| 03-zustand | Zustand, Insel, Knopf, Kurzmeldung |
| 04 bis 10 | Zeit, Lage, Karten, Dienste, Uhren, Dialog, Bordwissen |
| 11-regeln | Anweisung und Werkzeuge für Claude |
| 11-verstand | `frage`, `denke`, `halt`, Dolmetscher, Mitschrift |
| 12-stimme | sprechen |
| 13-gehoer | zuhören, Dazwischenreden |
| 14-inhalte | Team, Beispielsätze |
| 15-blaetter | Fenster und Menü |
| 16-holo | Hologramme |
| 17-verbindungen | was verbunden ist und wie man es verbindet |
| 18-telefonat | Ion spricht mit jemand anderem |
| 99-start | Bedienung und Start, immer zuletzt |

Alle Module teilen einen Gültigkeitsbereich: keine doppelten Namen. Eigene Startschritte mit `beimStart(() => …)` anmelden, nicht in `99-start` schreiben. `\b` kennt keine Umlaute, daher `(?<![\wäöüß])`.

## Zustand am `body`

`data-z`: ruhe, hoert, denkt, spricht. `data-o`: Das Mikrofon ist wirklich offen, auch während Ion spricht. `data-form`: gross oder klein (kleine Schwebeform, nur Kern und eine Zeile). `data-huelle`: mac, iphone oder leer.

## Stimme (12) bietet

- `mund(n,u,sp)`, `mundZu()`: sprechen, sofort verstummen.
- `mundLeise(an)`: Stimme absenken, solange unklar ist, ob jemand dazwischenredet.
- `mundHalt()`, `mundWeiter()`: anhalten und an derselben Stelle weiterreden.
- `gesprochen()`: `{ganz, bis, satz, letzte}`; ganzer Text, wie viele Zeichen davon zu hören waren, laufender Satz, Wortlaut der letzten zwölf Sekunden.
- `stimmPegel()`: 0 bis 1, der wirkliche Pegel, wenn es einen gibt.

## Gehör und Gespräch (13, 11-verstand) bieten

- `hoere(auto)`, `taste()`, `halt()`, `frage(text,o)`, `ohrPegel()` (0 bis 1 oder `null`).
- `letzteUnterbrechung`: was zuletzt nicht mehr gesagt wurde.
- Läuft `telefonat`, geht Gehörtes an `telefonat.gehoert(text)` statt an `frage`.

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
| server, bild, schild, haken | `{text?}` |

Nur wirkliche Werte. Fehlt einer, fehlt er auch im Bild.

## Dienste bieten den Fenstern

- `chatZeilen(vor,anzahl)`: `[{zeit, ich, er}]`, neueste zuletzt; `chatLeeren()`.
- `verbindungsListe()`: `[{id, name, stand:'bereit'|'anmelden'|'fehlt'|'app', text, knopf?:{text,tun}}]`.
- `protokollListe()`: `[{zeit, text, art, stand}]`.
- `freigabeListe()`: `[{id, name, text, stufe:'befehl'|'fragen'|'nie', stufen:[…], setze(stufe)}]`.
- `vorliebenListe()`: `[{id, text, weg()}]`.
- Mitteilungen tragen `fach`: `''` oder `'Finanzen'` (nur offene Rechnungen).

## Freigaben

`freigabe(art,{satz,tun,nein})`: `befehl` führt sofort aus, weil der Nutzer es eben gesagt hat; `fragen` liest vor und wartet auf das Ja; `nie` lehnt ab. Vorgabe: Anruf, Kalender, Musik, Programme `befehl`; Nachricht, Mail, Zusage, Server, Löschen `fragen`; Geld `nie`. Kommt der Anstoß nicht vom Nutzer (Routine, fremde Mail, Webseite), wird aus `befehl` immer `fragen`.

## Hülle

`huelle` ist im Browser `null`, sonst `{art:'mac'|'iphone', kann:Set, tu(name,args), an(name,f)}`. `tu` liefert ein Versprechen; Fehler tragen `code`: nicht_erlaubt, nicht_da, abgebrochen, fehler. Vor jedem Aufruf `kannHuelle(name)` prüfen. Zeiten sind ISO mit Zeitzone.

Die App legt vor der Seite `self.__ionHuelle = {art, kann:[…], tu(name,args)}` an, Fehler als `code|Satz`, und meldet Ereignisse über `self.__ionEreignis(name,daten)`.

| Aufruf | args | Antwort |
|---|---|---|
| verstand.stand | | `{art:'claude-code'\|'schluessel'\|'mac'\|'geraet'\|'', name, bereit, hinweis}` |
| verstand.einrichten | `{art, schluessel?}` | `{bereit}` |
| kalender.lesen | `{von,bis}` | `[{id,titel,beginn,ende,ganztaegig,ort,kalender,notiz}]` |
| kalender.eintragen | `{titel,beginn,ende,ganztaegig?,ort?,notiz?}` | `{id}` |
| kalender.aendern, kalender.loeschen | `{id,…}` | `{id}` |
| erinnerungen.lesen, .anlegen, .erledigen | `{text?,faellig?,liste?,id?}` | Liste oder `{id}` |
| kontakte.suchen | `{name}` | `[{name,nummern:[{art,nummer}],mails:[…],geburtstag?}]` |
| telefon.anrufen | `{nummer,name,weg:'telefon'\|'facetime'\|'whatsapp'}` | `{stand:'laeuft'\|'tippen'}` |
| nachricht.senden | `{nummer,name,text,weg:'nachrichten'\|'whatsapp'}` | `{stand:'gesendet'\|'tippen'\|'abgebrochen'}` |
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
| fenster.form | `{form,breite?,hoehe?}` | `{form}` |
| stimme.sprich, .stopp, .leise, .halt, .weiter | `{id,text,tempo,sprecher}` | |
| ohr.auf, ohr.zu | `{sprache}` | |

Ereignisse: `ohr.text {text,fertig}`, `ohr.pegel {wert}`, `ohr.stand {offen,grund?}`, `stimme.beginnt {id}`, `stimme.stelle {id,zeichen}`, `stimme.pegel {wert}`, `stimme.ende {id}`, `fenster.form {form}`, `taste.sprich`, `system.wach`, `system.akku {akku,kopfhoerer}`, `musik.neu`.

In der App stellt `00-huelle` außerdem `self.claude.use(name)` für `sample`, `db`, `user`, `downloads`, `permissions` bereit, mit denselben Formen wie auf claude.ai. `mcp`, `tts`, `dictation` sind dort `null`.

## Bauen und prüfen

`python3 quelle/bau.py --pruefe` schreibt `index.html` und `quelle/test/seite.html`. Prüfungen liegen in `quelle/test`; keine davon berührt einen echten Dienst.
