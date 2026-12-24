// Eigenen Trainingsplan übernehmen: Text (getippt, diktiert oder per KI aus einem Foto gelesen)
// → Tage, Übungen, Sätze, Wiederholungen, Gewicht, Pausen → Abgleich mit dem Übungskatalog.
// Reine Logik ohne DOM, damit sie in Node testbar ist. Die KI liest nur; gerechnet und
// zugeordnet wird hier im Code.
import { estimateDay, DEFAULT_SETS, IMPORT_WARMUP_MIN } from './plan.js';
import { WEEKDAYS_LONG } from './util.js';

export const IMPORT_VERSION = 'import-1.0';

/** Standard-Wochentage je Anzahl Trainingstage (0 = Montag), wie im Plan-Generator. */
export const DEFAULT_DAYS = { 1: [2], 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 4, 5], 6: [0, 1, 2, 3, 4, 5], 7: [0, 1, 2, 3, 4, 5, 6] };

// ------------------------------------------------------------------ Normalisierung
/** Kleinbuchstaben, ä/ö/ü → ae/oe/ue, ß → ss, Akzente weg, nur a–z/0–9/Leerzeichen. */
export function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

const ABBR = { lh: 'langhantel', kh: 'kurzhantel', kb: 'kettlebell', bb: 'barbell', db: 'dumbbell', ez: 'sz', bw: 'koerpergewicht' };
/** Normalisieren und Abkürzungen ausschreiben (gilt für Eingabe und Katalog gleichermaßen). */
export function expand(s) {
  return norm(s).split(' ').map(t => ABBR[t] || t).join(' ');
}

const IMPLEMENT_WORDS = [
  ['barbell', ['langhantel', 'barbell', 'langhantelstange']],
  ['dumbbell', ['kurzhantel', 'kurzhanteln', 'dumbbell', 'dumbbells']],
  ['ez_bar', ['sz', 'szstange']],
  ['kettlebell', ['kettlebell', 'kettlebells']],
  ['cable', ['kabel', 'cable', 'seilzug', 'kabelzug']],
  ['machine', ['maschine', 'machine', 'geraet']],
  ['smith', ['multipresse', 'smith']],
  ['band', ['band', 'widerstandsband', 'gummiband']],
  ['bodyweight', ['koerpergewicht', 'bodyweight', 'eigengewicht']]
];
function implementOf(expandedQuery) {
  const toks = new Set(expandedQuery.split(' '));
  for (const [impl, words] of IMPLEMENT_WORDS) if (words.some(w => toks.has(w))) return impl;
  return null;
}

// ------------------------------------------------------------------ Trigramm-Dice
function trigrams(s) {
  const p = `  ${s} `; const out = new Set();
  for (let i = 0; i < p.length - 2; i++) out.add(p.slice(i, i + 3));
  return out;
}
function dice(a, b) {
  if (!a.size || !b.size) return 0;
  let n = 0; for (const t of a) if (b.has(t)) n++;
  return 2 * n / (a.size + b.size);
}
/** Ähnlichkeit 0–1 zweier Texte (nach Normalisierung, mit und ohne Leerzeichen). */
const INDEX = new WeakMap();
function indexFor(catalog) {
  let idx = INDEX.get(catalog);
  if (idx) return idx;
  idx = catalog.map(v => ({
    v,
    keys: [...new Set([v.name, v.name_en, ...(v.synonyms || [])].filter(Boolean).map(expand))].map(k => ({ k, t: trigrams(k), t0: trigrams(k.replace(/ /g, '')) }))
  }));
  INDEX.set(catalog, idx);
  return idx;
}

/**
 * Übungsname → Katalogvariante. Liefert die beste Variante, bis zu 5 Alternativen und einen Status:
 * 'sure' (eindeutig), 'unsure' (bitte prüfen), 'none' (nichts Passendes).
 * aliases: gemerkte Zuordnungen { norm(name): variant_id } aus früheren Importen.
 */
export function matchExercise(name, catalog, { aliases = {}, limit = 5 } = {}) {
  const q = expand(name);
  if (!q) return { status: 'none', best: null, alts: [] };
  const alias = aliases[norm(name)];
  if (alias && catalog.some(v => v.id === alias)) {
    return { status: 'sure', best: { id: alias, score: 1, remembered: true }, alts: [] };
  }
  const qt = trigrams(q), qt0 = trigrams(q.replace(/ /g, ''));
  const impl = implementOf(q);
  const scored = [];
  for (const { v, keys } of indexFor(catalog)) {
    let s = 0;
    for (const k of keys) {
      const d = k.k === q ? 1 : Math.max(dice(qt, k.t), dice(qt0, k.t0));
      if (d > s) s = d;
    }
    if (impl) s += v.implement === impl ? 0.08 : -0.08;
    if (s > 0.2) scored.push({ id: v.id, score: Math.round(Math.min(1, s) * 1000) / 1000 });
  }
  scored.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const best = scored[0] || null;
  const second = scored[1]?.score ?? 0;
  let status = 'unsure';
  if (!best || best.score < 0.42) status = 'none';
  else if ((best.score >= 0.999 && second < 0.97) || (best.score >= 0.8 && best.score - second >= 0.12)) status = 'sure';
  return { status, best: status === 'none' ? null : best, alts: scored.slice(status === 'none' ? 0 : 1, limit + (status === 'none' ? 0 : 1)) };
}

