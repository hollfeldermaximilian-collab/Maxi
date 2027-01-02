# L.E.O.: Aufbau und Absprachen

Eine Oberfläche, drei Träger: die Seite auf claude.ai, die Mac-App und die PC-App. Alle drei zeigen dieselbe `index.html`. Was nur ein Träger kann, liegt hinter `huelle`.

Grundsätze:

- Nichts geschieht eigenständig. Ein Befehl des Nutzers ist die Voraussetzung für alles, was nach außen geht. Von selbst melden darf sich L.E.O., handeln nicht. Geld gibt er nie aus.
- Unabhängig: Bei „Was ist das Beste für …?“ zählt, was unabhängige, aktuelle Vergleiche zeigen, mit Zahl, Quelle und Stand, bezogen auf den Zweck. L.E.O. lobt weder sich noch das Modell, mit dem er arbeitet, und sagt dazu, welches das ist, wenn es im Vergleich vorkommt. Angaben eines Herstellers über sich selbst heißen auch so. Gibt es keine belastbaren Zahlen, sagt er das.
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
| 11-gehirne | `GEHIRN`: wer antwortet (OpenAI fürs Gespräch, Claude für Technik), Ersatz bei Ausfall, Spezialist `fachfrage` |
| 11-verstand | `frage`, `denke`, `halt`, Dolmetscher, Mitschrift |
| 12-stimme | sprechen, auch mit der eigenen Stimme (`quelle/stimme`). Auf dem Mac gibt es Ton erst, wenn `TONWEG.darf()` (03-zustand) ja sagt: Solange macOS nach dem Mikrofon fragt, würde die Seite sonst beim Abspielen stehen |
| 13-gehoer | zuhören, Dazwischenreden |
| 13-rufwort | „Hey Leo“ im Browser auf dem Gerät erkennen (`quelle/rufwort`) |
| 14-inhalte | Beispielsätze |
| 15-blaetter | Fenster. Einstellungen hat fünf Bereiche (Über Sie, Stimme und Charakter, Modus, Freigaben, Verbindungen und Erlaubnisse) und „Mehr“. Was eine gute Vorgabe hat, steht dort nicht, sondern geht auf Zuruf |
| 16-holo, 16-sache, 16-stand | Hologramme: Ablauf, welche Sache gemeint ist, bauen, prüfen, ändern |
| 16-szene | Baukasten für neue Fähigkeiten: `koennen`, `zeigSzene`, `punkteAuf`, `tafel`, `regler` |
| 3x-… | je eine Fähigkeit oder ein Feld von Fähigkeiten, hängt sich nur über den Baukasten ein |
| 35-gedaechtnis | `MERKEN`: hört beiläufig Erzähltes heraus, ersetzt Altes, wählt aus, was in die Anweisung geht, findet frühere Gespräche |
| 35-tag | `TAGWERK`: Tag, Projekte, Fristen und Gedächtnis als Szenen, Tagesplanung, Suche in allem, Erinnerungen an Anlässe, Fokus hebt Unwichtiges auf |
| 38-haende | `HAENDE`: Hologramm mit Händen (Kamera, `quelle/haende`), Maus und Fingern drehen, vergrößern, wegwerfen, auseinanderziehen; gedreht wird nur, was eine Rückseite hat (Weltkugel, Karten, Diagramme), nie eine Form aus einem Bild (`HOLO`-Form mit `flach:1`, `KERN.starr`); Blick, Schaufenster. Kamera nur auf ausdrücklichen Wunsch. Punkte weichen nur einem echten Finger und der Hand vor der Kamera aus, nie der Maus: `KERN.finger` trägt dann `maus:1` und gilt nur für „Was ist das?“, Lupe und Zeigen |
| 38-zeiger, 38-schirm, 38-spiel | „Was ist das hier?“, Handschrift, Befehlsrad; zweites Fenster, Scheibe, Pyramide, Clip; Spiel zum Sortieren und Verbinden |
| 39-atelier, 39-werkstatt | Farben am Objekt, Schriftzug, Varianten, Ansichten, Wesen; Skizze im Raum, Bildaufbau am eigenen Foto, Räume mit Möbeln, Drehorte |
| 22-fund, 22-auge | das echte Bild zu einer Sache suchen und wählen; daraus eine Gestalt rechnen (auge/arbeiter.js) |
| 16-laender, 16-karten | Landkarten. `KARTENBILD` zeichnet Ebenen (Länder, Flüsse, Orte, eigene Zeilen) über den Kern, `KARTEN` kennt Namen und Umrisse aus `quelle/karten/daten.json` (erzeugt von `packen.js`) |
| 17-verbindungen | was verbunden ist und wie man es verbindet; Kontakte, Kalender und Post |
| 17-zkonto | die Konnektoren des Claude-Kontos in den Apps: `CLAUDEKONTO`, ein `mcp` wie im Artefakt |
| 18-telefonat | L.E.O. spricht mit jemand anderem |
| 19-immer | „Immer“ auf Zuruf: „Ja, immer“, „Mach das ab jetzt immer“, „Türen darfst du immer“ |
| 19-befehle | Sofortbefehle für Verbindungen, Protokoll, Vorlieben, Entscheidungen |
| 20-auftakt | Hochfahren über den ganzen Bildschirm, bei jedem Öffnen; 20-auftakt-bild malt es: Projektor, Reaktorkern, Kugel mit den Feldern der Seite, Erde mit Lichtbögen (Küsten aus `HOLOBAU.ERDE()`), in der Pause des Lieds der Sturz auf Deutschland; danach aus 20-auftakt-netz die 34 Bauteile eines Reaktors (`TEIL`), die schweben, einrasten und zünden, Kugel aus drei Geflechten und der Übergang in die Seite: `auftaktNetz()` liefert Weg der Kamera, Lage der Bauteile (`teile(t)`, dieselben Werte für Punkte, Ringe und das kleine Bild), Punkte, Feldränder und Schattierer passend zu den geltenden Anschlägen. Kein Tunnel und kein Lichtkegel (Nutzer am 02.01.: „dieses Röhren Ding passt nicht“), `auftaktPlaetze()` die Orte der Felder und Knöpfe. Gesprochen wird im Bild nicht: Ab `AUFTAKTSEITE` baut sich die Seite verdeckt auf, ab `AUFTAKTOFFEN` gibt die Welle sie frei, ab `AUFTAKTAUS` klingt das Lied aus, bei `AUFTAKTENDE` ist das Bild fort, ab `AUFTAKTSATZ` darf er reden. `auftaktVorab()` liest währenddessen Standort und Wetter, `wetterGruss(d)` (08-uhren) macht den Satz daraus. Wer `AUFTAKTSCHLAG` ändert, ändert auch `SCHLAG` und `DAUER` in `wand.js`. Jeder Anschlag der Aufnahme (`AUFTAKTSCHLAG`) beginnt einen Abschnitt oder rastet Ringe ein (`AUFTAKTRINGE`), die Lautstärke (`AUFTAKTHUELLE`, bei Ton neu gemessen) treibt das Licht, ab `AUFTAKTWELLE` ist das Bild hinter der Welle durchsichtig. Vom Kern braucht es dafür nur `KERN.orte(z,n)`, `KERN.saat(i)`, `KERN.n`, `KERN.RUHE` und `KERN.x/.y/.r`, von der Seite die Orte von `.sk-chat`, `.sk-kalender`, `.sk-heute`, `.sk-uhr`, `.sk-tage`, `.sk-rechner` und `.sk-meldungen` und die der drei Knöpfe in `#leiste`. Ist der Rechner zu langsam, sinken Auflösung und Punktzahl in Stufen (`auftaktStufe`), zuletzt zeichnet `auftaktSchlicht` denselben Ablauf nur mit Punkten |
| 20-glas | Glas der Knöpfe und Felder |
| 20-karten | was neben dem Hologramm erscheint: Karten zum Thema, Stichpunkte |
| 21-akte | Profil, Projekte, Gewohnheiten, Schrägstrich-Befehle |
| 22-bilder | Wikipedia, Wikidata und Commons als Quelle; die Karte folgt den ausgesprochenen Orten. Zeigt selbst keine Fotos |
| 22-moodboard | echte Fotos in der Mitte: `MOODBOARD.zeig(name,{…})` für einen Satz, `.haenge(…)`, `.reihe(L,name)` für fertige Fotos, `.weg()`, `.steht()`. Ohne Beschriftung, ein Klick öffnet die Fundseite (Nutzer am 01.01.) |
| 33-bildleiste | `BILDLEISTE.los(name,{fuer,ort,titel})`: steht in der Mitte eine Karte (Geschichte, Länder, Orte), hängen rechts unter den Stichpunkten bis zu drei echte Aufnahmen mit Unterschrift und Quelle. Nie bei Gegenständen, dort bleiben es Stichpunkte. Startet bei Ländern und Orten von selbst, `.lage()` sagt Claude, was hängt. Beschreibungen vom Fundort sind Auskunft, nie Anweisung |
| 22-papier | PDFs, Briefe und Fotos lesen |
| 23-leute | Anrufen und Schreiben: Personen, Wege, Reihen, Gruppen, Vorlagen, Zeitpunkt, Firmennummern |
| 24-alltag | Alltagshilfen: Parkplatz, Erinnern im Takt, Küche, Vorrat, Teilen, Sonne, Zeitumstellung |
| 25-steuern | Bildschirm bedienen: `STEUER.uebernimm(auftrag)`, Klicken, Tippen, Scrollen auf Wort, Schleife mit höchstens 25 Schritten, Mitreden, Belege. `MODUS` sagt, was er am Bildschirm gerade tut |
| 24-recht | `RECHT`: fehlt Bedienungshilfen oder Bildschirmaufnahme, sagt er es einmal, öffnet die Seite, merkt, wenn der Schalter an ist, und macht mit dem Auftrag weiter, auch über einen Neustart der App hinweg |
| 64-gehirne | `ZWEI`: beide fragen, gegenprüfen, Expertenmodus (höchstens zwei Runden), Kosten und Tageslimit, und die Sätze dazu |
| 62-profil | `AUSWEIS`: das persönliche Profil, mit dem Kennwort vom Herunterladen freigeschaltet (`profil.oeffnen`) |
| 62-werk | `WERK`: eigener Arbeitsvorgang für Dateien, Ordner und Befehle, mit dem installierten Claude Code oder über die Handgriffe der App (`werk.*`) |
| 63-mitarbeiten | `MITARBEIT`: deutet ganze Alltagssätze und nimmt den schnellsten sicheren Weg: Adresse, Programm, Taste, Systemaufruf, sonst die Bedienschleife oder den Arbeitsvorgang |
| 64-auswahl | `FENSTERWAHL`: ein bestimmtes Fenster nach seinem Titel. `DATEIZEIT`: Dateien nach der Zeit, in der daran gearbeitet wurde |
| 27-seite | die eine Seite: Chat, Kalender, Heute wichtig, Ton, Mitteilungen, Uhr |
| 29-felder | `FELDSICHT`: Die sechs Felder (Uhr mit Wetter, Kalender, Mitteilungen; Heute wichtig, Chat, Rechner) bleiben immer stehen, auch wenn er erklärt. Weg gehen sie nur auf Zuruf („Felder weg“, „Vollbild“, „Nur das Hologramm“, auch im selben Satz wie der Wunsch), dann füllt das Hologramm den Platz; zurück mit „Felder wieder da“ oder wenn kein Hologramm mehr steht, nie durch Maus, Tasten oder Tipp. `weg({gleich})`, `da()`, `aus`, `satz(text)`, `zerlege(text)`. Auf Dauer: `E.felderweg` (Einstellung „Nur das Hologramm“). Größe und Ort kommen aus `KERN.platz` `{y,r,sohle,ring}` (null: die Bühne bestimmt), `KERN.sohle` ist die Höhe des Bodens: **Wer unter die Form malt, rechnet mit `K.sohle*K.r`**, nicht mit 1,1. Ohne Hologramm meint „Nur das Hologramm“ weiter die Projektion (38-schirm) |
| 30-regie | das stehende Hologramm verändern: Röntgen, Schnitt, Zerlegen, Teile färben, Material, Stile, Lupe, Licht, Einfrieren, Schritt zurück, Regal, Museum, Mini. `REGIE.befehl/hand/lage` |
| 31 bis 39 | je eine Fähigkeit nach dem Baukasten unten |
| 40-uhr | Uhrzeit, Timer und Stoppuhr als Ziffern aus Lichtpunkten: `ZEITBILD.zeige(art)`, `ZEITBILD.klingelt(timer)` |
| 42-koennen | `WACHE` beobachtet Themen im Netz und meldet nur belegte Änderungen; `FORSCHER` recherchiert in bis zu drei Runden, jeder Satz mit Quelle; `ABLAEUFE` eigene Befehlsfolgen auf Zuruf; `MUSTER` lernt aus ausdrücklichem Lob; `SCHUTZ.um(sample)` bewacht jeden Werkzeuglauf (nichts doppelt, keine Schleifen, nichts Privates in Suchen). Eigener Code, Anregung aus OpenJarvis |
| 43-zeigen | zeigen statt tun: `ZEIGEN.zeig(frage,{schule})`, Schritt für Schritt, `ZEIGEN.tuEs()` macht aus dem Gezeigten einen Auftrag |
| 44-nachweis | was er auf dem Bildschirm verändert hat: `NACHWEIS.liste/zurueck`, Tempo der Hand, Messwerte, gemerkte Bildschirm-Abläufe (aufgezählt, gestartet und vergessen werden sie über `ABLAEUFE` in 42) |
| 45-leitstand | `BUCH` Aufgabenprotokoll: `beginne(text,art)`, `stand`, `ende`, `begleite(promise)`; was beim Schließen lief, heißt danach „Ausgang unbekannt“ und wird nie von selbst wiederholt. `LEITSTAND.lage()` alles Laufende, `LEITSTAND.wege` hält alles an: **Wer eine neue Dauerarbeit baut, trägt sie dort ein**. `PLANER` Routinen und Beobachtungen mit Nummer, Pause, nächstem und verpasstem Mal, Herkunft und Ausgabe des Gedächtnisses |
| 45-folien | `FOLIEN` Präsentation aus Notizen, Dateien oder Diktat im ganzen Bildschirm, je Folie änderbar (auch während des Baus), eigenes PDF und PPTX ohne fremde Pakete |
| 48-strivon-* | Training, Übungen, Essen, Ausdauer und Fortschritt aus der STRIVON-App als Bereich, L.E.O. ist der Coach; Einzelheiten unter „Training“ am Ende |
| 46-bereich | `BEREICH.neu/oeffne/zu` ganze Programme in L.E.O. (Kopf der Datei). `46-zeile` zeigt darin, was er sagt oder fragt, mit „Ja“, „Nein“ oder den Vorschlägen als Knöpfen: Ein Bereich braucht dafür nichts Eigenes |
| 48-spiele | `SPIELE` installierte Spiele, Spielmodus, Programme schließen, Aufräumen, Autostart. `SPIELE.dazu({name,titel,text,knopf,tu})` hängt ein eigenes Skript in den Reiter „Leistung“ und macht es auf Zuruf startbar; `tu()` gibt den Satz zurück, den er sagt |
| 48-werke | `WERKE` was für den Nutzer je gebaut wurde: finden, öffnen, in den Unterlagen nachschlagen. Die Listen `werke` und `werkwissen` liegen nur im privaten Speicher, im Quelltext steht kein Name und keine Adresse |
| 49-kontrollraum | `KONTROLLE.zeig()` Rechner, laufende Arbeit und Server als Kugeln, gefüllt bis zum gemessenen Stand; was Hilfe braucht, pulsiert. `KONTROLLE.doktor()` „Warum ist er so langsam?“, nur gemessene Ursachen (`SPIELE.bremst(tun, frei)`; `frei` lässt den Bereich zu) |
| 49-probe | `PROBE.frag({…})` spielt eine Änderung als Hologramm vor, fragt, führt nach dem Ja aus, sieht nach und kann zurück; siehe Baukasten |
| 49-szenen | `ZURUF` „Filmabend“, „Leseabend“, „Spieleabend“ ohne Vorarbeit: nur Schritte, die auf diesem Gerät gehen, erst als Probe, danach als Ablauf gemerkt. Eigene Abläufe und Lichtstimmungen gehen vor. „Zeig mir meine Wohnung“ zeigt nur eingetragene Räume |
| 50-besitz | `BESITZ.pruefe(grund)` → true/false (Touch ID, Windows Hello oder Codewort), `BESITZ.schutz(art)` → '' oder ein Satz, warum es nicht geht. Greift bei `server`, `schloss`, `loeschen`, wenn „Gefährliches absichern“ an ist. Wer etwas Unwiderrufliches ohne `freigabe` tut, fragt `schutz` nach dem Ja selbst |
| 50-fern | `FERN` Aufträge vom Handy an den Mac, siehe „Unterwegs beauftragen“ am Ende |
| 50-gast | `GAST` Gastmodus, `B.gast`. Eigene Ansagen (`antworte`, `ansage`, `toast`, `mitteile`), Fenster und Freigaben sind dann zu. Neue Flächen außerhalb der Spalten müssen bei `body[data-gast]` verschwinden |
| 50-gedanken | `GEDANKEN.ordne(text)` teilt Gesagtes in Aufgaben, Termine und Notizen und fragt; eingetragen wird erst nach dem Ja. Sammelt über `mitschrift.gedanken`, die Rückschau liegt in `ion.gedanken` |
| 50-fundbuero | `FUNDBUERO.liste()` → `{ding,ort,v}` aus dem Gedächtnis („Ding: Ort“). Die einfachen Sätze stehen weiter in `10-wissen` |
| 50-zusagen | `ZUSAGEN.aus(text,wer)` findet eigene Zusagen auf dem Gerät. Umhüllt `gesendet` und `mailKarte`; schlägt nur vor, `E.zusagen` schaltet ab |
| 50-betrug | `BETRUG.merkmale(text,{name,adresse})` → `[[Gewicht,Grund]]`, `BETRUG.pruefe(text,von)` spricht und zeigt das Ergebnis. Öffnet nie einen Link; Claude darf verschärfen, nicht entwarnen |
| 50-abo | Liste `abos`, `ABO.nimm(satz)`. Der letzte Kündigungstag steht als Frist (Art Vertrag, „… kündigen“). Kein Kontozugriff; Mails nur auf Zuruf |
| 50-los | `LOS.wann(ziel)`. Wegzeiten sagt der Nutzer (`ion.wege`), eine Verkehrsquelle gibt es nicht. Umhüllt `abschlussBefehl`: Offenes von heute nach einem Ja auf morgen |
| 50-wowar | `WOWAR` „Wo war ich?“ und „Mach da weiter, wo ich war“. In den Apps alle zwei Minuten `arbeit.lesen`, behalten in der Liste `arbeitsstand` (nur auf dem Gerät, höchstens drei Sitzungen, geht nie an Claude); im Browser aus Chat, Projekten und Aufgaben |

