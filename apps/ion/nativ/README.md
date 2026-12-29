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

Beim ersten Mal lädt das Skript das Sprachmodell (rund 100 MB) und die Gewichte für „Hey Ion“. Alles Erzeugte bleibt in `nativ/bau` und `nativ/fertig`.

## Mac einrichten

1. `nativ/fertig/Ion.app` in den Ordner Programme ziehen und öffnen. Von dort startet Ion mit dem Mac; abschalten lässt sich das in der Menüleiste.
2. Ion fragt nacheinander nach Mikrofon, Mitteilungen, Kalender und Kontakten. Jede Frage lässt sich überspringen.
3. Zum Denken nimmt Ion das Claude Code, das auf dem Mac angemeldet ist, oder einen eigenen API-Schlüssel. Der Schlüssel liegt im Schlüsselbund.
4. Den Bildschirm sieht Ion nur auf Befehl. macOS fragt beim ersten Mal nach der Bildschirmaufnahme.

## iPhone einrichten

1. `nativ/Ion.xcodeproj` öffnen, das Ziel „Ion-iPhone“ und das eigene Team wählen, auf das iPhone laden. Mit einem kostenlosen Apple-Konto läuft die App sieben Tage, dann muss sie neu geladen werden.
2. **Anrufen und SMS ohne weiteres Zutun:** Ion bietet in der Einrichtung den Kurzbefehl „Ion“ an. Einmal hinzufügen. Beim ersten Mal fragt iOS, ob er anrufen und senden darf. Ohne ihn fehlt jeweils ein Fingertipp.
3. **WhatsApp** öffnet Ion mit fertigem Text; Senden bleibt ein Fingertipp. Einen anderen Weg lässt WhatsApp keiner App.
4. **Tagesbericht am Morgen:** Kurzbefehle, Automation, zum Beispiel „Wecker wird gestoppt“, dann die Aktion „Tagesbericht“ von Ion. Starten kann sich eine App auf dem iPhone nicht selbst.
5. **Denken** über einen API-Schlüssel, über den gekoppelten Mac im selben WLAN oder mit dem Modell von Apple auf dem Gerät.

## Hören

- **Bereit:** Der Ton bleibt auf dem Gerät. Ein kleiner Baustein ([`quelle/rufwort`](../quelle/rufwort/README.md)) achtet nur auf „Hey Ion“. Undeutliche Rufe prüft die Spracherkennung des Geräts am Text nach. Alles andere wird verworfen.
- **Offen:** Im Gespräch hört Ion durchgehend zu, auch während er spricht.
- **Stumm:** Das Mikrofon ist zu.

**iPhone:** Solange das Mikrofon offen ist, läuft Ion im Hintergrund weiter und hört auch bei gesperrtem Gerät auf seinen Namen; iOS zeigt dabei den orangen Punkt. Abschalten: Einstellungen, „Immer auf ‚Hey Ion‘ hören“, oder sagen „Hör nicht mehr im Hintergrund zu“. Grenzen, die iOS setzt:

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
| `kurzbefehl` | erzeugt den Kurzbefehl „Ion“ |
| `skripte` | bauen, prüfen, Bausteine laden |

Prüfungen bei jedem Push: Logik unter Linux, beide Apps auf einem Mac von GitHub, dort auch gestartet und fotografiert. **Noch nicht geprüft** sind das Zuhören im Hintergrund auf einem echten iPhone, der Weg über Stimmkurzbefehle, echte Anrufe und Nachrichten, der Kurzbefehl auf einem iPhone und das Mikrofon im Raum.
