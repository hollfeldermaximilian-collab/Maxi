// Ernährungsberechnung (Kap. 24, 25, 27): Normalisierung auf g/ml, proportionale Nährwerte,
// fehlende Werte bleiben "unbekannt" (null) – nie als 0 gerechnet.

import { round, addDays } from './util.js';

export const NUTRIENTS = [
  { k: 'kcal', name: 'Energie', unit: 'kcal' },
  { k: 'protein', name: 'Protein', unit: 'g' },
  { k: 'carbs', name: 'Kohlenhydrate', unit: 'g' },
  { k: 'fat', name: 'Fett', unit: 'g' },
  { k: 'satfat', name: 'davon gesättigte Fettsäuren', unit: 'g' },
  { k: 'fiber', name: 'Ballaststoffe', unit: 'g' },
  { k: 'sugar', name: 'Zucker', unit: 'g' },
  { k: 'salt', name: 'Salz', unit: 'g' }
];
export const MEALS = [
  { k: 'breakfast', name: 'Frühstück' }, { k: 'lunch', name: 'Mittagessen' }, { k: 'dinner', name: 'Abendessen' }, { k: 'snack', name: 'Snacks' }
];

/** Snapshot eines Lebensmittels, damit spätere DB-Updates alte Tage nicht umschreiben. */
export function snapshot(food) {
  const s = { id: food.id, name: food.name, per: food.per || 100, unit: food.unit || 'g', source: food.source || null, gtin: food.gtin || null, brand: food.brand || null };
  for (const n of NUTRIENTS) s[n.k] = food[n.k] == null ? null : Number(food[n.k]);
  return s;
}

/** Nährwerte für eine Menge (in g bzw. ml). */
export function scale(snap, amount) {
  const f = amount / (snap.per || 100);
  const out = {};
  for (const n of NUTRIENTS) out[n.k] = snap[n.k] == null ? null : snap[n.k] * f;
  return out;
}

// ---------- Portionen: Mengen werden zuerst in Portionen angeboten, gespeichert wird immer in g bzw. ml
/** Portion ohne Angabe des Lebensmittels (z. B. Foto einer ganzen Packung): 100 g bzw. ml. */
export const DEFAULT_PORTION_G = 100;
/** Portion eines Lebensmittels: erste Portion mit Grammangabe, sonst „1 Portion = 100 g“. */
export function portionOf(servings) {
  const s = (servings || []).find(x => x && Number(x.g) > 0);
  return s ? { label: String(s.label || '1 Portion'), g: Number(s.g) } : { label: '1 Portion', g: DEFAULT_PORTION_G };
}
const PLURAL = { Portion: 'Portionen', Scheibe: 'Scheiben', Tasse: 'Tassen', Dose: 'Dosen', Flasche: 'Flaschen', Tafel: 'Tafeln', Packung: 'Packungen', Kugel: 'Kugeln',
  Ei: 'Eier', Zehe: 'Zehen', Schale: 'Schalen', 'Schüssel': 'Schüsseln', Kartoffel: 'Kartoffeln', Kirschtomate: 'Kirschtomaten', Rippe: 'Rippen', Traube: 'Trauben', 'Tüte': 'Tüten' };
/** Bezeichnung einer Portion ohne die führende „1“, für n ≠ 1 in der Mehrzahl: („1 Portion (roh)“, 2) → „Portionen (roh)“. */
export function portionNoun(label, n = 1) {
  const base = String(label || '').replace(/^\s*1\s+(?=\D)/, '').trim() || 'Portion';
  return n === 1 ? base : base.replace(/[A-Za-zÄÖÜäöüß]+/g, w => PLURAL[w] || w);
}

// ---------- Mengenwörter in der Suche („1 Packung Schokolade“, „Schokolade 100 g“, „2 Tafeln …“)
// Schlüssel wie normalize() sie liefert (ohne Umlaute): „Stück“ → „stuck“, „Tüte“ → „tute“.
const UNIT_WORDS = { packung: 'packung', packungen: 'packung', pack: 'packung', packg: 'packung', pckg: 'packung', pkg: 'packung', packchen: 'packung',
  tafel: 'tafel', tafeln: 'tafel', riegel: 'riegel', stuck: 'stuck', stk: 'stuck', rippe: 'rippe', rippen: 'rippe', portion: 'portion', portionen: 'portion',
  scheibe: 'scheibe', scheiben: 'scheibe', tute: 'tute', tuten: 'tute', beutel: 'beutel', dose: 'dose', dosen: 'dose', flasche: 'flasche', flaschen: 'flasche',
  becher: 'becher', glas: 'glas', glaser: 'glas', schachtel: 'schachtel', schachteln: 'schachtel', kugel: 'kugel', kugeln: 'kugel', tasse: 'tasse', tassen: 'tasse',
  el: 'el', tl: 'tl', schale: 'schale', schalen: 'schale' };