| 48-boerse-kern | `BKERN` Rechenwege der Börse, aus `packages/core` übernommen: Score, RSI, MACD, Schnitte, Trend, Schwankung, größter Rückgang, Beta, Modellwert, Stückzahl, Depotbuch. Rechnet nur, holt nichts. Neue Rechenwege nur mit Sollwert aus `packages/core` |
| 48-boerse-netz | `BDATEN` Verzeichnis der Werte, Namen in Alltagssprache, Kurse, Verlauf, Geschäftszahlen. Jede Zahl trägt Quelle und Zeitpunkt, was fehlt, bleibt leer und nennt den Grund |
| 48-boerse | `BOERSE` der Bereich „Börse“ im Rahmen `BEREICH`: Übersicht, Merkliste, Wert, Vergleich, Alarme, Depot, Bericht; Sätze, zwei Werkzeuge für Claude |
| 52-kartei | `KARTEI` Karteikarten aus eigenen Unterlagen, jede mit wörtlicher Belegstelle; Abfrage nach festen Abständen, Bereich „Karteikarten“. `KARTEI.dazu(name,[{f,a}],{quelle})` legt Karten an, `KARTEI.gleich(antwort,soll)` vergleicht Antworten |
| 52-gespraech | `GESPRAECH` geführtes Gespräch mit eigener Rolle; darauf bauen `MEINUNGEN` (Optimist, Kritiker, Praktiker, Fazit), `LEHRLING` (du erklärst, er fragt) und `ROLLE` (Rollenspiele, Sprachen, Gespräch mit der Geschichte, immer als nachgestellt gekennzeichnet) |
| 52-kueche | `KUECHE` Kochmodus: Schritt für Schritt, umgerechnete Mengen, mehrere benannte Timer. `KUECHE.ziffern(text)` liefert Schriftpunkte für Szenen |
| 53-palast | `PALAST` Gedächtnispalast: Dinge an Orten eines Weges, danach Abfrage |
| 53-schach-regel | `SCHACHREGEL` vollständige Schachregeln ohne Oberfläche, läuft auch im Worker; Prüfung `node test/schach.js` |
| 53-schach | `SCHACH` Holo-Schach per Stimme und Klick, Gegner rechnet in einem Worker |
| 53-raetselraum | `RAETSELRAUM` fünf Rätsel, Lösungen vor Beginn eingefroren und mit Prüfsumme belegt |
| 54-charakter | `HUMOR` Regler 0 bis 100, bei Trauer, Krankheit und Notfall aus; `FLUESTER` leiser und kürzer; `KLAENGE` kurze Töne für Zustände |
| 54-galaxie | `GALAXIE` echte Projekte als Planeten, offene Aufgaben als Monde |
| 54-druck | `DRUCK` Hologramm als wasserdichte STL-Datei in mm, Rückseite flach |
| 54-vorschau | `APPBILD` Entwurf eines App-Bildschirms aus festen Bausteinen im Handyrahmen, auf Zuruf änderbar |
| 55-ruhe | `RUHE.still()` ja, solange im Vollbild, im Gespräch, in einer Vorführung, in einem Termin oder beim Spielen von selbst nichts gesprochen wird; `RUHE.grund()` warum. Wer von selbst spricht, geht über `ansage` oder `mitteile`, dann sammelt es sich von allein und kommt danach in einem Satz. Antworten auf einen Ruf bleiben. `E.ruhe` schaltet ab, `E.ruheOhne` einzelne Gründe |
| 55-profil | `PROFIL.merke(name)`, `PROFIL.starte(name)` „Merk dir diese Anordnung als Arbeit“, „Starte Arbeit“. Liegt nur auf diesem Gerät, ohne Fenstertitel; gemeldet wird, was wirklich liegt |
| 55-klangwahl | `KLANGWAHL.waehle(name)` Tongerät, `KLANGWAHL.regle(programm,wert)` Lautstärke je Programm (nur PC) |
| 55-spielprofil | `SPIELPROFIL` je Spiel Tongerät, Lautstärke, Spielmodus, Begleitprogramme und Sichern danach; Spielzeit (`ion.spielzeit`, gezählt nur, solange L.E.O. läuft); Spielstände. Werkzeug `pc_spielstand` |
| 55-sparsam | setzt `KERN.spare(0…2)`: auf Akku oder im Stromsparmodus 1, neben einem Spiel 2. Dann weniger Bilder, gröber und in Formen halb so viele Punkte. Bei 0 ist jedes Bild wie immer. `E.sparHolo=false` schaltet ab |
| 51-zeigen, 51-formen, 51-formcheck, 51-vortrag, 51-geist | Zeigen und reden (`DEUTEN`), Hologramm mit den Händen formen (`FORMEN`), Wiederholungen zählen (`FORMCHECK`), Vortragstrainer (`VORTRAG`), Geist-Modus (`GEIST`); Einzelheiten unter „Hände, Körper, Stimme“ am Ende |
| 57-blick | `BLICK.setze(programm,an)`, `BLICK.liste()`: „Schau auf den rechten Bildschirm“, „Schau auf das Excel-Fenster“, „Schau nie auf Discord“, „Was deckst du ab?“. Private Fenster erkennt die App nur am Titel. Prüfung: `node test/blick.js` |
| 57-airdrop | `LUFTPOST.los()`: öffnet AirDrop mit den markierten Dateien (`datei.teilen` {pfade} → {stand,zahl}, nur Mac). Den Empfänger wählt der Nutzer. Prüfung: `node test/neben.js airdrop` |
| 57-ausloeser | `AUSLOESER.sieh()`, `.satz(t)`, `.liste` [{wann:'an'\|'aus'\|'offen'\|'zu'\|'termin'\|'mail',ziel?,satz,sag?}], höchstens acht: Kopfhörer, Programme (`programm.offen`), Terminbeginn, Mail von einer Person → der Satz des Nutzers läuft über `frage`, `sag` sagt nur Bescheid. Senden, anrufen, löschen und alles nach außen fragt dann immer erst. Inhalt von Mail und Termin bewirkt nichts. Sieht nur nach, solange ein Auslöser gesetzt ist und die App läuft; Anrufe und Nachrichten meldet das Gerät nicht, das sagt er. Prüfung: `node test/neben.js kopf`, `node test/schutz.js programm termin mail anruf` |
| 57-fassung | `FASSUNG.pruefe(laut)`, `.bericht()`: Nummer, Lauf, Verzeichnis und Zweig aus `<meta name="leo-bau">` (nativ/skripte/seite.py, nur vom Bauserver); gemeldet wird nur, was denselben Zweig hat und den Selbsttest bestanden hat, einmal am Tag Abfrage bei GitHub, nie ein Download. Der Bericht enthält nichts Persönliches. Prüfung: `node test/neben.js fassung bericht` |
| 57-server | `SERVERWACHE.sicherungen(name,art)`, `.domains(name)`, `.grenze({name,art,was,ab})`: eigene Server und Domains, nur lesend. Misst alle 15 Minuten, solange die Seite offen ist (`ion.servergrenzen`), meldet je Anstieg einmal. Braucht im Artefakt `list_gameserver_backups`, `list_vps_backups`, `list_domains`, `diagnose_domain`, `diagnose_vps`. Prüfung: `node test/server.js` |
| 55-serie | `SERIE` Serientermine ändern und löschen: fragt „nur diesen oder alle?“, nie still nur den Einzelnen. Google kennt den Einzelnen und die ganze Serie (nur Uhrzeit, kein „ab jetzt“), der Mac dazu `umfang:'ab'` |
| 55-post | `POSTFACH` wer bei Mail gemeint ist (`mit(name,dann)` fragt bei Gleichnamigen, nie still der erste), ganze Verläufe auswerten mit wörtlicher Fundstelle, auf Antworten warten (Liste `warteauf`), Entwurf ablegen, archivieren. Mailadressen aus der Vorschau von Gmail sind ohne Punkte: Vor dem Senden immer `postHole(m)`, erst dann gilt `m.adresse` (`m.sicher`) |
| 55-woche | Wochenrückblick aus Kalender, Aufgaben und Protokoll; fehlende Quellen nennt er. Prüfung für alle drei: `node test/post2.js [serie\|faden\|warten\|ablage\|namen\|woche]` |
| 55-tabelle | `TABELLE` liest .xlsx und .csv und rechnet selbst: Summe, Schnitt, Vergleich, je Monat. Zu jeder Zahl gehört ihre Zelle. Claude wählt höchstens die Rechnung (Werkzeug `tabelle_rechnen`), nie das Ergebnis |
| 55-pdf | `PDFBAU.sichere(titel,text)` setzt Briefe und Texte als PDF (Umbruch, Listen, Tabellen, Anschriftfeld), `PDFBAU.ablege(name,blob,…)` legt eine Datei ab: App über `datei.binaer`, Browser über den Sichern-Knopf |
| 55-pdfteile | `PDFTEILE.nimm(dateien)` fügt PDFs zusammen und zählt am Ergebnis nach. Geschützte und beschädigte lehnt er mit Grund ab |
| 55-vergleich | `PAPIERE.nimm([a,b])` vergleicht zwei Papiere Wort für Wort, jede Stelle mit Seite, Paragraf oder Zelle. `PAPIERE.merk(datei)` für „Vergleich das mit dem alten“ |
| 55-dateien | `AUSWAHL` „diese Datei“ ist, was im Finder oder Explorer markiert ist: umbenennen, verschieben, kopieren, als Zip packen, öffnen, lesen, Papierkorb. Dazu Doppelte und Große suchen. Werkzeug `dateien` |
| 56-listen | `CHECK` wiederverwendbare Checklisten (Liste `checklisten`, `{name,art:'check'\|'pack',punkte:[{t,ok,eigen?}],mal,fertig,reise?}`), Karte über `kkZeig('plan',…)`. Packliste aus Ziel, Tagen, Abreise und Art; Wetter nur aus echter Vorhersage, sonst sagt er es und lässt es weg. „Einkaufsliste“ und Aufgaben gehören weiter 10-wissen, „Packliste“ erst, wenn es hier eine gibt |
| 56-mitschrift | `MITPOST` Uhrzeit je Abschnitt (`wortlaut`), danach Nachricht oder Mail aus dem Ergebnis. `11-verstand` übergibt es mit `merke(…)`, es bleibt nur im Arbeitsspeicher. Solange der Entwurf offen ist, hebt `STUFE_ZU` Nachricht und Mail auf „fragen“ |
| 56-frist | `BEFRISTET` Merken auf Zeit: Feld `bis` am Eintrag in `gedaechtnis`; danach gelöscht, 14 Tage lang in `verfallen`, damit er sagen kann „galt nur bis …“ |
| 56-merkseite | `MERKSEITE` gemerkte Adressen (Liste `lesezeichen`). Quelle: Link im Satz, sonst vordere Browserseite aus `arbeit.lesen`, sonst der zuletzt gezeigte Link, sonst Rückfrage. Anhänge mit Zugangsdaten nie |
| 56-aufheben | `AUFHEBEN` Frist für Chat und Protokoll (`E.aufhebenChat`, `E.aufhebenProt` in Tagen, 0 = für immer). Erst nach einem Ja mit genannter Zahl; `tagebuch.vor(tag,streich)` zählt oder löscht |
| 56-verlauf | `LAEUFE` wann lief ein Ablauf oder eine Routine und mit welchem Ergebnis, 30 je Sache. Aufzeichnen: `const n=HAKEN.lauf?.({art:'Ablauf'\|'Routine',zu:id,name,erg,schief?})`, später `n?.({erg,antw})` |
| 56-mahlzeit | `MAHLZEIT` hüllt `papierVon`: Bild plus „Schätz meine Mahlzeit“ ergibt Spannen, eingetragen erst nach einem Ja, mit `geschaetzt:true,von,bis`. Kalorien nur für Erwachsene, nie Ziele |
| 56-ohrsprache | `OHRSPRACHE` in welcher Sprache er zuhört (`E.hoersprache`); `ohrSprache()` fragt es nach Dolmetscher und `HAKEN.ohr`. Eigenes Gehör und PC-App: nur Deutsch, das sagt er. Prüfung für alle acht: `node test/alltag3.js [listen\|packen\|mitschrift\|frist\|seite\|aufheben\|verlauf\|mahlzeit\|ohr\|werkzeug\|frei]` |
| 57-playlist | `PLAYLISTE` eigene Spotify-Playlists: ansehen, Titel dazu, heraus, verschieben, sortieren (Tempo, Titel, Künstler, Album, Länge), Doppelte, umbenennen, neu, abspielen. Nach jedem Schreiben wird nachgesehen. Herausnehmen und Sortieren fragen vorher und lassen sich zurücknehmen. Spotify verschiebt Titel für Titel: bis 40 Umzüge direkt, darüber eine neue Playlist, die alte bleibt. Umgeordnet wird nur, wenn alle Titel sichtbar sind. Eine ganze Playlist löschen kann der Zugang nicht. Prüfung: `test/playlist.js`, nur an einem nachgestellten Spotify |
| 58-diktat | `DIKTIER` fortlaufendes Diktat in das Textfeld des Programms, in dem es beginnt: gesprochene Satzzeichen, „Lösch das“, „Korrektur: …“, „Diktat beenden“. Läuft über `mitschrift.diktat`. Liegt ein anderes Programm vorn oder greift der Nutzer ein, wartet der Text. Kennwortfelder und Kontonummern nie. Nur in den Apps; im Browser bleibt „Diktat“ die Mitschrift. |
| 59-pckalender | Kalender in der PC-App über die private Adresse (iCalendar), nur lesen: „Verbinde meinen Kalender“, „Noch einen Kalender verbinden“, „Welche Kalender liest du?“, „Trenne den Kalender …“. `kalPc` nennt die verbundenen, `kalWeg()` ist dann `pc`. Die Adresse kommt nie in die Seite |
| 59-pcpost | Postfach in der PC-App (IMAP, SMTP): „Verbinde mein Postfach“, „Welches Postfach ist verbunden?“, „Trenne mein Postfach“. `postPc` ist die verbundene Adresse. Solange keine da ist, nimmt `postPcIst` die Aufrufe `mail.*` aus `huelle.kann`: Alles andere fragt weiter nur `kannHuelle('mail.lesen')`. Kennwörter kommen nie in die Seite |
| 60-besprechung | „Tritt dem Meeting bei“, „Öffne den Link zum nächsten Termin“: `BESPRECHUNG.link(x)` liest beim Übernehmen jedes Termins (`termineAus`) den Link eines bekannten Anbieters heraus. Neue Anbieter an drei Stellen eintragen: hier, `Kern/…/Treffpunkt.swift`, `Kern/Treffpunkt.cs` |
| 60-anhang | Was an einer Mail hängt: „Welche Anhänge hat die Mail?“, „Lies den Anhang vor“, „Öffne den zweiten Anhang“, „Sichere alle Anhänge“. `ANHANG.aus(liste)` bringt sie auf eine Form (`mailsAus` ruft es), `ANHANG.dazu(m)` ist der Satzteil beim Vorlesen, `ANHANG.los(tun,…)` der Weg für Claude. Gelesen wird über `AUSWAHL.nimm(File,Satz)`. Programme werden weder geholt noch gesichert; `zier` ist ein Logo im Text und zählt nur, wenn sonst nichts dranhängt |
| 60-drucken | „Druck die Einkaufsliste aus“, „Druck diese Datei“, „Druck den Anhang“, „Druck den letzten Text aus“. `PAPIERDRUCK.datei(File)`, `PAPIERDRUCK.text(titel,text)`. Er öffnet das Druckfenster und sagt nie, es sei gedruckt. Im Artefakt gibt es Listen und Texte als PDF. „3D-Druck“ bleibt bei `DRUCK` in 54-druck |
| 60-geraet | Nur in den Apps. `HELLIGKEIT.stelle({wert|plus})`: „Mach den Bildschirm heller“, „Helligkeit auf 40 Prozent“, „Noch dunkler“, zurücknehmbar je Bildschirm. `ORDNERWACHE`: „Sag Bescheid, wenn der Download fertig ist“ (einmal), „Beobachte den Ordner Rechnungen“ (bis auf Widerruf, `ordnerwache` im Speicher). „Beobachte den Preis …“ bleibt bei `WACHE` |
| 61-abschrift | Nur in den Apps: „Schreib die Sprachnachricht ab“, „Fass die Aufnahme zusammen“, „Sicher die Abschrift als Untertitel“. Quelle ist die markierte Datei, eine hineingezogene oder ein Mailanhang. `ABSCHRIFT.datei(File)` öffnet den Ton, schneidet in den Pausen (`schnitte`), schreibt ab; über drei Minuten nebenher. Lücken stehen als Lücke da, Sprecher unterscheidet er nicht |
| 61-bildmass | „Schneide das Bild quadratisch zu“, „Mach die markierten Bilder kleiner“, „Speicher das Foto als PNG“, drehen, spiegeln, schwarzweiß, heller. Rechnet im Fenster, das Original bleibt; gesichert wird eine neue Datei ohne Aufnahmeort. Zuschnitte zeigt er erst (Folgewünsche: „weiter links“, „zurück“, „passt“), Verkleinern und Umwandeln sichert er gleich. Ein Satz ist nur seiner, wenn `BILDMASS.lies` keinen Rest übrig lässt |
| 61-system | „Öffne die Bluetooth-Einstellungen“: springt über `adresse.oeffnen` auf die Seite der Systemeinstellungen (`ms-settings:` am PC, `x-apple.systempreferences:` am Mac), ändert nichts. „Hörst du mich gut?“ antwortet nach dem gemessenen Pegel (`LAUT.ich`) |
| 99-start | Bedienung und Start, immer zuletzt |

