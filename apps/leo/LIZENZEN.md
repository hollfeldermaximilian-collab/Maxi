# Lizenzen und Vorbilder

Leo ist eigener Code. Für Stimme, Gehör, Auge, Hände, Rufwort, Landkarten und Bilder wird Fremdes verwendet:

| Was | Lizenz | Wozu |
|---|---|---|
| [Supertonic 3](https://github.com/supertone-inc/supertonic), Sprachmodell (© 2026 Supertone Inc.) | Gewichte: OpenRAIL-M, Beispielcode: MIT | Leos eigene Stimme. Bezogen in der acht-Bit-Fassung aus den Freigaben von sherpa-onnx |
| [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (k2-fsa) | Apache-2.0 | Vorbild für den Rechenweg; in den Apps für Mac und PC das Rechenwerk selbst |
| [Kroko-ASR](https://github.com/kroko-ai/kroko-onnx), deutsches Hörmodell (Fassung vom 6. August 2025) | laut Projektseite „CC-BY-SA licensed community models“ | Versteht Gesprochenes im Browser und in der PC-App auf dem Gerät. Bezogen aus den Freigaben von sherpa-onnx, Gewichte unverändert |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) 1.31.1 (© Microsoft Corporation) | MIT | Rechenwerk im Browser, unverändert (`ort.js` und der erste Abschnitt der Teile), für Stimme, Gehör und das Auge |
| silueta, verkleinertes [U²-Net](https://github.com/xuebinqin/U-2-Net), aus den Freigaben von [rembg](https://github.com/danielgatis/rembg) | Apache-2.0 | Trennt die Sache vom Hintergrund, damit aus einem Foto ein Hologramm wird. Gewichte auf acht Bit gerechnet (`quelle/auge/hole.py`) |
| [Depth Anything V2](https://github.com/DepthAnything/Depth-Anything-V2) Small, ONNX-Fassung von [Depth-Anything-ONNX](https://github.com/fabio-sim/Depth-Anything-ONNX) | Apache-2.0 | Schätzt die Tiefe im Foto. Gewichte auf acht Bit gerechnet (`quelle/auge/hole.py`) |
| [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe) 1.5.0 mit Hand Landmarker, BlazeFace (Short Range) und Pose Landmarker Lite (BlazePose GHUM 3D) (© The MediaPipe Authors) | Apache-2.0 | Findet Hände, die Lage des Kopfs und für den Formcheck die Haltung des Körpers im Kamerabild, nur auf dem Gerät. Gewichte unverändert, die Nutzungsmeldung an Google ist stillgelegt (`quelle/haende/hole.py`) |
| Merkmalsnetz „speech embedding“ von Google, aus [openWakeWord](https://github.com/dscripka/openWakeWord) 0.5.1 | Apache-2.0 | erste Stufe von „Hey Leo“, steckt in `ruf.wasm` und in den Apps in `ruf.bin`; die zweite Stufe ist selbst gelernt |
| [ONNX Runtime](https://github.com/microsoft/onnxruntime) (© Microsoft Corporation) | MIT | Rechenwerk für Stimme und Gehör in den Apps |
| [NAudio](https://github.com/naudio/NAudio) 2.2.1 (© Mark Heath) | MIT | Mikrofon und Lautsprecher in der PC-App |
| [Interop.UIAutomationClient](https://www.nuget.org/packages/Interop.UIAutomationClient) 10.19041 (© 2019 Roman) | MIT | Beschreibung der Windows-Schnittstelle zum Ablesen von Fenstern, PC-App |
| [Ical.Net](https://github.com/ical-org/ical.net) 5.2.4 (© ical-org) und [Noda Time](https://nodatime.org/) (© The Noda Time Authors) | MIT und Apache-2.0 | liest in der PC-App Kalender über ihre private Adresse |
| [MailKit und MimeKit](https://github.com/jstedfast/MailKit) 5.2.1 (© .NET Foundation and Contributors) | MIT | spricht in der PC-App mit dem Mailanbieter |
| [WebView2](https://www.nuget.org/packages/Microsoft.Web.WebView2) und [.NET](https://github.com/dotnet/runtime) (© Microsoft Corporation) | WebView2: Lizenz im Paket (BSD-artig), .NET: MIT | zeigt die Seite und führt die PC-App aus |
| [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/), Landkarten | gemeinfrei | Umrisse und Hauptstädte der Länder (1:50 Mio.) und Grenzen der Bundesländer und Kantone von Deutschland, Österreich und der Schweiz (1:10 Mio.) für die Hologramme. Dazu innere Grenzen von 194 Ländern, Flüsse, Seen, Orte, Gebirge, Gipfel und Fernstraßen Europas (1:10 Mio.) in `quelle/karten/daten.json`. Stark vereinfacht und eigens verpackt |
| Landkreise in Deutschland: © GeoBasis-DE / [BKG](https://www.bkg.bund.de), Verwaltungsgebiete VG250 | [Datenlizenz Deutschland, Namensnennung 2.0](https://www.govdata.de/dl-de/by-2-0) | Grenzen und Namen der Kreise in `quelle/karten/daten.json`, vereinfacht und an den Rändern zusammengefügt |
| Weltdaten in `quelle/karten/welt.json`: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) aus ETOPO1 (NOAA), GMTED2010 (USGS) und SRTM (NASA), [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/), [IANA Time Zone Database](https://www.iana.org/time-zones) | gemeinfrei | Höhen und Meerestiefen als kleines Graubild, Wirtschaftsleistung je Land, Zeitzonen. Klimagruppen, Amtssprachen, frühere Grenzen Europas und der Verlauf der Berliner Mauer sind selbst zusammengestellt und nur angenähert |

## Bilder am Hologramm

Fotos und Flaggen liegen nicht im Repo, nur im privaten Artefakt. Jedes Bild trägt dort Urheber, Lizenz und Fundstelle bei sich, Leo zeigt sie neben dem Bild.

| Was | Lizenz |
|---|---|
| Fotos aus [Open Images](https://storage.googleapis.com/openimages/web/index.html) (Urheber je Bild genannt) | CC BY 2.0 |
| Bilder der NASA | gemeinfrei, das NASA-Zeichen gehört nicht dazu |
| Planetenbilder von [Solar System Scope](https://www.solarsystemscope.com/textures/) | CC BY 4.0 |
| Flaggen aus [svg-country-flags](https://github.com/hampusborgos/country-flags) | gemeinfrei |

## Was am Sprachmodell geändert wurde

Die Dateien in `stimme/` sind **nicht** das Original von Supertone. `quelle/stimme/bau.py` baut sie um:

1. Der Schätzer rechnet je Aufruf genau einen Durchgang, mit oder ohne Vorgabe. Im Original sind beide fest verbunden.
2. Die Gewichte liegen je Zeile mit acht Bit vor, und der Schätzer rechnet auch damit.
3. Die drei Stimmen („Leo“, „Leo, tiefer“, „Leo, wärmer“) sind Mischungen aus mitgelieferten künstlichen Sprechern
   des Modells, dazu leicht verschobene Tonlage und Klangfarbe. Keine ist einer echten Person oder einer Filmfigur nachgebildet.
4. Leo rechnet mit weniger Schritten und einer eigenen Schrittfolge. Alles ist gepackt, in Teile geschnitten und als
   WebAssembly-Abschnitt verpackt, weil claude.ai nur bekannte Dateiarten ausliefert.

## Das Hörmodell

Die Dateien in `gehoer/` enthalten das Modell unverändert; `quelle/gehoer/hole.py` packt es nur und schneidet es in Teile.
Der Rechenweg (`kern.js`) ist eigener Code und wurde gegen sherpa-onnx geprüft. CC-BY-SA verlangt Namensnennung und,
wer das Modell bearbeitet und weitergibt, dieselbe Lizenz dafür. **Offen:** Die genaue Lizenzfassung und der Wortlaut auf
der Modellseite sind noch nicht nachgelesen. Vor einem Verkauf von Leo ist das zu klären.

## Was die OpenRAIL-M verlangt

Die Lizenz erlaubt Nutzung, Änderung und Weitergabe, bindet aber jeden, der das Modell weitergibt oder benutzt, an
Nutzungsbeschränkungen. Sie gelten also auch für Leo und für jede Kopie. Kurz gefasst, maßgeblich ist der
[Lizenztext](https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE):

- nicht rechtswidrig verwenden, niemandem damit schaden, niemanden täuschen, nachahmen oder bloßstellen
- künstlich erzeugte Sprache als solche kenntlich machen, wo jemand sie für einen Menschen halten könnte
  (Leo sagt am Telefon zu Beginn, dass eine KI spricht)
- bei Weitergabe Lizenz und Beschränkungen mitgeben und Änderungen kenntlich machen, so wie hier

## Vorbild ohne übernommenen Code

[OpenJarvis](https://github.com/open-jarvis/OpenJarvis) (Stanford, Hazy Research, Apache-2.0): Aufbau aus Gehirn, Werkzeugen und Gedächtnis.