// ------------------------------------------------------------------ Zahlwörter (für Diktat)
const NUMWORDS = {
  eins: 1, zwei: 2, drei: 3, vier: 4, fuenf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwoelf: 12,
  dreizehn: 13, vierzehn: 14, fuenfzehn: 15, sechzehn: 16, siebzehn: 17, achtzehn: 18, neunzehn: 19, zwanzig: 20,
  fuenfundzwanzig: 25, dreissig: 30, vierzig: 40, fuenfundvierzig: 45, fuenfzig: 50, sechzig: 60, siebzig: 70, achtzig: 80,
  neunzig: 90, hundert: 100, hundertzwanzig: 120, hundertachtzig: 180,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, sixty: 60, ninety: 90
};
/** Zahlwörter → Ziffern, „62 Komma 5“ → „62,5“, „halbe Minute“ → „30 s“. Nur für gesprochenen Text. */
export function spokenToDigits(text) {
  let s = String(text || '').replace(/\bhalbe?n?\s+minuten?\b/gi, '30 s').replace(/\beine(?:r)?\s+minute\b/gi, '1 min');
  s = s.replace(/[A-Za-zÄÖÜäöüß]+/g, w => { const n = NUMWORDS[norm(w)]; return n != null ? String(n) : w; });
  return s.replace(/(\d+)\s+komma\s+(\d+)/gi, '$1,$2');
}

// ------------------------------------------------------------------ Zeilen-Parser
const NUM = '(\\d+(?:[.,]\\d+)?)';
const SEC_U = '(?:s|sek|sekunden|sekunde|sec|secs|seconds|second)';
const MIN_U = '(?:min|mins|minute|minuten|minutes)';
const REST_WORD = '\\b(?:satz)?pausen?|\\brest|\\berholung';
const toNum = s => Number(String(s).replace(',', '.'));
const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));

function parseDurationToken(num, unit, num2) {
  if (/^\d+:\d{2}$/.test(num)) { const [m, s] = num.split(':').map(Number); return m * 60 + s; }
  const n = num2 != null ? (toNum(num) + toNum(num2)) / 2 : toNum(num);
  if (!Number.isFinite(n)) return null;
  if (unit && new RegExp(`^${MIN_U}$|^m$|^'$`, 'i').test(unit)) return n * 60;
  if (unit) return n;
  return n <= 5 ? n * 60 : n; // „Pause 2“ = 2 min, „Pause 90“ = 90 s
}

/** Pausenangabe herauslösen. Gibt [restSec|null, restText]. */
function takeRest(s) {
  const unit = `(${SEC_U}|${MIN_U}|m|')?`;
  const val = '(\\d+:\\d{2}|\\d+(?:[.,]\\d+)?)(?:\\s*[-–]\\s*(\\d+(?:[.,]\\d+)?))?';
  const fwd = new RegExp(`(?:${REST_WORD}|\\bp\\b)\\s*[:=]?\\s*${val}\\s*${unit}(?![a-z])`, 'i');
  const back = new RegExp(`${val}\\s*${unit}\\s*(?:${REST_WORD})`, 'i');
  let m = s.match(fwd);
  if (m) return [parseDurationToken(m[1], m[3], m[2]), s.replace(m[0], ' ')];
  m = s.match(back);
  if (m) return [parseDurationToken(m[1], m[3], m[2]), s.replace(m[0], ' ')];
  return [null, s];
}

/** Gewicht herauslösen (kg, Kilo, lbs). Gibt [kg|null, rest, 'lb'?]. */
function takeWeight(s) {
  const m = s.match(new RegExp(`@?\\s*${NUM}\\s*(kg|kilo|kilos|kilogramm|lbs?|pfund)(?![a-z])`, 'i'));
  if (m) {
    let kg = toNum(m[1]);
    const lb = /^lb/i.test(m[2]);
    if (lb) kg = kg * 0.45359237;
    return [Math.round(kg * 10) / 10, s.replace(m[0], ' '), lb ? 'lb' : 'kg'];
  }
  const at = s.match(new RegExp(`@\\s*${NUM}(?![\\d x×*])`, 'i'));
  if (at && toNum(at[1]) > 10) return [toNum(at[1]), s.replace(at[0], ' '), 'assumed'];
  if (at) return [null, s.replace(at[0], ' '), 'rpe']; // „@8“ = RPE 8, kein Gewicht
  return [null, s, null];
}

