// Trainingshandbuch-Helfer: Gewicht pro Seite + Stange, Vergleich mit dem letzten Mal, anschaulicher Lastvergleich.
// Reine Funktionen (ohne DOM), damit sie testbar sind.

import { setVolume, isComparableWork } from './stats.js';

const BAR_IMPLEMENTS = { barbell: 20, ez_bar: 10, trap_bar: 25 };

/** Darf die Last als „pro Seite + Stange“ eingegeben werden? Nur Stangen, deren Gesamtlast protokolliert wird. */
export function perSideOK(v) {
  return !!v && v.load_basis === 'total' && Object.hasOwn(BAR_IMPLEMENTS, v.implement) && (v.log_type === 'weight_reps' || v.log_type === 'weight_time');
}

/** Standard-Stangengewicht: eigene Einstellung (Langhantel) bzw. übliche Werte (SZ 10 kg, Trap-Bar 25 kg) – änderbar. */
export function defaultBar(v, prefs = {}) {
  if (!v) return 20;
  if (v.implement === 'barbell') return Number(prefs.bar) > 0 ? Number(prefs.bar) : 20;
  return BAR_IMPLEMENTS[v.implement] ?? 20;
}

/** Gesamtlast → Last pro Seite (nie negativ). */
export function toPerSide(totalKg, barKg) {
  if (totalKg == null) return null;
  return Math.max(0, (totalKg - barKg) / 2);
}
/** Last pro Seite → Gesamtlast. 25 kg je Seite + 20-kg-Stange = 70 kg. */
export function fromPerSide(perSideKg, barKg) {
  if (perSideKg == null) return null;
  return Math.round((barKg + 2 * perSideKg) * 1000) / 1000;
}

const workOf = sets => (sets || []).filter(isComparableWork);
/** Leistung eines Satzes für den Vergleich: Last × Wdh., ohne Last nur Wdh. bzw. Sekunden. */
function score(s, v) {
  const vol = setVolume(s, v);
  if (vol > 0) return vol;
  return s.reps || s.sec || 0;
}

/**
 * „Gegen dich selbst“: vergleicht die bisher erledigten Arbeitssätze mit denselben Sätzen vom letzten Mal.
 * Gibt null, wenn es nichts Vergleichbares gibt. pct > 0 = vor dem letzten Mal.
 */
export function compareToLast(curSets, lastSets, v) {
  const cur = workOf(curSets);
  const last = workOf(lastSets);
  const k = Math.min(cur.length, last.length);
  if (!k) return null;
  let a = 0, b = 0;
  for (let i = 0; i < k; i++) { a += score(cur[i], v); b += score(last[i], v); }
  if (!(b > 0)) return null;
  return { pct: (a - b) / b, sets: k, cur: a, last: b };
}

const THINGS = [
  { kg: 12000, one: 'Linienbus', many: 'Linienbusse', each: 'ca. 12 t' },
  { kg: 5000, one: 'Elefant', many: 'Elefanten', each: 'ca. 5 t' },
  { kg: 1200, one: 'Kleinwagen', many: 'Kleinwagen', each: 'ca. 1,2 t' },
  { kg: 250, one: 'Klavier', many: 'Klaviere', each: 'ca. 250 kg' },
  { kg: 70, one: 'Waschmaschine', many: 'Waschmaschinen', each: 'ca. 70 kg' }
];
/**
 * Anschaulicher Vergleich für das Arbeitsvolumen („so viel wie 5 Kleinwagen“).
 * Wählt das größte Objekt, von dem es mindestens zwei sind; Richtwerte, keine Messung.
 */
export function liftAnalogy(kg) {
  if (!(kg >= 140)) return null;
  const t = THINGS.find(x => kg / x.kg >= 2) || THINGS[THINGS.length - 1];
  const raw = kg / t.kg;
  const count = raw < 10 ? Math.round(raw * 2) / 2 : Math.round(raw);
  return { count, name: count === 1 ? t.one : t.many, each: t.each, kg };
}
