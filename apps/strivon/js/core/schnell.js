// „Schnell nochmal“ im Essen-Reiter: häufige Einträge und Kombinationen der letzten 30 Tage und „wie gestern“.
// Rein und in Node testbar (bekommt die Einträge aus meta/foodlog übergeben).
import { addDays } from './util.js';
import { normalize } from './nutrition.js';

/** Schlüssel eines Lebensmittels: Katalog-/Eigen-ID, sonst Name + Marke. */
export const foodKey = f => (f?.id ? `id:${f.id}` : `n:${normalize(`${f?.name || ''} ${f?.brand || ''}`)}`);

const median = xs => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const kcalOf = e => (e?.food?.kcal == null ? null : e.food.kcal * (e.amount || 0) / (e.food.per || 100));

/** Einträge einer Mahlzeit am Vortag (für „Wie gestern“). */
export const gesternFuer = (entries, date, meal) => (entries || []).filter(e => e?.date === addDays(date, -1) && e.meal === meal);

/**
 * Vorschläge für eine Mahlzeit: Kombinationen (≥ 2 Lebensmittel, an ≥ 2 Tagen gleich gegessen) und einzelne häufige
 * Einträge (an ≥ 2 Tagen). Gleiche Mahlzeit zählt doppelt; was heute in dieser Mahlzeit schon steht, fällt weg.
 * @returns {Array<{art:'kombi'|'eintrag', key, titel, kcal, tage, items:Array<{food, servings, amount, portion}>}>}
 */
export function haeufig(entries, { date, meal, tage = 30, max = 4 } = {}) {
  const ab = addDays(date, -tage);
  const alt = (entries || []).filter(e => e?.food && e.date >= ab && e.date < date && e.amount > 0);
  const heute = new Set((entries || []).filter(e => e?.date === date && e.meal === meal && e.food).map(e => foodKey(e.food)));
  const neuester = new Map();
  // einzelne Lebensmittel
  const einzel = new Map();
  for (const e of alt) {
    const k = foodKey(e.food);
    const g = einzel.get(k) || { tage: new Set(), gleich: new Set(), mengen: [], letzt: null };
    g.tage.add(e.date); if (e.meal === meal) g.gleich.add(e.date); g.mengen.push(e.amount);
    if (!g.letzt || e.date >= g.letzt.date) g.letzt = e;
    einzel.set(k, g);
    if (!neuester.has(k) || e.date > neuester.get(k)) neuester.set(k, e.date);
  }
  const item = (g) => ({ food: g.letzt.food, servings: g.letzt.servings || [], amount: Math.round(median(g.mengen) * 10) / 10, ...(g.letzt.portion ? { portion: g.letzt.portion } : {}) });
  // Kombinationen: gleiche Menge an Lebensmitteln in derselben Mahlzeit an mehreren Tagen
  const mahl = new Map();
  for (const e of alt) { const k = `${e.date}|${e.meal}`; (mahl.get(k) || mahl.set(k, []).get(k)).push(e); }
  const kombis = new Map();
  for (const [k, es] of mahl) {
    const keys = [...new Set(es.map(e => foodKey(e.food)))].sort();
    if (keys.length < 2 || keys.length > 6) continue;
    const kk = keys.join('+'), [d, m] = k.split('|');
    const g = kombis.get(kk) || { keys, tage: new Set(), gleich: new Set(), letzt: '' };
    g.tage.add(d); if (m === meal) g.gleich.add(d); if (d > g.letzt) g.letzt = d;
    kombis.set(kk, g);
  }
  const score = g => g.tage.size + g.gleich.size;
  const out = [];
  for (const g of kombis.values()) {
    if (g.tage.size < 2 || g.keys.every(k => heute.has(k))) continue;
    const items = g.keys.map(k => item(einzel.get(k)));
    const kc = items.reduce((s, it) => s + (kcalOf(it) ?? 0), 0);
    out.push({ art: 'kombi', key: g.keys.join('+'), titel: items.map(it => it.food.name).join(' + '), kcal: Math.round(kc), tage: g.tage.size, s: score(g) + 1, letzt: g.letzt, items });
  }
  for (const [k, g] of einzel) {
    if (g.tage.size < 2 || heute.has(k)) continue;
    const it = item(g), kc = kcalOf(it);
    out.push({ art: 'eintrag', key: k, titel: it.food.name, kcal: kc == null ? null : Math.round(kc), tage: g.tage.size, s: score(g), letzt: neuester.get(k), items: [it] });
  }
  out.sort((a, b) => b.s - a.s || (b.letzt > a.letzt ? 1 : b.letzt < a.letzt ? -1 : 0) || a.titel.localeCompare(b.titel, 'de'));
  // keine Einzel-Vorschläge, die schon vollständig in einer gezeigten Kombination stecken
  const gezeigt = [];
  for (const v of out) {
    if (gezeigt.length >= max) break;
    if (v.art === 'eintrag' && out.some(x => x.art === 'kombi' && x.key.split('+').includes(v.key))) continue;
    gezeigt.push(v);
  }
  return gezeigt.map(({ s, letzt, ...v }) => v);
}
