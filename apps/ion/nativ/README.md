# Ion für Mac und iPhone

Beide Apps zeigen dieselbe Seite wie der Browser. Was nur ein Gerät kann, liefert die App dazu: Mikrofon, „Hey Ion“, Stimme, Anrufe, Nachrichten, Kalender, Bildschirm.

Mindestens macOS 15 oder iOS 26, zum Bauen ein Mac mit Xcode 26 oder neuer.

## Bauen

```sh
nativ/skripte/bauen.sh kern          # Logik prüfen
nativ/skripte/bauen.sh mac           # Ergebnis: nativ/fertig/Ion.app
nativ/skripte/bauen.sh kurzbefehl    # Kurzbefehl „Ion“ fürs iPhone, vor dem Bau der iPhone-App
nativ/skripte/bauen.sh iphone        # Simulator und Gerät, ohne Signatur
nativ/skripte/bauen.sh selbsttest    # eigene Prüffassung; sie fragt nichts, sendet nichts und beendet sich selbst
```

Alles Erzeugte bleibt in `nativ/bau` und `nativ/fertig`.

**Nichts wird ungefragt geladen.** Vier Dateien liegen nicht im Repo. Sie gehören nach `nativ/beilage` (oder in den Ordner, den `ION_BEILAGE` nennt). Fehlt eine, nennt das Skript Adresse und Größe und hört auf. Nur mit `ION_LADEN=ja` holt es sie selbst; so läuft es auf GitHub. Jede Datei wird an ihrer Prüfsumme erkannt.

| Datei | Größe | wofür |
| --- | --- | --- |
| `sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2` | 129 MB | Stimme |
| `sherpa-onnx-v2.0.4-macos-shared-onnxruntime-static.xcframework.zip` | 20 MB | Rechenwerk Mac |
| `sherpa-onnx-v2.0.4-ios-shared-onnxruntime-static.xcframework.zip` | 34 MB | Rechenwerk iPhone, auch für den Mac-Bau nötig |
| `embedding_model.onnx` | 1,3 MB | „Hey Ion“ |

Vor dem ersten Öffnen in Xcode einmal `nativ/skripte/bausteine.sh` laufen lassen, sonst fehlen die Rechenwerke.

Die fertige App lädt keine Modelle nach. Bietet Apple ein genaueres Sprachpaket fürs Gehör an, fragt Ion vorher.

## Private Testversion

Der Ablauf auf GitHub baut die Mac-App, prüft sie und legt sie als verschlüsseltes `Ion-Testversion.dmg` ab. Das Kennwort steht nur als Chiffretext in den Anmerkungen des Laufs. Die App ist nicht von Apple beglaubigt, deshalb sperrt macOS sie beim ersten Mal:

1. Ion in den Ordner Programme ziehen, doppelklicken, die Meldung mit „Fertig“ schließen.
2. Systemeinstellungen, „Datenschutz & Sicherheit“, unten bei „Sicherheit“ auf „Dennoch öffnen“ klicken. Der Knopf ist etwa eine Stunde da.
3. Mit Touch ID oder Kennwort bestätigen.

Das ist je Fassung einmal nötig. Auch nach Mikrofon, Bildschirm und Bedienungshilfen fragt macOS bei jeder neuen Testversion wieder.

## Mac einrichten

1. `nativ/fertig/Ion.app` in den Ordner Programme ziehen und öffnen. Von dort startet Ion mit dem Mac; abschalten lässt sich das in der Menüleiste.
2. Ion fragt nach dem Mikrofon, womit es denken soll und nach einem Lied zum Hochfahren. Jede Frage lässt sich überspringen. Kalender, Kontakte und Mitteilungen kommen erst dran, wenn sie gebraucht werden, oder in den Einstellungen unter „Weitere Erlaubnisse“.
3. Zum Denken nimmt Ion das Claude Code, das auf dem Mac angemeldet ist, oder einen eigenen API-Schlüssel. Der Schlüssel liegt im Schlüsselbund.
4. Den Bildschirm sieht Ion nur auf Befehl. macOS fragt beim ersten Mal nach der Bildschirmaufnahme.
5. Fenster anordnen und den Bildschirm bedienen brauchen die Bedienungshilfen, Dateien ordnen den Zugriff auf Schreibtisch, Dokumente oder Downloads. Beides fragt macOS beim ersten Befehl.