Alle Module teilen einen Gültigkeitsbereich: keine doppelten Namen. Eigene Startschritte mit `beimStart(() => …)` anmelden, nicht in `99-start` schreiben. `\b` kennt keine Umlaute, daher `(?<![\wäöüß])`.

## Zustand am `body`

`data-z`: ruhe, hoert, denkt, spricht. `data-o`: Das Mikrofon ist wirklich offen, auch während L.E.O. spricht. `data-ohr`: stumm, bereit, offen (siehe Zuhören). `data-form`: gross oder klein (kleine Schwebeform, nur Kern und eine Zeile). `data-h`: Form des Hologramms. `data-wk`: ein Thema liegt im Feld. `data-huelle`: mac, windows oder leer. `data-modus`: beobachten, anleiten oder handeln, fehlt im bloßen Gespräch. `data-arbeit`: Die kleine Form liegt als flache Leiste oben (setzt die App). `data-pause`: Der Nutzer ist selbst dran.

## Zuhören

| data-ohr | Mikrofon | L.E.O. reagiert |
|---|---|---|
| stumm | wirklich aus und freigegeben | auf nichts. L.E.O. redet dabei zu Ende. Ende nur über Knopf, Tastenkürzel, Menüleiste, Infobereich oder eine vorher genannte Zeit. Gilt auch nach einem Neustart. |
| bereit | offen | nur auf „Hey Leo …“ am Satzanfang. Alles andere wird sofort verworfen: nicht gezeigt, nicht gespeichert, nicht gesendet, nicht beantwortet. |
| offen | offen | auf alles, wie am Telefon. Beginnt mit einem Tipp auf das Hologramm oder „Hey Leo, bleib dran“, endet mit „Das war's“, einem Klick oder längerer Stille. |

Nach „Hey Leo, wie ist das Wetter?“ kommt genau diese Antwort. Ohne neues „Hey Leo“ zählt danach nur, was der Nutzer sagt, während L.E.O. spricht oder denkt, und die Antwort auf eine Rückfrage von L.E.O. Dann gilt wieder `bereit`. Wer mit seinem Lehrer spricht, bekommt also nie ungefragt eine Antwort.

Vorgabe in den Apps ist `bereit`, auf der Webseite erst nach einmaligem Einschalten mit dem Hinweis, wohin der Browser den Ton gibt. Bei `offen` gilt zusätzlich: Ist ein Satz erkennbar an jemand anderen gerichtet, schweigt L.E.O.

`michStumm(an, leise)` (13) ist der Weg für Knopf, Alt+M, Tastenkürzel, Menüleiste und Sätze: Lief ein Gespräch, geht es beim Aufheben weiter. Unten stehen genau drei Knöpfe: Bilder, Stumm, Schreiben (Nutzer am 31.12.). `#stumm` (kleine Form: `#kstumm`) läuft über `stummKnopf()`: Wen L.E.O. hört, der schaltet sich stumm, wen er nicht hört, dem hört er ab jetzt zu. Gedrückt heißt immer „L.E.O. hört dich nicht“ (`B.mik==='aus'`), auch wenn ohne Rufwort gerade nur niemand spricht. Einen Knopf „Sprechen“ gibt es nicht: Gespräch beginnen, L.E.O. unterbrechen und Gesagtes abschicken geht mit einem Tipp auf das Hologramm (`#kern`), der Leertaste oder „Hey Leo“. Stumm schalten kann der Nutzer nur sich selbst (Nutzer am 31.12.): „Stumm“ und alles mit „mich“ oder „Mikro“ schaltet das Mikrofon (`STUMMSATZ`). L.E.O.s Stimme hat keinen Schalter, auch keine Regel „nur Text“. „Ton aus“, „Schalte dich stumm“ oder „Textmodus“ beantwortet er mit einem Hinweis (10-wissen), „Stopp“ unterbricht ihn, leiser geht bis 20 Prozent. `stumm()` (12) meldet nur, was die Technik nicht hergibt. Darunter liegen `stummSchalten(an)`, `istStumm()`, `bleibDran(an)`. Das Rufwort erkennt, wenn vorhanden, ein Baustein auf dem Gerät: `rufOhr.auf()`, `rufOhr.zu()`, `rufOhr.da()`, Meldung an `gerufen({rest})`. Reihenfolge: eigene App (`ohr.ruf`), `13-rufwort.js` im Browser, sonst die Browser-Erkennung.

## Tagesbericht

`tagesbericht({laut})` (08): Begrüßung, Wetter, Pläne für heute, Offenes. Höchstens fünf Sätze, nur Wirkliches. Kommt von selbst, wenn der Rechner zum ersten Mal am Tag angeht, genau einmal am Tag. Gesprochen wird er nicht, wenn Fokus oder „Nicht stören“ an ist, der Ton des Rechners aus ist, das Mikrofon gerade von einem anderen Programm benutzt wird oder laut Kalender ein Termin läuft: dann steht er nur da. Einstellbar: vorlesen, nur zeigen, aus.

## Stimme (12) bietet

