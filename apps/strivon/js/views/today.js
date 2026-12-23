// Heute & individuelles Dashboard (Kap. 6) und Kalender (Kap. 33).
import { startPathCard, startPathSheet } from './startpath.js';
import { icon, esc, bars, ring, openSheet, toast, confirmDialog } from '../ui.js';
import { store } from '../store.js';
import { cap } from '../platform.js';
import { app, prefs, setPrefs, plan, plannedFor, schedule, setSchedule, activeSession, doneSessions, activities, greeting, mod, DAYTYPE_ICON, V } from '../app.js';
import { localDate, addDays, startOfWeek, weekdayMon0, WEEKDAYS, WEEKDAYS_LONG, parseLocalDate, isoWeek } from '../core/util.js';
import { sessionSummary } from '../core/stats.js';
import { entriesFor, goalsFor, budgetFor, arc, ampel } from './nutri-overview.js';
import { totals, budgetFrac } from '../core/nutrition.js';
import { goalsSheet } from './goals.js';
import { streak, levelFor, totalXP } from '../core/xp.js';
import { fmtDuration } from '../core/units.js';
import { syncChip, bindSync, delegate } from './common.js';
import { hintCards, dismissHint, hintSheet } from './extras.js';
import { runPlanTodayCard, runPlanCalendarItems, hasRunSession } from './rungoal.js';
import { insightHint } from './insights.js';
import { weeklyCard } from './coachx.js';
import { healthTodaySlot, mountHealthToday } from './healthtoday.js';
import { erholungKarte, schritteKarte, monatsberichtHinweis, erholungHeute, stepGoal, metricsMap } from './gesundheitkarten.js';
import { registerStartCard } from '../core/startlayout.js';
import { startGrid, startGridNachZeichnen, mountStartGrid, wennFrei, startBearbeiten } from './startanpassen.js';
import './startkarten.js'; // weitere Karten (Wetter-Tipp …)
import { mitteilungenSlot, mountMitteilungenHinweis } from './mitteilungen.js';
import { liveStartSlot, mountLiveStart } from './motivation.js';
import { groupRow, bindGroups, progressGroup, bodyGroup, coachGroup } from './groups.js';
import { einnahmenAm, icsEinnahmen, hatErinnerung } from '../core/erinnerungen.js';
import { fotoFuer } from '../core/fotos.js';

/** Kompakte Startseite: nur das Wichtigste; Erholung, Trend und Serie lassen sich unter „Startseite anpassen“ zuschalten. */
const COMPACT = ['today', 'nutrition', 'week', 'quick'];
// Eingebaute Startseiten-Karten (Raster wie Widgets, Größen: s Klein 1×1, t Hoch 1×2, m Mittel 2×1, l Groß 2×2)
registerStartCard({ key: 'today', title: 'Heutige Einheit', icon: 'dumbbell', desc: 'Was heute ansteht – mit Start.', sizes: ['s', 'm', 'l'], size: 'm', render: s => todayCard(s) });
registerStartCard({ key: 'nutrition', title: 'Ernährung heute', icon: 'food', desc: 'Kalorien übrig und Makros.', sizes: ['s', 't', 'm', 'l'], size: 'm', render: s => nutritionCard(s) });
registerStartCard({ key: 'week', title: 'Diese Woche', icon: 'calendar', desc: 'Einheiten und aktive Minuten.', sizes: ['s', 'm', 'l'], size: 'm', render: s => weekCard(s) });
registerStartCard({ key: 'quick', title: 'Bereiche', icon: 'list', desc: 'Planen, Körper, Coach, Fortschritt.', sizes: ['m'], size: 'm', render: () => quickCard() });
registerStartCard({ key: 'recovery', title: 'Erholung', icon: 'heart', desc: 'Erholungs-Wert aus deinen Werten (Schätzung).', sizes: ['s', 'm'], size: 'm', default: false, render: s => (s === 's' ? erholungMini() : erholungKarte()) });
registerStartCard({ key: 'schritte', title: 'Schritte-Ziel', icon: 'run', desc: 'Schritte heute zum Tagesziel.', sizes: ['s', 'm'], size: 's', default: false, render: s => (s === 's' ? schritteMini() : schritteKarte()) });
registerStartCard({ key: 'trend', title: 'Langfristiger Trend', icon: 'route', desc: 'Einheiten pro Woche.', sizes: ['m', 'l'], size: 'm', default: false, render: s => trendCard(s) });
registerStartCard({ key: 'streak', title: 'Serie & Level', icon: 'flame', desc: 'Tage in Folge und Level.', sizes: ['s', 'm'], size: 's', default: false, render: s => streakCard(s) });
/** Einmalig: bestehende Startseiten auf die kompakte Auswahl kürzen (Wunsch: weniger, übersichtlicher). */
function compactOnce() {
  if (store.meta('dashKompakt', false)) return;
  const cur = prefs().dashboard || [];
  const next = COMPACT.filter(k => k === 'quick' || cur.includes(k) || k === 'today');
  setPrefs({ dashboard: next });
  store.setMeta('dashKompakt', true);
}

function minutesByDay(from, n) {
  const out = {};
  for (let i = 0; i < n; i++) out[addDays(from, i)] = null;
  for (const s of doneSessions()) if (s.date in out) out[s.date] = (out[s.date] || 0) + Math.round(sessionSummary(s, app.byId).duration_sec / 60);
  for (const a of activities()) if (a.date in out) out[a.date] = (out[a.date] || 0) + Math.round((a.duration_sec || 0) / 60);
  return out;
}