**Auf „Hey Ion“** erscheint das Hologramm in einer Ecke, auf dem Schirm mit dem Mauszeiger, und verschwindet nach dem Gespräch wieder. Vorgabe ist unten rechts; ändern lässt es sich in den Einstellungen oder durch Verschieben. War das große Fenster schon vorn, bleibt es.

**Programme und Dateien**, nur auf Befehl: „Öffne Safari“, „Schließ Safari“, „Safari nach links“, „Was ist in der Zwischenablage?“, „Räum die Downloads auf“. Beim Ordnen zeigt Ion erst, was wohin käme, und wartet auf ein Ja. „Mach das rückgängig“ legt die Dateien zurück; geht das bei einer nicht, sagt Ion es. Ion löscht nie; höchstens legt es etwas nach einem Ja in den Papierkorb.

**Bildschirm bedienen**, nur auf Befehl: „Übernimm meinen Bildschirm und öffne Bluetooth“, „Klick auf Anmelden“, „Scroll runter“, „Tipp da rein: …“, „Füll das Formular aus“, „Mach das für mich“. Solange Ion bedient, leuchtet ein Rahmen um den Bildschirm.

- **Anhalten:** Esc drücken, die Maus bewegen, irgendeine Taste drücken oder „Stopp“ sagen. Dann ist sofort Schluss, und Ion sagt, was bis dahin getan ist.
- **Zwei Freigaben**, beide unter Systemeinstellungen, Datenschutz & Sicherheit: „Bedienungshilfen“ zum Klicken und Tippen, „Bildschirmaufnahme“ zum Hinsehen (danach Ion einmal neu starten). Für „Klick auf …“, „Scroll …“ und „Tipp …“ genügen die Bedienungshilfen. Einen Eintrag in den App-Angaben brauchen beide nicht.
- **Fragt vorher:** Senden, Löschen, Veröffentlichen, Installieren, Schalter in den Systemeinstellungen. Ein Ja gilt für genau diesen einen Klick.
- **Tut er nie:** kaufen, bezahlen, Kennwörter, PINs oder Kartendaten tippen, Bank- und Kennwortprogramme, Terminals und Abfragen des Systems bedienen, seine eigenen Freigaben ändern.
- Bei längeren Aufträgen geht je Schritt ein Bild des Bildschirms an Claude. Fenster von Bank- und Kennwortprogrammen lässt Ion darauf weg. Höchstens 25 Schritte, dann hält er an.

**Auftaktlied:** Ion behält die ersten 20 Sekunden der gewählten Datei als eigene Kopie auf dem Gerät. Ohne Lied fährt Ion still hoch.

## iPhone einrichten

1. `nativ/Ion.xcodeproj` öffnen, das Ziel „Ion-iPhone“ und das eigene Team wählen, auf das iPhone laden. Die beiden Erweiterungen („Ion-Aktivitaet“ und „Ion-Bildschirm“) brauchen dasselbe Team. Mit einem kostenlosen Apple-Konto läuft die App sieben Tage, dann muss sie neu geladen werden.
2. **Anrufen und SMS ohne weiteres Zutun:** Ion bietet in der Einrichtung den Kurzbefehl „Ion“ an. Einmal hinzufügen. Beim ersten Mal fragt iOS, ob er anrufen und senden darf. Ohne ihn fehlt jeweils ein Fingertipp.
3. **WhatsApp** öffnet Ion mit fertigem Text; Senden bleibt ein Fingertipp. Einen anderen Weg lässt WhatsApp keiner App.
4. **Tagesbericht am Morgen:** Kurzbefehle, Automation, zum Beispiel „Wecker wird gestoppt“, dann die Aktion „Tagesbericht“ von Ion. Starten kann sich eine App auf dem iPhone nicht selbst.
5. **Denken** über einen API-Schlüssel, über den gekoppelten Mac im selben WLAN oder mit dem Modell von Apple auf dem Gerät.

6. **Sperrbildschirm und Dynamic Island** zeigen, ob Ion hört, denkt oder spricht, dazu den letzten Satz und die Knöpfe Stumm und Beenden. Starten darf die Anzeige nur, solange Ion offen ist; nach acht Stunden beendet iOS sie.
7. **Schwebendes Fenster:** in den Einstellungen einschalten. Das Hologramm läuft dann beim Verlassen der App als Bild-in-Bild weiter. In iOS muss „Bild-in-Bild automatisch starten“ an sein.
8. **Bildschirm zeigen**, zwei Wege: „Teile den Bildschirm“ sagen und die Übertragung antippen, iOS zeigt sie rot an. Oder einen Kurzbefehl aus zwei Schritten anlegen: „Bildschirmfoto aufnehmen“, dann „Bildschirmfoto an Ion“.

