# Lizenzen und Vorbilder

Ion ist eigener Code. Für die eigene Stimme wird Fremdes verwendet und verändert:

| Was | Lizenz | Wozu |
|---|---|---|
| [Supertonic 3](https://github.com/supertone-inc/supertonic), Sprachmodell (© 2026 Supertone Inc.) | Gewichte: OpenRAIL-M, Beispielcode: MIT | Ions eigene Stimme. Bezogen in der acht-Bit-Fassung aus den Freigaben von sherpa-onnx |
| [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (k2-fsa) | Apache-2.0 | Vorbild für den Rechenweg; in der App auf Mac und iPhone das Rechenwerk selbst |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) 1.31.1 (© Microsoft Corporation) | MIT | Rechenwerk im Browser, unverändert (`ort.js` und der erste Abschnitt der Teile) |

## Was am Sprachmodell geändert wurde

Die Dateien in `stimme/` sind **nicht** das Original von Supertone. `quelle/stimme/bau.py` baut sie um:

1. Der Schätzer rechnet je Aufruf genau einen Durchgang, mit oder ohne Vorgabe. Im Original sind beide fest verbunden.
2. Die Gewichte liegen je Zeile mit acht Bit vor, und der Schätzer rechnet auch damit.
3. Die drei Stimmen („Ion“, „Ion, tiefer“, „Ion, wärmer“) sind Mischungen aus mitgelieferten künstlichen Sprechern
   des Modells, dazu leicht verschobene Tonlage und Klangfarbe. Keine ist einer echten Person oder einer Filmfigur nachgebildet.
4. Ion rechnet mit weniger Schritten und einer eigenen Schrittfolge. Alles ist gepackt, in Teile geschnitten und als
   WebAssembly-Abschnitt verpackt, weil claude.ai nur bekannte Dateiarten ausliefert.

## Was die OpenRAIL-M verlangt

Die Lizenz erlaubt Nutzung, Änderung und Weitergabe, bindet aber jeden, der das Modell weitergibt oder benutzt, an
Nutzungsbeschränkungen. Sie gelten also auch für Ion und für jede Kopie. Kurz gefasst, maßgeblich ist der
[Lizenztext](https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE):

- nicht rechtswidrig verwenden, niemandem damit schaden, niemanden täuschen, nachahmen oder bloßstellen
- künstlich erzeugte Sprache als solche kenntlich machen, wo jemand sie für einen Menschen halten könnte
  (Ion sagt am Telefon zu Beginn, dass eine KI spricht)
- bei Weitergabe Lizenz und Beschränkungen mitgeben und Änderungen kenntlich machen, so wie hier

## Vorbilder ohne übernommenen Code

[OpenJarvis](https://github.com/open-jarvis/OpenJarvis) (Stanford, Hazy Research, Apache-2.0): Aufbau aus Gehirn, Werkzeugen und Gedächtnis.
„Jarvis“ und „Iron Man“ sind Marken von Marvel. Ion benutzt weder den Namen noch die Filmstimme.