function todayCard(size = 'm') {
  if (size === 's') return todayMini();
  const t = localDate();
  const act = activeSession();
  if (act) return `<div class="card hero"><p class="kicker">LÄUFT</p><div class="row between" style="margin-top:6px"><div><h2>${esc(act.title)}</h2><p class="muted small tnum"><span data-tick="dur"></span></p></div><a class="btn primary" href="#session">${icon('play')}Fortsetzen</a></div></div>`;
  const p = plan();
  if (!p) return `<div class="card hero"><p class="kicker">HEUTE</p><h2 style="margin-top:6px">Noch kein Plan</h2><p class="muted" style="margin-top:6px">Erstelle deinen ersten Wochenplan oder starte eine freie Einheit.</p><div class="row" style="margin-top:14px"><a class="btn primary" href="#onboarding">Plan erstellen</a><button class="btn ghost" data-act="free">Freie Session</button></div></div>`;
  const pf = plannedFor(t);
  const doneToday = doneSessions().filter(s => s.date === t);
  if (doneToday.length && (!pf?.day || doneToday.some(s => s.plan_day_id === pf.day.id))) {
    const s = doneToday[0]; const sum = sessionSummary(s, app.byId);
    return `<div class="card hero"><p class="kicker">HEUTE ERLEDIGT</p><div class="row between" style="margin-top:6px"><div><h2>${esc(s.title)}</h2><p class="muted small">${fmtDuration(sum.duration_sec)} · ${sum.work_sets} Arbeitssätze</p></div><a class="btn" href="#hist-${esc(s.id)}">Ansehen</a></div></div>`;
  }
  if (!pf || pf.skipped) {
    const nextD = [1, 2, 3, 4, 5, 6, 7].map(i => addDays(t, i)).find(d => plannedFor(d)?.day);
    const nx = nextD ? plannedFor(nextD) : null;
    return `<div class="card hero"><p class="kicker">HEUTE</p><h2 style="margin-top:6px">${pf?.skipped ? 'Ausgelassen – ganz ohne Strafe' : 'Ruhetag'}</h2><p class="muted" style="margin-top:6px">${nx ? `Nächste Einheit: ${WEEKDAYS_LONG[weekdayMon0(nextD)]}${nx.time ? ` um ${esc(nx.time)} Uhr` : ''} – ${esc(nx.day.title)}` : 'Erholung gehört zum Plan.'}</p>
      <div class="row" style="margin-top:14px"><button class="btn ghost" data-act="free">Trotzdem trainieren</button>${mod('endurance') ? '<a class="btn ghost" href="#endurance-add">Aktivität erfassen</a>' : ''}</div></div>`;
  }
  const d = pf.day;
  const isStrength = d.type === 'strength' || d.type === 'mobility';
  return `<div class="card hero"><div class="row between"><p class="kicker">HEUTE${pf.time ? ` · ${esc(pf.time)} UHR` : ''}${pf.moved ? ' · VERSCHOBEN' : ''}</p><span class="pill">${icon('clock', 'width="13" height="13"')} ca. ${d.est_min} min</span></div>
    <div class="row between" style="margin-top:6px;align-items:flex-end"><div><h2>${esc(d.title)}</h2><p class="muted small" style="margin-top:4px">${isStrength ? `${d.exercises.length} Übungen · ${d.exercises.slice(0, 3).map(pe => esc(V(pe.variant_id)?.name || '')).join(', ')}${d.exercises.length > 3 ? ' …' : ''}` : esc(d.endurance.segments.map(s => s.label).join(' · '))}</p></div>
    </div>
    ${size === 'l' && isStrength ? `<ol class="sl-exlist">${d.exercises.slice(0, 8).map(pe => `<li><span>${esc(V(pe.variant_id)?.name || '')}</span><span class="tiny tnum">${pe.sets.filter(x => x.type === 'work').length} Sätze</span></li>`).join('')}${d.exercises.length > 8 ? `<li class="tiny">+ ${d.exercises.length - 8} weitere</li>` : ''}</ol>` : ''}
    <button class="linkbtn small" data-act="adjust" style="margin-top:10px">${icon('edit', 'width="14" height="14"')} Heute anpassen</button></div>`;
}
/** Klein (1×1): nur das Wichtigste; Antippen öffnet Training bzw. die laufende Einheit. */
function todayMini() {
  const t = localDate(), act = activeSession();
  const mini = (href, kicker, title, sub, cls = '') => `<a class="card link sl-mini ${cls}" href="${href}"><p class="kicker">${kicker}</p><b class="sl-big2">${esc(title)}</b><span class="tiny">${sub}</span></a>`;
  if (act) return mini('#session', 'LÄUFT', act.title, '<span data-tick="dur"></span>', 'hero');
  if (!plan()) return mini('#onboarding', 'HEUTE', 'Noch kein Plan', 'Plan erstellen');
  const pf = plannedFor(t);
  const done = doneSessions().filter(s => s.date === t);
  if (done.length && (!pf?.day || done.some(s => s.plan_day_id === pf.day.id))) return mini(`#hist-${esc(done[0].id)}`, 'ERLEDIGT', done[0].title, fmtDuration(sessionSummary(done[0], app.byId).duration_sec));
  if (!pf || pf.skipped) return mini('#training', 'HEUTE', pf?.skipped ? 'Ausgelassen' : 'Ruhetag', 'Erholung gehört dazu');
  return mini('#training', `HEUTE${pf.time ? ` · ${esc(pf.time)}` : ''}`, pf.day.title, `ca. ${pf.day.est_min} min`, 'hero');
}

