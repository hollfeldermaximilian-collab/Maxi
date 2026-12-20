// Training nach Sportart: Kacheln für die Trainings-Übersicht, Seite je Sportart (Workouts · Verlauf · Statistik),
// einfacher Workout-Editor, eigene Übungen und ein Timer für Ausdauer-Workouts (gleichmäßig oder Intervalle).
// Routen: #sport-<key>[:<tab>], #sport-play:<vorlage>, #workout-new:<sport>, #workout-<vorlage>.
import { icon, esc, openSheet, toast, confirmDialog, lineChart, bars, haptic } from '../ui.js';
import { store } from '../store.js';
import { app, V, vname, prefs, plan, doneSessions, activities, customExercises, grantXP } from '../app.js';
import { localDate, uid, parseNum, parseLocalDate, isoWeek, round, WEEKDAYS_LONG } from '../core/util.js';
import { fmtNum, fmtDist, fmtDuration, fmtPace, fromKg, toKg } from '../core/units.js';
import { isWork, sessionSummary, lastPerformance, e1rmEligible } from '../core/stats.js';
import {
  SPORT_TYPES, sportInfo, sportOfActivity, sportOfSession, templateSport, isCardioTemplate, CATEGORIES, normalizeCustomExercise,
  strengthExercises, rowOf, buildCardioSteps, cardioConfig, expandSteps, templateSummary, sortTemplates, duplicateTemplate,
  favoriteExercises, favoritePeriods, exerciseProgress, cardioWeekly, cardioBests, bestSetsLine, sportTileInfo
} from '../core/sports.js';
import { cap } from '../platform.js';
import { pageHead, delegate } from './common.js';
import { go } from '../main.js';

// ------------------------------------------------------------------ Symbole
const EXTRA_ICONS = {
  walk: '<circle cx="13" cy="4.2" r="1.8"/><path d="M10.5 21l2.2-6.2-2.6-2.8 1-5 3.6 3.1H18"/><path d="M10.1 12l-3 2.3-.9 3.6"/><path d="M12.7 14.8l3.3 6.2"/>',
  hike: '<path d="M2.5 20 9 9.5l4.2 6.3 2.9-4.1L21.5 20z"/><path d="m7.6 11.8 1.6 1.4 1.5-1.1"/><circle cx="17" cy="5" r="1.6"/>',
  row: '<path d="M3 16.5h18l-2.2 3.5H5.2z"/><path d="M5.5 16.5 17.5 5"/><circle cx="9.5" cy="9.5" r="1.7"/><path d="M11 12.3l2.3 2"/>',
  other: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v9M7.5 12h9"/>'
};
const ICON_NAME = { strength: 'dumbbell', run: 'run', bike: 'bike', swim: 'swim', hiit: 'bolt', yoga: 'body' };
export function sportIcon(key, attrs = '') {
  if (ICON_NAME[key]) return icon(ICON_NAME[key], attrs);
  const p = EXTRA_ICONS[key] || EXTRA_ICONS.other;
  return `<svg ${/\b(width|class)=/.test(attrs) ? '' : 'class="ico" '}viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${attrs}>${p}</svg>`;
}

// ------------------------------------------------------------------ Hilfen
const unitW = () => prefs().units;
const kgText = kg => kg == null || !(kg > 0) ? '' : `${fmtNum(fromKg(kg, unitW()), 2)} ${unitW()}`;
function dateText(d) {
  if (!d) return '';
  const t = localDate();
  const diff = Math.round((parseLocalDate(t) - parseLocalDate(d)) / 86400000);
  if (diff === 0) return 'heute';
  if (diff === 1) return 'gestern';
  if (diff > 1 && diff < 7) return `vor ${diff} Tagen`;
  return parseLocalDate(d).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: d.slice(0, 4) === t.slice(0, 4) ? undefined : 'numeric' });
}
const actSport = key => key; // Schlüssel gespeicherter Aktivitäten = Sportart-Schlüssel (run, bike, walk, hike, swim, row, hiit, yoga, other)
const templates = () => store.all('templates');
const sessionsOf = key => doneSessions().filter(s => sportOfSession(s, app.byId) === key);
const activitiesOf = key => activities().filter(a => sportOfActivity(a) === key);
function actLine(a) {
  const sp = templateSportInfo(a);
  const parts = [a.distance_m ? fmtDist(a.distance_m, prefs().dist) : null, a.duration_sec ? fmtDuration(a.duration_sec) : null];
  if (a.distance_m >= 200 && a.duration_sec) {
    if (sp.speed) parts.push(`${fmtNum(a.distance_m / a.duration_sec * 3.6, 1)} km/h`);
    else if (sp.pace) parts.push(fmtPace(a.duration_sec / (a.distance_m / 1000), prefs().dist));
    else if (sp.per100) parts.push(`${fmtDuration(a.duration_sec / (a.distance_m / 100), true)}/100 m`);
    else if (sp.per500) parts.push(`${fmtDuration(a.duration_sec / (a.distance_m / 500), true)}/500 m`);
  }
  return parts.filter(Boolean).join(' · ');
}
const templateSportInfo = a => sportInfo(sportOfActivity(a));

/** TTS: Claude-Sprachausgabe, sonst die Sprachausgabe des Browsers. */
function say(text) {
  try {
    if (cap.tts) { cap.tts.speak(text, { language: 'de' }).catch(() => { }); return; }
    if ('speechSynthesis' in window) { const u = new SpeechSynthesisUtterance(text); u.lang = 'de-DE'; speechSynthesis.cancel(); speechSynthesis.speak(u); }
  } catch { /* keine Sprachausgabe */ }
}
let audioCtx = null;
function beep(freq = 880, ms = 160) {
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.frequency.value = freq; o.type = 'sine';
    g.gain.setValueAtTime(0.0001, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.25, audioCtx.currentTime + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + ms / 1000);
    o.connect(g).connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + ms / 1000 + 0.02);
  } catch { /* kein Ton möglich */ }
}

// ------------------------------------------------------------------ Kacheln (Trainings-Übersicht)
export function sportTiles() {
  const ts = templates(), ss = doneSessions(), as = activities();
  return SPORT_TYPES.map(sp => {
    const inf = sportTileInfo(sp.key, { templates: ts, sessions: ss, activities: as, byId: app.byId });
    const line = [inf.workouts ? `${inf.workouts} ${inf.workouts === 1 ? 'Workout' : 'Workouts'}` : 'Noch keine Workouts', inf.last ? `zuletzt ${dateText(inf.last)}` : ''].filter(Boolean).join(' · ');
    return `<a class="sp-tile" href="#sport-${sp.key}"><span class="sp-ic">${sportIcon(sp.key)}</span><b>${esc(sp.name)}</b><span>${esc(line)}</span></a>`;
  }).join('');
}

