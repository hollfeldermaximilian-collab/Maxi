// STRIVON Coach – was Strivon weiß und wie er antwortet.
// 1) Eingebautes App-Wissen (nur Fakten, die die STRIVON-App wirklich hat; Stand wie apps/strivon/js/core/coachkb.js auf main)
//    – funktioniert ohne KI und offline.
// 2) Geführter Trainingsplan-Assistent (Ziel → Erfahrung → Tage → Minuten → Ort) mit regelbasiertem Plan.
// 3) Optional: freie Fragen an eine KI über `ask(messages, {onText, signal})` (in der App: strivon-api).
// Stil (locker | streng | sachlich) ändert nur den Ton, nie Fakten oder Sicherheitsregeln.

export const STYLES = {
  locker: { name: 'Locker', desc: 'Freundlich und motivierend, per du.' },
  streng: { name: 'Streng', desc: 'Direkt und fordernd – nie abwertend.' },
  sachlich: { name: 'Sachlich', desc: 'Nüchtern, Fakten zuerst.' }
};

const norm = t => ` ${String(t || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9+ ]+/g, ' ').replace(/\s+/g, ' ')} `;
const pick = (arr, seed) => arr[Math.abs(seed) % arr.length];
const hash = s => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);

const OPEN = {
  locker: ['Gute Frage!', 'Klar, pass auf:', ''],
  streng: ['Hör zu.', 'Klartext:', ''],
  sachlich: ['']
};
const CLOSE = {
  locker: ['', 'Du packst das!', ''],
  streng: ['', 'Keine Ausreden.', 'Und jetzt: machen.'],
  sachlich: ['']
};
function voice(style, text, seed, { open = true, close = true } = {}) {
  const o = open ? pick(OPEN[style] || OPEN.locker, seed) : '';
  const c = close ? pick(CLOSE[style] || CLOSE.locker, seed >> 3) : '';
  return [o, text, c].filter(Boolean).join(' ');
}

export const QUICK = [
  { label: 'Plan erstellen', send: 'Erstell mir einen Trainingsplan' },
  { label: 'Wie funktioniert die App?', send: 'Wie funktioniert die App?' },
  { label: 'Ich bin Anfänger', send: 'Ich bin Anfänger – wie fange ich an?' },
  { label: 'Training starten', send: 'Wie starte ich ein Training?' },
  { label: 'Essen erfassen', send: 'Wie erfasse ich mein Essen?' },
  { label: 'Wann Gewicht steigern?', send: 'Wann soll ich das Gewicht steigern?' }
];
const PLAN_CHIP = { label: 'Plan mit mir erstellen', act: 'plan' };