/** Aufwärmsätze herauslösen: „1 Aufwärmsatz“, „+ 2 Aufwärmsätze“, „1 Warm-up-Satz“, „1 warmup set“. Gibt [Anzahl|null, rest]. */
export function takeWarmup(s) {
  const m = String(s).match(/(?:\+\s*)?(?<![\d,.])(\d)\s*(?:x\s*)?(?:aufw(?:ä|ae|a)rm[-\s]?(?:s(?:ä|ae|a)tze?n?|satz|sets?)|warm[-\s]?up[-\s]?(?:s(?:ä|ae|a)tze?n?|satz|sets?)?|warmups?)(?![a-zäöü])\s*(?:\+|und|,|&)?/i);
  if (!m) return [null, s];
  return [clampInt(Number(m[1]), 1, 5), s.replace(m[0], ' ')];
}

const X = '(?:x|×|\\*|mal)';
const REPS = '(\\d+)(?:\\s*(?:[-–—]|bis|to)\\s*(\\d+))?';
const UNIT = `(${SEC_U}|${MIN_U}|wdh|wh|wiederholungen|reps|rep)?`;

/** Satz-Schema herauslösen. Gibt [{sets, reps:[lo,hi], unit, amrap?}|null, rest]. */
export function takeScheme(s) {
  let m;
  // 4x8, 3×10-12, 3x45s, 4 mal 8, 3 x 1 min, 3x max
  m = s.match(new RegExp(`(?<![\\d,.])(\\d{1,2})\\s*${X}\\s*(?:${REPS}|(max|amrap))\\s*${UNIT}(?![a-z])`, 'i'));
  if (m) return [schemeFrom(m[1], m[2], m[3], m[5], m[4]), s.replace(m[0], ' ')];
  // 4 Sätze à 8, 4 Sätze a 8-10 Wdh., 3 Sätze mit je 12, 3 sets of 10, 4 Sätze 8 Wiederholungen
  m = s.match(new RegExp(`(\\d{1,2})\\s*(?:arbeits[-\\s]?)?(?:saetze|sätze|satze|satz|sets?|serien|runden)\\s*(?:[,:]\\s*)?(?:à|a|á|zu|mit|of|je|x|×|von)?\\s*(?:je(?:weils)?\\s*)?(?:${REPS}|(max|amrap))\\s*${UNIT}(?![a-z])`, 'i'));
  if (m) return [schemeFrom(m[1], m[2], m[3], m[5], m[4]), s.replace(m[0], ' ')];
  // 8 Wdh x 4 / 10 reps x 3
  m = s.match(new RegExp(`(\\d{1,3})(?:\\s*[-–]\\s*(\\d{1,3}))?\\s*(wdh|wh|wiederholungen|reps)\\s*${X}\\s*(\\d{1,2})(?![\\d])`, 'i'));
  if (m) return [schemeFrom(m[4], m[1], m[2], 'reps', null), s.replace(m[0], ' ')];
  // 8/8/6 (Wiederholungen je Satz)
  m = s.match(/(?<![\d,.])(\d{1,2}(?:\s*\/\s*\d{1,2}){1,9})(?!\s*(?:kg|kilo|lb|[\d/]))/i);
  if (m) {
    const list = m[1].split('/').map(x => clampInt(Number(x), 1, 100));
    return [{ sets: list.length, reps: [Math.min(...list), Math.max(...list)], unit: 'reps', perSet: list }, s.replace(m[0], ' ')];
  }
  // 3 Sätze (ohne Wiederholungen)
  m = s.match(/(\d{1,2})\s*(?:arbeits[-\s]?)?(?:saetze|sätze|satze|sets|serien|runden)(?![a-z])/i);
  if (m) return [{ sets: clampInt(Number(m[1]), 1, 10), reps: null, unit: 'reps' }, s.replace(m[0], ' ')];
  // nur Zeit: „Plank 60 s“
  m = s.match(new RegExp(`(?<![\\d,.])(\\d{1,3})\\s*(${SEC_U}|${MIN_U})(?![a-z])`, 'i'));
  if (m) return [schemeFrom(null, m[1], null, m[2], null), s.replace(m[0], ' ')];
  return [null, s];
}

