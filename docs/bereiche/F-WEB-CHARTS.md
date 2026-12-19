# F-WEB-CHARTS – Diagrammbausteine

Besitz: `apps/web/components/charts/**`, `apps/web/app/(dev)/diagramme/**`. Signaturen aus CONTRACTS §6 sind
unverändert umgesetzt; zusätzliche Props sind optional. Import: `@/components/charts/<Name>` (benannter Export).
Alle Komponenten sind Client-Komponenten (`"use client"`), SSR-sicher (Messung per ResizeObserver,
lightweight-charts wird erst im Browser per `import()` geladen).

## Gemeinsame Regeln (dataviz-Skill)

- 2-px-Linien (runde Verbindungen), Haarlinien-Gitter, keine Doppelachsen (Volumen und Indikatoren in eigenen Fenstern).
- Kategoriale Farben in fester Reihenfolge, nie Grün/Rot (reserviert für Auf/Ab). Text immer in Text-Token, nie in Serienfarbe;
  Beschriftungen in Flächen per Kontrast Weiß oder `#0b0b0b`.
- Legende ab 2 Serien, Direktbeschriftung bei ≤ 4 Serien (wenn ≥ 14 px Abstand), Referenzlinien 1,5 px gestrichelt mit Name + Wert.
- Ein Tooltip für alle Serien (Wert zuerst, Name danach), Crosshair rastet auf Datenpunkte; Tastatur (Pfeile/Home/End bzw. Fokus je Element).
- Jede Grafik: `<figure>`, inneres `role="img"` mit `aria-label` + Zusammenfassung, Umschalter „Daten als Tabelle“.
- Farbe nie allein: Vorzeichen (+/−), ▲/▼, „k. A.“. Fehlende Werte bleiben Lücken (nie 0). Leerzustand „Keine Daten verfügbar“.
- `motion-safe:` für Übergänge, `usePrefersReducedMotion()` verfügbar; Responsivität über `useElementSize()` (Callback-Ref).
- Theme: liest `--color-*`-Variablen der Shell (`data-theme` auf `<html>`), Rückfall auf Tailwind-Klassen-Sonden und Konstanten;
  reagiert live auf Theme-Wechsel (MutationObserver + `prefers-color-scheme`).

## Props-Referenz

| Komponente | Pflicht | Optional (Standard) |
|---|---|---|
| `PriceChart` | `data: {time, open, high, low, close, volume?}[]` | `type` ("candle"\|"line"\|"area"), `overlays: Overlay[]`, `lowerPanes: Pane[]`, `comparison: {label, data:{time,value}[]}[]`, `levels: {price,label,tone?}[]`, `markers: {time, position:"above"\|"below", text, tone?}[]`, `height` (360, Hauptfenster), `showVolume` (true), `currency`, `exportName`, `label` ("Kurs"), `ariaLabel`, `typeSwitch` (true) |
| `Overlay` | `id, label, kind: "line"\|"band"\|"histogram", data` | `visible` (true), `color`, `dashed`. Datenpunkt: `{time, value?}` bzw. Band `{time, upper, lower, middle?}`; Histogramm-Punkt optional `color` |
| `Pane` | `id, label, series: Overlay[]` | `height` (120), `levels: {price,label?}[]` (z. B. RSI 30/70), `range: [min,max]` (z. B. [0,100]), `valueFormat` |
| `Sparkline` | `values, ariaLabel` | `width` (flexibel), `height` (28), `tone` ("auto": Grün/Rot nach letztem vs. erstem Wert; "neutral"/"up"/"down") |
| `Treemap` | `items: {id,label,sublabel?,size,value,href?,group?}[]` | `height` (420), `valueDomain` (symmetrisch: max\|min\|,\|max\|; sonst 95-%-Quantil der Beträge, min. 0,5), `valueFormat` ("pctSigned"), `sizeLabel`, `sizeFormat`, `onSelect`, `ariaLabel` |
| `RadarChart` | `axes: {key,label}[]`, `series: {label, values: Record<string, number\|null>}[]` | `max` (100), `height` (320), `valueFormat`, `ariaLabel` |
| `Gauge` | `value, label` | `min` (0), `max` (100), `bands: {from,to,label,tone?}[]` (tone: negative/warning/neutral/positive), `valueFormat`, `size` (200) |
| `ScatterPlot` | `points: {id,x,y,size?,label,href?,group?}[], xLabel, yLabel` | `xFormat`, `yFormat`, `quadrantLabels: [↖,↗,↙,↘]`, `quadrantSplit` (Median), `sizeLabel`, `sizeFormat`, `height` (360), `labelTop` (6), `onSelect`, `ariaLabel` |
| `BarChart` | `data: {label, value, href?}[]` | `horizontal`, `valueFormat`, `diverging` (Grün/Rot nach Vorzeichen), `height`, `onSelect`, `ariaLabel` |
| `LineChart` | `series: {label, data: {x,y}[]}[]` | `xType` ("time"\|"category"), `yFormat`, `xFormat`, `height` (240), `area`, `baseline`, `baselineLabel`, `ariaLabel` |
| `FanChart` | `history: {time,value}[], bands: {time,p5,p25,p50,p75,p95}[]` | `yFormat`, `height` (260), `ariaLabel` |
| `Histogram` | `values` | `bins` (30), `xFormat`, `markers: {x,label}[]` (z. B. VaR), `height` (220), `ariaLabel` |
| `CorrelationMatrix` | `labels, matrix` | `ariaLabel` (Zellen `null` → „–“) |
| `StackedBar` | `items: {label,value}[]` | `valueFormat`, `maxParts` (6, Rest → „Sonstige“), `ariaLabel` |

