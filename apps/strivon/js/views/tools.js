// Trainings-Extras: Intervall-Timer, Trainingsorte, ortsangepasster Start, Kraftziele, Überraschungs-Workout,
// Cooldown und Monatsziele. Daten nur in vorhandenen Sammlungen (meta, activities, sessions).
import { icon, esc, openSheet, toast, confirmDialog, promptDialog, lineChart } from '../ui.js';
import { store } from '../store.js';
import { app, V, vname, profile, plan, doneSessions, sessions, activities, grantXP, mod, prefs } from '../app.js';
import { localDate, addDays, uid, parseLocalDate } from '../core/util.js';
import { fmtNum, toKg, fromKg } from '../core/units.js';
import { EQUIPMENT_NAMES } from '../core/plan.js';
import { TIMER_PRESETS, buildIntervals, totalSec, phaseAt, workSec, SURPRISE_TARGETS, surpriseWorkout, cooldownPlan, musclesOfSession, adaptDayForPlace, defaultPlaces } from '../core/workouts.js';
import { goalForecast, monthStats, monthlyChallenges } from '../core/insights.js';
import { pageHead, delegate, MUSCLE_NAMES, w, wv } from './common.js';
import { placesState, savePlaces, setActivePlace, placeIcon, eqSummary, placeSheet } from './extras.js';

const BACK = { r: 'training', label: 'Training' };
const clock = sec => { sec = Math.max(0, Math.round(sec)); const m = Math.floor(sec / 60), s = sec % 60; return `${m}:${String(s).padStart(2, '0')}`; };
const fmtDate = (s, o = { day: 'numeric', month: 'short', year: 'numeric' }) => parseLocalDate(s).toLocaleDateString('de-DE', o);
const num = (v, d = 1) => fmtNum(v, d);

// ================================================================== Ablauf-Anzeige (Timer + Cooldown)
function makeAudio(on) {
  let ctx = null;
  if (on) { try { const AC = window.AudioContext || window.webkitAudioContext; ctx = AC ? new AC() : null; ctx?.resume?.(); } catch { ctx = null; } }
  return {
    beep(freq = 880, dur = 0.15, vol = 0.28) {
      if (!ctx) return;
      try {
        const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
        o.type = 'sine'; o.frequency.value = freq;
        g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + dur + 0.03);
      } catch { /* Ton nicht möglich */ }
    },
    close() { try { ctx?.close(); } catch { /* egal */ } }
  };
}
const canVibrate = () => typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
const vib = (on, p) => { if (on && canVibrate()) try { navigator.vibrate(p); } catch { /* nicht verfügbar */ } };

const timerName = mode => mode === 'custom' ? 'Eigene Intervalle' : `${TIMER_PRESETS[mode].name}-Timer`;
const KIND_LABEL = { prep: 'Bereit machen', work: 'Belastung', rest: 'Pause', setrest: 'Satzpause', emom: 'Los' };

/**
 * Vollbild-Ablauf über einer Phasenliste. Zeitbasis ist die Uhr (Date.now), nicht die Anzahl der Ticks –
 * so bleibt die Zeit auch nach dem Wechsel in den Hintergrund richtig.
 * @returns {{ stop: () => void }}
 */
