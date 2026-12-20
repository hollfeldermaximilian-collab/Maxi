// Mahlzeitenanalyse – Rechenkern. Grundsatz: Die KI erkennt (Zutaten, Zustand, Mengen), die Datenbank liefert
// (Nährwerte je 100 g), dieser Code rechnet und prüft. Reine Funktionen ohne DOM, testbar.
// Fehlende Werte bleiben null (unbekannt) – nie 0. Keine erfundenen Genauigkeitsprozente.
import { normalize } from './nutrition.js';

export const MEALCALC_VERSION = 'mealcalc-1';
export const KEYS = ['kcal', 'protein', 'carbs', 'fat', 'satfat', 'sugar', 'fiber', 'salt'];

export const STATES = { raw: 'roh', cooked: 'gekocht', fried: 'gebraten', deepfried: 'frittiert', grilled: 'gegrillt', steamed: 'gedünstet', baked: 'gebacken', breaded: 'paniert', unknown: 'unklar' };
export const CATEGORIES = {
  meat: 'Fleisch', poultry: 'Geflügel', fish: 'Fisch', egg: 'Ei', dairy: 'Milchprodukt', cheese: 'Käse', rice: 'Reis', pasta: 'Nudeln',
  grain: 'Getreide', bread: 'Brot', potato: 'Kartoffel', legume: 'Hülsenfrucht', vegetable: 'Gemüse', leafy: 'Salat', fruit: 'Obst',
  nuts: 'Nüsse/Samen', oil: 'Öl/Fett', sauce: 'Soße', dressing: 'Dressing', sweet: 'Süßes', drink: 'Getränk', soup: 'Suppe', dish: 'Gericht', other: 'Sonstiges'
};
export const LEVELS = ['niedrig', 'mittel', 'hoch'];
export const LEVEL_LABEL = { niedrig: 'Niedrig', mittel: 'Mittel', hoch: 'Hoch' };

/** Schüttdichte auf dem Teller in g/ml (Richtwerte inkl. Luftzwischenräumen) – nur für die Plausibilitätsprüfung Volumen ↔ Gewicht. */
export const DENSITY = {
  meat: 1.0, poultry: 1.0, fish: 0.95, egg: 0.95, dairy: 1.03, cheese: 0.6, rice: 0.8, pasta: 0.6, grain: 0.75, bread: 0.3, potato: 0.7,
  legume: 0.8, vegetable: 0.45, leafy: 0.12, fruit: 0.6, nuts: 0.55, oil: 0.92, sauce: 1.05, dressing: 1.0, sweet: 0.6, drink: 1.02, soup: 1.0, dish: 0.85, other: 0.8
};
/** Plausible Energiedichte (kcal je 100 g) je Kategorie – außerhalb: Datenbankzuordnung prüfen. */
export const BANDS = {
  meat: [90, 560], poultry: [90, 460], fish: [60, 460], egg: [120, 260], dairy: [25, 460], cheese: [150, 480], rice: [90, 400], pasta: [90, 400],
  grain: [60, 420], bread: [180, 520], potato: [60, 560], legume: [60, 460], vegetable: [5, 160], leafy: [5, 60], fruit: [15, 360], nuts: [300, 720],
  oil: [700, 900], sauce: [10, 780], dressing: [10, 720], sweet: [100, 600], drink: [0, 250], soup: [10, 250], dish: [40, 650], other: [0, 900]
};
/** Obergrenze einer realistischen Einzelportion (g). */
export const MAX_PORTION = {
  oil: 80, sauce: 400, dressing: 200, meat: 700, poultry: 700, fish: 700, egg: 400, cheese: 300, nuts: 250, rice: 800, pasta: 800, grain: 600,
  bread: 400, potato: 900, legume: 700, vegetable: 900, leafy: 500, fruit: 900, dairy: 1000, sweet: 500, drink: 2000, soup: 1200, dish: 1500, other: 1500
};
/** Gewichtsfaktor gegart ÷ roh (Richtwerte): Fleisch verliert Wasser, Reis/Nudeln/Hülsenfrüchte nehmen Wasser auf. */
export const YIELD = { meat: 0.72, poultry: 0.75, fish: 0.8, rice: 2.8, pasta: 2.3, grain: 2.5, legume: 2.4 };

const r1 = v => Math.round(v * 10) / 10;
const lvIdx = l => Math.max(0, LEVELS.indexOf(l));
const isNum = v => typeof v === 'number' && Number.isFinite(v);
let uidN = 0;
export const muid = () => `mi${Date.now().toString(36)}${(uidN++).toString(36)}`;

// ------------------------------------------------------------------ Text & Matching
const STOP = new Set(['with', 'and', 'or', 'of', 'the', 'in', 'ns', 'as', 'to', 'from', 'mit', 'und', 'oder', 'von', 'ohne', 'der', 'die', 'das', 'a', 'an', 'nfs']);
const stem = t => t.length > 4 && t.endsWith('es') && !t.endsWith('ses') ? t.slice(0, -2) : t.length > 3 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t;
export const tokens = s => normalize(s).split(' ').filter(t => t && !STOP.has(t)).map(stem);

