# „Hey Leo“ auf dem Gerät

Erkennt das Rufwort, ohne dass vorher ein Ton das Gerät verlässt. Eine Rechnung für alle: `ruf.c` läuft im Browser als WebAssembly und in den Apps direkt. Keine fremde Bibliothek, kein Dienst, nichts wird abgelegt.

Das Modell schlägt nur vor. Erst wenn auch der Text der Spracherkennung mit „Hey Leo“ beginnt, darf Leo etwas zeigen oder sagen. So bleibt ein falscher Vorschlag ohne Folgen im Raum.

## Dateien

| Datei | Zweck |
| --- | --- |
| `ruf.c`, `ruf.h` | Rechenkern: Ton hinein, Ruf heraus |
| `ruf.wasm` | derselbe Kern für den Browser, gebaut mit `bauen.sh` |
| `ruf-arbeiter.js` | Tonfaden und Arbeiter für den Browser, Baustein dazu: `../js/13-rufwort.js` |
| `kopf.json` | die selbst gelernten Gewichte und die beiden Schwellen |
| `holen.py` | lädt Googles Merkmalsnetz, prüft es und legt alles zum Ausliefern bereit |
| `lernen.py` und die übrigen `.py` | Lernen und Messen, nur nötig, wenn das Modell neu entstehen soll |

## Bereitstellen

```sh
python3 -I holen.py          # schreibt nach aus/, braucht nur Python 3.8
```

- **Webseite:** `aus/rufwort/ruf.wasm` und `aus/rufwort/ruf-arbeiter.js` als `rufwort/…` neben `index.html` ausliefern. Die Gewichte stecken in `ruf.wasm`, weil der Seitendienst die Endung `.bin` ablehnt. Die Seite braucht die Fähigkeiten `microphone` und `speech`.
- **Apps:** `aus/ruf.bin` ins Bündel, `ruf.c` und `ruf.h` übersetzen. Auf dem Mac geschieht das in [`nativ/Geraet`](../../nativ/README.md) (`LeoRuf`, `Aufnahme.swift`).

`holen.py` nennt die Prüfsummen und vergleicht `ruf.bin` mit dem Eintrag in `kopf.json`.

## Messwerte

Gemessen mit `ruf.c` und Stimmen und Aufnahmen, die beim Lernen nicht vorkamen: 2530 künstliche und 400 gefügte Rufe, 3620 absichtlich ähnliche Rufe und Sätze, 14,6 Stunden Sprache. Die Spalte „sicher“ gilt immer (Wert 0,5), „auch undeutlich“ (Wert 0,12) nur mit eingeschalteter zweiter Stufe, also wenn die Spracherkennung auf dem Gerät rechnet. „Hey Ion“ ist das frühere Rufwort, bei derselben Schwelle 0,5 neu gemessen.

| | „Hey Leo“ sicher | „Hey Leo“ auch undeutlich | „Hey Ion“ sicher |
|---|---|---|---|
| künstliche Stimmen, ruhig | 83,3 % | 94 % | 82,9 % |
| im Zimmer mit Hall | 63,4 % | 90 % | 62,5 % |
| zu lauter Musik | 59,6 % | 86 % | 52,0 % |
| echtes „Hey“ mit künstlichem „Leo“, ruhig | 74 % | 91 % | 72 % |
| echtes „Hey“ mit echtem „Leo“ (nur drei Aufnahmen), ruhig | 47 % | 88 % | |
| schlechteste Stimme (ramona), ruhig | 56 % | 80 % | 43 % |
| „Hey Leon …“, „Hey Leonie …“, „Hey Theo …“ lösen aus | 11 % | 32 % | 11 % (nur 55 Sätze) |
| alle absichtlich ähnlichen Rufe und Sätze lösen aus | 6,9 % | 22 % | 8,8 % |
| gelesene Sätze (7,8 h), falsche Auslöser je Stunde | 0,5 | 5,7 | 2,1 |
| ein Drittel davon im Raum (2,6 h), je Stunde | 9,0 | 119 | 6,2 |
| alle im Raum, andere Räume und Geräusche (7,8 h), je Stunde | 6,7 | | 9,0 |
| Ausschnitte vieler Sprecher (4,2 h), je Stunde | 0 | 0,7 | 0 |

- **Im Raum** widersprechen sich die beiden Messungen, zusammen sind es 7,3 falsche Auslöser je Stunde gegen 8,3 bei „Hey Ion“. Das ist kein gesicherter Unterschied.
- **Deutsche Stimmen:** karlsson 84 %, dii 82 %, miro 80 %. Beim alten Rufwort waren es 88 bis 94 %. Vermutlich ist „Leo“ schwerer zu erkennen, weil es weich ausklingt; geprüft ist das nicht.
- **Streng vergleichbar** sind alt und neu nicht: Jedes Rufwort hat seinen eigenen Prüfsatz, und kurze Rufe deutscher Stimmen werden jetzt im Satz gesprochen und dann geschnitten, weil sie allein undeutlich klangen.
- **Schwelle:** am Einstellsatz nach einer vorher festgelegten Regel gewählt. Es ist die dritte Lernrunde. Die ersten beiden wurden an denselben Prüfstimmen gemessen, die Werte können deshalb etwas zu günstig sein.
- **Frühere Fassung dieser Tabelle:** Die Zahlen zu „Hey Ion“ (81 %, 1,5 und 3,5 je Stunde) galten für die Rohwerte 0,5 und 0,12, nicht für die ausgelieferten Schwellen 0,5 und 0,12.