// ------------------------------------------------------------------ App-Wissen
// keys: Wörter/Wortteile (nach norm), w: Gewicht. text(style) liefert die Antwort.
const KB = [
  { id: 'hallo', keys: [' hallo ', ' hi ', ' hey ', ' servus ', ' moin ', ' guten tag ', ' guten morgen ', ' guten abend '], w: 1, mood: 'hallo',
    text: s => s === 'sachlich' ? 'Hallo. Ich bin Strivon, dein Coach in STRIVON. Frag mich zur App oder lass uns einen Trainingsplan bauen.'
      : s === 'streng' ? 'Da bist du ja. Ich bin Strivon, dein Coach. Wir machen dich stärker – fangen wir an.'
        : 'Hey! Ich bin Strivon, dein Coach. Frag mich alles zur App – oder lass uns gleich deinen Trainingsplan bauen.',
    chips: [PLAN_CHIP, QUICK[1], QUICK[2]] },
  { id: 'wer', keys: ['wer bist', 'was bist', 'wie heisst', 'dein name', 'panther', 'warum ein', 'bist du ein'], w: 2, mood: 'power',
    text: () => 'Ich bin Strivon – ein muskulöser schwarzer Panther mit grünem Stirnband und dein STRIVON-Coach. Ich erkläre dir die App, baue mit dir einen Trainingsplan und gebe dir Tipps. Übernommen wird nur, was du bestätigst. Diagnosen stelle ich keine. Die Kerbe im Ohr? Vom letzten Kreuzheben.' },
  { id: 'kann', keys: ['was kannst', 'wobei hilfst', 'was machst du', 'hilfe', 'wie hilfst'], w: 2, mood: 'hallo',
    text: () => 'Ich erkläre dir jede Ecke der App, baue mit dir einen Trainingsplan, sage dir, wann du das Gewicht steigerst, und habe Tipps für Anfänger, müde Tage und Ruhetage. In der App findest du mich auf jeder Seite – tipp mich an und frag einfach.',
    chips: [PLAN_CHIP, QUICK[1], QUICK[2]] },
  { id: 'app', keys: ['wie funktioniert', 'app', 'aufgebaut', 'navigation', 'menue', 'wo finde', 'bereiche', 'reiter', 'ueberblick', 'erklaer', 'zurecht'], w: 1, mood: 'spricht',
    text: () => 'Unten hast du fünf Reiter: Start zeigt deinen Tag – Training, Essen, Fortschritt und „Dein Start“ mit den nächsten Schritten. Training hat deinen Wochenplan, Sportarten, eigene Workouts und alle Übungen. Essen ist dein Ernährungstagebuch mit Suche, Barcode und Kamera, Wasser und Nahrungsergänzung. Verlauf zeigt alle Einheiten, und unter Freunde trainierst du mit anderen.',
    chips: [QUICK[3], QUICK[4], { label: 'Was kostet STRIVON?', send: 'Was kostet STRIVON?' }] },
  { id: 'start', keys: ['training starten', 'starte ich', 'einheit starten', 'loslegen', 'saetze', 'satz eintragen', 'pausentimer', 'protokoll', 'gewicht eintragen'], w: 3, mood: 'pfeift',
    text: () => 'Tippe im Reiter Training oben auf „Starten“ oder beim Tag im Wochenplan auf ▶. Im Training trägst du je Satz Wiederholungen und Gewicht ein; nach einem Satz läuft der Pausentimer. Beim nächsten Mal siehst du, was du zuletzt geschafft hast.' },
  { id: 'plan', keys: ['trainingsplan', 'plan erstellen', 'erstell', 'neuen plan', 'plan bauen', 'mach mir einen plan', 'plan machen'], w: 4, act: 'plan' },
  { id: 'planinfo', keys: ['warum ist mein plan', 'wie entsteht', 'plan aufgebaut', 'plan anpassen', 'plan aendern', 'uebung ersetzen', 'uebung tauschen', 'bearbeiten'], w: 3, mood: 'denkt',
    text: () => 'Eine regelbasierte Engine wählt aus über 290 Übungsvarianten – passend zu Ziel, Zeit, Ausrüstung, Erfahrung und Einschränkungen. Unter Training → „Warum?“ siehst du die Gründe. Ändern: bei einem Tag „Details & bearbeiten“ – Übung ersetzen, Sätze ändern, Übungen hinzufügen oder entfernen, Tag verschieben. Das wird als neue Planversion gespeichert.',
    chips: [PLAN_CHIP] },
  { id: 'workout', keys: ['workout', 'eigene uebung', 'uebung erstellen', 'uebung anlegen', 'vorlage'], w: 3, mood: 'spricht',
    text: () => 'Im Reiter Training unter „Neu & Werkzeuge“: „Workout erstellen“ für deine eigene Übungsfolge mit Sätzen, Wiederholungen und Gewicht, „Übung erstellen“ für eine eigene Übung mit Name und Kategorie – die siehst nur du.' },
  { id: 'uebungen', keys: ['uebungen', 'technik', '3d', 'anleitung', 'ausfuehrung', 'bibliothek', 'wie mache ich', 'wie macht man', 'richtig aus'], w: 2, mood: 'spricht',
    text: () => 'Unter Training → Übungen findest du alle Übungen mit Anleitung; die Muskelfigur dreht sich in 3D. Mit dem Technik-Check (Training → Neu & Werkzeuge) bekommst du grobe Hinweise zu Fotos deiner Ausführung, wenn die KI eingerichtet ist.' },
  { id: 'essen', keys: ['essen', 'ernaehrung', 'kalorien', 'mahlzeit', 'barcode', 'makro', 'protein', 'lebensmittel', 'wasser', 'trinken', 'nahrungsergaenz', 'supplement', 'kreatin'], w: 2, mood: 'spricht',
    text: () => 'Im Reiter Essen tippst du auf das grüne + oder bei einer Mahlzeit auf +: Lebensmittel suchen, die Nummer vom Barcode eingeben oder die Kamera nehmen; mit „Neu anlegen“ trägst du eigene ein. Oben siehst du Kalorien und Makros. Wasser trägst du mit „+250 ml“ ein, Nahrungsergänzung unter „Nahrungsergänzung“ → „Einrichten“, auf Wunsch mit Erinnerung. Essen gehört zu STRIVON Premium.' },
  { id: 'abnehmen', keys: ['abnehmen', 'abzunehmen', 'abspecken', 'diaet', 'gewicht verlieren', 'fett verlieren', 'fettabbau', 'kilo weg', 'abnehm', 'kalorienziel', 'wie viele kalorien', 'kaloriendefizit', 'defizit'], w: 4, mood: 'denkt',
    text: () => 'Als Trainingsziel gibt es „Abnehmen“: Der Plan setzt auf Krafttraining, damit deine Muskeln erhalten bleiben. Fürs Essen wählst du im Reiter Essen über das Zahnrad → „Ziele & Anzeige“ das Ziel „Fett verlieren“: STRIVON berechnet einen Richtwert aus Grundumsatz und Aktivität – rund 15 % unter deinem Bedarf, nie unter deinem Grundumsatz. Gespeichert wird erst, wenn du bestätigst. Unter 18 und bei einem BMI unter 20 gibt es kein Defizit. Diätvorschriften oder medizinische Ratschläge gebe ich nicht.',
    chips: [PLAN_CHIP, { label: 'Essen erfassen', send: 'Wie erfasse ich mein Essen?' }] },
  { id: 'ausdauer', keys: ['laufen', 'joggen', 'rennen', 'radfahren', 'gehen', 'sportart', 'intervall', 'ausdauer', 'marathon'], w: 2, mood: 'pfeift',
    text: () => 'Im Reiter Training findest du oben die Sportarten, zum Beispiel Krafttraining, Laufen, Radfahren und Gehen. Jede Sportart zeigt ihre Pläne, Workouts und deinen Verlauf. Einen Einsteiger-Laufplan bauen wir auch gern zusammen.',
    chips: [PLAN_CHIP] },
  { id: 'erholung', keys: ['schlaf', 'hrv', 'ruhepuls', 'erholung', 'recovery', 'gesundheit', 'bereitschaft'], w: 2, mood: 'schlaeft',
    text: () => 'Unter Gesundheit trägst du Schlaf, Ruhepuls, HRV und wie bereit du dich fühlst ein – oder übernimmst Werte aus verbundenen Diensten. Einen Wert daraus zeigt STRIVON erst, wenn genug Daten für deine persönliche Basis da sind. Vorher wäre er geraten.' },
  { id: 'ruhetag', keys: ['ruhetag', 'pause machen', 'regeneration', 'jeden tag trainieren', 'taeglich trainieren'], w: 2, mood: 'schlaeft',
    text: s => s === 'streng' ? 'Ruhetage sind Pflicht, kein Luxus. Muskeln wachsen in der Erholung, nicht im Gym. Schlaf gut, beweg dich locker – morgen wird wieder geliefert.'
      : 'Ruhetage gehören zum Plan: Stärker wirst du in der Erholung. Schlaf gut, iss genug, beweg dich locker – Spazieren oder Mobility passt. Wie viele Trainingstage du willst, legst du beim Erstellen des Plans fest.' },
  { id: 'verlauf', keys: ['verlauf', 'alte training', 'alten training', 'meine trainings', 'vergangene', 'letzte training', 'bestleistung', 'rekord', 'statistik', 'fortschritt', 'analyse'], w: 3, mood: 'jubelt',
    text: () => 'Im Reiter Verlauf stehen alle deine Einheiten; tippe eine an für Details. Unter Training → Analyse siehst du Muskelreiz, Volumen und Bestleistungen.' },
  { id: 'community', keys: ['community', 'freunde', 'freund', 'challenge', 'teilen', 'gemeinsam'], w: 2, mood: 'jubelt',
    text: () => 'Im Reiter Freunde trittst du der Community mit einem Anzeigenamen bei. Dann findest du Mitglieder, schickst Freundschaftsanfragen und machst bei Challenges mit. Was du teilst, entscheidest du selbst. Freunde gehören zu STRIVON Premium.' },
  { id: 'kosten', keys: ['kostet', 'kosten', 'preis', 'kostenlos', 'gratis', 'abo', 'premium', 'bezahlen', 'gutschein', 'code aktivieren'], w: 3, mood: 'spricht',
    text: () => 'Training tracken ist kostenlos. Premium schaltet das Essen-Tracking und die Freunde-Funktionen frei. Während der Beta kann man Premium nicht kaufen – freigeschaltet wird es mit einem Code unter Profil → „Code aktivieren“.' },
  { id: 'daten', keys: ['daten', 'datenschutz', 'privat', 'speicher', 'gespeichert', 'sicher', 'loeschen', 'export', 'konto', 'anmelden', 'login', 'abmelden', 'passwort', 'anderen geraet', 'synchron'], w: 2, mood: 'idle',
    text: () => 'Deine Daten liegen in deinem STRIVON-Konto auf dem STRIVON-Server und sind auf jedem Gerät da, an dem du angemeldet bist. Sie werden nicht weitergegeben. Konto, Abmelden und Konto löschen findest du unter Profil → Konto, alles exportieren unter Profil → Datenschutz & Daten.' },
  { id: 'ki', keys: [' ki ', 'kuenstliche', 'claude', 'anthropic', ' ai '], w: 2, mood: 'denkt',
    text: () => 'Fragen zur App und Trainingspläne beantworte ich ohne KI. Nur wenn du eine KI-Funktion nutzt (zum Beispiel freie Fragen, Essensfoto, Nährwerttabelle), gehen dein Text bzw. Foto und die nötigen Angaben an Anthropic (Claude). STRIVON speichert keine Inhalte deiner KI-Anfragen. Die KI gibt Schätzungen und Tipps, keine Diagnosen.' },
  { id: 'install', keys: ['installieren', 'handy', 'iphone', 'android', 'home bildschirm', 'homescreen', 'app store', 'herunterladen', 'download'], w: 2, mood: 'spricht',
    text: () => 'STRIVON brauchst du nicht aus dem App Store: Auf dem iPhone öffnest du die Seite in Safari, tippst auf „Teilen“ und dann auf „Zum Home-Bildschirm“. Auf Android geht es über das Menü in Chrome. Schritt für Schritt steht es in der App unter „App auf dem Handy“.' },
  { id: 'health', keys: ['apple health', 'health', 'apple watch', 'watch', 'garmin', 'strava', 'polar', 'fitbit', 'oura', 'whoop', 'withings', 'verbinden', 'uhr', 'wearable', 'schritte'], w: 3, mood: 'denkt',
    text: () => 'Unter Profil → „Mit Apple Health verbinden“ richtest du Apple Health Schritt für Schritt ein und bestätigst selbst, welche Werte STRIVON übernehmen darf. Strava und andere Dienste verbindest du unter Profil → „Apps & Geräte verbinden“; Garmin und ähnliche Uhren laufen über Strava. Welche Dienste gehen, hängt davon ab, was auf dem Server eingerichtet ist.' },
  { id: 'kalender', keys: ['kalender', 'verschieb', 'morgen trainieren', 'anderen tag', 'termin', 'uhrzeit', 'trainingszeit'], w: 2, mood: 'spricht',
    text: () => 'Unter Training → Kalender siehst du geplante und erledigte Einheiten und legst mit „Trainingszeiten“ Uhrzeiten je Wochentag fest. Auf Start verschiebst du das heutige Training mit „Auf morgen“.' },
  { id: 'einstellungen', keys: ['einstellung', 'dunkel', 'dark mode', 'design', 'einheit', 'pfund', 'modul'], w: 2, mood: 'spricht',
    text: () => 'Tippe auf Start oben rechts auf deinen Buchstaben (Profil) und dann auf „Einstellungen“: Design (Dunkel, Hell, wie System), Einheiten (kg/lb, km/mi), Module ein- und ausschalten, Trainings-Optionen und Barrierefreiheit.' },
  { id: 'stil', keys: ['coach stil', 'stil', 'strenger', 'lockerer', 'sachlicher', ' ton '], w: 2, mood: 'power',
    text: () => 'In der App wählst du meinen Ton in der Coach-Ansicht über „Stil“: Locker, Streng oder Sachlich. Das ändert nur, wie ich rede – nie Zahlen, Fakten oder Sicherheitsregeln. Hier oben kannst du es ausprobieren.' },
  { id: 'ausblenden', keys: ['ausblenden', 'verstecken', 'nervt', 'oben rechts', 'unten links', 'woanders'], w: 3, mood: 'idle',
    text: () => 'In den Coach-Einstellungen (Zahnrad im Coach) oder unter Profil → Einstellungen → STRIVON-Coach: „Coach anzeigen“ ausschalten oder den Platz wählen – unten links oder oben rechts.' },
  { id: 'anfaenger', keys: ['anfaenger', 'anfange', 'neu hier', 'neu im', 'einsteiger', 'erstes mal', 'noch nie', 'wie fange', 'beginner', 'neuling'], w: 3, mood: 'hallo',
    text: s => voice(s, 'Für den Start: 2–3 Ganzkörper-Einheiten pro Woche, je Übung 2–3 Sätze mit 8–12 Wiederholungen, und immer 2–3 Wiederholungen Reserve. Technik vor Gewicht – Anleitungen findest du unter Training → Übungen. Lieber 30 Minuten regelmäßig als selten lang.', 11, { close: false }),
    raw: true, chips: [PLAN_CHIP, { label: 'Übungen in 3D', send: 'Wie lerne ich die Technik der Übungen?' }] },
  { id: 'steigern', keys: ['gewicht steigern', 'steigern', 'progression', 'mehr gewicht', 'schwerer', 'wann erhoehe', 'stagnier', 'plateau'], w: 3, mood: 'power',
    text: () => 'Doppelte Progression: Bleib in deinem Wiederholungsbereich, z. B. 8–12. Schaffst du in allen Sätzen sauber das obere Ende und hättest noch 1–2 Wiederholungen übrig, nimm beim nächsten Mal etwas mehr – 2,5 kg an der Langhantel oder die nächste Kurzhantel – und starte wieder unten im Bereich.' },
  { id: 'muede', keys: ['muede', 'keine zeit', 'nur 20', 'nur 15', 'nur 30', 'wenig zeit', 'weniger zeit', 'erschoepft', 'schlecht geschlafen', 'kuerzer'], w: 3, mood: 'denkt',
    text: s => s === 'streng' ? 'Wenig Zeit ist keine Ausrede. Auf Start bei deinem heutigen Training: „Weniger Zeit?“ – 15, 20, 30 oder 40 Minuten, der Kern bleibt. Wirklich platt? Dann leicht trainieren oder bewusst Pause.'
      : 'Auf Start gibt es bei deinem heutigen Training „Weniger Zeit?“: Du wählst 15, 20, 30 oder 40 Minuten und STRIVON kürzt die Einheit – der Kern bleibt, dein Plan ändert sich nicht. Daneben gibt es „Heute auslassen“ und „Auf morgen“. Sehr müde? Lieber leicht trainieren oder bewusst Pause machen.' },
  { id: 'schmerz', keys: ['schmerz', 'verletz', 'weh ', 'tut weh', 'stechen', 'brustschmerz', 'atemnot', 'schwindel', 'ohnmacht', 'knie', 'ruecken tut', 'zerrung', 'krank', 'taub', 'schwellung', 'geschwollen'], w: 5, mood: 'idle', safety: true,
    text: () => 'Bei Brustschmerz, Atemnot, Schwindel, Ohnmacht oder starkem, plötzlichem Schmerz: Training sofort abbrechen und ärztliche Hilfe holen – im Notfall 112. Ich bin kein Ersatz für eine ärztliche Untersuchung und stelle keine Diagnosen. Wenn alles abgeklärt ist, passen wir dein Training gemeinsam an.' },
  { id: 'kater', keys: ['muskelkater', 'kater'], w: 4, mood: 'denkt',
    text: () => 'Leichter Muskelkater ist normal, besonders am Anfang. Lockere Bewegung tut gut; die betroffenen Muskeln trainierst du wieder, wenn der Kater weitgehend weg ist. Stechende oder sehr starke Schmerzen sind kein Muskelkater – dann abbrechen und ärztlich abklären lassen.' },
  { id: 'motivation', keys: ['motivation', 'keine lust', 'motivier', 'faul', 'schaffe das nicht', 'aufgeben', 'durchhalten'], w: 3, mood: 'power',
    text: s => s === 'streng' ? 'Motivation kommt nach dem ersten Satz, nicht davor. Schuhe an, Training öffnen, „Starten“. Zehn Minuten. Dann reden wir weiter.'
      : s === 'sachlich' ? 'Regelmäßigkeit schlägt Intensität. Plane feste Tage, halte Einheiten kurz genug für deinen Alltag und miss Fortschritt im Verlauf an Wiederholungen und Gewichten.'
        : 'Jeder Satz zählt! Heute nur 10 Minuten? Das ist mehr als null – „Weniger Zeit?“ auf Start hilft. Im Verlauf siehst du, wie viel du schon geschafft hast.' },
  { id: 'danke', keys: ['danke', 'dankeschoen', 'merci', 'super', 'cool', 'geil', 'nice', 'top'], w: 1, mood: 'jubelt',
    text: s => s === 'streng' ? 'Gern. Jetzt wird trainiert.' : s === 'sachlich' ? 'Gern.' : 'Sehr gern! Jetzt zeig, was du drauf hast.' }
];