/** Wörter für „die ganze Packung“: eine Tafel Schokolade ist ihre Packung, eine Tüte Chips auch. */
const PACK_UNITS = new Set(['packung', 'tafel', 'tute', 'beutel', 'dose', 'flasche', 'becher', 'glas', 'schachtel']);
const NUM_WORDS = { ein: 1, eine: 1, einen: 1, einem: 1, einer: 1, eins: 1, halb: 0.5, halbe: 0.5, halben: 0.5, zwei: 2, drei: 3, vier: 4, funf: 5, sechs: 6 };
const MASS_UNITS = { g: 1, gr: 1, gramm: 1, kg: 1000, ml: 1, cl: 10, dl: 100, l: 1000, ltr: 1000, liter: 1000 };
export const isPackUnit = unit => PACK_UNITS.has(unit);

/** Suchtext zerlegen: { q: Lebensmittel ohne Mengenwörter, count, unit (z. B. 'packung'), grams } – fehlt etwas: null. */
export function parseFoodQuery(raw) {
  const toks = String(raw || '').toLowerCase().match(/\d+(?:[.,]\d+)?|[^\s\d.,;:()]+/g) || [];
  const out = { q: '', count: null, unit: null, grams: null };
  const rest = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i], w = normalize(t);
    if (/^\d/.test(t)) {
      const n = Number(t.replace(',', '.')), next = normalize(toks[i + 1] || '');
      if (MASS_UNITS[next] && n > 0) { out.grams = n * MASS_UNITS[next]; i++; continue; }
      if ((UNIT_WORDS[next] || (i === 0 && next && !/^\d/.test(next))) && n > 0 && n <= 20 && out.count == null) { out.count = n; continue; }
      rest.push(t); continue;
    }
    if (NUM_WORDS[w] != null && out.count == null && (UNIT_WORDS[normalize(toks[i + 1] || '')] || i === 0)) { out.count = NUM_WORDS[w]; continue; }
    if (UNIT_WORDS[w] && out.unit == null) { out.unit = UNIT_WORDS[w]; continue; }
    if (['x', 'von', 'vom', 'mit'].includes(w) && rest.length === 0) continue;
    rest.push(t);
  }
  out.q = rest.join(' ').trim();
  if (out.grams != null && !(out.grams > 0 && out.grams <= 5000)) out.grams = null;
  return out;
}

/** Portion passend zum Mengenwort: „Packung“ findet auch „1 Tafel“, „1 Tüte“ … – sonst null (dann nichts erfinden). */
export function pickServing(servings, unit) {
  if (!unit) return null;
  const list = (servings || []).filter(s => s && Number(s.g) > 0);
  const words = s => normalize(s.label).split(' ').map(w => UNIT_WORDS[w] || w);
  return list.find(s => words(s).includes(unit))
    || (PACK_UNITS.has(unit) ? list.find(s => words(s).some(w => PACK_UNITS.has(w))) : null) || null;
}