Formate (`FormatSpec`): `"number" | "integer" | "price" | "pct" | "pctSigned" | "ratio" | "ratioSigned" | "compact"` oder Funktion.
`pct*` erwartet Prozentpunkte (1,23 → „1,23 %“), `ratio*` Anteile (0,0123 → „1,23 %“). Zeiten: ISO-String, `YYYY-MM-DD`
(UTC), Unix-Sekunden oder -Millisekunden.

### PriceChart im Detail
lightweight-charts 5.4: Hauptfenster + Volumen-Fenster + `lowerPanes` in **einem** Chart → gemeinsame Zeitachse und
synchroner Crosshair. Overlays über die Legende ein-/ausblendbar (Band inkl. Füllung). Vergleichsmodus (`comparison`):
alle Serien normiert in % ab dem spätesten gemeinsamen Start; Overlays/Levels werden dann ausgeblendet (Fußnote).
Levels als gestrichelte Preislinien (tone support/positive → Grün, resistance/negative → Rot, sonst Sekundärtinte).
Werkzeuge: Kerze/Linie/Fläche, Zoom +/−, Zurücksetzen, PNG (`takeScreenshot`, Hintergrund = Theme). Tastatur auf der
Diagrammfläche: `+`/`−`, `←`/`→`, `0`/Home. Tooltip: Datum, O/H/L/C, Veränderung ggü. Vortag (▲/▼), Volumen,
alle sichtbaren Overlay-/Indikatorwerte. Neuaufbau nur bei inhaltlicher Änderung (Signaturen), Zoom bleibt erhalten.

## Palette und Validierung

Validiert mit `dataviz/scripts/validate_palette.js` (dunkel auf `#111111` und `#090909`, hell auf `#ffffff`):

| Rolle | Dunkel | Hell |
|---|---|---|
| Kategorial (Reihenfolge) | `#338ced` Blau, `#e76624` Orange, `#9887ef` Violett, `#e24d8b` Magenta, `#d28e05` Gelb, `#00a888` Türkis | `#257de0`, `#f47230`, `#6a4ce2`, `#ee7fac`, `#f2a600`, `#00b894` |
| Streudiagramm-Gruppen (3) | `#338ced`, `#e76624`, `#00a888` | `#257de0`, `#f47230`, `#00b894` |
| Korrelation −/+ | Orange ↔ Grau ↔ Blau | dto. |
| Rendite (divergierend) | Rot (`--color-down`) ↔ Grau ↔ Grün (`--color-up`) | dto. |

Ergebnisse:
- **Dunkel: alle Prüfungen bestanden** (Helligkeitsband L 0,48–0,70, Chroma ≥ 0,1, Kontrast ≥ 3:1; schlechtester
  benachbarter CVD-Abstand ΔE 11,1 Protan `#00a888↔#d28e05`, Tritan 10,7; Normalsicht min. 20,1).
- **Hell: kein FAIL**; CVD min. 11,8 (Protan), Tritan 5,6; Normalsicht min. 20,5. **WARN Kontrast < 3:1** für
  `#f47230` (2,88), `#ee7fac` (2,54), `#f2a600` (2,05), `#00b894` (2,54) → Entlastung durch Direktbeschriftung,
  Legende mit Text, Tooltip und Tabellenansicht (Information nie nur über Farbe).
- Die ersten drei kategorialen Farben bestehen den Alle-Paare-Test nicht (Violett↔Blau) → Streudiagramm nutzt ein
  eigenes 3er-Set (Blau, Orange, Türkis): dunkel alle Paare bestanden (CVD 12,8), hell kein FAIL (Kontrast-WARN
  Orange 2,88, Türkis 2,54). Ab der 4. Gruppe: neutral „Weitere“.
- 18 von 120 Reihenfolgen mit Blau zuerst bestanden alle Prüfungen; gewählt wurde die oben stehende.
- **Abweichung vom Skill:** Rendite-Heatmaps nutzen Rot–Grau–Grün (Pflichtenheft) statt CVD-sicherem Blau–Rot.
  Ausgleich: Vorzeichen und Wert als Text im Feld, ▲/▼ im Tooltip, Tabellenansicht, symmetrische Domäne.

## Galerie

`/diagramme` (Route-Gruppe `(dev)`, außerhalb der App-Shell): alle Bausteine mit deterministisch erzeugten,
deutlich markierten Daten („Beispieldaten – synthetisch“, keine echten Instrumente), inkl. Lücken, fehlender Werte
und Leerzuständen; Umschalter Dunkel/Hell/System. In Produktion `notFound()`. Visuell geprüft (Playwright) in dunkel
und hell bei 375 und 1440 px.

## Tests

`components/charts/__tests__/*.test.ts` (Vitest, 32 Tests): Farbe (Kontrast, Textfarbe, divergierende Farbe:
Symmetrie, Kappung, `null` → keine Farbe), Palette (Reihenfolge, kein Grün/Rot), Skalen (`niceLinear`,
`symmetricBound`, `quantile`, `nearestIndex`, `foldTail`), Balkenpfad, Histogramm-Klassen, Treemap-Layout
(Flächen ∝ Gewicht, Ausschluss ungültiger Gewichte, Gruppen, Beschriftung nur bei Platz), Formatierung de-DE,
Zeit (`toUnix`, `sortUnique`, `normalizeToPct`).

## Bekannte Grenzen

- lightweight-charts zeichnet in Canvas: keine Tastaturnavigation je Kerze → Werkzeugleiste, Tastenkürzel und Tabelle.
- TradingView-Attributionslogo bleibt sichtbar (Lizenzpflicht).
- Treemap: nur eine Gruppenebene (`group`); Drilldown über `href`/`onSelect` (Seite lädt neue `items`).
- Streudiagramm: max. 3 Gruppenfarben; Punktbeschriftung nur für die größten, sich nicht überlappenden Punkte.