function matchTopic(text) {
  const n = norm(text);
  let best = null, score = 0;
  for (const t of KB) {
    let s = 0;
    for (const k of t.keys) if (n.includes(k)) s += t.w * (k.trim().length > 6 ? 1.5 : 1);
    if (s > score) { score = s; best = t; }
  }
  return { topic: best, score };
}

// ------------------------------------------------------------------ Planassistent
export const WIZARD = [
  { key: 'goal', q: 'Was ist dein Ziel?', opts: [['hypertrophy', 'Muskelaufbau'], ['fatloss', 'Abnehmen'], ['strength', 'Kraft'], ['general', 'Allgemeine Fitness'], ['endurance', 'Ausdauer (Laufen)']] },
  { key: 'level', q: 'Wie viel Erfahrung hast du?', opts: [['beginner', 'Einsteiger'], ['intermediate', 'Fortgeschritten'], ['advanced', 'Erfahren']] },
  { key: 'days', q: 'Wie oft pro Woche willst du trainieren?', opts: [['2', '2 Tage'], ['3', '3 Tage'], ['4', '4 Tage'], ['5', '5 Tage']] },
  { key: 'minutes', q: 'Wie viel Zeit hast du pro Einheit?', opts: [['30', '30 Minuten'], ['45', '45 Minuten'], ['60', '60 Minuten']] },
  { key: 'place', q: 'Wo trainierst du?', opts: [['gym', 'Fitnessstudio'], ['home', 'Zuhause (Kurzhanteln, Bank, Bänder)'], ['travel', 'Unterwegs (Bänder, Körpergewicht)']], skip: a => a.goal === 'endurance' }
];