/** Packungsgröße aus der Mengenangabe eines Produkts („100 g“, „4 x 25 g“, „1,5 kg“, „0,33 l“) → { g, n, each } oder null. */
export function packGrams(quantity) {
  const s = String(quantity || '').toLowerCase().replace(/(\d),(\d)/g, '$1.$2');
  const U = '(kg|mg|gramm|gr|g|ml|cl|dl|ltr|liter|l)\\b';
  const ok = (g, n, each) => (g >= 1 && g <= 5000 ? { g: round(g, 1), n, each: each == null ? null : round(each, 1) } : null);
  let m = s.match(new RegExp(`(\\d+)\\s*[x×]\\s*(\\d+(?:\\.\\d+)?)\\s*${U}`));
  if (m && m[3] !== 'mg') { const each = Number(m[2]) * MASS_UNITS[m[3]]; return ok(Number(m[1]) * each, Number(m[1]), each); }
  m = s.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${U}`));
  if (m && m[2] !== 'mg') return ok(Number(m[1]) * MASS_UNITS[m[2]], 1, null);
  return null;
}

/**
 * Portionen eines Barcode-Produkts (Open Food Facts): „1 Packung“ aus der Mengenangabe, „1 Portion“ aus der
 * Portionsangabe, bei Mehrfachpackungen „1 Stück“. Reihenfolge = Vorauswahl: kleine Einzelpackung (bis 250 g/ml,
 * z. B. eine Tafel Schokolade) zuerst – eine Herstellerportion von 3–25 g ist selten „das, was man gegessen hat“.
 */
/** Gefäß eines Getränks für die Portion: steht es im Namen/der Menge, sonst nach Größe (bis 355 ml meist Dose). */
function drinkVessel(off, ml) {
  const t = normalize(`${off?.name || ''} ${off?.quantity || ''}`);
  if (/\b(dose|dosen|can|cans)\b/.test(t)) return 'Dose';
  if (/\b(flasche|flaschen|bottle|pet|glasflasche|mehrweg)\b/.test(t)) return 'Flasche';
  if (/\b(packung|tetra|karton|tetrapak)\b/.test(t) || (ml >= 500 && /\b(milch|vollmilch|saft|kakao|hafermilch|sojadrink|haferdrink)\b/.test(t))) return 'Packung';
  return ml && ml <= 355 ? 'Dose/Flasche' : 'Flasche';
}
export function offServings(off) {
  const pack = packGrams(off?.quantity);
  const sv = Number(off?.serving_g);
  const drink = /ml/i.test(String(off?.per || '')) || /\d\s*(ml|cl|l)\b/i.test(String(off?.quantity || ''));
  const gefaess = drink ? drinkVessel(off, pack?.each || pack?.g) : null;
  const packS = pack ? { label: drink && pack.n === 1 ? `1 ${gefaess}` : '1 Packung', g: pack.g } : null;
  const eachS = pack && pack.n > 1 && pack.each ? { label: drink ? `1 ${gefaess}` : '1 Stück', g: pack.each } : null;
  const servS = sv > 0 && sv <= 5000 ? { label: drink ? '1 Glas' : '1 Portion', g: round(sv, 1) } : null;
  if (drink) { // Getränke: Dose/Flasche zuerst, dazu ein Glas (250 ml), wenn das Gefäß größer ist
    const one = eachS || packS, glas = !one || one.g > 300 ? { label: '1 Glas', g: 250 } : null;
    const serv = servS && (!one || Math.abs(servS.g - one.g) >= 0.5) ? servS : null;
    return [one, serv || glas, eachS ? packS : null].filter((s, i, all) => s && all.findIndex(x => x && Math.abs(x.g - s.g) < 0.5) === i);
  }
  const order = eachS ? [eachS, servS, packS] : packS && packS.g <= 250 ? [packS, servS] : [servS, packS];
  return order.filter((s, i, all) => s && all.findIndex(x => x && Math.abs(x.g - s.g) < 0.5) === i);
}

/**
 * Hinweise im Mengen-Dialog statt stiller falscher Werte:
 * – sehr kleine Menge eines energiedichten Lebensmittels, obwohl es eine Packung/Tafel gibt (z. B. 1 Rippe = 6 g),
 * – Energie passt nicht zu den Makros (Atwater: 4·P + 4·KH + 9·F) – z. B. Datenfehler oder kJ/kcal vertauscht.
 */
export function portionHints(snap, servings, amount, basis = null) {
  const out = [];
  if (!snap) return out;
  const per = snap.per || 100, k100 = snap.kcal == null ? null : snap.kcal * 100 / per, u = snap.unit || 'g';
  const wordsOf = label => normalize(label).split(' ').map(w => UNIT_WORDS[w] || w);
  const big = (servings || []).filter(s => s && Number(s.g) >= 40 && wordsOf(s.label).some(w => PACK_UNITS.has(w))).sort((a, b) => b.g - a.g)[0];
  const nur = `Das sind nur ${round(amount, 1)} ${u} (≈ ${round(k100 * amount / 100)} kcal).`;
  if (big && amount > 0 && amount < big.g * 0.2 && k100 != null && k100 >= 250) {
    out.push(`${nur} Ganze ${portionNoun(big.label)} gegessen? „${big.label}“ wählen (${round(big.g)} ${u} ≈ ${round(k100 * big.g / 100)} kcal).`);
  } else if (!big && amount > 0 && amount < 10 && k100 != null && k100 >= 350 && basis && wordsOf(basis.label).some(w => w === 'portion' || w === 'stuck')) {
    // Herstellerportion von wenigen Gramm (z. B. „1 Stück = 3 g“) – leicht mit „die Packung“ verwechselt
    out.push(`${nur} Ganze Packung gegessen? Auf Gramm wechseln und das Gewicht von der Packung eingeben.`);
  }
  for (const w of plausibility(snap)) if (/^Energie|900 kcal/.test(w)) out.push(`Prüfen: ${w}`);
  return out;
}

/** Summe über Einträge: { kcal: {value, partial}, ... } – partial = mind. ein Eintrag ohne Angabe. */
export function totals(entries) {
  const t = {};
  for (const n of NUTRIENTS) t[n.k] = { value: 0, partial: false, known: 0 };
  for (const e of entries) {
    const v = scale(e.food, e.amount);
    for (const n of NUTRIENTS) {
      if (v[n.k] == null) t[n.k].partial = true;
      else { t[n.k].value += v[n.k]; t[n.k].known++; }
    }
  }
  for (const n of NUTRIENTS) { if (t[n.k].known === 0 && entries.length) t[n.k].value = null; else t[n.k].value = round(t[n.k].value, 1); }
  return t;
}

/** Rezept: Summe der Zutaten, pro Portion; Garverlust optional über Endgewicht. */
export function recipeNutrition(recipe) {
  const ings = recipe.ingredients || [];
  const tot = totals(ings);
  const portions = Math.max(1, recipe.portions || 1);
  const rawWeight = ings.reduce((a, i) => a + (i.amount || 0), 0);
  const finalWeight = recipe.final_weight_g || rawWeight;
  const per = {};
  for (const n of NUTRIENTS) per[n.k] = tot[n.k].value == null ? null : round(tot[n.k].value / portions, 1);
  return { total: tot, perPortion: per, portionWeight: round(finalWeight / portions, 0), rawWeight, finalWeight, partial: NUTRIENTS.some(n => tot[n.k].partial) };
}

/** Rezept als Lebensmittel (pro 100 g fertiges Gericht) für das Journal. */
export function recipeAsFood(recipe) {
  const r = recipeNutrition(recipe);
  const f = { id: `recipe_${recipe.id}`, name: recipe.name, per: 100, unit: 'g', source: 'Eigenes Rezept', servings: [{ label: '1 Portion', g: r.portionWeight }] };
  for (const n of NUTRIENTS) f[n.k] = r.total[n.k].value == null || !r.finalWeight ? null : round(r.total[n.k].value / r.finalWeight * 100, 2);
  return f;
}

/** Einkaufsliste: Zutaten mehrerer Rezepte × Portionen zusammenführen (gleiches Lebensmittel + Einheit). */
export function shoppingList(items) {
  // items: [{ recipe, portions }]
  const map = new Map();
  for (const { recipe, portions } of items) {
    const f = (portions || recipe.portions || 1) / (recipe.portions || 1);
    for (const ing of recipe.ingredients || []) {
      const key = `${ing.food.id}|${ing.food.unit || 'g'}`;
      const cur = map.get(key) || { food_id: ing.food.id, name: ing.food.name, unit: ing.food.unit || 'g', amount: 0, from: [] };
      cur.amount += (ing.amount || 0) * f;
      if (!cur.from.includes(recipe.name)) cur.from.push(recipe.name);
      map.set(key, cur);
    }
  }
  return [...map.values()].map(x => ({ ...x, amount: Math.ceil(x.amount / 5) * 5 })).sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/** GTIN/EAN/UPC Prüfziffer validieren (Kap. 25). */
export function validGTIN(code) {
  const s = String(code || '').replace(/\D/g, '');
  if (![8, 12, 13, 14].includes(s.length)) return false;
  const digits = s.split('').map(Number);
  const check = digits.pop();
  let sum = 0;
  digits.reverse().forEach((d, i) => { sum += d * (i % 2 === 0 ? 3 : 1); });
  return (10 - (sum % 10)) % 10 === check;
}

/** Plausibilitätsprüfung für Nährwerte pro 100 g. Gibt Warnungen zurück, korrigiert nichts stillschweigend. */
export function plausibility(food) {
  const w = [];
  const per = food.per || 100;
  const g = k => food[k] == null ? null : Number(food[k]) * 100 / per;
  const p = g('protein'), c = g('carbs'), f = g('fat'), kcal = g('kcal'), sug = g('sugar'), fib = g('fiber');
  if ([p, c, f, sug, fib].some(x => x != null && x < 0)) w.push('Negative Werte sind nicht möglich.');
  if ((p || 0) + (c || 0) + (f || 0) + (fib || 0) > 105 && food.unit !== 'ml') w.push('Makros ergeben mehr als 100 g pro 100 g.');
  if (sug != null && c != null && sug > c + 0.5) w.push('Zucker ist größer als Kohlenhydrate.');
  const sf = g('satfat');
  if (sf != null && f != null && sf > f + 0.5) w.push('Gesättigte Fettsäuren sind größer als Fett.');
  if (kcal != null && p != null && c != null && f != null) {
    const est = 4 * p + 4 * c + 9 * f + 2 * (fib || 0);
    if (Math.abs(est - kcal) > Math.max(40, kcal * 0.25)) w.push(`Energie (${round(kcal)} kcal) passt nicht zu den Makros (≈ ${round(est)} kcal). ${kcal > est ? 'kJ statt kcal?' : 'Bitte mit der Verpackung abgleichen.'}`);
  }
  if (kcal != null && kcal > 900) w.push('Mehr als 900 kcal pro 100 g ist unplausibel.');
  return w;
}

export const KJ_PER_KCAL = 4.184;

/** Einfache Suche über Name + Synonyme (DE/EN), Groß/Klein und Umlaute tolerant. */
export function normalize(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}
/** Suche; findet die ganze Eingabe nichts, wird ohne Mengenwörter gesucht („1 Packung Schokolade“ → „Schokolade“). */
export function searchFoods(q, foods, limit = 30) {
  const hits = rankFoods(q, foods, limit);
  if (hits.length) return hits;
  const p = parseFoodQuery(q);
  return p.q && normalize(p.q) !== normalize(q) ? rankFoods(p.q, foods, limit) : [];
}
function rankFoods(q, foods, limit) {
  const nq = normalize(q); if (!nq) return [];
  const terms = nq.split(' ');
  const scored = [];
  for (const f of foods) {
    const hay = normalize([f.name, f.name_en, ...(f.synonyms || []), f.brand || '', f.cat || ''].join(' '));
    if (!terms.every(t => hay.includes(t))) continue;
    const n = normalize(f.name);
    let s = 0;
    if (n === nq) s += 10; else if (n.startsWith(nq)) s += 6; else if (n.includes(nq)) s += 3;
    s -= n.length / 100;
    if (f.own) s += 2;
    scored.push({ f, s });
  }
  return scored.sort((a, b) => b.s - a.s).slice(0, limit).map(x => x.f);
}

/** Tage in Folge mit mindestens einem Eintrag – bis heute, oder bis gestern, solange heute noch nichts erfasst ist. */
export function foodStreak(dates, today) {
  const has = dates instanceof Set ? dates : new Set(dates);
  let d = has.has(today) ? today : addDays(today, -1), n = 0;
  while (has.has(d) && n < 3660) { n++; d = addDays(d, -1); }
  return n;
}

// ------------------------------------------------------------------ Kalorienbudget: Ziel + Bewegung
// Was du dich heute bewegt hast, darfst du zusätzlich essen: Ziel 2.000 + 500 Bewegung = 2.500 heute.
// Nie doppelt: „Aktive Energie“ aus Apple Health enthält Trainings von Uhr oder Garmin schon – deshalb zählt
// max(Health, Summe der Trainings) und nicht die Summe. STRIVON schätzt nichts dazu: ohne Werte bleibt Budget = Ziel.

/** Gesundes Defizit als allgemeine Faustregel (kcal unter dem Bedarf). */
export const DEFICIT_RANGE = [500, 700];
/** Ab hier gilt ein eingestelltes Defizit als „groß“ (deutlich über 700). */
export const DEFICIT_BIG = 800;

/** Verbrauch einer Aufzeichnung (kcal) oder null – nur plausible, positive Werte. */
const burnOf = (v, max = 20000) => { if (v == null || v === '') return null; const n = Number(v); return Number.isFinite(n) && n > 0 && n <= max ? Math.round(n) : null; };

/**
 * Verbrannte kcal aus den in STRIVON gespeicherten Trainings eines Tages (gemessen von Uhr bzw. App).
 * Aktivitäten: stats.kcal, sonst der höchste angehängte Wert; abgeschlossene Einheiten: der höchste angehängte Wert
 * (dieselbe Einheit von Uhr und Garmin zählt nur einmal). → {kcal, n}
 */
export function trainingBurn(date, sessions = [], activities = []) {
  const extMax = doc => Math.max(0, ...(Array.isArray(doc?.extern) ? doc.extern : []).map(e => burnOf(e?.kcal) || 0));
  let kcal = 0, n = 0;
  for (const a of activities || []) {
    if (a?.date !== date) continue;
    const k = burnOf(a.stats?.kcal) || extMax(a);
    if (k) { kcal += k; n++; }
  }
  for (const s of sessions || []) {
    if (s?.status !== 'done' || s.date !== date) continue;
    const k = extMax(s);
    if (k) { kcal += k; n++; }
  }
  return { kcal, n };
}

/**
 * Kalorienbudget eines Tages.
 * inp: { goal: Kalorienziel, health: aktive Energie (kcal), training: Summe der Trainings (kcal), on: Anrechnen an?,
 *        need: geschätzter Bedarf (Gewicht halten) oder null, lose: Ziel „Fett verlieren“ }
 * → { goal, burned, source: 'health'|'training'|null, credited, budget, on,
 *     deficit: null | { planned: kcal unter dem Bedarf oder null, big: deutlich über 700 } }
 * Defizit-Modus: Ziel „Fett verlieren“ oder Ziel mindestens 200 kcal unter dem geschätzten Bedarf.
 */
export function kcalBudget({ goal = null, health = null, training = null, on = true, need = null, lose = false } = {}) {
  const g = burnOf(goal, 20000);
  const h = burnOf(health, 10000) || 0, t = burnOf(training) || 0;
  const burned = Math.max(h, t);
  const source = !burned ? null : h >= t ? 'health' : 'training';
  const credited = on && g ? burned : 0;
  const n = burnOf(need, 20000);
  const planned = g && n ? n - g : null;
  const mode = !!g && (!!lose || (planned != null && planned >= 200));
  return {
    goal: g, burned, source, credited, budget: g ? g + credited : null, on: !!on,
    deficit: mode ? { planned: planned != null && planned > 0 ? planned : null, big: planned != null && planned >= DEFICIT_BIG } : null
  };
}

/** Im Defizit abends (ab 20 Uhr) weit unter dem Budget? → offene kcal oder null (nur mit Einträgen; nichts wird gesperrt). */
export function eveningGap(b, eaten, { hour = new Date().getHours(), entries = 0 } = {}) {
  if (!b?.deficit || !b.budget || !entries || hour < 20) return null;
  const gap = Math.round(b.budget - (Number(eaten) || 0));
  return gap >= DEFICIT_RANGE[0] ? gap : null;
}

/** Ampel-Anteil für den Ring: gegessen / Budget (über 1 = drüber, rot). */
export const budgetFrac = (eaten, budget) => (budget > 0 ? Math.max(0, Number(eaten) || 0) / budget : 0);

// Aktive Energie von heute, zuletzt in der iOS-App aus Apple Health gelesen – nur im Speicher. Ändert sie sich,
// zeichnen Essen und Start neu (Ereignis „strivon:bewegung“).
let liveBurn = null;
export function noteHealthBurn(tag, kcal) {
  const k = kcal === 0 ? 0 : burnOf(kcal, 10000);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(tag || '')) || k == null) return;
  if (liveBurn?.tag === tag && liveBurn.kcal === k) return;
  liveBurn = { tag, kcal: k };
  if (typeof document !== 'undefined' && typeof CustomEvent === 'function') document.dispatchEvent(new CustomEvent('strivon:bewegung'));
}
export const healthBurnFor = tag => (liveBurn?.tag === tag ? liveBurn.kcal : null);
