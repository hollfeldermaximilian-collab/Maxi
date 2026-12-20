// Sprach-/Texteingabe für Sätze (Kap. 10): „Satz 3, 32,5 Kilo, 10 Wiederholungen“.
// Normalisiert Komma/Punkt, Einheiten, Zahlwörter; meldet Mehrdeutigkeit statt zu raten.

const WORDS = {
  null: 0, eins: 1, ein: 1, eine: 1, einen: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, fuenf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10,
  elf: 11, zwölf: 12, zwoelf: 12, dreizehn: 13, vierzehn: 14, fünfzehn: 15, fuenfzehn: 15, sechzehn: 16, siebzehn: 17, achtzehn: 18,
  neunzehn: 19, zwanzig: 20, dreißig: 30, dreissig: 30, vierzig: 40, fünfzig: 50, fuenfzig: 50, sechzig: 60, siebzig: 70, achtzig: 80, neunzig: 90, hundert: 100,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20
};

function wordsToNumbers(text) {
  // „zweiunddreißig“ → 32, „zweiunddreißig komma fünf“ → 32.5, "halb" Zusätze
  let t = text.toLowerCase();
  t = t.replace(/([a-zäöüß]+)und([a-zäöüß]+ig)/g, (m, a, b) => (WORDS[a] != null && WORDS[b] != null) ? String(WORDS[a] + WORDS[b]) : m);
  t = t.replace(/\b([a-zäöüß]+)\b/g, (m, w) => (WORDS[w] != null ? String(WORDS[w]) : m));
  t = t.replace(/(\d+)\s*(?:komma|point|punkt)\s*(\d+)/g, '$1.$2');
  t = t.replace(/(\d+),(\d+)/g, '$1.$2');
  t = t.replace(/(\d+)\s*einhalb/g, (m, a) => String(Number(a) + 0.5));
  return t;
}

/**
 * @returns {{ok:boolean, set?:number, weight?:number, unit?:'kg'|'lb', reps?:number, sec?:number, rir?:number, ambiguous?:string[], text:string}}
 */
export function parseSetCommand(input) {
  const raw = String(input || '').trim();
  const t = wordsToNumbers(raw);
  const out = { ok: false, text: raw, ambiguous: [] };
  const num = '(\\d+(?:\\.\\d+)?)';
  let m;
  if ((m = t.match(new RegExp(`(?:satz|set)\\s*(?:nr\\.?|nummer)?\\s*${num}`)))) out.set = Number(m[1]);
  if ((m = t.match(new RegExp(`${num}\\s*(kg|kilo(?:gramm)?s?|lbs?|pfund|pounds?)\\b`)))) {
    out.weight = Number(m[1]); out.unit = /lb|pfund|pound/.test(m[2]) ? 'lb' : 'kg';
  }
  if ((m = t.match(new RegExp(`${num}\\s*(?:x\\s*)?(?:wdh\\.?|wiederholung(?:en)?|reps?|mal|wh)\\b`)))) out.reps = Number(m[1]);
  if (out.reps == null && (m = t.match(new RegExp(`${num}\\s*(?:kg|lbs?)?\\s*[x×*]\\s*${num}`)))) {
    if (out.weight == null) { out.weight = Number(m[1]); out.unit = /lb/.test(t) ? 'lb' : 'kg'; }
    out.reps = Number(m[2]);
  }
  if ((m = t.match(new RegExp(`${num}\\s*(?:sek(?:unden)?|sec(?:onds)?|s)\\b`)))) out.sec = Number(m[1]);
  if ((m = t.match(new RegExp(`${num}\\s*(?:min(?:uten)?)\\b`)))) out.sec = (out.sec || 0) + Number(m[1]) * 60;
  if ((m = t.match(new RegExp(`rir\\s*${num}|${num}\\s*(?:im tank|reserve)`)))) out.rir = Number(m[1] ?? m[2]);
  // Freie Zahlen, die keiner Rolle zugeordnet sind → Mehrdeutigkeit melden
  const used = [out.set, out.weight, out.reps, out.rir].filter(x => x != null).map(String);
  const free = (t.match(/\d+(?:\.\d+)?/g) || []).filter(n => !used.includes(n) && !(out.sec != null && (Number(n) === out.sec || Number(n) * 60 === out.sec)));
  if (free.length) {
    if (out.weight == null && out.reps == null && free.length === 2) { out.weight = Number(free[0]); out.unit = 'kg'; out.reps = Number(free[1]); out.ambiguous.push('Zuordnung Gewicht/Wiederholungen angenommen – bitte prüfen.'); }
    else if (out.reps == null && free.length === 1 && out.weight != null) { out.reps = Number(free[0]); out.ambiguous.push('Wiederholungen angenommen – bitte prüfen.'); }
    else out.ambiguous.push(`Nicht zugeordnet: ${free.join(', ')}`);
  }
  if (out.weight != null && (out.weight < 0 || out.weight > 1000)) { out.ambiguous.push('Gewicht unplausibel.'); out.weight = null; }
  if (out.reps != null && (out.reps < 0 || out.reps > 500 || !Number.isInteger(out.reps))) { out.ambiguous.push('Wiederholungen unplausibel.'); out.reps = null; }
  out.ok = out.reps != null || out.weight != null || out.sec != null;
  return out;
}