function runPhases(phases, { title, sound = true, vibrate = true, onFinish }) {
  const ov = document.createElement('div');
  ov.className = 'xr-run'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); ov.setAttribute('aria-label', title);
  ov.innerHTML = `<div class="xr-run-in">
    <div class="xr-top"><span class="xr-title">${esc(title)}</span><button class="btn small ghost" data-x="stop">${icon('x')}<span>Beenden</span></button></div>
    <div class="xr-mid"><p class="xr-label" aria-live="polite"></p><p class="xr-sub"></p>
      <div class="xr-big tnum" aria-hidden="true">0:00</div><div class="xr-bar"><i></i></div>
      <p class="xr-cue"></p><p class="xr-next"></p></div>
    <div class="xr-bottom"><p class="xr-meta tnum"></p>
      <div class="xr-ctl"><button class="btn" data-x="skip">${icon('right')}Weiter</button><button class="btn primary" data-x="pause">${icon('pause')}Pause</button></div></div></div>`;
  document.body.appendChild(ov);
  const q = s => ov.querySelector(s);
  const audio = makeAudio(sound);
  const total = totalSec(phases);
  const t0 = Date.now();
  let pausedAt = null, pausedMs = 0, offset = 0, lastIdx = -1, lastBeep = '', lock = null, lockTried = false, ended = false, stopArm = 0;
  const elapsed = () => ((pausedAt ?? Date.now()) - t0 - pausedMs) / 1000 + offset;

  const lockScreen = async () => {
    lockTried = true;
    try { if (navigator.wakeLock?.request) { lock = await navigator.wakeLock.request('screen'); lock.addEventListener?.('release', () => { lock = null; }); } }
    catch { lock = null; }
  };
  const onVis = () => { if (document.visibilityState === 'visible' && !ended && !lock) lockScreen(); };
  document.addEventListener('visibilitychange', onVis);
  lockScreen();

  const phaseChange = st => {
    const p = st.phase;
    ov.querySelector('.xr-run-in').dataset.kind = p.kind;
    q('.xr-label').textContent = p.label || KIND_LABEL[p.kind];
    q('.xr-sub').textContent = p.sub || (p.rounds ? `Runde ${p.round}/${p.rounds}${p.sets > 1 ? ` · Satz ${p.set}/${p.sets}` : ''}` : '');
    q('.xr-cue').textContent = p.cue || '';
    const nx = phases[st.index + 1];
    q('.xr-next').textContent = nx ? `Als Nächstes: ${nx.label || KIND_LABEL[nx.kind]} · ${clock(nx.sec)}` : 'Letzte Phase';
    if (lastIdx >= 0 || p.kind !== 'prep') {
      if (p.kind === 'work' || p.kind === 'emom') { audio.beep(990, 0.4); vib(vibrate, [250]); }
      else if (p.kind !== 'prep') { audio.beep(520, 0.3); vib(vibrate, [90, 70, 90]); }
    }
  };
  const tick = () => {
    if (ended) return;
    const e = elapsed(), st = phaseAt(phases, e);
    if (st.done) { finish(true); return; }
    if (st.index !== lastIdx) { phaseChange(st); lastIdx = st.index; }
    const left = Math.ceil(st.remaining - 1e-6);
    if (!pausedAt && left <= 3 && left >= 1 && st.phase.sec > 4 && lastBeep !== `${st.index}:${left}`) { lastBeep = `${st.index}:${left}`; audio.beep(660, 0.09); }
    q('.xr-big').textContent = st.phase.sec >= 60 || st.remaining >= 60 ? clock(left) : String(left);
    q('.xr-bar i').style.width = `${Math.min(100, (st.inPhase / st.phase.sec) * 100)}%`;
    q('.xr-meta').textContent = `Gesamt noch ${clock(total - e)}${pausedAt ? ' · pausiert' : ''}${lock ? ' · Bildschirm bleibt an' : lockTried && !('wakeLock' in navigator) ? ' · Display bitte anlassen' : ''}`;
  };
  const iv = setInterval(tick, 200);
  tick();

  const activeSec = () => Math.round((Date.now() - t0 - pausedMs - (pausedAt ? Date.now() - pausedAt : 0)) / 1000);
  function finish(complete) {
    if (ended) return; ended = true;
    clearInterval(iv); document.removeEventListener('visibilitychange', onVis); document.removeEventListener('keydown', onKey);
    try { lock?.release?.(); } catch { /* egal */ }
    if (complete) { audio.beep(990, 0.25); setTimeout(() => audio.beep(1320, 0.5), 260); vib(vibrate, [200, 100, 200]); }
    setTimeout(() => audio.close(), 1200);
    ov.remove();
    onFinish && onFinish({ complete, activeSec: activeSec(), phasesDone: Math.max(0, complete ? phases.length : lastIdx) });
  }
  const togglePause = () => {
    if (pausedAt) { pausedMs += Date.now() - pausedAt; pausedAt = null; q('[data-x="pause"]').innerHTML = `${icon('pause')}Pause`; }
    else { pausedAt = Date.now(); q('[data-x="pause"]').innerHTML = `${icon('play')}Weiter`; }
    tick();
  };
  const askStop = () => {
    const b = q('[data-x="stop"] span');
    if (Date.now() - stopArm < 3000) { finish(false); return; }
    stopArm = Date.now(); b.textContent = 'Wirklich beenden?';
    setTimeout(() => { if (!ended) b.textContent = 'Beenden'; }, 3000);
  };
  const onKey = e => { if (e.key === ' ') { e.preventDefault(); togglePause(); } if (e.key === 'Escape') askStop(); };
  document.addEventListener('keydown', onKey);
  ov.addEventListener('click', e => {
    const x = e.target.closest('[data-x]')?.dataset.x;
    if (x === 'pause') togglePause();
    if (x === 'skip') { const st = phaseAt(phases, elapsed()); if (!st.done) { offset += st.remaining; tick(); } }
    if (x === 'stop') askStop();
  });
  setTimeout(() => q('[data-x="pause"]')?.focus(), 50);
  return { stop: () => finish(false) };
}