## Hören

- **Bereit:** Der Ton bleibt auf dem Gerät. Ein kleiner Baustein ([`quelle/rufwort`](../quelle/rufwort/README.md)) achtet nur auf „Hey Ion“. Undeutliche Rufe prüft die Spracherkennung des Geräts am Text nach. Alles andere wird verworfen.
- **Offen:** Im Gespräch hört Ion durchgehend zu, auch während er spricht.
- **Stumm:** Das Mikrofon ist zu.

**iPhone:** Solange das Mikrofon offen ist, läuft Ion im Hintergrund weiter und hört auch bei gesperrtem Gerät auf seinen Namen; iOS zeigt dabei den orangen Punkt. Abschalten: Einstellungen, „Immer auf ‚Hey Ion‘ hören“, oder sagen „Hör nicht mehr im Hintergrund zu“. Grenzen, die iOS setzt:

- Ist das iPhone ganz ausgeschaltet, hört nichts. Mit dunklem oder gesperrtem Bildschirm geht es.
- Von selbst über anderen Apps erscheinen darf auf dem iPhone keine App. Es bleiben Sperrbildschirm, Dynamic Island und das schwebende Fenster, das nur beim Verlassen von Ion startet.
- Programme und Fenster bedienen oder Dateien anderer Apps ordnen geht auf dem iPhone nicht. Den Bildschirm eines iPhones darf keine App bedienen.
- Ob Apple das schwebende Fenster im App Store zuließe, ist offen. Für die eigene Installation über Xcode spielt das keine Rolle.
- Nach einem Neustart des iPhones oder nach dem Wegwischen muss Ion einmal geöffnet werden. Eine App startet sich dort nicht selbst.
- Ein Telefonat nimmt Ion das Mikrofon weg. Kommt es danach nicht von selbst zurück, liegt eine stille Mitteilung bereit.
- Anrufen, Nachrichten und Kurzbefehle gehen nur aus einer sichtbaren App. Kommt der Befehl aus dem Hintergrund, bittet Ion mit einer Mitteilung ums Antippen und macht dann weiter.

Als zweiter Weg, der auch bei geschlossener App wirken soll: iOS-Einstellungen, Bedienungshilfen, Stimmkurzbefehle, dort „Hey Ion“ auf die Aktion „Mit Ion sprechen“ legen.

## Nur auf Befehl

Aufträge nimmt Ion nur aus der App, von Siri und aus den eigenen Kurzbefehlen an, nie über eine Adresse. Sonst könnte jede Webseite welche erteilen. Ob ein Anruf wirklich hinausgeht, liest er beim System ab. Bei einer Nachricht über den Kurzbefehl sagt er „abgeschickt, nicht bestätigt“, denn eine Zustellung erfährt keine App.

## Aufbau

| Ordner | Inhalt |
| --- | --- |
| `Kern` | Logik ohne Gerät, läuft und wird geprüft auch unter Linux |
| `Geraet` | gemeinsam: Ton, Erkennung, Stimme, Kalender, Kontakte, Abgleich |
| `Mac`, `iPhone` | was es nur dort gibt |
| `iPhoneTeile` | Live-Aktivität und Bildschirmübertragung, jeweils mit dem Teil, den die App mitbenutzt |
| `kurzbefehl` | erzeugt den Kurzbefehl „Ion“ |
| `skripte` | bauen, prüfen, Bausteine bereitlegen, Testversion verpacken |

Prüfungen bei jedem Push: Logik unter Linux, beide Apps auf einem Mac von GitHub, dort auch gestartet und fotografiert. **Noch nicht geprüft:**

- iPhone: Zuhören im Hintergrund, Stimmkurzbefehle, der Kurzbefehl „Ion“, Live-Aktivität (vor allem, ob iOS ihre Änderungen im Hintergrund bremst), schwebendes Fenster und Bildschirmübertragung auf einem echten Gerät.
- Mac: Erscheinen über einem Programm im Vollbild, Fenster anordnen und Dateien ordnen mit den echten Freigaben.
- Mac: den Bildschirm bedienen, also echte Klicks und Tasten in fremden Programmen, die Liste der Elemente, das Anhalten durch Maus und Esc, der Rahmen und mehrere Bildschirme. Geprüft ist nur die Logik dahinter.
- Beide: echte Anrufe und Nachrichten, das Mikrofon im Raum.