const SW_DE = { raw: ['roh', 'frisch'], cooked: ['gekocht', 'gegart'], fried: ['gebraten'], deepfried: ['frittiert'], grilled: ['gegrillt'], steamed: ['gedunstet', 'gedampft'], baked: ['gebacken'], breaded: ['paniert'] };
const SW_EN = { raw: ['raw'], cooked: ['cooked', 'boiled', 'dryheat', 'moistheat'], fried: ['fried', 'pan fried', 'sauteed', 'dryheat'], deepfried: ['fried', 'deep fried', 'batter'], grilled: ['grilled', 'broiled', 'roasted', 'dryheat'], steamed: ['steamed', 'boiled', 'cooked', 'moistheat'], baked: ['baked', 'roasted', 'dryheat'], breaded: ['breaded', 'battered', 'batter'] };
const RAW_W = ['roh', 'ungekocht', 'trocken', 'raw', 'dry', 'uncooked', 'unprepared', 'unenriched dry'];
const COOKED_W = ['gekocht', 'gegart', 'gebraten', 'frittiert', 'gegrillt', 'gedunstet', 'gedampft', 'gebacken', 'paniert', 'cooked', 'boiled', 'fried', 'grilled', 'broiled', 'roasted', 'steamed', 'baked', 'braised', 'stewed', 'breaded', 'battered', 'microwaved', 'sauteed', 'dryheat', 'moistheat'];
const STATE_TOKENS = new Set([...Object.values(SW_DE).flat(), ...Object.values(SW_EN).flat(), ...RAW_W, ...COOKED_W].flatMap(w => w.split(' ')).map(stem));
const EN_PENALTY = ['babyfood', 'infant', 'formula', 'frozen', 'canned', 'dehydrated', 'powder', 'imitation', 'restaurant', 'fast food', 'school lunch', 'industrial', 'commercial', 'toddler'];
const EN_SYN = { spaghetti: 'pasta', penne: 'pasta', fusilli: 'pasta', macaroni: 'pasta', tagliatelle: 'pasta', noodle: 'pasta', fry: 'potato', fri: 'potato', chickpea: 'chickpeas', canola: 'rapeseed' };
const EN_GROUP_PENALTY = ['Baby Foods', 'Restaurant Foods', 'Fast Foods', 'Meals, Entrees, and Side Dishes'];
// nur ganze Wörter: „parboiled“ ist nicht „boiled“, „uncooked“ nicht „cooked“
const has = (hay, words) => words.some(w => ` ${hay} `.includes(` ${w} `));
/** Englisch normalisieren; USDA-Garangaben „dry heat“/„moist heat“ sind gegart, nicht trocken. */
export const prepEn = s => normalize(s).replace(/\bdry heat\b/g, 'dryheat').replace(/\bmoist heat\b/g, 'moistheat');
const hayOf = f => prepEn(`${f?.name || ''} ${f?.name_en || ''}`);

export function isRawEntry(food) { const h = hayOf(food); return has(h, RAW_W) && !has(h, COOKED_W); }
export function isCookedEntry(food) { return has(hayOf(food), COOKED_W); }

function stateAdj(hay, state, words) {
  if (!state || state === 'unknown') return 0;
  if (state !== 'raw' && has(hay, RAW_W) && !has(hay, COOKED_W)) return -0.35;
  if (has(hay, words[state] || [])) return 0.25;
  if (state !== 'raw' && has(hay, RAW_W)) return -0.35;
  if (state === 'raw' && has(hay, COOKED_W)) return -0.3;
  return 0;
}