// ================================================================== Intervall-Timer
export function timerView(el) {
  const saved = store.meta('timerCfg', null) || {};
  const cfg = { mode: 'tabata', prep: 10, sound: true, vibrate: true, values: {}, ...saved };
  let runner = null;
  const vals = () => ({ ...TIMER_PRESETS[cfg.mode], ...(cfg.values[cfg.mode] || {}) });
  const persist = () => store.setMeta('timerCfg', { mode: cfg.mode, prep: cfg.prep, sound: cfg.sound, vibrate: cfg.vibrate, values: cfg.values });
  const phasesNow = () => buildIntervals({ ...vals(), mode: cfg.mode, prep: cfg.prep });

  const field = (k, label, min, max, v) => `<label class="field"><span>${label}</span><input class="input tnum" type="number" inputmode="numeric" min="${min}" max="${max}" data-k="${k}" value="${esc(v)}"></label>`;
  const draw = () => {
    const v = vals(), ph = phasesNow(), emom = cfg.mode === 'emom';
    const rounds = ph.filter(p => p.kind === 'work' || p.kind === 'emom').length;
    el.innerHTML = `${pageHead('Intervall-Timer', 'Große Anzeige, Ton, Vibration – der Bildschirm bleibt an, wenn das Gerät es erlaubt.', '', BACK)}
      <div class="card"><div class="seg" role="group" aria-label="Timer-Art">${Object.entries(TIMER_PRESETS).map(([k, p]) => `<button data-act="mode" data-k="${k}" aria-pressed="${cfg.mode === k}">${p.name}</button>`).join('')}</div>
        <p class="small muted" style="margin-top:8px">${esc(TIMER_PRESETS[cfg.mode].desc)}</p>
        <div class="xr-fields">${emom
          ? field('every', 'Intervall (s)', 15, 600, v.every) + field('rounds', 'Runden', 1, 60, v.rounds)
          : field('work', 'Belastung (s)', 5, 600, v.work) + field('rest', 'Pause (s)', 0, 600, v.rest) + field('rounds', 'Runden', 1, 50, v.rounds) + field('sets', 'Sätze', 1, 10, v.sets || 1) + ((v.sets || 1) > 1 ? field('setRest', 'Satzpause (s)', 0, 600, v.setRest ?? 60) : '')}
          ${field('prep', 'Vorlauf (s)', 0, 60, cfg.prep)}</div>
        <div class="grid3 xr-sum"><div class="metric"><b>${clock(totalSec(ph))}</b><span>Gesamtdauer</span></div><div class="metric"><b>${clock(workSec(ph))}</b><span>${emom ? 'Intervallzeit' : 'Belastung'}</span></div><div class="metric"><b>${rounds}</b><span>${emom ? 'Intervalle' : 'Runden gesamt'}</span></div></div>
        <button class="btn primary block xr-start" data-act="go">${icon('play')}Start</button>
        <label class="switch" style="margin-top:10px"><span>Ton<br><span class="tiny">Piepton zum Phasenwechsel und 3-2-1. iPhone: Stummschalter beachten.</span></span><input type="checkbox" data-o="sound" ${cfg.sound ? 'checked' : ''}></label>
        ${canVibrate() ? `<label class="switch"><span>Vibration</span><input type="checkbox" data-o="vibrate" ${cfg.vibrate ? 'checked' : ''}></label>` : '<p class="tiny">Vibration wird von diesem Browser nicht unterstützt (z. B. Safari auf dem iPhone).</p>'}
        ${'wakeLock' in navigator ? '' : '<p class="tiny" style="margin-top:8px">Dieser Browser kann den Bildschirm nicht wach halten – stell die automatische Sperre ggf. kurz länger.</p>'}</div>`;
  };
  draw();

  const saveActivity = (res, ph) => {
    const p = TIMER_PRESETS[cfg.mode];
    const doneWork = res.complete ? workSec(ph) : null;
    const s = openSheet(`<form class="stack">
      <p class="small muted">${res.complete ? 'Komplett geschafft' : 'Vorzeitig beendet'} · ${clock(res.activeSec)} aktiv (ohne Pausen-Taste)${doneWork ? ` · ${clock(doneWork)} Belastung` : ''}.</p>
      <label class="field"><span>Titel</span><input class="input" name="title" value="${esc(timerName(cfg.mode))}" maxlength="80"></label>
      <label class="field"><span>Anstrengung (RPE 1–10, optional)</span><input class="input" name="rpe" type="number" inputmode="numeric" min="1" max="10"></label>
      <label class="field"><span>Notiz (optional)</span><input class="input" name="notes" maxlength="300" placeholder="z. B. Übungen: Burpees, Kniebeugen"></label>
      <div class="row" style="justify-content:flex-end"><button type="button" class="btn ghost" data-no>Nicht speichern</button><button class="btn primary">${icon('check')}Als Aktivität speichern</button></div></form>`, { title: 'Ergebnis speichern?' });
    s.el.querySelector('[data-no]').onclick = () => s.close();
    s.el.querySelector('form').onsubmit = e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const now = new Date(), start = new Date(now.getTime() - res.activeSec * 1000);
      const rpe = parseInt(fd.get('rpe'), 10);
      const doc = { id: uid('act'), source: 'timer', sport: 'hiit', title: String(fd.get('title') || '').trim() || timerName(cfg.mode), date: localDate(start), start: start.toISOString(), duration_sec: res.activeSec, distance_m: null, rpe: rpe >= 1 && rpe <= 10 ? rpe : null, notes: String(fd.get('notes') || '').trim(), shoe_id: null, timer: { mode: cfg.mode, ...vals(), complete: res.complete } };
      store.put('activities', doc);
      const xp = grantXP(`activity:${doc.id}`, 'activity_logged');
      s.close(); toast(`Gespeichert${xp ? ` · +${xp} XP` : ''}.`, { type: 'ok' });
    };
  };

  const off = delegate(el, {
    mode: b => { cfg.mode = b.dataset.k; persist(); draw(); },
    go: () => {
      const ph = phasesNow();
      runner = runPhases(ph, { title: timerName(cfg.mode), sound: cfg.sound, vibrate: cfg.vibrate, onFinish: res => { runner = null; if (res.complete || res.activeSec >= 20) saveActivity(res, ph); } });
    }
  });
  const onChange = e => {
    const inp = e.target;
    if (inp.dataset.o) { cfg[inp.dataset.o] = inp.checked; persist(); return; }
    const k = inp.dataset.k; if (!k) return;
    const n = Math.round(Number(inp.value));
    if (!Number.isFinite(n)) return;
    if (k === 'prep') cfg.prep = Math.max(0, Math.min(60, n));
    else cfg.values = { ...cfg.values, [cfg.mode]: { ...(cfg.values[cfg.mode] || {}), [k]: Math.max(Number(inp.min), Math.min(Number(inp.max), n)) } };
    persist(); draw();
  };
  el.addEventListener('change', onChange);
  return () => { off(); el.removeEventListener('change', onChange); runner?.stop(); };
}

