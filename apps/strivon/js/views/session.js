// Digitales Trainingshandbuch: Live-Session (Kap. 9, 10, 16, 17, 19).
// Jeder Satzabschluss wird sofort lokal gespeichert (idempotente Set-ID), Undo ohne Verlust anderer Sätze.

import { icon, esc, openSheet, toast, confirmDialog, haptic, reducedMotion } from '../ui.js';
import { store } from '../store.js';
import { app, V, prefs, plan, plannedFor, activeSession, doneSessions, sessions, grantXP, mod, setPrefs, profile, savePlan } from '../app.js';
import { uid, localDate, parseNum, round } from '../core/util.js';
import { toKg, fromKg, fmtNum, fmtDuration } from '../core/units.js';
import { lastPerformance, suggestProgression, sessionSummary, newPRs, sessionDurationSec, VOLUME_DEFINITION, SET_TYPES, replayTimeline } from '../core/stats.js';
import { substitutes, DEFAULT_SETS } from '../core/plan.js';
import { parseSetCommand } from '../core/voice.js';
import { dictate } from '../dictation.js';
import { cap, speak } from '../platform.js';
import { go } from '../main.js';
import { setLine, MUSCLE_NAMES, delegate } from './common.js';
import { perSideOK, defaultBar, toPerSide, fromPerSide, compareToLast, liftAnalogy } from '../core/trainlog.js';
import { placesState, eqSummary } from './extras.js';
import { isCardioTemplate, templateSport, templateSummary } from '../core/sports.js';
import { satzRekorde, meldeRekord, ARTEN } from '../core/rekorde.js';

const TYPE_CYCLE = ['work', 'warmup', 'top', 'backoff', 'drop', 'amrap', 'failed'];
const TYPE_SHORT = { warmup: 'W', top: 'T', backoff: 'B', drop: 'D', amrap: 'A', failed: 'F' };
const LOAD_NOTE = { per_dumbbell: 'kg pro Hantel', bodyweight_plus: 'Zusatzlast', assisted: 'Unterstützung (kg)', per_side: 'kg pro Seite', machine_stack: 'Maschinenstufe/kg', cable_stack: 'Kabel (Stufe/kg)', band: 'Band', total: 'Gesamtlast', bodyweight: 'Körpergewicht' };

// ------------------------------------------------------------------ Start
function newSession({ title, day = null, exercises = [], note = '', sport = 'strength', template = null }) {
  const p = plan();
  const now = new Date().toISOString();
  const hist = doneSessions();
  const tplAt = template ? (template.updated_at || template.created_at || null) : null;
  const s = {
    id: uid('ses'), title, date: localDate(), started_at: now, status: 'active', paused_ms: 0, source: template ? 'template' : 'manual', note, sport,
    plan_id: day ? p?.plan_id : null, plan_version: day ? p?.version : null, plan_day_id: day?.id || null,
    exercises: exercises.map(pe => mkExercise(pe.variant_id, pe.sets, hist, pe.alternatives, tplAt)),
    events: [{ id: uid('ev'), t: now, type: 'start' }]
  };
  if (template) s.template_id = template.id;
  return s;
}

function mkExercise(variantId, plannedSets, hist, alternatives = [], tplAt = null) {
  const v = V(variantId);
  const last = lastPerformance(variantId, hist);
  // Workout-Vorlage nach dem letzten Training geändert → ihre Gewichte gelten (du hast sie bewusst eingetragen)
  const tplFirst = !!tplAt && (!last || (last.started_at || last.date || '') < tplAt) && (plannedSets || []).some(x => x.weight_kg != null || x.kg != null);
  const work = (plannedSets || []).filter(x => x.type === 'work');
  const range = work[0]?.unit === 'reps' ? work[0].reps : null;
  const prog = range ? suggestProgression(v, range, hist) : null;
  const planned = plannedSets && plannedSets.length ? plannedSets : defaultSets(v);
  const lastWork = last?.sets.filter(x => x.type !== 'warmup') || [];
  // Startwert der Arbeitssätze: was du letztes Mal genommen hast (Satz für Satz), sonst ein Gewicht aus dem Plan.
  // Eine Steigerung wird nur vorgeschlagen, nie automatisch eingetragen.
  const pkg = ps => ps.weight_kg ?? ps.kg ?? null;
  const firstWork = (tplFirst ? pkg(planned.find(x => x.type === 'work' && pkg(x)) || {}) : null) || lastWork[0]?.weight_kg || pkg(planned.find(x => x.type === 'work' && pkg(x)) || {}) || null;
  let wi = 0;
  const sets = planned.map((ps, i) => {
    let wkg = null;
    if (ps.type === 'work') { const lw = lastWork[Math.min(wi, lastWork.length - 1)]; wi++; wkg = tplFirst && pkg(ps) != null ? pkg(ps) : lw?.weight_kg ?? pkg(ps); }
    else if (ps.type === 'warmup' && firstWork) wkg = round(firstWork * (i === 0 ? 0.5 : 0.75) / 2.5, 0) * 2.5;
    return { id: uid('set'), type: ps.type, target: ps.reps, unit: ps.unit || 'reps', rest: ps.rest || v?.rest || prefs().restDefault, rir_target: ps.rir || null, weight_kg: wkg, reps: null, sec: null, dist_m: null, rir: null, done: false };
  });
  const g = gearOf(variantId);
  const ex = { uid: uid('ex'), variant_id: variantId, note: '', superset: null, alternatives, sets, progression: prog };
  if (tplFirst) ex.tpl_pref = true;
  if (perSideOK(v)) { ex.per_side = !!g.perSide; ex.bar_kg = g.bar_kg > 0 ? g.bar_kg : defaultBar(v, prefs()); }
  return ex;
}

// Geräte-Einstellungen und Eingabeart je Übung merken (Sitzhöhe, Griff, Stange, „pro Seite“)
function gearOf(variantId) { return store.meta('gear', {})[variantId] || {}; }
function setGear(variantId, patch) {
  const all = { ...store.meta('gear', {}) };
  all[variantId] = { ...(all[variantId] || {}), ...patch };
  store.setMeta('gear', all);
}

function defaultSets(v) {
  if (v?.custom) { // eigene Übung: deine Startwerte (Sätze × Wdh., Gewicht)
    const r = v.defaults?.reps || 10;
    return Array.from({ length: Math.max(1, Math.min(20, v.defaults?.sets || DEFAULT_SETS)) }, () => ({ type: 'work', reps: [r, r], unit: 'reps', rest: v.rest || prefs().restDefault, weight_kg: v.defaults?.kg ?? null }));
  }
  const unit = v?.log_type === 'time' || v?.log_type === 'weight_time' ? 'sec' : v?.log_type === 'weight_distance' || v?.log_type === 'distance_time' ? 'm' : 'reps';
  const reps = unit === 'sec' ? [30, 45] : unit === 'm' ? [20, 30] : v?.compound ? [6, 10] : [10, 15];
  return [0, 1, 2].map(() => ({ type: 'work', reps, unit, rest: v?.rest || prefs().restDefault }));
}

async function begin(s) {
  if (activeSession()) {
    const ok = await confirmDialog('Es läuft bereits ein Training. Möchtest du es fortsetzen statt ein neues zu starten?', { ok: 'Fortsetzen', title: 'Training läuft' });
    if (ok) { go('session'); return; }
    return;
  }
  store.put('sessions', s);
  go('session');
}

export function startFromPlan(dayId) {
  const p = plan(); const d = p?.days.find(x => x.id === dayId); if (!d) { toast('Plantag nicht gefunden.', { type: 'err' }); return; }
  return startFromDay(d);
}
export function startFromDay(day, note = '') {
  return begin(newSession({ title: day.title, day, exercises: day.exercises, note }));
}
export function startFree() { return begin(newSession({ title: 'Freies Training' })); }
export function startFromSession(id) {
  const src = store.get('sessions', id); if (!src) return;
  const ex = src.exercises.map(e => ({ variant_id: e.variant_id, sets: e.sets.filter(s => s.done || s.target).map(s => ({ type: s.type, reps: s.target || [s.reps || 8, s.reps || 12], unit: s.unit, rest: s.rest })) }));
  return begin(newSession({ title: src.title + ' (Kopie)', exercises: ex }));
}
export function startFromTemplate(id) {
  const t = store.get('templates', id); if (!t) { toast('Workout nicht gefunden.', { type: 'err' }); return; }
  if (isCardioTemplate(t)) { go('sport-play:' + t.id); return; } // Ausdauer-Workout → Intervall-/Workout-Timer
  const exs = (t.exercises || []).filter(e => V(e.variant_id));
  const missing = (t.exercises || []).length - exs.length;
  if (missing) toast(`${missing} ${missing === 1 ? 'Übung gibt' : 'Übungen gibt'} es nicht mehr – übersprungen.`, { ms: 3500 });
  return begin(newSession({ title: t.title, exercises: exs, sport: templateSport(t), template: t }));
}

export function startSheet() {
  const p = plan(); const t = localDate(); const pf = plannedFor(t);
  const tpls = store.all('templates').filter(x => !isCardioTemplate(x)).sort((a, b) => (b.updated_at || b.created_at || '').localeCompare(a.updated_at || a.created_at || ''));
  const recent = doneSessions().slice(0, 6);
  const pl = placesState();
  const s = openSheet(`<div class="stack">
    ${pf?.day && (pf.day.type === 'strength' || pf.day.type === 'mobility') ? `<button class="btn primary block" data-day="${esc(pf.day.id)}">${icon('play')}Heute: ${esc(pf.day.title)} · ca. ${pf.day.est_min} min</button>` : ''}
    <button class="btn block" data-free>${icon('plus')}Freie Session</button>
    ${p ? `<div class="list"><button class="li" data-place><span class="thumb">${icon('pin')}</span><span class="grow"><span class="ttl">Ort: ${esc(pl.place.name)}</span><br><span class="sub">${esc(eqSummary(pl.place.equipment))} · fehlende Geräte werden ersetzt</span></span><span class="small muted">Ändern</span></button></div>` : ''}
    ${p ? `<div><p class="label">Aus dem Plan</p><div class="list">${p.days.filter(d => d.type === 'strength' || d.type === 'mobility').map(d => `<button class="li" data-day="${esc(d.id)}"><span class="thumb">${icon('dumbbell')}</span><span class="grow"><span class="ttl">${esc(d.title)}</span><br><span class="sub">${d.exercises.length} Übungen · ca. ${d.est_min} min</span></span>${icon('play')}</button>`).join('')}</div></div>` : ''}
    ${tpls.length ? `<div><p class="label">Meine Workouts</p><div class="list">${tpls.map(x => `<button class="li" data-tpl="${esc(x.id)}"><span class="thumb">${icon('dumbbell')}</span><span class="grow"><span class="ttl">${esc(x.title)}</span><br><span class="sub">${esc(templateSummary(x))}</span></span>${icon('play')}</button>`).join('')}</div></div>` : ''}
    <button class="btn ghost block" data-hub>${icon('list')}Workouts nach Sportart · neues Workout</button>
    ${recent.length ? `<div><p class="label">Vergangene Einheit kopieren</p><div class="list">${recent.map(x => `<button class="li" data-copy="${esc(x.id)}"><span class="grow"><span class="ttl">${esc(x.title)}</span><br><span class="sub">${new Date(x.started_at).toLocaleDateString('de-DE')}</span></span>${icon('copy')}</button>`).join('')}</div></div>` : ''}
  </div>`, { title: 'Training starten' });
  s.el.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    s.close();
    if ('place' in b.dataset) { import('./extras.js').then(m => m.placeSheet(() => startSheet())); return; }
    if (b.dataset.day) import('./tools.js').then(m => m.startDayAtPlace(b.dataset.day)).catch(() => startFromPlan(b.dataset.day));
    else if ('free' in b.dataset) startFree();
    else if ('hub' in b.dataset) go('sport-strength');
    else if (b.dataset.tpl) startFromTemplate(b.dataset.tpl);
    else if (b.dataset.copy) startFromSession(b.dataset.copy);
  };
}

