// Leichte Einstiege der Trainings-Extras: aktueller Trainingsort, Kacheln im Trainings-Hub
// und Hinweis-Karten für „Heute“ (Plateau, Balance, Kraftziel). Die großen Ansichten liegen in tools.js/skills.js.
import { icon, esc, openSheet, toast } from '../ui.js';
import { store } from '../store.js';
import { app, vname, profile, sessions, activities } from '../app.js';
import { localDate, daysBetween, parseLocalDate } from '../core/util.js';
import { substitutes, EQUIPMENT_NAMES } from '../core/plan.js';
import { resolvePlaces, PLACE_ICONS } from '../core/workouts.js';
import { balanceCheck, detectPlateaus, goalForecast } from '../core/insights.js';
import { w } from './common.js';

// ------------------------------------------------------------------ Trainingsorte (meta „places“)
export function placesState() { return resolvePlaces(store.meta('places', null), profile() || {}); }
export function savePlaces(list, active) { store.setMeta('places', { list, active }); }
export function setActivePlace(id) { const st = placesState(); savePlaces(st.list, id); }
export const placeIcon = p => PLACE_ICONS[p?.id] || 'pin';

export function eqSummary(eq = []) {
  const names = eq.filter(e => e !== 'bodyweight').map(e => EQUIPMENT_NAMES[e] || e);
  if (!names.length) return 'Nur Körpergewicht';
  return names.length > 4 ? `${names.slice(0, 3).join(', ')} +${names.length - 3}` : names.join(', ');
}

/** Ort wechseln mit einem Tipp. */
export function placeSheet(onDone) {
  const st = placesState();
  const s = openSheet(`<p class="small muted" style="margin-bottom:8px">Beim Start eines Plantags werden Übungen ohne passende Ausrüstung ersetzt – du siehst vorher eine Vorschau.</p>
    <div class="list">${st.list.map(p => `<button class="li" data-place="${esc(p.id)}" aria-pressed="${p.id === st.active}"><span class="thumb">${icon(placeIcon(p))}</span><span class="grow"><span class="ttl">${esc(p.name)}</span><br><span class="sub">${esc(eqSummary(p.equipment))}</span></span>${p.id === st.active ? `<span class="pill acc">Aktiv</span>` : ''}</button>`).join('')}</div>
    <a class="btn ghost block" href="#orte" data-manage style="margin-top:12px">${icon('settings')}Orte &amp; Ausrüstung verwalten</a>`, { title: 'Wo trainierst du?' });
  s.el.onclick = e => {
    const b = e.target.closest('[data-place]');
    if (b) { setActivePlace(b.dataset.place); s.close(); toast(`Ort: ${placesState().place.name}`, { type: 'ok' }); onDone && onDone(); return; }
    if (e.target.closest('[data-manage]')) s.close();
  };
}

// ------------------------------------------------------------------ Trainings-Hub
/** Kacheln + Ort-Chip für den Trainings-Hub (Aktionen: xplace, xsurprise). */
export function trainingExtras() {
  const st = placesState();
  const goals = store.meta('strengthGoals', []) || [];
  const tiles = [
    ['#timer', 'timer', 'Intervall-Timer', 'Tabata, EMOM, HIIT'],
    ['xsurprise', 'spark', 'Überraschung', 'Zeit + Ziel → los'],
    ['#skills', 'flag', 'Skill-Wege', 'Klimmzug, Handstand …'],
    ['#ziele', 'trophy', 'Kraftziele', goals.length ? `${goals.length} ${goals.length === 1 ? 'Ziel' : 'Ziele'}` : 'Mit Prognose'],
    ['#cooldown', 'body', 'Cooldown', 'Dehnen danach'],
    ['#monat', 'calendar', 'Monatsziele', 'Wechselnde Abzeichen']
  ];
  return `<section class="xr-hub" aria-label="Trainings-Extras"><div class="row between nowrap"><h2>Extras</h2>
      <button class="chip" data-act="xplace" aria-label="Trainingsort: ${esc(st.place.name)} – wechseln">${icon(placeIcon(st.place), 'width="16" height="16"')}${esc(st.place.name)}${icon('down', 'width="14" height="14"')}</button></div>
    <div class="xr-tiles">${tiles.map(([h, ic, t, d]) => h.startsWith('#')
      ? `<a class="tile link" href="${h}">${icon(ic)}<b>${t}</b><span>${esc(d)}</span></a>`
      : `<button class="tile link" data-act="${h}">${icon(ic)}<b>${t}</b><span>${esc(d)}</span></button>`).join('')}</div></section>`;
}

// ------------------------------------------------------------------ Hinweis-Karten für „Heute“
const HIDE_DAYS = 14;
const dismissedMap = () => store.meta('dismissedHints', {}) || {};
const isHidden = k => { const d = dismissedMap()[k]; return !!d && daysBetween(d, localDate()) < HIDE_DAYS; };

export function dismissHint(k) {
  const t = localDate(), d = { ...dismissedMap(), [k]: t };
  for (const [kk, v] of Object.entries(d)) if (daysBetween(v, t) > 90) delete d[kk];
  store.setMeta('dismissedHints', d);
}

const fmtDate = s => parseLocalDate(s).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' });
const metricText = (p) => p.metric === 'e1rm' ? `geschätztes 1RM ${w(p.best)}` : p.metric === 'sec' ? `${Math.round(p.best)} s` : `${Math.round(p.best)} Wdh.`;

