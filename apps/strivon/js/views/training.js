// Training: Sportarten-Übersicht + Plan (Kap. 14, 15), Verlauf (Kap. 18), Analyse inkl. Muskelkarte (Kap. 20).
import { icon, esc, openSheet, toast, confirmDialog, promptDialog, lineChart, bars } from '../ui.js';
import { store } from '../store.js';
import { app, V, vname, prefs, plan, savePlan, regeneratePlan, profile, doneSessions, sessions, mod, DAYTYPE_ICON } from '../app.js';
import { WEEKDAYS, WEEKDAYS_LONG, localDate, addDays, startOfWeek, isoWeek, uid } from '../core/util.js';
import { fmtDuration, fmtNum, fromKg } from '../core/units.js';
import { sessionSummary, computePRs, muscleLoad, VOLUME_DEFINITION, E1RM_METHOD, SET_TYPES, isWork, e1rm, e1rmEligible, STATS_VERSION, lastPerformance } from '../core/stats.js';
import { substitutes, estimateDay, ENGINE_VERSION, GOALS, DEFAULT_SETS } from '../core/plan.js';
import { pageHead, setLine, MUSCLE_NAMES, delegate, w, wv } from './common.js';
import { go } from '../main.js';
import { standalone, cap } from '../platform.js';
import { placesState } from './extras.js';
import { sportTiles } from './sport.js';
import { groupRow, bindGroups, progressGroup } from './groups.js';
import { fotoFuer } from '../core/fotos.js';
import { externLine, externNames } from '../core/dedupe.js';

const round1 = x => Math.round(x * 10) / 10;
const setsSummary = sets => {
  const work = sets.filter(s => s.type === 'work');
  const wu = sets.length - work.length;
  const r = work[0]?.reps; const u = work[0]?.unit === 'sec' ? ' s' : work[0]?.unit === 'm' ? ' m' : '';
  return `${work.length} × ${r ? (r[0] === r[1] ? r[0] : `${r[0]}–${r[1]}`) : '?'}${u}${wu ? ` + ${wu} Aufwärmsatz${wu > 1 ? 'sätze' : ''}`.replace('satzsätze', 'sätze') : ''}${work[0]?.rir ? ` · RIR ${work[0].rir.join('–')}` : ''}`;
};