// ------------------------------------------------------------------ Live-Ansicht
export function liveSession(el) {
  let s = activeSession();
  if (!s) {
    el.innerHTML = `<div class="empty">${icon('dumbbell')}<p>Kein laufendes Training.</p><button class="btn primary" data-start>Training starten</button></div>`;
    el.querySelector('[data-start]').onclick = startSheet;
    return;
  }
  const p = prefs();
  const unit = p.units;
  const hist = doneSessions();
  let lastTap = {};
  let writing = false;

  const lastMap = new Map();
  const L = ex => { if (!lastMap.has(ex.variant_id)) lastMap.set(ex.variant_id, lastPerformance(ex.variant_id, hist)); return lastMap.get(ex.variant_id); };
  const save = () => { writing = true; try { s = store.put('sessions', s); } finally { writing = false; } };
  const ev = (type, data = {}) => s.events.push({ id: uid('ev'), t: new Date().toISOString(), type, data });
  const counts = () => { let t = 0, d = 0; s.exercises.forEach(e => e.sets.forEach(x => { t++; if (x.done) d++; })); return { t, d }; };

  function setLabel(ex, set) {
    if (set.type === 'warmup') return 'Aufwärmen';
    const n = ex.sets.filter(x => x.type !== 'warmup').indexOf(set) + 1;
    return `Satz ${n}${set.type !== 'work' ? ` (${SET_TYPES[set.type]})` : ''}`;
  }
  function setText(set, v) {
    const w = set.weight_kg != null && set.weight_kg > 0 && v?.load_basis !== 'bodyweight' ? `${fmtNum(fromKg(set.weight_kg, unit))} ${unit}` : '';
    if (set.unit === 'sec' || set.sec != null) return `${set.sec ?? '–'} s${w ? ` mit ${w}` : ''}`;
    if (set.unit === 'm' || set.dist_m != null) return `${fmtNum(set.dist_m ?? 0)} m${w ? ` mit ${w}` : ''}`;
    return `${set.reps ?? '–'} Wdh.${w ? ` mit ${w}` : ''}`;
  }
  function logLines(ex, v) { return ex.sets.filter(x => x.done).map(x => `${setLabel(ex, x)}: ${setText(x, v)}`); }

  function setRow(ex, set, i, v) {
    const isTime = set.unit === 'sec', isDist = set.unit === 'm';
    const showW = v?.log_type !== 'reps' && v?.log_type !== 'time' && v?.load_basis !== 'bodyweight';
    const prev = L(ex)?.sets.filter(x => x.type === set.type)[ex.sets.filter((y, j) => j < i && y.type === set.type).length];
    const workIdx = ex.sets.slice(0, i + 1).filter(x => x.type === 'work').length;
    const label = set.type === 'work' ? String(workIdx) : TYPE_SHORT[set.type];
    const tgt = set.target ? `${set.target[0]}${set.target[1] !== set.target[0] ? '–' + set.target[1] : ''}` : '';
    const ps = ex.per_side && perSideOK(v);
    const disp = kg => fromKg(ps ? toPerSide(kg, ex.bar_kg) : kg, unit);
    const phW = prev?.weight_kg != null ? fmtNum(disp(prev.weight_kg)) : '';
    return `<tr class="${set.done ? 'done' : ''}" data-set="${esc(set.id)}">
      <td><button class="stype ${set.type === 'warmup' ? 'w' : ''}" data-act="stype" aria-label="Satztyp: ${SET_TYPES[set.type]} – ändern">${label}</button></td>
      <td class="prev">${prev ? esc(setLine(prev)) : '–'}</td>
      ${showW ? `<td class="wcell"><input class="cell" data-f="w" inputmode="decimal" value="${set.weight_kg != null ? fmtNum(disp(set.weight_kg), 2).replace(/\./g, '') : ''}" placeholder="${phW}" aria-label="${ps ? `Gewicht pro Seite in ${unit}` : `Gewicht ${unit}`} Satz ${label}">${ps ? `<span class="tot" aria-hidden="true">${set.weight_kg != null ? `= ${fmtNum(fromKg(set.weight_kg, unit))} ${unit}` : ''}</span>` : ''}</td>` : ''}
      ${isTime ? `<td><input class="cell" data-f="sec" inputmode="numeric" value="${set.sec ?? ''}" placeholder="${tgt}" aria-label="Sekunden Satz ${label}"></td>`
        : isDist ? `<td><input class="cell" data-f="dist" inputmode="numeric" value="${set.dist_m ?? ''}" placeholder="${tgt}" aria-label="Meter Satz ${label}"></td>`
        : `<td><input class="cell" data-f="reps" inputmode="numeric" value="${set.reps ?? ''}" placeholder="${prev?.reps ?? tgt}" aria-label="Wiederholungen Satz ${label}, Ziel ${tgt}"></td>`}
      ${p.rir ? `<td><input class="cell" data-f="rir" inputmode="numeric" value="${set.rir ?? ''}" placeholder="${set.rir_target ? set.rir_target.join('–') : ''}" aria-label="RIR Satz ${label}" style="min-width:44px"></td>` : ''}
      <td><button class="check" data-act="check" aria-pressed="${set.done}" aria-label="Satz ${label} ${set.done ? 'abgeschlossen – rückgängig' : 'abschließen'}">${icon('check')}</button></td></tr>`;
  }

  // Kopf einer Übungskarte (Name, Letztes Mal, Geräte-Notiz, Vorschlag, Vergleich) – gleich in Fokus- und Tabellenansicht
  function exHead(ex, v, { compact = false } = {}) {
    const showW = v?.log_type !== 'reps' && v?.log_type !== 'time' && v?.load_basis !== 'bodyweight';
    const allDone = ex.sets.length && ex.sets.every(x => x.done);
    const prog = ex.progression;
    const ss = ex.superset ? `<span class="pill acc">Superset ${esc(ex.superset)}</span>` : '';
    const gear = gearOf(ex.variant_id);
    const cmp = compareToLast(ex.sets, L(ex)?.sets, v);
    const progOpen = prog && (prog.action === 'increase' || prog.action === 'reduce') && !allDone && !ex.prog_applied;
    const cmpText = c => c.pct > 0.005 ? `▲ ${fmtNum(c.pct * 100, 0)} % ${compact ? 'mehr als letztes Mal' : 'vor deinem letzten Mal'}` : c.pct < -0.005 ? `▼ ${fmtNum(-c.pct * 100, 0)} % ${compact ? 'weniger als letztes Mal' : 'hinter deinem letzten Mal'}` : 'Gleichauf mit deinem letzten Mal';
    if (compact) {
      // Fokusansicht: nur Name, Geräte-Notiz und – wenn offen – ein kurzer Gewichtsvorschlag; „Letztes Mal“ steht beim Satz
      const sub = [showW && v?.load_basis && v.load_basis !== 'total' ? LOAD_NOTE[v.load_basis] : '', gear.note || ''].filter(Boolean).join(' · ');
      return `<div class="ex-head"><button class="thumb" data-act="info" aria-label="${v?.custom ? 'Details' : 'Anleitung und 3D-Ansicht'}: ${esc(v?.name)}">${icon(v?.custom ? 'edit' : 'cube')}</button>
        <div class="grow"><h3>${esc(v?.name || 'Unbekannt')}</h3>
          ${sub ? `<p class="small muted">${esc(sub)}</p>` : ''}
          ${progOpen ? `<p class="small" style="margin-top:4px;color:var(--acc-text)">${icon('spark', 'width="13" height="13"')} Vorschlag: ${fmtNum(fromKg(prog.weight_kg, unit))} ${unit} <button class="linkbtn small" data-act="applyprog">übernehmen</button></p>` : ''}
          ${allDone && cmp ? `<p class="small vslast ${cmp.pct > 0.005 ? 'up' : cmp.pct < -0.005 ? 'down' : ''}">${cmpText(cmp)}</p>` : ''}
          ${ex.note ? `<p class="small muted" style="margin-top:4px">📝 ${esc(ex.note)}</p>` : ''}
        </div>${ss}<button class="btn icon small ghost" data-act="menu" aria-label="Optionen für ${esc(v?.name)}">${icon('more')}</button></div>`;
    }
    return `<div class="ex-head"><button class="thumb" data-act="info" aria-label="${v?.custom ? 'Details' : 'Anleitung und 3D-Ansicht'}: ${esc(v?.name)}">${icon(v?.custom ? 'edit' : 'cube')}</button>
        <div class="grow"><h3>${esc(v?.name || 'Unbekannt')}</h3>
          <p class="small muted">${L(ex) ? `Letztes Mal: ${L(ex).sets.filter(x => x.type !== 'warmup').slice(0, 4).map(setLine).map(esc).join(', ')}` : ex.tpl_pref ? 'Erstes Mal – Startwerte aus deinem Workout' : 'Erstes Mal – Startwert frei wählen'}${showW && v?.load_basis && v.load_basis !== 'total' ? ` · ${LOAD_NOTE[v.load_basis] || ''}` : ''}</p>
          ${ex.tpl_pref && L(ex) ? `<p class="tiny" style="margin-top:2px">Gewichte aus deinem Workout (nach dem letzten Training geändert)</p>` : ''}
          ${gear.note ? `<p class="small gearnote">${icon('settings', 'width="13" height="13"')} ${esc(gear.note)}</p>` : ''}
          ${prog && prog.action !== 'none' && !allDone ? `<p class="small" style="margin-top:4px;color:var(--acc-text)">${icon('spark', 'width="13" height="13"')} ${esc(prog.action === 'increase' ? `Vorschlag: ${fmtNum(fromKg(prog.weight_kg, unit))} ${unit} (letztes Mal alle Sätze am oberen Ende). Du entscheidest – eingetragen ist dein Gewicht vom letzten Mal.` : prog.reason)}</p>${progOpen ? `<button class="btn small" data-act="applyprog" style="margin-top:6px">${icon('check')}${fmtNum(fromKg(prog.weight_kg, unit))} ${unit} übernehmen</button>` : ''}` : ''}
          ${cmp ? `<p class="small vslast ${cmp.pct > 0.005 ? 'up' : cmp.pct < -0.005 ? 'down' : ''}">${cmpText(cmp)} <span class="muted">(${cmp.sets} ${cmp.sets === 1 ? 'Satz' : 'Sätze'} verglichen)</span></p>` : ''}
          ${ex.swapped_from ? `<p class="tiny">Ersatz für ${esc(V(ex.swapped_from)?.name || '')}</p>` : ''}
          ${ex.note ? `<p class="small muted" style="margin-top:4px">📝 ${esc(ex.note)}</p>` : ''}
        </div>${ss}<button class="btn icon small ghost" data-act="menu" aria-label="Optionen für ${esc(v?.name)}">${icon('more')}</button></div>`;
  }
  function loadModeRow(ex, v) {
    const ps = ex.per_side && perSideOK(v);
    return perSideOK(v) ? `<div class="row loadmode"><div class="seg" role="group" aria-label="Gewicht eingeben als"><button data-act="pside" data-v="0" aria-pressed="${!ps}">Gesamt</button><button data-act="pside" data-v="1" aria-pressed="${ps}">Pro Seite</button></div>${ps ? `<button class="linkbtn small" data-act="bar" aria-label="Stangengewicht ändern">+ Stange ${fmtNum(fromKg(ex.bar_kg, unit))} ${unit}</button>` : ''}</div>` : '';
  }
  const wStep = ps => ps ? (unit === 'kg' ? '1,25' : '2,5') : unit === 'kg' ? '2,5' : '5';

  // ---- Tabellenansicht (alle Sätze einer Übung als Zeilen)
  function tableCard(ex, idx) {
    const v = V(ex.variant_id);
    const showW = v?.log_type !== 'reps' && v?.log_type !== 'time' && v?.load_basis !== 'bodyweight';
    const unitCol = ex.sets[0]?.unit === 'sec' ? 'Sek.' : ex.sets[0]?.unit === 'm' ? 'Meter' : 'Wdh.';
    const nextIdx = ex.sets.findIndex(x => !x.done);
    const allDone = ex.sets.length && nextIdx < 0;
    const cur = !allDone && s.exercises.findIndex(e => e.sets.some(x => !x.done)) === idx;
    const ps = ex.per_side && perSideOK(v);
    const doneSets = ex.sets.filter(x => x.done);
    return `<article class="ex-card ${cur ? 'cur' : ''}" data-ex="${esc(ex.uid)}" aria-label="${esc(v?.name)}">
      ${exHead(ex, v)}
      <div class="scroll"><table class="sets"><thead><tr><th>Satz</th><th>Vorher</th>${showW ? `<th>${ps ? `${unit}/Seite` : unit}</th>` : ''}<th>${unitCol}</th>${p.rir ? '<th>RIR</th>' : ''}<th>${icon('check', 'width="14" height="14"')}</th></tr></thead>
        <tbody>${ex.sets.map((set, i) => setRow(ex, set, i, v)).join('')}</tbody></table></div>
      ${loadModeRow(ex, v)}
      ${doneSets.length ? `<div class="setlog" aria-label="Protokoll">${logLines(ex, v).map(t => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
      <div class="row between" style="margin-top:6px">
        <button class="btn small ghost" data-act="addset">${icon('plus')}Satz</button>
        ${!allDone && showW ? `<div class="row" role="group" aria-label="Schnellanpassung nächster Satz${ps ? ' (Gewicht pro Seite)' : ''}"><button class="btn small" data-act="adj" data-k="w" data-d="-1">−${wStep(ps)}</button><button class="btn small" data-act="adj" data-k="w" data-d="1">+${wStep(ps)}</button><button class="btn small" data-act="adj" data-k="r" data-d="-1">−1</button><button class="btn small" data-act="adj" data-k="r" data-d="1">+1</button></div>` : ''}
      </div></article>`;
  }

  // ---- Fokusansicht: ein Satz groß – Satz-Chips, Wdh. × Gewicht, Ziel / Letztes Mal, „Satz abschließen“
  const focusMode = () => (p.logView || 'focus') !== 'table';
  let fxEx = null, renderedFx = null;
  const fxSel = {};
  const focusUid = () => (fxEx && s.exercises.some(e => e.uid === fxEx)) ? fxEx : (s.exercises.find(e => e.sets.some(x => !x.done)) || s.exercises[s.exercises.length - 1])?.uid || null;
  const selSet = ex => ex.sets.find(x => x.id === fxSel[ex.uid]) || ex.sets.find(x => !x.done) || ex.sets[ex.sets.length - 1] || null;
  const prevOf = (ex, set) => { const i = ex.sets.indexOf(set); return L(ex)?.sets.filter(x => x.type === set.type)[ex.sets.filter((y, j) => j < i && y.type === set.type).length] || null; };
  const chipLabel = (ex, set) => set.type === 'warmup' ? 'Aufw.' : `Satz ${ex.sets.filter(x => x.type !== 'warmup').indexOf(set) + 1}${set.type !== 'work' ? ' ' + (TYPE_SHORT[set.type] || '') : ''}`;
  // Erledigter Satz: Werte direkt im Chip (ersetzt das Protokoll unter der Karte)
  const chipDone = (set, v) => {
    const w = set.weight_kg > 0 && v?.load_basis !== 'bodyweight' ? ` × ${fmtNum(fromKg(set.weight_kg, unit))}` : '';
    return set.sec != null ? `${set.sec} s${w}` : set.dist_m != null ? `${fmtNum(set.dist_m)} m${w}` : `${set.reps ?? '–'}${w}`;
  };
  function fxAdvance(ex, set) {
    if (ex.superset) { // Superset: abwechselnd zur nächsten Übung der Gruppe
      const grp = s.exercises.filter(e => e.superset === ex.superset); const i = grp.indexOf(ex);
      const nx = [...grp.slice(i + 1), ...grp.slice(0, i)].find(e => e.sets.some(x => !x.done));
      if (nx) { fxEx = nx.uid; return; }
    }
    const next = ex.sets.slice(ex.sets.indexOf(set) + 1).find(x => !x.done) || ex.sets.find(x => !x.done);
    if (next) { fxSel[ex.uid] = next.id; return; }
    const j = s.exercises.indexOf(ex);
    const nx = s.exercises.find((e, k) => k > j && e.sets.some(x => !x.done)) || s.exercises.find(e => e.sets.some(x => !x.done));
    if (nx) fxEx = nx.uid;
  }
  function focusCard(ex) {
    const v = V(ex.variant_id);
    const showW = v?.log_type !== 'reps' && v?.log_type !== 'time' && v?.load_basis !== 'bodyweight';
    const ps = ex.per_side && perSideOK(v);
    const set = selSet(ex);
    const chips = `<div class="fx-chips" role="group" aria-label="Sätze">${ex.sets.map(x => `<button class="fx-chip${x.done ? ' done' : ''}${x.type === 'warmup' ? ' w' : ''}" data-act="fxsel" data-sid="${esc(x.id)}" aria-pressed="${x === set}" aria-label="${esc(setLabel(ex, x))}${x.done ? ' – erledigt' : ''}">${x.done ? `${icon('check', 'width="13" height="13"')}${esc(chipDone(x, v))}` : esc(chipLabel(ex, x))}</button>`).join('')}<button class="fx-chip add" data-act="addset" aria-label="Satz hinzufügen">${icon('plus', 'width="15" height="15"')}</button></div>`;
    if (!set) return `<article class="ex-card fx cur" data-ex="${esc(ex.uid)}" aria-label="${esc(v?.name)}">${exHead(ex, v, { compact: true })}${chips}</article>`;
    const prev = prevOf(ex, set);
    const isTime = set.unit === 'sec', isDist = set.unit === 'm';
    const tgt = set.target ? `${set.target[0]}${set.target[1] !== set.target[0] ? '–' + set.target[1] : ''}` : '';
    const disp = kg => fromKg(ps ? toPerSide(kg, ex.bar_kg) : kg, unit);
    const phW = prev?.weight_kg != null ? fmtNum(disp(prev.weight_kg)) : '';
    const lbl = setLabel(ex, set);
    const repF = isTime ? `<label class="fx-f"><input class="cell fx-in" data-f="sec" inputmode="numeric" value="${set.sec ?? ''}" placeholder="${tgt}" aria-label="Sekunden ${esc(lbl)}"><span>Sek.</span></label>`
      : isDist ? `<label class="fx-f"><input class="cell fx-in" data-f="dist" inputmode="numeric" value="${set.dist_m ?? ''}" placeholder="${tgt}" aria-label="Meter ${esc(lbl)}"><span>Meter</span></label>`
      : `<label class="fx-f"><input class="cell fx-in" data-f="reps" inputmode="numeric" value="${set.reps ?? ''}" placeholder="${prev?.reps ?? tgt}" aria-label="Wiederholungen ${esc(lbl)}${tgt ? `, Ziel ${tgt}` : ''}"><span>Wdh.</span></label>`;
    const wF = showW ? `<span class="fx-x" aria-hidden="true">×</span><label class="fx-f"><input class="cell fx-in" data-f="w" inputmode="decimal" value="${set.weight_kg != null ? fmtNum(disp(set.weight_kg), 2).replace(/\./g, '') : ''}" placeholder="${phW}" aria-label="${ps ? `Gewicht pro Seite in ${unit}` : `Gewicht in ${unit}`} ${esc(lbl)}"><span>${ps ? `${unit}/Seite` : unit}</span>${ps ? `<span class="tot" aria-hidden="true">${set.weight_kg != null ? `= ${fmtNum(fromKg(set.weight_kg, unit))} ${unit}` : ''}</span>` : ''}</label>` : '';
    const zielW = ex.tpl_pref && set.weight_kg != null && showW ? ` · ${fmtNum(fromKg(set.weight_kg, unit))} ${unit}` : '';
    const ziel = tgt ? `${tgt} ${isTime ? 's' : isDist ? 'm' : 'Wdh.'}${zielW}${set.rir_target ? ` · RIR ${set.rir_target.join('–')}` : ''}` : '–';
    return `<article class="ex-card fx cur" data-ex="${esc(ex.uid)}" aria-label="${esc(v?.name)}">
      ${exHead(ex, v, { compact: true })}
      ${chips}
      <div class="fx-set${set.done ? ' done' : ''}" data-set="${esc(set.id)}">
        <div class="fx-entry">${repF}${wF}</div>
        ${p.rir ? `<label class="field fx-rir"><span>RIR (Wdh. im Tank)</span><input class="cell input" data-f="rir" inputmode="numeric" value="${set.rir ?? ''}" placeholder="${set.rir_target ? set.rir_target.join('–') : ''}" aria-label="RIR ${esc(lbl)}"></label>` : ''}
        <div class="fx-ref"><div><span>Ziel</span><b>${esc(ziel)}</b></div><div><span>Letztes Mal</span><b>${prev ? esc(setLine(prev)) : 'Erstes Mal'}</b></div></div>
        <div class="fx-adj" role="group" aria-label="Schnell anpassen">${showW ? `<button class="btn small" data-act="fxadj" data-k="w" data-d="-1">−${wStep(ps)}</button><button class="btn small" data-act="fxadj" data-k="w" data-d="1">+${wStep(ps)}</button>` : ''}${isTime ? '<button class="btn small" data-act="fxadj" data-k="s" data-d="-5">−5 s</button><button class="btn small" data-act="fxadj" data-k="s" data-d="5">+5 s</button>' : isDist ? '' : '<button class="btn small" data-act="fxadj" data-k="r" data-d="-1">−1</button><button class="btn small" data-act="fxadj" data-k="r" data-d="1">+1</button>'}${set.type !== 'work' ? `<span class="pill">${esc(SET_TYPES[set.type])}</span>` : ''}</div>
        <button class="btn ${set.done ? 'ghost' : 'primary'} block fx-done" data-act="check" aria-pressed="${set.done}">${set.done ? `${icon('check')}Erledigt – rückgängig` : `${icon('check')}${esc(lbl)} abschließen`}</button>
      </div>
      ${ps ? loadModeRow(ex, v) : ''}
    </article>`;
  }
  function miniCard(ex) {
    const v = V(ex.variant_id);
    const done = ex.sets.filter(x => x.done).length, tot = ex.sets.length;
    const all = tot && done === tot;
    const lastDone = ex.sets.filter(x => x.done).slice(-1)[0];
    return `<article class="ex-card fx-mini${all ? ' done' : ''}" data-ex="${esc(ex.uid)}" aria-label="${esc(v?.name)}">
      <button class="fx-mini-b" data-act="fxopen"><span class="thumb">${icon(all ? 'check' : 'dumbbell')}</span><span class="grow"><b>${esc(v?.name || 'Unbekannt')}</b><br><span class="small muted">${done}/${tot} Sätze${lastDone ? ` · zuletzt ${esc(setText(lastDone, v))}` : L(ex) ? ` · letztes Mal ${esc(L(ex).sets.filter(x => x.type !== 'warmup').slice(0, 1).map(setLine).join(''))}` : ''}</span></span>${ex.superset ? `<span class="pill acc">${esc(ex.superset)}</span>` : ''}${icon('right')}</button>
      <button class="btn icon small ghost" data-act="menu" aria-label="Optionen für ${esc(v?.name)}">${icon('more')}</button></article>`;
  }
  function exCard(ex, idx) {
    if (!focusMode()) return tableCard(ex, idx);
    return ex.uid === focusUid() ? focusCard(ex) : miniCard(ex);
  }

  // Pause: großer Countdown mit Trainingsverlauf (aktuelle/nächste Übung, Satz x von y, letzte Werte, Fortschritt)
  let restKlein = false;
  function naechster() {
    for (const [i, e] of s.exercises.entries()) { const j = e.sets.findIndex(x => !x.done); if (j >= 0) return { ex: e, i, set: e.sets[j] }; }
    return null;
  }
  function satzNr(ex, set) {
    const arbeit = ex.sets.filter(x => x.type !== 'warmup');
    return set.type === 'warmup' ? 'Aufwärmen' : `Satz ${arbeit.indexOf(set) + 1} von ${arbeit.length}`;
  }
  function zielText(set) {
    if (!set?.target) return '';
    const t = `${set.target[0]}${set.target[1] !== set.target[0] ? '–' + set.target[1] : ''}`;
    return set.unit === 'sec' ? `Ziel ${t} s` : set.unit === 'm' ? `Ziel ${t} m` : `Ziel ${t} Wdh.`;
  }
  function restInfo() {
    const nx = naechster();
    const fertig = s.rest?.set_id ? s.exercises.flatMap(e => e.sets.map(x => [e, x])).find(([, x]) => x.id === s.rest.set_id) : null;
    // gleicher Satz beim letzten Mal (n-ter Arbeitssatz)
    const lastWork = nx ? (L(nx.ex)?.sets || []).filter(x => x.type !== 'warmup') : [];
    const zuletzt = nx && nx.set.type !== 'warmup' ? lastWork[nx.ex.sets.filter(x => x.type !== 'warmup').indexOf(nx.set)] || null : null;
    return { nx, fertig, zuletzt };
  }
  const RING = 2 * Math.PI * 54;
  function restBar() {
    const left = s.rest ? Math.ceil((new Date(s.rest.until) - Date.now()) / 1000) : 0;
    if (!s.rest || left <= -3) return '';
    const anteil = Math.max(0, Math.min(1, left / Math.max(1, s.rest.total || 60)));
    const { nx, fertig, zuletzt } = restInfo();
    const btns = `<button class="btn small" data-act="rest" data-d="-15" aria-label="15 Sekunden weniger">−15</button><button class="btn small" data-act="rest" data-d="15" aria-label="15 Sekunden mehr">+15</button><button class="btn small ghost" data-act="restskip">Überspringen</button>`;
    const vname = e => esc(V(e.variant_id)?.name || 'Übung');
    if (restKlein) return `<div class="restbar glass" role="timer" aria-live="off">${icon('timer', 'width="22" height="22" style="color:var(--accent)"')}<div class="grow"><span class="small muted">Pause${nx ? ` · als Nächstes ${vname(nx.ex)}` : ''}</span><br><b data-rest>${left > 0 ? fmtDuration(left, true) : '0:00'}</b></div>
      ${btns}<button class="btn icon small ghost" data-act="restgross" aria-label="Pause groß anzeigen">${icon('timer')}</button></div>`;
    return `<section class="restpanel glass${left <= 5 ? ' ende' : ''}" role="timer" aria-live="off" aria-label="Pause">
      <div class="rp-kopf"><span class="kicker">PAUSE</span><span class="tiny muted tnum">Übung ${nx ? nx.i + 1 : s.exercises.length} von ${s.exercises.length} · <span data-tick="dur">${fmtDuration(sessionDurationSec(s), true)}</span></span><button class="linkbtn tiny" data-act="restklein">Klein</button></div>
      <div class="rp-uhr"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="54" class="rp-spur"/><circle cx="60" cy="60" r="54" class="rp-rest" data-ring stroke-dasharray="${RING.toFixed(1)}" stroke-dashoffset="${(RING * (1 - anteil)).toFixed(1)}"/></svg>
        <b data-rest class="tnum">${left > 0 ? fmtDuration(left, true) : '0:00'}</b></div>
      <div class="rp-knoepfe">${btns}</div>
      ${nx ? `<div class="rp-naechst"><span class="tiny muted">Als Nächstes</span><b>${vname(nx.ex)}</b>
        <span class="small">${esc(satzNr(nx.ex, nx.set))}${zielText(nx.set) ? ` · ${esc(zielText(nx.set))}` : ''}${nx.set.weight_kg > 0 ? ` · ${esc(fmtNum(fromKg(nx.set.weight_kg, unit)))} ${unit}` : ''}</span>
        ${zuletzt ? `<span class="tiny muted">Letztes Mal: ${esc(setText(zuletzt, V(nx.ex.variant_id)))}</span>` : ''}</div>`
        : '<div class="rp-naechst"><b>Alle Sätze erledigt</b><span class="small muted">Beende das Training, wenn du fertig bist.</span></div>'}
      ${fertig ? `<p class="tiny muted rp-gerade">Gerade: ${vname(fertig[0])} · ${esc(setLabel(fertig[0], fertig[1]))} · ${esc(setText(fertig[1], V(fertig[0].variant_id)))}</p>` : ''}
      <ol class="rp-liste" aria-label="Trainingsverlauf">${s.exercises.map((e, i) => { const d = e.sets.filter(x => x.done).length, t = e.sets.length; return `<li class="${d === t ? 'fertig' : nx && i === nx.i ? 'jetzt' : ''}"><span class="grow">${vname(e)}</span><span class="tnum tiny">${d}/${t}</span></li>`; }).join('')}</ol>
    </section>`;
  }
  /** Live Activity (Sperrbildschirm/Dynamic Island) mit der Pause abgleichen – nur in der iPhone-App, sonst still. */
  function syncLive() {
    const r = s.rest, nx = naechster();
    import('../native.js').then(n => {
      if (typeof n.pauseAnzeige !== 'function') return;
      if (!r || new Date(r.until) <= Date.now()) { n.pauseAnzeige(null); return; }
      const nach = nx ? nx.ex.sets.filter(x => !x.done).length === 1 ? s.exercises.slice(nx.i + 1).find(e => e.sets.some(x => !x.done)) : null : null;
      n.pauseAnzeige({ ende: r.until, gesamt: r.total || 60, titel: s.title || 'Training', uebung: V(nx?.ex.variant_id)?.name || 'Alle Sätze erledigt', satz: nx ? satzNr(nx.ex, nx.set) : '', naechste: nach ? V(nach.variant_id)?.name || '' : '' });
    }).catch(() => { });
  }
  /** Neuer Rekord mit diesem Satz? Dann kurz feiern und melden (Ereignis für Teilen usw., siehe core/rekorde.js). */
  function rekordCheck(ex, set, v) {
    let neu = [];
    try { neu = satzRekorde(set, ex, s, hist, v); } catch { return; }
    if (!neu.length) return;
    set.pr = neu.map(r => r.art);
    meldeRekord({ variant_id: ex.variant_id, name: v?.name || '', rekorde: neu, set: { ...set }, session_id: s.id, at: new Date().toISOString() });
    feier(v?.name || 'Übung', neu);
  }
  function feier(name, neu) {
    const r = neu[0], kg = ['gewicht', 'e1rm', 'volumen'].includes(r.art);
    const wert = x => r.art === 'zeit' ? fmtDuration(x, true) : kg ? `${fmtNum(fromKg(x, unit), r.art === 'volumen' ? 0 : 1)} ${unit}` : `${fmtNum(x, 0)} Wdh.`;
    const box = document.createElement('div');
    box.className = 'rk-feier'; box.setAttribute('role', 'status');
    box.innerHTML = `<div class="rk-feier-k">${icon('trophy', 'width="34" height="34"')}<b>Neuer Rekord!</b><span>${esc(name)}</span><span class="tnum">${esc(ARTEN[r.art]?.name || '')}: ${esc(wert(r.wert))}${r.vorher != null ? ` <small>(vorher ${esc(wert(r.vorher))})</small>` : ''}</span>${neu.length > 1 ? `<span class="tiny">+ ${neu.length - 1} weitere${neu.length > 2 ? '' : 'r'} Rekord${neu.length > 2 ? 'e' : ''}</span>` : ''}</div>`;
    document.body.appendChild(box);
    if (p.haptics) haptic([30, 40, 30, 40, 80]);
    const weg = () => { box.classList.add('weg'); setTimeout(() => box.remove(), 300); };
    box.addEventListener('click', weg);
    setTimeout(weg, reducedMotion() ? 2500 : 3200);
  }
  /** Kurzer Ton am Ende der Pause (Web Audio), ohne Tondatei. */
  function tonBereit() { // im Klick (Satz abhaken) anlegen – iOS spielt Web Audio sonst nicht ab
    try { const AC = globalThis.AudioContext || globalThis.webkitAudioContext; if (!AC || p.restSound === false) return null; pieps.ctx ||= new AC(); if (pieps.ctx.state === 'suspended') pieps.ctx.resume(); return pieps.ctx; } catch { return null; }
  }
  function pieps() {
    if (p.restSound === false) return;
    try {
      const ctx = pieps.ctx; if (!ctx) return;
      const t = ctx.currentTime;
      [0, 0.22].forEach((d, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = i ? 1046 : 880; g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.25, t + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.18); o.connect(g).connect(ctx.destination); o.start(t + d); o.stop(t + d + 0.2); });
    } catch { /* Ton ist Zusatz */ }
  }

  function header() {
    const { t, d } = counts();
    return `<header class="pagehead" style="margin-bottom:12px"><div><p class="kicker">${s.status === 'paused' ? 'PAUSIERT' : 'AKTIVE SESSION'}</p><h1 style="font-size:28px" data-act="rename" tabindex="0" role="button" aria-label="Titel ändern: ${esc(s.title)}">${esc(s.title)}</h1>
      <p class="tnum"><span data-tick="dur">${fmtDuration(sessionDurationSec(s.status === 'paused' ? { ...s, ended_at: s.paused_at } : s), true)}</span> · <span id="ses-prog">${d}/${t} Sätze</span></p>
      <p class="small" id="ses-vs">${vsText()}</p></div>
      <div class="row"><button class="btn icon ghost" data-act="pause" aria-label="${s.status === 'paused' ? 'Fortsetzen' : 'Pausieren'}">${icon(s.status === 'paused' ? 'play' : 'pause')}</button><button class="btn primary" data-act="finish">${icon('flag')}Beenden</button></div></header>
      <div class="progress" style="margin-bottom:10px"><i style="width:${t ? Math.round(d / t * 100) : 0}%"></i></div>
      <div class="row between fx-mode" style="margin-bottom:12px"><span class="small muted">Eingabe</span><div class="seg" role="group" aria-label="Ansicht der Satzeingabe"><button data-act="logview" data-v="focus" aria-pressed="${focusMode()}">Fokus</button><button data-act="logview" data-v="table" aria-pressed="${!focusMode()}">Tabelle</button></div></div>`;
  }

  /** „Gegen dich selbst“ über alle Übungen, die schon vergleichbare Sätze haben. */
  function vsText() {
    let a = 0, b = 0, n = 0;
    for (const ex of s.exercises) { const c = compareToLast(ex.sets, L(ex)?.sets, V(ex.variant_id)); if (c) { a += c.cur / c.last; b += 1; n++; } }
    if (!n) return '';
    const pct = a / b - 1;
    const cls = pct > 0.005 ? 'up' : pct < -0.005 ? 'down' : '';
    return `<span class="vslast ${cls}">${pct > 0.005 ? `▲ ${fmtNum(pct * 100, 0)} % vor deinem letzten Mal` : pct < -0.005 ? `▼ ${fmtNum(-pct * 100, 0)} % hinter deinem letzten Mal` : 'Gleichauf mit deinem letzten Mal'}</span> <span class="muted">· ${n} ${n === 1 ? 'Übung' : 'Übungen'}</span>`;
  }

  function voiceBox() {
    return `<form class="card tight row nowrap" data-voice style="gap:8px">
      ${cap.dictation && p.voice ? `<button type="button" class="btn icon small" data-act="mic" aria-label="Sprachbefehl diktieren">${icon('mic')}</button>` : ''}
      <input class="input grow" id="voice-in" placeholder="z. B. „Satz 3, 32,5 kg, 10 Wdh.“" aria-label="Satz per Text- oder Sprachbefehl erfassen" autocomplete="off" style="min-height:40px">
      <button class="btn small">Prüfen</button></form>`;
  }

  function draw() {
    renderedFx = focusMode() ? focusUid() : null;
    el.innerHTML = `<div id="restslot">${restBar()}</div>${header()}
      <div class="stack" id="exlist">${s.exercises.map(exCard).join('') || `<div class="empty">${icon('dumbbell')}<p>Noch keine Übung. Füge die erste hinzu.</p></div>`}</div>
      <div class="row" style="margin-top:14px"><button class="btn" data-act="addex">${icon('plus')}Übung hinzufügen</button>${voiceBox()}</div>
      <div class="row" style="margin-top:22px"><button class="linkbtn" data-act="discard" style="color:var(--err)">Training verwerfen</button>${s.note ? `<span class="small muted">${esc(s.note)}</span>` : ''}</div>`;
  }
  function patchEx(exUid) {
    if (focusMode() && focusUid() !== renderedFx) { const keep = el.querySelector('#voice-in')?.value; draw(); if (keep) { const vi = el.querySelector('#voice-in'); if (vi) vi.value = keep; } return; }
    const i = s.exercises.findIndex(e => e.uid === exUid);
    const node = el.querySelector(`[data-ex="${CSS.escape(exUid)}"]`);
    if (node && i >= 0) node.outerHTML = exCard(s.exercises[i], i);
    // aktuelle Hervorhebung kann wechseln
    if (!focusMode()) s.exercises.forEach((e, j) => { const n = el.querySelector(`[data-ex="${CSS.escape(e.uid)}"]`); if (n) n.classList.toggle('cur', s.exercises.findIndex(x => x.sets.some(y => !y.done)) === j); });
    const { t, d } = counts();
    const pr = el.querySelector('#ses-prog'); if (pr) pr.textContent = `${d}/${t} Sätze`;
    const vs = el.querySelector('#ses-vs'); if (vs) vs.innerHTML = vsText();
    const bar = el.querySelector('.progress i'); if (bar) bar.style.width = `${t ? Math.round(d / t * 100) : 0}%`;
    el.querySelector('#restslot').innerHTML = restBar();
  }

  const findSet = node => {
    const exUid = node.closest('[data-ex]')?.dataset.ex, setId = node.closest('[data-set]')?.dataset.set;
    const ex = s.exercises.find(e => e.uid === exUid);
    return { ex, set: ex?.sets.find(x => x.id === setId), exUid };
  };

  function readCell(input, ex, set) {
    const f = input.dataset.f; const raw = input.value.trim();
    const n = raw === '' ? null : parseNum(raw);
    if (raw !== '' && (n == null || n < 0)) { input.setAttribute('aria-invalid', 'true'); toast('Ungültige Zahl.', { type: 'err' }); return false; }
    input.removeAttribute('aria-invalid');
    if (f === 'w') {
      if (n != null && n > 1000) { toast('Gewicht unplausibel.', { type: 'err' }); return false; }
      const ps = ex.per_side && perSideOK(V(ex.variant_id));
      const old = set.weight_kg;
      set.weight_kg = n == null ? null : round(ps ? fromPerSide(toKg(n, unit), ex.bar_kg) : toKg(n, unit), 3);
      carryWeight(ex, set, old);
    }
    if (f === 'reps') { if (n != null && (n > 500 || !Number.isInteger(n))) { toast('Wiederholungen: ganze Zahl bis 500.', { type: 'err' }); return false; } set.reps = n; }
    if (f === 'sec') set.sec = n;
    if (f === 'dist') set.dist_m = n;
    if (f === 'rir') set.rir = n;
    if (set.done) ev('set_edit', { set_id: set.id, f, v: n });
    return true;
  }

  /** Geändertes Gewicht eines offenen Satzes auf die folgenden offenen Sätze gleichen Typs übertragen –
   *  nur dort, wo noch der alte Wert (oder nichts) steht; Pyramiden mit eigenen Gewichten bleiben unberührt. */
  function carryWeight(ex, set, old) {
    if (set.done || set.weight_kg == null || set.weight_kg === old) return;
    const i0 = ex.sets.indexOf(set);
    const ps = ex.per_side && perSideOK(V(ex.variant_id));
    ex.sets.forEach((x, j) => {
      if (j <= i0 || x.done || x.type !== set.type || !(x.weight_kg == null || x.weight_kg === old)) return;
      x.weight_kg = set.weight_kg;
      const inp = el.querySelector(`tr[data-set="${CSS.escape(x.id)}"] input[data-f=w]`); // Tabellenansicht: Feld sofort mitziehen
      if (inp) inp.value = fmtNum(fromKg(ps ? toPerSide(x.weight_kg, ex.bar_kg) : x.weight_kg, unit), 2).replace(/\./g, '');
    });
  }

  function startRest(sec, setId) {
    if (!p.autoRest || !sec) return;
    s.rest = { until: new Date(Date.now() + sec * 1000).toISOString(), total: sec, set_id: setId, notified: false };
    restKlein = false; tonBereit(); syncLive();
  }

  function toggleCheck(btn) {
    const { ex, set, exUid } = findSet(btn); if (!set) return;
    const now = Date.now();
    if (lastTap[set.id] && now - lastTap[set.id] < 450) return; // Doppeltipp erzeugt keinen Doppelsatz
    lastTap[set.id] = now;
    const row = btn.closest('[data-set]');
    row.querySelectorAll('input.cell').forEach(inp => readCell(inp, ex, set));
    if (!set.done) {
      // leere Felder mit Platzhalter (letzte Leistung bzw. Ziel) übernehmen
      row.querySelectorAll('input.cell').forEach(inp => {
        if (inp.value.trim() === '' && inp.placeholder && !/–/.test(inp.placeholder)) { inp.value = inp.placeholder; readCell(inp, ex, set); }
        else if (inp.value.trim() === '' && inp.dataset.f === 'reps' && set.target) { set.reps = set.target[0]; }
        else if (inp.value.trim() === '' && inp.dataset.f === 'sec' && set.target) { set.sec = set.target[0]; }
      });
      const v = V(ex.variant_id);
      if (set.unit === 'reps' && set.reps == null) { toast('Bitte Wiederholungen eintragen.', { type: 'err' }); return; }
      set.done = true; set.done_at = new Date().toISOString();
      ev('set_done', { set_id: set.id, variant_id: ex.variant_id });
      toast(`${setLabel(ex, set)}: ${setText(set, v)}`, { type: 'ok', ms: 2200 });
      rekordCheck(ex, set, v);
      // Superset: Pause erst nach der letzten Übung der Gruppe
      const grp = ex.superset ? s.exercises.filter(e => e.superset === ex.superset) : [ex];
      const lastInGroup = grp[grp.length - 1] === ex;
      if (lastInGroup) startRest(set.type === 'warmup' ? Math.min(60, set.rest) : set.rest || v?.rest, set.id);
      if (p.haptics) haptic(15);
      if (focusMode()) fxAdvance(ex, set);
    } else {
      set.done = false; delete set.done_at; delete set.pr;
      ev('set_undo', { set_id: set.id });
      if (s.rest?.set_id === set.id) { s.rest = null; syncLive(); }
    }
    save();
    patchEx(exUid);
  }

  function exMenu(exUid) {
    const ex = s.exercises.find(e => e.uid === exUid); const v = V(ex.variant_id);
    const idx = s.exercises.indexOf(ex);
    // Fokusansicht: Satztyp und „Gewicht pro Seite“ stehen hier statt als eigene Zeilen in der Karte
    const fx = focusMode(), cur = fx ? selSet(ex) : null;
    const sh = openSheet(`<div class="list">
      <button class="li" data-m="info"><span class="thumb">${icon('cube')}</span><span class="grow">Anleitung &amp; 3D</span></button>
      <button class="li" data-m="swap"><span class="thumb">${icon('swap')}</span><span class="grow">Alternative wählen<br><span class="sub">Gerät besetzt oder fehlt</span></span></button>
      ${cur ? `<button class="li" data-m="settype"><span class="thumb">${icon('edit')}</span><span class="grow">Satztyp ändern<br><span class="sub">${esc(setLabel(ex, cur))}: ${esc(SET_TYPES[cur.type])}</span></span></button>` : ''}
      ${fx && perSideOK(v) ? `<button class="li" data-m="pside"><span class="thumb">${icon('dumbbell')}</span><span class="grow">${ex.per_side ? 'Gesamtgewicht eingeben' : 'Gewicht pro Seite eingeben'}<br><span class="sub">${ex.per_side ? 'statt Scheiben pro Seite' : 'Scheiben pro Seite, Stange wird dazugerechnet'}</span></span></button>` : ''}
      <button class="li" data-m="note"><span class="thumb">${icon('edit')}</span><span class="grow">Notiz</span></button>
      <button class="li" data-m="gear"><span class="thumb">${icon('settings')}</span><span class="grow">Geräte-Einstellung merken<br><span class="sub">${esc(gearOf(ex.variant_id).note || 'z. B. Sitz 4, Lehne 2, Griff mittel – erscheint beim nächsten Mal')}</span></span></button>
      <button class="li" data-m="ss" ${idx >= s.exercises.length - 1 && !ex.superset ? 'disabled' : ''}><span class="thumb">${icon('link')}</span><span class="grow">${ex.superset ? 'Superset auflösen' : 'Superset mit nächster Übung'}</span></button>
      <button class="li" data-m="up" ${idx === 0 ? 'disabled' : ''}><span class="thumb">${icon('up')}</span><span class="grow">Nach oben</span></button>
      <button class="li" data-m="down" ${idx === s.exercises.length - 1 ? 'disabled' : ''}><span class="thumb">${icon('down')}</span><span class="grow">Nach unten</span></button>
      <button class="li" data-m="delset" ${!ex.sets.length ? 'disabled' : ''}><span class="thumb">${icon('trash')}</span><span class="grow">Letzten Satz löschen</span></button>
      <button class="li" data-m="del"><span class="thumb" style="color:var(--err)">${icon('trash')}</span><span class="grow" style="color:var(--err)">Übung entfernen</span></button></div>`, { title: v?.name || 'Übung' });
    sh.el.onclick = async e => {
      const b = e.target.closest('[data-m]'); if (!b || b.disabled) return;
      const m = b.dataset.m; sh.close();
      if (m === 'info') { const { exerciseSheet } = await import('./exercise.js'); exerciseSheet(ex.variant_id); return; }
      if (m === 'swap') { swapSheet(ex); return; }
      if (m === 'settype') { const i = TYPE_CYCLE.indexOf(cur.type); cur.type = TYPE_CYCLE[(i + 1) % TYPE_CYCLE.length]; save(); patchEx(ex.uid); toast(`Satztyp: ${SET_TYPES[cur.type]}`, { ms: 1500 }); return; }
      if (m === 'pside') { ex.per_side = !ex.per_side; setGear(ex.variant_id, { perSide: ex.per_side, bar_kg: ex.bar_kg }); save(); patchEx(ex.uid); return; }
      if (m === 'gear') {
        const { promptDialog } = await import('../ui.js');
        const t = await promptDialog('Geräte-Einstellung (Sitzhöhe, Griff, Lehne …)', gearOf(ex.variant_id).note || ''); if (t == null) return;
        setGear(ex.variant_id, { note: t.trim().slice(0, 120) }); patchEx(ex.uid); toast(t.trim() ? 'Gemerkt – erscheint bei dieser Übung automatisch.' : 'Einstellung gelöscht.'); return;
      }
      if (m === 'note') {
        const { promptDialog } = await import('../ui.js');
        const t = await promptDialog('Notiz zur Übung', ex.note || ''); if (t == null) return;
        ex.note = t.slice(0, 500); save(); patchEx(ex.uid); return;
      }
      if (m === 'ss') {
        if (ex.superset) { const g = ex.superset; s.exercises.forEach(x => { if (x.superset === g) x.superset = null; }); }
        else { const nx = s.exercises[idx + 1]; const g = ex.superset || nx.superset || String.fromCharCode(65 + new Set(s.exercises.map(x => x.superset).filter(Boolean)).size); ex.superset = g; nx.superset = g; }
        save(); draw(); return;
      }
      if (m === 'up' || m === 'down') { const j = idx + (m === 'up' ? -1 : 1); [s.exercises[idx], s.exercises[j]] = [s.exercises[j], s.exercises[idx]]; save(); draw(); return; }
      if (m === 'delset') {
        const removed = ex.sets.pop(); ev('set_delete', { set_id: removed.id }); save(); patchEx(ex.uid);
        toast('Satz gelöscht.', { action: { label: 'Rückgängig', run: () => { ex.sets.push(removed); ev('set_restore', { set_id: removed.id }); save(); patchEx(ex.uid); } } });
        return;
      }
      if (m === 'del') {
        const pos = idx; s.exercises.splice(idx, 1); ev('ex_remove', { variant_id: ex.variant_id }); save(); draw();
        toast(`${v?.name || 'Übung'} entfernt.`, { action: { label: 'Rückgängig', run: () => { s.exercises.splice(pos, 0, ex); save(); draw(); } } });
      }
    };
  }

  function swapSheet(ex) {
    const v = V(ex.variant_id);
    const subs = substitutes(v, app.catalog, profile() || {}, { limit: 6 });
    const all = substitutes(v, app.catalog, {}, { limit: 4, onlyAvailable: false }).filter(x => !subs.some(y => y.id === x.id));
    const sh = openSheet(`<p class="small muted">Gefiltert nach Bewegungsmuster, Zielmuskeln, deiner Ausrüstung und Erfahrung. Gewichte werden nicht pauschal übertragen.</p>
      <div class="list" style="margin-top:8px">${subs.map(x => `<button class="li" data-id="${esc(x.id)}"><span class="grow"><span class="ttl">${esc(V(x.id).name)}</span><br><span class="sub">${esc(x.why)}${x.compromise ? ' · ' + esc(x.compromise) : ''}</span></span>${icon('swap')}</button>`).join('') || '<p class="muted small">Keine passende Alternative mit deiner Ausrüstung.</p>'}</div>
      ${all.length ? `<details style="margin-top:10px"><summary class="small">Weitere (andere Ausrüstung)</summary><div class="list">${all.map(x => `<button class="li" data-id="${esc(x.id)}"><span class="grow"><span class="ttl">${esc(V(x.id).name)}</span><br><span class="sub">${esc(x.why)}</span></span>${icon('swap')}</button>`).join('')}</div></details>` : ''}
      <label class="switch" style="margin-top:12px"><span class="small">Dauerhaft im Plan ersetzen (neue Planversion)</span><input type="checkbox" id="sw-perm"></label>`, { title: 'Alternative wählen' });
    sh.el.onclick = e => {
      const b = e.target.closest('[data-id]'); if (!b) return;
      const perm = sh.el.querySelector('#sw-perm').checked;
      const from = ex.variant_id, to = b.dataset.id;
      const done = ex.sets.filter(x => x.done);
      const pos = s.exercises.indexOf(ex);
      const fresh = mkExercise(to, ex.sets.filter(x => !x.done).map(x => ({ type: x.type, reps: x.target || [8, 12], unit: V(to)?.log_type === 'time' ? 'sec' : x.unit, rest: x.rest })), hist);
      fresh.swapped_from = from;
      if (done.length) { s.exercises.splice(pos + 1, 0, fresh); } else s.exercises.splice(pos, 1, fresh);
      ev('ex_swap', { from, to, reason: 'Nutzerwahl' });
      if (perm && s.plan_day_id) {
        const pl = JSON.parse(JSON.stringify(plan()));
        const d = pl.days.find(x => x.id === s.plan_day_id);
        const pe = d?.exercises.find(x => x.variant_id === from);
        if (pe) { pe.variant_id = to; pe.reason = `Ersatz für ${V(from)?.name} (deine Wahl)`; savePlan(pl, `Übung ersetzt: ${V(from)?.name} → ${V(to)?.name}`); toast('Plan aktualisiert (neue Version).'); }
      }
      save(); sh.close(); draw();
    };
  }

  function addExerciseSheet() {
    import('./exercise.js').then(m => m.pickExercise(id => {
      s.exercises.push(mkExercise(id, null, hist)); ev('ex_add', { variant_id: id }); save(); draw();
      setTimeout(() => el.querySelector(`[data-ex]:last-of-type`)?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' }), 50);
    }));
  }

  function applyVoice(text) {
    const r = parseSetCommand(text);
    if (!r.ok) { toast('Nicht verstanden. Beispiel: „Satz 2, 30 kg, 10 Wiederholungen“.', { type: 'err' }); return; }
    // Ziel: aktuelle Übung, Satz r.set (Arbeitssatz-Nummer) oder nächster offener Satz
    const ex = s.exercises.find(e => e.sets.some(x => !x.done)) || s.exercises[s.exercises.length - 1];
    if (!ex) { toast('Keine Übung in der Session.', { type: 'err' }); return; }
    let set = null;
    if (r.set) set = ex.sets.filter(x => x.type === 'work')[r.set - 1] || null;
    set ||= ex.sets.find(x => !x.done);
    const wkg = r.weight != null ? toKg(r.weight, r.unit) : null;
    const sh = openSheet(`<div class="stack"><p><b>${esc(V(ex.variant_id)?.name)}</b>${set ? '' : ' – neuer Satz'}</p>
      <div class="grid3"><div class="tile metric"><b>${r.set ?? '–'}</b><span>Satz</span></div><div class="tile metric"><b>${wkg != null ? fmtNum(fromKg(wkg, unit)) : '–'}</b><span>${unit}</span></div><div class="tile metric"><b>${r.reps ?? (r.sec != null ? r.sec + ' s' : '–')}</b><span>${r.sec != null ? 'Zeit' : 'Wdh.'}</span></div></div>
      ${r.ambiguous.map(a => `<p class="note warn">${esc(a)}</p>`).join('')}
      <p class="tiny">Erkannt aus: „${esc(text)}“</p>
      <div class="row" style="justify-content:flex-end"><button class="btn ghost" data-close>Verwerfen</button><button class="btn primary" data-ok>${icon('check')}Übernehmen</button></div></div>`, { title: 'Eingabe prüfen' });
    sh.el.querySelector('[data-ok]').onclick = () => {
      if (!set) { set = { id: uid('set'), type: 'work', unit: 'reps', rest: V(ex.variant_id)?.rest || p.restDefault, done: false }; ex.sets.push(set); }
      if (wkg != null) set.weight_kg = round(wkg, 3);
      if (r.reps != null) set.reps = r.reps;
      if (r.sec != null) set.sec = r.sec;
      if (r.rir != null) set.rir = r.rir;
      set.done = true; set.done_at = new Date().toISOString(); set.source = 'voice';
      ev('set_done', { set_id: set.id, via: 'voice' });
      startRest(set.rest, set.id);
      save(); sh.close(); patchEx(ex.uid);
      const vi = el.querySelector('#voice-in'); if (vi) vi.value = '';
      toast('Satz übernommen.', { type: 'ok', action: { label: 'Rückgängig', run: () => { set.done = false; ev('set_undo', { set_id: set.id }); save(); patchEx(ex.uid); } } });
    };
  }

  async function finishSheet() {
    const sum = sessionSummary(s, app.byId);
    const prs = newPRs({ ...s, ended_at: new Date().toISOString() }, sessions(), app.byId);
    const open = counts().t - counts().d;
    const pd = s.plan_day_id ? plan()?.days.find(d => d.id === s.plan_day_id) : null;
    const devi = [];
    if (pd) {
      for (const pe of pd.exercises) if (!s.exercises.some(e => e.variant_id === pe.variant_id || e.swapped_from === pe.variant_id)) devi.push(`${V(pe.variant_id)?.name} ausgelassen`);
      for (const e of s.exercises) if (e.swapped_from) devi.push(`${V(e.swapped_from)?.name} → ${V(e.variant_id)?.name}`);
      for (const e of s.exercises) if (!pd.exercises.some(pe => pe.variant_id === e.variant_id) && !e.swapped_from) devi.push(`${V(e.variant_id)?.name} ergänzt`);
    }
    const muscles = Object.entries(sum.muscles).sort((a, b) => b[1].direct - a[1].direct).slice(0, 6);
    const ana = liftAnalogy(sum.volume_kg);
    const prevSame = doneSessions().find(x => x.id !== s.id && ((s.plan_day_id && x.plan_day_id === s.plan_day_id) || x.title === s.title));
    const prevVol = prevSame ? (prevSame.summary?.volume_kg ?? sessionSummary(prevSame, app.byId).volume_kg) : 0;
    const srcTpl = s.template_id ? store.get('templates', s.template_id) : null;
    const volPct = prevVol > 0 && sum.volume_kg > 0 ? sum.volume_kg / prevVol - 1 : null;
    const sh = openSheet(`<div class="stack">
      <div class="grid3"><div class="tile metric"><b>${fmtDuration(sum.duration_sec)}</b><span>Dauer</span></div><div class="tile metric"><b>${sum.work_sets}</b><span>Arbeitssätze</span></div><div class="tile metric"><b>${fmtNum(fromKg(sum.volume_kg, unit), 0)}</b><span>Volumen (${unit}·Wdh.)</span></div></div>
      ${ana ? `<div class="card raised lift-fun"><p class="kicker">HEUTE BEWEGT</p><p><b>${fmtNum(fromKg(sum.volume_kg, unit), 0)} ${unit}</b> – so viel wie ${fmtNum(ana.count, 1)} ${esc(ana.name)} <span class="muted small">(je ${esc(ana.each)})</span></p></div>` : ''}
      ${volPct != null ? `<p class="small vslast ${volPct > 0.005 ? 'up' : volPct < -0.005 ? 'down' : ''}">${volPct > 0.005 ? '▲' : volPct < -0.005 ? '▼' : '='} ${fmtNum(Math.abs(volPct) * 100, 0)} % Volumen gegenüber „${esc(prevSame.title)}“ am ${new Date(prevSame.started_at).toLocaleDateString('de-DE')}</p>` : ''}
      <details><summary class="small">Wie wird Volumen berechnet?</summary><p class="small muted">${esc(VOLUME_DEFINITION)}</p></details>
      ${prs.length ? `<div class="card raised"><b>${icon('trophy', 'width="18" height="18" style="color:var(--accent);vertical-align:-3px"')} Neue Bestleistungen</b><ul class="small">${prs.map(x => `<li>${esc(V(x.variant_id)?.name)}: ${x.kind === 'weight' ? `${fmtNum(fromKg(x.value, unit))} ${unit} (vorher ${fmtNum(fromKg(x.prev, unit))})` : x.kind === 'e1rm' ? `geschätztes 1RM ${fmtNum(fromKg(x.value, unit))} ${unit}` : x.kind === 'volume' ? `Volumen ${fmtNum(fromKg(x.value, unit), 0)}` : `${x.value} Wdh.`}</li>`).join('')}</ul></div>` : ''}
      ${muscles.length ? `<div><p class="label">Muskelschwerpunkte (direkte/indirekte Sätze)</p><div class="chips" style="margin-top:6px">${muscles.map(([m, c]) => `<span class="chip static">${esc(MUSCLE_NAMES[m] || m)} ${c.direct}/${c.indirect}</span>`).join('')}</div></div>` : ''}
      ${devi.length ? `<div><p class="label">Abweichungen vom Plan</p><ul class="small muted">${devi.map(d => `<li>${esc(d)}</li>`).join('')}</ul></div>` : ''}
      ${open ? `<p class="note warn">${open} Satz/Sätze nicht abgeschlossen – sie werden nicht gewertet.</p>` : ''}
      <label class="field"><span>Gesamtanstrengung (optional, RPE 1–10)</span><select class="input" id="fin-rpe"><option value="">–</option>${[...Array(10)].map((_, i) => `<option ${s.rpe === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></label>
      <label class="field"><span>Notiz</span><textarea class="input" id="fin-note" maxlength="1000">${esc(s.notes || '')}</textarea></label>
      ${srcTpl ? `<label class="switch"><span>Workout „${esc(srcTpl.title)}“ mit den heutigen Werten aktualisieren</span><input type="checkbox" id="fin-upd"></label>` : ''}
      <label class="switch"><span>Als neues Workout speichern</span><input type="checkbox" id="fin-tpl"></label>
      ${mod('community') ? `<label class="switch"><span>Im Community-Feed teilen (Vorschau folgt, Standard: aus)</span><input type="checkbox" id="fin-share"></label>` : ''}
      <div class="row" style="justify-content:flex-end"><button class="btn ghost" data-close>Weiter trainieren</button><button class="btn primary" data-fin>${icon('check')}Speichern</button></div></div>`, { title: 'Training abschließen' });
    sh.el.querySelector('[data-fin]').onclick = async () => {
      s.rpe = parseInt(sh.el.querySelector('#fin-rpe').value) || null;
      s.notes = sh.el.querySelector('#fin-note').value.trim();
      const tpl = sh.el.querySelector('#fin-tpl').checked;
      const upd = !!sh.el.querySelector('#fin-upd')?.checked;
      const share = sh.el.querySelector('#fin-share')?.checked;
      if (s.status === 'paused') { s.paused_ms += Date.now() - new Date(s.paused_at).getTime(); s.paused_at = null; }
      s.status = 'done'; s.ended_at = new Date().toISOString(); s.rest = null; syncLive();
      // nicht abgeschlossene, leere Sätze entfernen (bleiben als Plan-Abweichung sichtbar)
      for (const e of s.exercises) e.sets = e.sets.filter(x => x.done);
      s.exercises = s.exercises.filter(e => e.sets.length);
      s.summary = sessionSummary(s, app.byId); s.prs = prs;
      ev('finish');
      writing = true; store.put('sessions', s); writing = false;
      // Workout (Vorlage) aus dieser Einheit: Übungen mit Sätzen, Ziel-Wdh. und dem Gewicht, das du heute genommen hast
      const tplExercises = () => s.exercises.map(e => ({ variant_id: e.variant_id, sets: e.sets.map(x => ({ type: x.type, reps: x.target || [x.reps || 8, x.reps || 12], kg: x.weight_kg ?? null, weight_kg: x.weight_kg ?? null, unit: x.unit, rest: x.rest })) }));
      const nowIso = new Date().toISOString();
      if (tpl) store.put('templates', { id: uid('tpl'), title: s.title, sport: s.sport || 'strength', exercises: tplExercises(), created_at: nowIso, updated_at: nowIso });
      if (upd && srcTpl && s.exercises.length) store.put('templates', { ...srcTpl, exercises: tplExercises(), updated_at: nowIso });
      const last = doneSessions().filter(x => x.id !== s.id)[0];
      if (last && (Date.parse(s.started_at) - Date.parse(last.started_at)) > 14 * 86400000) grantXP(`comeback:${s.id}`, 'comeback');
      const xp = grantXP(`workout:${s.id}`, s.exercises.every(e => V(e.variant_id)?.pattern === 'mobility') ? 'mobility_done' : 'workout_completed');
      sh.close();
      try { (await import('./community.js')).stopLive(); } catch { /* */ }
      toast(`Gespeichert${xp ? ` · +${xp} XP` : ''}.`, { type: 'ok' });
      go(`hist-${s.id}`);
      if (share) setTimeout(() => import('./community.js').then(m => m.shareSessionSheet(s.id)), 300);
      else if (prs.length && mod('community')) setTimeout(() => import('./motivation.js').then(m => m.rekordFragen(s.title, prs.map(x => ({ name: V(x.variant_id)?.name, kind: x.kind, value: x.kind === 'reps' ? x.value : fromKg(x.value, unit), unit })))), 700); // „Mit Freunden teilen?“
    };
  }

  draw();
  if (mod('community') && p.liveShare) import('./community.js').then(m => m.updateLive(s)).catch(() => { });

  // Ereignisse
  const offDel = delegate(el, {
    check: b => toggleCheck(b),
    stype: b => { const { set, exUid } = findSet(b); const i = TYPE_CYCLE.indexOf(set.type); set.type = TYPE_CYCLE[(i + 1) % TYPE_CYCLE.length]; save(); patchEx(exUid); toast(`Satztyp: ${SET_TYPES[set.type]}`, { ms: 1500 }); },
    addset: b => {
      const ex = s.exercises.find(e => e.uid === b.closest('[data-ex]').dataset.ex);
      const last = ex.sets[ex.sets.length - 1];
      ex.sets.push({ id: uid('set'), type: 'work', target: last?.target || null, unit: last?.unit || 'reps', rest: last?.rest || p.restDefault, weight_kg: last?.weight_kg ?? null, reps: null, done: false });
      fxSel[ex.uid] = ex.sets[ex.sets.length - 1].id; fxEx = ex.uid;
      ev('set_add', {}); save(); patchEx(ex.uid);
    },
    fxsel: b => { const exUid = b.closest('[data-ex]').dataset.ex; fxSel[exUid] = b.dataset.sid; patchEx(exUid); el.querySelector(`[data-ex="${CSS.escape(exUid)}"] .fx-in`)?.focus({ preventScroll: true }); },
    fxopen: b => { fxEx = b.closest('[data-ex]').dataset.ex; draw(); el.querySelector(`[data-ex="${CSS.escape(fxEx)}"]`)?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' }); },
    fxadj: b => {
      const ex = s.exercises.find(e => e.uid === b.closest('[data-ex]').dataset.ex); if (!ex) return;
      const set = selSet(ex); if (!set) return;
      // erst übernehmen, was gerade im Feld steht
      b.closest('[data-set]')?.querySelectorAll('input.cell').forEach(inp => readCell(inp, ex, set));
      const d = Number(b.dataset.d), prev = prevOf(ex, set);
      if (b.dataset.k === 'w') { const step = unit === 'kg' ? 2.5 : toKg(5, 'lb'); const base = set.weight_kg ?? prev?.weight_kg ?? 0; const old = set.weight_kg; set.weight_kg = Math.max(0, round(base + d * step, 3)); carryWeight(ex, set, old); }
      else if (b.dataset.k === 's') set.sec = Math.max(0, (set.sec ?? prev?.sec ?? set.target?.[0] ?? 0) + d);
      else set.reps = Math.max(0, (set.reps ?? prev?.reps ?? set.target?.[0] ?? 0) + d);
      if (set.done) ev('set_edit', { set_id: set.id, f: b.dataset.k, v: b.dataset.k === 'w' ? set.weight_kg : b.dataset.k === 's' ? set.sec : set.reps });
      save(); patchEx(ex.uid);
    },
    logview: b => { const v = b.dataset.v === 'table' ? 'table' : 'focus'; if (v === (focusMode() ? 'focus' : 'table')) return; p.logView = v; setPrefs({ logView: v }); draw(); },
    adj: b => {
      const ex = s.exercises.find(e => e.uid === b.closest('[data-ex]').dataset.ex);
      const set = ex.sets.find(x => !x.done); if (!set) return;
      const d = Number(b.dataset.d);
      if (b.dataset.k === 'w') { const step = unit === 'kg' ? 2.5 : toKg(5, 'lb'); /* pro Seite: halber Schritt je Seite = gleicher Gesamtschritt */ const base = set.weight_kg ?? L(ex)?.sets.find(x => x.type === set.type)?.weight_kg ?? 0; const old = set.weight_kg; set.weight_kg = Math.max(0, round(base + d * step, 3)); carryWeight(ex, set, old); }
      else { const base = set.reps ?? L(ex)?.sets.find(x => x.type === set.type)?.reps ?? set.target?.[0] ?? 0; set.reps = Math.max(0, base + d); }
      save(); patchEx(ex.uid);
    },
    menu: b => exMenu(b.closest('[data-ex]').dataset.ex),
    applyprog: b => {
      const ex = s.exercises.find(e => e.uid === b.closest('[data-ex]').dataset.ex); if (!ex?.progression?.weight_kg) return;
      for (const x of ex.sets) if (!x.done && x.type === 'work') x.weight_kg = ex.progression.weight_kg;
      ex.prog_applied = true; ev('prog_apply', { variant_id: ex.variant_id, weight_kg: ex.progression.weight_kg }); save(); patchEx(ex.uid);
    },
    pside: b => {
      const ex = s.exercises.find(e => e.uid === b.closest('[data-ex]').dataset.ex); if (!ex) return;
      ex.per_side = b.dataset.v === '1'; setGear(ex.variant_id, { perSide: ex.per_side, bar_kg: ex.bar_kg }); save(); patchEx(ex.uid);
    },
    bar: async b => {
      const ex = s.exercises.find(e => e.uid === b.closest('[data-ex]').dataset.ex); if (!ex) return;
      const { promptDialog } = await import('../ui.js');
      const t = await promptDialog(`Gewicht der Stange (${unit})`, fmtNum(fromKg(ex.bar_kg, unit), 2)); if (t == null) return;
      const n = parseNum(t); if (!(n >= 0 && n <= 60)) { toast('Stangengewicht 0–60.', { type: 'err' }); return; }
      ex.bar_kg = round(toKg(n, unit), 3); setGear(ex.variant_id, { bar_kg: ex.bar_kg, perSide: ex.per_side });
      save(); patchEx(ex.uid); toast('Stange gespeichert. Gesamtgewichte werden neu berechnet, sobald du einen Wert änderst.', { ms: 3000 });
    },
    info: b => { const ex = s.exercises.find(e => e.uid === b.closest('[data-ex]').dataset.ex); import('./exercise.js').then(m => m.exerciseSheet(ex.variant_id)); },
    addex: () => addExerciseSheet(),
    rest: b => { if (!s.rest) return; const d = Number(b.dataset.d); s.rest.until = new Date(Math.max(Date.now(), new Date(s.rest.until).getTime() + d * 1000)).toISOString(); if (d > 0) s.rest.total = (s.rest.total || 0) + d; s.rest.notified = false; save(); el.querySelector('#restslot').innerHTML = restBar(); syncLive(); },
    restskip: () => { s.rest = null; save(); el.querySelector('#restslot').innerHTML = ''; syncLive(); },
    restklein: () => { restKlein = true; el.querySelector('#restslot').innerHTML = restBar(); },
    restgross: () => { restKlein = false; el.querySelector('#restslot').innerHTML = restBar(); },
    pause: () => {
      if (s.status === 'paused') { s.paused_ms += Date.now() - new Date(s.paused_at).getTime(); s.paused_at = null; s.status = 'active'; ev('resume'); }
      else { s.status = 'paused'; s.paused_at = new Date().toISOString(); ev('pause'); }
      save(); draw();
    },
    finish: () => finishSheet(),
    discard: async () => {
      if (!await confirmDialog('Training verwerfen? Alle Sätze dieser Session werden gelöscht.', { ok: 'Verwerfen', danger: true })) return;
      s.rest = null; syncLive();
      store.del('sessions', s.id); try { (await import('./community.js')).stopLive(); } catch { /* */ }
      toast('Verworfen.'); go('today');
    },
    rename: async () => { const { promptDialog } = await import('../ui.js'); const t = await promptDialog('Titel', s.title); if (t) { s.title = t.slice(0, 80); save(); draw(); } },
    // Diktat (dictation.js): ein Befehl, endet nach dem Satz bzw. kurzer Pause; Stopp-Knopf schwebt sichtbar
    mic: () => dictate({ once: true, maxMs: 20000, button: () => el.querySelector('[data-act=mic]'),
      onText: t => { const inp = el.querySelector('#voice-in'); if (inp) inp.value = t; },
      onDone: (t, why) => { if (why === 'stopped' && t.trim()) applyVoice(t); } })
  });
  el.addEventListener('input', e => {
    const inp = e.target.closest('input.cell[data-f=w]'); if (!inp) return;
    const tot = inp.parentElement.querySelector('.tot'); if (!tot) return;
    const { ex } = findSet(inp); const n = parseNum(inp.value.trim());
    tot.textContent = n != null && n >= 0 ? `= ${fmtNum(fromKg(fromPerSide(toKg(n, unit), ex.bar_kg), unit))} ${unit}` : '';
  });
  el.addEventListener('change', e => {
    const inp = e.target.closest('input.cell'); if (!inp) return;
    const { ex, set } = findSet(inp); if (!set) return;
    if (readCell(inp, ex, set)) save();
  });
  el.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.closest('input.cell')) { e.preventDefault(); const row = e.target.closest('[data-set]'); if (!row) return; const inputs = [...row.querySelectorAll('input.cell')]; const i = inputs.indexOf(e.target); if (i < inputs.length - 1) inputs[i + 1].focus(); else row.querySelector('[data-act=check]').click(); }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-act=rename]')) { e.preventDefault(); e.target.click(); }
  });
  el.addEventListener('submit', e => { if (e.target.matches('[data-voice]')) { e.preventDefault(); const t = el.querySelector('#voice-in').value; if (t.trim()) applyVoice(t); } });

  const onTick = () => {
    if (!s.rest) return;
    const left = Math.ceil((new Date(s.rest.until) - Date.now()) / 1000);
    const b = el.querySelector('[data-rest]'); if (b) b.textContent = left > 0 ? fmtDuration(left, true) : '0:00';
    const ring = el.querySelector('[data-ring]');
    if (ring) ring.setAttribute('stroke-dashoffset', (RING * (1 - Math.max(0, Math.min(1, left / Math.max(1, s.rest.total || 60))))).toFixed(1));
    el.querySelector('.restpanel')?.classList.toggle('ende', left <= 5);
    if (left <= 0 && !s.rest.notified) {
      s.rest.notified = true; save(); syncLive(); pieps();
      if (p.haptics) haptic([60, 40, 60]);
      toast('Pause vorbei – nächster Satz.', { type: 'ok', ms: 2500 });
      if (p.audioCues) speak('Pause vorbei.');
    }
    if (left < -3) { s.rest = null; save(); el.querySelector('#restslot').innerHTML = ''; }
  };
  document.addEventListener('athvx:tick', onTick);
  syncLive(); // nach einem Neustart: laufende Pause wieder anzeigen bzw. alte Anzeige beenden
  const liveTimer = setInterval(() => { if (mod('community') && p.liveShare) import('./community.js').then(m => m.updateLive(s)).catch(() => { }); }, 60000);
  const offStore = store.on(c => {
    if (writing) return;
    if (c === 'sessions' || c === '*') {
      const fresh = activeSession();
      if (!fresh) { go('today'); return; }
      if (fresh.id === s.id && fresh.rev > s.rev && !el.contains(document.activeElement?.closest?.('input.cell') || null)) { s = fresh; draw(); }
    }
  });
  return () => { offDel(); document.removeEventListener('athvx:tick', onTick); clearInterval(liveTimer); offStore(); };
}