/** Deutscher Abgleich (eigene Lebensmittel, Basiskatalog): Teilwort-tolerant für Komposita. */
export function scoreDe(item, f) {
  const q = tokens(item.name).filter(t => !STATE_TOKENS.has(t));
  if (!q.length) return 0;
  const hay = normalize([f.name, f.brand || '', ...(f.synonyms || [])].join(' '));
  const hayT = hay.split(' ').map(stem), joined = hay.replace(/ /g, '');
  // Deutsche Komposita: Grundwort steht hinten („Basmatireis“ ist Reis, „Reiswaffeln“ nicht)
  const tokHit = t => {
    let b = 0;
    for (const h of hayT) { if (h === t) return 1; if (h.endsWith(t)) b = Math.max(b, 0.9); else if (h.includes(t)) b = Math.max(b, 0.55); }
    return b || (joined.includes(t) ? 0.85 : 0);
  };
  const hit = q.reduce((a, t) => a + tokHit(t), 0);
  let s = hit / q.length;
  if (s === 0) return 0;
  const nameT = tokens(f.name).filter(t => !STATE_TOKENS.has(t));
  const extra = nameT.filter(t => !q.some(x => t.includes(x) || x.includes(t))).length;
  s -= 0.07 * extra;
  s += stateAdj(hay, item.state, SW_DE);
  if (item.brand && f.brand && normalize(f.brand) === normalize(item.brand)) s += 0.3;
  return s;
}
/** Englischer Abgleich gegen USDA-Beschreibungen. segs = Token je Kommaabschnitt („Fish, salmon, Atlantic, …“). */
export function scoreEn(item, desc, segs, group = '') {
  const q = tokens(prepEn(item.query_en || '')).filter(t => !STATE_TOKENS.has(t));
  if (!q.length) return 0;
  const set = new Set(segs.flat()), qa = new Set([...q, ...q.map(t => EN_SYN[t]).filter(Boolean)]);
  const hit = q.filter(t => set.has(t) || (EN_SYN[t] && set.has(EN_SYN[t]))).length;
  let s = hit / q.length;
  if (s === 0) return 0;
  const headHit = (segs[0] || []).some(t => qa.has(t)), secHit = (segs[1] || []).some(t => qa.has(t));
  if (!headHit && !secHit) s -= 0.2; // Hauptbegriff fehlt im Suchtext
  segs.forEach((seg, i) => {
    for (const t of seg) {
      if (STATE_TOKENS.has(t) || qa.has(t)) continue;
      if (i === 0 && !headHit && secHit) continue; // Gruppenwort wie „Fish, salmon“
      s -= i === 0 ? 0.1 : i === 1 ? 0.15 : 0.03; // vorne steht die Sorte, hinten Details
    }
  });
  const hay = prepEn(desc);
  s += stateAdj(hay, item.state, SW_EN);
  const qn = prepEn(item.query_en);
  for (const p of EN_PENALTY) if (hay.includes(p) && !qn.includes(p)) s -= 0.5;
  if (/\bwith (added )?salt\b|\bsalt added\b/.test(hay) && !/\bsalt\b/.test(qn)) s -= 0.06;
  if (EN_GROUP_PENALTY.includes(group) && !/restaurant|fast food|baby|meal|entree/.test(qn)) s -= 0.3;
  if (/^[A-Z0-9 '&.-]{4,},/.test(desc) && !(item.brand && qn.includes(normalize(item.brand)))) s -= 0.25; // Marken-/Kettenprodukte in Großbuchstaben
  return s;
}
/** USDA-Zeile → Lebensmittelobjekt. */
export function usdaFood(row, fields) {
  const o = {}; fields.forEach((k, i) => { o[k] = row[i]; });
  const f = { id: `usda_${o.id}`, name: o.name, name_en: o.name, group: o.group || null, per: 100, unit: 'g', db: 'usda', source: `USDA FoodData Central (SR Legacy) #${o.id}` };
  for (const k of KEYS) f[k] = isNum(o[k]) ? o[k] : null;
  return f;
}
const usdaIdx = new WeakMap();
function usdaIndex(usda) {
  let ix = usdaIdx.get(usda.rows);
  if (!ix) { ix = usda.rows.map(r => String(r[1]).split(',').map(seg => tokens(prepEn(seg))).filter(a => a.length)); usdaIdx.set(usda.rows, ix); }
  return ix;
}

/**
 * Kandidaten für eine erkannte Zutat. sources: { own:[], foods:[], usda:{rows, fields}|null }.
 * Ergebnis absteigend: [{ food, score, db:'own'|'catalog'|'usda', fit:'gut'|'mittel'|'schwach' }].
 */
export function rankMatches(item, { own = [], foods = [], usda = null } = {}, limit = 6) {
  const out = [];
  for (const f of own) { const s = scoreDe(item, f); if (s > 0.4) out.push({ food: f, score: s + 0.2, raw: s, db: 'own' }); }
  for (const f of foods) { const s = scoreDe(item, f); if (s > 0.4) out.push({ food: f, score: s, raw: s, db: 'catalog' }); }
  if (usda?.rows?.length && item.query_en) {
    const ix = usdaIndex(usda);
    for (let i = 0; i < usda.rows.length; i++) {
      const s = scoreEn(item, usda.rows[i][1], ix[i], usda.rows[i][2]);
      if (s > 0.4) out.push({ food: usdaFood(usda.rows[i], usda.fields), score: s + 0.08, raw: s, db: 'usda' });
    }
  }
  out.sort((a, b) => b.score - a.score);
  const seen = new Set();
  return out.filter(c => !seen.has(c.food.id) && seen.add(c.food.id)).slice(0, limit)
    .map(c => ({ ...c, fit: c.raw >= 0.8 ? 'gut' : c.raw >= 0.55 ? 'mittel' : 'schwach' }));
}

/** Qualität der Nährwertquelle eines zugeordneten Eintrags. */
export function sourceLevel(it) {
  const f = it.food; if (!f) return 'niedrig';
  const db = f.db || it.db;
  if (db === 'ai') return 'niedrig';
  if (db === 'label' || db === 'off' || db === 'own') return 'hoch';
  if (db === 'usda') return it.fit === 'gut' ? 'hoch' : 'mittel';
  return it.fit === 'gut' ? 'mittel' : 'niedrig'; // Basiskatalog: generische, fachlich ungeprüfte Richtwerte
}

/** Zuordnung setzen: bester Kandidat ab „mittel“, sonst offen lassen (Nutzer wählt). */
export function assignBest(it, cands) {
  it.cands = cands;
  const best = cands.find(c => c.fit !== 'schwach');
  if (best) { it.food = best.food; it.fit = best.fit; it.db = best.db; }
  else { it.food = null; it.fit = null; it.db = null; }
  it.conv = null;
  return it;
}

/** Zutat zuordnen (eigene → Katalog → USDA) und roh/gegart korrigieren. Gibt einen Hinweistext oder null zurück. */
export function matchItem(it, src) { assignBest(it, rankMatches(it, src)); return fixRawCooked(it); }

// ------------------------------------------------------------------ Roh / gegart
/** Passt der Datenbankeintrag nicht zum Zustand (gegart, Eintrag roh)? Dann gegarte Variante wählen, sonst mit Ausbeutefaktor umrechnen. */
export function fixRawCooked(it) {
  if (!it.food || !it.state || it.state === 'unknown' || it.state === 'raw') return null;
  if (!isRawEntry(it.food)) return null;
  const alt = (it.cands || []).find(c => c.food.id !== it.food.id && !isRawEntry(c.food) && isCookedEntry(c.food) && c.fit !== 'schwach');
  if (alt) {
    const from = it.food.name;
    it.food = alt.food; it.fit = alt.fit; it.db = alt.db; it.conv = null;
    return `${it.name}: gegarte Variante gewählt statt „${from}“.`;
  }
  const y = YIELD[it.category];
  if (y) {
    it.conv = { factor: r1(1 / y * 100) / 100, note: `${STATES[it.state]} → roh umgerechnet (Faktor ${String(r1(1 / y * 100) / 100).replace('.', ',')}, Richtwert)` };
    return `${it.name}: Datenbank kennt nur den Rohwert – ${it.conv.note}.`;
  }
  return null;
}

// ------------------------------------------------------------------ Rechnen
/** Nährwerte einer Zutat für g Gramm (essbarer Anteil). Unbekannt bleibt null. */
export function nutrientsFor(it, grams = it.g) {
  const out = {};
  if (!it.food || !(grams >= 0)) { for (const k of KEYS) out[k] = null; return out; }
  const g = grams * (it.conv?.factor || 1);
  const f = g / (it.food.per || 100);
  for (const k of KEYS) out[k] = isNum(it.food[k]) ? it.food[k] * f : null;
  return out;
}

/** Bereichsfaktoren, wenn die KI keinen Bereich liefert – ausdrücklich als Annahme markiert. */
export const DEFAULT_SPREAD = { hoch: [0.85, 1.15], mittel: [0.75, 1.3], niedrig: [0.6, 1.5] };

/** Bereich (g) einer Zutat: kalibriert (eigene Wiegungen) > Angabe der KI > Standardannahme. */
export function gramsRange(it, calib = null) {
  if (calib && calib.n >= 10 && calib.p80 != null) {
    const w = Math.min(0.8, Math.max(0.05, calib.p80));
    return { lo: it.g * (1 - w), hi: it.g * (1 + w), kind: 'kalibriert' };
  }
  if (it.weighed) return { lo: it.g, hi: it.g, kind: 'gewogen' };
  if (isNum(it.g_min) && isNum(it.g_max) && it.g_min <= it.g && it.g <= it.g_max && it.g_typ0 === it.g) return { lo: it.g_min, hi: it.g_max, kind: 'ki' };
  if (isNum(it.g_min) && isNum(it.g_max) && it.g_typ0 > 0) { const a = it.g_min / it.g_typ0, b = it.g_max / it.g_typ0; return { lo: it.g * Math.min(1, a), hi: it.g * Math.max(1, b), kind: 'ki' }; }
  const [a, b] = DEFAULT_SPREAD[it.portion] || DEFAULT_SPREAD.mittel;
  return { lo: it.g * a, hi: it.g * b, kind: 'annahme' };
}

/** Summen der Mahlzeit inkl. Bereich. partial = mind. eine aktive Zutat ohne Wert. */
export function mealTotals(items, calib = null) {
  const act = items.filter(i => !i.off);
  const sum = {}; for (const k of KEYS) sum[k] = { value: 0, partial: false, known: 0 };
  let lo = 0, hi = 0, rangeKinds = new Set(), missing = [];
  for (const it of act) {
    const v = nutrientsFor(it);
    for (const k of KEYS) { if (v[k] == null) sum[k].partial = true; else { sum[k].value += v[k]; sum[k].known++; } }
    const rg = gramsRange(it, calib);
    const kl = nutrientsFor(it, rg.lo).kcal, kh = nutrientsFor(it, rg.hi).kcal;
    if (kl == null || kh == null) missing.push(it.name); else { lo += kl; hi += kh; rangeKinds.add(rg.kind); }
  }
  for (const k of KEYS) sum[k].value = sum[k].known ? r1(sum[k].value) : (act.length ? null : 0);
  const kcal = sum.kcal.value;
  const round10 = v => Math.round(v / 10) * 10;
  return {
    sum, kcal: kcal == null ? null : Math.round(kcal),
    // Bereich nur über Zutaten mit Wert; fehlende werden genannt (nicht als 0 versteckt)
    range: kcal != null ? { lo: round10(Math.min(lo, kcal)), hi: round10(Math.max(hi, kcal)), kinds: [...rangeKinds], missing } : null,
    grams: Math.round(act.reduce((a, i) => a + (i.g || 0), 0))
  };
}

/** Qualitätsstufen, nach Energieanteil gewichtet (große Posten zählen mehr). Keine Prozente. */
export function qualities(items) {
  const act = items.filter(i => !i.off);
  const w = act.map(i => { const k = nutrientsFor(i).kcal; return k != null && k > 0 ? k : Math.max(1, (i.g || 0) * 0.5); });
  const W = w.reduce((a, b) => a + b, 0) || 1;
  const avg = f => LEVELS[Math.min(2, Math.max(0, Math.round(act.reduce((a, it, j) => a + lvIdx(f(it)) * w[j], 0) / W)))];
  if (!act.length) return { recognition: 'niedrig', portion: 'niedrig', source: 'niedrig' };
  return {
    recognition: avg(it => it.assumed ? 'niedrig' : it.rec || 'mittel'),
    portion: avg(it => it.weighed ? 'hoch' : it.portion || 'mittel'),
    source: avg(it => sourceLevel(it))
  };
}

// ------------------------------------------------------------------ Fehlerkontrolle
/** Prüft die Mahlzeit; gibt Hinweise zurück: { kind, level:'warn'|'info', text, uid? }. Ändert nichts. */
export function checkMeal(items, { calib = null } = {}) {
  const out = [];
  const act = items.filter(i => !i.off);
  // Duplikate
  const byFood = new Map(), byName = new Map();
  for (const it of act) {
    const kn = normalize(it.name);
    if (it.food && byFood.has(it.food.id)) out.push({ kind: 'duplicate', level: 'warn', uid: it.uid, text: `„${it.name}“ und „${byFood.get(it.food.id).name}“ nutzen denselben Datenbankeintrag – doppelt gezählt?` });
    else if (byName.has(kn)) out.push({ kind: 'duplicate', level: 'warn', uid: it.uid, text: `„${it.name}“ ist zweimal erkannt – doppelt gezählt?` });
    if (it.food) byFood.set(it.food.id, it); byName.set(kn, it);
  }
  for (const it of act) {
    const cat = CATEGORIES[it.category] ? it.category : 'other';
    // Portion
    if (it.g > (MAX_PORTION[cat] || 1500)) out.push({ kind: 'portion', level: 'warn', uid: it.uid, text: `${it.name}: ${Math.round(it.g)} g ist für ${CATEGORIES[cat]} ungewöhnlich viel – Menge prüfen.` });
    if (it.g > 0 && it.g < 1) out.push({ kind: 'portion', level: 'info', uid: it.uid, text: `${it.name}: unter 1 g – Einheit prüfen.` });
    // Roh/gegart
    if (it.food && it.state && it.state !== 'raw' && it.state !== 'unknown' && isRawEntry(it.food) && !it.conv) out.push({ kind: 'rawcooked', level: 'warn', uid: it.uid, text: `${it.name} ist ${STATES[it.state]}, der Datenbankeintrag gilt für roh – Roh- und Kochgewicht nicht verwechseln.` });
    if (it.food && it.state === 'raw' && isCookedEntry(it.food) && ['rice', 'pasta', 'grain', 'legume'].includes(cat)) out.push({ kind: 'rawcooked', level: 'info', uid: it.uid, text: `${it.name}: als roh erkannt, Eintrag ist gegart – Gewicht roh oder gekocht?` });
    if (it.food) {
      const per = it.food.per || 100, kc = isNum(it.food.kcal) ? it.food.kcal * 100 / per : null;
      // Energiedichte
      const band = BANDS[cat];
      const fryBoost = ['fried', 'deepfried', 'breaded'].includes(it.state) && cat === 'vegetable' ? 100 : 0;
      if (kc != null && band && (kc < band[0] || kc > band[1] + fryBoost)) out.push({ kind: 'density', level: 'warn', uid: it.uid, text: `${it.name}: ${Math.round(kc)} kcal je 100 g passt nicht zu ${CATEGORIES[cat]} – Datenbankzuordnung prüfen.` });
      // Atwater (Energie gegen Makros)
      const g = k => isNum(it.food[k]) ? it.food[k] * 100 / per : null;
      const P = g('protein'), C = g('carbs'), F = g('fat'), Fi = g('fiber');
      if (kc != null && P != null && C != null && F != null && !it.food.alcohol && !/alcoholic/i.test(it.food.group || '')) {
        const est = it.food.db === 'usda' ? 4 * P + 4 * C + 9 * F : 4 * P + 4 * C + 9 * F + 2 * (Fi || 0);
        if (Math.abs(est - kc) > Math.max(25, kc * 0.2)) out.push({ kind: 'atwater', level: 'info', uid: it.uid, text: `${it.name}: Energie im Eintrag (${Math.round(kc)} kcal) passt nicht zu den Makros (≈ ${Math.round(est)} kcal je 100 g).` });
      }
      if ([P, C, F].some(v => v != null && v < 0) || (P || 0) + (C || 0) + (F || 0) > 105) out.push({ kind: 'invalid', level: 'warn', uid: it.uid, text: `${it.name}: Datenbankwerte ungültig – bitte anderen Eintrag wählen.` });
      // Fehlende Werte
      const miss = ['kcal', 'protein', 'carbs', 'fat'].filter(k => !isNum(it.food[k]));
      if (miss.length) out.push({ kind: 'missing', level: 'info', uid: it.uid, text: `${it.name}: Eintrag ohne ${miss.map(k => ({ kcal: 'Energie', protein: 'Protein', carbs: 'Kohlenhydrate', fat: 'Fett' })[k]).join(', ')} – Summen sind Mindestwerte.` });
    } else {
      out.push({ kind: 'nomatch', level: 'warn', uid: it.uid, text: `${it.name}: kein passender Datenbankeintrag – bitte Eintrag wählen. Ohne Eintrag zählt die Zutat nicht mit.` });
    }
    // Volumen ↔ Gewicht
    if (isNum(it.volume_ml) && it.volume_ml > 0 && DENSITY[cat] && it.g > 0 && !it.weighed) {
      const gv = it.volume_ml * DENSITY[cat], ratio = it.g / gv;
      if (ratio < 0.5 || ratio > 2) out.push({ kind: 'volume', level: 'info', uid: it.uid, text: `${it.name}: geschätztes Volumen (≈ ${Math.round(it.volume_ml)} ml ≈ ${Math.round(gv)} g) und Gewicht (${Math.round(it.g)} g) passen schlecht zusammen – Menge prüfen.` });
    }
  }
  const t = mealTotals(items, calib);
  if (t.kcal != null && t.kcal > 3000) out.push({ kind: 'total', level: 'warn', text: `${t.kcal} kcal für eine Mahlzeit ist sehr viel – Portionen prüfen.` });
  if (t.kcal != null && t.grams > 0 && t.kcal / t.grams * 100 > 650) out.push({ kind: 'total', level: 'info', text: 'Die Mahlzeit ist insgesamt sehr energiedicht – passt das zum Foto?' });
  return out;
}

// ------------------------------------------------------------------ KI-Ausgaben validieren
const str = (v, n) => typeof v === 'string' ? v.trim().slice(0, n) : '';
const lev = v => LEVELS.includes(v) ? v : 'mittel';
const pos = (v, max = 5000) => isNum(v) && v > 0 && v <= max ? v : null;

/** Eine Zutat aus der KI-Antwort prüfen; null, wenn unbrauchbar. Nährwertfelder werden bewusst ignoriert. */
export function sanitizeItem(x) {
  if (!x || typeof x !== 'object') return null;
  const name = str(x.name, 60); const g = pos(x.g_typ ?? x.grams);
  if (!name || g == null) return null;
  let gmin = pos(x.g_min), gmax = pos(x.g_max);
  if (gmin != null && gmin > g) gmin = null;
  if (gmax != null && gmax < g) gmax = null;
  const inedible = isNum(x.inedible_g) && x.inedible_g >= 0 && x.inedible_g < 3000 ? x.inedible_g : 0;
  return {
    uid: muid(), name, query_en: str(x.query_en, 80), category: CATEGORIES[x.category] ? x.category : 'other', state: STATES[x.state] ? x.state : 'unknown',
    assumed: x.assumed === true, reason: str(x.reason, 140), visible: x.visible !== false, g, g_typ0: g, g_min: gmin, g_max: gmax,
    inedible_g: inedible, inedible_what: str(x.inedible_what, 40), volume_ml: pos(x.volume_ml, 5000), rec: lev(x.rec), portion: lev(x.portion), brand: str(x.brand, 40) || null
  };
}

export const ACTIONS = ['grams', 'scale', 'state', 'add', 'remove', 'none'];
function sanitizeAction(a, items) {
  if (!a || !ACTIONS.includes(a.type)) return null;
  const ref = Number.isInteger(a.item) && items[a.item] ? items[a.item].uid : null;
  switch (a.type) {
    case 'grams': return ref && pos(a.grams) ? { type: 'grams', uid: ref, grams: a.grams } : null;
    case 'scale': return isNum(a.factor) && a.factor >= 0.1 && a.factor <= 3 ? { type: 'scale', uid: ref, factor: a.factor } : null;
    case 'state': return ref && STATES[a.state] ? { type: 'state', uid: ref, state: a.state } : null;
    case 'remove': return ref ? { type: 'remove', uid: ref } : null;
    case 'add': { const it = sanitizeItem({ ...a, g_typ: a.grams, assumed: a.assumed !== false }); return it ? { type: 'add', item: it } : null; }
    default: return { type: 'none' };
  }
}
/** Rückfragen prüfen: höchstens 3, je 2–4 Antworten mit ausführbarer Aktion. */
export function sanitizeQuestions(qs, items) {
  if (!Array.isArray(qs)) return [];
  return qs.slice(0, 3).map((q, i) => {
    const text = str(q?.text, 160);
    const options = (Array.isArray(q?.options) ? q.options : []).slice(0, 4).map(o => ({ label: str(o?.label, 48), action: sanitizeAction(o?.action, items) })).filter(o => o.label && o.action);
    return text && options.length >= 2 ? { id: `q${i}`, text, options } : null;
  }).filter(Boolean);
}

/** Antwort der Stufe 1 (Erkennung) prüfen. */
export function sanitizeStage1(r) {
  const q = r?.image_quality || {};
  const ISS = { dark: 'zu dunkel', blurry: 'unscharf', partial: 'Teller nur teilweise im Bild', angle: 'ungünstiger Winkel', no_food: 'kein Essen erkennbar', glare: 'Spiegelung' };
  const issues = (Array.isArray(q.issues) ? q.issues : []).filter(x => ISS[x]).map(x => ISS[x]);
  const items = (Array.isArray(r?.items) ? r.items : []).slice(0, 25).map(sanitizeItem).filter(Boolean);
  const pk = r?.packaging || {};
  return {
    quality: { ok: q.ok !== false && !issues.includes('kein Essen erkennbar'), issues },
    title: str(r?.title, 60) || (items.length ? items.slice(0, 3).map(i => i.name).join(', ') : 'Mahlzeit'),
    items, references: (Array.isArray(r?.references) ? r.references : []).map(x => str(x, 60)).filter(Boolean).slice(0, 6),
    questions: sanitizeQuestions(r?.questions, items),
    packaging: pk.visible ? { product: str(pk.product, 60), brand: str(pk.brand, 40), gtin: String(pk.gtin || '').replace(/\D/g, '').slice(0, 14) || null } : null,
    notes: str(r?.notes, 240)
  };
}

/** Antwort der unabhängigen Zweitprüfung prüfen und anwenden. Gibt Hinweise zurück. */
export function applyReview(items, r) {
  const notes = [];
  if (!r || typeof r !== 'object') return notes;
  const byIdx = i => Number.isInteger(i) ? items.filter(x => !x.off)[i] : null;
  for (const a of (Array.isArray(r.adjust) ? r.adjust : []).slice(0, 10)) {
    const it = byIdx(a?.item); if (!it || it.weighed) continue;
    const g = pos(a.g_typ);
    if (g && Math.abs(g - it.g) / it.g > 0.15) { notes.push(`${it.name}: Menge ${Math.round(it.g)} → ${Math.round(g)} g (Zweitprüfung${a.reason ? `: ${str(a.reason, 80)}` : ''}).`); it.g = g; it.g_typ0 = g; it.g_min = pos(a.g_min) && a.g_min <= g ? a.g_min : it.g_min; it.g_max = pos(a.g_max) && a.g_max >= g ? a.g_max : it.g_max; }
    if (STATES[a.state] && a.state !== it.state) { notes.push(`${it.name}: Zubereitung ${STATES[it.state]} → ${STATES[a.state]} (Zweitprüfung).`); it.state = a.state; it.stateChanged = true; }
  }
  for (const i of (Array.isArray(r.remove) ? r.remove : []).slice(0, 5)) { const it = byIdx(i); if (it) { it.off = true; notes.push(`${it.name}: als doppelt entfernt (Zweitprüfung) – bei Bedarf wieder einschalten.`); } }
  for (const x of (Array.isArray(r.add) ? r.add : []).slice(0, 5)) { const it = sanitizeItem(x); if (it) { it.review = true; items.push(it); notes.push(`${it.name}: ergänzt (Zweitprüfung${it.assumed ? ', Annahme' : ''}).`); } }
  for (const n of (Array.isArray(r.notes) ? r.notes : []).slice(0, 3)) { const s = str(n, 160); if (s) notes.push(s); }
  return notes;
}

/** KI-Notfallschätzung je 100 g prüfen (nur wenn keine Datenbank passt). Klar markiert, Quelle „niedrig“. */
export function aiFood(r, name, id) {
  const f = { id: id || `ai_${muid()}`, name: `${str(name, 60)} (KI-Notfallschätzung)`, per: 100, unit: 'g', db: 'ai', source: 'KI-Notfallschätzung – keine Datenbank, unbestätigt' };
  for (const k of KEYS) { const v = r?.[k]; f[k] = isNum(v) && v >= 0 && v <= (k === 'kcal' ? 900 : 100) ? v : null; }
  if (f.kcal == null) return null;
  if (f.satfat != null && f.fat != null && f.satfat > f.fat) f.satfat = null;
  if (f.sugar != null && f.carbs != null && f.sugar > f.carbs) f.sugar = null;
  return f;
}

/** Komplex = viele Zutaten, Mischgericht, unsichere Erkennung oder sehr viel Energie → Zweitprüfung. */
export function needsReview(items, kcal) {
  const act = items.filter(i => !i.off);
  return act.length >= 5 || act.some(i => i.category === 'dish') || act.some(i => i.rec === 'niedrig' && !i.assumed) || (kcal != null && kcal > 1200);
}

/** Antwortoption einer Rückfrage anwenden. */
export function applyAction(items, a) {
  const it = a.uid ? items.find(x => x.uid === a.uid) : null;
  switch (a.type) {
    case 'grams': if (it) { it.g = a.grams; it.g_typ0 = a.grams; it.g_min = null; it.g_max = null; it.portion = 'mittel'; it.answered = true; } break; // Antwort ersetzt die KI-Spanne
    case 'scale': for (const x of it ? [it] : items) x.g = Math.round(x.g * a.factor); break;
    case 'state': if (it) { it.state = a.state; it.stateChanged = true; } break;
    case 'remove': if (it) it.off = true; break;
    case 'add': items.push({ ...a.item, uid: muid() }); break;
    default: break;
  }
  return items;
}

// ------------------------------------------------------------------ Prompts (App und Benchmark nutzen dieselben Texte)
const CAT_LIST = Object.keys(CATEGORIES).join('|'), STATE_LIST = Object.keys(STATES).join('|');
export function promptStage1(nPhotos, hints) {
  return `Du bist die ERKENNUNGSSTUFE einer Kalorien-App. Du erkennst nur – Nährwerte liefert eine Datenbank, gerechnet wird im Programmcode. Gib NIEMALS kcal, Makros oder andere Nährwerte aus.
${nPhotos > 1 ? `Es sind ${nPhotos} Fotos DERSELBEN Mahlzeit aus verschiedenen Winkeln – jede Zutat nur einmal zählen, die Fotos zur besseren Mengenschätzung kombinieren.` : ''}
Vorgehen:
1. Bildqualität prüfen: zu dunkel, unscharf, Teller abgeschnitten, ungünstiger Winkel, Spiegelung, kein Essen.
2. Jede erkennbare Zutat EINZELN (nicht „Bowl“, sondern Reis, Hähnchen, Avocado …). Nur nicht zerlegbare Gerichte als category "dish".
3. Zubereitung je Zutat (state): roh, gekocht, gebraten, frittiert, gegrillt, gedünstet, gebacken, paniert oder unknown.
4. Menge in Gramm des ESSBAREN Anteils, so wie gegessen (bei Gegartem das gegarte Gewicht): g_min, g_typ, g_max. Nicht Essbares (Knochen, Schale, Kerne) nur in inedible_g.
5. Größenbezüge nutzen und nennen (references): Teller (meist 26–28 cm), Gabel (≈ 19 cm), Löffel, Hand, Glas, Verpackung. Volumen in ml schätzen (volume_ml). Tiefe/Höhe ist auf einem Foto unsicher – die Spanne entsprechend breit wählen.
6. Versteckte Kalorien als eigene Zutat mit assumed=true und kurzer reason: Bratöl/Butter (glänzende Oberfläche, Röststellen), Dressing, Soße, Käse, Zucker – nur wenn plausibel, kleine typische Menge.
7. Höchstens 3 Rückfragen, nur wenn die Antwort die Kalorien deutlich ändert (Öl, Soße, Füllung, Portion, Getränk mit/ohne Zucker). Jede Antwortoption braucht eine ausführbare action. item = Index in items.
8. Verpackte Produkte oder Marken erkennen (packaging); Barcode-Ziffern nur, wenn klar lesbar.
9. title: kurzer deutscher Name der Mahlzeit, z. B. "Hähnchen mit Reis und Brokkoli".
Namen: name deutsch wie ein Lebensmittel-Datenbankeintrag ("Hähnchenbrust", "Reis, weiß", "Rapsöl"). query_en im Stil der USDA SR Legacy, Hauptbegriff zuerst, mit Zubereitung, z. B. "chicken breast meat only roasted", "rice white long-grain cooked", "broccoli cooked boiled drained without salt", "pasta cooked enriched without added salt", "oil canola", "salmon atlantic farmed cooked dry heat".
rec = wie sicher die Zutat erkannt ist, portion = wie sicher die Menge ist (niedrig|mittel|hoch).
${hints ? `Hinweise aus früher bestätigten Mahlzeiten dieser Person (nur Hilfe – das Bild hat IMMER Vorrang):\n${hints}\n` : ''}Antworte NUR mit JSON:
{"image_quality":{"ok":bool,"issues":["dark"|"blurry"|"partial"|"angle"|"glare"|"no_food"]},"title":string,"plate_cm":number|null,"references":[string],
"items":[{"name":string,"query_en":string,"category":"${CAT_LIST}","state":"${STATE_LIST}","assumed":bool,"reason":string,"visible":bool,"g_min":number,"g_typ":number,"g_max":number,"inedible_g":number,"inedible_what":string,"volume_ml":number|null,"rec":"niedrig|mittel|hoch","portion":"niedrig|mittel|hoch","brand":string|null}],
"questions":[{"text":string,"options":[{"label":string,"action":{"type":"grams","item":int,"grams":number}|{"type":"scale","item":int|null,"factor":number}|{"type":"state","item":int,"state":string}|{"type":"add","name":string,"query_en":string,"category":string,"grams":number}|{"type":"remove","item":int}|{"type":"none"}}]}],
"packaging":{"visible":bool,"product":string|null,"brand":string|null,"gtin":string|null},"notes":string}
Kein Essen erkennbar: image_quality.ok=false mit "no_food" und items=[].`;
}
export function promptStage2(items) {
  const list = items.filter(i => !i.off).map((it, i) => `${i}: ${it.name} – ${STATES[it.state]} – ${Math.round(it.g)} g${it.assumed ? ' (Annahme)' : ''}`).join('\n');
  return `Du bist eine UNABHÄNGIGE Zweitprüfung einer Mahlzeitenerkennung. Eine erste Stufe hat auf dem Foto erkannt (Index: Zutat – Zubereitung – essbare Menge):
${list}
Prüfe kritisch am Bild: fehlende Zutaten, doppelt gezählte Zutaten, falsche Zubereitung (roh/gegart, frittiert, paniert), unrealistische Mengen (Teller- und Besteckgröße als Maßstab). Ändere nur, was du am Bild begründen kannst; bestätige sonst. Gib KEINE Nährwerte aus.
Antworte NUR mit JSON: {"adjust":[{"item":int,"g_min":number,"g_typ":number,"g_max":number,"state":"${STATE_LIST}"|null,"reason":string}],"remove":[int],"add":[{"name":string,"query_en":string,"category":"${CAT_LIST}","state":string,"assumed":bool,"reason":string,"g_min":number,"g_typ":number,"g_max":number,"rec":"niedrig|mittel|hoch","portion":"niedrig|mittel|hoch"}],"notes":[string]}`;
}

// ------------------------------------------------------------------ Lernen & Kalibrierung (nur mit Zustimmung)
export function emptyMemory() { return { v: 1, portions: {}, brands: {}, plate_cm: null, meals: [], pairs: [] }; }

/** Bestätigte Mahlzeit merken: Portionen je Zutat, Marken, wiederkehrende Mahlzeiten; gewogene Zutaten als Kalibrierpaar. */
export function learn(mem0, items, { title = '' } = {}) {
  const mem = { ...emptyMemory(), ...(mem0 || {}) };
  mem.portions = { ...mem.portions }; mem.brands = { ...mem.brands }; mem.pairs = [...(mem.pairs || [])]; mem.meals = [...(mem.meals || [])];
  const act = items.filter(i => !i.off && i.g > 0);
  for (const it of act) {
    const k = normalize(it.name); if (!k) continue;
    if (!it.assumed) mem.portions[k] = [...(mem.portions[k] || []), Math.round(it.g)].slice(-8);
    if (it.food?.brand) mem.brands[k] = it.food.brand;
    if (it.weighed && !it.assumed && it.g_typ0 > 0) mem.pairs.push({ cat: it.category, est: Math.round(it.g_typ0), act: Math.round(it.g), at: new Date().toISOString().slice(0, 10) });
  }
  mem.pairs = mem.pairs.slice(-300);
  const t = normalize(title);
  if (t) {
    mem.meals = mem.meals.filter(m => normalize(m.title) !== t);
    mem.meals.push({ title: title.slice(0, 60), items: act.filter(i => !i.assumed).map(i => ({ name: i.name, g: Math.round(i.g) })).slice(0, 10), n: 1 + (mem0?.meals || []).filter(m => normalize(m.title) === t).reduce((a, m) => a + (m.n || 1), 0) });
    mem.meals = mem.meals.slice(-40);
  }
  const pk = Object.keys(mem.portions);
  if (pk.length > 200) for (const k of pk.slice(0, pk.length - 200)) delete mem.portions[k];
  return mem;
}

const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pct = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

/** Kalibrierung aus eigenen Wiegungen: n, mittlere absolute Abweichung (MAPE), systematische Abweichung (Bias), 80-%-Fehlerband. */
export function calibration(mem) {
  const pairs = (mem?.pairs || []).filter(p => p.act > 0 && p.est > 0);
  const rel = pairs.map(p => (p.est - p.act) / p.act);
  const byCat = {};
  for (const p of pairs) (byCat[p.cat] = byCat[p.cat] || []).push((p.est - p.act) / p.act);
  return {
    n: pairs.length,
    mape: pairs.length ? r1(rel.reduce((a, b) => a + Math.abs(b), 0) / rel.length * 100) : null,
    bias: pairs.length ? r1(median(rel) * 100) : null,
    p80: pairs.length ? pct(rel.map(Math.abs), 0.8) : null,
    byCat: Object.fromEntries(Object.entries(byCat).filter(([, v]) => v.length >= 5).map(([k, v]) => [k, { n: v.length, bias: r1(median(v) * 100) }]))
  };
}

/** Hinweise für den KI-Prompt aus dem Gelernten. Das Bild hat immer Vorrang. */
export function memoryHints(mem) {
  if (!mem) return '';
  const lines = [];
  const por = Object.entries(mem.portions || {}).filter(([, v]) => v.length >= 2).sort((a, b) => b[1].length - a[1].length).slice(0, 12);
  if (por.length) lines.push(`Bestätigte typische Portionen: ${por.map(([k, v]) => `${k} ≈ ${Math.round(median(v))} g (${v.length}×)`).join('; ')}.`);
  if (mem.plate_cm) lines.push(`Der übliche Teller hat ${mem.plate_cm} cm Durchmesser.`);
  const meals = (mem.meals || []).filter(m => (m.n || 1) >= 2).slice(-8);
  if (meals.length) lines.push(`Wiederkehrende Mahlzeiten: ${meals.map(m => `${m.title} (${m.items.map(i => `${i.name} ${i.g} g`).join(', ')})`).join(' | ')}.`);
  const br = Object.entries(mem.brands || {}).slice(-8);
  if (br.length) lines.push(`Bevorzugte Marken: ${br.map(([k, v]) => `${k}: ${v}`).join(', ')}.`);
  const c = calibration(mem);
  if (c.n >= 10) lines.push(`Bisherige Mengenschätzungen lagen im Median ${c.bias > 0 ? `${c.bias} % zu hoch` : `${-c.bias} % zu niedrig`} (n=${c.n} gewogen)${Object.keys(c.byCat).length ? `; je Kategorie: ${Object.entries(c.byCat).map(([k, v]) => `${k} ${v.bias > 0 ? '+' : ''}${v.bias} %`).join(', ')}` : ''}.`);
  return lines.join('\n');
}