function schemeFrom(sets, lo, hi, unit, amrap) {
  const isSec = unit && new RegExp(`^(?:${SEC_U})$`, 'i').test(unit);
  const isMin = unit && new RegExp(`^(?:${MIN_U})$`, 'i').test(unit);
  const n = sets == null ? null : clampInt(Number(sets), 1, 10);
  if (amrap) return { sets: n, reps: [5, 20], unit: 'reps', amrap: true };
  let a = Number(lo), b = hi != null ? Number(hi) : a;
  if (isMin) { a *= 60; b *= 60; }
  const u = isSec || isMin ? 'sec' : 'reps';
  const max = u === 'sec' ? 900 : 100;
  a = clampInt(a, 1, max); b = clampInt(b, 1, max);
  return { sets: n, reps: [Math.min(a, b), Math.max(a, b)], unit: u, unitExplicit: !!(isSec || isMin) };
}

const FILLER = new Set(['mit', 'je', 'a', 'und', 'dann', 'danach', 'wdh', 'wh', 'wiederholungen', 'wiederholung', 'saetze', 'satz', 'sets', 'set', 'reps', 'rep', 'x', 'mal', 'zu', 'of', 'pro', 'seite', 'kg', 'kilo', 'als', 'naechstes', 'naechste', 'uebung', 'jeweils', 'rpe', 'rir', 'ca', 'etwa', 'arbeitssaetze', 'mit', 'bitte', 'machen', 'mache', 'ich']);
/** Übungsnamen aufräumen (Aufzählungszeichen, Füllwörter, RPE/RIR). */
export function cleanName(s) {
  let t = String(s)
    .replace(/^\s*(?:[-*•·–—>+]+\s*|\(?\d{1,2}[a-z]?[.):]\s+|\(?[a-z]\d?[.)]\s+|[a-z]\d:\s*)/i, '')
    .replace(/\b(?:rpe|rir)\s*\d+(?:[.,]5)?(?:\s*[-–]\s*\d+)?/gi, ' ')
    .replace(/\((?:\s*)\)/g, ' ')
    .replace(/[|;:,=@]+/g, ' ').replace(/\s+/g, ' ').trim();
  const toks = t.split(' ').filter(w => !FILLER.has(norm(w)) && !/^[\d.,/x×*-]+$/i.test(w));
  t = toks.join(' ').replace(/^[^\p{L}\d(]+|[^\p{L}\d)]+$/gu, '').trim();
  return t;
}

// ------------------------------------------------------------------ Überschriften (Tage)
const WD = [
  ['montag', 'mo', 'monday', 'mon'], ['dienstag', 'di', 'tuesday', 'tue', 'tues'], ['mittwoch', 'mi', 'wednesday', 'wed'],
  ['donnerstag', 'do', 'thursday', 'thu', 'thurs'], ['freitag', 'fr', 'friday', 'fri'], ['samstag', 'sa', 'saturday', 'sat'], ['sonntag', 'so', 'sunday', 'sun']
];
const SPLIT_WORDS = new Set(['push', 'pull', 'legs', 'leg', 'beine', 'bein', 'beintag', 'oberkoerper', 'unterkoerper', 'ganzkoerper', 'upper', 'lower', 'full', 'body', 'fullbody',
  'brust', 'ruecken', 'schultern', 'schulter', 'arme', 'arm', 'bizeps', 'trizeps', 'bauch', 'core', 'waden', 'po', 'gesaess', 'chest', 'back', 'shoulders', 'arms', 'biceps', 'triceps', 'abs', 'glutes',
  'und', 'plus', 'day', 'tag', 'a', 'b', 'c', 'd', '1', '2', '3', '4', 'kraft', 'training', 'einheit', 'workout', 'hypertrophie', 'schwer', 'leicht', 'heavy', 'light']);
const SKIP_RE = /^(?:aufwaermen|warm ?up|warmup|cool ?down|cooldown|abwaermen|dehnen|stretching|mobilisation|woche \d+|week \d+|notiz|notizen|hinweis|plan|trainingsplan|mein plan)\b/;

function weekdayIn(n) {
  const toks = n.split(' ');
  for (let i = 0; i < WD.length; i++) {
    if (toks.some(t => WD[i].slice(0, 1).concat(WD[i].slice(2)).includes(t))) return i; // lange Namen & Englisch
  }
  // Kurzformen nur ganz vorne („Mo: Push“, „Di – Beine“)
  const first = toks[0];
  for (let i = 0; i < WD.length; i++) if (WD[i][1] === first) return i;
  return null;
}

