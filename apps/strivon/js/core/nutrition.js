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
    if (Math.abs(est - kcal) > Math.max(40, kcal * 0.25)) w.push(`Energie (${round(kcal)} kcal) passt nicht zu den Makros (≈ ${round(est)} kcal). kJ statt kcal?`);
  }
  if (kcal != null && kcal > 900) w.push('Mehr als 900 kcal pro 100 g ist unplausibel.');
  return w;
}

export const KJ_PER_KCAL = 4.184;

/** Einfache Suche über Name + Synonyme (DE/EN), Groß/Klein und Umlaute tolerant. */
export function normalize(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}
export function searchFoods(q, foods, limit = 30) {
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