// ------------------------------------------------------------------ Seite je Sportart
export function sportView(el, param) {
  const raw = String(param || 'strength');
  if (raw.startsWith('play:')) return cardioPlayer(el, raw.slice(5));
  const [k, t] = raw.split(':');
  const key = sportInfo(k).key === k ? k : 'strength';
  const sp = sportInfo(key);
  const st = { tab: ['workouts', 'verlauf', 'statistik'].includes(t) ? t : 'workouts', sort: localStorage.getItem('strivon.wsort') || 'date', period: '30d', exSel: null, more: 50 };

  const draw = () => {
    const list = sortTemplates(templates().filter(x => templateSport(x) === key), st.sort);
    el.innerHTML = `${pageHead(sp.name, sp.mode === 'sets' ? 'Workouts, Verlauf und Statistik' : 'Workouts, Einheiten und Statistik', `<a class="btn primary" href="#workout-new:${key}" aria-label="Neues Workout">${icon('plus')}Workout</a>`, { r: 'training', label: 'Training' })}
      <div class="seg sp-tabs" role="tablist" aria-label="Bereich">${[['workouts', 'Workouts'], ['verlauf', 'Verlauf'], ['statistik', 'Statistik']].map(([k2, l]) => `<button role="tab" data-act="tab" data-k="${k2}" aria-pressed="${st.tab === k2}" aria-selected="${st.tab === k2}">${l}</button>`).join('')}</div>
      <div class="sp-body">${st.tab === 'workouts' ? workoutsTab(list) : st.tab === 'verlauf' ? historyTab() : statsTab()}</div>`;
    if (st.tab === 'statistik') drawCharts();
  };

  function workoutsTab(list) {
    const p = plan();
    const planDays = (p?.days || []).filter(d => key === 'strength' ? d.type === 'strength' : key === 'yoga' ? d.type === 'mobility' : d.type === key);
    const own = key === 'strength' ? customExercises() : [];
    const gpsLink = sp.gps ? `<a class="btn small" href="#aufzeichnen-${key}">${icon('pin')}Live aufzeichnen</a>` : '';
    return `<div class="row between sp-listhead"><h2>Meine Workouts</h2>${list.length > 1 ? `<div class="seg" role="group" aria-label="Sortieren">${[['date', 'Datum'], ['name', 'Name']].map(([k2, l]) => `<button data-act="sort" data-k="${k2}" aria-pressed="${st.sort === k2}">${l}</button>`).join('')}</div>` : ''}</div>
      ${list.length ? `<div class="sp-wlist">${list.map(wCard).join('')}</div>` : `<div class="card sp-empty"><span class="sp-ic">${sportIcon(key)}</span><div><b>Noch keine ${esc(sp.name)}-Workouts</b><p class="small muted">${sp.mode === 'sets' ? 'Lege z. B. „Rücken & Bizeps“ an: Übungen suchen, Sätze, Wiederholungen und Gewicht eintragen – fertig.' : 'Lege z. B. eine lockere Einheit oder ein Intervalltraining an. Der Timer führt dich durch alle Phasen.'}</p><a class="btn primary small" href="#workout-new:${key}" style="margin-top:10px">${icon('plus')}Erstes Workout erstellen</a></div></div>`}
      ${sp.mode === 'cardio' ? `<div class="row sp-actions">${gpsLink}<button class="btn small ghost" data-act="logact">${icon('plus')}Einheit nachtragen</button>${['run', 'bike', 'walk', 'hike', 'swim', 'row'].includes(key) ? `<a class="btn small ghost" href="#endurance">${icon('upload')}GPX/TCX-Import</a>` : ''}${key === 'run' ? `<a class="btn small ghost" href="#laufziel">${icon('flag')}Laufziel</a>` : ''}</div>` : ''}
      ${planDays.length ? `<h2 class="sp-h2">Aus deinem Wochenplan</h2><div class="list card tight">${planDays.slice().sort((a, b) => a.weekday - b.weekday).map(d => `<div class="li static"><span class="thumb">${sportIcon(key)}</span><span class="grow"><span class="ttl">${esc(d.title)}</span><br><span class="sub">${WEEKDAYS_LONG[d.weekday]} · ca. ${d.est_min} min${d.exercises?.length ? ` · ${d.exercises.length} Übungen` : ''}</span></span>${d.type === 'strength' || d.type === 'mobility' ? `<button class="btn icon small primary" data-act="planday" data-id="${esc(d.id)}" aria-label="${esc(d.title)} starten">${icon('play')}</button>` : `<a class="btn icon small" href="#training" aria-label="Im Wochenplan ansehen">${icon('right')}</a>`}</div>`).join('')}</div>` : ''}
      ${key === 'strength' ? `<div class="row between sp-listhead" style="margin-top:20px"><h2>Meine Übungen</h2><button class="btn small" data-act="newex">${icon('plus')}Übung erstellen</button></div>
        ${own.length ? `<div class="list card tight">${own.map(v => `<a class="li" href="#ex-${esc(v.id)}"><span class="thumb">${icon('dumbbell')}</span><span class="grow"><span class="ttl">${esc(v.name)}</span><br><span class="sub">${esc(v.category)} · ${v.defaults.sets} × ${v.defaults.reps}${v.defaults.kg ? ` · ${esc(kgText(v.defaults.kg))}` : ''}</span></span>${icon('right')}</a>`).join('')}</div>` : '<p class="small muted">Fehlt dir eine Übung? Erstelle sie mit Name, Kategorie, Gewicht, Sätzen und Wiederholungen. Nur du siehst sie.</p>'}` : ''}`;
  }

  function wCard(t) {
    return `<div class="sp-w" data-tpl="${esc(t.id)}"><button class="sp-w-main" data-act="wopen"><b>${esc(t.title || 'Workout')}</b><span>${esc(templateSummary(t))}</span></button>
      <button class="btn icon small primary" data-act="wstart" aria-label="${esc(t.title)} starten">${icon('play')}</button>
      <button class="btn icon small ghost" data-act="wmenu" aria-label="Optionen für ${esc(t.title)}">${icon('more')}</button></div>`;
  }

  function historyTab() {
    const strengthLike = key === 'strength' || key === 'yoga';
    const ss = strengthLike ? sessionsOf(key) : [];
    const as = sp.mode === 'cardio' ? activitiesOf(key) : [];
    const items = [...ss.map(s => ({ kind: 's', date: s.date, at: s.started_at || s.date, s })), ...as.map(a => ({ kind: 'a', date: a.date, at: a.start || a.date, a }))].sort((a, b) => String(b.at).localeCompare(String(a.at)));
    if (!items.length) return `<div class="empty">${sportIcon(key)}<p>Noch keine ${esc(sp.name)}-Einheiten. ${sp.mode === 'sets' ? 'Starte ein Workout – jede Einheit erscheint hier mit Gewichten und Wiederholungen.' : 'Starte ein Workout, zeichne live auf oder trage eine Einheit nach.'}</p></div>`;
    const byMonth = new Map();
    for (const it of items.slice(0, st.more)) { const m = it.date.slice(0, 7); if (!byMonth.has(m)) byMonth.set(m, []); byMonth.get(m).push(it); }
    return [...byMonth.entries()].map(([m, xs]) => `<h3 class="label sp-month">${parseLocalDate(m + '-01').toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}</h3>
      <div class="list card tight">${xs.map(it => it.kind === 's' ? sessionItem(it.s) : actItem(it.a)).join('')}</div>`).join('') +
      (items.length > st.more ? `<button class="btn ghost block" data-act="more" style="margin-top:12px">Ältere anzeigen (${items.length - st.more})</button>` : '');
  }
  function sessionItem(s) {
    const sum = s.summary || sessionSummary(s, app.byId);
    const top = (s.exercises || []).filter(e => e.sets?.some(isWork)).slice(0, 4);
    return `<a class="li sp-hist" href="#hist-${esc(s.id)}"><span class="grow"><span class="ttl">${esc(s.title)}</span><br><span class="sub">${parseLocalDate(s.date).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' })} · ${fmtDuration(sum.duration_sec)} · ${sum.work_sets} Sätze${sum.volume_kg ? ` · ${fmtNum(fromKg(sum.volume_kg, unitW()), 0)} ${unitW()} bewegt` : ''}${s.prs?.length ? ` · ${s.prs.length} PR` : ''}</span>
      ${top.length ? `<span class="sp-exl">${top.map(e => `<span><b>${esc(vname(e.variant_id))}</b> ${esc(bestSetsLine(e))}</span>`).join('')}${s.exercises.length > top.length ? `<span class="muted">+ ${s.exercises.length - top.length} weitere</span>` : ''}</span>` : ''}</span>${icon('right')}</a>`;
  }
  function actItem(a) {
    return `<a class="li sp-hist" href="#act-${esc(a.id)}"><span class="grow"><span class="ttl">${esc(a.title)}</span><br><span class="sub">${parseLocalDate(a.date).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' })} · ${esc(actLine(a) || '–')}</span>
      ${a.intervals?.plan ? `<span class="sp-exl"><span>${esc(a.intervals.plan)}${a.intervals.rounds ? ` · ${a.intervals.done_rounds ?? a.intervals.rounds}/${a.intervals.rounds} Runden` : ''}</span></span>` : ''}
      <span class="sp-exl"><span class="muted">${esc(a.source || '')}</span></span></span>${icon('right')}</a>`;
  }

  function statsTab() {
    if (key === 'strength' || (key === 'yoga' && sessionsOf('yoga').length && !activitiesOf('yoga').length)) return strengthStats();
    return cardioStats();
  }
  function strengthStats() {
    const ss = sessionsOf(key);
    if (!ss.length) return `<div class="empty">${icon('trophy')}<p>Statistik erscheint nach deiner ersten Einheit.</p></div>`;
    const t = localDate();
    const periods = favoritePeriods(t);
    const fav = Object.fromEntries(periods.map(p => [p.key, favoriteExercises(ss, { from: p.from, to: p.to, limit: 5 })]));
    const sel = periods.find(p => p.key === st.period) || periods[0];
    const exIds = [...new Set(ss.flatMap(s => s.exercises.map(e => e.variant_id)))];
    st.exSel = exIds.includes(st.exSel) ? st.exSel : (fav['30d'][0]?.variant_id || fav['1y'][0]?.variant_id || exIds[0]);
    const prog = exerciseProgress(ss, st.exSel);
    const best = prog.reduce((a, p) => (p.max_kg || 0) > (a?.max_kg || 0) ? p : a, null);
    const bestE = prog.reduce((a, p) => (p.e1rm || 0) > (a?.e1rm || 0) ? p : a, null);
    const last30 = ss.filter(s => s.date >= periods[0].from);
    return `<div class="grid4"><div class="tile metric"><b>${ss.length}</b><span>Einheiten gesamt</span></div><div class="tile metric"><b>${last30.length}</b><span>in 30 Tagen</span></div><div class="tile metric"><b>${last30.reduce((a, s) => a + (s.summary?.work_sets ?? sessionSummary(s, app.byId).work_sets), 0)}</b><span>Sätze in 30 Tagen</span></div></div>
      <div class="card sp-card"><h2>Lieblingsübung</h2><p class="small muted">Die Übung mit den meisten abgeschlossenen Arbeitssätzen im Zeitraum.</p>
        <div class="list" style="margin-top:6px">${periods.map(p => { const f = fav[p.key][0]; return `<button class="li" data-act="period" data-k="${p.key}" aria-pressed="${st.period === p.key}"><span class="grow"><span class="sub">${esc(p.label)}</span><br><span class="ttl">${f ? esc(vname(f.variant_id)) : '–'}</span></span><span class="small muted">${f ? `${f.sets} Sätze · ${f.sessions}×` : 'keine Daten'}</span></button>`; }).join('')}</div>
        ${fav[sel.key].length > 1 ? `<p class="label" style="margin-top:10px">Top 5 · ${esc(sel.label)}</p><ol class="sp-top">${fav[sel.key].map(f => `<li><a href="#ex-${esc(f.variant_id)}">${esc(vname(f.variant_id))}</a> <span class="muted small">${f.sets} Sätze in ${f.sessions} ${f.sessions === 1 ? 'Einheit' : 'Einheiten'}</span></li>`).join('')}</ol>` : ''}</div>
      ${exIds.length ? `<div class="card sp-card"><div class="row between"><h2>Übungsverlauf</h2><select class="input" id="sp-ex" style="max-width:240px" aria-label="Übung wählen">${exIds.map(id => `<option value="${esc(id)}" ${id === st.exSel ? 'selected' : ''}>${esc(vname(id))}</option>`).join('')}</select></div>
        <div class="grid3" style="margin-top:10px"><div class="tile metric"><b>${best?.max_kg ? esc(kgText(best.max_kg)) : '–'}</b><span>Höchstlast${best?.date ? ` · ${esc(dateText(best.date))}` : ''}</span></div><div class="tile metric"><b>${bestE?.e1rm ? esc(kgText(bestE.e1rm)) : '–'}</b><span>bestes geschätztes 1RM</span></div><div class="tile metric"><b>${prog.length}</b><span>Einheiten</span></div></div>
        <div id="sp-chart" style="height:170px;margin-top:10px"></div><p class="tiny" id="sp-note"></p>
        ${prog.length ? `<table class="sets sp-table"><thead><tr><th>Datum</th><th>Höchstlast</th><th>e1RM</th><th>Sätze</th></tr></thead><tbody>${prog.slice(-8).reverse().map(p => `<tr><td><a href="#hist-${esc(p.session_id)}">${esc(parseLocalDate(p.date).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: '2-digit' }))}</a></td><td>${p.max_kg ? esc(kgText(p.max_kg)) : `${p.max_reps ?? '–'} Wdh.`}</td><td>${p.e1rm ? esc(kgText(p.e1rm)) : '–'}</td><td>${p.sets}</td></tr>`).join('')}</tbody></table>` : ''}
        <p class="tiny" style="margin-top:6px">e1RM nach Epley aus Sätzen mit 1–12 Wiederholungen, Unsicherheit ca. ±5–10 %. Aufwärm- und Fehlversuchssätze zählen nicht.</p></div>` : ''}`;
  }
  function cardioStats() {
    const as = activitiesOf(key);
    if (!as.length) return `<div class="empty">${icon('trophy')}<p>Statistik erscheint nach deiner ersten ${esc(sp.name)}-Einheit.</p></div>`;
    const t = localDate();
    const wk = cardioWeekly(as, { weeks: 8, today: t });
    const b = cardioBests(as);
    const from30 = new Date(Date.parse(`${t}T12:00:00`) - 29 * 86400000); const f30 = localDate(from30);
    const l30 = as.filter(a => a.date >= f30);
    const hasDist = as.some(a => a.distance_m);
    return `<div class="grid4"><div class="tile metric"><b>${as.length}</b><span>Einheiten gesamt</span></div><div class="tile metric"><b>${l30.length}</b><span>in 30 Tagen</span></div>${hasDist ? `<div class="tile metric"><b>${fmtNum(l30.reduce((s, a) => s + (a.distance_m || 0), 0) / 1000, 1)}</b><span>km in 30 Tagen</span></div>` : ''}<div class="tile metric"><b>${fmtDuration(l30.reduce((s, a) => s + (a.duration_sec || 0), 0))}</b><span>Zeit in 30 Tagen</span></div></div>
      ${hasDist ? `<div class="card sp-card"><h2>Kilometer pro Woche</h2><div style="margin-top:8px">${bars(wk.map(w => ({ label: `KW${isoWeek(w.week)}`, value: w.n ? round(w.dist_m / 1000, 1) : null, title: w.n ? `${fmtNum(w.dist_m / 1000, 1)} km` : 'keine Daten' })))}</div></div>` : ''}
      <div class="card sp-card"><h2>Zeit pro Woche</h2><div style="margin-top:8px">${bars(wk.map(w => ({ label: `KW${isoWeek(w.week)}`, value: w.n ? Math.round(w.sec / 60) : null, title: w.n ? fmtDuration(w.sec) : 'keine Daten' })))}</div><p class="tiny">Minuten je Kalenderwoche; leere Wochen bleiben Lücken.</p></div>
      <div class="card sp-card"><h2>Bestwerte</h2><div class="list" style="margin-top:4px">
        ${b.pace && (sp.pace) ? bestRow('Schnellste Ø-Pace (ab 1 km)', fmtPace(b.pace.value, prefs().dist), b.pace) : ''}
        ${b.pace && sp.per100 ? bestRow('Schnellste Ø-Zeit je 100 m', `${fmtDuration(b.pace.value / 10, true)}/100 m`, b.pace) : ''}
        ${b.pace && sp.per500 ? bestRow('Schnellste Ø-Zeit je 500 m', `${fmtDuration(b.pace.value / 2, true)}/500 m`, b.pace) : ''}
        ${b.speed && sp.speed ? bestRow('Höchstes Ø-Tempo', `${fmtNum(b.speed.value, 1)} km/h`, b.speed) : ''}
        ${b.dist ? bestRow('Längste Distanz', fmtDist(b.dist.value, prefs().dist), b.dist) : ''}
        ${b.dur ? bestRow('Längste Dauer', fmtDuration(b.dur.value), b.dur) : ''}</div>
        <p class="tiny">Aus deinen gespeicherten Einheiten (manuell, Timer, Live-Aufzeichnung oder Import). Ø-Werte über die ganze Einheit inkl. Pausen, wenn keine Bewegungszeit vorliegt.</p></div>`;
  }
  const bestRow = (l, v, ref) => `<a class="li" href="#act-${esc(ref.id)}"><span class="grow"><span class="sub">${esc(l)}</span><br><span class="ttl">${esc(v)}</span></span><span class="small muted">${esc(dateText(ref.date))}</span>${icon('right')}</a>`;

  function drawCharts() {
    const c = el.querySelector('#sp-chart'); if (!c || !st.exSel) return;
    const prog = exerciseProgress(sessionsOf(key), st.exSel);
    const v = V(st.exSel);
    const useE = e1rmEligible(v) && prog.some(p => p.e1rm);
    const useKg = prog.some(p => p.max_kg);
    const pts = prog.map(p => ({ label: parseLocalDate(p.date).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }), v: useE ? round(fromKg(p.e1rm, unitW()) || 0, 1) || null : useKg ? round(fromKg(p.max_kg, unitW()) || 0, 1) || null : p.max_reps })).filter(p => p.v != null);
    el.querySelector('#sp-note').textContent = `${useE ? `geschätztes 1RM (${unitW()})` : useKg ? `Höchstlast (${unitW()})` : 'max. Wiederholungen'} je Einheit${pts.length < 2 ? ' – für einen Verlauf sind mindestens zwei Einheiten nötig.' : ''}`;
    if (pts.length >= 2) lineChart(c, pts, { fmt: x => fmtNum(x) }); else c.innerHTML = '';
  }

  const tplOf = b => store.get('templates', b.closest('[data-tpl]')?.dataset.tpl);
  draw();
  const off = delegate(el, {
    tab: b => { st.tab = b.dataset.k; history.replaceState(null, '', `#sport-${key}${st.tab === 'workouts' ? '' : ':' + st.tab}`); draw(); },
    sort: b => { st.sort = b.dataset.k; try { localStorage.setItem('strivon.wsort', st.sort); } catch { /* */ } draw(); },
    period: b => { st.period = b.dataset.k; draw(); },
    more: () => { st.more += 100; draw(); },
    wstart: b => startTemplate(tplOf(b)),
    wopen: b => previewSheet(tplOf(b)),
    wmenu: b => workoutMenu(tplOf(b), draw),
    newex: () => customExerciseSheet(null, () => draw()),
    planday: b => import('./tools.js').then(m => m.startDayAtPlace(b.dataset.id)),
    logact: () => import('./endurance.js').then(m => m.activityForm(null, { sport: actSport(key) }))
  });
  el.addEventListener('change', e => { if (e.target.id === 'sp-ex') { st.exSel = e.target.value; draw(); } });
  const offS = store.on(c => { if (['templates', 'sessions', 'activities', 'myexercises', 'meta', '*'].includes(c)) draw(); });
  return () => { off(); offS(); };
}