// ================================================================== Trainingsorte
export function placesView(el) {
  const draw = () => {
    const st = placesState();
    el.innerHTML = `${pageHead('Trainingsorte', 'Jeder Ort hat seine eigene Ausrüstung. Ein Tipp wechselt den Ort.', `<button class="btn" data-act="add">${icon('plus')}Ort</button>`, BACK)}
      <p class="note" style="margin-bottom:12px">Dein Plan bleibt gleich. Startest du einen Plantag an einem Ort ohne passende Ausrüstung, schlägt STRIVON Ersatzübungen vor – du bestätigst vorher. Gewichte werden nicht übertragen.</p>
      <div class="stack">${st.list.map(p => `<article class="card" data-id="${esc(p.id)}"><div class="row between nowrap">
          <div class="row nowrap"><span class="thumb">${icon(placeIcon(p))}</span><div><h3>${esc(p.name)}</h3><p class="small muted">${esc(eqSummary(p.equipment))}</p></div></div>
          ${p.id === st.active ? '<span class="pill acc">Aktiv</span>' : ''}</div>
        <div class="row" style="margin-top:10px">${p.id === st.active ? '' : '<button class="btn small primary" data-act="use">Hier trainieren</button>'}<button class="btn small" data-act="eq">${icon('edit')}Ausrüstung</button><button class="btn small ghost" data-act="rename">Umbenennen</button>${st.list.length > 1 ? `<button class="btn small ghost" data-act="del" aria-label="${esc(p.name)} löschen">${icon('trash')}</button>` : ''}</div></article>`).join('')}</div>
      <button class="btn ghost block" data-act="reset" style="margin-top:14px">${icon('refresh')}Standard-Orte wiederherstellen</button>`;
  };
  const idOf = b => b.closest('[data-id]').dataset.id;
  const update = (id, patch) => { const st = placesState(); savePlaces(st.list.map(p => p.id === id ? { ...p, ...patch } : p), st.active); };
  const eqSheet = id => {
    const p = placesState().list.find(x => x.id === id); if (!p) return;
    const cur = new Set(p.equipment || []);
    const keys = Object.keys(EQUIPMENT_NAMES).filter(k => k !== 'bodyweight' && k !== 'pool');
    const s = openSheet(`<p class="small muted" style="margin-bottom:10px">Was gibt es hier? Körpergewicht ist immer dabei.</p>
      <div class="chips">${keys.map(k => `<button class="chip" data-eq="${k}" aria-pressed="${cur.has(k)}">${esc(EQUIPMENT_NAMES[k])}</button>`).join('')}</div>
      <div class="row" style="margin-top:14px;justify-content:flex-end"><button class="btn primary" data-save>Speichern</button></div>`, { title: `Ausrüstung: ${p.name}` });
    s.el.onclick = e => {
      const c = e.target.closest('[data-eq]');
      if (c) { const k = c.dataset.eq; cur.has(k) ? cur.delete(k) : cur.add(k); c.setAttribute('aria-pressed', cur.has(k)); return; }
      if (e.target.closest('[data-save]')) { update(id, { equipment: [...cur] }); s.close(); toast('Ausrüstung gespeichert.', { type: 'ok' }); }
    };
  };
  draw();
  const off = delegate(el, {
    use: b => { setActivePlace(idOf(b)); toast(`Ort: ${placesState().place.name}`, { type: 'ok' }); },
    eq: b => eqSheet(idOf(b)),
    rename: async b => { const p = placesState().list.find(x => x.id === idOf(b)); const t = await promptDialog('Name des Orts', p.name); if (t && t.trim()) update(p.id, { name: t.trim().slice(0, 40) }); },
    del: async b => {
      const st = placesState(), p = st.list.find(x => x.id === idOf(b));
      if (!await confirmDialog(`„${p.name}“ löschen?`, { ok: 'Löschen', danger: true })) return;
      const list = st.list.filter(x => x.id !== p.id);
      savePlaces(list, st.active === p.id ? list[0].id : st.active);
    },
    add: async () => {
      const t = await promptDialog('Name des neuen Orts', '', { title: 'Eigener Ort', ok: 'Weiter' }); if (!t || !t.trim()) return;
      const st = placesState(), id = uid('place');
      savePlaces([...st.list, { id, name: t.trim().slice(0, 40), equipment: [] }], st.active);
      eqSheet(id);
    },
    reset: async () => {
      if (!await confirmDialog('Eigene Orte und Änderungen an der Ausrüstung werden zurückgesetzt.', { ok: 'Zurücksetzen', danger: true })) return;
      const list = defaultPlaces(profile() || {}); savePlaces(list, placesState().active);
    }
  });
  const offS = store.on(c => { if (c === 'meta' || c === '*') draw(); });
  return () => { off(); offS(); };
}

/** Plantag am aktuellen Ort starten: bei fehlender Ausrüstung Vorschau mit Ersatzübungen, Nutzer bestätigt. */
export async function startDayAtPlace(dayId) {
  const S = await import('./session.js');
  const d = plan()?.days.find(x => x.id === dayId);
  if (!d || !(d.type === 'strength' || d.type === 'mobility') || !app.byId.size) return S.startFromPlan(dayId);
  const st = placesState();
  const r = adaptDayForPlace(d, app.catalog, st.place, profile() || {});
  if (!r.changes.length && !r.dropped.length) return S.startFromPlan(dayId);
  const empty = !r.day.exercises.length;
  const s = openSheet(`<p class="small muted">Ort: <b>${esc(st.place.name)}</b> · ${esc(eqSummary(st.place.equipment))}</p>
    ${r.changes.length ? `<p class="label" style="margin-top:12px">Ersetzt</p><div class="list">${r.changes.map(c => `<div class="li static"><span class="grow"><span class="sub"><s>${esc(vname(c.from))}</s></span><br><span class="ttl">${esc(vname(c.to))}</span>${c.why ? `<br><span class="tiny">${esc(c.why)}</span>` : ''}</span></div>`).join('')}</div>` : ''}
    ${r.dropped.length ? `<p class="note warn" style="margin-top:10px">Ohne passenden Ersatz entfällt: ${esc(r.dropped.map(vname).join(', '))}</p>` : ''}
    <p class="tiny" style="margin-top:10px">Gewichte werden nicht übernommen – jede Ersatzübung startet mit deinen eigenen Werten von früher (falls vorhanden).</p>
    <div class="stack" style="margin-top:14px">${empty ? '' : `<button class="btn primary block" data-a="adapted">${icon('play')}Angepasst starten · ca. ${r.day.est_min} min</button>`}
      <button class="btn block" data-a="orig">Original starten</button><button class="btn ghost block" data-a="place">${icon('pin')}Ort wechseln</button></div>`, { title: d.title });
  s.el.onclick = e => {
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    s.close();
    if (a === 'adapted') S.startFromDay(r.day, `Angepasst an ${st.place.name}`);
    if (a === 'orig') S.startFromPlan(dayId);
    if (a === 'place') placeSheet(() => startDayAtPlace(dayId));
  };
}