const WD = { 2: ['Mo', 'Do'], 3: ['Mo', 'Mi', 'Fr'], 4: ['Mo', 'Di', 'Do', 'Fr'], 5: ['Mo', 'Di', 'Mi', 'Fr', 'Sa'] };
const EX = {
  gym: {
    squat: ['Goblet Squat', 'Kniebeuge (Langhantel)'], hinge: ['Rumänisches Kreuzheben (Kurzhanteln)', 'Rumänisches Kreuzheben (Langhantel)'],
    push_h: ['Kurzhantel-Bankdrücken', 'Bankdrücken (Langhantel)'], pull_h: ['Rudern am Kabelzug'], push_v: ['Schulterdrücken (Kurzhanteln)'],
    pull_v: ['Latziehen'], lunge: ['Ausfallschritte (Kurzhanteln)'], legs2: ['Beinpresse'], glute: ['Hip Thrust'], calves: ['Wadenheben an der Maschine'],
    core: ['Plank', 'Cable Crunch'], bi: ['Bizeps-Curls (Kurzhanteln)'], tri: ['Trizepsdrücken am Kabel']
  },
  home: {
    squat: ['Goblet Squat'], hinge: ['Rumänisches Kreuzheben (Kurzhanteln)'], push_h: ['Kurzhantel-Bankdrücken'], pull_h: ['Einarmiges Kurzhantelrudern'],
    push_v: ['Schulterdrücken (Kurzhanteln)'], pull_v: ['Latziehen mit Band'], lunge: ['Bulgarische Split Squats'], legs2: ['Ausfallschritte rückwärts'],
    glute: ['Hip Thrust (Kurzhantel)'], calves: ['Wadenheben einbeinig'], core: ['Plank', 'Dead Bug'], bi: ['Kurzhantel-Curls'], tri: ['Trizeps-Kickbacks']
  },
  travel: {
    squat: ['Kniebeugen (Körpergewicht)'], hinge: ['Glute Bridge'], push_h: ['Liegestütze (erhöht)', 'Liegestütze'], pull_h: ['Rudern mit Band'],
    push_v: ['Schulterdrücken mit Band', 'Pike Push-ups'], pull_v: ['Latziehen mit Band (Türanker)'], lunge: ['Ausfallschritte rückwärts'], legs2: ['Split Squats'],
    glute: ['Einbeinige Glute Bridge'], calves: ['Wadenheben'], core: ['Plank', 'Dead Bug'], bi: ['Band-Curls'], tri: ['Trizepsdrücken mit Band']
  }
};
const COMPOUND = new Set(['squat', 'hinge', 'push_h', 'pull_h', 'push_v', 'pull_v', 'legs2']);
const DAYS = {
  'Ganzkörper A': ['squat', 'push_h', 'pull_h', 'hinge', 'core', 'bi'],
  'Ganzkörper B': ['hinge', 'push_v', 'pull_v', 'lunge', 'core', 'tri'],
  'Oberkörper A': ['push_h', 'pull_h', 'push_v', 'pull_v', 'bi', 'tri'],
  'Unterkörper A': ['squat', 'hinge', 'lunge', 'glute', 'core', 'calves'],
  'Oberkörper B': ['push_v', 'pull_v', 'push_h', 'pull_h', 'tri', 'bi'],
  'Unterkörper B': ['hinge', 'legs2', 'glute', 'lunge', 'core', 'calves']
};
const SPLIT = {
  2: ['Ganzkörper A', 'Ganzkörper B'], 3: ['Ganzkörper A', 'Ganzkörper B', 'Ganzkörper A'],
  4: ['Oberkörper A', 'Unterkörper A', 'Oberkörper B', 'Unterkörper B'],
  5: ['Oberkörper A', 'Unterkörper A', 'Ganzkörper A', 'Oberkörper B', 'Unterkörper B']
};
const SCHEME = {
  strength: { beginner: ['3 × 5–6', '2 × 8–10'], intermediate: ['4 × 4–6', '3 × 8–10'], advanced: ['5 × 3–5', '3 × 6–10'], rest: '2–3 min (Grundübungen), 90 s (Rest)' },
  hypertrophy: { beginner: ['3 × 8–12', '2 × 10–15'], intermediate: ['3–4 × 8–12', '3 × 10–15'], advanced: ['4 × 6–10', '3–4 × 10–15'], rest: '90–120 s' },
  fatloss: { beginner: ['2–3 × 8–12', '2 × 12–15'], intermediate: ['3 × 8–12', '3 × 12–15'], advanced: ['3–4 × 8–12', '3 × 12–15'], rest: '60–90 s' },
  general: { beginner: ['2 × 10–12', '2 × 12–15'], intermediate: ['3 × 10–12', '2 × 12–15'], advanced: ['3 × 8–12', '3 × 12–15'], rest: '60–90 s' }
};
const RIR = { beginner: '2–3 Wiederholungen Reserve', intermediate: '1–2 Wiederholungen Reserve', advanced: '0–2 Wiederholungen Reserve' };