/** Workout starten: Kraft → Live-Session, Ausdauer → Timer. */
export function startTemplate(t) {
  if (!t) { toast('Workout nicht gefunden.', { type: 'err' }); return; }
  if (isCardioTemplate(t)) { go(`sport-play:${t.id}`); return; }
  import('./session.js').then(m => m.startFromTemplate(t.id));
}

function previewSheet(t) {
  if (!t) return;
  const cardio = isCardioTemplate(t);
  const body = cardio
    ? `<div class="list">${expandSteps(t.steps || []).map(p => `<div class="li static"><span class="pill ${p.kind === 'work' ? 'acc' : ''}">${esc(p.label)}${p.rounds ? ` ${p.round}/${p.rounds}` : ''}</span><span class="grow">${p.sec ? fmtDuration(p.sec, true) + ' min' : p.m ? fmtDist(p.m, 'km') : 'offen'}${p.target ? ` · ${esc(p.target)}` : ''}</span></div>`).join('')}</div>`
    : `<div class="list">${(t.exercises || []).map(e => { const r = rowOf(e); return `<div class="li static"><span class="grow"><span class="ttl">${esc(vname(e.variant_id))}</span><br><span class="sub">${r.sets} × ${r.reps}${r.kg ? ` · ${esc(kgText(r.kg))}` : ''}</span></span></div>`; }).join('') || '<p class="muted small">Keine Übungen.</p>'}</div>`;
  const sh = openSheet(`<p class="small muted">${esc(sportInfo(templateSport(t)).name)} · ${esc(templateSummary(t))}</p>${body}
    <div class="row" style="justify-content:flex-end;margin-top:12px"><a class="btn ghost" href="#workout-${esc(t.id)}" data-close>${icon('edit')}Bearbeiten</a><button class="btn primary" data-go>${icon('play')}Starten</button></div>`, { title: t.title || 'Workout' });
  sh.el.querySelector('[data-go]').onclick = () => { sh.close(); startTemplate(t); };
}