// ================================================================== Überraschungs-Workout
export function surpriseSheet() {
  if (!app.catalog.length) { toast('Übungskatalog lädt noch – bitte gleich nochmal.'); return; }
  const prof = profile() || {};
  const chipsMin = [10, 20, 30, 45, 60];
  let minutes = chipsMin.reduce((a, m) => Math.abs(m - (prof.minutes || 30)) < Math.abs(a - (prof.minutes || 30)) ? m : a, 30);
  let target = 'full', roll = 0, result = null;
  const seedBase = `${localDate()}-${Date.now() % 100000}`;
  const known = new Set(doneSessions().flatMap(x => (x.exercises || []).map(e => e.variant_id)));
  const gen = () => {
    const st = placesState();
    result = surpriseWorkout({ minutes, target, catalog: app.catalog, equipment: st.place.equipment, profile: prof, seed: `${seedBase}-${roll}`, known });
    return st;
  };
  const body = () => {
    const st = gen(), d = result.day;
    return `<p class="label">Zeit</p><div class="chips" role="group" aria-label="Zeit">${chipsMin.map(m => `<button class="chip" data-min="${m}" aria-pressed="${m === minutes}">${m} min</button>`).join('')}</div>
      <p class="label" style="margin-top:12px">Ziel</p><div class="chips" role="group" aria-label="Ziel">${Object.entries(SURPRISE_TARGETS).map(([k, t]) => `<button class="chip" data-tg="${k}" aria-pressed="${k === target}">${esc(t.name)}</button>`).join('')}</div>
      <div class="row between" style="margin-top:12px"><span class="small muted">${icon(placeIcon(st.place), 'width="14" height="14" style="vertical-align:-2px"')} ${esc(st.place.name)} · ${esc(eqSummary(st.place.equipment))}</span><button class="btn small ghost" data-place>Ort ändern</button></div>
      <div class="card raised" style="margin-top:10px">${d.exercises.length ? `<div class="row between"><b>${esc(d.title)}</b><span class="pill">${icon('clock', 'width="12" height="12"')} ca. ${d.est_min} min</span></div>
        <div class="list" style="margin-top:6px">${d.exercises.map(pe => { const ws = pe.sets.filter(x => x.type === 'work'); const r = ws[0]?.reps || []; return `<div class="li static"><span class="grow"><span class="ttl">${esc(vname(pe.variant_id))}</span><br><span class="sub">${ws.length} × ${r[0]}${r[1] && r[1] !== r[0] ? `–${r[1]}` : ''} ${ws[0]?.unit === 'sec' ? 's' : 'Wdh.'}</span></span></div>`; }).join('')}</div>`
        : `<p class="small">${esc(result.notes[0] || 'Keine passende Übung gefunden.')} Wähle ein anderes Ziel oder einen anderen Ort.</p>`}</div>
      <div class="row" style="margin-top:12px;justify-content:flex-end"><button class="btn" data-roll>${icon('refresh')}Neu würfeln</button><button class="btn primary" data-go ${d.exercises.length ? '' : 'disabled'}>${icon('play')}Starten</button></div>`;
  };
  const s = openSheet(`<div data-body>${body()}</div>`, { title: 'Überraschungs-Workout' });
  const re = () => { s.el.querySelector('[data-body]').innerHTML = body(); };
  s.el.onclick = e => {
    const t = e.target;
    const m = t.closest('[data-min]'); if (m) { minutes = Number(m.dataset.min); re(); return; }
    const g = t.closest('[data-tg]'); if (g) { target = g.dataset.tg; re(); return; }
    if (t.closest('[data-roll]')) { roll++; re(); return; }
    if (t.closest('[data-place]')) { s.close(); placeSheet(() => surpriseSheet()); return; }
    if (t.closest('[data-go]') && result?.day.exercises.length) {
      const day = result.day; s.close();
      import('./session.js').then(S => S.startFromDay(day, 'Überraschungs-Workout'));
    }
  };
}

// ================================================================== Cooldown
export function cooldownView(el, sessionId) {
  const all = doneSessions();
  let ses = sessionId ? store.get('sessions', sessionId) : null;
  if (!ses && !sessionId) { const last = all[0]; if (last && last.ended_at && (Date.now() - new Date(last.ended_at).getTime()) < 3 * 3600e3) ses = last; }
  let minutes = 5, sec = 30, runner = null;
  const muscles = ses ? musclesOfSession(ses, app.byId) : {};
  const draw = () => {
    if (!app.catalog.length) { el.innerHTML = `${pageHead('Cooldown', '', '', BACK)}<div class="empty">${icon('info')}<p>Übungskatalog lädt …</p></div>`; return; }
    const st = placesState();
    const cd = cooldownPlan(muscles, app.catalog, { equipment: st.place.equipment, minutes, sec });
    el.innerHTML = `${pageHead('Cooldown', ses ? `Passend zu „${esc(ses.title)}“` : 'Allgemein: Rücken, Beine, Hüfte, Brust', '', ses ? { r: `hist-${ses.id}`, label: 'Zur Einheit' } : BACK)}
      <div class="card">
        <div class="row between"><div class="seg" role="group" aria-label="Dauer">${[3, 5, 8].map(m => `<button data-act="min" data-k="${m}" aria-pressed="${m === minutes}">${m} min</button>`).join('')}</div>
          <div class="seg" role="group" aria-label="Haltezeit">${[30, 45].map(x => `<button data-act="sec" data-k="${x}" aria-pressed="${x === sec}">${x} s</button>`).join('')}</div></div>
        ${ses ? `<p class="small muted" style="margin-top:10px">Trainiert: ${esc(cd.muscles.map(m => MUSCLE_NAMES[m] || m).join(', '))}</p>` : ''}
        <div class="list" style="margin-top:8px">${cd.items.map((it, i) => `<a class="li" href="#ex-${esc(it.variant_id)}"><span class="thumb">${i + 1}</span><span class="grow"><span class="ttl">${esc(vname(it.variant_id))}</span><br><span class="sub">${it.sides === 2 ? `je Seite ${it.sec} s` : `${it.sec} s`} · ${esc(MUSCLE_NAMES[it.muscle] || it.muscle)}</span></span>${icon('right')}</a>`).join('')}</div>
        <button class="btn primary block" data-act="go" style="margin-top:12px" ${cd.items.length ? '' : 'disabled'}>${icon('play')}Cooldown starten · ${clock(cd.total)}</button>
        ${ses?.cooldown_done ? '<p class="note ok" style="margin-top:10px">Für dieses Training schon erledigt.</p>' : ''}
        <p class="tiny" style="margin-top:10px">Ruhig atmen, nur leichtes Ziehen, kein Schmerz. Dehnen beruhigt und hält beweglich – Muskelkater verhindert es kaum.</p></div>`;
    return cd;
  };
  let cd = draw();
  const phasesOf = plan => {
    const out = [];
    plan.items.forEach((it, i) => {
      const v = V(it.variant_id);
      for (let sd = 1; sd <= it.sides; sd++) {
        if (out.length) out.push({ kind: 'rest', sec: 5, label: sd > 1 ? 'Seite wechseln' : 'Nächste Dehnung', sub: sd > 1 ? '' : vname(it.variant_id) });
        out.push({ kind: 'work', sec: it.sec, label: vname(it.variant_id), sub: `${i + 1}/${plan.items.length}${it.sides === 2 ? ` · ${sd === 1 ? 'erste' : 'zweite'} Seite` : ''}`, cue: (v?.cues || [])[0] || '' });
      }
    });
    return [{ kind: 'prep', sec: 5, label: 'Gleich geht’s los', sub: vname(plan.items[0].variant_id) }, ...out];
  };
  const off = delegate(el, {
    min: b => { minutes = Number(b.dataset.k); cd = draw(); },
    sec: b => { sec = Number(b.dataset.k); cd = draw(); },
    go: () => {
      if (!cd?.items.length) return;
      const cfg = store.meta('timerCfg', null) || {};
      runner = runPhases(phasesOf(cd), { title: 'Cooldown', sound: cfg.sound !== false, vibrate: cfg.vibrate !== false, onFinish: res => {
        runner = null;
        if (!res.complete && res.activeSec < 60) return;
        if (ses) { const cur = store.get('sessions', ses.id); if (cur) { store.put('sessions', { ...cur, cooldown_done: true }); ses = { ...cur, cooldown_done: true }; } }
        const xp = res.complete ? grantXP(`cooldown:${ses?.id || localDate()}`, 'mobility_done') : 0;
        toast(`${res.complete ? 'Cooldown geschafft' : 'Cooldown beendet'}${xp ? ` · +${xp} XP` : ''}.`, { type: 'ok' });
        cd = draw();
      } });
    }
  });
  return () => { off(); runner?.stop(); };
}