/** Ist die Zeile eine Tages-Überschrift? Gibt { title, weekday } oder null. */
export function headingOf(line) {
  const raw = String(line).trim();
  if (!raw) return null;
  const n = norm(raw);
  if (!n) return null;
  const [sch] = takeScheme(raw);
  if (sch) return null;
  const md = /^#{1,6}\s*/.test(raw);
  const dayTag = /^(?:tag|day|einheit|workout|training|session|trainingstag)\s*(?:\d+|[a-f])\b/.test(n);
  const wdLong = new RegExp(`^(?:${WD.map(w => [w[0], w[2]]).flat().join('|')})\\b`).test(n);
  const wdShort = /^(?:mo|di|mi|do|fr|sa|so)\b/.test(n) && /^\s*(?:mo|di|mi|do|fr|sa|so)\s*[.:\-–—)]/i.test(raw);
  const colon = /:\s*$/.test(raw) && n.split(' ').length <= 6;
  const splitOnly = n.split(' ').every(t => SPLIT_WORDS.has(t)) && n.split(' ').some(t => !['und', 'plus', 'a', 'b', 'c', 'd', '1', '2', '3', '4'].includes(t));
  if (!(md || dayTag || wdLong || wdShort || colon || splitOnly)) return null;
  const weekday = weekdayIn(n);
  let t = raw.replace(/^#{1,6}\s*/, '').replace(/:\s*$/, '').trim();
  const prefix = t.match(/^(?:tag|day|einheit|workout|training|session|trainingstag)\s*(?:\d+|[a-f])\b/i);
  if (prefix) t = t.slice(prefix[0].length);
  if (wdShort) t = t.replace(/^\s*(?:mo|di|mi|do|fr|sa|so)\b\.?/i, '');
  t = t.replace(new RegExp(`\\b(?:${WD.map(w => [w[0], w[2]]).flat().join('|')})\\b\\.?`, 'gi'), ' ')
    .replace(/\(\s*\)/g, ' ').replace(/^[\s:\-–—|(),.]+|[\s:\-–—|(),.]+$/g, '').replace(/\s+/g, ' ').trim();
  const title = t || (prefix ? prefix[0].replace(/\s+/g, ' ') : weekday != null ? WEEKDAYS_LONG[weekday] : raw);
  return { title: title.slice(0, 60), weekday };
}

// ------------------------------------------------------------------ Diktat / lange Zeilen aufteilen
const CONT = new Set(['kg', 'kilo', 'kilos', 'kilogramm', 'lb', 'lbs', 'pfund', 'mit', 'pause', 'satzpause', 'pausen', 'rest', 'sekunden', 'sek', 's', 'sec', 'min', 'minuten', 'minute', 'wdh', 'wh',
  'wiederholungen', 'saetze', 'satz', 'sets', 'x', 'mal', 'a', 'je', 'und', 'rpe', 'rir', 'pro', 'seite', 'reps', 'jeweils', 'zu', 'of', 'erholung', 'max', 'amrap', 'bis', 'to', 'komma']);
const BREAK = new Set(['dann', 'danach', 'anschliessend', 'naechste', 'naechstes', 'then']);

/** Eine Zeile mit mehreren Übungen (typisch beim Diktat) in einzelne Abschnitte teilen. */
export function splitChunks(line) {
  const toks = String(line).split(/\s+/).filter(Boolean);
  const chunks = []; let cur = []; let saw = false;
  const push = () => { if (cur.length) chunks.push(cur.join(' ')); cur = []; saw = false; };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]; const n = norm(t);
    const next = norm(toks[i + 1] || '');
    const headStart = (/^(?:tag|day|einheit)$/.test(n) && /^(?:\d+|[a-f])$/.test(next)) || WD.some(w => w[0] === n);
    if (headStart && cur.length) push();
    if (BREAK.has(n)) { push(); continue; }
    if (saw && /\p{L}/u.test(t) && !CONT.has(n) && !/^\d/.test(t)) push();
    cur.push(t);
    if (!saw) { const sc = takeScheme(cur.join(' '))[0]; if (sc && (sc.sets || sc.unitExplicit)) saw = true; }
  }
  push();
  return chunks;
}

/** Abschnitt, der mit einer Überschrift beginnt („Tag 1 Push Bankdrücken 4x8“), trennen. */
function splitHeadingPrefix(chunk) {
  const toks = chunk.split(/\s+/);
  const n0 = norm(toks[0] || ''), n1 = norm(toks[1] || '');
  let k = 0;
  if (/^(?:tag|day|einheit)$/.test(n0) && /^(?:\d+|[a-f])$/.test(n1)) k = 2;
  else if (WD.some(w => w[0] === n0 || w[2] === n0)) k = 1;
  else return null;
  while (k < toks.length && SPLIT_WORDS.has(norm(toks[k])) && !['tag', 'day'].includes(norm(toks[k]))) k++;
  const rest = toks.slice(k).join(' ');
  if (!takeScheme(rest)[0]) return null;
  return { head: toks.slice(0, k).join(' '), rest };
}

