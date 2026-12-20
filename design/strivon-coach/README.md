# Strivon – der STRIVON-Coach

Strivon ist ein muskulöser schwarzer Panther im Cartoon-Stil und der KI-Coach der STRIVON-App.
Er erklärt neuen Nutzern die App, baut mit Anfängern den ersten Trainingsplan und feuert beim Training an.

Vorschau: `index.html` in diesem Ordner über einen lokalen Server öffnen, z. B.
`python3 -m http.server` im Repo-Wurzelordner und dann `/design/strivon-coach/` aufrufen.

## Dateien

| Datei | Inhalt |
| --- | --- |
| `strivon-coach.js` | Die Figur als animierbares SVG: `coachSVG()`, `mountCoach()`, `MOODS`, `STYLE_MOOD`, Farben |
| `strivon-coach.css` | Alle Animationen der Figur (nur `transform`/`opacity`, keine Filter) |
| `coach-brain.js` | App-Wissen, Planassistent und optionaler KI-Anschluss |
| `index.html`, `demo.js` | Vorschauseite mit Bühne, Chat, Stimmungen und Steckbrief |

Keine Abhängigkeiten, keine Inline-Skripte – passt zur Content-Security-Policy der App
(`script-src 'self'`). `apps/strivon/` ist Build-Ausgabe und wird nicht von Hand geändert.

**In der App (main, ab Commit d632f63):** `apps/strivon/js/strivon-coach.js` und `css/strivon-coach.css`, eingebunden
über `js/coachfigure.js` (mountFigure); der Begleiter `js/coachbuddy.js` zeigt die Figur ohne Hintergrund.
Das App-Wissen der App liegt in `js/core/coachkb.js` – `coach-brain.js` hier ist der Stand für die Vorschau und
übernimmt dieselben Fakten.

## Charakter

- **Figur:** Athletenkörper mit breiten Schultern, Brustmuskeln, Sixpack, V-Form und kräftigen Armen; großer Kopf
  und große grüne Augen halten ihn sympathisch. Langer Schwanz.
- **Erkennung:** grünes Stirnband mit wehenden Enden, Kerbe im linken Ohr, grünes Randlicht in STRIVON-Grün.
- **Wesen:** stark, ruhig, ehrlich. Lobt echte Leistung, übertreibt nicht.
- **Sprache:** Deutsch, per du, kurz. Den Ton bestimmt der Coach-Stil der App (`locker`, `streng`, `sachlich`).
- **Farben:** Fell `#1C1F26`, Schatten `#0A0B0E`, Glanz `#7D8BA6`, Randlicht `#2AB868`, STRIVON-Grün `#22C55E`.

### Regeln (gleich in jedem Stil)

- Erklärt nur Funktionen, die es in STRIVON wirklich gibt, und sagt ehrlich, wenn er etwas nicht weiß.
- Ändert den Plan nicht selbst: Er schlägt vor, die App zeigt eine Vorschau, der Nutzer bestätigt.
- Keine Diagnosen, keine Medikamente, keine Diätvorschriften. Kalorienziele erklärt er so, wie die App sie
  berechnet (Richtwerte unter Ernährung → Ziele, der Nutzer bestätigt).
- Bei Brustschmerz, Atemnot, Ohnmacht, starkem oder plötzlichem Schmerz, Schwellung oder Taubheit:
  Training abbrechen, ärztliche Hilfe, im Notfall 112.
- „Streng“ heißt fordernd, nie abwertend.

## Stimmungen

| Stimmung | Klasse | Wann in der App |
| --- | --- | --- |
| Bereit | `idle` | Grundhaltung: atmet, blinzelt, folgt Finger oder Maus mit dem Blick |
| Hallo | `hallo` | Erster Start, Onboarding, „Coach fragen“ geöffnet |
| Spricht | `spricht` | Während eine Antwort erscheint oder vorgelesen wird |
| Denkt nach | `denkt` | Während die KI antwortet oder ein Plan berechnet wird |
| Jubelt | `jubelt` | Training geschafft, neuer Rekord, Wochenziel erreicht |
| Power | `power` | Vor dem schweren Satz, Start einer Einheit, Coach-Stil „Streng“ |
| Pfeift an | `pfeift` | Pause vorbei, Erinnerung an das heutige Training |
| Ruhetag | `schlaeft` | Ruhetag im Plan, Erholung, spät am Abend |

## Figur einbauen

```js
import { mountCoach, STYLE_MOOD } from './strivon-coach.js';

const coach = mountCoach(document.querySelector('#coach'), {
  mood: STYLE_MOOD[prefs.coachStyle],  // locker → hallo, streng → power, sachlich → idle
  onBoop: () => {}                     // optional: Reaktion aufs Antippen
});

coach.setMood('denkt');       // während die KI antwortet
coach.talk(true);             // Mund läuft, solange Text erscheint
coach.talk(false);            // zurück zur vorigen Stimmung
coach.flash('jubelt', 2500);  // für eine Weile, danach zurück
coach.destroy();              // beim Verlassen der Ansicht
```

`strivon-coach.css` einbinden. Optionen von `mountCoach`: `mood`, `follow` (Blick folgt dem Zeiger, Standard an),
`boop` (reagiert aufs Antippen, Standard an), `onBoop`, `label` (Bildbeschreibung für Screenreader).
Animationen pausieren außerhalb des Bildschirms und bei „Bewegung reduzieren“.

## Coach-Gehirn

```js
import { createBrain } from './coach-brain.js';

const brain = createBrain({ style: prefs.coachStyle, ask });  // ask ist optional
const r = await brain.reply({ text: 'Wie erfasse ich mein Essen?' });
// r = { text, mood, chips?, plan?, source: 'wissen' | 'plan' | 'ki' }
coach.setMood(r.mood);
```

- **App-Wissen:** Fragen zur App (Navigation, Training, Ernährung und Ernährungsziele, Ausdauer, Gesundheit, Community, Kosten,
  Daten, KI, Konto, Installation, Anbindungen, Kalender) und Grundlagen fürs Training (Anfang, Steigern,
  wenig Zeit, Muskelkater, Ruhetag, Schmerz) werden ohne KI und offline beantwortet.
- **Planassistent:** `brain.reply({ act: 'plan' })` startet fünf Fragen (Ziel, Erfahrung, Tage, Minuten, Ort)
  als Antwort-Chips und liefert einen Plan (`r.plan`). In der App sollte dieser Plan an die echte Planlogik
  (`core/plan.js`) übergeben und dort mit Vorschau bestätigt werden.
- **KI (optional):** `ask(messages, { system, onText, signal })` gibt den Antworttext zurück. Der Systemtext
  mit Rolle, Regeln und App-Wissen kommt aus dem Gehirn; die Antwort beginnt mit einer Stimmung wie `[jubelt]`,
  die das Gehirn auswertet. In der App läuft das über die bestehende Coach-Schnittstelle des Servers.