// ================================================================== Kraftziele
const LOADED = new Set(['total', 'per_dumbbell', 'per_side', 'machine_stack', 'cable_stack', 'bodyweight_plus', 'band']);
const goalEligible = v => v && v.log_type === 'weight_reps' && LOADED.has(v.load_basis) && v.load_basis !== 'band';
const goalsAll = () => store.meta('strengthGoals', []) || [];
const loadHint = v => v?.load_basis === 'per_dumbbell' ? ' (pro Hantel)' : v?.load_basis === 'bodyweight_plus' ? ' (Zusatzgewicht)' : '';

function goalSheet(existing = null) {
  const units = prefs().units;
  const freq = new Map();
  for (const s of doneSessions()) for (const e of s.exercises || []) if (goalEligible(V(e.variant_id))) freq.set(e.variant_id, (freq.get(e.variant_id) || 0) + 1);
  let pick = existing?.variant_id || [...freq.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  const list = q => {
    const ql = q.trim().toLowerCase();
    const cands = app.catalog.filter(v => goalEligible(v) && (!ql || v.name.toLowerCase().includes(ql) || (v.name_en || '').toLowerCase().includes(ql) || (v.synonyms || []).some(s => s.toLowerCase().includes(ql))));
    return cands.sort((a, b) => (freq.get(b.id) || 0) - (freq.get(a.id) || 0) || (b.compound - a.compound) || a.name.localeCompare(b.name)).slice(0, 8);
  };
  const deadline = existing?.deadline || addDays(localDate(), 84);
  const s = openSheet(`<form class="stack" novalidate>
    <p class="small" id="g-pick"></p>
    <label class="field"><span>Übung</span><input class="input" id="g-q" type="search" placeholder="Suchen, z. B. Bankdrücken" autocomplete="off"></label>
    <div class="list" id="g-list" role="listbox" aria-label="Übungen"></div>
    <div class="grid2" style="gap:10px"><label class="field"><span>Zielgewicht (${units})</span><input class="input tnum" id="g-kg" inputmode="decimal" value="${existing ? esc(wv(existing.target_kg)) : ''}" required></label>
      <label class="field"><span>Wiederholungen</span><input class="input tnum" id="g-reps" type="number" inputmode="numeric" min="1" max="12" value="${existing?.target_reps || 1}"></label></div>
    <label class="field"><span>Bis wann?</span><input class="input" id="g-dl" type="date" min="${addDays(localDate(), 7)}" value="${esc(deadline)}"></label>
    <p class="tiny">Prognose aus deinem geschätzten 1RM (Epley, Sätze bis 12 Wdh.). Ohne genug Daten gibt es ehrlich keine Prognose.</p>
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn ghost" data-no>Abbrechen</button><button class="btn primary">${icon('check')}Speichern</button></div></form>`, { title: existing ? 'Kraftziel ändern' : 'Neues Kraftziel' });
  const L = s.el.querySelector('#g-list'), Q = s.el.querySelector('#g-q');
  const drawList = () => {
    const items = list(Q.value);
    s.el.querySelector('#g-pick').innerHTML = pick && V(pick) ? `Gewählt: <b>${esc(vname(pick))}</b>${esc(loadHint(V(pick)))}` : 'Noch keine Übung gewählt.';
    L.innerHTML = items.map(v => `<button type="button" class="li" role="option" data-v="${esc(v.id)}" aria-selected="${v.id === pick}"><span class="grow"><span class="ttl">${esc(v.name)}</span>${freq.get(v.id) ? `<br><span class="sub">${freq.get(v.id)}× trainiert</span>` : ''}</span>${v.id === pick ? icon('check') : ''}</button>`).join('') || '<p class="small muted">Keine passende Übung mit Gewicht gefunden.</p>';
  };
  drawList();
  Q.addEventListener('input', drawList);
  L.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) { pick = b.dataset.v; drawList(); } });
  s.el.querySelector('[data-no]').onclick = () => s.close();
  s.el.querySelector('form').onsubmit = e => {
    e.preventDefault();
    const kgIn = Number(String(s.el.querySelector('#g-kg').value).replace(',', '.'));
    const reps = Math.round(Number(s.el.querySelector('#g-reps').value) || 1);
    const dl = s.el.querySelector('#g-dl').value;
    if (!pick) { toast('Bitte eine Übung wählen.', { type: 'err' }); return; }
    if (!(kgIn > 0 && kgIn < 1000)) { toast('Bitte ein gültiges Zielgewicht eingeben.', { type: 'err' }); return; }
    if (!(reps >= 1 && reps <= 12)) { toast('Wiederholungen: 1 bis 12.', { type: 'err' }); return; }
    if (!dl || dl <= localDate()) { toast('Bitte ein Datum in der Zukunft wählen.', { type: 'err' }); return; }
    const g = { id: existing?.id || uid('goal'), variant_id: pick, target_kg: Math.round(toKg(kgIn, units) * 100) / 100, target_reps: reps, deadline: dl, created: existing?.created || localDate() };
    store.setMeta('strengthGoals', [...goalsAll().filter(x => x.id !== g.id), g]);
    s.close(); toast('Kraftziel gespeichert.', { type: 'ok' });
  };
}

