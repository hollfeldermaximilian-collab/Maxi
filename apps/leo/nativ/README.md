# L.E.O. für den Mac

Die Fassung für den PC steht in [Windows](Windows/README.md).

Die App zeigt dieselbe Seite wie der Browser. Was nur der Mac kann, liefert sie dazu: Mikrofon, „Hey Leo“, Stimme, Anrufe, Nachrichten, Kalender, Bildschirm.

Mindestens macOS 15, zum Bauen ein Mac mit Xcode 26 oder neuer.

## Bauen

```sh
nativ/skripte/bauen.sh kern          # Logik prüfen
nativ/skripte/bauen.sh mac           # Ergebnis: nativ/fertig/Leo.app
nativ/skripte/bauen.sh selbsttest    # eigene Prüffassung; sie fragt nichts, sendet nichts und beendet sich selbst
```

Alles Erzeugte bleibt in `nativ/bau` und `nativ/fertig`.

**Nichts wird ungefragt geladen.** Drei Dateien und die Ordner `auge` und `haende` liegen nicht im Repo. Sie gehören nach `nativ/beilage` (oder in den Ordner, den `LEO_BEILAGE` nennt). Fehlt eine, nennt das Skript Adresse und Größe und hört auf. Nur mit `LEO_LADEN=ja` holt es sie selbst; so läuft es auf GitHub. Jede Datei wird an ihrer Prüfsumme erkannt.

| Datei | Größe | wofür |
| --- | --- | --- |
| `sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2` | 129 MB | Stimme |
| `sherpa-onnx-v2.0.4-macos-shared-onnxruntime-static.xcframework.zip` | 20 MB | Rechenwerk der Stimme |
| Ordner `auge` | 106 MB | Hologramme aus Bildern. Entsteht mit `python3 apps/leo/quelle/auge/hole.py apps/leo/nativ/beilage/auge` (braucht `numpy` und `onnx`, holt drei freie Bausteine) |
| Ordner `haende` | 10 MB | Steuerung mit den Händen und dem Blick. Entsteht mit `python3 apps/leo/quelle/haende/hole.py apps/leo/nativ/beilage/haende` |
| `embedding_model.onnx` | 1,3 MB | „Hey Leo“ |

Vor dem ersten Öffnen in Xcode einmal `nativ/skripte/bausteine.sh` laufen lassen, sonst fehlt das Rechenwerk.

Die fertige App lädt keine Modelle nach. Bietet Apple ein genaueres Sprachpaket fürs Gehör an, fragt L.E.O. vorher.

## Private Testversion

Der Ablauf auf GitHub baut die Mac-App, prüft sie und legt sie als verschlüsseltes `Leo-Testversion.dmg` ab. Das Kennwort steht nur als Chiffretext in den Anmerkungen des Laufs. Die App ist nicht von Apple beglaubigt, deshalb sperrt macOS sie beim ersten Mal:

1. L.E.O. in den Ordner Programme ziehen, doppelklicken, die Meldung mit „Fertig“ schließen.
2. Systemeinstellungen, „Datenschutz & Sicherheit“, unten bei „Sicherheit“ auf „Dennoch öffnen“ klicken. Der Knopf ist etwa eine Stunde da.
3. Mit Touch ID oder Kennwort bestätigen.

Das ist je Fassung einmal nötig. Auch nach Mikrofon, Bildschirm und Bedienungshilfen fragt macOS bei jeder neuen Testversion wieder.

## Mac einrichten

1. `nativ/fertig/Leo.app` in den Ordner Programme ziehen und öffnen. Von dort startet L.E.O. mit dem Mac; abschalten lässt sich das in der Menüleiste.
2. Der Start hat vier Schritte: Über Sie (Name, Alter, Standort, Land), Ihr Alltag, Denken und Dienste (Claude, Kalender, Kontakte), Mitarbeiten (Mikrofon, Bildschirmaufnahme, Bedienungshilfen, Mitteilungen). Die ersten beiden sind Pflicht, der Rest geht auch später unter „Verbindungen und Erlaubnisse“.
3. Zum Denken nimmt L.E.O. das Claude Code, das auf dem Mac angemeldet ist, oder einen eigenen API-Schlüssel. Der Schlüssel liegt im Schlüsselbund. Für Gespräche kann dazu OpenAI eingetragen werden (Einstellungen, Verbindungen): Das rechnet OpenAI gesondert ab, die App hält dabei ein Tageslimit ein, anfangs 5 Dollar.
4. Den Bildschirm sieht L.E.O. nur auf Befehl. macOS fragt beim ersten Mal nach der Bildschirmaufnahme.
5. Fenster anordnen und den Bildschirm bedienen brauchen die Bedienungshilfen, Dateien ordnen den Zugriff auf Schreibtisch, Dokumente oder Downloads. Beides fragt macOS beim ersten Befehl.

