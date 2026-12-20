// STRIVON Coach – was Strivon weiß und wie er antwortet.
// 1) Eingebautes App-Wissen (nur Fakten, die die STRIVON-App wirklich hat) – funktioniert ohne KI und offline.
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
  { id: 'hallo', keys: [' hallo ', ' hi ', ' hey ', ' servus ', ' moin ', ' guten tag ', ' guten morgen ', ' na '], w: 1, mood: 'hallo',
    text: s => s === 'sachlich' ? 'Hallo. Ich bin Strivon, dein Coach in STRIVON. Frag mich zur App oder lass uns einen Trainingsplan bauen.'
      : s === 'streng' ? 'Da bist du ja. Ich bin Strivon, dein Coach. Wir machen dich stärker – fangen wir an.'
        : 'Hey! Ich bin Strivon, dein Coach. Frag mich alles zur App – oder lass uns gleich deinen Trainingsplan bauen.',
    chips: [PLAN_CHIP, QUICK[1], QUICK[2]] },
  { id: 'wer', keys: ['wer bist', 'was bist', 'wie heisst', 'dein name', 'panther', 'warum ein', 'bist du ein'], w: 2, mood: 'power',
    text: () => 'Ich bin Strivon – ein schwarzer Panther und dein Coach in STRIVON. Panther sind lautlos, schnell und unglaublich stark; genau so trainieren wir: ruhig, konsequent, ohne Show. Die Kerbe im Ohr? Vom letzten Kreuzheben. Ich erkläre dir die App, baue mit dir Pläne und feuere dich an. Diagnosen stelle ich keine.' },
  { id: 'kann', keys: ['was kannst', 'wobei hilfst', 'was machst du', 'hilfe', 'wie hilfst'], w: 2, mood: 'hallo',
    text: () => 'Ich erkläre dir jede Ecke der App, baue mit dir einen Trainingsplan, sage dir, wann du das Gewicht steigerst, und habe Tipps für Anfänger, müde Tage und Ruhetage. In der App kann ich außerdem deinen Plan anpassen – immer mit Vorschau, du bestätigst.',
    chips: [PLAN_CHIP, QUICK[1], QUICK[2]] },
  { id: 'app', keys: ['wie funktioniert', 'app', 'aufgebaut', 'navigation', 'menue', 'wo finde', 'bereiche', 'tabs', 'ueberblick', 'erklaer'], w: 1, mood: 'spricht',
    text: () => 'Unten hast du die Leiste: Heute (dein Tag mit Training und Zielen), Training (Plan, Verlauf, Übungen), das Plus in der Mitte (Schnellmenü), Ernährung, Community und Profil. Übers Plus erreichst du am schnellsten: Training starten, Mahlzeit erfassen, Coach fragen, Kalender und Übungsbibliothek. Ausdauer, Gesundheit und Kalender haben eigene Bereiche.',
    chips: [QUICK[3], QUICK[4], { label: 'Was kostet STRIVON?', send: 'Was kostet STRIVON?' }] },
  { id: 'start', keys: ['training starten', 'starte ich', 'einheit starten', 'session', 'saetze', 'satz eintragen', 'pausentimer', 'pause timer', 'protokoll'], w: 3, mood: 'pfeift',
    text: () => 'Tipp unten auf das Plus → „Training starten“. Du nimmst deinen Plan, eine freie Session oder eine Vorlage. Sätze trägst du in Sekunden ein, der Pausentimer läuft mit, und ist ein Gerät besetzt, gibt’s Ersatzübungen. Danach siehst du PRs und das Replay deiner Einheit.' },
  { id: 'plan', keys: ['trainingsplan', 'plan erstellen', 'erstell', 'neuen plan', 'plan bauen', 'mach mir einen plan', 'plan machen', 'trainingsplan'], w: 4, act: 'plan' },
  { id: 'planinfo', keys: ['warum ist mein plan', 'wie entsteht', 'plan aufgebaut', 'plan anpassen', 'plan aendern'], w: 3, mood: 'denkt',
    text: () => 'Deinen Plan baut STRIVON aus Ziel, Erfahrung, Tagen pro Woche, Minuten pro Einheit, Ort und Ausrüstung – plus Schwerpunkte und Übungen, die du meiden willst. Anpassen geht im Coach-Chat der App: Tag kürzen, Übung tauschen, Training verschieben. Ich schlage vor, die App zeigt eine Vorschau, du bestätigst.',
    chips: [PLAN_CHIP] },
  { id: 'uebungen', keys: ['uebung', 'technik', '3d', 'anleitung', 'ausfuehrung', 'bibliothek', 'wie mache ich', 'richtig aus'], w: 2, mood: 'spricht',
    text: () => 'In der Übungsbibliothek (Plus → Übungsbibliothek) hat jede Übung ein drehbares 3D-Modell mit Phasen, Tempo und Technik-Pins – dazu eine Textanleitung für jede Variante. Die Anleitungen sind redaktionelle Entwürfe und als solche gekennzeichnet.' },
  { id: 'essen', keys: ['essen', 'ernaehrung', 'kalorien', 'mahlzeit', 'barcode', 'makro', 'protein', 'rezept', 'einkauf', 'lebensmittel', 'naehrwert'], w: 2, mood: 'spricht',
    text: () => 'Unter Ernährung (oder Plus → „Mahlzeit erfassen“) trägst du Essen per Suche, Barcode, Foto vom Etikett oder vom Teller oder einfach als Text ein. Du siehst Kalorien- und Makro-Ringe, legst Ziele für Kalorien, Makros und Wasser fest, hast Rezepte und eine Einkaufsliste – und kannst alle Zahlen jederzeit ausblenden. Die Foto-Erkennung nutzt die KI und liefert Schätzungen.' },
  { id: 'abnehmen', keys: ['abnehmen', 'diaet', 'gewicht verlieren', 'fett verlieren', 'kilo weg', 'abnehm', 'kalorienziel', 'wie viele kalorien', 'kaloriendefizit', 'defizit'], w: 4, mood: 'denkt',
    text: () => 'Dafür gibt es unter Ernährung deine Ziele: „Fett verlieren“, „Gewicht halten“, „Muskeln aufbauen“ oder „Leistung“. STRIVON berechnet einen Richtwert aus Grundumsatz und Aktivität – bei „Fett verlieren“ rund 15 % darunter, getrennt für Trainings- und Ruhetage und nie unter deinem Grundumsatz. Du bestätigst, bevor etwas gespeichert wird. Dazu passt Krafttraining, damit deine Muskeln bleiben. Diätvorschriften oder medizinische Ratschläge gebe ich nicht, und unter 18 schlägt STRIVON keine Kalorienziele vor.',
    chips: [PLAN_CHIP, { label: 'Essen erfassen', send: 'Wie erfasse ich mein Essen?' }] },
  { id: 'ausdauer', keys: ['laufen', 'joggen', 'rennen', 'rad', 'schwimm', 'gpx', 'tcx', 'marathon', 'halbmarathon', '10 km', '5 km', 'wettkampf', 'ausdauer'], w: 2, mood: 'pfeift',
    text: () => 'Läufe, Rad und Schwimmen erfasst du unter Ausdauer – oder du importierst GPX/TCX-Dateien. Für Wettkämpfe gibt es Pläne mit Taper vor dem großen Tag. Ich kann dir auch einen Einsteiger-Laufplan bauen.',
    chips: [PLAN_CHIP] },
  { id: 'erholung', keys: ['schlaf', 'hrv', 'ruhepuls', 'erholung', 'recovery', 'gesundheit', 'bereitschaft'], w: 2, mood: 'schlaeft',
    text: () => 'Unter Gesundheit trägst du Schlaf, Ruhepuls und HRV ein – immer mit Quelle. Einen Bereitschaftswert zeigt die App erst, wenn genug Daten für deine persönliche Baseline da sind. Vorher wäre er geraten.' },
  { id: 'ruhetag', keys: ['ruhetag', 'pause machen', 'frei', 'regeneration', 'jeden tag trainieren', 'taeglich trainieren'], w: 2, mood: 'schlaeft',
    text: s => s === 'streng' ? 'Ruhetage sind Pflicht, kein Luxus. Muskeln wachsen in der Erholung, nicht im Gym. Schlaf gut, beweg dich locker – morgen wird wieder geliefert.'
      : 'Ruhetage gehören zum Plan: Stärker wirst du in der Erholung. Schlaf gut, iss genug, beweg dich locker – Spazieren oder Mobility ist super.' },
  { id: 'community', keys: ['community', 'freunde', 'challenge', 'teilen', 'geteilt'], w: 2, mood: 'jubelt',
    text: () => 'In der Community findest du Freunde, geteilte Pläne und Challenges. Jede Freigabe machst du bewusst – und du kannst sie jederzeit zurücknehmen.' },
  { id: 'kosten', keys: ['kostet', 'kosten', 'preis', 'kostenlos', 'gratis', 'abo', 'premium', 'bezahlen'], w: 3, mood: 'jubelt',
    text: () => 'Nichts. Alle Funktionen sind kostenlos – keine Premium-Stufe, kein Abo, keine Begrenzung von Trainings oder Lebensmitteln. Externe Geräte oder Dienste können eigene Kosten haben.' },
  { id: 'daten', keys: ['daten', 'datenschutz', 'privat', 'speicher', 'gespeichert', 'sicher', 'loeschen', 'export'], w: 2, mood: 'idle',
    text: () => 'Ohne Konto bleiben deine Daten im Speicher deines Browsers auf diesem Gerät. Mit kostenlosem Konto liegen sie verschlüsselt auf dem STRIVON-Server, damit sie auf all deinen Geräten gleich sind – weitergegeben oder ausgewertet wird nichts. Export und vollständige Löschung gehen jederzeit im Profil.' },
  { id: 'ki', keys: [' ki ', 'kuenstliche', 'claude', 'anthropic', ' ai '], w: 2, mood: 'denkt',
    text: () => 'Nur wenn du eine KI-Funktion nutzt (Coach-Chat, Essensfoto, Nährwerttabelle), gehen dein Text bzw. Foto an Anthropic (Claude) zur Verarbeitung. STRIVON speichert keine Fotos und keine Inhalte deiner KI-Anfragen – gezählt wird nur, wie oft du sie nutzt. Die KI gibt Schätzungen und Tipps, keine Diagnosen.' },
  { id: 'konto', keys: ['konto', 'anmelden', 'login', 'einloggen', 'registrier', 'account'], w: 2, mood: 'idle',
    text: () => 'Ein Konto ist freiwillig. Anmelden geht – je nachdem, was eingerichtet ist – mit Google, Apple oder einem Code per E-Mail. Dann sind deine Daten auf allen Geräten gleich.' },
  { id: 'install', keys: ['installieren', 'handy', 'iphone', 'android', 'home bildschirm', 'homescreen', 'app store', 'herunterladen', 'download'], w: 2, mood: 'spricht',
    text: () => 'STRIVON ist eine Web-App – ohne App Store. iPhone: Seite in Safari öffnen → Teilen → „Zum Home-Bildschirm“. Android: in Chrome Menü ⋮ → „App installieren“. Danach startet sie im Vollbild und nach dem ersten Öffnen auch offline.' },
  { id: 'health', keys: ['apple health', 'health', 'garmin', 'strava', 'uhr', 'watch', 'wearable', 'fitbit'], w: 3, mood: 'denkt',
    text: () => 'Direkt anbinden lassen sich Apple Health, Garmin und Strava noch nicht – dafür braucht es eine native App oder eine Freigabe des Anbieters. Du kannst GPX/TCX-Dateien importieren und Werte selbst eintragen; mit Konto gibt es zusätzlich einen Import per iOS-Kurzbefehl. Den ehrlichen Stand jeder Anbindung zeigt das Integrations-Center.' },
  { id: 'kalender', keys: ['kalender', 'verschieb', 'morgen trainieren', 'anderen tag', 'wochenplan', 'termin', 'uhrzeit'], w: 2, mood: 'spricht',
    text: () => 'Im Kalender planst du deine Woche und verschiebst Einheiten. Im Coach-Chat der App reicht auch ein Satz wie „Verschiebe mein Training auf morgen“ oder „Ich trainiere Mo, Mi, Fr um 18 Uhr“ – ich schlage es vor, die App zeigt eine Vorschau, du bestätigst.' },
  { id: 'stil', keys: ['coach stil', 'stil', 'strenger', 'lockerer', 'sachlicher', 'ton'], w: 2, mood: 'power',
    text: () => 'Du kannst meinen Ton wählen: Locker, Streng oder Sachlich. Das ändert nur, wie ich rede – nie Zahlen, Fakten oder Sicherheitsregeln. Probier es oben aus.' },
  { id: 'anfaenger', keys: ['anfaenger', 'anfange', 'neu hier', 'neu im', 'einsteiger', 'erstes mal', 'noch nie', 'wie fange', 'start ich', 'beginner', 'neuling'], w: 3, mood: 'hallo',
    text: s => voice(s, 'Für den Start: 2–3 Ganzkörper-Einheiten pro Woche, je Übung 2–3 Sätze mit 8–12 Wiederholungen, und immer 2–3 Wiederholungen im Tank lassen. Technik vor Gewicht. Steigere erst, wenn alle Sätze sauber am oberen Ende sind. Und: Lieber 30 Minuten regelmäßig als 2 Stunden einmal.', 11, { close: false }),
    raw: true, chips: [PLAN_CHIP, { label: 'Übungen in 3D', send: 'Wie lerne ich die Technik der Übungen?' }] },
  { id: 'steigern', keys: ['gewicht steigern', 'steigern', 'progression', 'mehr gewicht', 'schwerer', 'wann erhoehe', 'stagnier', 'plateau'], w: 3, mood: 'power',
    text: () => 'Doppelte Progression: Bleib in deinem Wiederholungsbereich, z. B. 8–12. Schaffst du in allen Sätzen sauber 12 und hättest noch 1–2 Wiederholungen übrig, nimmst du beim nächsten Mal 2,5 kg mehr (Langhantel) bzw. die nächste Kurzhantel – und startest wieder bei 8.' },
  { id: 'muede', keys: ['muede', 'keine zeit', 'nur 20', 'nur 15', 'nur 30', 'wenig zeit', 'erschoepft', 'schlecht geschlafen'], w: 3, mood: 'denkt',
    text: s => s === 'streng' ? 'Wenig Zeit ist keine Ausrede: Grundübungen, je 2 Sätze, kurze Pausen – 20 Minuten reichen. Wirklich platt? Dann leicht trainieren oder bewusst Pause. Im Coach-Chat der App kürze ich dir den heutigen Tag – mit Vorschau.'
      : 'Wenig Zeit? Dann nur die Grundübungen mit je 2 Sätzen und kürzeren Pausen – 20 Minuten bringen mehr als null. Sehr müde? Lieber leicht oder Mobility – oder bewusst Pause. Im Coach-Chat der App kürze ich dir den heutigen Tag, mit Vorschau.' },
  { id: 'schmerz', keys: ['schmerz', 'verletz', 'weh ', 'tut weh', 'stechen', 'brustschmerz', 'atemnot', 'schwindel', 'knie', 'ruecken tut', 'zerrung', 'krank'], w: 5, mood: 'idle', safety: true,
    text: () => 'Bei Schmerzen: Training abbrechen. Bei Brustschmerz, Atemnot, Ohnmacht, starkem oder plötzlichem Schmerz, Schwellung oder Taubheit sofort ärztliche Hilfe holen – im Notfall 112. Ich stelle keine Diagnosen. Wenn alles abgeklärt ist, passen wir dein Training gemeinsam an.' },
  { id: 'kater', keys: ['muskelkater', 'kater'], w: 4, mood: 'denkt',
    text: () => 'Leichter Muskelkater ist normal, besonders am Anfang. Lockere Bewegung hilft; die betroffenen Muskeln trainierst du wieder, wenn der Kater weitgehend weg ist. Stechende oder sehr starke Schmerzen sind kein Muskelkater – dann abbrechen und abklären lassen.' },
  { id: 'motivation', keys: ['motivation', 'keine lust', 'motivier', 'faul', 'schaffe das nicht', 'aufgeben', 'durchhalten'], w: 3, mood: 'power',
    text: s => s === 'streng' ? 'Motivation kommt nach dem ersten Satz, nicht davor. Schuhe an, Plus antippen, „Training starten“. Zehn Minuten. Dann reden wir weiter.'
      : s === 'sachlich' ? 'Regelmäßigkeit schlägt Intensität. Plane feste Tage, halte Einheiten kurz genug, dass sie in deinen Alltag passen, und miss Fortschritt an Wiederholungen und Gewichten.'
        : 'Jeder Satz zählt! Heute nur 10 Minuten? Das ist mehr als null – und morgen bist du stolz drauf. Ich bin dabei.' },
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
  { key: 'goal', q: 'Was ist dein Ziel?', opts: [['hypertrophy', 'Muskelaufbau'], ['strength', 'Kraft'], ['general', 'Allgemeine Fitness'], ['endurance', 'Ausdauer (Laufen)']] },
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
    notes: [`Satzpausen: ${sch.rest}. Belastung: ${RIR[a.level]}.`, 'Steigern: Schaffst du alle Sätze sauber am oberen Ende, nimm beim nächsten Mal etwas mehr Gewicht.', '5 Minuten Aufwärmen vorweg: lockeres Cardio und 1–2 leichte Sätze der ersten Übung.']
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