/** Alle aktuellen Hinweise (Plateau, Balance, Kraftziele), ausgeblendete herausgefiltert. */
let hintMemo = null; // je Datenstand und Tag (Plateau-/Balance-Prüfung über alle Trainings ist teuer)
export function collectHints() {
  if (!app.byId.size) return [];
  const key = [localDate(), app.byId.size, ...['sessions', 'activities', 'meta', 'myexercises'].map(c => store.rev(c))].join('|');
  if (hintMemo?.key === key) return hintMemo.val.slice();
  const val = collectHintsNow();
  hintMemo = { key, val };
  return val.slice();
}
function collectHintsNow() {
  const ss = sessions(), t = localDate(), byId = app.byId, prof = profile() || {};
  const out = [];
  for (const p of detectPlateaus(ss, byId, { today: t, catalog: app.catalog, substitutesFn: (v, c) => substitutes(v, c, prof, { limit: 8 }) })) {
    out.push({ key: `plateau:${p.variant_id}:${p.since}`, ic: 'flag', kicker: 'PLATEAU',
      title: `Seit ${p.weeks} Wochen kein Fortschritt bei ${vname(p.variant_id)}`,
      text: `Bestwert (${metricText(p)}) vom ${fmtDate(p.since)}, seitdem ${p.sessionsSince} Einheiten ohne neuen Bestwert.`,
      tips: p.tips, links: [[`#ex-${p.variant_id}`, vname(p.variant_id)], ...p.alternatives.map(a => [`#ex-${a}`, vname(a)])] });
  }
  const bal = balanceCheck(ss, byId, { today: t, activities: activities() });
  for (const h of bal.hints) out.push({ key: `balance:${h.id}`, ic: 'body', kicker: 'BALANCE · 4 WOCHEN', title: h.title, text: h.text, tips: [h.tip], links: [['#analysis', 'Muskelkarte ansehen']] });
  for (const g of store.meta('strengthGoals', []) || []) {
    const f = goalForecast(g, ss, byId, { today: t });
    const name = `${vname(g.variant_id)} ${w(g.target_kg)}${(g.target_reps || 1) > 1 ? ` × ${g.target_reps}` : ''}`;
    if (f.status === 'achieved') out.push({ key: `goal:${g.id}:achieved`, ic: 'trophy', kicker: 'KRAFTZIEL', title: `Ziel erreicht: ${name}`, text: `Am ${fmtDate(f.achieved.date)} mit ${w(f.achieved.weight_kg)} × ${f.achieved.reps}. Zeit für ein neues Ziel?`, tips: [], links: [['#ziele', 'Kraftziele']] });
    else if (f.status === 'on_track') out.push({ key: `goal:${g.id}:on_track`, ic: 'trophy', kicker: 'KRAFTZIEL', title: `Auf Kurs: ${name}`, text: `Beim aktuellen Tempo (+${String(f.trendPerWeek).replace('.', ',')} kg e1RM pro Woche) etwa am ${fmtDate(f.eta)} – vor deiner Frist.`, tips: [], links: [['#ziele', 'Prognose ansehen']] });
    else if (f.status === 'behind' || f.status === 'stalled') out.push({ key: `goal:${g.id}:${f.status}`, ic: 'trophy', kicker: 'KRAFTZIEL', title: `${name}: ${f.status === 'stalled' ? 'Trend stagniert' : 'Tempo reicht noch nicht'}`, text: f.status === 'stalled' ? 'Dein geschätztes 1RM steigt seit einigen Wochen nicht. Ein Wechsel des Wiederholungsbereichs oder eine Entlastungswoche kann helfen.' : `Beim aktuellen Tempo wird es etwa der ${fmtDate(f.eta)} – nach deiner Frist.`, tips: [], links: [['#ziele', 'Prognose ansehen']] });
  }
  return out.filter(h => !isHidden(h.key));
}

/** Höchstens `max` Hinweis-Karten (Aktionen: hintmore, hintx). */
export function hintCards(max = 2) {
  let list = [];
  try { list = collectHints().slice(0, max); } catch (e) { console.warn('Hinweise', e); return ''; }
  if (!list.length) return '';
  return `<div class="stack xr-hints">${list.map(h => `<article class="card xr-hint"><div class="row between nowrap"><p class="kicker">${icon(h.ic, 'width="13" height="13" style="vertical-align:-2px"')} ${esc(h.kicker)}</p><button class="btn icon small ghost" data-act="hintx" data-k="${esc(h.key)}" aria-label="Hinweis ausblenden">${icon('x')}</button></div>
      <h3 style="margin-top:4px">${esc(h.title)}</h3><p class="small muted" style="margin-top:4px">${esc(h.text)}</p>
      ${h.tips[0] ? `<p class="small" style="margin-top:6px">${esc(h.tips[0])}</p>` : ''}
      <div class="row" style="margin-top:8px">${h.tips.length > 1 ? `<button class="btn small" data-act="hintmore" data-k="${esc(h.key)}">Vorschläge</button>` : ''}${h.links[0] ? `<a class="btn small ghost" href="${h.links[0][0]}">${esc(h.links[0][1])}</a>` : ''}</div></article>`).join('')}</div>`;
}

export function hintSheet(key) {
  const h = collectHints().find(x => x.key === key); if (!h) return;
  const s = openSheet(`<p class="small muted">${esc(h.text)}</p>
    <ul class="xr-tips">${h.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
    ${h.links.length ? `<div class="row" style="margin-top:12px">${h.links.map(([href, l]) => `<a class="btn small" href="${href}" data-l>${esc(l)}</a>`).join('')}</div>` : ''}
    <p class="tiny" style="margin-top:12px">Hinweis aus deinem Trainingsprotokoll – keine Diagnose. Bei Schmerzen oder Beschwerden lass dich ärztlich beraten.</p>`, { title: h.title });
  s.el.onclick = e => { if (e.target.closest('[data-l]')) s.close(); };
}