// ------------------------------------------------------------------ Hauptfunktion Text → Struktur
/**
 * Freitext → { days:[{ title, weekday, items:[Item] }], skipped:[string], warnings:[string] }
 * Item: { raw, name, sets, reps:[lo,hi]|null, unit, weight_kg, rest, notes:[], match }
 */
export function parsePlanText(text, catalog, { aliases = {}, spoken = false } = {}) {
  let src = String(text || '').replace(/\r/g, '');
  if (spoken) src = spokenToDigits(src);
  src = src.replace(/(\d)\s*(?:bis|to)\s*(\d)/gi, '$1-$2');
  const lines = [];
  for (const l of src.split(/\n|;|\s\|\s/)) {
    const t = l.trim(); if (!t) continue;
    const schemes = (t.match(new RegExp(`\\d\\s*${X}\\s*\\d|\\d+\\s*(?:saetze|sätze|sets)`, 'gi')) || []).length;
    if (schemes >= 2 || (spoken && t.split(/\s+/).length > 6)) {
      for (const c of splitChunks(t)) {
        const hp = splitHeadingPrefix(c);
        if (hp) { lines.push(hp.head); lines.push(hp.rest); } else lines.push(c);
      }
    } else lines.push(t);
  }
  const days = []; const skipped = []; const warnings = [];
  let cur = null;
  for (const line of lines) {
    const n = norm(line);
    if (!n) continue;
    const h = headingOf(line);
    if (h) { cur = { title: h.title, weekday: h.weekday, items: [] }; days.push(cur); continue; }
    if (SKIP_RE.test(n)) { skipped.push(line); continue; }
    const item = parseLine(line, catalog, aliases);
    if (!item) { skipped.push(line); continue; }
    if (!cur) { cur = { title: null, weekday: null, items: [] }; days.push(cur); }
    cur.items.push(item);
  }
  const out = days.filter(d => d.items.length);
  out.forEach((d, i) => { if (!d.title) d.title = `Tag ${i + 1}`; });
  if (days.length > out.length) warnings.push(`${days.length - out.length} Überschrift(en) ohne Übungen ignoriert.`);
  return { days: out, skipped, warnings };
}

/** Eine Zeile → Item oder null (wenn kein Name übrig bleibt). */
export function parseLine(line, catalog, aliases = {}) {
  const notes = [];
  let s = String(line);
  const [rest, s1] = takeRest(s); s = s1;
  const [warmup, s0] = takeWarmup(s); s = s0;
  const [weight, s2, wUnit] = takeWeight(s); s = s2;
  const [scheme, s3] = takeScheme(s); s = s3;
  const name = cleanName(s);
  if (!name || norm(name).length < 2) return null;
  if (wUnit === 'lb') notes.push('Gewicht von lbs in kg umgerechnet.');
  if (wUnit === 'assumed') notes.push('Zahl nach „@“ als kg übernommen.');
  if (scheme?.amrap) notes.push('„max.“ als 5–20 Wdh. übernommen.');
  return {
    raw: String(line).trim(), name,
    sets: scheme?.sets ?? null, reps: scheme?.reps ?? null, unit: scheme?.unit || 'reps', unitExplicit: !!scheme?.unitExplicit,
    perSet: scheme?.perSet || null, warmup: warmup || 0,
    weight_kg: weight != null && weight > 0 && weight <= 600 ? weight : null,
    rest: rest != null ? clampInt(rest, 0, 900) : null,
    notes, match: matchExercise(name, catalog, { aliases })
  };
}