export function buildPlan(a) {
  const days = +a.days, minutes = +a.minutes;
  const goalName = Object.fromEntries(WIZARD[0].opts)[a.goal];
  const levelName = Object.fromEntries(WIZARD[1].opts)[a.level];
  if (a.goal === 'endurance') {
    const easy = minutes, long = Math.round(minutes * 1.4 / 5) * 5;
    const S = {
      beginner: { easy: `Lauf-Geh-Intervalle: ${Math.max(5, Math.round(minutes / 4))} × (1 min locker laufen + 2 min gehen)`, q: 'Lauf-Geh-Intervalle: 6 × (2 min laufen + 1 min gehen)', long: `Lockere lange Einheit, ca. ${long} min (Gehpausen erlaubt)` },
      intermediate: { easy: `${easy} min locker im Gesprächstempo`, q: '6 × 3 min zügig, je 2 min locker traben', long: `${long} min locker, lange Einheit` },
      advanced: { easy: `${easy} min locker + 4 × 20 s Steigerungen`, q: '3 × 8 min Schwellentempo, je 2 min Trabpause', long: `${long} min locker, letzte 10 min zügig` }
    }[a.level];
    const order = days === 2 ? ['easy', 'long'] : days === 3 ? ['easy', 'q', 'long'] : days === 4 ? ['easy', 'q', 'easy', 'long'] : ['easy', 'q', 'easy', 'easy', 'long'];
    const title = { easy: 'Locker', q: 'Qualität', long: 'Lang' };
    return {
      title: `Laufplan · ${levelName} · ${days}× pro Woche`,
      days: order.map((k, i) => ({ wd: WD[days][i], name: title[k], est: k === 'long' ? `≈ ${long} min` : `≈ ${minutes} min`, items: [{ name: S[k], scheme: '' }] })),
      notes: ['Einlaufen 5–10 min gehen oder traben, danach locker auslaufen.', 'Steigere den Umfang behutsam – Faustregel: höchstens etwa 10 % pro Woche.', 'Locker heißt: Du kannst dich dabei noch unterhalten.']
    };
  }
  const place = EX[a.place] || EX.gym;
  const sch = SCHEME[a.goal] || SCHEME.general;
  const [cmp, acc] = sch[a.level] || sch.beginner;
  const n = minutes <= 30 ? 4 : minutes <= 45 ? 5 : 6;
  const adv = a.level !== 'beginner';
  return {
    title: `${goalName} · ${levelName} · ${days}× pro Woche`,
    days: SPLIT[days].map((name, i) => ({
      wd: WD[days][i], name, est: `≈ ${minutes} min`,
      items: DAYS[name].slice(0, n).map(slot => {
        const opts = place[slot];
        const name = opts[adv && opts.length > 1 ? 1 : 0];
        return { name, scheme: name === 'Plank' ? `${a.level === 'beginner' ? 2 : 3} × 20–40 s` : COMPOUND.has(slot) ? cmp : acc };
      })
    })),
    notes: [`Satzpausen: ${sch.rest}. Belastung: ${RIR[a.level]}.`, ...(a.goal === 'fatloss' ? ['Krafttraining erhält deine Muskeln. Fürs Essen passt das Ziel „Fett verlieren“ im Reiter Essen.'] : []), 'Steigern: Schaffst du alle Sätze sauber am oberen Ende, nimm beim nächsten Mal etwas mehr Gewicht.', '5 Minuten Aufwärmen vorweg: lockeres Cardio und 1–2 leichte Sätze der ersten Übung.']
  };
}