### Gegenlesen

Für sich allein reicht das nicht. Deshalb liest die Spracherkennung jeden Auslöser gegen, bevor Leo sich meldet, und wer nicht gehört wurde, wiederholt den Ruf. Gemessen mit Kroko, dem Gehör der App, und den Mustern aus `../js/13-rufwort.js` an 3185 Aufnahmen der Prüfstimmen, Anteil an allen:

| | löst aus | und im Text bestätigt | vorherige Muster |
|---|---|---|---|
| „Hey Leo, …“ mit Befehl, ruhig | 79 % | 55 % | 41 % |
| dasselbe im Zimmer | 49 % | 22 % | 16 % |
| „Hey Leo“ allein, ruhig | 76 % | 46 % | 34 % |
| „Hey Leon“, „Hey Leonie“, „Hey Theo“ | 9,3 % | 1,8 % | 2,1 % |

Das Gegenlesen hält Doppelgänger gut ab, kostet aber viele echte Rufe: Kroko kennt den Namen nicht und schreibt „Pelio“, „Hallo“ oder gar nichts. Hier liegt der größte Hebel für Verbesserungen, nicht im Rufwortmodell. Die Muster entstanden an der einen Hälfte dieser Aufnahmen; an der anderen allein sind es 60 % mit Befehl in Ruhe und 2,7 % bei den Doppelgängern (vorher 44 % und 1,5 %).

## Herkunft und Lizenzen

- **Merkmalsnetz:** `speech_embedding` von Google, Apache-2.0 ([Beschreibung](https://arxiv.org/abs/2002.01322)). Geladen wird die ONNX-Fassung aus openWakeWord v0.5.1, erkannt an SHA-256 `70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f`. Die fertigen Rufwortmodelle von openWakeWord stehen unter CC BY-NC-SA und werden nicht verwendet.
- **Eigene Gewichte** (`kopf.json`): mit `lernen.py` entstanden, frei nutzbar unter Apache-2.0.
- **Gelernt an künstlichen Stimmen**, niemand wird nachgeahmt: Piper mit den Stimmen libritts_r und vctk (CC BY 4.0), kerstin, thorsten und thorsten_emotional (CC0), eva_k (M-AILABS, frei), Supertonic 3 (Beispielcode MIT, Modell OpenRAIL-M) und Kokoro (Apache-2.0). Nur zum Prüfen dienten karlsson und ramona (M-AILABS) sowie miro und dii (CC BY-NC-SA, nicht im Modell).
- **Gelernt an echter Sprache:** FLEURS (Google) und Multilingual Spoken Words Corpus (MLCommons), Geräusche aus Speech Commands v0.02 (Google), alle CC BY 4.0. Keine dieser Aufnahmen liegt im Repo.

## Neu lernen

1. `sammeln.py`: freie Sprachsammlungen holen und zurechtlegen
2. `erzeugen.py`: künstliche Stimmen sprechen „Hey Leo“ und alles, was so ähnlich klingt (`saetze.py`, `lautschrift.py`)
3. `fuegen.py`: echtes „Hey“ vor ein künstliches „Leo“ setzen, für Verwechslungen vor echte und künstliche andere Wörter. Echtes „Leo“ gibt es in der Sammlung nur dreimal, es dient nur zum Prüfen. „Leo“ aus Silben anderer Wörter zu kleben ist erprobt und verworfen: Ein Hörer verstand in 90 Versuchen nie „Leo“
4. `reihen.py`: alles in Räume, Geräusch, Stimmengewirr und Musik stellen (`mischen.py`) und in Merkmale verwandeln (`merkmale.py`)
5. `lernen.py`: lernen, an „wahl“ einstellen, `kopf.json` ausgeben
6. `pruefen.py`: den fertigen Kern mit Stimmen und Aufnahmen messen, die beim Lernen nicht vorkamen; `vergleich.py` prüft ihn gegen die Vorlage

## Grenzen

- Mit einem echten Mikrofon und einem echten Menschen ist nichts davon erprobt.
- „Hey Leon“ ruft Leo manchmal: Je nach Messung lösen 11 bis 15 % aus, nach dem Gegenlesen bleiben etwa 3 %.
- „Hey Lio“ zählt mit Absicht als Ruf, es klingt wie englisch ausgesprochenes „Leo“.
- Knappe Rufe hängen davon ab, wie sie in das Raster von 80 ms fallen. Im Browser kam je ein Ruf von karlsson in 4 von 4 Läufen durch, von miro in 3 von 4, von dii in 1 von 4 und von ramona nicht (ein Lauf).
