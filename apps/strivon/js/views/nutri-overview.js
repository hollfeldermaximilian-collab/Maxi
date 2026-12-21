// Ernährungs-Bausteine: Tagesziele, Einträge eines Tages, Ring (arc) und Wochenleiste mit Tagesringen.
// Genutzt auf „Essen“, „Heute“ und im Coach. Aktionen der Wochenleiste (data-act): day, pweek, nweek – die Ansicht verdrahtet sie.
import { icon, esc } from '../ui.js';
import { store } from '../store.js';
import { localDate, addDays, parseLocalDate } from '../core/util.js';
import { totals } from '../core/nutrition.js';
import { plannedFor, prefs } from '../app.js';

const DAY_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const entriesFor = d => store.all('foodlog').filter(e => e.date === d);
/** Trainingstag = Training laut Plan (nicht ausgelassen), erledigte Einheit oder erfasste Aktivität an dem Tag. */
export function isTrainingDay(date) {
  const pl = plannedFor(date);
  if (pl?.day && !pl.skipped) return true;
  if (store.all('sessions').some(s => s.status === 'done' && s.date === date)) return true;
  return store.all('activities').some(a => a.date === date);
}
/** Ziele für einen Tag. Sind eigene Ruhetag-Ziele gesetzt, gelten sie an Tagen ohne Training. dayType: 'training' | 'rest' | null. */
export function goalsFor(date) {
  const g = store.meta('nutritionGoals', {}) || {}, rest = store.meta('nutritionGoalsRest', null);
  const water = g.water_ml ?? prefs().waterGoal ?? 2000;
  if (!rest || rest.kcal == null) return { ...g, water_ml: water, dayType: null };
  if (isTrainingDay(date)) return { ...g, water_ml: water, dayType: 'training' };
  return { ...g, ...rest, water_ml: rest.water_ml ?? water, dayType: 'rest' };
}
export function weekStartOf(d) { return addDays(d, -((parseLocalDate(d).getDay() + 6) % 7)); }

/** Ampel für Essen-Ringe (Anteil am Ziel): wenig = grün, Mitte = gelb, kurz vor dem Ziel oder drüber = rot. */
export function ampel(frac) {
  return frac >= 0.8 ? 'var(--ampel-rot)' : frac >= 0.4 ? 'var(--ampel-gelb)' : 'var(--ampel-gruen)';
}

export function arc(frac, size, stroke, color, { dashed = false } = {}) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, v = Math.max(0, Math.min(1, frac || 0)), m = size / 2;
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true"><circle cx="${m}" cy="${m}" r="${r}" fill="none" stroke="${dashed ? 'var(--line2)' : 'var(--raised)'}" stroke-width="${dashed ? 2 : stroke}"${dashed ? ' stroke-dasharray="3.2 4"' : ''}/>`
    + (v > 0 ? `<circle cx="${m}" cy="${m}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${(c * (1 - v)).toFixed(2)}"/>` : '') + '</svg>';
}

/** Wochenleiste Mo–So der Woche von `date`; Ring = Anteil am Kalorienziel, voller Ring ohne Ziel, gestrichelt = keine Einträge. */
export function dayStrip(date) {
  const today = localDate(), ws = weekStartOf(date);
  const week = [...Array(7)].map((_, i) => {
    const d = addDays(ws, i), fut = d > today, de = entriesFor(d), k = totals(de).kcal.value;
    const gk = goalsFor(d).kcal, frac = de.length ? (gk && k ? k / gk : 1) : 0;
    const long = parseLocalDate(d).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
    return `<button class="n-day${d === today ? ' today' : ''}" data-act="day" data-d="${d}" aria-pressed="${d === date}" ${fut ? 'disabled' : ''} aria-label="${esc(long)}: ${de.length ? `${de.length} ${de.length === 1 ? 'Eintrag' : 'Einträge'}` : 'keine Einträge'}"><span class="wd">${DAY_SHORT[i]}</span><span class="dn">${arc(frac, 42, 3.5, gk && k ? ampel(frac) : 'var(--accent)', { dashed: !de.length })}<b>${parseLocalDate(d).getDate()}</b></span></button>`;
  }).join('');
  return `<div class="n-week" role="group" aria-label="Tag wählen"><button class="btn icon ghost small" data-act="pweek" aria-label="Vorherige Woche">${icon('left')}</button>${week}<button class="btn icon ghost small" data-act="nweek" aria-label="Nächste Woche" ${addDays(ws, 7) > today ? 'disabled' : ''}>${icon('right')}</button></div>`;
}