function workoutMenu(t, redraw) {
  if (!t) return;
  const sh = openSheet(`<div class="list">
    <button class="li" data-m="start"><span class="thumb">${icon('play')}</span><span class="grow">Starten</span></button>
    <button class="li" data-m="edit"><span class="thumb">${icon('edit')}</span><span class="grow">Bearbeiten</span></button>
    <button class="li" data-m="dup"><span class="thumb">${icon('copy')}</span><span class="grow">Duplizieren</span></button>
    <button class="li" data-m="del"><span class="thumb" style="color:var(--err)">${icon('trash')}</span><span class="grow" style="color:var(--err)">Löschen</span></button></div>`, { title: t.title || 'Workout' });
  sh.el.onclick = async e => {
    const m = e.target.closest('[data-m]')?.dataset.m; if (!m) return; sh.close();
    if (m === 'start') startTemplate(t);
    if (m === 'edit') go(`workout-${t.id}`);
    if (m === 'dup') { const c = duplicateTemplate(t, uid('tpl')); store.put('templates', c); toast('Workout dupliziert.', { type: 'ok' }); redraw?.(); }
    if (m === 'del') {
      if (!await confirmDialog(`„${t.title}“ löschen? Bisherige Einheiten bleiben im Verlauf.`, { ok: 'Löschen', danger: true })) return;
      const prev = store.del('templates', t.id);
      toast('Workout gelöscht.', { action: { label: 'Rückgängig', run: () => store.put('templates', prev, { keepTime: true }) } });
    }
  };
}