function forecastText(f) {
  const kg = v => w(v), wk = v => `${num(v, 2)} kg`;
  switch (f.status) {
    case 'achieved': return `<p class="note ok">Erreicht am ${fmtDate(f.achieved.date)} mit ${kg(f.achieved.weight_kg)} × ${f.achieved.reps}. Stark!</p>`;
    case 'no_data': return '<p class="note">Noch keine Sätze mit Gewicht für diese Übung. Sobald du sie protokollierst, entsteht hier die Prognose.</p>';
    case 'expired': return '<p class="note warn">Die Frist ist abgelaufen. Passe Datum oder Ziel an – der Verlauf bleibt erhalten.</p>';
    case 'too_little': return '<p class="note">Zu wenig Daten für eine Prognose: Es braucht mindestens 3 Einheiten über 2 Wochen in den letzten 12 Wochen. Die Zwischenziele unten gelten trotzdem.</p>';
    case 'stalled': return `<p class="note warn">Dein geschätztes 1RM steigt derzeit nicht (Trend ${wk(f.trendPerWeek)} pro Woche). Nötig wären etwa ${wk(f.needPerWeek)} pro Woche. Ideen: Wiederholungsbereich wechseln, eine Variante probieren oder eine Entlastungswoche.</p>`;
    case 'on_track': return `<p class="note ok">Auf Kurs: Beim aktuellen Tempo (+${wk(f.trendPerWeek)} pro Woche) etwa am ${fmtDate(f.eta)} – vor deiner Frist.</p>`;
    case 'behind': return `<p class="note warn">Beim aktuellen Tempo (+${wk(f.trendPerWeek)} pro Woche) etwa am ${fmtDate(f.eta)} – nach deiner Frist. Nötig wären ${wk(f.needPerWeek)} pro Woche.</p>`;
    default: return '';
  }
}
function paceText(f) {
  if (!f.pace || f.status === 'achieved' || f.status === 'expired') return '';
  const pct = f.current > 0 && f.weeksLeft > 0 ? (f.gap / f.weeksLeft) / f.current * 100 : null;
  if (f.pace === 'very_ambitious') return `<p class="small" style="margin-top:8px">💡 Sehr ehrgeizig: Das wären etwa ${num(pct, 1)} % mehr pro Woche – deutlich mehr, als sich meist über Monate halten lässt. Eine spätere Frist oder ein Zwischenziel macht es realistischer.</p>`;
  if (f.pace === 'ambitious') return `<p class="small" style="margin-top:8px">💡 Ehrgeizig (etwa ${num(pct, 1)} % pro Woche), aber möglich, wenn Training, Schlaf und Essen passen.</p>`;
  return '';
}

export function goalsView(el) {
  const charts = [];
  const draw = () => {
    charts.splice(0).forEach(c => c.disconnect?.());
    const goals = goalsAll(), ss = sessions();
    el.innerHTML = `${pageHead('Kraftziele', 'Zwischenziele und Prognose aus deinem echten Verlauf', `<button class="btn primary" data-act="add">${icon('plus')}Ziel</button>`, BACK)}
      ${!goals.length ? `<div class="empty">${icon('trophy')}<p>Zum Beispiel „100 kg Bankdrücken bis Juni“. STRIVON rechnet aus deinem Verlauf, ob das Tempo passt.</p><button class="btn primary" data-act="add">Erstes Ziel anlegen</button></div>` : ''}
      <div class="stack">${goals.map(g => {
        const v = V(g.variant_id), f = goalForecast(g, ss, app.byId);
        return `<article class="card" data-id="${esc(g.id)}"><div class="row between nowrap"><div><p class="kicker">BIS ${esc(fmtDate(g.deadline).toUpperCase())}</p><h3>${esc(vname(g.variant_id))}: ${w(g.target_kg)}${g.target_reps > 1 ? ` × ${g.target_reps}` : ''}${esc(loadHint(v))}</h3></div>
            <button class="btn icon small ghost" data-act="menu" aria-label="Ziel bearbeiten">${icon('more')}</button></div>
          <div class="grid3 xr-sum" style="margin-top:10px"><div class="metric"><b>${f.current != null ? w(f.current) : '–'}</b><span>Aktuell (e1RM)</span></div><div class="metric"><b>${w(f.targetE1rm)}</b><span>Ziel (e1RM)</span></div><div class="metric"><b>${f.status === 'achieved' ? '✓' : f.gap != null ? w(Math.max(0, f.gap)) : '–'}</b><span>${f.status === 'achieved' ? 'Geschafft' : 'Noch'}</span></div></div>
          <div style="margin-top:10px">${forecastText(f)}${paceText(f)}</div>
          ${f.points.length >= 2 ? `<div class="xr-chart" data-chart="${esc(g.id)}" style="margin-top:10px"></div>` : ''}
          ${f.milestones?.length && f.status !== 'achieved' ? `<details style="margin-top:8px"><summary class="small"><b>Zwischenziele (${f.milestones.length})</b></summary><div class="list">${f.milestones.map(m => `<div class="li static"><span class="grow"><span class="ttl">${esc(fmtDate(m.date))}</span><br><span class="sub">e1RM ${w(m.e1rm)} · z. B. ${w(m.example.weight_kg)} × ${m.example.reps}</span></span></div>`).join('')}</div></details>` : ''}</article>`;
      }).join('')}</div>
      ${goals.length ? '<p class="tiny" style="margin-top:12px">e1RM = geschätztes Maximum für 1 Wiederholung (Epley) aus Sätzen bis 12 Wdh. Prognose = linearer Trend der letzten 12 Wochen – eine Schätzung, keine Garantie.</p>' : ''}`;
    for (const g of goals) {
      const box = el.querySelector(`[data-chart="${CSS.escape(g.id)}"]`); if (!box) continue;
      const f = goalForecast(g, ss, app.byId);
      const pts = f.points.slice(-20).map(p => ({ label: fmtDate(p.date, { day: 'numeric', month: 'numeric' }), v: Math.round(fromKg(p.e1rm, prefs().units) * 10) / 10 }));
      charts.push(lineChart(box, pts, { unit: prefs().units, fmt: v => num(v, 0), baseline: Number(fromKg(f.targetE1rm, prefs().units).toFixed(1)) }));
    }
  };
  draw();
  const off = delegate(el, {
    add: () => goalSheet(),
    menu: b => {
      const id = b.closest('[data-id]').dataset.id, g = goalsAll().find(x => x.id === id);
      const sh = openSheet(`<div class="list"><button class="li" data-m="edit"><span class="thumb">${icon('edit')}</span><span class="grow">Ziel ändern</span></button>
        <a class="li" href="#ex-${esc(g.variant_id)}" data-m="ex"><span class="thumb">${icon('cube')}</span><span class="grow">Übung ansehen</span></a>
        <button class="li" data-m="del"><span class="thumb" style="color:var(--err)">${icon('trash')}</span><span class="grow" style="color:var(--err)">Ziel löschen</span></button></div>`, { title: vname(g.variant_id) });
      sh.el.onclick = async e => {
        const m = e.target.closest('[data-m]')?.dataset.m; if (!m) return; sh.close();
        if (m === 'edit') goalSheet(g);
        if (m === 'del' && await confirmDialog('Dieses Kraftziel löschen? Deine Trainingsdaten bleiben erhalten.', { ok: 'Löschen', danger: true })) store.setMeta('strengthGoals', goalsAll().filter(x => x.id !== id));
      };
    }
  });
  const offS = store.on(c => { if (['meta', 'sessions', '*'].includes(c)) draw(); });
  return () => { off(); offS(); charts.forEach(c => c.disconnect?.()); };
}