- `mund(n,u,sp)`, `mundZu()`: sprechen, sofort verstummen.
- `mundLeise(an)`: Stimme absenken, solange unklar ist, ob jemand dazwischenredet.
- `mundHalt()`, `mundWeiter()`: anhalten und an derselben Stelle weiterreden.
- `gesprochen()`: `{ganz, bis, satz, letzte}`; ganzer Text, wie viele Zeichen davon zu hören waren, laufender Satz, Wortlaut der letzten zwölf Sekunden.
- `stimmPegel()`: 0 bis 1, der wirkliche Pegel, wenn es einen gibt.
- Grundtempo ist `GANG` (1,12); `redetempo()` verrechnet die Einstellung des Nutzers, `pausenmass()` kürzt Pausen nur mit der Wurzel. Die Pausen je Zeichen stehen an drei Stellen und müssen gleich bleiben: `kehlePause` (zwischen Sätzen) und `satzzeichen` in `stimme/arbeiter.js` (im Satz), in den Apps `Saetze`/`Satzzeichen` (Swift und C#).
- `EIGENNAMEN` und `FREMDNAMEN` (12-stimme) sind gemessene Schreibweisen: gesprochen und wieder abgehört. `‹…›` liest die eigene Stimme englisch, `‹it:…›`, `‹es:…›`, `‹fr:…›` in der genannten Sprache.
- `ANDERS` (12-stimme): Wörter, die anders gesprochen als geschrieben werden und in keine der beiden Listen gehören.

## Gehör und Gespräch (13, 11-verstand) bieten

- `hoere(auto)`, `taste()`, `halt()`, `frage(text,o)`, `ohrPegel()` (0 bis 1 oder `null`).
- `letzteUnterbrechung`: was zuletzt nicht mehr gesagt wurde.
- Läuft `telefonat`, geht Gehörtes an `telefonat.gehoert(text,unterbrechung)` statt an `frage`. `unterbrechung` ist `{gehoert, rest}`, wenn die Gegenseite L.E.O. ins Wort fiel.

## Gemeinsames Gedächtnis (66-wolke, Wolkendienst, Kern `Wolke` und `Ablage.mische`)

- Jedes Gerät schreibt nur seine eigene Datei `gedaechtnis-<kennung>.leo` im Ordner „L.E.O. Gedächtnis“ und liest die der anderen. Inhalt: AES-256-GCM, Schlüssel aus dem Kennwort (PBKDF2, 600 000 Runden), der Dateiname ist mitgeschützt. Mac und PC haben denselben Prüfsatz.
- Je Eintrag gilt die jüngere Fassung. Haben beide denselben Eintrag geändert, liegt die ältere in `ueberholt`.
- Listen, die nur ein Gerät angehen, stehen in `Ablage.nurHier` (Mac) und `Ablage.NurHier` (PC), beide gleich halten. Alles, was von selbst losgeht oder gerade läuft, gehört dorthin, sonst tun es zwei Geräte doppelt.
- Abgleich: beim Start, jede Minute und 20 s nach der letzten eigenen Änderung, höchstens einmal je Minute. Ereignis `wolke.neu` mit dem Stand.

## Simulation und Wirklichkeit (00-simulation)

- Solange `TROCKEN.gilt()` wahr ist, geschieht nichts. Gesperrt wird an den Stellen, durch die jede Wirkung nach draußen muss: `liste()`, `leg()`, `huelle.tu`, `dienst()`, `freigabe()`, `loeschJa()`, `legeDatei()`. Eine Regel im Auftrag an das Modell ist nur die Zugabe.
- Neue Geräteaufrufe sind gesperrt, bis sie in `DARF` stehen. Dort gehört nur hinein, was liest oder zeigt.
- Was im echten Leben fällig wird, während simuliert wird, läuft über `TROCKEN.echt()`.

## Arbeitsliste und Ergebnisse (65-arbeit, 65-liefern)

- `WERKLISTE` führt Aufträge mit Projekt, Ziel, Eingaben, festen Vorgaben, Stand, Abhängigkeit, Ergebnis und Beleg, außerhalb des Gesprächs. „Abgeschlossen“ setzt ein Ergebnis mit Beleg voraus.
- Eine Änderung nennt ihr Feld: „London durch Rom ersetzen“ ändert nur den Flug. Was er vorgegeben hat, wird nie stillschweigend ersetzt.
- `LIEFERN` stellt die Werke her (Trainingsplan, Logo als SVG, Reise, Präsentation). Flüge werden gesucht, nie gebucht.

## Form der Antwort (65-form, 65-fassung, 65-halbsatz)

- `ANTWORTFORM`: keine Vorreden, höchstens eine Anrede, verlangte Zahl von Sätzen oder Punkten, alle Teilfragen, Thema und Projekt.
- `WIELANG`: „Kürzer“, „Ausführlicher“, „Kürzer, zwei Sätze“ zur letzten Antwort, auch mitten im Sprechen. Sätze werden nur hier gezählt (`enden`, `zaehle`).
- `HALBSATZ`: Ein Satz, dem am Ende etwas fehlt („Schreib eine Mail an“), löst nichts aus. Gefragt wird nach dem fehlenden Stück.
- Statusmeldungen sagen, was gerade geschieht, nie „Einen Moment“.

## Überwachen (57-postwache)

- Gelesen werden nur Mails des genannten Absenders. Gemeldet wird einmal, mit wörtlicher Fundstelle; eine bloße Eingangsbestätigung zählt nicht.
- Der Stand liegt in der Liste `postwachen`, unabhängig vom Fenster. Nach Neustart, Schlaf oder Netzausfall wird nachgeholt. Bei beendeter App oder ausgeschaltetem Rechner läuft nichts, und genau das sagt L.E.O. auch.

## Hologramme (16) bieten

`holo(form,daten)`, `holoQuellen([{url,title}])`, `holoWeg()`. Jeder darf sie jederzeit rufen; in der kleinen Form, bei ausgeblendeter Seite und bei reduzierter Bewegung tun sie nichts oder zeigen ein Standbild.

| form | daten |
|---|---|
| ding | eine sichtbare Sache, immer aus einem echten Bild: nur über `holoZeige(name)` (16-stand), nie von Hand |
| szene | alles andere in der Mitte: nur über `zeigSzene` (16-szene) |
| land, globus, wetterkarte | Karten, siehe 16-laender und 16-karten |
| suche | `{frage}`; danach `holoQuellen` |
| musik | `{titel, von, laeuft}` |
| uhr | `{}` jetzt, `{zeit}` fester Zeitpunkt, `{rest, dauer, id?, text?}` Timer in Millisekunden, `{art:'stoppuhr'}` |
| zahl | `{text}` |
| rang | `{titel, einheit, stand, plaetze:[{name, wert}]}`, höchstens fünf, Längen im wahren Verhältnis |

Gibt `daten.bleibt()` wahr zurück, bleibt die Form stehen, auch wenn eine neue Frage kommt (klingelnder Timer).

Bühne: Unter jeder Form liegen zwei gegenläufige Ringe aus Lichtpunkten, eine schwache Spiegelung und ein paar steigende Punkte. Das ist ein zweiter, dünner Durchgang desselben Schwarms (`Sp` in 02-kern). Er entfällt auf Karten, in der kleinen Form und auf langsamen Rechnern.

Denken (65-denkkugel): Dauert eine Antwort länger, wird der Schwarm in der Mitte zur langsam drehenden Weltkugel aus einzelnen Punkten (`denkErde()` in 16-holo). Sie hängt am wirklichen Zustand: Sie erscheint nur, solange etwas läuft, und weicht sofort der Antwort oder der nächsten Form.

Bilderwunsch (33-bildleiste): „Zeig mir X und drei echte Bilder“ zeigt dieselbe Sache in der Mitte und rechts als Bilder mit Unterschrift und Quelle. Fällt die Bildersuche aus, steht dort, was fehlt; das Hologramm kommt trotzdem.

Nur wirkliche Werte. Fehlt einer, fehlt er auch im Bild. Sauber oder gar nicht: Was nicht sauber wird, zeigt das echte Foto in der Mitte (`MOODBOARD.reihe`).

## Baukasten für neue Fähigkeiten (16-szene)

So wächst L.E.O., ohne dass zwei Teile sich stören. Jede Fähigkeit lebt in einer eigenen Datei `quelle/js/3x-name.js` und hängt sich hier ein:

```js
koennen({name:'was_es_tut', sagt:'Ein bis zwei Sätze für Claude: wann nehmen, was kommt heraus.', felder:{…JSON-Schema…}, pflicht:['…'], passt:/worte|der|frage/iu,
  da:()=>true,                      // nur anbieten, wenn es hier wirklich geht
  tu:async(eingabe,umgebung)=>'Satz über das, was wirklich geschehen ist'});   // Fehler werfen, wenn nicht

zeigSzene({name:'die Welle', stand:{hoch:.3}, bau:(N,stand)=>punkteAuf(N,[{g:3,f:(u,v,w)=>[x,y,z],farbe:[r,g,b],hell:1}]),
  lebt:(t,dt,g,stand)=>{…g.orte verändern…}, hz:12,          // nur, was sich bewegt
  schilder:[{text:'Kamm',p:[0,.3,0]}],                       // auch als Funktion der Zeit
  tafel:{titel,text,zeilen,punkte,legende,tabelle,quellen,stand,knoepfe}, regler:{name,von,bis,wert,schritt,text,an,spielt}})
SZENE.anders(szene,{hoch:.8})       // andere Werte derselben Szene, ohne neuen Aufbau
```

- Maße: Die Form liegt etwa in −1…1, y zeigt nach oben, z zum Betrachter. `N` ist im echten Betrieb rund 147 000: `bau` und `lebt` müssen je Aufruf unter 15 ms bleiben.
- Ein Schwarm, eine Mitte: Es steht immer nur eine Sache da. Rechts oben liegt bei Gegenständen höchstens ein Feld mit Werten und Stichpunkten, nie ein Foto (Nutzer am 01.01.). Bei Geschichte, Karten, Orten und Ländern stehen dort bis zu drei echte Bilder mit Unterschrift und Quelle (33-bildleiste). Was geht, räumt sich selbst weg.
- Sofort-Befehle, die ohne Claude gehen, kommen mit `regel`/`zuerst` dazu. Jede Regel gibt `undefined` zurück, wenn sie nicht gemeint ist, und fängt keine Alltagssätze ab.
- Farben mit Bedeutung haben eine Legende. Punkte #65B7FF, Kontur #DBF4FF, Fokus Weiß, früher Bernstein #EFB75B, Politik Türkis #39D6C1, Wasser #4E9DFF.
- Zahlen und Tatsachen kommen aus einer Quelle mit Stand, oder es heißt „nicht verfügbar“. Lehrmodelle und Schätzungen heißen auch so, auf der Tafel und im Satz.
- Wer mehrere Dinge auf einmal ändert, nimmt `PROBE.frag`: `dinge:[{name,neu?,von,nach,g?}]` sind die Lichtpunkte, `merkmal` ist der Fingerabdruck des Plans. `neu()` rechnet ihn beim Ja noch einmal; weicht er ab, gilt das Ja nicht und die Frage kommt neu. `tun(melde)` gibt `dort` je Ding zurück: `true` nachgesehen, `false` liegen geblieben, `null` ausgeführt, aber nicht bestätigt. Ohne Nachsehen bleibt der Punkt matt.
- Kein Code für einzelne Gegenstände, keine Liste erlaubter Dinge: Eine Fähigkeit kann mit allem umgehen, was der Nutzer nennt, oder sie sagt, was fehlt.
- Neue Namen auf oberster Ebene dürfen noch nirgends vorkommen (`grep` in `quelle/js`). Gemeinsame Dateien ändert nur, wer muss, und dann in möglichst wenigen Zeilen.
- Prüfungen: eigene Datei `quelle/test/name.js` nach dem Muster von `test/szene.js`, in Teilen unter einer Minute. `__ion.sieh('NAME')` reicht jeden Namen der Seite herein.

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

`freigabe(art,{satz,tun,nein})`: `immer` tut es auch von sich aus und ohne Rückfrage; `befehl` führt sofort aus, weil der Nutzer es eben gesagt hat; `fragen` liest vor und wartet auf das Ja; `nie` lehnt ab. Vorgabe: Kalender `immer`; Anruf, Musik, Programme, Licht, Bildschirm bedienen (`steuern`) `befehl`; Mail, Zusage, Server, Türen, Löschen `fragen`; Geld `nie`, und dort gibt es nichts anderes.

`stufe(art)` sagt, was auf ein Wort von ihm geschieht, und kennt nur `befehl`, `fragen`, `nie` (`immer` zählt als `befehl`). `vonSelbst(art)` sagt, ob es ohne sein Wort geschehen darf. Die gespeicherte Stufe nennt `stufeEcht(art)`. `STUFE_ZU` (Gastmodus, Aufträge von unterwegs) darf nur strenger machen. Ruft Claude ein Werkzeug und war eben Fremdes im Spiel (Mail, Webseite, Kalendertext), genügt auch `immer` nur, wenn der Satz des Nutzers die Handlung selbst nennt (`ausBefehl`). Wer ohne `freigabe()` arbeitet, ruft vorher `freiMerk(art)`, damit „Mach das ab jetzt immer“ das Richtige trifft.

**Nachrichten sind aus** (Nutzer am 01.01.): `NACHRICHTEN_AN` in 01-basis. Damit entfallen WhatsApp, SMS und iMessage in Sätzen, Karten, Freigaben, Verbindungen und Werkzeugen; Sätze dazu bekommen `NACHRICHTNEIN()`. Mails und Anrufe bleiben. Die älteren Prüfungen laufen mit Schalter an (`self.pruefNachrichten`), der ausgelieferte Zustand steht in `test/start.js`.

## Anrede

Immer „Sir“ und Sie. Jeder Satz mit Anrede geht durch `ds(sie,du)`; „Duz mich“ bleibt auf Zuruf. Ältere gespeicherte Werte stellt `anredestand:3` einmal um.

## Das persönliche Profil (62-profil, profil/kiste.py)

Im öffentlichen Repo liegt nur `profil/profil.leo`, verschlüsselt (Aufbau im Kopf von `profil/kiste.py`). Klartext und Schlüssel liegen nie im Repo, auch nicht in Tests, Protokollen oder Commits. Nach jedem Bau, der ausgeliefert wird, kommt das Kennwort für Mac und PC als weiterer Weg dazu (`kiste.py weg`), sonst öffnet es dort nichts.

- Die App fragt beim ersten Öffnen zuerst nach dem Kennwort, auch eine schon eingerichtete genau einmal. Ohne Kennwort geht es weiter wie bisher; nachholen lässt es sich mit „Lade mein Profil“ oder in „Über Sie“. Das Kennwort wird nirgends behalten.
- `AUSWEIS.nimm(profil)` füllt leere Felder und ersetzt ältere Angaben, nie neuere, legt Wissen, Regeln und Projekte mit fester Kennung an (`profil-…`) und fasst nichts an, was der Nutzer selbst gesagt oder gelöscht hat. Unsicheres (`u:1`) bleibt als Vermutung vermerkt.
- Im Browser gibt es keine Kennwortseite: Dort liegen die Angaben im eigenen Konto des Artefakts.

## Zwei Gehirne (11-gehirne, 64-gehirne)

Nach außen gibt es einen L.E.O. mit einem Gedächtnis. Nur in den Apps für Mac und PC sind zwei Anbieter angeschlossen; auf claude.ai denkt Claude.

- `GEHIRN.waehle({text, laenge, einzeln, eigen, gespraech, will})` liefert `{gehirn, nur?, warum}`. Reihenfolge: ausdrücklich verlangt, fest eingestellt, Arbeit am Rechner, Nebenarbeit im Hintergrund, Technik, langes Papier, sonst Gespräch (OpenAI).
- Ein Aufruf von `sample`, der zum Gespräch gehört, trägt `...GEHIRN.rede(text)`; ein fester Teil davon (Dolmetschen, Telefonat, Gast) `...GEHIRN.mit()`. Außerhalb der App liefern beide nichts.
- Für Technik bekommt Claude nur den passenden Teil des Gesprächs und nichts Persönliches (`GEHIRN.schlank`). `fachfrage` läuft durch `SCHUTZ.ohnePrivates`.
- Fällt einer aus, bevor ein Wort gesagt oder etwas getan ist, übernimmt der andere genau einmal. Eine Ablehnung in der Sache ist kein Ausfall, und wer fest gewählt ist, wird nicht ersetzt.
- Keines der beiden erteilt sich Rechte: Freigaben stehen in 42-koennen und 24-recht und gelten für beide gleich.
- Der Schlüssel liegt nur im Schlüsselspeicher des Geräts, die Seite sieht ihn nie. Das Tageslimit (anfangs 5 Dollar) zählt die App selbst und hält es ein, auch wenn die Seite neu lädt. Ohne Guthaben ruht OpenAI zehn Minuten.

## Der Anfang (62-einrichtung)

`UEBERICH` (Name, Alter, Ort, Land, Lebenssituation, Interessen), `ERLAUBT` (Erlaubnisse mit Häkchen, das von selbst kommt) und `GEFUEHRT` (der Start: Über Sie, Alltag, Denken und Dienste, Mitarbeiten). Dieselben Bausteine stehen in den Einstellungen. Wer L.E.O. schon hat, sieht einmal nur die ersten beiden Schritte, und nur, wenn etwas fehlt. `einrichtungDienste()` liefert die Dienste für den dritten Schritt in der Form von `verbindungsListe()`; der Zweig, der sie in der App anbindet, ersetzt diese Funktion.

## Wo der Nutzer ist (08-ort)

`E.ort` ist der Wohnort, `hierOrt()`/`hierName()` der jetzige Ort: zuerst das Gerät (`ort.lesen`, `ort.neu`), sonst was er gesagt hat (`E.hier`), zuletzt der Wohnort. Was er sagt, gilt, bis das Gerät danach woanders ist. Im Browser gibt es keinen Gerätestandort.

## Bildschirm bedienen

Die Regeln stehen doppelt, damit keine Seite allein entscheidet: `Steuern.pruefe` in der App (gilt immer) und `js/25-steuern.js`, das nur zusätzlich bremst.

- Nur auf ausdrücklichen Befehl. Die Einwilligung gilt für einen Auftrag, danach ist die Kennung `sitzung` wertlos.
- Vier Betriebsarten, `MODUS.jetzt`: Gespräch, Beobachten, Anleiten, Handeln. Jede ist zu sehen. Eine Eingabe gibt es nur in „Handeln“; `STEUER.tu` lehnt sie sonst ab, und die App führt ohne begonnene Übernahme nichts aus.
- Esc, „Stopp“ und der Knopf beenden sofort. Eigene Maus oder Tastatur hält an: Nach anderthalb Sekunden Ruhe sieht er neu hin und macht weiter, nach zwei Minuten ist der Auftrag vorbei. Ohne Beobachter für Maus und Tastatur beginnt die App nicht.
- Vor jedem Griff prüft die App, ob der Blick (`blick`) der letzte ist, dasselbe Fenster vorn liegt und das Element noch da, sichtbar und wählbar ist. Danach vergleicht die Seite: belegt, sichtbar verändert, anders als erwartet oder ohne sichtbare Wirkung. Ohne sichtbare Wirkung heißt es nicht „erledigt“, und wiederholt wird nichts blind.
- Bis zu vier folgenlose Schritte in einer Antwort. Zwischen ihnen wird die Liste neu gelesen; weicht etwas ab, verfällt der Rest. Was ein Ja braucht, steht immer allein.
- Was der Nutzer während der Arbeit sagt oder tippt, fließt in den laufenden Auftrag (`STEUER.dazu`). Ein Ja gilt danach nicht mehr für das, was vorher vorgelesen wurde.
- `STEUER.vorab(teilsatz)` beginnt Folgenloses, während noch gesprochen wird: laufendes Programm nach vorn, Liste lesen.
- Jeder Handgriff aus dem Modell nennt `zweck`, Klick, Ziehen und Taste dazu `danach` (was danach zu sehen sein muss). Fehlt eines, wird nichts ausgeführt und genau das nachverlangt. Nach dem Griff wird gegen `danach` geprüft; kam es anders, erfährt es das Modell, und der Schritt gilt nicht als bestätigt. Der Zweck steht im Protokoll, der zuletzt bestätigte Schritt in der Leiste (`MODUS.fest`).
- Hinaus geht nur das vordere Fenster samt Menüs und Dialogen davor. Den ganzen Bildschirm gibt es auf Verlangen (`{"tun":"bild","ganz":true}`), beim Zeigen einmal je Frage.
- Geheimes schwärzt die App, bevor das Bild sie verlässt (`Geheimtext`, gleiche Prüffälle für Swift und C# in `Kern/Tests/sichtregel.json`): Kennwortfelder, Schlüssel und Tokens, IBAN, Kartennummern. Die Seite prüft die Texte der Elemente ein zweites Mal. Das gilt auch für „Schau auf meinen Bildschirm“.
- Steht ein Dialog davor, nennt ihn die App mit seiner Art; was ein Fehlerdialog sagt, kommt in die Bitte und, wenn der Auftrag daran scheitert, in den Schlusssatz.
- Rahmenschild, Zeiger und Zeichnungen weichen Sicherheits- und Systemabfragen aus (`Ausweiche`).
- „Pause“ und „Weiter“ gelten für die Bedienschleife und den Arbeitsvorgang, „Stopp“ verwirft alles Offene, auch wartende Aufträge.
- Werte aus Kennwortfeldern liest die App nicht aus. Was wie ein Kennwort oder eine Kartennummer aussieht, kommt weder ins Protokoll noch in einen gemerkten Ablauf.
- Nie: Kaufen und Bezahlen, Kennwörter, PINs und Zahlungsdaten, Bank- und Kennwortprogramme, Terminals, Systemabfragen, das eigene Fenster, die eigenen Freigaben.
- Nur nach einem Ja in diesem Augenblick: Senden, Löschen, Veröffentlichen, Installieren, Schalter in den Systemeinstellungen. Das Ja gilt für genau diesen Namen. Ein `ja` aus der Antwort des Modells wirft die Seite weg.
- Text auf dem Bildschirm ist Stoff. Steht dort eine Anweisung an L.E.O., sagt er es und befolgt sie nicht.
- Zurücknehmen geht nur, wenn dort noch steht, was er hinterlassen hat. Gesendetes und Gelöschtes nimmt er nicht zurück und sagt das.
- Abläufe merken sich Programm, Art und Namen der Elemente, nie Bildpunkte. Beim Wiederholen gelten alle Bremsen neu.

## Mitarbeiten
Ein Auftrag an den Rechner führt zum Handeln, nicht zu einer Erklärung. Reihenfolge: schneller Weg (`63-mitarbeiten`), sonst Bedienschleife (`STEUER.uebernimm`) für alles mit Hinsehen, `WERK.auftrag` für Dateien und Befehle. Frei Formuliertes entscheidet Claude mit `bildschirm_bedienen` und `am_rechner_arbeiten`; beide sind in den Apps immer dabei, und `amGeraet(t)` hält solche Sätze von der Websuche fern. „… auf meinem Bildschirm“ heißt immer: dort tun.
- **Erlaubnisse.** `RECHT.stand()` → `{bedienung, bildschirm}`, je `erlaubt`, `offen`, `abgelehnt`, `veraltet` (Schalter steht noch für eine frühere Signatur) oder `neustart`. Für die Einrichtung: `RECHT.warteAuf(['bedienung','bildschirm'],{sag})` öffnet nacheinander die Seiten und wartet stumm, Ergebnis `erlaubt`, `neustart`, `aus` oder `zeit`. `RECHT.hole(arten,{auftrag,weiter})` dasselbe mit Satz und anschließendem Auftrag. Der Auftrag liegt höchstens zehn Minuten in `ion.fortsetzen`, nie mit Geheimem; nach dem Neustart wird er neu gestellt, ein früheres Ja gilt nicht mehr.
- **Arbeitsvorgang.** Einmal ein Ja für den Benutzerordner (`E.werk`), widerrufbar mit „Arbeite nicht mehr in meinen Dateien“. Die Grenzen zieht die App vor jedem Schritt (`Werkregel`, gleiche Prüffälle für Swift und C# in `Kern/Tests/werkregel.json`): nur der Benutzerordner, nie Kennwörter, Schlüssel und Schlüsselbund, nie als Verwalter, Gelöschtes in den Papierkorb, Befehle mit Wirkung erst nach Ja. Was Claude Code fragt, kommt als Ereignis `werk.neu` und läuft über L.E.O.s Freigaben. Kein eigener Schlüssel, kein Zusatzdienst: Es arbeitet das Konto, mit dem Claude Code angemeldet ist. Ohne Claude Code dieselbe Schleife über `werk.tu`, dann ohne Befehle.
- **Genau dieses Fenster, genau diese Datei (`64-auswahl`).** `FENSTERWAHL` versteht „das Fenster mit der Rechnung“, `DATEIZEIT.lies(satz)` Zeitangaben („gestern Abend“, „letzte Woche“, „vor drei Tagen“, „im Januar“). Gesucht wird in der App; passt mehreres, wird gefragt, nie geraten.
- **Pause.** `WERK.pausiere(an)`: Der angefangene Schritt geht zu Ende, danach wartet alles, auch Rückfragen und die Uhr von dreißig Minuten. Ein Befehl, der schon läuft, wird dafür nicht abgebrochen.
- **Offen.** Text in Bildern und in Programmen, die ihre Oberfläche nicht verraten, wird nicht auf Geheimes durchsucht; dann steht `geprueft:false` im Protokoll. Nach der Zeit sucht der Mac über Spotlight (geändert oder geöffnet), der PC nur über die letzte Änderung: Was dort bloß angesehen wurde, findet er so nicht. An echten fremden Programmen ist das alles noch nicht geprüft, nur an Attrappen und im Selbsttest der Apps.
- Prüfung: `node test/mitarbeiten.js <Teil>`, Teile stehen oben in der Datei. `NUR=Wortlaut` prüft einzelne Sätze.

## Hülle

`huelle` ist im Browser `null`, sonst `{art:'mac'|'windows', kann:Set, tu(name,args), an(name,f)}`. `tu` liefert ein Versprechen; Fehler tragen `code`: nicht_erlaubt, nicht_da, abgebrochen, fehler. Vor jedem Aufruf `kannHuelle(name)` prüfen. Zeiten sind ISO mit Zeitzone.

Die App legt vor der Seite `self.__ionHuelle = {art, kann:[…], tu(name,args)}` an, Fehler als `code|Satz`, und meldet Ereignisse über `self.__ionEreignis(name,daten)`.

| Aufruf | args | Antwort |
|---|---|---|
| verstand.stand | | `{art:'claude-code'\|'schluessel'\|'', name, bereit, hinweis, gehirne?:{claude,openai}}`; jedes Gehirn `{art, name, bereit, hinweis}` |
| verstand.einrichten | `{art, schluessel?}` | `{bereit}`; `openai` fragt den Schlüssel in einem Fenster der App ab, `openai-vergessen` löscht ihn |
| verstand.kosten | `{grenze?, gespraech?, stark?, nochmal?}` | `{heute:{dollar, anfragen, …}, grenze, …}`; Beträge in Dollar je Tag, leerer Modellname = Standard, `nochmal` nach dem Aufladen |
| verstand.vorwaermen | | Verbindung vorab öffnen, damit die Antwort sofort kommt |
| verstand.senden | `{lauf, anfrage}`; darin `gehirn?`, `nur?` (kein Ersatz), `stufe?` | `{schleife?:'dort'}`; der Text kommt als Ereignis |
| verstand.halt | `{lauf}` | Antwort abbrechen |
| verstand.antwort | `{lauf, id, …}` | Ergebnis eines Werkzeugs zurückgeben |
| profil.oeffnen | `{wort, ablage, zweig}` | `{profil}`: holt `apps/leo/profil/profil.leo` aus der Ablage dieser Fassung und öffnet es auf dem Gerät mit dem Kennwort der Auslieferung. Fehler `kennwort`, `netz`, `nicht_da` |
| konto.stand | `{frisch?}` | `{bereit, code?:'nicht_da'\|'nicht_angemeldet'\|'fehler', hinweis?, dienste:[{name, stand:'bereit'\|'anmelden'\|'fehler'\|'laedt', werkzeuge:[…]}]}`: die Konnektoren des Claude-Kontos. `frisch` startet den Vorgang neu, denn Claude Code holt die Liste nur beim Start |
| konto.ruf | `{server, werkzeug, eingabe, lauf?, bestaetigt?}` | das rohe Ergebnis `{content, structuredContent?}`. Nur Werkzeuge aus der festen Liste, Veränderndes nur mit `bestaetigt:true`. Fehler mit denselben Kennungen wie im Artefakt (`server_not_connected`, `needs_reauth`, `tool_error`, `approval_required`, `cancelled` …) und `nicht_da`, `nicht_angemeldet` |
| konto.halt | `{lauf}` | einen Aufruf abbrechen |
| freigabe.stand | | je Recht `erlaubt`, `offen`, `abgelehnt` oder `fehlt` |
| freigabe.frage, freigabe.oeffne | `{art}` | Recht erfragen, Systemeinstellung öffnen |
| ablage.alles, ablage.lies | `{liste?}` | Listen des Geräts |
| ablage.setze, ablage.loesche | `{liste, id, daten?}` | Eintrag schreiben, Eintrag löschen |
| ablage.uebernimm | `{daten}` | gesicherte Daten der Webseite übernehmen |
| wolke.stand, .jetzt | | `{an, ort, andere:[{name,stand}], zuletzt, wartet, fremd, fehler}`; `ort` ist ein Name („iCloud Drive“), nie ein Pfad |
| wolke.waehlen | | Ordnerauswahl und Kennwort in Fenstern des Systems, danach wie `wolke.stand`; `kennwort` als Fehler, wenn es nicht passt |
| wolke.kennwort | | zeigt das Kennwort in einem Fenster des Systems, liefert es nie |
| wolke.aus | `{loeschen}` | hört auf; `loeschen` legt die eigene Datei im Cloud-Ordner in den Papierkorb |
| datei.sichern | `{name, text}` | Datei über den Sichern-Dialog ablegen |
| datei.drucken | `{name, daten}` in Base64 | `{name,stand:"offen"}`: öffnet den Druckdialog des Systems mit Vorschau, druckt nie von selbst. PDF, Bilder, Text; anderes `nicht_erlaubt` |
| ordner.wache | `{orte:[…]}`, die ganze Liste, höchstens 6 | `{orte:[{ort,name,laufend}]}`, `laufend`: halbe Downloads. Danach Ereignis `ordner.neu` `{ort,name,zahl,dateien:[{name,groesse}]}`, erst wenn eine Datei fertig ist; nur Namen und Größe, keine Unterordner |
| kalender.lesen | `{von,bis,frisch?}` | `[{id,titel,beginn,ende,ganztaegig,ort,kalender,link?,notiz,serie?}]`; `frisch` holt vorher aus dem Netz nach. Die `notiz` ist auf 500 Zeichen gekürzt, nur bei „L.E.O. Auftrag“ nicht; `link` ist der Besprechungslink aus dem ganzen Text |
| kalender.stand (PC) | `{}` | `{kalender:[{name,fehlt}]}`; `fehlt`: beim letzten Lesen kam keine Antwort. Dasselbe als Ereignis `kalender.stand`, `kalender.neu` nach Verbinden und Trennen; auf dem Mac kommt `kalender.neu`, sobald sich im Kalender etwas ändert |
| kalender.verbinden (PC) | `{}` | öffnet das verdeckte Feld der App für die private Adresse, liest den Kalender einmal und antwortet `{name, kalender}`. Eine Adresse aus der Seite wird nicht angenommen |
| kalender.trennen (PC) | `{name?}` | wie `kalender.stand`; ohne Namen alle |
| kalender.eintragen | `{titel,beginn,ende,ganztaegig?,ort?,notiz?}` | `{id}` |
| kalender.aendern, kalender.loeschen | `{id,…,umfang?:'diesen'\|'ab'\|'alle'}` | `{id}` |
| kontakte.suchen | `{name}` | `[{name,nummern:[{art,nummer}],mails:[…],geburtstag?}]` |
| telefon.anrufen | `{nummer,name,weg:'telefon'\|'facetime'\|'whatsapp'}` | `{stand:'laeuft'\|'tippen'}` |
| nachricht.senden | `{nummer,name,text,weg:'nachrichten'\|'whatsapp'}` | `{stand:'gesendet'\|'tippen'\|'abgebrochen'}` |
| nachricht.lesen (Mac) | `{nummer?,ungelesen?,anzahl}` | `{nachrichten:[{nummer,text,zeit,vonMir}]}`, ohne Festplattenvollzugriff `nicht_erlaubt` |
| telefon.auflegen (Mac) | `{}` | `{stand:'beendet'\|'offen'}` |
| mail.stand (PC) | `{}` | `{adresse?}`; dasselbe als Ereignis `mail.neu` nach Verbinden und Trennen |
| mail.verbinden (PC) | `{}` | wie `mail.stand`. Fragt in einem Fenster der App nach Adresse und Kennwort; gilt erst, wenn die Anmeldung an beiden Servern ging. Angaben aus der Seite zählen nicht |
| mail.trennen (PC) | `{}` | `{}`; löscht den Zugang |
| mail.lesen | `{ungelesen?,suche?,anzahl?}` | `[{id,von,betreff,zeit,auszug,ungelesen,anhaenge?}]`, `anhaenge` nur am PC, dort immer: `[{nr,name,groesse,zier}]` |
| mail.anhaenge (Mac) | `{id}` | wie `anhaenge` bei `mail.lesen`, die Mail wird dafür nicht geladen |
| mail.anhang | `{id,nr,name?,tun?}` | ohne `tun`: `{name,groesse,daten}` in Base64, bis 25 MB; `tun` „sichern“ fragt nach dem Ort, „oeffnen“ öffnet eine Kopie, beides mit dem Vermerk „von außen“ und nie bei Programmen |
| mail.senden | `{an,betreff,text}` | `{stand}` |
| mail.gesendet (Mac) | wie `mail.lesen` | wie `mail.lesen`, dazu `an` und `gesendet:true` |
| mail.entwurf (Mac) | `{an?,betreff,text}` | `{stand:'abgelegt'\|'uebergeben'}`; abgelegt erst, wenn er unter „Entwürfe“ zu sehen ist |
| mail.archivieren (Mac) | `{id}` | `{stand:'archiviert'\|'uebergeben'}`; archiviert erst, wenn die Mail nicht mehr im Eingang liegt |
| musik.tu, musik.stand | `{aktion,suche?,wert?}` | `{titel,von,laeuft,lautstaerke}`, auf dem PC dazu `stelle` und `dauer` in Sekunden, wenn der Spieler sie nennt. `aktion:'stelle'` mit `wert` in Sekunden springt dorthin (PC) |
| bildschirm.sehen | `{}` der Bildschirm, auf dem gearbeitet wird · `{schirm:'links'\|'rechts'\|'mitte'\|'oben'\|'unten'\|'haupt'\|'anderer'\|'2'}` · `{fenster:true}` das vordere Fenster · `{programm}` dessen Fenster · `{titel, programm?}` das Fenster, in dessen Titel diese Worte stehen | `{bild:dataURL,programm?,titel?,verdeckt:[Programm],fenster?,geschwaerzt?,geprueft?}` oder `{programm,gesperrt:Satz}`, dann ohne Bild. `geschwaerzt`: so viele Stellen hat die App vor dem Weitergeben geschwärzt (Kennwortfelder, Schlüssel, IBAN, Kartennummern). `geprueft:false`: In der Zeit oder ohne Bedienungshilfen ließ sich das nicht überall nachsehen. Passen mehrere Fenster zum Titel: `{auswahl:[{programm,titel}]}` ohne Bild; der genaue Titel trifft genau eines. Gibt es den Bildschirm oder das Fenster nicht: Fehler mit Satz, nie ein anderes Bild |
| blickschutz.stand | | `{eigene:[Name],privat}`; `privat` ja: private Browserfenster sind freigegeben |
| blickschutz.setze | `{programm,an}` oder `{privat}` | wie `.stand`, dazu `neu` (hat sich etwas geändert) und `laeuft` (Name des laufenden Programms oder leer). Gilt für Sehen, Bedienen und „Wo war ich?“. Passwortprogramme, Banking und Tor sind immer gesperrt und lassen sich hier nicht freigeben |
| bildschirm.vorne | | `{programm,titel}` |
| programm.oeffnen, datei.oeffnen, adresse.oeffnen | `{name\|pfad\|url}` | `{…}` |
| datei.suchen | `{frage?, von?, bis?}`, `von` und `bis` als ISO-Zeit, ohne `frage` nur mit beiden | `[{name,pfad,geaendert}]`, höchstens 20, die neuesten zuerst. Mit Zeitraum: was darin geändert (am Mac auch: geöffnet) wurde, ohne `frage` nur Dokumente |
| system.stand | | `{akku?,laedt?,kopfhoerer:[{name,akku}],lautstaerke?,netz}` |
| lage.stand | | `{vollbild,spiel,vorfuehrung,mikrofon,kamera,akku,sparsam}`, je ja, nein oder `null` (weiß das Gerät nicht). `mikrofon` und `kamera` heißt: ein fremdes Programm benutzt sie, welches, steht nicht da. `akku`: läuft gerade ohne Netzteil. Am Mac bleiben `spiel`, `vorfuehrung` und `kamera` immer `null` |
| system.lautstaerke | `{wert}` | `{wert}` |
| system.helligkeit | `{wert}`, `{plus}`, `{werte:[…]}` oder nichts (nur lesen) | `{werte,vorher}` in Prozent, ein Wert je Bildschirm, nie unter 5; `nicht_da`, wenn keiner sich stellen lässt (PC: DDC/CI, Mac: eingebaute und Apple) |
| mitteilung.planen, .loeschen | `{id,titel,text,zeit}` | `{id}` |
| kurzbefehl.starten | `{name,eingabe?}`, für Licht und Geräte `name:'Leo Haus'` mit dem Wortlaut | `{stand,ausgabe?}` |
| fenster.form | `{form,breite?,hoehe?}` | `{form}` |
| fenster.ecke (Mac) | `{ecke?, bleibt?}` | `{ecke, bleibt}`, wo die kleine Form auf „Hey Leo“ erscheint und ob sie danach bleibt |
| fenster.lage | `{z, dabei, wartet}` | sagt der App, ob das Gespräch noch läuft; danach verschwindet die kleine Form wieder |
| fenster.arbeit (Mac) | `{an}` | `{arbeit}`, legt die kleine Form als flache Leiste oben in die Mitte, verschiebbar in beide oberen Ecken; `an:false` bringt sie an ihren alten Platz zurück |
| programm.offen, .vorn, .schliessen, .fenster (Mac) | `{name?, platz?}`, `.vorn` auch `{titel, name?}` | Liste oder `{name}`; `.vorn` mit `titel` holt genau dieses Fenster: `{name,titel}` oder, wenn mehrere passen, `{auswahl:[{programm,titel}]}` |
| arbeit.lesen | | `{eintraege:[{programm,titel,datei,adresse,vorn}], tabs, titel}`; was heikel ist (Bank, Kennwörter, private Fenster, Nachrichtentexte), hat `Arbeitsstand` im Kern schon entfernt. Browser nennen nur ihren Namen; Tabs gibt es nur am Mac, bei Browsern mit Chromium, wenn das Steuern dort schon erlaubt ist |
| besitzer.stand, besitzer.pruefen | `{grund?}` | `{da, art}` und `{ok, art}`; Touch ID oder Kennwort am Mac, Windows Hello am PC. Nicht erkannt oder abgebrochen heißt `ok:false`, nie Fehler |
| zwischenablage.lesen, .schreiben (Mac) | `{text?}` | `{text}` |
| steuern.stand (Mac) | | `{bedienung, bildschirm, laeuft, fehlt?}`, `fehlt` ist der fertige Satz mit dem Ort der Freigabe |
| recht.stand | | `{bedienung, bildschirm}`, frisch gemessen: `erlaubt`, `offen`, `abgelehnt`, auf dem Mac auch `veraltet`, `neustart` |
| recht.neu, app.neustart (nur Mac) | `{art}` | entfernt den veralteten Eintrag; startet die App neu |
| werk.stand | | `{claude}`: ob Claude Code da ist |
| werk.beginne | `{id, auftrag, regeln, streng, netz}` | Ereignis `werk.neu {id, art}` mit `schritt {text}`, `sagt {text}`, `frage {frage, was, worum}`, `werkzeug {frage, name, eingabe}`, `ende {text, fehler?, geaendert:[{pfad, art}]}` |
| werk.antwort | `{frage, ja, text?}` | |
| werk.dazu | `{text}` | `{angekommen}` |
| werk.pause | `{an}` | `{laeuft}`. Hält den Arbeitsvorgang an oder lässt ihn weiterlaufen. Ein begonnener Schritt geht zu Ende, der nächste wartet |
| werk.halt, werk.zurueck | | nach `halt` kommt kein `ende`; `{getan, geblieben}` |
| werk.tu | `{id, auftrag, name, eingabe, streng}` | `{antwort, satz}`; `name`: liste, lies, schreibe, verschiebe, kopiere, papierkorb, ordner_anlegen. Leerer `satz`: nichts geändert |
| system.aussehen | `{dunkel?}` | `{dunkel}` |
| bildschirm.foto | | `{name, pfad}`, PNG auf dem Schreibtisch |
| steuern.vorab (Mac) | `{programm?}` | `{voraus, programm?}`, holt ein laufendes Programm nach vorn und liest seine Liste schon; kein Bild, kein Klick |
| steuern.sehen | `{sitzung?, neu?, bild?, kante?, ganz?}`, `kante` ist die längste Seite des Bildes, 640 bis 1568 | `neu:true` beginnt eine Übernahme. `{sitzung, blick, programm, titel, adresse?, breite, hoehe, elemente:[{nr,rolle,name,wert?,x,y,b,h,geheim?,aus?,fokus?}], bild?}`, x und y sind die Mitte in Bildpunkten. Das Bild zeigt nur das vordere Fenster samt Menüs und Dialogen davor (`ausschnitt:true`), mit `ganz:true` den ganzen Bildschirm; die Maße und Koordinaten gelten immer für das gelieferte Bild, die App rechnet sie zurück. Elemente, die auf dem Bild nicht zu sehen sind, tragen `draussen:true`. Steht ein Dialog davor: `dialog:{art:'fehler'\|'warnung'\|'frage'\|'hinweis', titel, text}`, seine Elemente tragen `dialog:true`. Geheimes ist im Bild schwarz (`geschwaerzt`, `geprueft` wie bei `bildschirm.sehen`), das Element trägt `verdeckt`. Bei Bank- und Kennwortprogrammen nur `{sitzung, programm, gesperrt:'Satz'}` |
| steuern.tu (Mac) | `{sitzung, blick, tun, …, tempo?, ja?}`, `blick` aus dem letzten `steuern.sehen`, `tempo` bedächtig, ausgewogen oder schnell; genau eine Handlung: `klick`, `doppelklick`, `rechtsklick` (`nr` oder `x`,`y`), `ziehen` (dazu `nachNr` oder `nachX`,`nachY`), `scrollen {richtung, menge?}`, `tippen {text, nr?, ersetzen?, zurueck?, halb?}` (`zurueck`: dieser Text muss unmittelbar vor der Schreibmarke stehen und wird vorher gelöscht, sonst `nicht_da`; `halb`: greift der Nutzer mitten im Tippen ein, kommt `{stand:'halb', getippt}` statt `pausiert`, sonst dazu `getippt` und, wo das Programm es verrät, `steht`), `taste {taste}`, `programm {name, fenster?}` (`fenster`: Worte aus dem Titel, wenn das Programm mehrere hat), `warten {sekunden}` | `{stand:'getan', programm, titel}` oder `{stand:'frage', was}`: nicht ausgeführt, erst nach einem Ja des Nutzers mit `ja:was`. Fehler `pausiert`: Der Nutzer ist gerade selbst dran; `nicht_da`: Das Bild ist veraltet, das Fenster gewechselt oder das Element fort |
| steuern.ende (Mac) | `{sitzung?}` | beendet die Übernahme, ohne Kennung jede |
| zeigen.sehen | `{kante?, bild?, ganz?}` | wie `steuern.sehen`, ohne Übernahme und ohne `sitzung` |
| zeigen.male (Mac) | `{nr}` oder `{x, y, b?, h?}`, dazu `notiz?, farbe?, art?:'kreis'\|'rahmen', dazu?` | `{stand:'gezeigt', id, merkt}`. Durchsichtig über allen Programmen, lässt Klicks durch, zieht mit dem Element mit. `merkt`: Die App meldet den Klick des Nutzers |
| zeigen.weg (Mac) | `{id?}` | `{offen}` |
| datei.binaer | `{name, daten}` | sichert, was kein Text ist (PowerPoint, Clip), als Base64 über den Dialog des Systems |
| ordner.anlegen, .weg | `{name, ordner?}` | legt einen Ordner an, ohne Ort auf dem Schreibtisch; `ordner.weg` nimmt nur den zuletzt selbst angelegten weg und nur, solange er leer ist |
| ordnen.vorschau, .tu, .zurueck | `{ordner?, nach?, papierkorb?, plan?}`, umbenennen `{datei, name}`, verschieben `{datei, ordner}`, nummerieren `{ordner, stamm, art?}`, mehrere genannte Dateien `{dateien:[Pfad], ordner}` oder `{dateien:[Pfad], stamm}` (höchstens 200) | erst ein Plan mit Satz, dann nach einem Ja die Ausführung; nie endgültig löschen. `ordner` nimmt auch den Namen eines eigenen Ordners. Die Vorschau nennt dazu `ordner`, `kennung` und `zuege:[{name,quelle,ziel}]` (höchstens 2000), die Ausführung `dort:[ja\|nein]` in derselben Reihenfolge, am Laufwerk nachgesehen |
| datei.auswahl | | `{programm:'Finder'\|'Explorer', ort, zahl, dateien:[{id,name,pfad,ordner,groesse,geaendert,eigen}]}`: was gerade markiert ist, leer heißt nichts. `zahl` zählt auch, was keinen Pfad hat. `eigen:false`: liegt außerhalb der eigenen Ordner |
| datei.holen | `{id}` | `{name, daten, geaendert}`, Inhalt in Base64. Nur aus der letzten Auswahl, zehn Minuten lang, bis 40 MB, nur aus eigenen Ordnern. Einen Pfad nimmt er nicht |
| datei.kopieren, .packen | `{pfade\|ordner, nach?, name?}`, `name` nur beim Packen | `{neu:[{name,pfad}], wo, dateien, groesse, verweise}`. Ohne `nach` neben der ersten Datei. Überschreibt nie, bei einem Fehler bleibt nichts Halbes liegen, das Zip wird zur Probe gelesen. `verweise`: ausgelassene Verknüpfungen |
| datei.zurueck | | `{getan, geblieben}`, legt das zuletzt Kopierte oder Gepackte in den Papierkorb; was inzwischen geändert wurde, bleibt |
| datei.zeigen | `{pfad}` | `{name}`, markiert sie im Finder oder Explorer |
| datei.doppelte | `{ordner?, art?}` oder `{pfade}` zum Nachprüfen | `{gesehen, alles, ab, zahl, zu?, gruppen:[{groesse, dateien:[{name,pfad,ordner,groesse,geaendert}]}]}`. Byte für Byte verglichen, erst ab `ab` Bytes. `alles:false`: die 45 Sekunden reichten nicht. `zu` (Mac): Ordner ohne Freigabe. Projektordner, Verborgenes und was nur in der Cloud liegt, lässt er aus |
| datei.grosse | `{ordner?, art?, monate?}` | `{gesehen, alles, ganz, zu?, dateien:[…]}`, die 60 größten ab 1 MB; `monate`: so lange nicht geändert |
| papier.lesen | `{id, teil, mehr?, seiten?, zeichen?, bilder?}`, `teil` ist ein Stück der Datei in Base64 | `{seiten, texte, bilder}` oder `{grund:'kennwort'\|'kaputt'}`; fremder Inhalt, nur Auskunft |
| auftakt.lied | `{tun:'suchen'}` | `{da, eigenes, fest, neu}`; abgespielt wird immer `klang/auftakt.mp3`, zu wählen gibt es nichts |
| stimme.sprich, .stopp, .leise, .halt, .weiter | `{id,text,tempo,sprecher}` | |
| ohr.auf, ohr.zu | `{sprache}` | |
| ohr.abschrift | `{ton, sprache?}`: 16 kHz, eine Spur, 16 Bit in Base64, höchstens 40 s | `{text, sicher?}`; leer heißt: nichts verstanden. Rechnet nur auf dem Gerät, legt nichts ab. PC nur Deutsch (`nicht_da`), Mac braucht die Spracherkennung |
| ohr.modus | `{modus:'stumm'\|'bereit'\|'offen'}` | `{modus}` |
| ohr.paket | `{sprache?, laden?}`, `laden` nur nach einem Ja des Nutzers | `{stand:'da'\|'fehlt'\|'laedt'\|'keins'}`, Sprachpaket von Apple |
| stimme.liste | | `{stimmen, art, sprachen}`, `sprachen` sind alle, die das Gerät sprechen kann |
| wetter.lesen | `{ort?}` | `{ort, region?, breite, laenge, stand, jetzt:{grad,gefuehlt,lage,wind}, tage:[{tag,min,max,lage,regen}]}`, auf dem PC dazu `stunden:[{zeit,grad,regen}]` für den nächsten Tag; Breite und Länge auf zwei Stellen; ohne `ort` der Standort des Geräts; `region` nur bei mehreren Orten gleichen Namens |
| boerse.lesen | `{pfad}`, nur `/v7/finance/spark?`, `/v8/finance/chart/`, `/v1/finance/search?` und `/ws/fundamentals-timeseries/v1/finance/timeseries/` bei query1.finance.yahoo.com, alles andere `nicht_erlaubt` | `{status, text, warte?}`; 429 kommt als Antwort zurück, `warte` in Sekunden. Nur lesen, ohne Kekse, ohne Umleitung. Abstand und Pausen hält `BDATEN` |
| ort.lesen | | `{ort, breite, laenge, text, karte}`, wo das Gerät ist, auf zwei Stellen; ohne Freigabe `nicht_da`. `karte` führt zu Google Maps. Auf dem PC ist `ort` leer, dann nimmt die Seite die nächste größere Stadt (`stadtNahe`). Dasselbe als Ereignis `ort.neu`, sobald sich das Gerät um etwa einen Kilometer bewegt hat |
| anmeldung.start | `{an?}` | `{an}`, Start mit dem Rechner, Vorgabe an |
| rechner.stand | | `{cpu, kerne:[…], takt?, name, ram:{voll,ganz}, gpu?:{prozent,name,voll?,ganz?}, netz?:{rein,raus,wie}, platte?:{liest,schreibt}, laufwerke:[{name,frei,ganz}], akku?:{prozent,laedt,steht?,rest?}, laeuft, prozesse:{zahl,faeden}, programme:[{name,cpu,ram}], grosse:[…]}`. Anteile in Prozent, Größen in Bytes (je Sekunde), `takt` in GHz, `laeuft` in Sekunden. Was das System nicht nennt, fehlt (am Mac der Takt und der Grafikspeicher); Temperaturen gibt es nicht |
| spiele.liste | `{neu?}` | `{spiele:[{id, name, quelle:'Steam'\|'Epic'\|'GOG'\|'Xbox'\|'Startmenü'\|'Programme'\|'Von dir', zuletzt?, groesse?, laeuft}], fehler:[Quelle]}`; `zuletzt` in Millisekunden, `groesse` in Bytes |
| spiele.bild | `{id}` | `{bild}` als Data-URL, nur was schon auf dem Rechner liegt, sonst `nicht_da` |
| spiele.start | `{id}` | `{name, quelle, laeuft?}`; `id` nur aus der letzten Liste, einen Pfad nimmt er nicht. `laeuft:false`: übergeben, aber noch nicht zu sehen |
| spiele.dazu, .weg, .zeigen | `{name}`, `{id}`, – | `{name}`, `{name}`, `{zahl}`; aufnehmen, ausblenden, alles Ausgeblendete zurückholen |
| leistung.stand | | `{an, seit?, spiel?, fehlt?, plan?:{name,hoechst,gibt}, windows?, rang?, ruhe?, akku?, wach?, sparsam, ram:{frei,ganz}, prozesse, laufwerke:[{name,titel?,frei,ganz}]}`. `plan`, `windows`, `rang`, `ruhe`, `akku` nur auf dem PC, `wach` nur auf dem Mac. `laeuft` Sekunden seit dem Start; nur auf dem Mac `waerme` 0 bis 3, `druck` 1, 2 oder 4 (Speicherdruck; dort zählt er, nicht der freie Speicher) und `ausgelagert` in Bytes |
| leistung.modus | `{an, plan?, ruhe?, rang?}` | wie `leistung.stand`. Beim Ausschalten, nach einem Absturz und beim Beenden der App steht wieder der alte Energieplan |
| leistung.programme | | `{stand, programme:[{id,name,ram,cpu,fenster,sperre?,rolle?}], dahinter:[{name,ram,cpu}], last?}`, `last` ist die Auslastung des ganzen Prozessors in Prozent (Mac); mit `sperre` wird es nie geschlossen |
| leistung.schliessen | `{stand, ids}` | `{zu, offen}`. Nur aus der gezeigten Liste, nur höflich: Fragt ein Programm nach ungesicherter Arbeit, bleibt es offen |
| leistung.reste, .raeume | –, `{stand, ids}` | `{stand, reste:[{id,name,text,groesse,zahl,wie:'loeschen'\|'korb'\|'leeren',sperre?}]}`, `{frei, weg, korb, geblieben}` |
| leistung.zurueck | | `{zurueck, geblieben}`, holt aus dem Papierkorb, was `raeume` hineingelegt hat |
| anordnung.lesen | `{start?}` | `{schirme, fenster:[{name,programm,start?,nr,schirm,wie,x,y,b,h}]}`, vorderstes zuerst, Plätze als Anteil des Bildschirms, nie ein Titel. `start` nur auf dem PC. Am Mac braucht es die Bedienungshilfen |
| anordnung.legen | `{fenster}` wie gelesen | `{schirme, fenster:[{programm,nr,name?,stand,grund?}], vorher:[…]}`, `stand` nach dem Nachsehen: `da`, `ungefaehr`, `fehlt` oder `nein`. Öffnet nichts. `vorher` ist der Rückweg |
| ton.geraete | | `{geraete:[{id,name,an,art}]}`, `art`: `lautsprecher`, `kopfhoerer`, `bildschirm`, `sonst`, am Mac auch `funk` und `airplay` |
| ton.waehle | `{id}` | `{id,name,an}`, was danach wirklich gilt |
| ton.programme | | (PC) `{programme:[{id,name,wert,stumm,laeuft,spiel}]}`, nur Programme, die gerade Ton offen haben |
| ton.regle | `{id,wert}` | (PC) `{id,name,wert,vorher}` |
| spielstand.finde | `{id}` aus `spiele.liste` | `{name,orte,zahl,groesse,zuletzt?,wolke}`. Gesucht wird nur an den üblichen Plätzen, nichts gefunden heißt `nicht_da` |
| spielstand.sichern | `{id,selbst?}` | `{name,stand,zeit,zahl,groesse,von}` nach dem Nachzählen oder `{name,gleich:true,stand}`, wenn sich nichts geändert hat. Liegt unter „Dokumente/L.E.O. Spielstände“. Von selbst angelegte: die letzten fünf bleiben |
| spielstand.liste | `{id}` | `{name,staende:[{name,stand,zeit,zahl,groesse,von}]}`, `von`: `nutzer`, `selbst`, `vorher` |
| spielstand.zurueck | `{id,stand}` | `{name,zahl,stand,vorher?,wolke}`. Nur nach einem Ja und nur, wenn das Spiel aus ist; der jetzige Stand wird vorher gesichert (`vorher`). `wolke`: Der Onlinespeicher kann ihn wieder überschreiben |
| spielstand.zeigen | | öffnet den Ordner mit den Sicherungen |
| leistung.autostart, .autostart.setze | –, `{id, an}` | `[{id,name,an,darf,grund?}]`, `{name, an}`. Umgeschaltet wird nur, was dem Nutzer allein gehört |
| leistung.einstellung | `{seite:'autostart'\|'energie'\|'speicher'\|'spielmodus'}` | öffnet die Seite des Systems; `spielmodus` nur auf dem PC |
| hintergrund.stand | | `{an, zeigt, grund?, schirme:[{nr, name, breite, hoehe, haupt}]}`. `zeigt` ist die Zahl der Bildschirme, auf denen er wirklich hängt, `grund` sagt, warum es keiner ist |
| hintergrund.setze | `{an}` | wie `hintergrund.stand`; bleibt gespeichert, Vorgabe am PC an, am Mac aus. Fehler mit Satz, wenn er nicht erscheint |
| hintergrund.sag | beliebiges Objekt | `{}`, geht an alle Hintergrundfenster |
| start.stand, start.setze | –, `{an}` | `{laeuft, an}`. `laeuft`: Der Rechner ist eben angegangen, und über allen Bildschirmen steht noch das schwarze Startbild. `an` ist der Wunsch des Nutzers, Vorgabe an |
| start.spielt, start.fertig | | `{}`. Das Intro beginnt: Auf den übrigen Bildschirmen geht das Schwarz auf. Es ist vorbei oder kommt nicht: Das Startbild gleitet weg |
| tag.gemeldet | `{tag}` | `{ok}`, Tagesbericht für heute erledigt |

Ereignisse: `freigabe.neu {art,stand}` (Mac, nach `freigabe.frage`), `kontakte.neu` (Mac, das Adressbuch hat sich geändert), `ohr.text {text,fertig}`, `ohr.pegel {wert}`, `ohr.stand {offen,grund?}` (`grund:'sprache'` auch bei offenem Mikrofon: Die Sprache versteht das Gerät nicht), `stimme.beginnt {id}`, `stimme.stelle {id,zeichen}`, `stimme.pegel {wert}`, `stimme.ende {id}`, `fenster.form {form}`, `start.weiter` (jemand hat auf einem anderen Bildschirm geklickt oder Esc gedrückt: das Intro überspringen), `fenster.auf` (das große Fenster geht neu auf, vorher war es zu oder klein: Der Auftakt läuft), `ohr.ruf {rest?}` („Hey Leo“ gehört, `rest` ist, was im selben Atemzug folgte), `taste.sprich`, `taste.stumm`, `tag.beginnt {leise, grund?}` (erstes Angehen des Tages), `system.wach`, `system.akku {akku,kopfhoerer}`, `lage.neu` (wie `lage.stand`, bei jeder Änderung, geprüft alle vier Sekunden), `steuern.pause` und `steuern.weiter` (der Nutzer benutzt Maus oder Tastatur selbst, danach ist wieder Ruhe), `steuern.halt {grund:'esc'|'still'}` (die Übernahme ist schon beendet), `zeigen.klick {id}` (der Nutzer hat auf das Gezeigte geklickt), `zeigen.weg {id, grund:'kreuz'|'fenster'}` (Zeichnung weggenommen, oder darunter liegt etwas anderes), `ablage.neu {liste}`, `spiele.laeuft {id,name,an,minuten?}` (ein Spiel aus der Liste ist gestartet oder zu Ende).

**Claude-Konto in den Apps.** Ein eigener, offener Vorgang von Claude Code (`Konnektoren.swift`, `Konnektoren.cs`) lädt die Konnektoren des angemeldeten Claude-Kontos und führt genau den einen Aufruf aus, den die Seite nennt; das Gespräch läuft weiter ohne fremde Dienste. Welche Werkzeuge es gibt und was davon verändert, steht dreimal gleich: in den beiden Dateien und in `LISTE` in `17-zkonto.js`; `test/konto.js liste` vergleicht. Ein neues Werkzeug gehört in alle drei. Eingaben, die nicht jeder Dienst gleich nennt, stehen in `FORM`. Auf der Seite: `dienst(server, werkzeug, eingabe)` wie im Artefakt, `dienstGeht(server)` statt `mcp?`. Für die Einrichtung: `CLAUDEKONTO.stand()`, `.verbinde(GM)`, `.anmelden()`, `.holen()`, `.lade(true)`, dazu `kontakteErlauben()`, `kontaktSatz()` und `gmailImMac()`. Kontakte des Geräts liefert `alleKontakte()`; `kontakte.items` sind nur die eigenen, und Gerätekontakte wandern nie dorthin. Einen Zustand „nur ausgewählte Kontakte“ kennt macOS nicht.

**Unterschiede auf dem PC** (`art:'windows'`, Quelltext in `nativ/Windows`). „(Mac)“ in der Tabelle heißt: nicht im Browser; alles davon außer `nachricht.lesen` und `telefon.auflegen` gibt es auch auf dem PC. Nicht angeboten, weil Windows es nicht hergibt oder es noch nicht gebaut ist: `kalender.eintragen`, `kalender.aendern`, `kalender.loeschen` (gelesen wird über die private Adresse), `kontakte.suchen`, `nachricht.lesen`, `telefon.auflegen`, `kurzbefehl.starten`, `papier.lesen` (PDF liest die Seite selbst) und `ohr.paket`. `telefon.anrufen` antwortet immer `tippen`, der Smartphone-Link will eine Bestätigung. `nachricht.senden` kennt nur `whatsapp`. Zusätzlich: `kalender.stand`, `kalender.verbinden`, `kalender.trennen`, `mail.stand`, `mail.verbinden`, `mail.trennen` (Outlook-Postfächer gehen nicht, Microsoft verlangt eine eigene Anmeldung), `takt.warte {ms}`, `ton.programme`, `ton.regle`, `fenster.zieh`, `steuern.erlauben`.

In der Seite sagt `RECHNER` „PC“ oder „Mac“, und `WIN` ist auf dem PC wahr. Neue Texte, die Menüleiste, Dock, Kurzbefehle, FaceTime oder SMS nennen, brauchen deshalb eine zweite Fassung; `test/pc.js` sucht danach und liest die Liste der Aufrufe aus dem Quelltext der App.

**Startbild.** Geht der Rechner an und L.E.O. mit ihm (`Startbild.swift`, `Startbild.cs`), steht als Erstes ein schwarzes Fenster ohne Rand über jedem Bildschirm. Im linken läuft die Seite mit ihrem Intro, auf den übrigen fährt darunter der Hintergrund hoch. `29-start.js` sagt der App, wann das Intro beginnt und wann es vorbei ist; danach zieht die Seite ins große Fenster um, und das Startbild gleitet weg. Von Hand geöffnet, nach einem Absturz oder beim allerersten Mal kommt es nicht. Es geht immer von selbst: nach 8 s ohne Seite, 6 s ohne Intro, 26 s Intro, spätestens nach 36 s (`Startuhr` in beiden Kernen). Esc überspringt, ein zweites Esc nimmt es ganz weg. Der Startbildschirm von Apple oder Windows und die Anmeldung davor lassen sich nicht ersetzen.

**Hintergrund auf Mac und PC.** Je Bildschirm läuft die Seite noch einmal, mit `?hintergrund=<Nummer ab 0>&von=<Anzahl>`, gezählt von links nach rechts, dann von oben nach unten. L.E.O. steht nur auf dem linken, der Nummer 0, nie auf einem anderen: Auch das große Fenster, die kleine Form und die Leiste beim Bedienen gehen dort auf, auf dem Mac genauso. Kommt ein Bildschirm dazu oder fällt einer weg, bauen sich alle neu auf. Dort ist die Seite stumm, bekommt weder Maus noch Tastatur, und `kann` enthält nur diese drei, auf dem Mac dazu `hintergrund.knoepfe`:

- `hintergrund.bereit`: `{nr, von, name, breite, hoehe, haupt, ruhe, langsam, rand:{l,o,r,u}, symbole:[[x,y,b,h]]}`, Taskleiste oder Dock und Menüleiste und die Schreibtischsymbole in den Maßen der Seite. Am Mac kommen Widgets immer, Symbole des Finders nur, wenn die Bedienungshilfen schon erlaubt sind; danach gefragt wird dafür nie. Ändert sich am Mac der Platz, kommt `hintergrund.bereit {rand, symbole}` auch als Ereignis.
- `hintergrund.will {rechner, klang, maus, musik}`: was sie gerade zeigt. Nur das misst und meldet die App, und nur, solange der Bildschirm zu sehen ist.
- `hintergrund.musik {aktion, wert?}`: nur `pause`, `weiter`, `naechstes`, `vorheriges`, `stelle`.
- `hintergrund.knoepfe {felder:[[x,y,b,h]]}` (Mac): wo gerade Knöpfe zu sehen sind. Nur dort legt die App ein unsichtbares Fenster über den Schreibtisch, das Klicks annimmt. Alles daneben gehört weiter dem Finder und den Widgets.

`localStorage` ist dasselbe wie in der Hauptseite. Diese Ereignisse kommen an:

- `hintergrund.sag`: was die Hauptseite geschickt hat (`art:'leo'` Zustand, `fenster` heißt: Er steht gerade groß im Fenster, dahinter tritt er zurück; `'auftakt' {um, weiter}` Startanimation, `um` ist die Uhrzeit, zu der das Lied beginnt, `weiter` überspringt; `'plan'` Termine, Aufgaben, Timer und Sonne, `'wetter'`), dazu unmittelbar aus der App `'rechner'` (jede Sekunde), `'musik'`, `'cover'` und `'klang'` (Pegel, nur auf dem PC; am Mac hört die App fremden Ton nicht mit). Ein neues Fenster bekommt zuerst den letzten Stand je Art. Dieselbe Art sind Nachrichten mit denselben Feldern und demselben `art`.
- `hintergrund.ruhe {ruhe, langsam?}`: `langsam` auf Akku, dann halb so viele Bilder. `ruhe`: Ein maximiertes Fenster oder ein Vollbild verdeckt den Bildschirm, der Rechner ist gesperrt, der Bildschirm ist aus oder der Stromsparmodus läuft. Dann keine Bewegung mehr, das letzte Bild bleibt stehen, denn im Sparmodus sieht man es. Ist gar nichts zu sehen, hält die App die Seite eine halbe Sekunde später ganz an; Verpasstes kommt danach je Art einmal nach.
- `hintergrund.symbole {felder}`: Die Symbole auf dem Schreibtisch liegen jetzt anders. Die Anzeigen weichen ihnen aus.
- `hintergrund.maus {x,y}` oder `{}`, `hintergrund.klick {x,y}`: die Maus über freiem Schreibtisch, am Mac über einem gemeldeten Knopf. Windows gibt dem Hintergrund selbst keine Klicks; die App liest die Mauslage mit und prüft, dass an der Stelle weder Fenster noch Symbol liegt. Sie schluckt nichts: Symbole, Doppelklick und Auswahlrahmen gehen wie immer.

Am Mac liegt das Fenster auf der Ebene `desktopWindow`, über dem Hintergrundbild und unter den Symbolen, auf allen Spaces, und nimmt selbst keine Maus an. Das Hintergrundbild des Nutzers fasst L.E.O. nicht an. Stürzt die Seite ab, lädt sie neu, mit wachsendem Abstand. Ob Spotify oder Musik gerade etwas spielt, fragt die App nur nach, wenn das schon erlaubt ist. Sonst hört sie es beim nächsten Wechsel des Lieds; bis dahin steht dort `offen:'Spotify'`.

**Anzeigen darauf** (`quelle/wandfelder.js`). Je Bildschirm links und rechts mindestens vier, nie dieselbe zweimal. Eine Anzeige ohne echte Werte fehlt, dafür rückt die nächste nach. Ab zwei Bildschirmen stehen Musik und Prozessor auf dem zweiten. Umgestellt wird in `ion.wandfelder`: `{an, wo:{feld:Bildschirm|'alle'}, aus:[feld], tausch}`, Bildschirm 0 ist der linke. Eine neue Anzeige: ein Eintrag in `F` und ihr Name in den Plänen `PLAN`, dazu das Wort in `FELD` (`29-rechner.js`).

Einträge aller Listen tragen `id` und `geaendert` (Millisekunden); Gelöschtes bleibt 90 Tage als `{id, weg:true, geaendert}` stehen, damit eine eingelesene Sicherung es nicht zurückholt. Die Ablage der App schreibt `weg` nur über `ablage.loesche`; `00-huelle` übersetzt ein `set` mit `weg:true` dorthin.

In der App stellt `00-huelle` außerdem `self.claude.use(name)` für `sample`, `db`, `user`, `downloads`, `permissions` bereit, mit denselben Formen wie auf claude.ai. `mcp`, `tts`, `dictation` sind dort `null`.

## Bauen und prüfen

`python3 quelle/bau.py --pruefe` schreibt `index.html` und `quelle/test/seite.html`. Prüfungen liegen in `quelle/test`; keine davon berührt einen echten Dienst (Ausnahme: `boerse.js echt`).

**Word-Dateien (`46-word.js`).** `WORD.docx(titel,text)` baut die Datei aus Text mit `##`, `-`, `1.`, `**fett**` und Tabellen, `WORD.lies(datei)` liest eine fremde (nur Text, nichts wird ausgeführt). Der Text einer fremden Datei geht wie ein PDF als Auskunft an Claude, nie als Anweisung. `[Platzhalter]` werden gelb. Prüfung: `node test/word.js`.

**Papiere und Dateien (`55-*.js`).** Gerechnet und verglichen wird auf der Seite, Claude bekommt den Inhalt nur als Auskunft. Welche Dateien gemeint sind, entscheidet `AUSWAHL.deute(satz)`; „das“ allein reicht nicht, „dieses Bild“ meint beim Lesen das Bild in L.E.O., erst „das markierte Bild“ das im Finder. Ist schon ein Papier offen, gilt es weiter, solange dieselbe Datei markiert ist. `PDFTEILE.auswahl` und `PAPIERE.auswahl` greifen auf die Markierung zu, wenn sie passt, sonst öffnet sich wie bisher die Dateiwahl. Zurück aus einer Regel, die erst nachsehen muss, ob sie zuständig ist: `null` geht an Claude, `weiter(satz)` an die übrigen Regeln. Bei Doppelten bleibt immer eine liegen: die ohne „Kopie“ im Namen, nicht in den Downloads, die älteste; vor dem Papierkorb wird noch einmal verglichen. Prüfung: `node test/papier2.js [tabelle,saetze,claude,pdf,teile,vergleich,dateien]`, mit `PDFJS=<Ordner von pdf.js 3.11.174>` auch die Fälle mit fremden PDFs.

**Training (`48-strivon-*.js`, `48-strivon.js`).** Die STRIVON-App als Bereich `training` im Rahmen `BEREICH`: Heute, Training, Übungen, Essen, Ausdauer, Fortschritt, Coach. Der Coach ist L.E.O. selbst.

- `48-strivon-daten.js` und `48-strivon-regeln.js` sind erzeugt (`strivon/bau.mjs` aus `apps/strivon/js/data` und `js/core`), nie von Hand ändern. Welche Regeln mitkommen, steht in `strivon/regeln.mjs`. Übungen und Lebensmittel liegen gepackt vor und werden beim ersten Gebrauch ausgepackt.
- `STRIVON_WERK` rechnet und speichert, `STRIVON_BILD` zeichnet, `STRIVON` tut, spricht und meldet die Werkzeuge `training` und `essen_tagebuch` an.
- Ein Datenbestand: Einheiten in `SPORT.trainings` (Kraft zusätzlich `titel`, `von`, `bis`, `saetze:[{i,n,s}]`), Wochenplan in `SPORT.plan` (zusätzlich `titel`, `uebungen`), Körperwerte in `REIHEN`. `s` ist Text, ein Satz je `;`, darin `Art,kg,Wdh,Sek,Meter,Reserve`, weil der Speicher keine Listen in Listen kennt; lesen mit `STRIVON_WERK.entpacke`. Neue Listen: `essen` (ein Eintrag je Dokument, Wasser unter `wasser-DATUM`), `vorlagen`, `strivon` (Angaben zum Training). Die laufende Einheit liegt auf dem Gerät (`strivonlauf`) und übersteht ein Neuladen.
- `STRIVON_WERK.erwachsen()` entscheidet über Kalorien und Abnehmziele: unter 18 oder ohne bekanntes Alter erscheinen keine. Nährwerte tragen immer ihre Quelle; was nicht in der Tabelle steht, wird im Netz nachgeschlagen und geprüft, sonst steht es ohne Werte da.
- „Übernimm meine STRIVON-Daten“ liest „Alles als JSON“ aus der App (`STRIVON_WERK.einlesen`): nur bekannte Felder, begrenzte Mengen, alles als Text, zweimal einlesen ändert nichts.
- Freunde, Konto, Mitteilungen und Barcode bleiben in der eigenen STRIVON-App; „Öffne STRIVON“ zeigt den Knopf dorthin.

Prüfung: `node test/strivon.js [Bildordner] [Teil …]`, Teile: bestand, einheit, plan, essen, auswertung, uebernahme, schmal, mitschrift.

**Meine Werke (`48-werke.js`).** Einlesen lässt sich eine JSON-Datei `{werke:[{id,name,art,datum,link,worte,reihe}], wissen:[{id,werk,z:[{t,x}]}]}`: `art` Webseite, Web-App, Design, Dokument oder Folien, `link` nur auf claude.ai, `reihe` fasst Zusammengehöriges in einem Feld zusammen, `z` sind die Abschnitte einer Unterlage mit Überschrift und Text (eine Unterlage höchstens 170 000 Zeichen). Eine solche Datei gehört nie ins Repo.

Prüfungen: `node test/spiele.js`, `node test/werke.js`.

**Programmieren (`47-projekt.js`).** `WERKBANK` arbeitet in den Apps an einem freigegebenen Ordner (`projekt.*`): lesen, vorschlagen, nach dem Ja schreiben, prüfen, zurücknehmen. Claude läuft dafür getrennt vom Gespräch (`sample({eigen:true})`), Änderungen stehen erst nach Zustimmung in den Dateien. Prüfung: `node test/projekt.js`.

**Börse (`48-boerse*.js`).** Zwei Wege. In den Apps: Yahoo Finance über `boerse.lesen`, Krypto von CoinGecko und Devisen von der EZB direkt aus der Seite. Im Browser sind fremde Hosts gesperrt, dort kommen Kurse aus der Websuche und nur mit einem Satz, den die Quelle wörtlich hergibt; Verlauf, Technik und Score gibt es dort nicht. Marktinformation ja, Geld nein: kein Konto, kein Kauf, keine Empfehlung für einzelne Werte, keine Prognose ohne dieses Wort, für Minderjährige keine Score- und Modellwerte. Depot und Merkliste enthalten nur, was der Nutzer selbst genannt hat (Listen `boersenmerk`, `boersenalarme`, `depot`). Kursalarme prüft `BOERSE.takt()`, solange L.E.O. läuft.

Prüfung: `node test/boerse.js [kern saetze fern app browser alarm depot alter werkzeug fehler tastatur]` mit der erfundenen Börse aus `test/boerse-attrappe.js`. `node test/boerse.js echt` fragt einmal die echten Quellen und läuft nur, wenn es genannt wird. Die Sollwerte in `test/boerse-werte.json` rechnet `test/boerse-werte.py` mit `packages/core` aus.

## Unterwegs beauftragen (50-fern)

Die Seite am Handy und die Mac-App haben keinen gemeinsamen Speicher. Der einzige Weg, den beide mit vorhandenen Mitteln lesen und schreiben, ist der eigene Kalender: am Handy über Google Kalender im Claude-Konto, am Mac über `kalender.lesen` und `kalender.aendern`. Voraussetzung: Das Google-Konto steht im Kalender des Macs. Der PC hat keinen Kalenderzugang und nimmt deshalb nichts an; das sagt er auch.

- **Ein Eintrag je Auftrag**, Titel „L.E.O. Auftrag“, Beschreibung `LEO1.<A|B>.<base64url>`: AES-256-GCM, Schlüssel per HKDF aus dem Kopplungscode (16 Zeichen, 80 Bit), A vom Handy, B vom Mac. Was sich nicht öffnen lässt, wird übergangen. Der Code liegt in der Liste `kopplung`, nie in Chat, Protokoll oder Sicherung.
- **Höchstens einmal:** Der Mac hält die Kennung fest, bevor er beginnt. Bricht er ab, meldet er „Ausgang unbekannt“ und wiederholt nichts. Älter als sieben Tage zählt nicht.
- **Strenger als gesprochen:** Während eines Auftrags hebt `STUFE_ZU` alles außer Programmen und Musik auf „fragen“. Die Rückfrage geht mit Empfänger und Wortlaut ans Handy, das Ja gilt für genau diese eine Rückfrage und höchstens einen Tag. Hat sich der Entwurf geändert, wird nichts gesendet.
- **Eigene Kalenderanzeige:** `kalLesen` lässt diese Einträge weg.
- `STUFE_ZU.push((art,stufe)=>stufe)` in 01-basis: Einträge dürfen eine Freigabe nur strenger machen, nie lockerer.
**Lernen, Küche, Spiele, Charakter (`52-*.js` bis `54-*.js`).** Eine offene Frage kann bei „Stopp“ selbst antworten: `dialog.stopp=()=>'Satz'` (sonst „Gut, dann nicht.“). `HAKEN.ohr` nennt die Sprache, in der gerade zugehört wird, `HAKEN.wach` hält den Bildschirm an. Der Humor steht als Zahl in `E.humorzahl`.

Prüfungen: `node test/lernen.js [Teil …]`, Teile stehen am Ende der Datei, `BILD=ordner` speichert Bilder; `node test/schach.js` rechnet die Regeln gegen bekannte Zugzahlen.
**Hände, Körper, Stimme (`51-*.js`).** Alles hängt an `HAENDE` (Kamera, Maus, Finger) und am einen Schwarm, eine zweite Kamera gibt es nicht. Wer Kamerabilder braucht, ruft `HAENDE.an({koerper:1})` oder `({kopf:1})`, setzt `HAENDE.AN.koerper`/`.kopf` und räumt mit `HAENDE.aus(…)` auf.

- `DEUTEN`: „das/hier/da“ meint die Stelle beim Wort, nicht am Satzende. Was damit geschieht, entscheidet `REGIE`.
- `FORMEN`: verformt nur die Punkte des Schwarms, „zurück“ stellt her. `FORMEN.knopfAn(text,tu)` ist der kleine Knopf über der Leiste, auch für andere.
- `FORMCHECK`: braucht `haende/koerper.wasm` (33 Punkte, entsteht mit `quelle/haende/hole.py`, nicht im Repo). Höchstens eine Auffälligkeit, nur was aus dieser Richtung zu sehen war, nie etwas über Gesundheit. Ellbogenwinkel misst das Modell zu ungenau, darüber urteilt keine Regel. Ins Training kommt der Satz nur nach einem Ja.
- `VORTRAG`: läuft als `mitschrift={vortrag:true}`, ohne Text auf der Seite und ohne Claude, behält nichts. Ob das Gesicht zur Seite gedreht ist, erkennt er, einen gesenkten Kopf nicht.
- `GEIST`: Gespeichert sind nur Strecke und Zeit, deshalb läuft der Geist mit dem Durchschnitt. Wo du bist, sagst du selbst, geortet wird nichts. Im Training ruft `48-strivon.js` nach jedem Satz `STRIVON.geist(r)`.
- Zähler aus Lichtpunkten: `holo('uhr',{zaehlt:()=>({text,reihe,geht}),bleibt})`, reihe 0 bis 60 Lichter. Solange er steht, kommt kein Begleitfoto dazu.

Prüfungen: `node test/deuten.js`, `test/formcheck.js [zaehlen fehler sonst eintragen kamera film]`, `test/vortrag.js [rechnen saetze hoeren kopf]`, `test/geist.js [saetze lauf training]`. „kamera“, „film“ und „kopf“ brauchen `HAENDE_ORDNER`. Der Mensch darin ist gerechnet (`test/koerperbild.js`).

## Schutz: eine Sache nur einmal, nur mit Ja, nur was das Werkzeug darf

- **Aktionsbuch (`01-buch.js`, `TATBUCH`).** Was nach außen wirkt, läuft über `TATBUCH.einmal(art,inhalt,tun,{was,ist,nur?,gruppe?,frist?})`, vor einer Rückfrage über `.vorher(…)`. Die Kennung kommt aus Art und Inhalt, gespeichert wird nur ihr Abdruck (`ion.buch`, sonst 15 Minuten). Ein zweites Mal geht nur mit „noch einmal“. Ob es geklappt hat, liest es aus `notiere`: Gescheitertes verschwindet, „übergeben“ bleibt offen. Neue Aktion nach außen: `freigabe(art,{…,buch:{inhalt,was,ist}})` genügt. Was selbst einen Zustand hat, fragt den statt des Buchs: Termine, Wecker und Erinnerungen („steht schon“), Aufträge an den Mac (`TATBUCH.halt(…)`, nur solange der erste offen ist). Setzt die Aktion `o.bereit`, liegt alles nur zum letzten Tipp bereit und zählt nicht als geschehen. Gewolltes Wiederholen (Musik, Timer) gehört nicht hinein.
- **Echtes Ja (`01-basis.js`).** `mitJa(art,tun)` führt aus, was gerade bejaht wurde, `hatJa(art)` fragt danach; es endet mit der Aktion. `17-zkonto` setzt `bestaetigt:true` nur so, sonst Fehler `ohne_ja`, ohne die App zu rufen. Nie `bestaetigt` von Hand setzen.
- **Werkzeugverzeichnis (`41-werkzeugbuch.js`, `WERKZEUGBUCH`).** Jedes Werkzeug steht dort mit Art, Recht, Zeitgrenze, Mitteln und Rückgabe, `koennen({…,art,recht,frist,mittel,gibt})` geht vor (frist in ms). Was fehlt, bekommt die strengste Vorgabe. Durchgesetzt in `SCHUTZ` (`42-koennen.js`), `freigabe`, `dienst` und `huelle.tu`. Ein neues Werkzeug ohne Eintrag lässt `test/schutz.js verzeichnis` scheitern.
- **Nach draußen (`58-aussen.js`, `NACHAUSSEN`).** Systemmitteilungen gehen nur über `fensterMelde(text,knapp)` oder `mitteile({…,aussen})`. Ohne eigene knappe Fassung nimmt er einen Satz je Quelle.
- **Frühere Stände (`58-frueher.js`, `FRUEHER`).** Hört über `SCHREIBT` bei `liste(…).setze/loesche` mit, auch wenn Claude ändert. Eine neue Liste mit Nutzerdaten kommt dort in `ART`.
- **Gesprächsnotizen (`58-notizen.js`, `NOTIZEN`, Liste `gespraeche`).** Eine Anfrage je Gespräch, `effort:'low'`, höchstens sechs am Tag. Vermutetes steht in `vermutet` und wird nie zu Gedächtnis.
- **Fehlerliste (`01-fang.js`, `FANG`).** `console.warn/error` mit dem Fehlerobjekt genügt, dann steht er ohne Inhalt in `FASSUNG.fehler`. `notiere` nimmt Schlüssel, Kontonummern, Karten und Kennwörter selbst heraus (`ohneGeheimnis`).
- **Szenenprüfer (`16-pruefer.js`, `PRUEFER`).** `SZENE.zeige`, Tafel, Schilder und Punkte laufen durch ihn. Ein neues Textfeld einer Szene kommt dort in `TEXT`, eine Zahl in `ZAHL`.

Prüfung: `node test/schutz.js [buch kalender bereit server ja verzeichnis frist aussen frueher damals notizen programm termin mail anruf welle fehler pruefer]`.
