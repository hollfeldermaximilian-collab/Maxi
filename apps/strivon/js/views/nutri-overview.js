// Ernährungs-Bausteine: Tagesziele, Einträge eines Tages, Ring (arc, für „Heute“) und Wochenleiste mit Tagessäulen (Essen).
// Genutzt auf „Essen“, „Heute“ und im Coach. Aktionen der Wochenleiste (data-act): day, pweek, nweek – die Ansicht verdrahtet sie.
import { icon, esc } from '../ui.js';
import { store } from '../store.js';
import { localDate, addDays, parseLocalDate } from '../core/util.js';
import { totals, kcalBudget, trainingBurn, healthBurnFor } from '../core/nutrition.js';
import { goalEstimate } from '../core/body.js';
import { plannedFor, prefs } from '../app.js';
import { goalInputs } from './bodysheet.js';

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
/** Geschätzter Bedarf zum Gewicht-Halten für den Tagestyp (dieselbe offene Formel wie der Richtwert); null ohne Körperwerte. */
function needFor(dayType) {
  try {
    const est = goalEstimate({ ...goalInputs(), goal: 'maintain' });
    if (!est.ok) return null;
    return (dayType === 'rest' ? est.rest : dayType === 'training' ? est.training : est.average).kcal;
  } catch { return null; }
}
/**
 * Kalorienbudget eines Tages = Ziel + Bewegung (siehe kcalBudget in core/nutrition.js). Bewegung: aktive Energie des Tages
 * (Apple Health – live in der App bzw. abgeglichen) oder die Summe der Trainings mit Verbrauch – der größere Wert, nie beides.
 */
export function budgetFor(date, goals = goalsFor(date), { deficit = true } = {}) {
  const m = store.get('metrics', date) || {};
  const hs = [m.active_kcal, date === localDate() ? healthBurnFor(date) : null].map(Number).filter(v => Number.isFinite(v) && v > 0);
  const tr = trainingBurn(date, store.all('sessions'), store.all('activities'));
  const gm = store.meta('nutritionGoalsMeta', {}) || {};
  const b = kcalBudget({
    goal: goals.kcal, health: hs.length ? Math.max(...hs) : null, training: tr.kcal, on: prefs().burnCredit !== false,
    need: deficit && goals.kcal ? needFor(goals.dayType) : null, lose: deficit && gm.goal === 'lose'
  });
  return { ...b, trainings: tr.n };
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

/** Wochenleiste Mo–So der Woche von `date` als Kreise: Ring = Anteil am Tagesbudget (Ziel + Bewegung) in den Ampelfarben
 *  der Essen-Ringe, ganz rot = drüber; ohne Ziel ein voller neutraler Ring (= etwas eingetragen), ohne Einträge nur die Spur, Zukunft gestrichelt.
 *  Aktionen: day, pweek, nweek. */
export function weekBars(date) {
  const today = localDate(), ws = weekStartOf(date);
  const week = [...Array(7)].map((_, i) => {
    const d = addDays(ws, i), fut = d > today, de = entriesFor(d), k = totals(de).kcal.value ?? 0;
    const gk = de.length ? budgetFor(d, goalsFor(d), { deficit: false }).budget : null;
    const frac = de.length ? (gk ? k / gk : 0.5) : 0, over = gk && frac > 1;
    const ring = arc(de.length ? (gk ? Math.min(frac, 1) : 1) : 0, 38, 4, over ? 'var(--ampel-rot)' : gk ? ampel(frac) : 'var(--ink3)', { dashed: fut });
    const long = parseLocalDate(d).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
    const what = !de.length ? 'keine Einträge' : !gk ? `${fmtKcal(k)} kcal gegessen` : over ? `${fmtKcal(k - gk)} kcal über dem Budget` : `${fmtKcal(gk - k)} kcal übrig`;
    return `<button class="es-wd${d === today ? ' today' : ''}${over ? ' over' : ''}" data-act="day" data-d="${d}" aria-pressed="${d === date}" ${fut ? 'disabled' : ''} aria-label="${esc(long)}: ${what}">
      <span class="es-wl">${DAY_SHORT[i]}</span><span class="es-wring" aria-hidden="true">${ring}<b class="tnum">${parseLocalDate(d).getDate()}</b></span></button>`;
  }).join('');
  return `<div class="es-week" role="group" aria-label="Tag wählen"><button class="es-wnav" data-act="pweek" aria-label="Vorherige Woche">${icon('left')}</button><div class="es-wdays">${week}</div><button class="es-wnav" data-act="nweek" aria-label="Nächste Woche" ${addDays(ws, 7) > today ? 'disabled' : ''}>${icon('right')}</button></div>`;
}
const fmtKcal = v => Math.round(v).toLocaleString('de-DE');