// ------------------------------------------------------------------ Replay (Kap. 19)
export function replay(el, id) {
  const s = store.get('sessions', id);
  if (!s) { el.innerHTML = `<div class="empty">${icon('info')}<p>Training nicht gefunden.</p><a class="btn" href="#history">Zum Verlauf</a></div>`; return; }
  const tl = replayTimeline(s, app.byId);
  let t = 0, playing = !reducedMotion(), speed = 30, raf = null, last = null;
  el.innerHTML = `<a class="back" href="#hist-${esc(id)}">${icon('left', 'width="16" height="16"')}Zurück</a>
    <header class="pagehead"><div><h1>Replay</h1><p>${esc(s.title)} · ${new Date(s.started_at).toLocaleDateString('de-DE')} · aus ${tl.items.length} aufgezeichneten Ereignissen</p></div></header>
    <div class="card hero stack"><div class="row between"><div><p class="kicker" id="rp-kind">START</p><h2 id="rp-name">Bereit</h2><p class="muted" id="rp-set"></p></div><b class="tnum" id="rp-t" style="font:800 30px var(--display)">0:00</b></div>
      <input type="range" id="rp-scrub" min="0" max="${Math.max(1, Math.round(tl.duration))}" value="0" aria-label="Zeitpunkt">
      <div class="row"><button class="btn primary icon" id="rp-play" aria-label="Abspielen/Pause">${icon(playing ? 'pause' : 'play')}</button><div class="seg">${[10, 30, 60].map(x => `<button data-sp="${x}" aria-pressed="${x === speed}">${x}×</button>`).join('')}</div></div></div>
    <div class="card" style="margin-top:14px"><h3>Zeitleiste</h3><div class="list" id="rp-list" style="margin-top:8px">${tl.items.map((it, i) => `<button class="li" data-i="${i}" style="min-height:44px"><span class="tnum small muted" style="width:56px">${fmtDuration(it.t, true)}</span><span class="grow small">${it.kind === 'set' ? `${esc(it.name)} · ${esc(setLine(it.set))}${it.set.type !== 'work' ? ` (${SET_TYPES[it.set.type]})` : ''}` : it.kind === 'pause' ? 'Pause gestartet' : it.kind === 'resume' ? 'Fortgesetzt' : it.kind === 'ex_swap' ? `Übung getauscht: ${esc(V(it.data.from)?.name)} → ${esc(V(it.data.to)?.name)}` : 'Übung hinzugefügt'}</span></button>`).join('') || '<p class="muted small">Keine Zeitstempel vorhanden.</p>'}</div>
    <p class="tiny" style="margin-top:10px">Wiedergabe nur aus gespeicherten Ereignissen. Fehlende Daten bleiben Lücken; es wird keine Bewegung animiert, die nicht aufgezeichnet wurde.</p></div>`;
  const show = () => {
    const cur = [...tl.items].reverse().find(it => it.t <= t);
    el.querySelector('#rp-t').textContent = fmtDuration(t, true);
    el.querySelector('#rp-scrub').value = Math.round(t);
    el.querySelector('#rp-kind').textContent = cur ? (cur.kind === 'set' ? 'SATZ' : 'EREIGNIS') : 'START';
    el.querySelector('#rp-name').textContent = cur ? (cur.kind === 'set' ? cur.name : cur.kind === 'pause' ? 'Pause' : cur.kind === 'resume' ? 'Weiter' : 'Wechsel') : 'Bereit';
    el.querySelector('#rp-set').textContent = cur?.kind === 'set' ? setLine(cur.set) : '';
    el.querySelectorAll('#rp-list [data-i]').forEach(b => b.style.background = tl.items[b.dataset.i] === cur ? 'var(--accent-dim)' : '');
  };
  const loop = ts => {
    if (last != null && playing) { t = Math.min(tl.duration, t + (ts - last) / 1000 * speed); if (t >= tl.duration) playing = false; show(); }
    last = ts; raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop); show();
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.id === 'rp-play') { if (t >= tl.duration) t = 0; playing = !playing; b.innerHTML = icon(playing ? 'pause' : 'play'); }
    if (b.dataset.sp) { speed = Number(b.dataset.sp); el.querySelectorAll('[data-sp]').forEach(x => x.setAttribute('aria-pressed', x === b)); }
    if (b.dataset.i) { t = tl.items[b.dataset.i].t; playing = false; el.querySelector('#rp-play').innerHTML = icon('play'); show(); }
  };
  el.querySelector('#rp-scrub').oninput = e => { t = Number(e.target.value); playing = false; show(); };
  return () => cancelAnimationFrame(raf);
}