// ================================================================== Monatsziele
const monthName = m => new Date(`${m}-15T12:00:00`).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
const prevMonth = m => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 2, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

export function monthView(el) {
  const draw = () => {
    const ss = sessions(), acts = activities(), byId = app.byId, prof = profile() || {};
    const opt = { daysPerWeek: prof.days || 3, endurance: mod('endurance') };
    const cur = localDate().slice(0, 7);
    const stats = monthStats(cur, ss, acts, byId);
    const ch = monthlyChallenges(cur, stats, opt);
    const [y, mo] = cur.split('-').map(Number);
    const daysLeft = new Date(y, mo, 0).getDate() - Number(localDate().slice(8, 10));
    // Verlauf: nur Monate ab dem ersten echten Eintrag
    const first = [...ss.filter(s => s.status === 'done').map(s => s.date), ...acts.map(a => a.date)].filter(Boolean).sort()[0];
    const hist = [];
    for (let m = prevMonth(cur), i = 0; first && m >= first.slice(0, 7) && i < 12; m = prevMonth(m), i++) {
      const c = monthlyChallenges(m, monthStats(m, ss, acts, byId), opt);
      hist.push({ m, done: c.filter(x => x.done), all: c });
    }
    const earned = hist.reduce((a, h) => a + h.done.length, 0) + ch.filter(c => c.done).length;
    el.innerHTML = `${pageHead('Monatsziele', 'Jeden Monat drei neue Ziele – zusätzlich zu deinen Abzeichen', '', { r: 'progress', label: 'Fortschritt' })}
      <div class="card hero"><div class="row between"><div><p class="kicker">${esc(monthName(cur).toUpperCase())}</p><h2 style="margin-top:4px">${ch.filter(c => c.done).length} von ${ch.length} geschafft</h2></div><div class="metric" style="text-align:right"><b>${earned}</b><span>Monats-Abzeichen</span></div></div>
        <p class="small muted" style="margin-top:4px">${daysLeft > 0 ? `Noch ${daysLeft} ${daysLeft === 1 ? 'Tag' : 'Tage'} in diesem Monat.` : 'Letzter Tag des Monats.'}</p></div>
      <div class="stack" style="margin-top:12px">${ch.map(c => `<div class="card xr-ch ${c.done ? 'done' : ''}"><div class="row between nowrap"><div><h3>${c.done ? '🏅 ' : ''}${esc(c.name)}</h3><p class="small muted">${esc(c.desc)}</p></div><b class="tnum">${Math.min(c.value, c.target)}/${c.target}</b></div><div class="progress" style="margin-top:10px"><i style="width:${Math.round(c.progress * 100)}%"></i></div></div>`).join('')}</div>
      ${hist.length ? `<div class="card" style="margin-top:12px"><h3>Frühere Monate</h3><div class="list" style="margin-top:6px">${hist.map(h => `<div class="li static"><span class="grow"><span class="ttl">${esc(monthName(h.m))}</span><br><span class="sub">${h.all.map(c => `${c.done ? '✓' : '○'} ${esc(c.name)}`).join(' · ')}</span></span><b>${'🏅'.repeat(h.done.length) || '–'}</b></div>`).join('')}</div></div>` : ''}
      <p class="tiny" style="margin-top:12px">Gezählt wird nur, was du wirklich protokolliert hast. Die Zielwerte richten sich nach deinen geplanten Trainingstagen (${opt.daysPerWeek} pro Woche).</p>`;
  };
  draw();
  const offS = store.on(c => { if (['sessions', 'activities', 'meta', '*'].includes(c)) draw(); });
  return () => offS();
}

export { placeSheet };