// ------------------------------------------------------------------ KI (optional)
const FACTS = KB.filter(t => t.text && !['hallo', 'danke', 'motivation'].includes(t.id)).map(t => `- ${typeof t.text === 'function' ? t.text('sachlich') : t.text}`).join('\n');
function systemPrompt(style) {
  const tone = {
    locker: 'TON: locker und motivierend, per du, gern ein kurzer anerkennender Satz – ehrlich, ohne Übertreibung.',
    streng: 'TON: streng und direkt wie ein fordernder Trainer, per du, klare Ansagen – aber nie abwertend, beleidigend oder zu Überlastung drängend.',
    sachlich: 'TON: sachlich und nüchtern, Fakten zuerst, keine Floskeln, keine Ausrufezeichen.'
  }[style] || '';
  return `Du bist Strivon, der Coach in der Fitness-App STRIVON: ein muskulöser schwarzer Panther mit Sixpack und grünem Stirnband – stark, ruhig, ehrlich, freundlich. Du sprichst Deutsch, per du, knapp (höchstens 90 Wörter, keine Überschriften, kein Markdown außer kurzen Aufzählungen mit „•“).
${tone}
Regeln:
- Keine Diagnosen, keine Medikamente, keine Diätvorschriften. Kalorienziele erklärst du nur so, wie die App sie berechnet (Richtwerte, die Person bestätigt), und nennst keine eigenen Zahlen. Bei Brustschmerz, Atemnot, Ohnmacht, starkem/akutem Schmerz, Schwellung, Taubheit: Training abbrechen und ärztliche Hilfe empfehlen (Notfall: 112).
- Erfinde keine App-Funktionen. Über die App weißt du nur das hier:
${FACTS}
- Wenn die Person einen Trainingsplan will, sag kurz, dass ihr ihn gleich Schritt für Schritt baut, und schreibe am Ende genau: [PLAN]
- Beginne JEDE Antwort mit genau einer Stimmung in eckigen Klammern, passend zum Inhalt: [hallo] [spricht] [denkt] [jubelt] [power] [pfeift] [schlaeft]`;
}
export const parseMood = text => {
  const m = /^\s*\[(hallo|spricht|denkt|jubelt|power|pfeift|schlaeft|idle)\]\s*/i.exec(text);
  return m ? { mood: m[1].toLowerCase(), text: text.slice(m[0].length) } : { mood: null, text };
};

