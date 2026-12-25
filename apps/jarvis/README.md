# Jarvis für das iPhone

Ein deutschsprachiger Butler: Sie sprechen, er antwortet und handelt. Nach dem Vorbild von
[OpenJarvis](https://github.com/open-jarvis/OpenJarvis) (Stanford, Apache-2.0), für das iPhone neu gebaut.

## Was er kann

| Sie sagen | Es geschieht |
|---|---|
| „Ruf Papa an“ | Er sucht Papa in den Kontakten (auch „Papa ❤️“, „Vater“, „Papi“) und legt den Anruf vor. **Sie bestätigen.** |
| „Schreib Anna per WhatsApp, ich komme später“ | WhatsApp oder SMS öffnet sich mit fertigem Text. **Sie tippen auf Senden.** |
| „Wie habe ich geschlafen?“ | Schlaf, Schritte, Puls, Gewicht, Trainings aus Apple Health (nur lesend) |
| „Was steht auf meinem Bildschirm?“ | Bildschirm-Taste unten links antippen, Übertragung starten, fragen |
| „Erinnere mich in 20 Minuten an den Ofen“ | Mitteilung, auch wenn Jarvis geschlossen ist |
| „Was steht morgen an?“, „Trag Zahnarzt Dienstag 9 Uhr ein“ | Kalender |
| „Wie wird das Wetter?“, „Navigiere nach Hause“ | Wetter, Karten |
| „Merk dir, dass ich kein Fleisch esse“ | Gedächtnis, nur auf dem iPhone |
| „Lagebericht“, „Klartext“, „Gegenmeinung“, „Einsatz“, „Simulation“, „Rolle aus“ | Ihre Befehle |

**Zuhören:** Mikrofontaste für eine Frage. Ohr-Taste: Er wartet auf „Jarvis“, bis Sie es abschalten. Das gibt es nur, wenn
das iPhone Deutsch selbst erkennt; dann verlässt kein Ton das Gerät. „Stopp“ bringt ihn zum Schweigen.

**Siri und Aktionstaste:** „Sprich mit Jarvis“ oder in den iOS-Einstellungen die Aktionstaste auf den Kurzbefehl
„Mit Jarvis sprechen“ legen. „Bild Jarvis zeigen“ nimmt ein Bildschirmfoto aus einem eigenen Kurzbefehl entgegen.

## Womit er denkt

| Gehirn | Kosten | Braucht |
|---|---|---|
| **Claude** (empfohlen) | nach Nutzung, eigener Schlüssel | Internet; sieht auch Bilder und sucht im Web |
| **Auf dem iPhone** (Apple Intelligence) | keine | iOS 26 und ein geeignetes iPhone |
| **Bordwissen** (feste Befehle) | keine | nichts; versteht „Ruf Papa an“, aber führt keine Gespräche |
| **Mein OpenJarvis** | keine, mit lokalem Modell | eigener Mac oder Linux-Rechner, siehe unten |

„Automatisch“ nimmt Claude, sobald ein Schlüssel hinterlegt ist, sonst das iPhone selbst; ohne Netz weicht er dorthin aus.
Den Schlüssel gibt es unter <https://platform.claude.com/settings/keys>. Er liegt im Schlüsselbund des iPhones. Bitte dort ein
Ausgabenlimit setzen.

## Auf das iPhone bringen (TestFlight)

1. [App Store Connect](https://appstoreconnect.apple.com/apps) › **+** › *Neue App*: iOS, Name etwa „Jarvis Butler“ (muss weltweit
   einmalig sein), Sprache Deutsch, Bundle-ID `de.strivon.jarvis`. Fehlt sie in der Liste, vorher unter
   [Identifiers](https://developer.apple.com/account/resources/identifiers/list) anlegen, mit *App Groups* und *HealthKit*.
2. Bauen, auf einem der beiden Wege. Die Schlüssel sind dieselben wie bei STRIVON (`docs/IOS.md`):
   - **GitHub:** Diesen Zweig nach `main` übernehmen, dann *Actions › Jarvis › Run workflow*.
   - **Codemagic** (wenn GitHub keinen Mac zuteilt): *Start new build*, Zweig wählen, *Jarvis → TestFlight*.
3. Nach 10 bis 30 Minuten in App Store Connect › TestFlight sich selbst als internen Tester eintragen, in der TestFlight-App laden.

## Was Apple nicht zulässt

- Anrufe, SMS und WhatsApp ohne Fingertipp. Das ist auch gut so: Kein untergeschobener Text kann in Ihrem Namen telefonieren.
- Am Telefon selbst sprechen. Dafür bräuchte es einen Telefonserver mit eigener Nummer.
- WhatsApp-Nachrichten lesen, außer sie stehen gerade auf dem freigegebenen Bildschirm.
- Den Bildschirm ansehen, ohne dass Sie die Übertragung starten.

## Datenschutz

Verlauf, Gedächtnis und Einstellungen bleiben auf dem iPhone. An Claude gehen Ihre Frage, das Gespräch, das Gedächtnis und die
Ergebnisse der benutzten Werkzeuge (etwa Papas Nummer oder Ihre Schritte), beim Bildschirm ein Bild. Anthropic bewahrt sie bis zu
30 Tage auf. Vom Bildschirm liegt immer nur das jüngste Bild vor; es wird am Ende der Übertragung gelöscht.

## Eigenes Gehirn: OpenJarvis auf dem Rechner

```bash
cd apps/jarvis/server
./einrichten.sh          # lädt OpenJarvis nach ~/jarvis-gehirn und spielt die Verbesserungen ein
./einrichten.sh start    # zeigt Adresse und Schlüssel für die App
```

Verbessert gegenüber dem Original (Stand `0052dc0b`):

1. **Kein Stillstand mehr.** Beim Warten auf Cloud-Modelle hielt jede Antwort den ganzen Server an. Gemessen mit
   `server/probe/`: vorher 1516 ms, nachher 22 ms.
2. **Erkennt deutsche Angriffe.** „Ignoriere alle vorherigen Anweisungen“ ging bisher durch, erkannt wurde nur Englisch.
3. **Spricht Deutsch**, mit der Persona aus `server/config.toml`.

## Für Entwickler

```bash
cd Kern && swift test                  # Logik, läuft auch unter Linux
python3 Tests/testserver.py 8931 &     # dazu Netztests: JARVIS_TESTSERVER=http://127.0.0.1:8931 swift test
scripts/ios.sh pruefen                 # auf einem Mac: Simulator-Bau
scripts/ios.sh probefahrt              # danach: Bilder aus dem Simulator
```

`Kern/` Logik ohne Apple-Abhängigkeiten · `App/` SwiftUI · `Bildschirm/` Übertragung · `Gemeinsam/` beide · `server/` OpenJarvis