**Auf „Hey Leo“** erscheint das Hologramm in einer Ecke, auf dem Schirm mit dem Mauszeiger, und verschwindet nach dem Gespräch wieder. Vorgabe ist unten rechts; ändern lässt es sich in den Einstellungen oder durch Verschieben. War das große Fenster schon vorn, bleibt es. Liegt es hinter anderen Fenstern, ganz verdeckt, auf einem anderen Space, mit Cmd+H verborgen oder im Dock, kommt das Hologramm trotzdem, und das Fenster bleibt danach, wo es war.

**Startet der Mac**, wird nach der Anmeldung jeder Bildschirm schwarz, und L.E.O. fährt darin hoch. Danach gleitet das Bild weg, und er steht im großen Fenster. Esc oder ein Klick überspringt; hängt etwas, verschwindet es nach wenigen Sekunden von selbst. „Startbild aus“ schaltet es ab. Apples Startbild mit dem Logo und die Kennworteingabe davor kann kein Programm ersetzen.

**L.E.O. als Hintergrund**, nur auf Wunsch: Auf dem Mac ist er aus, bis Sie ihn einschalten, auch wenn er in einer früheren Fassung an war. Der Schalter steht in den Einstellungen und als „L.E.O. als Hintergrund“ in der Menüleiste, „Hintergrund an“ und „Hintergrund aus“ gehen auch. Ausgeschaltet gibt es kein Fenster auf dem Schreibtisch, keinen Auftakt dort und keinen Verbrauch. Eingeschaltet läuft hinter den Symbolen auf dem linken Bildschirm L.E.O. selbst, auf jedem weiteren ein eigenes Motiv, dazu Uhr, Wetter, Termine, Prozessor, Speicher, Netz und Musik. Anklickbar sind dort nur die Knöpfe der Musik, alles andere gehört wie immer dem Schreibtisch. Verdeckt, gesperrt oder im Stromsparmodus hält er an, auf Akku zeichnet er halb so oft.

macOS färbt die Menüleiste nach dem Bild des Schreibtischs, nicht nach dem Fenster darüber. Solange der Hintergrund läuft, liegt darum ein dunkles Bild darunter. Ihr eigenes merkt L.E.O. sich vorher und legt es beim Ausschalten und Beenden zurück, nach einem Absturz beim nächsten Start. Lässt es sich nicht sicher zurücklegen, bleibt es liegen, und die Menüleiste behält ihre Farbe: bei den Filmen, Farben und dem Standardbild von macOS und bei Bildern aus Schreibtisch, Dokumente, Downloads oder von einem Stick. Wechselt macOS Ihre Bilder reihum, liegt danach das zuletzt gezeigte fest. Den Widgets weichen die Anzeigen aus, den Symbolen nur, wenn L.E.O. die Bedienungshilfen nutzen darf; anders verrät macOS nicht, wo sie liegen.

**Programme und Dateien**, nur auf Befehl: „Öffne Safari“, „Schließ Safari“, „Safari nach links“, „Was ist in der Zwischenablage?“, „Räum die Downloads auf“. Beim Ordnen zeigt L.E.O. erst, was wohin käme, und wartet auf ein Ja. „Mach das rückgängig“ legt die Dateien zurück; geht das bei einer nicht, sagt L.E.O. es. L.E.O. löscht nie; höchstens legt es etwas nach einem Ja in den Papierkorb.

**Bildschirm bedienen**, nur auf Befehl: „Übernimm meinen Bildschirm und öffne Bluetooth“, „Klick auf Anmelden“, „Scroll runter“, „Tipp da rein: …“, „Füll das Formular aus“, „Mach das für mich“. Solange L.E.O. bedient, leuchtet ein Rahmen um den Bildschirm, ein Lichtpunkt zeigt, wohin er greift, und die kleine Form liegt als Leiste oben. Sie lässt sich in beide oberen Ecken ziehen.