// ------------------------------------------------------------------ KI-Struktur (Foto) → gleiche Form
/** Antwort der Bild-KI ({ days:[{ title, weekday, exercises:[{ name, sets, reps_min, reps_max, seconds, weight_kg, rest_sec }] }] }) prüfen und abgleichen. */
export function fromStructured(json, catalog, { aliases = {} } = {}) {
  const days = []; const warnings = []; const skipped = [];
  const list = Array.isArray(json?.days) ? json.days : Array.isArray(json) ? [{ exercises: json }] : [];
  const num = (v, lo, hi) => { const n = typeof v === 'string' ? toNum(v) : v; return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
  for (const d of list) {
    const items = [];
    for (const e of Array.isArray(d?.exercises) ? d.exercises : []) {
      const name = cleanName(String(e?.name || '').slice(0, 80));
      if (!name) { if (e?.name) skipped.push(String(e.name)); continue; }
      const sec = num(e.seconds, 1, 900);
      let lo = num(e.reps_min ?? e.reps, 1, 100), hi = num(e.reps_max ?? e.reps ?? e.reps_min, 1, 100);
      if (lo != null && hi == null) hi = lo; if (hi != null && lo == null) lo = hi;
      const reps = sec != null ? [Math.round(sec), Math.round(sec)] : lo != null ? [Math.round(Math.min(lo, hi)), Math.round(Math.max(lo, hi))] : null;
      const sets = num(e.sets, 1, 10);
      items.push({
        raw: [e.name, sets && reps ? `${sets}×${reps[0] === reps[1] ? reps[0] : reps.join('–')}${sec != null ? ' s' : ''}` : '', e.weight_kg ? `${e.weight_kg} kg` : ''].filter(Boolean).join(' '),
        name, sets: sets != null ? Math.round(sets) : null, reps, unit: sec != null ? 'sec' : 'reps', unitExplicit: sec != null, perSet: null,
        weight_kg: num(e.weight_kg, 0.5, 600), rest: num(e.rest_sec, 0, 900) != null ? Math.round(num(e.rest_sec, 0, 900)) : null,
        notes: ['Vom Foto gelesen – bitte Zahlen prüfen.'], match: matchExercise(name, catalog, { aliases })
      });
    }
    if (!items.length) continue;
    const wd = Number.isInteger(d?.weekday) && d.weekday >= 0 && d.weekday <= 6 ? d.weekday : (typeof d?.weekday === 'string' ? weekdayIn(norm(d.weekday)) : null);
    days.push({ title: String(d?.title || '').trim().slice(0, 60) || `Tag ${days.length + 1}`, weekday: wd, items });
  }
  if (!days.length) warnings.push('Auf dem Foto wurde kein Plan erkannt.');
  return { days, skipped, warnings };
}

/** Prompt für die Bild-KI: nur ablesen, nichts erfinden. */
export const PHOTO_PROMPT = `Lies den Trainingsplan auf dem Foto ab (handschriftlich, Ausdruck oder Bildschirmfoto). Übernimm nur, was dort steht – nichts ergänzen, nichts erfinden. Unleserliches weglassen.
Antworte nur mit JSON: {"days":[{"title":"Text der Überschrift oder leer","weekday":null,"exercises":[{"name":"Übungsname wie geschrieben","sets":4,"reps_min":8,"reps_max":8,"seconds":null,"weight_kg":null,"rest_sec":null}]}]}
weekday: 0=Montag … 6=Sonntag, nur wenn ein Wochentag dasteht, sonst null. Zeitangaben pro Satz (z. B. 45 s) in "seconds". Pfund (lbs) in kg umrechnen. Fehlt ein Wert, null.`;

// ------------------------------------------------------------------ Plan bauen
/** Wochentage festlegen: eindeutige Angaben aus dem Text, sonst Standardverteilung. */
export function assignWeekdays(days) {
  const n = Math.min(7, days.length);
  const given = days.slice(0, n).map(d => d.weekday);
  const unique = given.every(w => w != null) && new Set(given).size === given.length;
  if (unique) return { weekdays: given, assumed: false };
  // Teilweise angegeben: vorhandene behalten, Rest aus der Standardverteilung auffüllen
  const used = new Set(given.filter((w, i) => w != null && given.indexOf(w) === i));
  const pool = [...DEFAULT_DAYS[n], 0, 1, 2, 3, 4, 5, 6].filter((w, i, a) => a.indexOf(w) === i && !used.has(w));
  const seen = new Set();
  const out = given.map(w => { if (w != null && !seen.has(w)) { seen.add(w); return w; } return null; }).map(w => w ?? pool.shift());
  return { weekdays: out, assumed: true };
}

/**
 * Geprüfte Struktur → Plan im App-Format (source: 'import').
 * item.variant_id (gewählt) hat Vorrang; sonst beste Zuordnung, außer Status 'none'. item.skip = true lässt aus.
 */
export function buildImportedPlan(parsed, byId, { now = new Date().toISOString(), method = 'text', profile = {}, weekdays = null } = {}) {
  const assumptions = []; const warnings = [...(parsed.warnings || [])];
  let days = parsed.days.filter(d => d.items.some(it => !it.skip && (it.variant_id || it.match?.best?.id)));
  if (days.length > 7) { warnings.push(`${days.length} Tage erkannt – nur die ersten 7 übernommen.`); days = days.slice(0, 7); }
  const wds = weekdays || assignWeekdays(days);
  if (!weekdays && wds.assumed) assumptions.push('Wochentage ohne eindeutige Angabe: Standardverteilung genutzt (in der Vorschau änderbar).');
  let defaultScheme = 0, defaultRest = 0, timeAssumed = 0, unmatched = 0;
  const outDays = days.map((d, i) => {
    const exercises = [];
    for (const it of d.items) {
      if (it.skip) continue;
      const id = it.variant_id || (it.match?.status !== 'none' ? it.match?.best?.id : null);
      const v = id && byId.get(id);
      if (!v) { unmatched++; continue; }
      let unit = it.unit || 'reps';
      let reps = it.reps;
      if (v.log_type === 'time' && unit === 'reps' && reps && !it.unitExplicit) { unit = 'sec'; timeAssumed++; }
      if (!reps) { reps = unit === 'sec' || v.log_type === 'time' ? [30, 45] : [8, 12]; if (v.log_type === 'time') unit = 'sec'; }
      const nSets = it.sets || (it.perSet ? it.perSet.length : DEFAULT_SETS);
      if (!it.reps || (!it.sets && !it.perSet)) defaultScheme++;
      if (it.rest == null) defaultRest++;
      const rest = it.rest ?? v.rest ?? (unit === 'sec' ? 45 : 90);
      const sets = Array.from({ length: nSets }, (_, k) => {
        const r = it.perSet ? [it.perSet[k], it.perSet[k]] : [reps[0], reps[1]];
        const s = { type: 'work', reps: r, unit, rest };
        if (it.weight_kg != null) s.weight_kg = it.weight_kg;
        return s;
      });
      // Aufwärmsätze aus dem eigenen Plan: leichter, etwas mehr Wiederholungen, kürzere Pause
      const nWarm = clampInt(Number(it.warmup) || 0, 0, 5);
      if (nWarm) {
        const wr = unit === 'sec' ? [reps[0], reps[1]] : [Math.max(8, reps[1]), Math.max(10, reps[1] + 2)];
        sets.unshift(...Array.from({ length: nWarm }, () => ({ type: 'warmup', reps: [...wr], unit, rest: 60 })));
      }
      exercises.push({ variant_id: v.id, priority: 'core', reason: 'Aus deinem eigenen Plan übernommen', imported_from: it.raw?.slice(0, 120) || it.name, sets, alternatives: (it.match?.alts || []).map(a => a.id).filter(x => x !== v.id).slice(0, 3) });
    }
    const day = { id: `d${i}`, weekday: wds.weekdays[i], type: 'strength', title: d.title || `Tag ${i + 1}`, warmup_min: IMPORT_WARMUP_MIN, exercises, notes: [] };
    day.est_min = Math.round(estimateDay(day, byId) / 60);
    day.budget_min = Math.max(15, Math.ceil(day.est_min / 5) * 5);
    return day;
  }).filter(d => d.exercises.length);
  if (defaultScheme) assumptions.push(`${defaultScheme} Übung(en) ohne vollständiges Satzschema: fehlende Werte mit ${DEFAULT_SETS} Sätzen bzw. 8–12 Wdh. (Halteübungen 30–45 s) ergänzt.`);
  if (defaultRest) assumptions.push(`${defaultRest} Übung(en) ohne Pausenangabe: übliche Pause der Übung genutzt.`);
  if (timeAssumed) assumptions.push(`${timeAssumed} Halteübung(en): Zahlen als Sekunden gelesen.`);
  if (unmatched) warnings.push(`${unmatched} Zeile(n) ohne passende Übung ausgelassen.`);
  assumptions.push(`Dauer geschätzt aus Sätzen, Wiederholungen, Pausen, Einrichten und Wechseln plus ${IMPORT_WARMUP_MIN} min Aufwärmen – keine Messung.`);
  const nEx = outDays.reduce((a, d) => a + d.exercises.length, 0);
  const methodName = { text: 'Text', dictation: 'Diktat', photo: 'Foto (KI-gelesen)' }[method] || 'Text';
  return {
    engine_version: IMPORT_VERSION, created_at: now, source: 'import', import_method: method,
    inputs: { ...profile, days: outDays.length, weekdays: outDays.map(d => d.weekday) },
    days: outDays,
    rationale: {
      summary: `Dein eigener Plan: ${outDays.length} ${outDays.length === 1 ? 'Tag' : 'Tage'} mit ${nEx} Übungen, übernommen aus ${methodName}.`,
      inputs_used: [`Quelle: ${methodName}`, `${outDays.length} Tage`, `${nEx} Übungen`],
      assumptions, tradeoffs: [], warnings
    },
    progression: { rule: 'double_progression', note: 'Gewicht erst steigern, wenn alle Arbeitssätze das obere Ende des Wiederholungsbereichs erreichen.' }
  };
}

/** Zählt, wie viele Zuordnungen geprüft werden sollten. */
export function reviewStats(parsed) {
  let sure = 0, unsure = 0, none = 0;
  for (const d of parsed.days) for (const it of d.items) {
    if (it.skip) continue;
    if (it.variant_id && it.confirmed) { sure++; continue; }
    const st = it.match?.status; if (st === 'sure') sure++; else if (st === 'unsure') unsure++; else none++;
  }
  return { sure, unsure, none };
}