function whySheet(p) {
  const r = p.rationale || {};
  openSheet(`<div class="stack">
    <p>${esc(r.summary || '')}</p>
    <div><p class="label">Berücksichtigt</p><ul class="small">${(r.inputs_used || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
    ${r.assumptions?.length ? `<div><p class="label">Annahmen</p><ul class="small muted">${r.assumptions.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    ${r.tradeoffs?.length ? `<div><p class="label">Kompromisse wegen Zeitbudget</p><ul class="small muted">${r.tradeoffs.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
    ${r.warnings?.length ? r.warnings.map(x => `<p class="note warn">${esc(x)}</p>`).join('') : ''}
    <div><p class="label">Progression</p><p class="small muted">${esc(p.progression?.note || '')}</p></div>
    <p class="tiny">Plan-Engine ${esc(p.engine_version || ENGINE_VERSION)} · Version ${p.version || 1} · ${esc(p.reason || '')} · Regelbasiert und reproduzierbar, keine medizinische Beratung.</p>
  </div>`, { title: 'Warum dieser Plan?' });
}

function dayWhySheet(d) {
  openSheet(`<div class="stack">${d.exercises.map(pe => `<div class="row nowrap" style="align-items:flex-start"><span class="pill ${pe.priority === 'main' ? 'acc' : ''}">${pe.priority === 'main' ? 'Haupt' : pe.priority === 'optional' ? 'Optional' : 'Kern'}</span><div><b>${esc(vname(pe.variant_id))}</b><p class="small muted">${esc(pe.reason || '')}</p></div></div>`).join('')}
    ${d.notes?.length ? d.notes.map(n => `<p class="note">${esc(n)}</p>`).join('') : ''}
    <p class="tiny">Geschätzte Dauer ${d.est_min} min von ${d.budget_min} min Budget (inkl. ${d.warmup_min || 0} min Aufwärmen, Pausen, Gerätewechsel).</p></div>`, { title: `Warum: ${d.title}` });
}

function enduranceBlock(d) {
  return `<div class="list">${d.endurance.segments.map(s => `<div class="li static"><span class="tnum" style="width:52px">${s.min} min</span><span class="grow">${esc(s.label)}<br><span class="sub">${esc(s.target)}</span></span></div>`).join('')}</div>`;
}

export function trainingHub(el) {
  /** Vier Gruppen statt vieler Kacheln: Sportarten, Erstellen, Helfer, Fortschritt. */
  const hubGroups = () => [
    {
      key: 'sport', icon: 'dumbbell', title: 'Sportarten', items: () => [
        { href: '#library', icon: 'list', title: 'Übungen', sub: `${app.catalog.length || 'Alle'} Varianten mit Anleitung` },
        mod('endurance') && { href: '#endurance', icon: 'bolt', title: 'Ausdauer', sub: 'Aktivitäten und Wettkampfplan' }
      ],
      extra: () => `<div class="sp-tiles grp-sports">${sportTiles()}</div>`
    },
    {
      key: 'neu', icon: 'plus', title: 'Erstellen', items: () => [
        { href: '#workout-new:strength', icon: 'plus', title: 'Workout erstellen', sub: 'Übungen, Sätze, Gewicht' },
        { run: newExercise, icon: 'edit', title: 'Übung erstellen', sub: 'Eigene Übung, nur für dich' },
        { href: '#planimport', icon: 'upload', title: 'Plan übernehmen', sub: 'Foto, Text oder Diktat' },
        ...(standalone() && cap.uid ? [{ href: '#planimport/code', icon: 'link', title: 'Plan per Code', sub: 'Code von Freunden oder aus einem Post' }] : []),
        { href: '#laufziel', icon: 'run', title: 'Laufziel', sub: store.meta('runPlan', null)?.weeks ? 'Plan aktiv · Fortschritt' : 'z. B. 10 km bis zu einem Datum' }
      ]
    },
    {
      key: 'helfer', icon: 'timer', title: 'Helfer', items: () => [
        { href: '#timer', icon: 'timer', title: 'Intervall-Timer', sub: 'Tabata, EMOM, HIIT' },
        { run: () => import('./tools.js').then(m => m.surpriseSheet()), icon: 'spark', title: 'Überraschung', sub: 'Zeit und Ziel wählen, los' },
        { href: '#cooldown', icon: 'body', title: 'Cooldown', sub: 'Dehnen nach dem Training' },
        { run: () => import('./extras.js').then(m => m.placeSheet(draw)), icon: 'pin', title: 'Trainingsort', sub: placesState().place.name }
      ]
    },
    progressGroup()
  ];
  const newExercise = () => import('./sport.js').then(m => m.customExerciseSheet(null, id => { if (id) go('ex-' + id); }));
  const draw = () => {
    const p = plan();
    const hist = doneSessions();
    const ws = startOfWeek(localDate());
    const foto = fotoFuer('training');
    el.innerHTML = `<header class="mono-head mono-sm"><img class="mono-img" src="${foto.src}" alt="${esc(foto.alt)}" decoding="async">
      <div class="mono-body"><p class="mono-label">${p ? `${esc(GOALS[p.inputs?.goal] || 'Dein Plan')} · ${p.days.length} ${p.days.length === 1 ? 'Tag' : 'Tage'} pro Woche` : 'Plan, Sportarten und Workouts'}</p><h1 class="mono-h">Training.</h1>
      <button class="btn xl mono-pill" data-act="start">${icon('play')}Starten</button></div></header>
      ${groupRow(hubGroups(), 'Training')}
      ${!p ? `<div class="card hero"><h2>Noch kein Plan</h2><p class="muted" style="margin-top:6px">In 2–3 Minuten zu einem Wochenplan, der zu Ziel, Zeit und Ausrüstung passt.</p><div class="row" style="margin-top:12px"><a class="btn primary" href="#onboarding">Plan erstellen</a><a class="btn ghost" href="#planimport">Eigenen Plan übernehmen</a></div></div>` : `
      <div class="row between tr-planhead"><h2>Dein Wochenplan</h2><div class="row"><button class="btn small ghost" data-act="why">${icon('help')}Warum?</button><button class="btn icon small ghost" data-act="planmenu" aria-label="Planoptionen">${icon('more')}</button></div></div>
      ${(p.rationale?.warnings || []).map(x => `<p class="note warn" style="margin-top:8px">${esc(x)}</p>`).join('')}
      <div class="stack" style="margin-top:10px">${p.days.slice().sort((a, b) => a.weekday - b.weekday).map(d => dayCard(d, hist, ws)).join('')}</div>`}`;
  };

  /** Trainingshandbuch: was du zuletzt bei dieser Übung geschafft hast. */
  function lastLine(variantId, hist) {
    const lp = lastPerformance(variantId, hist);
    const work = lp?.sets.filter(x => x.type !== 'warmup' && x.done !== false) || [];
    return work.length ? ` · <span class="lastlog">zuletzt ${esc(work.slice(0, 4).map(setLine).join(', '))}</span>` : '';
  }

  function dayCard(d, hist, ws) {
    const isStr = d.type === 'strength' || d.type === 'mobility';
    const doneThisWeek = hist.some(s => s.plan_day_id === d.id && s.date >= ws);
    return `<article class="card" data-day="${esc(d.id)}"><div class="row between nowrap">
        <div class="row nowrap"><span class="thumb">${icon(DAYTYPE_ICON[d.type] || 'dumbbell')}</span><div><p class="kicker">${WEEKDAYS_LONG[d.weekday]}${doneThisWeek ? ' · ✓ diese Woche' : ''}</p><h3>${esc(d.title)}</h3><p class="small muted">ca. ${d.est_min} min${isStr ? ` · ${d.exercises.length} Übungen` : ''}</p></div></div>
        ${isStr ? `<button class="btn icon primary" data-act="startday" aria-label="${esc(d.title)} starten">${icon('play')}</button>` : `<a class="btn icon" href="#endurance-add" aria-label="Aktivität erfassen">${icon('plus')}</a>`}</div>
      <details style="margin-top:10px"><summary class="small">Details${isStr ? ' &amp; bearbeiten' : ''}</summary>
        ${isStr ? `<div class="list" style="margin-top:8px">${d.exercises.map((pe, i) => `<div class="li static" data-i="${i}"><span class="grow"><span class="ttl">${esc(vname(pe.variant_id))}</span>${pe.priority === 'optional' ? ' <span class="pill">optional</span>' : ''}<br><span class="sub">${esc(setsSummary(pe.sets))}${lastLine(pe.variant_id, hist)}</span></span>
          <button class="btn icon small ghost" data-act="exswap" aria-label="${esc(vname(pe.variant_id))} ersetzen">${icon('swap')}</button>
          <button class="btn icon small ghost" data-act="exsets" aria-label="Sätze ändern">${icon('edit')}</button>
          <button class="btn icon small ghost" data-act="exdel" aria-label="Entfernen">${icon('trash')}</button></div>`).join('')}</div>
          <div class="row" style="margin-top:8px"><button class="btn small" data-act="exadd">${icon('plus')}Übung</button><button class="btn small ghost" data-act="daywhy">${icon('help')}Begründung</button><button class="btn small ghost" data-act="daymove">${icon('calendar')}Wochentag</button></div>`
          : enduranceBlock(d)}
        ${d.notes?.length ? d.notes.map(n => `<p class="note" style="margin-top:8px">${esc(n)}</p>`).join('') : ''}
      </details></article>`;
  }

  function editPlan(mut, reason) {
    const p = JSON.parse(JSON.stringify(plan()));
    const ok = mut(p); if (ok === false) return;
    for (const d of p.days) if (d.type === 'strength' || d.type === 'mobility') d.est_min = Math.round(estimateDay(d, app.byId) / 60);
    savePlan(p, reason); toast('Plan gespeichert (neue Version).', { type: 'ok' }); draw();
  }
  const dayOf = b => b.closest('[data-day]').dataset.day;
  const idxOf = b => Number(b.closest('[data-i]').dataset.i);

  draw();
  const off = delegate(el, {
    start: () => import('./session.js').then(m => m.startSheet()),
    startday: b => import('./tools.js').then(m => m.startDayAtPlace(dayOf(b))),
    why: () => whySheet(plan()),
    daywhy: b => dayWhySheet(plan().days.find(d => d.id === dayOf(b))),
    exswap: b => {
      const d = plan().days.find(x => x.id === dayOf(b)); const pe = d.exercises[idxOf(b)]; const v = V(pe.variant_id);
      const subs = substitutes(v, app.catalog, profile() || {}, { limit: 8 });
      const sh = openSheet(`<p class="small muted">Alternativen mit gleichem Muster bzw. gleichen Zielmuskeln, passend zu deiner Ausrüstung.</p><div class="list" style="margin-top:8px">${subs.map(x => `<button class="li" data-id="${esc(x.id)}"><span class="grow"><span class="ttl">${esc(vname(x.id))}</span><br><span class="sub">${esc(x.why)}</span></span>${icon('swap')}</button>`).join('') || '<p class="muted">Keine Alternative verfügbar.</p>'}</div>`, { title: `${v?.name} ersetzen` });
      sh.el.onclick = e => { const x = e.target.closest('[data-id]'); if (!x) return; sh.close(); editPlan(p => { const dd = p.days.find(y => y.id === d.id); const q = dd.exercises[idxOf(b)]; q.variant_id = x.dataset.id; q.reason = `Ersatz für ${v?.name} (deine Wahl)`; q.alternatives = []; }, `Übung ersetzt: ${v?.name} → ${vname(x.dataset.id)}`); };
    },
    exsets: b => {
      const d = plan().days.find(x => x.id === dayOf(b)); const i = idxOf(b); const pe = d.exercises[i];
      const work = pe.sets.filter(s => s.type === 'work'); const r = work[0]?.reps || [8, 12];
      const sh = openSheet(`<div class="stack"><label class="field"><span>Arbeitssätze</span><input class="input" id="es-n" type="number" min="1" max="10" value="${work.length}"></label>
        <div class="grid2"><label class="field"><span>Ziel von</span><input class="input" id="es-lo" type="number" min="1" max="200" value="${r[0]}"></label><label class="field"><span>bis</span><input class="input" id="es-hi" type="number" min="1" max="200" value="${r[1]}"></label></div>
        <label class="field"><span>Pause (Sekunden)</span><input class="input" id="es-rest" type="number" min="0" max="600" step="15" value="${work[0]?.rest || 90}"></label>
        <button class="btn primary" data-ok>Speichern</button></div>`, { title: vname(pe.variant_id) });
      sh.el.querySelector('[data-ok]').onclick = () => {
        const n = Math.max(1, Math.min(10, parseInt(sh.el.querySelector('#es-n').value) || 1));
        let lo = parseInt(sh.el.querySelector('#es-lo').value) || r[0], hi = parseInt(sh.el.querySelector('#es-hi').value) || r[1];
        if (hi < lo) [lo, hi] = [hi, lo];
        const rest = Math.max(0, Math.min(600, parseInt(sh.el.querySelector('#es-rest').value) || 90));
        sh.close();
        editPlan(p => { const q = p.days.find(y => y.id === d.id).exercises[i]; const wu = q.sets.filter(s => s.type !== 'work'); const tpl = q.sets.find(s => s.type === 'work') || { type: 'work', unit: 'reps' }; q.sets = [...wu, ...Array.from({ length: n }, () => ({ ...tpl, reps: [lo, hi], rest }))]; }, `Sätze angepasst: ${vname(pe.variant_id)}`);
      };
    },
    exdel: async b => {
      const d = plan().days.find(x => x.id === dayOf(b)); const i = idxOf(b);
      if (!await confirmDialog(`${vname(d.exercises[i].variant_id)} aus „${d.title}“ entfernen?`, { ok: 'Entfernen', danger: true })) return;
      editPlan(p => { p.days.find(y => y.id === d.id).exercises.splice(i, 1); }, `Übung entfernt: ${vname(d.exercises[i].variant_id)}`);
    },
    exadd: b => {
      const id = dayOf(b);
      import('./exercise.js').then(m => m.pickExercise(vid => editPlan(p => {
        const v = V(vid); const unit = v.log_type === 'time' ? 'sec' : 'reps';
        const own = v.custom ? v.defaults || {} : null; // eigene Übung: deine Startwerte
        const sets = own ? Array.from({ length: Math.max(1, Math.min(20, own.sets || DEFAULT_SETS)) }, () => ({ type: 'work', reps: [own.reps || 10, own.reps || 10], unit: 'reps', rest: v.rest || 90, weight_kg: own.kg ?? null }))
          : [1, 2, 3].map(() => ({ type: 'work', reps: unit === 'sec' ? [30, 45] : [8, 12], unit, rest: v.rest || 90 }));
        p.days.find(y => y.id === id).exercises.push({ variant_id: vid, priority: 'optional', reason: 'Von dir ergänzt', sets, alternatives: [] });
      }, `Übung ergänzt: ${vname(vid)}`)));
    },
    daymove: b => {
      const p = plan(); const d = p.days.find(x => x.id === dayOf(b));
      const used = new Set(p.days.filter(x => x.id !== d.id).map(x => x.weekday));
      const sh = openSheet(`<div class="seg wrap">${WEEKDAYS.map((n, i) => `<button data-wd="${i}" aria-pressed="${i === d.weekday}" ${used.has(i) ? 'title="bereits belegt"' : ''}>${n}${used.has(i) ? ' •' : ''}</button>`).join('')}</div><p class="tiny" style="margin-top:8px">• = an diesem Tag ist bereits eine Einheit geplant (dann werden beide getauscht).</p>`, { title: `${d.title}: Wochentag` });
      sh.el.onclick = e => {
        const x = e.target.closest('[data-wd]'); if (!x) return; const wd = Number(x.dataset.wd); sh.close();
        editPlan(pp => { const me = pp.days.find(y => y.id === d.id); const other = pp.days.find(y => y.weekday === wd && y.id !== d.id); if (other) other.weekday = me.weekday; me.weekday = wd; }, `${d.title} auf ${WEEKDAYS_LONG[wd]} verschoben`);
      };
    },
    planmenu: () => {
      const sh = openSheet(`<div class="list">
        <button class="li" data-m="regen"><span class="thumb">${icon('refresh')}</span><span class="grow">Plan neu erzeugen<br><span class="sub">gleiche Angaben, neue Übungsauswahl – Vorschau vor dem Speichern</span></span></button>
        <a class="li" href="#onboarding"><span class="thumb">${icon('edit')}</span><span class="grow">Angaben ändern<br><span class="sub">Ziel, Tage, Zeit, Ausrüstung, Einschränkungen</span></span></a>
        <a class="li" href="#planimport"><span class="thumb">${icon('upload')}</span><span class="grow">Eigenen Plan übernehmen<br><span class="sub">aus Text, Diktat oder Foto – Vorschau vor dem Speichern</span></span></a>
        ${standalone() && cap.uid ? `<a class="li" href="#planimport/code"><span class="thumb">${icon('link')}</span><span class="grow">Plan per Code übernehmen<br><span class="sub">Code eingeben, Plan ansehen, übernehmen</span></span></a>
        <button class="li" data-m="code"><span class="thumb">${icon('share')}</span><span class="grow">Plan per Code teilen<br><span class="sub">eigener Code für Freunde oder deine Community – mit Zähler</span></span></button>` : ''}
        <button class="li" data-m="versions"><span class="thumb">${icon('history')}</span><span class="grow">Versionen &amp; Wiederherstellen</span></button>
        ${mod('community') ? `<button class="li" data-m="share"><span class="thumb">${icon('share')}</span><span class="grow">Plan teilen (Kopie für andere)</span></button>` : ''}
        <button class="li" data-m="export"><span class="thumb">${icon('download')}</span><span class="grow">Plan als JSON exportieren</span></button></div>`, { title: 'Plan' });
      sh.el.onclick = async e => {
        const m = e.target.closest('[data-m]')?.dataset.m; if (!m) return; sh.close();
        if (m === 'regen') regenSheet();
        if (m === 'versions') versionsSheet();
        if (m === 'code') import('./plancodes.js').then(x => x.planTeilenSheet());
        if (m === 'share') import('./community.js').then(x => x.sharePlanSheet());
        if (m === 'export') { const { saveFile } = await import('../platform.js'); const r = await saveFile(`athvx-plan-v${plan().version}.json`, JSON.stringify(plan(), null, 2)); toast(r === 'saved' ? 'Exportiert.' : r === 'copied' ? 'In die Zwischenablage kopiert.' : 'Export fehlgeschlagen.', { type: r === 'failed' ? 'err' : 'ok' }); }
      };
    }
  });

  function regenSheet() {
    const pr = profile(); if (!pr) { go('onboarding'); return; }
    const seed = uid('s');
    const np = regeneratePlan({ ...pr, seed });
    const cur = plan();
    const sh = openSheet(`<div class="stack"><p class="small muted">Vorschau – dein aktueller Plan bleibt erhalten, bis du übernimmst.</p>
      ${np.days.map(d => { const old = cur.days.find(x => x.weekday === d.weekday); return `<div class="card tight"><b>${WEEKDAYS_LONG[d.weekday]}: ${esc(d.title)}</b> <span class="small muted">ca. ${d.est_min} min</span>
        ${d.exercises.length ? `<p class="small">${d.exercises.map(pe => { const isNew = !old?.exercises.some(o => o.variant_id === pe.variant_id); return `${isNew ? '<b style="color:var(--accent)">' : ''}${esc(vname(pe.variant_id))}${isNew ? '</b>' : ''}`; }).join(' · ')}</p>` : ''}</div>`; }).join('')}
      <p class="tiny">Grün = neu gegenüber deinem aktuellen Plan.</p>
      <div class="row" style="justify-content:flex-end"><button class="btn ghost" data-close>Verwerfen</button><button class="btn primary" data-ok>Übernehmen</button></div></div>`, { title: 'Neuer Plan – Vorschau', wide: true });
    sh.el.querySelector('[data-ok]').onclick = () => { savePlan({ ...np, inputs: { ...pr, seed } }, 'Neu erzeugt'); store.setMeta('profile', { ...pr, seed }); sh.close(); toast('Neuer Plan aktiv.', { type: 'ok' }); draw(); };
  }

  function versionsSheet() {
    const vs = store.all('planversions').sort((a, b) => b.version - a.version);
    const cur = plan();
    const sh = openSheet(`<div class="list">${vs.map(v => `<div class="li static"><span class="grow"><span class="ttl">Version ${v.version}${v.plan?.plan_id === cur?.plan_id && v.version === cur?.version ? ' · aktiv' : ''}</span><br><span class="sub">${esc(v.reason || '')} · ${new Date(v.plan?.saved_at || v.created_at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}</span></span>${v.version !== cur?.version ? `<button class="btn small" data-v="${esc(v.id)}">Wiederherstellen</button>` : ''}</div>`).join('') || '<p class="muted">Keine Versionen.</p>'}</div>
      <p class="tiny" style="margin-top:8px">Vergangene Trainings bleiben mit der Version verknüpft, mit der sie geplant waren.</p>`, { title: 'Planversionen' });
    sh.el.onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; const v = store.get('planversions', b.dataset.v); savePlan({ ...v.plan }, `Wiederhergestellt aus Version ${v.version}`); sh.close(); toast('Version wiederhergestellt.', { type: 'ok' }); draw(); };
  }

  const offGroups = bindGroups(el, hubGroups);
  const offStore = store.on(c => { if (c === 'meta' || c === 'sessions') draw(); });
  return () => { off(); offStore(); offGroups(); };
}

// ------------------------------------------------------------------ Verlauf
export function historyView(el) {
  let filter = '';
  const draw = () => {
    const all = doneSessions();
    const list = filter ? all.filter(s => s.title.toLowerCase().includes(filter) || s.exercises.some(e => vname(e.variant_id).toLowerCase().includes(filter))) : all;
    const byMonth = {};
    for (const s of list) (byMonth[s.date.slice(0, 7)] ||= []).push(s);
    el.innerHTML = `${pageHead('Verlauf', `${all.length} abgeschlossene Krafteinheiten`, '', { r: 'training', label: 'Training' })}
      <input class="input" type="search" id="h-q" placeholder="Nach Einheit oder Übung suchen" value="${esc(filter)}" aria-label="Verlauf durchsuchen" style="margin-bottom:14px">
      ${!list.length ? `<div class="empty">${icon('history')}<p>${all.length ? 'Keine Treffer.' : 'Noch keine Einheiten. Dein erstes Training erscheint hier.'}</p>${all.length ? '' : '<button class="btn primary" data-act="start">Training starten</button>'}</div>` :
      Object.entries(byMonth).map(([m, ss]) => `<h3 class="label" style="margin:16px 0 8px">${new Date(m + '-01T12:00').toLocaleDateString('de-DE', { month: 'long', year: 'numeric' })}</h3>
        <div class="list">${ss.map(s => { const sum = s.summary || sessionSummary(s, app.byId); return `<a class="li" href="#hist-${esc(s.id)}"><span class="thumb">${icon('dumbbell')}</span><span class="grow"><span class="ttl">${esc(s.title)}</span><br><span class="sub">${new Date(s.started_at).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' })} · ${fmtDuration(sum.duration_sec)} · ${sum.work_sets} Sätze${s.prs?.length ? ` · ${icon('trophy', 'width="12" height="12"')} ${s.prs.length}` : ''}${s.edited_at ? ' · bearbeitet' : ''}${externNames(s).length ? ` · ${esc(externNames(s).join(', '))}` : ''}</span></span>${icon('right')}</a>`; }).join('')}</div>`).join('')}`;
    const q = el.querySelector('#h-q');
    q.oninput = () => { filter = q.value.trim().toLowerCase(); const pos = q.selectionStart; draw(); const n = el.querySelector('#h-q'); n.focus(); n.setSelectionRange(pos, pos); };
  };
  draw();
  const off = delegate(el, { start: () => import('./session.js').then(m => m.startSheet()) });
  const offS = store.on(c => { if (c === 'sessions') draw(); });
  return () => { off(); offS(); };
}

// ------------------------------------------------------------------ Einzelnes Training
export function sessionDetail(el, id) {
  let editing = false;
  const unit = prefs().units;
  const draw = () => {
    const s = store.get('sessions', id);
    if (!s) { el.innerHTML = `<div class="empty">${icon('info')}<p>Training nicht gefunden (evtl. gelöscht).</p><a class="btn" href="#history">Zum Verlauf</a></div>`; return; }
    const sum = sessionSummary(s, app.byId);
    const pv = s.plan_version ? ` · Plan v${s.plan_version}` : '';
    el.innerHTML = `${pageHead(esc(s.title), `${new Date(s.started_at).toLocaleString('de-DE', { dateStyle: 'full', timeStyle: 'short' })}${pv}`, `<button class="btn icon ghost" data-act="menu" aria-label="Optionen">${icon('more')}</button>`, { r: 'history', label: 'Verlauf' })}
      <div class="grid4"><div class="tile metric"><b>${fmtDuration(sum.duration_sec)}</b><span>Dauer</span></div><div class="tile metric"><b>${sum.work_sets}</b><span>Arbeitssätze</span></div><div class="tile metric"><b>${fmtNum(fromKg(sum.volume_kg, unit), 0)}</b><span>Volumen ${unit}</span></div><div class="tile metric"><b>${s.rpe ?? '–'}</b><span>RPE</span></div></div>
      <p class="tiny" style="margin-top:6px">${esc(VOLUME_DEFINITION)}</p>
      ${s.prs?.length ? `<div class="card raised" style="margin-top:12px"><b>${icon('trophy', 'width="16" height="16" style="color:var(--accent);vertical-align:-2px"')} Bestleistungen</b><p class="small">${s.prs.map(x => `${esc(vname(x.variant_id))}: ${x.kind === 'reps' ? x.value + ' Wdh.' : x.kind === 'volume' ? 'Volumen ' + fmtNum(fromKg(x.value, unit), 0) : (x.kind === 'e1rm' ? 'e1RM ' : '') + w(x.value)}`).join(' · ')}</p></div>` : ''}
      ${externLine(s) ? `<p class="card tight small" style="margin-top:12px">${icon('link', 'width="14" height="14" style="vertical-align:-2px"')} ${esc(externLine(s))}</p>` : ''}
      ${s.notes ? `<p class="card tight small" style="margin-top:12px">📝 ${esc(s.notes)}</p>` : ''}
      ${!s.cooldown_done && s.ended_at && Date.now() - new Date(s.ended_at).getTime() < 3 * 3600e3 ? `<a class="card link row nowrap" href="#cooldown-${esc(s.id)}" style="margin-top:12px;display:flex;align-items:center;gap:12px"><span class="thumb">${icon('body')}</span><span class="grow"><b>Cooldown: ein paar Minuten dehnen</b><br><span class="small muted">Passend zu den Muskeln dieser Einheit, mit Timer</span></span>${icon('right')}</a>` : ''}
      <div class="row between" style="margin:18px 0 8px"><h2>Übungen</h2><button class="btn small ${editing ? 'primary' : ''}" data-act="edit">${icon(editing ? 'check' : 'edit')}${editing ? 'Fertig' : 'Bearbeiten'}</button></div>
      ${editing ? '<p class="note">Nachträgliche Änderungen werden gespeichert und als „bearbeitet“ markiert. PRs und Statistiken werden neu berechnet.</p>' : ''}
      <div class="stack">${s.exercises.map((e, ei) => `<div class="card tight"><div class="row between"><a href="#ex-${esc(e.variant_id)}"><b>${esc(vname(e.variant_id))}</b></a>${e.swapped_from ? `<span class="tiny">statt ${esc(vname(e.swapped_from))}</span>` : ''}</div>
        ${e.note ? `<p class="small muted">${esc(e.note)}</p>` : ''}
        <table class="sets" style="margin-top:6px"><tbody>${e.sets.map((x, si) => `<tr><td class="small muted" style="width:90px">${SET_TYPES[x.type] || x.type}</td>${editing ? `<td><input class="cell" data-e="${ei}" data-s="${si}" data-f="w" inputmode="decimal" value="${x.weight_kg != null ? wv(x.weight_kg, 2) : ''}" aria-label="Gewicht"></td><td><input class="cell" data-e="${ei}" data-s="${si}" data-f="${x.sec != null ? 'sec' : 'reps'}" inputmode="numeric" value="${x.sec ?? x.reps ?? ''}" aria-label="Wiederholungen"></td><td><button class="btn icon small ghost" data-act="delset" data-e="${ei}" data-s="${si}" aria-label="Satz löschen">${icon('trash')}</button></td>` : `<td>${esc(setLine(x))}${x.rir != null ? ` <span class="tiny">RIR ${x.rir}</span>` : ''}${x.source === 'voice' ? ` <span class="tiny">${icon('mic', 'width="11" height="11"')}</span>` : ''}</td>`}</tr>`).join('')}</tbody></table></div>`).join('')}</div>
      <div class="row" style="margin-top:16px"><a class="btn" href="#replay-${esc(s.id)}">${icon('play')}Replay</a><a class="btn" href="#cooldown-${esc(s.id)}">${icon('body')}${s.cooldown_done ? 'Cooldown ✓' : 'Cooldown'}</a><button class="btn" data-act="again">${icon('copy')}Wiederholen</button>${mod('community') ? `<button class="btn" data-act="share">${icon('share')}Teilen</button>` : ''}</div>`;
  };
  draw();
  const mutate = (fn, reason) => {
    const s = JSON.parse(JSON.stringify(store.get('sessions', id)));
    fn(s);
    s.edited_at = new Date().toISOString();
    s.events = [...(s.events || []), { id: uid('ev'), t: s.edited_at, type: 'edit', data: { reason } }];
    s.summary = sessionSummary(s, app.byId);
    // PRs neu berechnen
    import('../core/stats.js').then(m => { s.prs = m.newPRs(s, sessions(), app.byId); store.put('sessions', s); draw(); });
  };
  const off = delegate(el, {
    edit: () => { editing = !editing; draw(); },
    delset: b => mutate(s => { s.exercises[b.dataset.e].sets.splice(b.dataset.s, 1); s.exercises = s.exercises.filter(e => e.sets.length); }, 'Satz gelöscht'),
    again: () => import('./session.js').then(m => m.startFromSession(id)),
    share: () => import('./community.js').then(m => m.shareSessionSheet(id)),
    menu: () => {
      const sh = openSheet(`<div class="list">
        <button class="li" data-m="rename"><span class="thumb">${icon('edit')}</span><span class="grow">Umbenennen</span></button>
        <button class="li" data-m="note"><span class="thumb">${icon('edit')}</span><span class="grow">Notiz bearbeiten</span></button>
        <button class="li" data-m="tpl"><span class="thumb">${icon('copy')}</span><span class="grow">Als Workout speichern<br><span class="sub">mit Übungen, Sätzen und deinen Gewichten</span></span></button>
        <button class="li" data-m="del"><span class="thumb" style="color:var(--err)">${icon('trash')}</span><span class="grow" style="color:var(--err)">Training löschen</span></button></div>`, { title: 'Training' });
      sh.el.onclick = async e => {
        const m = e.target.closest('[data-m]')?.dataset.m; if (!m) return; sh.close();
        const s = store.get('sessions', id);
        if (m === 'rename') { const t = await promptDialog('Titel', s.title); if (t) mutate(x => { x.title = t.slice(0, 80); }, 'Umbenannt'); }
        if (m === 'note') { const t = await promptDialog('Notiz', s.notes || ''); if (t != null) mutate(x => { x.notes = t.slice(0, 1000); }, 'Notiz'); }
        if (m === 'tpl') {
          const now = new Date().toISOString();
          const t = store.put('templates', { id: uid('tpl'), title: s.title, sport: s.sport || 'strength', created_at: now, updated_at: now, exercises: s.exercises.map(e => ({ variant_id: e.variant_id, sets: e.sets.map(x => ({ type: x.type, reps: x.target || [x.reps || 8, x.reps || 12], kg: x.weight_kg ?? null, weight_kg: x.weight_kg ?? null, unit: x.unit || (x.sec != null ? 'sec' : 'reps'), rest: x.rest || 90 })) })) });
          toast('Als Workout gespeichert.', { type: 'ok', action: { label: 'Bearbeiten', run: () => go('workout-' + t.id) } });
        }
        if (m === 'del') {
          if (!await confirmDialog('Dieses Training endgültig löschen? Statistiken und Bestleistungen werden neu berechnet. XP bleiben erhalten.', { ok: 'Löschen', danger: true })) return;
          const prev = store.del('sessions', id);
          toast('Training gelöscht.', { action: { label: 'Rückgängig', run: () => { store.put('sessions', prev, { keepTime: true }); go(`hist-${id}`); } } });
          go('history');
        }
      };
    }
  });
  el.addEventListener('change', e => {
    const inp = e.target.closest('input.cell[data-e]'); if (!inp) return;
    const { parseNum, round } = { parseNum: v => { const n = Number(String(v).replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : null; }, round: (v, d) => Math.round(v * 10 ** d) / 10 ** d };
    const n = inp.value.trim() === '' ? null : parseNum(inp.value);
    if (inp.value.trim() !== '' && (n == null || n < 0 || n > 1000)) { toast('Ungültiger Wert.', { type: 'err' }); return; }
    mutate(s => { const x = s.exercises[inp.dataset.e].sets[inp.dataset.s]; if (inp.dataset.f === 'w') x.weight_kg = n == null ? null : round(unit === 'lb' ? n * 0.45359237 : n, 3); else if (inp.dataset.f === 'sec') x.sec = n; else x.reps = n == null ? null : Math.round(n); }, 'Satz geändert');
  });
  const offS = store.on(c => { if (c === 'sessions' && !editing) draw(); });
  return () => { off(); offS(); };
}

// ------------------------------------------------------------------ Analyse (Kap. 20)
export function analysis(el) {
  let range = 'week', side = 'front', sel = null, exSel = null;
  const unit = prefs().units;
  let mm = null;
  import('../musclemap.js').then(m => { mm = m; draw(); }).catch(() => { mm = false; draw(); });
  // Realistische 3D-Körperkarte (bodymap.js); bis sie bereit ist – oder ohne WebGL – die SVG-Karte.
  let bm = null, bmHost = null, bmState = 'idle', lastValues = {};
  async function startBodyMap(target) {
    bmState = 'loading';
    bmHost = document.createElement('div'); bmHost.className = 'bm-host';
    target.classList.add('mm-3d');
    target.replaceChildren(bmHost);
    try {
      const m = await import('../bodymap.js');
      const inst = await m.mountBodyMap(bmHost, { values: lastValues, selected: sel, side, onSelect: id => { sel = id || null; draw(); } });
      if (bmState === 'disposed') { inst?.dispose?.(); return; }
      bm = inst; bmState = 'ready'; draw();
    } catch (e) { console.warn('Körperkarte', e); bmState = 'failed'; bmHost = null; draw(); }
  }

  function rangeSessions() {
    const all = doneSessions();
    const t = localDate();
    if (range === 'last') return all.slice(0, 1);
    const from = addDays(t, range === 'week' ? -6 : -27);
    return all.filter(s => s.date >= from);
  }

  function draw() {
    const all = doneSessions();
    const rs = rangeSessions();
    const days = range === 'week' ? 7 : range === '4w' ? 28 : 7;
    const load = muscleLoad(rs, app.byId, days);
    const values = {};
    for (const [m, r] of Object.entries(load)) values[m] = r.score;
    const prs = computePRs(all, app.byId);
    // Wochenvolumen der letzten 8 Wochen
    const t = localDate(); const ws = startOfWeek(t);
    const weeks = [...Array(8)].map((_, i) => addDays(ws, -7 * (7 - i)));
    const wkVol = weeks.map(wk => { const end = addDays(wk, 7); const ss = all.filter(s => s.date >= wk && s.date < end); return { label: `KW${isoWeek(wk)}`, value: ss.length ? Math.round(fromKg(ss.reduce((a, s) => a + sessionSummary(s, app.byId).volume_kg, 0), unit)) : null }; });
    const exIds = [...new Set(all.flatMap(s => s.exercises.map(e => e.variant_id)))];
    exSel ||= exIds.find(id => e1rmEligible(V(id))) || exIds[0] || null;
    const selRow = sel ? load[sel] : null;
    const selSessions = sel ? rs.filter(s => s.exercises.some(e => (V(e.variant_id)?.muscles?.primary || []).includes(sel) || (V(e.variant_id)?.muscles?.secondary || []).includes(sel))) : [];
    el.innerHTML = `${pageHead('Analyse', 'Muskelreiz, Volumen und Bestleistungen', '', { r: 'training', label: 'Training' })}
      ${!all.length ? `<div class="empty">${icon('body')}<p>Noch keine Trainingsdaten. Nach deiner ersten Einheit zeigt die Muskelkarte, welche Bereiche trainiert wurden.</p></div>` : ''}
      <div class="card"><div class="row between"><h2>Muskelkarte</h2><div class="seg" role="group" aria-label="Zeitraum">${[['week', '7 Tage'], ['4w', '4 Wochen'], ['last', 'Letzte Einheit']].map(([k, l]) => `<button data-act="range" data-k="${k}" aria-pressed="${range === k}">${l}</button>`).join('')}</div></div>
        <div class="mm-layout" style="display:grid;grid-template-columns:minmax(0,1fr);gap:14px;margin-top:12px">
          <div class="mm-wrap${bmState === 'ready' || bmState === 'loading' ? ' mm-3d' : ''}" id="mm">${bmState === 'ready' || bmState === 'loading' ? '' : mm ? mm.muscleMapSVG({ values, selected: sel, side }) : mm === false ? '<p class="muted small">Muskelkarte konnte nicht geladen werden.</p>' : '<p class="muted small">Lädt …</p>'}</div>
          <div class="row" style="justify-content:center"><div class="seg">${[['front', 'Vorne'], ['back', 'Hinten']].map(([k, l]) => `<button data-act="side" data-k="${k}" aria-pressed="${side === k}">${l}</button>`).join('')}</div></div>
        </div>
        <div class="row" style="justify-content:center;margin-top:8px;gap:12px"><span class="legend"><i style="background:var(--raised);border:1px dashed var(--line2)"></i>keine Daten</span><span class="legend"><i style="background:rgba(34,197,94,.3)"></i>wenig</span><span class="legend"><i style="background:rgba(34,197,94,.65)"></i>mittel</span><span class="legend"><i style="background:#16A34A"></i>viel (≥10 direkte Sätze/Woche)</span></div>
        <p class="tiny" style="margin-top:8px">Schätzung aus direkten (primär) und indirekten (sekundär, halb gewichtet) Arbeitssätzen. Keine Messung von Ermüdung oder Erholung; „keine Daten“ heißt nicht „erholt“.</p>
        ${sel ? `<div class="card raised" style="margin-top:10px"><div class="row between"><b>${esc(MUSCLE_NAMES[sel] || sel)}</b><button class="btn icon small ghost" data-act="unsel" aria-label="Auswahl aufheben">${icon('x')}</button></div>
          <p class="small">${selRow ? `${selRow.direct} direkte, ${selRow.indirect} indirekte Sätze im Zeitraum` : 'Keine Sätze im Zeitraum.'}</p>
          ${selSessions.length ? `<div class="list" style="margin-top:6px">${selSessions.map(s => `<a class="li" href="#hist-${esc(s.id)}"><span class="grow small">${esc(s.title)} · ${new Date(s.started_at).toLocaleDateString('de-DE')}<br><span class="sub">${s.exercises.filter(e => (V(e.variant_id)?.muscles?.primary || []).includes(sel) || (V(e.variant_id)?.muscles?.secondary || []).includes(sel)).map(e => esc(vname(e.variant_id))).join(', ')}</span></span>${icon('right')}</a>`).join('')}</div>` : ''}
          <a class="btn small" style="margin-top:8px" href="#library" data-act="libmuscle">Übungen für diesen Muskel</a></div>` : `<div class="list" style="margin-top:10px">${Object.entries(load).sort((a, b) => b[1].score - a[1].score).slice(0, 8).map(([m, r]) => `<button class="li" data-act="pick" data-m="${esc(m)}"><span class="grow">${esc(MUSCLE_NAMES[m] || m)}</span><span class="hbar" style="width:120px"><i style="width:${Math.round(r.score * 100)}%"></i></span><span class="small tnum" style="width:70px;text-align:right">${r.direct}/${r.indirect}</span></button>`).join('')}</div>`}
      </div>
      <div class="card" style="margin-top:14px"><h2>Wochenvolumen</h2><p class="small muted">${unit}·Wdh., Arbeitssätze; leere Wochen bleiben Lücken</p><div style="margin-top:10px">${bars(wkVol)}</div></div>
      ${exIds.length ? `<div class="card" style="margin-top:14px"><div class="row between"><h2>Übungsverlauf</h2><select class="input" id="an-ex" style="max-width:240px" aria-label="Übung wählen">${exIds.map(id => `<option value="${esc(id)}" ${id === exSel ? 'selected' : ''}>${esc(vname(id))}</option>`).join('')}</select></div>
        <div id="an-chart" style="height:180px;margin-top:10px"></div><p class="tiny" id="an-note"></p></div>` : ''}
      <div class="card" style="margin-top:14px"><h2>Bestleistungen</h2>
        ${Object.keys(prs).length ? `<div class="list" style="margin-top:8px">${Object.values(prs).filter(p => p.maxWeight || p.maxReps || p.maxTime).slice(0, 40).map(p => `<a class="li" href="#ex-${esc(p.variant_id)}"><span class="grow"><span class="ttl">${esc(vname(p.variant_id))}</span><br><span class="sub">${p.maxWeight ? `max. ${w(p.maxWeight.value)} × ${p.maxWeight.reps}` : ''}${p.bestE1rm ? ` · e1RM ≈ ${w(p.bestE1rm.value)}` : ''}${p.maxReps ? `max. ${p.maxReps.value} Wdh.` : ''}${p.maxTime ? `max. ${p.maxTime.value} s` : ''}</span></span><span class="tiny">${esc((p.maxWeight || p.maxReps || p.maxTime).date)}</span></a>`).join('')}</div>` : '<p class="muted small">Bestleistungen erscheinen ab der zweiten Einheit einer Übung (die erste ist dein Ausgangswert).</p>'}
        <p class="tiny" style="margin-top:8px">${esc(E1RM_METHOD)} · Statistik-Version ${STATS_VERSION}</p></div>`;
    lastValues = values;
    const mmBox = el.querySelector('#mm');
    if (mmBox && bmHost && (bmState === 'ready' || bmState === 'loading')) { mmBox.replaceChildren(bmHost); bm?.update?.({ values, selected: sel, side }); }
    else if (mmBox && bmState === 'idle') startBodyMap(mmBox);
    drawChart();
  }

  function drawChart() {
    const c = el.querySelector('#an-chart'); if (!c || !exSel) return;
    const v = V(exSel); const useE = e1rmEligible(v);
    const pts = doneSessions().slice().reverse().map(s => {
      const ex = s.exercises.find(e => e.variant_id === exSel); if (!ex) return null;
      const work = ex.sets.filter(isWork).filter(x => x.type !== 'failed');
      if (!work.length) return null;
      let val;
      if (useE) val = Math.max(...work.map(x => e1rm(x.weight_kg, x.reps) || 0)) || null;
      else if (v?.log_type === 'time') val = Math.max(...work.map(x => x.sec || 0));
      else if (work.some(x => x.weight_kg)) val = Math.max(...work.map(x => x.weight_kg || 0));
      else val = Math.max(...work.map(x => x.reps || 0));
      return val ? { label: new Date(s.started_at).toLocaleDateString('de-DE', { day: 'numeric', month: 'short' }), v: round1(useE || work.some(x => x.weight_kg) ? fromKg(val, unit) : val) } : null;
    }).filter(Boolean);
    const label = useE ? `geschätztes 1RM (${unit})` : v?.log_type === 'time' ? 'Sekunden' : pts.length && doneSessions().some(s => s.exercises.some(e => e.variant_id === exSel && e.sets.some(x => x.weight_kg))) ? `Höchstlast (${unit})` : 'max. Wiederholungen';
    el.querySelector('#an-note').textContent = `${label}${pts.length < 2 ? ' – für einen Verlauf sind mindestens zwei Einheiten nötig.' : ''}`;
    lineChart(c, pts, { unit: useE ? unit : '', fmt: x => fmtNum(x) });
  }

  draw();
  const off = delegate(el, {
    range: b => { range = b.dataset.k; draw(); },
    side: b => { side = b.dataset.k; draw(); },
    pick: b => { sel = b.dataset.m; draw(); },
    unsel: () => { sel = null; draw(); },
    libmuscle: () => { app.libRegion = sel; }
  });
  el.addEventListener('click', e => { const m = e.target.closest('#mm [data-m]'); if (m) { sel = m.dataset.m; draw(); } });
  el.addEventListener('keydown', e => { const m = e.target.closest('#mm [data-m]'); if (m && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); sel = m.dataset.m; draw(); } });
  el.addEventListener('change', e => { if (e.target.id === 'an-ex') { exSel = e.target.value; drawChart(); } });
  return () => { off(); bmState = 'disposed'; try { bm?.dispose?.(); } catch { /* */ } };
}
