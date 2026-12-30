# „Hey Ion“ auf dem Gerät

Erkennt das Rufwort, ohne dass vorher ein Ton das Gerät verlässt. Eine Rechnung für alle: `ruf.c` läuft im Browser als WebAssembly und in den Apps direkt. Keine fremde Bibliothek, kein Dienst, nichts wird abgelegt.

Das Modell schlägt nur vor. Erst wenn auch der Text der Spracherkennung mit „Hey Ion“ beginnt, darf Ion etwas zeigen oder sagen. So bleibt ein falscher Vorschlag ohne Folgen im Raum.

## Dateien

| Datei | Zweck |
| --- | --- |
| `ruf.c`, `ruf.h` | Rechenkern: Ton hinein, Ruf heraus |
| `ruf.wasm` | derselbe Kern für den Browser, gebaut mit `bauen.sh` |
| `ruf-arbeiter.js` | Tonfaden und Arbeiter für den Browser, Baustein dazu: `../js/13-rufwort.js` |
| `Rufwort.swift` | Baustein für Mac und iPhone |
| `kopf.json` | die selbst gelernten Gewichte und die beiden Schwellen |
| `holen.py` | lädt Googles Merkmalsnetz, prüft es und legt alles zum Ausliefern bereit |
| `lernen.py` und die übrigen `.py` | Lernen und Messen, nur nötig, wenn das Modell neu entstehen soll |

## Bereitstellen

```sh
python3 -I holen.py          # schreibt nach aus/, braucht nur Python 3.8
```

- **Webseite:** `aus/rufwort/ruf.wasm` und `aus/rufwort/ruf-arbeiter.js` als `rufwort/…` neben `index.html` ausliefern. Die Gewichte stecken in `ruf.wasm`, weil der Seitendienst die Endung `.bin` ablehnt. Die Seite braucht die Fähigkeiten `microphone` und `speech`.
- **Apps:** `aus/ruf.bin` ins Bündel, `ruf.c`, `ruf.h` und `Rufwort.swift` übersetzen. Aufruf und Beispiel stehen im Kopf der Swift-Datei.

`holen.py` nennt die Prüfsummen und vergleicht `ruf.bin` mit dem Eintrag in `kopf.json`.

## Messwerte

Gemessen mit Stimmen und Aufnahmen, die beim Lernen nicht vorkamen: 2930 Rufe von 9 Stimmquellen, 3620 gemeine Sätze, 14,6 Stunden Sprache.

| | Schwelle 0,5 | Schwelle 0,12 |
|---|---|---|
| „Hey Ion“ in ruhiger Umgebung (künstliche Stimmen) | 81 % | 84 % |
| dasselbe im Zimmer mit Hall | 57 % | 62 % |
| dasselbe zu lauter Musik | 46 % | 54 % |
| aus echten Aufnahmen zusammengesetzt, ruhig | 68 % | 72 % |
| absichtlich ähnliche Rufe („Hey Jan“, „Hey Leon“) lösen aus | 6,7 % | 8,2 % |
| gelesene Sätze, falsche Auslöser je Stunde | 1,5 | 1,7 |
| dieselben Sätze im Zimmer mit Hall, je Stunde | 3,5 | 5,9 |
| Ausschnitte vieler Sprecher (4,2 h), je Stunde | 0 | 0 |

Für sich allein reicht das nicht. Deshalb liest die Spracherkennung jeden Auslöser gegen, bevor Ion sich meldet, und wer nicht gehört wurde, wiederholt den Ruf. Eine Stimme (ramona) wird mit 36 % deutlich schlechter verstanden als die übrigen (75 bis 90 %).

## Herkunft und Lizenzen

- **Merkmalsnetz:** `speech_embedding` von Google, Apache-2.0 ([Beschreibung](https://arxiv.org/abs/2002.01322)). Geladen wird die ONNX-Fassung aus openWakeWord v0.5.1, erkannt an SHA-256 `70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f`. Die fertigen Rufwortmodelle von openWakeWord stehen unter CC BY-NC-SA und werden nicht verwendet.
- **Eigene Gewichte** (`kopf.json`): mit `lernen.py` entstanden, frei nutzbar unter Apache-2.0.
- **Gelernt an künstlichen Stimmen**, niemand wird nachgeahmt: Piper mit den Stimmen libritts_r und vctk (CC BY 4.0), kerstin, thorsten und thorsten_emotional (CC0), eva_k (M-AILABS, frei), Supertonic 3 (Beispielcode MIT, Modell OpenRAIL-M) und Kokoro (Apache-2.0). Nur zum Prüfen dienten karlsson und ramona (M-AILABS) sowie miro und dii (CC BY-NC-SA, nicht im Modell).
- **Gelernt an echter Sprache:** FLEURS (Google) und Multilingual Spoken Words Corpus (MLCommons), Geräusche aus Speech Commands v0.02 (Google), alle CC BY 4.0. Keine dieser Aufnahmen liegt im Repo.

## Neu lernen

1. `sammeln.py`: freie Sprachsammlungen holen und zurechtlegen
2. `erzeugen.py`: künstliche Stimmen sprechen „Hey Ion“ und alles, was so ähnlich klingt (`saetze.py`, `lautschrift.py`)
3. `fuegen.py`: echte Einzelwörter zu „Hey Ion“ und zu Verwechslungen zusammensetzen
4. `reihen.py`: alles in Räume, Geräusch, Stimmengewirr und Musik stellen (`mischen.py`) und in Merkmale verwandeln (`merkmale.py`)
5. `lernen.py`: lernen, an „wahl“ einstellen, `kopf.json` ausgeben
6. `pruefen.py`: den fertigen Kern mit Stimmen und Aufnahmen messen, die beim Lernen nicht vorkamen; `vergleich.py` prüft ihn gegen die Vorlage

## Grenzen

Mit einem echten Mikrofon und einem echten Menschen ist nichts davon erprobt.