/** Trainingszeiten je Wochentag + Ort. Ehrlich: keine automatische Standort-Erkennung in dieser Version. */
export function scheduleSheet() {
  const p = plan(); const sc = schedule();
  const days = p ? [...p.days].sort((a, b) => a.weekday - b.weekday) : [];
  const sh = openSheet(`<form class="stack">
    <p class="small muted">Wann gehst du trainieren? Die Zeiten erscheinen auf „Heute“, im Kalender und in der Kalenderdatei (ICS) mit Erinnerung – so meldet sich dein Handy-Kalender rechtzeitig.</p>
    ${days.length ? days.map(d => `<label class="row between nowrap card tight"><span class="grow"><b>${WEEKDAYS_LONG[d.weekday]}</b><br><span class="small muted">${esc(d.title)} · ca. ${d.est_min} min</span></span><input class="input" type="time" step="300" name="t${d.weekday}" value="${esc(sc.times[d.weekday] || '')}" style="width:130px" aria-label="Uhrzeit ${WEEKDAYS_LONG[d.weekday]}"></label>`).join('') : '<p class="note">Noch kein Plan – erstelle zuerst einen Wochenplan.</p>'}
    <div class="row"><button type="button" class="btn small ghost" data-all>Erste Zeit für alle Tage übernehmen</button></div>
    <label class="field"><span>Trainingsort (optional, z. B. Name deines Studios)</span><input class="input" name="place" maxlength="80" value="${esc(sc.place)}" placeholder="z. B. Studio Innenstadt"></label>
    <label class="field"><span>Erinnerung in der Kalenderdatei</span><select class="input" name="remind">${[[0, 'keine'], [15, '15 min vorher'], [30, '30 min vorher'], [60, '1 h vorher'], [120, '2 h vorher']].map(([v, l]) => `<option value="${v}" ${sc.remindMin === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <p class="tiny">Ehrlicher Hinweis: Eine automatische Anpassung über deinen Standort (z. B. „im Studio angekommen“) und Push-Erinnerungen braucht die spätere App-/Server-Version. Hier speicherst du die Zeiten selbst; der Ort ist nur ein Text für den Kalender.</p>
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn ghost" data-close>Abbrechen</button><button class="btn primary">Speichern</button></div></form>`, { title: 'Trainingszeiten' });
  const f = sh.el.querySelector('form');
  sh.el.querySelector('[data-all]')?.addEventListener('click', () => { const ins = [...f.querySelectorAll('input[type=time]')]; const v = ins.find(i => i.value)?.value; if (v) ins.forEach(i => { i.value = v; }); });
  f.addEventListener('submit', e => {
    e.preventDefault();
    const times = {};
    for (const i of f.querySelectorAll('input[type=time]')) if (/^\d{2}:\d{2}$/.test(i.value)) times[i.name.slice(1)] = i.value;
    setSchedule({ times, place: f.place.value.trim().slice(0, 80), remindMin: Number(f.remind.value) || 0 });
    sh.close(); toast('Trainingszeiten gespeichert.', { type: 'ok' });
  });
}

function weekCard(size = 'm') {
  const t = localDate(), ws = startOfWeek(t);
  const mins = minutesByDay(ws, 7);
  const items = Object.keys(mins).map((d, i) => {
    const planned = plannedFor(d)?.day;
    const future = d > t;
    const v = mins[d];
    return { label: WEEKDAYS[i], value: future ? (planned ? planned.est_min : 0) : v, plan: future && !!planned, cls: d === t ? 'today' : '', title: future ? (planned ? `geplant: ${planned.title} (${planned.est_min} min)` : 'frei') : v == null ? 'keine Aktivität' : `${v} min` };
  });
  const doneMin = Object.values(mins).reduce((a, b) => a + (b || 0), 0);
  const nDone = doneSessions().filter(s => s.date >= ws).length + activities().filter(a => a.date >= ws).length;
  const nPlan = plan()?.days.length || 0;
  if (size === 's') return `<a class="card link sl-mini" href="#calendar"><p class="kicker">KW ${isoWeek(t)}</p><b class="sl-big tnum">${nDone}${nPlan ? `<small class="muted"> / ${nPlan}</small>` : ''}</b><span class="tiny">Einheiten · ${doneMin} min aktiv</span></a>`;
  return `<div class="card"><div class="row between"><h3>Diese Woche</h3><span class="small muted">KW ${isoWeek(t)}</span></div>
    <div class="row" style="margin:10px 0 12px;gap:22px"><div class="metric"><b>${nDone}${nPlan ? `<span class="muted" style="font-size:15px"> / ${nPlan}</span>` : ''}</b><span>Einheiten</span></div><div class="metric"><b>${doneMin}</b><span>aktive Minuten</span></div></div>
    ${bars(items, { height: size === 'l' ? 170 : 90 })}<p class="tiny" style="margin-top:8px">Gefüllt = erfasst · grau = geplant · schraffiert = keine Daten</p></div>`;
}

/** Ernährung kompakt: Kalorienring + drei Makro-Balken. Nur Anzeige – geöffnet wird „Essen“ über die untere Leiste. */
const MACRO_BARS = [['protein', 'Protein', 'var(--m-protein)'], ['carbs', 'Kohlenhydrate', 'var(--m-carbs)'], ['fat', 'Fett', 'var(--m-fat)']];
function nutritionCard(size = 'm') {
  if (!mod('nutrition')) return '';
  const p0 = prefs();
  if (!p0.showEnergy && !p0.showMacros) return '';
  const p = size === 's' ? { ...p0, showMacros: p0.showEnergy === false } : p0; // Klein: nur der Ring
  const d = localDate(), es = entriesFor(d), t = totals(es), g = goalsFor(d);
  // Ring und „übrig“ relativ zum Budget (Ziel + Bewegung, nie doppelt); drüber = rot, gesperrt wird nichts.
  const b = g.kcal ? budgetFor(d, g, { deficit: false }) : null;
  const kcal = t.kcal.value ?? 0, gk = b?.budget || g.kcal || null, frac = budgetFrac(kcal, gk);
  const kcalTxt = gk ? (kcal <= gk ? `<b class="tnum">${fmtInt(gk - kcal)}</b><span>kcal übrig</span>` : `<b class="tnum">${fmtInt(kcal - gk)}</b><span>kcal drüber</span>`) : `<b class="tnum">${fmtInt(kcal)}</b><span>kcal gegessen</span>`;
  const plus = b?.credited > 0 ? `<p class="td-nplus tnum">${fmtInt(b.goal)} Ziel + ${fmtInt(b.credited)} Bewegung = <b>${fmtInt(b.budget)}</b> heute</p>` : '';
  const extra = size === 'l' ? nutriExtra(d, es, p0) : '';
  return `<section class="card td-nutri td-${size}" aria-label="Ernährung heute"><div class="td-nlink">
      ${p.showEnergy !== false ? `<span class="nring td-nring" role="img" aria-label="${gk ? `${Math.round(Math.min(9.99, frac) * 100)} % ${b?.credited > 0 ? 'des Budgets (Ziel + Bewegung)' : 'des Kalorienziels'}` : 'kein Kalorienziel'}">${arc(frac, 64, 7, ampel(frac))}<span class="td-nk">${kcalTxt}</span></span>` : ''}
      ${p.showMacros !== false ? `<span class="td-macros">${MACRO_BARS.map(([k, n, col]) => { const v = t[k].value ?? 0, gm = g[k] || null; return `<span class="td-m"><span class="row between nowrap"><span>${n}</span><span class="tnum">${fmtInt(v)}${gm ? ` / ${gm}` : ''} g</span></span><span class="hbar"><i style="width:${gm ? Math.round(Math.min(1, v / gm) * 100) : 0}%;background:${col}"></i></span></span>`; }).join('')}</span>` : ''}
    </div>
    ${p.showEnergy !== false && size !== 's' ? plus : ''}${extra}
    ${gk ? '' : '<div class="row" style="margin-top:10px"><button class="linkbtn small" data-act="ngoals">Ziel festlegen</button></div>'}</section>`;
}
/** Groß: zusätzlich Wasser und Einträge des Tages. */
function nutriExtra(d, es, p) {
  const w = store.get('metrics', d)?.water_ml || 0, wg = p.waterGoal || 2000;
  return `<div class="td-nextra">${p.water !== false ? `<span class="td-m"><span class="row between nowrap"><span>Wasser</span><span class="tnum">${fmtInt(w)} / ${fmtInt(wg)} ml</span></span><span class="hbar"><i style="width:${Math.round(Math.min(1, w / wg) * 100)}%;background:var(--info)"></i></span></span>` : ''}
    <a class="linkbtn small" href="#nutrition">${es.length ? `${es.length} ${es.length === 1 ? 'Eintrag' : 'Einträge'} heute ansehen` : 'Erste Mahlzeit eintragen'}</a></div>`;
}
const fmtInt = v => Math.round(v).toLocaleString('de-DE');

/** Klein (1×1) für Erholung und Schritte (Mittel: Karten aus gesundheitkarten.js). */
function erholungMini() {
  if (!mod('health')) return '';
  const r = erholungHeute(); if (r.status === 'off') return '';
  if (r.status !== 'ok') return `<a class="card link sl-mini" href="#erholung"><p class="kicker">ERHOLUNG</p><b class="sl-big">–</b><span class="tiny">Werte fehlen</span></a>`;
  return `<a class="card link sl-mini" href="#erholung"><p class="kicker">ERHOLUNG</p>${ring(r.score / 100, { size: 54, stroke: 6, label: String(r.score), title: `Erholung ${r.score} von 100` })}<span class="tiny">${esc(r.empfehlung.titel)}</span></a>`;
}
function schritteMini() {
  if (!mod('health')) return '';
  const ziel = stepGoal(), v = metricsMap()[localDate()]?.steps, has = v != null && Number.isFinite(Number(v));
  return `<a class="card link sl-mini" href="#schritte"><p class="kicker">SCHRITTE</p>${ring(has ? v / ziel : null, { size: 54, stroke: 6, label: has ? `${Math.min(999, Math.round(v / ziel * 100))}%` : '–', title: has ? `${fmtInt(v)} von ${fmtInt(ziel)} Schritten` : 'Heute noch keine Schritte' })}<span class="tiny tnum">${has ? fmtInt(v) : '–'} / ${fmtInt(ziel)}</span></a>`;
}

/** Planen: Kalender, Zeiten, Laufziel, Ausdauer. */
function planGroup() {
  return {
    key: 'planen', icon: 'calendar', title: 'Planen', items: () => [
      { href: '#calendar', icon: 'calendar', title: 'Kalender', sub: 'Training und Nahrungsergänzung' },
      { run: () => scheduleSheet(), icon: 'clock', title: 'Trainingszeiten', sub: Object.keys(schedule().times).length ? 'Zeiten je Wochentag ändern' : 'Noch nicht festgelegt' },
      { href: '#laufziel', icon: 'run', title: 'Laufziel', sub: store.meta('runPlan', null)?.weeks ? 'Plan aktiv · Fortschritt' : 'z. B. 10 km bis zu einem Datum' },
      mod('endurance') && { href: '#endurance', icon: 'bolt', title: 'Ausdauer', sub: 'Aktivitäten und Wettkampfplan' }
    ]
  };
}
const homeGroups = () => [planGroup(), bodyGroup(), coachGroup(), progressGroup()];
function quickCard() { return groupRow(homeGroups(), 'Bereiche'); }

function trendCard(size = 'm') {
  const t = localDate(), ws = startOfWeek(t);
  const weeks = [];
  for (let i = size === 'l' ? 15 : 7; i >= 0; i--) {
    const from = addDays(ws, -7 * i), to = addDays(from, 6);
    const n = doneSessions().filter(s => s.date >= from && s.date <= to).length + activities().filter(a => a.date >= from && a.date <= to).length;
    weeks.push({ label: `KW${isoWeek(from)}`, value: n, title: `${n} Einheiten`, cls: i === 0 ? 'today' : '' });
  }
  return `<div class="card"><div class="row between"><h3>Langfristiger Trend</h3><span class="small muted">Einheiten pro Woche</span></div><div style="margin-top:12px">${bars(weeks, { height: size === 'l' ? 170 : 80 })}</div></div>`;
}

/** Serie als kleiner Chip oben rechts (nur mit Gamification und ab 1 Tag). */
/** Foto-Kopf (Monolith): drei Kennzahlen und – wenn heute etwas ansteht – die weiße Start-Pill. */
function monoStats() {
  const t = localDate(), p = plan(), ws = startOfWeek(t);
  const pf = p ? plannedFor(t) : null;
  const week = doneSessions().filter(x => x.date >= ws).length + activities().filter(a => a.date >= ws).length;
  const cell = (b, l, href) => `<${href ? `a href="${href}"` : 'div'} class="mono-stat"><b class="tnum">${b}</b><span>${l}</span></${href ? 'a' : 'div'}>`;
  const cells = [cell(pf?.day && !pf.skipped ? `${pf.day.est_min}<small> min</small>` : '–', pf?.day && !pf.skipped ? 'Heute' : 'Ruhetag'),
    cell(`${week}<small>${p ? ` / ${p.days.length}` : ''}</small>`, 'Diese Woche')];
  if (mod('gamification')) {
    const st = streak({ activeDays: [...new Set([...doneSessions().map(x => x.date), ...activities().map(a => a.date)])], plannedWeekdays: p ? p.days.map(d => d.weekday) : [], pauses: store.meta('pauses', []) });
    cells.push(cell(st.days, st.days === 1 ? 'Tag Serie' : 'Tage Serie', '#progress'));
  } else {
    // Wie beim Essen: was noch übrig ist (Budget = Ziel + Bewegung), drüber als „kcal drüber“; ohne Ziel das Gegessene
    const kcal = Math.round(totals(entriesFor(t)).kcal.value || 0), g = goalsFor(t);
    const gk = g.kcal ? Math.round(budgetFor(t, g, { deficit: false })?.budget || g.kcal) : 0;
    cells.push(gk ? cell(fmtInt(Math.abs(gk - kcal)), kcal <= gk ? 'kcal übrig' : 'kcal drüber') : cell(kcal, 'kcal gegessen'));
  }
  return `<div class="mono-stats">${cells.join('')}</div>`;
}
function monoPill() {
  const act = activeSession();
  if (act) return `<a class="btn xl mono-pill" href="#session">${icon('play')}Fortsetzen</a>`;
  const t = localDate(), pf = plan() ? plannedFor(t) : null;
  if (!pf?.day || pf.skipped || doneSessions().some(x => x.date === t && x.plan_day_id === pf.day.id)) return '';
  const d = pf.day;
  return d.type === 'strength' || d.type === 'mobility'
    ? `<button class="btn xl mono-pill" data-act="start" data-day="${esc(d.id)}">${icon('play')}${esc(d.title)} starten</button>`
    : `<a class="btn xl mono-pill" href="#endurance-add">${icon('plus')}${esc(d.title)} erfassen</a>`;
}

function streakCard(size = 'm') {
  if (!mod('gamification')) return '';
  const p = plan();
  const s = streak({ activeDays: [...new Set([...doneSessions().map(x => x.date), ...activities().map(a => a.date)])], plannedWeekdays: p ? p.days.map(d => d.weekday) : [], pauses: store.meta('pauses', []) });
  const xp = totalXP(store.all('xp')); const L = levelFor(xp);
  if (size === 's') return `<a class="card link sl-mini" href="#progress"><p class="kicker">SERIE</p><b class="sl-big tnum">${s.days}</b><span class="tiny">${s.days === 1 ? 'Tag' : 'Tage'} · Level ${L.level}</span></a>`;
  return `<a class="card link" href="#progress"><div class="row between"><div class="metric"><b>${s.days} ${s.days === 1 ? 'Tag' : 'Tage'}</b><span>Serie (Ruhetage zählen)</span></div><div class="metric" style="text-align:right"><b>Level ${L.level}</b><span>${xp} XP</span></div></div><div class="hbar" style="margin-top:12px"><i style="width:${Math.round(L.progress * 100)}%"></i></div></a>`;
}

export function today(el) {
  compactOnce();
  const name = store.meta('social', {})?.display_name || store.meta('account', null)?.name || cap.server?.user?.name || '';
  const draw = () => {
    const sc = store.status.mode === 'cloud' && !store.status.pending && !store.status.loading && store.status.online !== false ? '' : syncChip(); // nur bei Problemen
    const foto = fotoFuer('today');
    el.innerHTML = `<header class="mono-head home-mono"><img class="mono-img" src="${foto.src}" alt="${esc(foto.alt)}" decoding="async">
      <div class="mono-top">${sc ? `<div>${sc}</div>` : '<span></span>'}<a class="mono-round" href="#profile" aria-label="Profil und Einstellungen">${name ? esc(name.trim()[0].toUpperCase()) : icon('user')}</a></div>
      <div class="mono-body"><p class="mono-label">${new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</p><h1 class="mono-h">${greeting()}${name ? `,<br>${esc(name)}` : '.'}</h1>${monoStats()}${monoPill()}</div></header>
      <div class="stack">${startPathCard()}${mitteilungenSlot()}${liveStartSlot()}${healthTodaySlot()}${weeklyCard()}${monatsberichtHinweis()}${runPlanTodayCard() + (hintCards(1) || insightHint())}${startGrid()}</div>`;
    startGridNachZeichnen(el); // Raster-Positionen, Bearbeiten-Modus, Hintergrundbild
  };
  draw();
  const offSync = bindSync(el);
  const offHealth = mountHealthToday(el);
  const offMt = mountMitteilungenHinweis(el);
  const offLive = mountLiveStart(el); // Freunde, die gerade trainieren (Anfeuern 👍)
  const offGroups = bindGroups(el, homeGroups);
  const offStore = store.on(c => { if (['sessions', 'meta', 'foodlog', 'metrics', 'activities', 'xp', '*'].includes(c)) wennFrei(draw); });
  const offGrid = mountStartGrid(el, draw);
  const off = delegate(el, {
    ngoals: () => goalsSheet(),
    free: () => import('./session.js').then(m => m.startFree()),
    start: b => import('./tools.js').then(m => m.startDayAtPlace(b.dataset.day)),
    hintx: b => dismissHint(b.dataset.k),
    hintmore: b => hintSheet(b.dataset.k),
    adjust: () => adjustSheet(),
    edit: () => startBearbeiten(el),
    startpath: () => startPathSheet()
  });
  const onBurn = () => { const old = el.querySelector('.td-nutri'); if (old) old.outerHTML = nutritionCard(old.closest('.sl-cell')?.dataset.s || 'm') || '<span hidden></span>'; };
  document.addEventListener('strivon:bewegung', onBurn);
  return () => { off(); offStore(); offGrid(); offSync(); offHealth(); offMt(); offLive(); offGroups(); document.removeEventListener('strivon:bewegung', onBurn); };
}

/** „Heute anpassen“: kürzer, verschieben, auslassen, Zeiten – ein Fenster statt vier Knöpfe. */
function adjustSheet() {
  const s = openSheet(`<div class="list grp-list">
    <button class="li" data-a="short"><span class="thumb">${icon('timer')}</span><span class="grow"><span class="ttl">Weniger Zeit</span><br><span class="sub">Kürzer trainieren, der Kern bleibt</span></span>${icon('right')}</button>
    <button class="li" data-a="move"><span class="thumb">${icon('calendar')}</span><span class="grow"><span class="ttl">Auf morgen verschieben</span></span>${icon('right')}</button>
    <button class="li" data-a="skip"><span class="thumb">${icon('x')}</span><span class="grow"><span class="ttl">Heute auslassen</span><br><span class="sub">Ohne Strafe</span></span>${icon('right')}</button>
    <button class="li" data-a="times"><span class="thumb">${icon('clock')}</span><span class="grow"><span class="ttl">Trainingszeiten</span><br><span class="sub">Uhrzeit je Wochentag</span></span>${icon('right')}</button></div>`, { title: 'Heute anpassen' });
  s.el.addEventListener('click', e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    s.close();
    ({ short: shortSheet, times: scheduleSheet, skip: skipToday, move: moveToday })[a]();
  });
}

async function skipToday() {
  if (!await confirmDialog('Die heutige Einheit wird ausgelassen. Es gibt keine Strafe und sie wird nicht automatisch nachgeholt.', { ok: 'Auslassen' })) return;
  const ov = { ...store.meta('overrides', {}) }; ov[localDate()] = { skip: true, reason: 'ausgelassen', at: new Date().toISOString() };
  store.setMeta('overrides', ov); toast('Ausgelassen. Morgen geht es normal weiter.');
}

function moveToday() {
  const t = localDate(), pf = plannedFor(t); if (!pf?.day) return;
  const ov = { ...store.meta('overrides', {}) };
  ov[t] = { skip: true, reason: 'verschoben auf morgen' };
  ov[addDays(t, 1)] = { day_id: pf.day.id, from: t };
  store.setMeta('overrides', ov); toast('Auf morgen verschoben. Ein ggf. geplanter Tag morgen wird dadurch ersetzt – im Kalender änderbar.');
}

function shortSheet() {
  const pf = plannedFor(localDate()); if (!pf?.day) return;
  const s = openSheet(`<p class="muted">Wie viel Zeit hast du heute? STRIVON kürzt nachvollziehbar: optionale Übungen zuerst, dann Sätze – der Kern bleibt.</p>
    <div class="chips" style="margin-top:14px">${[15, 20, 30, 40].filter(m => m < pf.day.budget_min).map(m => `<button class="chip" data-m="${m}">${m} min</button>`).join('')}</div><div id="sh-prev" style="margin-top:14px"></div>`, { title: 'Weniger Zeit' });
  s.el.onclick = async e => {
    const b = e.target.closest('[data-m]');
    if (b) {
      const { shortenDay } = await import('../core/plan.js');
      const r = shortenDay(pf.day, Number(b.dataset.m), app.catalog);
      s.el.querySelector('#sh-prev').innerHTML = `<div class="proposal"><b>Vorschau: ${esc(r.day.title)} · ca. ${r.day.est_min} min</b><ul class="small muted">${r.tradeoffs.map(t => `<li>${esc(t)}</li>`).join('') || '<li>Keine Kürzung nötig.</li>'}</ul>
        <div class="list">${r.day.exercises.map(pe => `<div class="li" style="cursor:default;min-height:40px"><span class="grow small">${esc(V(pe.variant_id)?.name)}</span><span class="small muted">${pe.sets.filter(x => x.type === 'work').length} Sätze</span></div>`).join('')}</div>
        <button class="btn primary" data-go>${icon('play')}So starten</button><p class="tiny">Gilt nur für heute; dein Plan bleibt unverändert.</p></div>`;
      s.el.querySelector('[data-go]').onclick = () => { s.close(); import('./session.js').then(m => m.startFromDay(r.day, 'Gekürzt auf ' + b.dataset.m + ' min')); };
    }
  };
}

// ------------------------------------------------------------------ Kalender
export function calendar(el) {
  let cur = localDate().slice(0, 7), sel = localDate();
  const draw = () => {
    const first = parseLocalDate(cur + '-01');
    const start = addDays(cur + '-01', -((first.getDay() + 6) % 7));
    const t = localDate();
    const days = [];
    for (let i = 0; i < 42; i++) days.push(addDays(start, i));
    const sessByDate = new Map(); for (const s of doneSessions()) (sessByDate.get(s.date) || sessByDate.set(s.date, []).get(s.date)).push(s);
    const actByDate = new Map(); for (const a of activities()) (actByDate.get(a.date) || actByDate.set(a.date, []).get(a.date)).push(a);
    const cell = d => {
      const pf = plannedFor(d); const ds = sessByDate.get(d) || [], da = actByDate.get(d) || [];
      const dots = [...ds.map(() => '<i></i>'), ...da.map(() => '<i class="end"></i>'), pf?.day && !ds.length && !da.length && d >= t ? '<i class="plan"></i>' : '', !da.length && d >= t && hasRunSession(d) ? '<i class="plan rg-dot"></i>' : '', d <= t && store.get('metrics', d)?.supps?.length ? '<i style="background:var(--warn)"></i>' : ''].join('');
      return `<button data-d="${d}" class="${d.slice(0, 7) !== cur ? 'out' : ''} ${d === t ? 'today' : ''}" aria-pressed="${d === sel}" aria-label="${parseLocalDate(d).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}${pf?.day ? ', geplant: ' + pf.day.title : ''}${ds.length ? ', ' + ds.length + ' Training' : ''}"><span>${Number(d.slice(8))}</span><span class="dots">${dots}</span></button>`;
    };
    const pf = plannedFor(sel);
    const supps = einnahmenAm(store.meta('supplements', []) || [], sel, store.get('metrics', sel)?.supps);
    el.innerHTML = `<header class="pagehead"><div><h1>Kalender</h1><p>Training, Ausdauer und Nahrungsergänzung</p></div><div class="row"><button class="btn small" data-act="times">${icon('clock')}Trainingszeiten</button><button class="btn small ghost" data-act="ics">${icon('download')}Kalenderdatei (ICS)</button></div></header>
      <div class="grid2"><div class="card"><div class="row between" style="margin-bottom:10px"><button class="btn icon small ghost" data-act="prev" aria-label="Vorheriger Monat">${icon('left')}</button><h3>${first.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}</h3><button class="btn icon small ghost" data-act="next" aria-label="Nächster Monat">${icon('right')}</button></div>
        <div class="cal">${WEEKDAYS.map(w => `<span class="h">${w}</span>`).join('')}${days.map(cell).join('')}</div>
        <div class="legend" style="margin-top:12px"><span><i style="background:var(--accent)"></i>Training</span><span><i style="background:var(--info)"></i>Ausdauer</span><span><i style="border:1.5px solid var(--ink3)"></i>geplant</span><span><i style="background:var(--warn)"></i>Nahrungsergänzung</span></div></div>
      <div class="card"><h3>${parseLocalDate(sel).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
        <div class="list" style="margin-top:8px">
        ${(sessByDate.get(sel) || []).map(s => `<a class="li" href="#hist-${esc(s.id)}"><span class="thumb">${icon('dumbbell')}</span><span class="grow"><span class="ttl">${esc(s.title)}</span><br><span class="sub">${fmtDuration(sessionSummary(s, app.byId).duration_sec)} · erledigt</span></span>${icon('right')}</a>`).join('')}
        ${(actByDate.get(sel) || []).map(a => `<a class="li" href="#act-${esc(a.id)}"><span class="thumb">${icon(DAYTYPE_ICON[a.sport] || 'route')}</span><span class="grow"><span class="ttl">${esc(a.title)}</span><br><span class="sub">${fmtDuration(a.duration_sec)}</span></span>${icon('right')}</a>`).join('')}
        ${pf?.day ? `<div class="li" style="cursor:default"><span class="thumb">${icon(DAYTYPE_ICON[pf.day.type] || 'dumbbell')}</span><span class="grow"><span class="ttl">${esc(pf.day.title)}</span><br><span class="sub">geplant${pf.time ? ` · ${esc(pf.time)} Uhr` : ''} · ca. ${pf.day.est_min} min${pf.moved ? ' · verschoben' : ''}</span></span>${sel >= t ? `<button class="btn small ghost" data-act="dtime">${icon('clock')}${pf.time ? 'Zeit ändern' : 'Uhrzeit'}</button>` : ''}</div>` : pf?.skipped ? `<p class="small muted" style="padding:10px 0">Ausgelassen/verschoben.</p>` : ''}
        ${runPlanCalendarItems(sel)}
        ${supps.map(x => { const inner = `<span class="thumb">${icon(x.genommen ? 'check' : 'clock')}</span><span class="grow"><span class="ttl">${esc(x.name)}${x.dose ? ` · ${esc(x.dose)}` : ''}</span><br><span class="sub">${x.zeiten.length ? `${x.zeiten.join(', ')} Uhr · ` : ''}${x.genommen ? 'genommen ✓' : sel < t ? 'nicht abgehakt' : 'Nahrungsergänzung'}</span></span>`; return sel === t ? `<a class="li" href="#nutrition">${inner}${icon('right')}</a>` : `<div class="li" style="cursor:default">${inner}</div>`; }).join('')}
        ${!pf?.day && !hasRunSession(sel) && !(sessByDate.get(sel) || []).length && !(actByDate.get(sel) || []).length && !supps.length ? '<p class="small muted" style="padding:10px 0">Nichts geplant.</p>' : ''}
        </div>
        ${sel >= t && plan() ? `<div class="row" style="margin-top:12px">${pf?.day ? `<button class="btn small" data-act="mv">Verschieben</button><button class="btn small ghost" data-act="sk">Auslassen</button>` : `<button class="btn small" data-act="add">Einheit hierher legen</button>`}${store.meta('overrides', {})[sel] ? `<button class="btn small ghost" data-act="reset">Zurücksetzen</button>` : ''}</div>` : ''}
      </div></div>`;
  };
  draw();
  const offStore = store.on(c => { if (['sessions', 'meta', 'activities', 'metrics', '*'].includes(c)) draw(); });
  el.addEventListener('click', e => { const b = e.target.closest('[data-d]'); if (b) { sel = b.dataset.d; draw(); } });
  const off = delegate(el, {
    prev: () => { const d = parseLocalDate(cur + '-01'); d.setMonth(d.getMonth() - 1); cur = localDate(d).slice(0, 7); draw(); },
    next: () => { const d = parseLocalDate(cur + '-01'); d.setMonth(d.getMonth() + 1); cur = localDate(d).slice(0, 7); draw(); },
    sk: () => { const ov = { ...store.meta('overrides', {}) }; ov[sel] = { skip: true, reason: 'ausgelassen' }; store.setMeta('overrides', ov); },
    reset: () => { const ov = { ...store.meta('overrides', {}) }; delete ov[sel]; store.setMeta('overrides', ov); },
    mv: () => pickDate('Verschieben auf', d => { const pf = plannedFor(sel); const ov = { ...store.meta('overrides', {}) }; ov[sel] = { skip: true, reason: 'verschoben' }; ov[d] = { day_id: pf.day.id, from: sel }; store.setMeta('overrides', ov); toast('Verschoben. Planversion und Historie bleiben unverändert.'); }),
    add: () => {
      const p = plan();
      const s = openSheet(`<div class="list">${p.days.map(d => `<button class="li" data-id="${esc(d.id)}"><span class="grow"><span class="ttl">${esc(d.title)}</span><br><span class="sub">${WEEKDAYS_LONG[d.weekday]} · ${d.est_min} min</span></span>${icon('plus')}</button>`).join('')}</div>`, { title: 'Welche Einheit?' });
      s.el.onclick = e => { const b = e.target.closest('[data-id]'); if (!b) return; const ov = { ...store.meta('overrides', {}) }; ov[sel] = { day_id: b.dataset.id, from: null }; store.setMeta('overrides', ov); s.close(); };
    },
    ics: () => exportICS(),
    times: () => scheduleSheet(),
    dtime: () => {
      const pf = plannedFor(sel);
      const sh = openSheet(`<form class="stack"><p class="small muted">Nur für ${parseLocalDate(sel).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' })}. Die Standardzeit je Wochentag änderst du unter „Trainingszeiten“.</p><input class="input" type="time" step="300" name="t" value="${esc(pf?.time || '')}" aria-label="Uhrzeit" required><div class="row" style="justify-content:flex-end"><button type="button" class="btn ghost" data-clear>Zurücksetzen</button><button class="btn primary">Speichern</button></div></form>`, { title: 'Uhrzeit für diesen Tag' });
      const f = sh.el.querySelector('form');
      const save = v => { const ov = { ...store.meta('overrides', {}) }; const cur = { ...(ov[sel] || {}) }; if (v) cur.time = v; else delete cur.time; if (Object.keys(cur).length) ov[sel] = cur; else delete ov[sel]; store.setMeta('overrides', ov); sh.close(); };
      f.addEventListener('submit', e => { e.preventDefault(); if (/^\d{2}:\d{2}$/.test(f.t.value)) save(f.t.value); });
      sh.el.querySelector('[data-clear]').addEventListener('click', () => save(null));
    }
  });
  return () => { off(); offStore(); };
}

function pickDate(title, cb) {
  const t = localDate();
  const s = openSheet(`<div class="chips">${[1, 2, 3, 4, 5, 6, 7].map(i => { const d = addDays(t, i); return `<button class="chip" data-d2="${d}">${WEEKDAYS[weekdayMon0(d)]} ${parseLocalDate(d).getDate()}.${parseLocalDate(d).getMonth() + 1}.</button>`; }).join('')}</div>`, { title });
  s.el.onclick = e => { const b = e.target.closest('[data-d2]'); if (b) { cb(b.dataset.d2); s.close(); } };
}

async function exportICS() {
  const p = plan(), supps = (store.meta('supplements', []) || []).filter(hatErinnerung);
  if (!p && !supps.length) { toast('Kein Plan und keine Erinnerungen für Nahrungsergänzung vorhanden.'); return; }
  const t = localDate();
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//STRIVON//Trainingsplan//DE', 'CALSCALE:GREGORIAN'];
  for (let i = 0; p && i < 56; i++) {
    const d = addDays(t, i); const pf = plannedFor(d); if (!pf?.day) continue;
    const ds = d.replace(/-/g, '');
    const sc = schedule(); const icsTxt = v => String(v).replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
    const ev = ['BEGIN:VEVENT', `UID:strivon-${ds}-${pf.day.id}@strivon.local`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`];
    if (pf.time) {
      const [hh, mm] = pf.time.split(':').map(Number); const end = new Date(parseLocalDate(d)); end.setHours(hh, mm + (pf.day.est_min || 60), 0, 0);
      const fmt = x => `${localDate(x).replace(/-/g, '')}T${String(x.getHours()).padStart(2, '0')}${String(x.getMinutes()).padStart(2, '0')}00`;
      ev.push(`DTSTART:${ds}T${String(hh).padStart(2, '0')}${String(mm).padStart(2, '0')}00`, `DTEND:${fmt(end)}`);
    } else ev.push(`DTSTART;VALUE=DATE:${ds}`);
    ev.push(`SUMMARY:${icsTxt(`STRIVON: ${pf.day.title} (ca. ${pf.day.est_min} min)`)}`);
    if (sc.place) ev.push(`LOCATION:${icsTxt(sc.place)}`);
    if (pf.time && sc.remindMin) ev.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsTxt(`Zeit für dein Training: ${pf.day.title}`)}`, `TRIGGER:-PT${sc.remindMin}M`, 'END:VALARM');
    ev.push('END:VEVENT'); lines.push(...ev);
  }
  lines.push(...icsEinnahmen(supps, { heute: t, stamp: `${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z` }), 'END:VCALENDAR');
  const { saveFile } = await import('../platform.js');
  const r = await saveFile('strivon-plan.ics', lines.join('\r\n'), 'text/calendar');
  toast(r === 'saved' ? 'Kalenderdatei gespeichert.' : r === 'copied' ? 'Download nicht verfügbar – ICS in die Zwischenablage kopiert.' : 'Export nicht möglich.');
}