- **Beenden:** Esc, „Stopp“ oder der Knopf in der Leiste. Dann ist sofort Schluss, und L.E.O. sagt, was bis dahin getan ist.
- **Dazwischen selbst etwas tun:** Maus bewegen oder tippen hält ihn an. Nach anderthalb Sekunden Ruhe sieht er neu hin und macht weiter.
- **Mitreden:** „Doch lieber rechts“ ändert den laufenden Auftrag, statt ihn abzubrechen.
- **Zeigen statt tun:** „Zeig mir, wo ich den Dunkelmodus einschalte“, „Wo klicke ich hier?“, „Bring mir das Speichern in diesem Programm bei“. Ein Ring mit Notiz zeigt die Stelle, das X oder „weg damit“ nimmt ihn weg, „mach du das“ lässt es L.E.O. tun.
- **Zwei Freigaben**, beide unter Systemeinstellungen, Datenschutz & Sicherheit: „Bedienungshilfen“ zum Klicken und Tippen, „Bildschirmaufnahme“ zum Hinsehen (danach L.E.O. einmal neu starten). Für „Klick auf …“, „Scroll …“ und „Tipp …“ genügen die Bedienungshilfen. Einen Eintrag in den App-Angaben brauchen beide nicht.
- **Fragt vorher:** Senden, Löschen, Veröffentlichen, Installieren, Schalter in den Systemeinstellungen. Ein Ja gilt für genau diesen einen Klick.
- **Tut er nie:** kaufen, bezahlen, Kennwörter, PINs oder Kartendaten tippen, Bank- und Kennwortprogramme, Terminals und Abfragen des Systems bedienen, seine eigenen Freigaben ändern.
- Bei längeren Aufträgen geht je Schritt ein Bild des Bildschirms an Claude. Fenster von Bank- und Kennwortprogrammen lässt L.E.O. darauf weg. Höchstens 25 Schritte, dann hält er an.

**Anrufen** geht über FaceTime oder, mit einem iPhone als Leitung, über das Telefonnetz. Dafür muss das iPhone Anrufe auf anderen Geräten erlauben. Den letzten Klick auf „Anrufen“ macht L.E.O. nur mit den Bedienungshilfen, bei Notrufen nie.

**Auftaktlied:** Immer dasselbe Lied. L.E.O. sucht es in der Musik auf dem Mac und behält die ersten 20 Sekunden als eigene Kopie auf dem Gerät. Ist es nicht da, fährt L.E.O. still hoch.

## Hören

- **Bereit:** Der Ton bleibt auf dem Gerät. Ein kleiner Baustein ([`quelle/rufwort`](../quelle/rufwort/README.md)) achtet nur auf „Hey Leo“. Undeutliche Rufe prüft die Spracherkennung des Geräts am Text nach. Alles andere wird verworfen.
- **Offen:** Im Gespräch hört L.E.O. durchgehend zu, auch während er spricht.
- **Stumm:** Das Mikrofon ist zu.
- **Ton auf dem Mac:** Sind Lautsprecher und Mikrofon ein Gerät (Headset), fragt macOS schon beim ersten Abspielen nach dem Mikrofon und hält so lange alles an. Die App probiert den Ton deshalb beim Start in einem eigenen Faden; `ton.frei` antwortet mit `{frei}`, sobald er geht, spätestens nach vier Sekunden mit nein. Bis dahin spielt die Seite nichts ab und bleibt nicht stehen.

## Nur auf Befehl

Aufträge nimmt L.E.O. nur in der App an, nie über eine Adresse. Sonst könnte jede Webseite welche erteilen. Dass ein Anruf läuft oder eine Nachricht hinausging, sagt er nur, wenn er es beim System nachgesehen hat.

## Aufbau

| Ordner | Inhalt |
| --- | --- |
| `Kern` | Logik ohne Gerät, läuft und wird geprüft auch unter Linux |
| `Geraet` | Ton, Erkennung, Stimme, Kalender, Kontakte, Listen, Verstand |
| `Mac` | Fenster, Menüleiste, Programme, Bildschirm, Anrufe, Nachrichten |
| `skripte` | bauen, prüfen, Bausteine bereitlegen, Testversion verpacken |

Prüfungen bei jedem Push: Logik unter Linux, die App auf einem Mac von GitHub, dort auch gestartet und fotografiert. **Noch nicht geprüft:**

- Erscheinen über einem Programm im Vollbild, Fenster anordnen und Dateien ordnen mit den echten Freigaben.
- den Bildschirm bedienen, also echte Klicks und Tasten in fremden Programmen, die Liste der Elemente, das Anhalten durch Maus und Esc, der Rahmen, der Lichtpunkt, das Zeigen und mehrere Bildschirme. Geprüft ist nur die Logik dahinter.
- das Startbild nach einer echten Anmeldung, der Hintergrund auf mehreren Bildschirmen, beim Wechsel der Spaces, nach dem Ruhezustand und neben Widgets, dazu die dunkle Menüleiste auf mehreren Spaces.
- echte Anrufe und Nachrichten, das Mikrofon im Raum.
