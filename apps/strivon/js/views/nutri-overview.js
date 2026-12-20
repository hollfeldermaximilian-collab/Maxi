// Ernährungs-Tagesübersicht: Wochenleiste mit Tagesringen, Kalorien-Karte mit Ring, Makro-Karten mit Ringen.
// Genutzt auf „Ernährung“ und auf „Heute“. Aktionen (data-act): day, pweek, nweek, nview, ngoals – die Ansicht verdrahtet sie.
import { icon, esc } from '../ui.js';
import { store } from '../store.js';
import { localDate, addDays, parseLocalDate } from '../core/util.js';
import { fmtNum } from '../core/units.js';
import { NUTRIENTS, totals } from '../core/nutrition.js';
import { plannedFor, prefs } from '../app.js';

const DAY_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const MACROS = [['protein', 'Protein', 'egg', 'var(--m-protein)'], ['carbs', 'Kohlenhydrate', 'grain', 'var(--m-carbs)'], ['fat', 'Fett', 'olive', 'var(--m-fat)']];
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
    return `<button class="n-day${d === today ? ' today' : ''}" data-act="day" data-d="${d}" aria-pressed="${d === date}" ${fut ? 'disabled' : ''} aria-label="${esc(long)}: ${de.length ? `${de.length} ${de.length === 1 ? 'Eintrag' : 'Einträge'}` : 'keine Einträge'}"><span class="wd">${DAY_SHORT[i]}</span><span class="dn">${arc(frac, 42, 3.5, 'var(--accent)', { dashed: !de.length })}<b>${parseLocalDate(d).getDate()}</b></span></button>`;
  }).join('');
  return `<div class="n-week" role="group" aria-label="Tag wählen"><button class="btn icon ghost small" data-act="pweek" aria-label="Vorherige Woche">${icon('left')}</button>${week}<button class="btn icon ghost small" data-act="nweek" aria-label="Nächste Woche" ${addDays(ws, 7) > today ? 'disabled' : ''}>${icon('right')}</button></div>`;
}

/** Kalorien-Karte + Makro-Karten für einen Tag. p = prefs() (showEnergy, showMacros, nutriView). */
export function nutritionCards(date, es = entriesFor(date), t = totals(es), goals = goalsFor(date), p = {}) {
  const today = localDate(), mode = p.nutriView === 'eaten' ? 'eaten' : 'left';
  const dlabel = date === today ? 'Heute' : date === addDays(today, -1) ? 'Gestern' : parseLocalDate(date).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  let kcalCard = '';
  if (p.showEnergy !== false) {
    const eaten = t.kcal.value ?? 0, goal = goals.kcal || null, part = t.kcal.partial && es.length;
    let big, lbl;
    if (goal && mode === 'left') { const left = goal - eaten; big = left >= 0 ? `${part ? '≤ ' : ''}${fmtNum(left, 0)}` : fmtNum(-left, 0); lbl = left >= 0 ? 'Verbleibende Kalorien' : 'Kalorien über dem Ziel'; }
    else { big = `${part ? '≥ ' : ''}${fmtNum(eaten, 0)}`; lbl = goal ? `Gegessen · Ziel ${fmtNum(goal, 0)}` : 'Kalorien gegessen'; }
    kcalCard = `<div class="card n-kcal"><div><span class="kicker">${esc(dlabel)}${goals.dayType ? ` · ${goals.dayType === 'rest' ? 'Ruhetag' : 'Trainingstag'}` : ''}</span><div class="n-big tnum">${big}</div>
        ${goal ? `<button class="n-toggle" data-act="nview" aria-label="${esc(lbl)} – umschalten auf ${mode === 'left' ? 'gegessen' : 'verbleibend'}">${esc(lbl)}${icon('updown')}</button>` : `<p class="n-lbl">${esc(lbl)}</p><button class="btn small" data-act="ngoals" style="margin-top:10px">${icon('flag')}Ziel festlegen</button>`}</div>
      <span class="nring" role="img" aria-label="${goal ? `${Math.round(Math.min(9.99, eaten / goal) * 100)} % des Kalorienziels` : 'kein Kalorienziel'}" style="width:118px;height:118px">${arc(goal ? eaten / goal : 0, 118, 10, 'var(--accent)')}${icon('flame', 'width="30" height="30"')}</span></div>`;
  }
  let macroCards = '';
  if (p.showMacros !== false) {
    macroCards = `<div class="n-macros">${MACROS.map(([k, name, ic, col]) => {
      const v = t[k].value ?? 0, g = goals[k] || null, part = t[k].partial && es.length;
      let num, sub;
      if (g && mode === 'left') { const left = g - v; num = left >= 0 ? `${part ? '≤' : ''}${fmtNum(left, 0)}` : fmtNum(-left, 0); sub = left >= 0 ? `${name} übrig` : `${name} über Ziel`; }
      else { num = `${part ? '≥' : ''}${fmtNum(v, 0)}`; sub = g ? `${name} · Ziel ${g} g` : `${name} gegessen`; }
      return `<div class="card n-macro"><b class="tnum">${num}<small>g</small></b><span class="lbl">${esc(sub)}</span><span class="nring" role="img" aria-label="${esc(name)}: ${g ? `${Math.round(Math.min(9.99, v / g) * 100)} % des Ziels` : 'kein Ziel'}" style="width:66px;height:66px;color:${col}">${arc(g ? v / g : 0, 66, 6, col, { dashed: !g })}${icon(ic, 'width="22" height="22"')}</span></div>`;
    }).join('')}</div>`;
  }
  const partialN = es.filter(e => NUTRIENTS.slice(0, 4).some(n => e.food[n.k] == null)).length;
  return `${kcalCard}${macroCards}${partialN ? `<p class="tiny" style="margin-top:8px">${partialN} ${partialN === 1 ? 'Eintrag' : 'Einträge'} mit unbekannten Werten – Summen sind Mindestwerte (≥), Restwerte Höchstwerte (≤).</p>` : ''}`;
}