// ------------------------------------------------------------------ Eigene Übung
/** Übung erstellen/bearbeiten: Name, Kategorie, Standard-Gewicht, Sätze, Wiederholungen. onSaved(id). */
export function customExerciseSheet(doc = null, onSaved = null, { name = '' } = {}) {
  const d = doc || { name, category: 'Brust', kg: null, sets: 3, reps: 10 };
  const u = unitW();
  const sh = openSheet(`<form class="stack" id="cx-f" novalidate>
    <label class="field"><span>Name der Übung</span><input class="input" name="name" maxlength="60" required value="${esc(d.name || '')}" placeholder="z. B. Isolaterale Kniebeugen" autofocus autocomplete="off"></label>
    <div class="field"><span>Kategorie</span><div class="chips" role="radiogroup" aria-label="Kategorie">${CATEGORIES.map(c => `<button type="button" class="chip" role="radio" data-cat="${esc(c.key)}" aria-pressed="${c.key === d.category}" aria-checked="${c.key === d.category}">${esc(c.key)}</button>`).join('')}</div></div>
    <div class="grid3 cx-nums"><label class="field"><span>Gewicht (${u})</span><input class="input" name="kg" inputmode="decimal" value="${d.kg != null ? fmtNum(fromKg(d.kg, u), 2) : ''}" placeholder="optional"></label>
      <label class="field"><span>Sätze</span><input class="input" name="sets" inputmode="numeric" value="${d.sets ?? 3}"></label>
      <label class="field"><span>Wiederholungen</span><input class="input" name="reps" inputmode="numeric" value="${d.reps ?? 10}"></label></div>
    <p class="tiny">Nur du siehst diese Übung (sie liegt in deinem Konto). Die Werte sind Startwerte für neue Workouts – im Training trägst du ein, was du wirklich geschafft hast.</p>
    <div class="row" style="justify-content:space-between">${doc ? `<button type="button" class="btn ghost" data-del style="color:var(--err)">${icon('trash')}Löschen</button>` : '<span></span>'}<button class="btn primary">${icon('check')}${doc ? 'Speichern' : 'Übung erstellen'}</button></div></form>`, { title: doc ? 'Übung bearbeiten' : 'Übung erstellen' });
  let cat = d.category || 'Brust';
  sh.el.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { cat = b.dataset.cat; sh.el.querySelectorAll('[data-cat]').forEach(x => { x.setAttribute('aria-pressed', x === b); x.setAttribute('aria-checked', x === b); }); });
  sh.el.querySelector('#cx-f').onsubmit = e => {
    e.preventDefault(); const fd = new FormData(e.target);
    const kgIn = String(fd.get('kg')).trim();
    const kgN = kgIn === '' ? null : parseNum(kgIn);
    if (kgIn !== '' && kgN == null) { toast('Gewicht: bitte eine Zahl eingeben.', { type: 'err' }); return; }
    const r = normalizeCustomExercise({ name: fd.get('name'), category: cat, kg: kgN == null ? null : toKg(kgN, u), sets: parseNum(fd.get('sets')), reps: parseNum(fd.get('reps')) }, doc);
    if (!r.ok) { toast(r.error, { type: 'err' }); sh.el.querySelector('[name=name]').focus(); return; }
    const saved = store.put('myexercises', { id: doc?.id || uid('my'), ...r.doc });
    sh.close();
    toast(doc ? 'Übung gespeichert.' : `„${saved.name}“ erstellt.`, { type: 'ok' });
    onSaved?.(saved.id);
  };
  sh.el.querySelector('[data-del]')?.addEventListener('click', async () => {
    sh.close();
    if (await deleteCustomExercise(doc)) onSaved?.(null);
  });
}

/** Eigene Übung löschen. Wird sie in Trainings oder Workouts verwendet, wird sie nur ausgeblendet (Verlauf bleibt lesbar). */
export async function deleteCustomExercise(doc) {
  if (!doc) return false;
  const used = store.all('sessions').some(s => (s.exercises || []).some(e => e.variant_id === doc.id)) || store.all('templates').some(t => (t.exercises || []).some(e => e.variant_id === doc.id));
  const ok = await confirmDialog(used ? `„${doc.name}“ kommt in deinem Verlauf oder in Workouts vor. Sie wird ausgeblendet (nicht mehr auswählbar), bleibt aber im Verlauf lesbar.` : `„${doc.name}“ endgültig löschen?`, { ok: used ? 'Ausblenden' : 'Löschen', danger: true });
  if (!ok) return false;
  if (used) store.put('myexercises', { ...doc, archived: true, updated_at: new Date().toISOString() });
  else store.del('myexercises', doc.id);
  toast(used ? 'Übung ausgeblendet.' : 'Übung gelöscht.');
  return true;
}