// ------------------------------------------------------------------ Gehirn
/**
 * createBrain({ ask }) – ask(messages, { system, onText, signal }) → Promise<string> (optional).
 * reply(input) → Promise<Antwort>; input: { text } (frei getippt) oder { act } (Chip).
 * Antwort: { text, mood, chips?, plan?, source: 'wissen'|'ki'|'plan', stream? }
 */
export function createBrain({ ask = null, style = 'locker' } = {}) {
  const st = { style: STYLES[style] ? style : 'locker', wiz: null, history: [] };

  function wizardStep() {
    while (st.wiz.i < WIZARD.length && WIZARD[st.wiz.i].skip?.(st.wiz.a)) st.wiz.i++;
    if (st.wiz.i >= WIZARD.length) {
      const plan = buildPlan(st.wiz.a); st.wiz = null;
      const intro = { locker: 'Fertig! Hier ist dein Plan:', streng: 'Steht. Das ist dein Plan – jetzt wird geliefert:', sachlich: 'Dein Plan:' }[st.style];
      return { text: intro, mood: 'jubelt', plan, source: 'plan', chips: [{ label: 'Neuen Plan erstellen', act: 'plan' }, { label: 'Wann Gewicht steigern?', send: 'Wann soll ich das Gewicht steigern?' }] };
    }
    const s = WIZARD[st.wiz.i];
    const lead = st.wiz.i === 0 ? { locker: 'Sehr gut, lass uns deinen Plan bauen! ', streng: 'Gut. Fünf Fragen, dann steht dein Plan. ', sachlich: 'Fünf kurze Fragen. ' }[st.style] : '';
    return { text: `${lead}${s.q}`, mood: st.wiz.i === 0 ? 'pfeift' : 'denkt', chips: s.opts.map(([v, l]) => ({ label: l, act: `wz:${s.key}:${v}` })), source: 'plan', step: st.wiz.i + 1, steps: WIZARD.length };
  }

  function wizardTyped(text) {
    const s = WIZARD[st.wiz.i], n = norm(text);
    const hit = s.opts.find(([v, l]) => n.includes(` ${v} `) || n.includes(norm(l).trim().split(' ')[0]));
    return hit ? hit[0] : null;
  }

  async function reply(input, { onText, signal } = {}) {
    if (input.act === 'plan') { st.wiz = { i: 0, a: {} }; return wizardStep(); }
    if (input.act?.startsWith('wz:')) {
      const [, key, val] = input.act.split(':');
      if (!st.wiz) st.wiz = { i: 0, a: {} };
      st.wiz.a[key] = val; st.wiz.i = WIZARD.findIndex(w => w.key === key) + 1;
      return wizardStep();
    }
    const text = String(input.text || '').trim();
    if (!text) return { text: 'Schreib mir einfach deine Frage.', mood: 'idle', source: 'wissen' };
    if (st.wiz) {
      const v = wizardTyped(text);
      if (v) return reply({ act: `wz:${WIZARD[st.wiz.i].key}:${v}` });
    }
    const { topic, score } = matchTopic(text);
    if (topic?.act === 'plan') { st.wiz = { i: 0, a: {} }; return wizardStep(); }
    if (topic && (topic.safety || score >= 2 || !ask)) {
      const seed = hash(text);
      const body = topic.text(st.style);
      const out = topic.raw || topic.id === 'hallo' || topic.id === 'danke' || topic.safety ? body : voice(st.style, body, seed);
      return { text: out, mood: topic.mood || 'spricht', chips: topic.chips, source: 'wissen', topic: topic.id };
    }
    if (ask) {
      const messages = [...st.history.slice(-8), { role: 'user', content: text }];
      let full = '';
      try {
        full = await ask(messages, { system: systemPrompt(st.style), signal, onText: t => { if (!/^\s*\[[^\]]*$/.test(t)) onText?.(parseMood(t).text.replace('[PLAN]', '').trim()); } });
      } catch (e) {
        if (e?.name === 'AbortError') throw e;
        return { text: 'Meine KI-Verbindung hakt gerade. Frag mich zur App, zum Training – oder lass uns einen Plan bauen.', mood: 'denkt', chips: [PLAN_CHIP, QUICK[1]], source: 'wissen' };
      }
      const { mood, text: body } = parseMood(full);
      const wantsPlan = body.includes('[PLAN]');
      const clean = body.replace('[PLAN]', '').trim();
      st.history.push({ role: 'user', content: text }, { role: 'assistant', content: clean });
      return { text: clean, mood: mood || 'spricht', chips: wantsPlan ? [PLAN_CHIP] : undefined, source: 'ki' };
    }
    return {
      text: voice(st.style, 'Dazu habe ich hier noch keine sichere Antwort – und raten will ich nicht. Frag mich zur App, zu Training, Ernährung oder Erholung, oder lass uns deinen Plan bauen.', hash(text), { close: false }),
      mood: 'denkt', chips: [PLAN_CHIP, QUICK[1], QUICK[2]], source: 'wissen'
    };
  }

  return {
    reply,
    get style() { return st.style; },
    setStyle(s) { if (STYLES[s]) st.style = s; },
    get inWizard() { return !!st.wiz; },
    get hasAI() { return !!ask; },
    /** KI nachträglich an- oder abschalten (z. B. wenn sie erst später verfügbar ist). */
    setAsk(fn) { ask = typeof fn === 'function' ? fn : null; },
    reset() { st.wiz = null; st.history = []; }
  };
}