// ------------------------------------------------------------------ Workout-Editor
export function workoutEditor(el, param) {
  const raw = String(param || 'new:strength');
  const isNew = raw.startsWith('new');
  const existing = isNew ? null : store.get('templates', raw);
  if (!isNew && !existing) { el.innerHTML = `<div class="empty">${icon('info')}<p>Workout nicht gefunden (evtl. gelöscht).</p><a class="btn" href="#training">Zum Training</a></div>`; return; }
  const sport0 = existing ? templateSport(existing) : (sportInfo(raw.split(':')[1]).key === raw.split(':')[1] ? raw.split(':')[1] : 'strength');
  const st = {
    title: existing?.title || '', sport: sport0,
    rows: existing && !isCardioTemplate(existing) ? (existing.exercises || []).map(rowOf) : [],
    cfg: existing && isCardioTemplate(existing) ? cardioConfig(existing.steps) : { interval: !!sportInfo(sport0).intervalDefault, durationMin: 30, distanceKm: '', target: '', warmupMin: 10, times: 6, workSec: 180, workM: '', restSec: 90, cooldownMin: 5 },
    workBy: existing && isCardioTemplate(existing) && cardioConfig(existing.steps).workM ? 'm' : 'sec'
  };
  const u = unitW();
  const mode = () => sportInfo(st.sport).mode;

  const draw = () => {
    const sp = sportInfo(st.sport);
    el.innerHTML = `${pageHead(existing ? 'Workout bearbeiten' : 'Neues Workout', esc(sp.name), '', { r: `sport-${st.sport}`, label: sp.name })}
      <div class="card we-card stack">
        <label class="field"><span>Name</span><input class="input" id="we-name" maxlength="80" value="${esc(st.title)}" placeholder="${sp.mode === 'sets' ? 'z. B. Rücken & Bizeps' : st.cfg.interval ? 'z. B. 6 × 3 min schnell' : 'z. B. Lockerer Dauerlauf'}" autocomplete="off"></label>
        <label class="field"><span>Sportart</span><select class="input" id="we-sport">${SPORT_TYPES.map(s => `<option value="${s.key}" ${s.key === st.sport ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
      </div>
      ${sp.mode === 'sets' ? strengthBody() : cardioBody()}
      <div class="row we-foot">${existing ? `<button class="btn ghost" data-act="del" style="color:var(--err)">${icon('trash')}Löschen</button>` : ''}<span class="grow"></span><button class="btn" data-act="save" data-start="1">${icon('play')}Speichern &amp; starten</button><button class="btn primary" data-act="save">${icon('check')}Speichern</button></div>`;
  };

  function strengthBody() {
    return `<div class="row between sp-listhead"><h2>Übungen</h2><span class="small muted">${st.rows.length ? `${st.rows.length} ${st.rows.length === 1 ? 'Übung' : 'Übungen'}` : ''}</span></div>
      <div class="stack" id="we-rows">${st.rows.map((r, i) => {
        const v = V(r.variant_id);
        return `<div class="card tight we-row" data-i="${i}"><div class="row between nowrap"><div class="grow"><b>${esc(v?.name || vname(r.variant_id))}</b>${v?.custom ? ' <span class="pill acc">Eigene</span>' : ''}</div>
          <button class="btn icon small ghost" data-act="up" ${i === 0 ? 'disabled' : ''} aria-label="Nach oben">${icon('up')}</button><button class="btn icon small ghost" data-act="down" ${i === st.rows.length - 1 ? 'disabled' : ''} aria-label="Nach unten">${icon('down')}</button><button class="btn icon small ghost" data-act="rm" aria-label="Entfernen">${icon('trash')}</button></div>
          <div class="we-nums"><label><span>Sätze</span><input class="input" data-f="sets" inputmode="numeric" value="${r.sets}"></label><label><span>Wdh.</span><input class="input" data-f="reps" inputmode="numeric" value="${r.reps}"></label><label><span>Gewicht (${u})</span><input class="input" data-f="kg" inputmode="decimal" value="${r.kg != null ? fmtNum(fromKg(r.kg, u), 2) : ''}" placeholder="–"></label></div></div>`;
      }).join('') || '<p class="small muted">Noch keine Übung. Suche nach einer Übung oder erstelle deine eigene.</p>'}</div>
      <div class="row" style="margin-top:10px"><button class="btn" data-act="add">${icon('search')}Übung hinzufügen</button><button class="btn ghost" data-act="newex">${icon('plus')}Übung erstellen</button></div>`;
  }

  function cardioBody() {
    const c = st.cfg;
    const steps = buildCardioSteps(st.workBy === 'm' ? { ...c, workSec: 0 } : { ...c, workM: 0 });
    return `<div class="card we-card stack">
      <div class="seg" role="group" aria-label="Art"><button data-act="iv" data-v="0" aria-pressed="${!c.interval}">Gleichmäßig</button><button data-act="iv" data-v="1" aria-pressed="${!!c.interval}">Intervall</button></div>
      ${!c.interval ? `<div class="grid2 we-grid"><label class="field"><span>Dauer (min)</span><input class="input" data-c="durationMin" inputmode="numeric" value="${c.durationMin ?? ''}" placeholder="z. B. 45"></label>
          <label class="field"><span>Distanz (km, optional)</span><input class="input" data-c="distanceKm" inputmode="decimal" value="${c.distanceKm ?? ''}" placeholder="z. B. 10"></label></div>`
        : `<div class="grid3 we-grid"><label class="field"><span>Aufwärmen (min)</span><input class="input" data-c="warmupMin" inputmode="numeric" value="${c.warmupMin ?? 0}"></label>
          <label class="field"><span>Wiederholungen</span><input class="input" data-c="times" inputmode="numeric" value="${c.times ?? 6}"></label>
          <label class="field"><span>Abwärmen (min)</span><input class="input" data-c="cooldownMin" inputmode="numeric" value="${c.cooldownMin ?? 0}"></label></div>
          <div class="field"><span>Belastung</span><div class="row nowrap"><div class="seg" role="group" aria-label="Belastung nach"><button data-act="wby" data-v="sec" aria-pressed="${st.workBy === 'sec'}">Zeit</button><button data-act="wby" data-v="m" aria-pressed="${st.workBy === 'm'}">Distanz</button></div>
            ${st.workBy === 'sec' ? `<input class="input" data-c="workSec" data-mmss="1" inputmode="numeric" value="${c.workSec ? fmtDuration(c.workSec, true) : ''}" placeholder="mm:ss, z. B. 3:00" aria-label="Dauer der Belastung (mm:ss)">` : `<input class="input" data-c="workM" inputmode="numeric" value="${c.workM || ''}" placeholder="Meter, z. B. 400" aria-label="Distanz der Belastung in Metern">`}</div></div>
          <label class="field"><span>Pause zwischen den Wiederholungen (Sekunden)</span><input class="input" data-c="restSec" inputmode="numeric" value="${c.restSec ?? 0}"></label>`}
      <label class="field"><span>Ziel (optional)</span><input class="input" data-c="target" maxlength="60" value="${esc(c.target || '')}" placeholder="${st.sport === 'bike' ? 'z. B. 220 Watt oder Zone 2' : st.sport === 'run' ? 'z. B. 4:45 /km oder Zone 2' : 'z. B. zügig, Puls unter 150'}"></label>
      <p class="small" id="we-sum"><b>${esc(templateSummary({ sport: st.sport, steps }))}</b></p>
      <p class="tiny">Der Timer führt dich mit Signalton, Vibration und auf Wunsch Ansage durch alle Phasen. Distanz-Phasen beendest du selbst mit „Weiter“.</p></div>`;
  }

  const readInputs = () => {
    const n = el.querySelector('#we-name'); if (n) st.title = n.value;
    el.querySelectorAll('.we-row').forEach(row => {
      const r = st.rows[Number(row.dataset.i)]; if (!r) return;
      for (const inp of row.querySelectorAll('[data-f]')) {
        const v = inp.value.trim();
        if (inp.dataset.f === 'kg') { const x = v === '' ? null : parseNum(v); r.kg = x == null ? null : round(toKg(x, u), 3); }
        else { const x = parseNum(v); if (x != null) r[inp.dataset.f] = Math.round(x); }
      }
    });
    el.querySelectorAll('[data-c]').forEach(inp => {
      const k = inp.dataset.c, v = inp.value.trim();
      if (k === 'target') st.cfg.target = v;
      else if (inp.dataset.mmss) {
        // „3:00“ = 3 min; eine Zahl ohne Doppelpunkt: bis 15 = Minuten, sonst Sekunden („90“ = 90 s)
        const m = v.match(/^(\d{1,3})(?::(\d{1,2}))?$/);
        st.cfg.workSec = !m ? 0 : m[2] != null ? Number(m[1]) * 60 + Number(m[2]) : Number(m[1]) <= 15 ? Number(m[1]) * 60 : Number(m[1]);
      }
      else st.cfg[k] = v === '' ? '' : (parseNum(v) ?? st.cfg[k]);
    });
  };

  const addRow = id => {
    const v = V(id); if (!v) return;
    const last = lastPerformance(id, doneSessions());
    const lw = last?.sets.filter(x => x.type !== 'warmup') || [];
    st.rows.push(v.custom ? { variant_id: id, sets: v.defaults.sets, reps: v.defaults.reps, kg: v.defaults.kg ?? null }
      : { variant_id: id, sets: lw.length || 3, reps: lw[0]?.reps || (v.compound ? 8 : 12), kg: lw[0]?.weight_kg ?? null });
    draw();
  };

  function save(start) {
    readInputs();
    const sp = sportInfo(st.sport);
    const title = st.title.trim().slice(0, 80) || (sp.mode === 'sets' ? `Workout ${new Date().toLocaleDateString('de-DE')}` : sp.name);
    const now = new Date().toISOString();
    const doc = { ...(existing || { id: uid('tpl'), created_at: now }), title, sport: st.sport, updated_at: now };
    if (sp.mode === 'sets') {
      if (!st.rows.length) { toast('Füge mindestens eine Übung hinzu.', { type: 'err' }); return; }
      doc.exercises = strengthExercises(st.rows); delete doc.steps;
    } else {
      const c = st.cfg;
      if (c.interval && st.workBy === 'sec' && !(c.workSec > 0)) { toast('Belastung: Dauer als mm:ss angeben, z. B. 3:00.', { type: 'err' }); return; }
      if (c.interval && st.workBy === 'm' && !(c.workM > 0)) { toast('Belastung: Distanz in Metern angeben.', { type: 'err' }); return; }
      doc.steps = buildCardioSteps(st.workBy === 'm' ? { ...c, workSec: 0 } : { ...c, workM: 0 }); delete doc.exercises;
    }
    const saved = store.put('templates', doc);
    toast(existing ? 'Workout gespeichert.' : 'Workout erstellt.', { type: 'ok' });
    if (start) startTemplate(saved); else go(`sport-${st.sport}`);
  }

  draw();
  const off = delegate(el, {
    add: () => { readInputs(); import('./exercise.js').then(m => m.pickExercise(id => addRow(id), { allowCreate: true })); },
    newex: () => { readInputs(); customExerciseSheet(null, id => { if (id) addRow(id); }); },
    rm: b => { readInputs(); st.rows.splice(Number(b.closest('[data-i]').dataset.i), 1); draw(); },
    up: b => { readInputs(); const i = Number(b.closest('[data-i]').dataset.i); if (i > 0) [st.rows[i - 1], st.rows[i]] = [st.rows[i], st.rows[i - 1]]; draw(); },
    down: b => { readInputs(); const i = Number(b.closest('[data-i]').dataset.i); if (i < st.rows.length - 1) [st.rows[i + 1], st.rows[i]] = [st.rows[i], st.rows[i + 1]]; draw(); },
    iv: b => { readInputs(); st.cfg.interval = b.dataset.v === '1'; draw(); },
    wby: b => { readInputs(); st.workBy = b.dataset.v; draw(); },
    save: b => save(!!b.dataset.start),
    del: async () => {
      if (!await confirmDialog(`„${existing.title}“ löschen? Bisherige Einheiten bleiben im Verlauf.`, { ok: 'Löschen', danger: true })) return;
      const prev = store.del('templates', existing.id); go(`sport-${templateSport(existing)}`);
      toast('Workout gelöscht.', { action: { label: 'Rückgängig', run: () => store.put('templates', prev, { keepTime: true }) } });
    }
  });
  el.addEventListener('change', e => {
    if (e.target.id === 'we-sport') { readInputs(); const was = mode(); st.sport = e.target.value; if (mode() === 'cardio' && was !== 'cardio') st.cfg.interval = !!sportInfo(st.sport).intervalDefault || st.cfg.interval; draw(); }
  });
  el.addEventListener('input', e => {
    if (!e.target.closest('[data-c]')) return;
    readInputs();
    const s = el.querySelector('#we-sum'); if (s) s.innerHTML = `<b>${esc(templateSummary({ sport: st.sport, steps: buildCardioSteps(st.workBy === 'm' ? { ...st.cfg, workSec: 0 } : { ...st.cfg, workM: 0 }) }))}</b>`;
  });
  el.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); e.target.blur(); } });
  return () => off();
}

// ------------------------------------------------------------------ Timer für Ausdauer-Workouts
const RUN_KEY = 'strivon.cardioRun';
const loadRun = () => { try { return JSON.parse(localStorage.getItem(RUN_KEY) || 'null'); } catch { return null; } };
const saveRun = r => { try { r ? localStorage.setItem(RUN_KEY, JSON.stringify(r)) : localStorage.removeItem(RUN_KEY); } catch { /* */ } };

function cardioPlayer(el, tplId) {
  const t = store.get('templates', tplId);
  if (!t || !isCardioTemplate(t)) { el.innerHTML = `<div class="empty">${icon('info')}<p>Workout nicht gefunden.</p><a class="btn" href="#training">Zum Training</a></div>`; return; }
  const key = templateSport(t), sp = sportInfo(key);
  const phases = expandSteps(t.steps || [], { steadyLabel: sp.name });
  const rounds = phases.reduce((a, p) => Math.max(a, p.rounds || 0), 0);
  let run = loadRun();
  if (!run || run.tpl !== t.id || run.finished) run = null;
  const opts = { sound: localStorage.getItem('strivon.cardioSound') !== '0', voice: localStorage.getItem('strivon.cardioVoice') === '1' };
  let lastIdx = -1, lastBeep = null, wake = null, timer = null, finishing = false;

  const elapsed = () => !run ? 0 : ((run.paused_at ? Date.parse(run.paused_at) : Date.now()) - Date.parse(run.started_at) - (run.paused_ms || 0)) / 1000;
  /** Aktuelle Phase aus der verstrichenen Zeit; Distanz-Phasen (ohne Dauer) enden erst mit „Weiter“ (marks). */
  function locate(sec) {
    let t0 = 0;
    for (let i = 0; i < phases.length; i++) {
      const p = phases[i];
      const end = run?.marks?.[i] != null ? run.marks[i] : p.sec != null ? t0 + p.sec : Infinity;
      if (sec < end) return { i, t0, end, p };
      t0 = end;
    }
    return { i: phases.length, t0, end: t0, p: null };
  }
  const totalKnown = phases.every(p => p.sec != null) ? phases.reduce((a, p) => a + p.sec, 0) : null;

  async function keepAwake() { try { if ('wakeLock' in navigator && !wake && document.visibilityState === 'visible') { wake = await navigator.wakeLock.request('screen'); wake.addEventListener?.('release', () => { wake = null; }); } } catch { wake = null; } }
  function announce(p) {
    if (!p) return;
    if (opts.sound) beep(p.kind === 'work' ? 990 : 660, 260);
    if (prefs().haptics) haptic([80, 40, 80]);
    if (opts.voice) say(`${p.label}${p.rounds ? `, Runde ${p.round} von ${p.rounds}` : ''}${p.sec ? `, ${p.sec >= 60 ? `${Math.round(p.sec / 60)} Minuten` : `${p.sec} Sekunden`}` : p.m ? `, ${p.m} Meter` : ''}${p.target ? `, ${p.target}` : ''}`);
  }

  function shell() {
    el.innerHTML = `<a class="back" href="#sport-${key}">${icon('left', 'width="16" height="16"')}${esc(sp.name)}</a>
      <header class="pagehead"><div><p class="kicker">${esc(sp.name.toUpperCase())} · ${esc(templateSummary(t))}</p><h1>${esc(t.title)}</h1></div></header>
      <div id="cp"></div>`;
  }
  function draw() {
    const box = el.querySelector('#cp'); if (!box) return;
    if (!run) {
      box.innerHTML = `<div class="card cp-card stack">
        <div class="list">${phases.slice(0, 40).map(p => `<div class="li static"><span class="pill ${p.kind === 'work' ? 'acc' : ''}">${esc(p.label)}${p.rounds ? ` ${p.round}/${p.rounds}` : ''}</span><span class="grow">${p.sec ? `${fmtDuration(p.sec, true)} min` : p.m ? fmtDist(p.m, 'km') : 'bis du „Fertig“ drückst'}${p.target ? ` · ${esc(p.target)}` : ''}</span></div>`).join('')}${phases.length > 40 ? `<p class="small muted">… und ${phases.length - 40} weitere Phasen</p>` : ''}</div>
        <div class="row"><label class="switch" style="min-height:0"><span class="small">Signalton</span><input type="checkbox" data-opt="sound" ${opts.sound ? 'checked' : ''}></label><label class="switch" style="min-height:0"><span class="small">Ansage</span><input type="checkbox" data-opt="voice" ${opts.voice ? 'checked' : ''}></label></div>
        <button class="btn primary block cp-go" data-act="go">${icon('play')}Los geht’s</button>
        ${sp.gps ? `<a class="btn ghost block" href="#aufzeichnen-${key}:${esc(t.id)}">${icon('pin')}Mit GPS aufzeichnen</a><p class="tiny">Mit GPS: Strecke, Distanz und Pace werden live gemessen (Bildschirm bleibt an). Ohne GPS: nur Zeit und Phasen – Distanz kannst du am Ende eintragen.</p>` : ''}</div>`;
      return;
    }
    const sec = elapsed();
    const loc = locate(sec);
    if (loc.i >= phases.length) {
      if (!finishing) { if (opts.sound) beep(1175, 420); if (prefs().haptics) haptic([120, 60, 120]); if (opts.voice) say('Geschafft. Gut gemacht!'); finishForm(true); }
      return;
    }
    const p = loc.p;
    const manual = p.sec == null && run.marks?.[loc.i] == null;
    const left = manual ? null : Math.max(0, loc.end - sec);
    const inPhase = sec - loc.t0;
    const next = phases[loc.i + 1];
    box.innerHTML = `<div class="cp-live ${p.kind}" role="timer" aria-live="off">
        <p class="cp-phase">${esc(p.label)}${p.rounds ? ` <span>${p.round}/${p.rounds}</span>` : ''}</p>
        <b class="cp-time tnum" data-cp="time">${manual ? fmtDuration(inPhase, true) : fmtDuration(Math.ceil(left), true)}</b>
        <p class="cp-sub">${manual ? (p.m ? `Ziel: ${fmtDist(p.m, 'km')} – drücke „Weiter“, wenn du fertig bist` : 'läuft – drücke „Fertig“, wenn du aufhörst') : p.m ? `Ziel ${fmtDist(p.m, 'km')}` : 'verbleibend'}${p.target ? ` · ${esc(p.target)}` : ''}</p>
        ${totalKnown ? `<div class="progress" style="margin-top:12px"><i data-cp="bar" style="width:${Math.min(100, sec / totalKnown * 100)}%"></i></div>` : ''}
        <p class="small cp-total tnum">Gesamt <span data-cp="total">${fmtDuration(sec, true)}</span>${totalKnown ? ` von ${fmtDuration(totalKnown, true)}` : ''}</p>
        ${next ? `<p class="small muted">Danach: ${esc(next.label)}${next.sec ? ` · ${fmtDuration(next.sec, true)}` : next.m ? ` · ${fmtDist(next.m, 'km')}` : ''}${next.target ? ` · ${esc(next.target)}` : ''}</p>` : '<p class="small muted">Letzte Phase</p>'}
      </div>
      <div class="row cp-ctrl"><button class="btn icon" data-act="pause" aria-label="${run.paused_at ? 'Fortsetzen' : 'Pausieren'}">${icon(run.paused_at ? 'play' : 'pause')}</button>
        <button class="btn grow ${manual ? 'primary' : ''}" data-act="next" aria-label="${manual ? (next ? 'Nächste Phase' : 'Fertig') : 'Phase überspringen'}">${manual && !next ? `${icon('check')}Fertig` : `${icon('right')}${manual ? 'Weiter' : 'Überspringen'}`}</button>
        <button class="btn ghost" data-act="end">${icon('flag')}Beenden</button></div>
      ${run.paused_at ? '<p class="note" style="margin-top:10px">Pausiert – die Zeit läuft nicht weiter.</p>' : ''}`;
  }
  function tick() {
    if (!run || run.paused_at || finishing) return;
    const sec = elapsed();
    const loc = locate(sec);
    if (loc.i !== lastIdx) { if (lastIdx !== -1 || loc.i === 0) announce(loc.p); lastIdx = loc.i; draw(); return; }
    if (loc.i >= phases.length) { draw(); return; }
    const manual = loc.p.sec == null && run.marks?.[loc.i] == null;
    const left = manual ? null : Math.ceil(loc.end - sec);
    const tEl = el.querySelector('[data-cp=time]'); if (tEl) tEl.textContent = manual ? fmtDuration(sec - loc.t0, true) : fmtDuration(Math.max(0, left), true);
    const tot = el.querySelector('[data-cp=total]'); if (tot) tot.textContent = fmtDuration(sec, true);
    const bar = el.querySelector('[data-cp=bar]'); if (bar && totalKnown) bar.style.width = `${Math.min(100, sec / totalKnown * 100)}%`;
    if (!manual && left <= 3 && left >= 1 && lastBeep !== `${loc.i}:${left}`) { lastBeep = `${loc.i}:${left}`; if (opts.sound) beep(520, 90); }
  }

  function finishForm(natural = false) {
    finishing = true;
    if (run && !run.paused_at) { run.paused_at = new Date().toISOString(); saveRun(run); }
    const sec = Math.round(natural && totalKnown ? Math.min(elapsed(), totalKnown) : elapsed());
    const loc = locate(sec);
    const doneRounds = rounds ? phases.slice(0, Math.min(loc.i, phases.length)).filter(p => p.kind === 'work' && p.rounds).length : 0;
    const box = el.querySelector('#cp');
    box.innerHTML = `<form class="card stack" id="cp-fin"><h2>Einheit speichern</h2>
      <div class="grid3"><div class="tile metric"><b>${fmtDuration(sec, true)}</b><span>Dauer</span></div>${rounds ? `<div class="tile metric"><b>${doneRounds}/${rounds}</b><span>Runden</span></div>` : ''}</div>
      <label class="field"><span>Distanz (km, optional)</span><input class="input" name="km" inputmode="decimal" placeholder="z. B. 8,5"></label>
      <label class="field"><span>Anstrengung RPE 1–10 (optional)</span><select class="input" name="rpe"><option value="">–</option>${[...Array(10)].map((_, i) => `<option>${i + 1}</option>`).join('')}</select></label>
      <label class="field"><span>Notiz</span><textarea class="input" name="notes" maxlength="1000"></textarea></label>
      <div class="row" style="justify-content:space-between"><button type="button" class="btn ghost" data-act="discard" style="color:var(--err)">Verwerfen</button><span class="row">${natural ? '' : '<button type="button" class="btn ghost" data-act="resume">Weiter trainieren</button>'}<button class="btn primary">${icon('check')}Speichern</button></span></div></form>`;
    box.querySelector('#cp-fin').onsubmit = e => {
      e.preventDefault(); const fd = new FormData(e.target);
      const km = parseNum(fd.get('km'));
      if (km != null && (km < 0 || km > 1000)) { toast('Distanz unplausibel.', { type: 'err' }); return; }
      if (sec < 1) { toast('Die Einheit war kürzer als eine Sekunde.', { type: 'err' }); return; }
      const start = run.started_at;
      const doc = {
        id: uid('act'), sport: actSport(key), title: t.title || sp.name, date: localDate(new Date(start)), start, duration_sec: sec,
        distance_m: km ? Math.round(km * 1000) : null, rpe: parseInt(fd.get('rpe')) || null, notes: String(fd.get('notes') || '').trim(),
        source: rounds ? 'Intervall-Timer' : 'Workout-Timer', template_id: t.id,
        intervals: { plan: templateSummary(t), rounds, done_rounds: doneRounds, phases: phases.length }
      };
      store.put('activities', doc);
      const xp = grantXP(`activity:${doc.id}`, key === 'yoga' ? 'mobility_done' : 'activity_logged');
      run = null; saveRun(null);
      toast(`Gespeichert${xp ? ` · +${xp} XP` : ''}.`, { type: 'ok' });
      go(`act-${doc.id}`);
    };
  }

  shell(); draw();
  if (run) { lastIdx = locate(elapsed()).i; keepAwake(); }
  timer = setInterval(tick, 250);
  const onVis = () => { if (document.visibilityState === 'visible' && run && !run.paused_at) { keepAwake(); draw(); } };
  document.addEventListener('visibilitychange', onVis);
  const off = delegate(el, {
    go: () => { run = { tpl: t.id, started_at: new Date().toISOString(), paused_ms: 0, paused_at: null, marks: {} }; saveRun(run); lastIdx = -1; keepAwake(); tick(); },
    pause: () => {
      if (!run) return;
      if (run.paused_at) { run.paused_ms += Date.now() - Date.parse(run.paused_at); run.paused_at = null; keepAwake(); }
      else run.paused_at = new Date().toISOString();
      saveRun(run); draw();
    },
    next: () => { if (!run) return; const sec = elapsed(); const loc = locate(sec); if (loc.i < phases.length) { run.marks = { ...(run.marks || {}), [loc.i]: sec }; saveRun(run); tick(); draw(); } },
    end: async () => {
      if (!run) return;
      const wasPaused = !!run.paused_at;
      if (!wasPaused) { run.paused_at = new Date().toISOString(); saveRun(run); }
      if (await confirmDialog('Einheit jetzt beenden und speichern?', { ok: 'Beenden' })) finishForm(false);
      else { if (!wasPaused) { run.paused_ms += Date.now() - Date.parse(run.paused_at); run.paused_at = null; saveRun(run); } draw(); }
    },
    resume: () => { finishing = false; if (run?.paused_at) { run.paused_ms += Date.now() - Date.parse(run.paused_at); run.paused_at = null; saveRun(run); } keepAwake(); draw(); },
    discard: async () => { if (!await confirmDialog('Einheit verwerfen? Nichts wird gespeichert.', { ok: 'Verwerfen', danger: true })) return; run = null; saveRun(null); finishing = false; go(`sport-${key}`); }
  });
  el.addEventListener('change', e => {
    const o = e.target.dataset?.opt; if (!o) return;
    opts[o] = e.target.checked; try { localStorage.setItem(o === 'sound' ? 'strivon.cardioSound' : 'strivon.cardioVoice', e.target.checked ? '1' : '0'); } catch { /* */ }
    if (o === 'voice' && e.target.checked) say('Ansage ist an.');
  });
  return () => { clearInterval(timer); off(); document.removeEventListener('visibilitychange', onVis); try { wake?.release(); } catch { /* */ } };
}

