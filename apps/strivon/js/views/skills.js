// Skill-Wege: Schritt-für-Schritt-Progressionen (Klimmzug, Liegestütz, Handstand, Muscle-up, Pistol Squat).
// Fortschritt in meta „skills“ = { [pathId]: { step, log: [{ step, date, how }] } }.
// Ein Aufstieg ist immer eine Entscheidung des Nutzers; das Protokoll liefert nur den Nachweis.
import { icon, esc, toast, confirmDialog } from '../ui.js';
import { store } from '../store.js';
import { V, vname, sessions, grantXP } from '../app.js';
import { localDate, parseLocalDate } from '../core/util.js';
import { EQUIPMENT_NAMES } from '../core/plan.js';
import { stepEvidence } from '../core/insights.js';
import { fitsEquipment } from '../core/workouts.js';
import { SKILL_PATHS } from '../data/skills.js';
import { pageHead, delegate } from './common.js';
import { placesState } from './extras.js';

const allProgress = () => store.meta('skills', {}) || {};
const progressOf = id => ({ step: 0, log: [], ...(allProgress()[id] || {}) });
const setProgress = (id, p) => store.setMeta('skills', { ...allProgress(), [id]: p });
const fmtDate = s => parseLocalDate(s).toLocaleDateString('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });

function missingEquipment(path) {
  const eq = new Set([...(placesState().place.equipment || []), 'bodyweight']);
  return (path.equipment || []).filter(e => !eq.has(e));
}

export function skillsView(el) {
  const draw = () => {
    const ss = sessions();
    el.innerHTML = `${pageHead('Skill-Wege', 'Schritt für Schritt zu Klimmzug, Handstand &amp; Co. – mit klaren Kriterien zum Aufsteigen.', '', { r: 'training', label: 'Training' })}
      <div class="stack">${SKILL_PATHS.map(p => {
        const pr = progressOf(p.id), n = p.steps.length, done = Math.min(pr.step, n);
        const cur = p.steps[done];
        const ev = cur ? stepEvidence(cur, ss) : null;
        const miss = missingEquipment(p);
        return `<a class="card link" href="#skill-${esc(p.id)}"><div class="row between nowrap"><div class="row nowrap"><span class="thumb">${icon(p.icon || 'flag')}</span><div><h3>${esc(p.name)}</h3><p class="small muted">${done >= n ? 'Geschafft – alle Stufen abgeschlossen' : `Stufe ${done + 1} von ${n}: ${esc(cur.title)}`}</p></div></div>${icon('right')}</div>
          <div class="progress" style="margin-top:10px" role="img" aria-label="${done} von ${n} Stufen"><i style="width:${Math.round(done / n * 100)}%"></i></div>
          ${ev || miss.length ? `<div class="row" style="margin-top:8px">${ev ? '<span class="pill ok">Kriterium laut Protokoll erfüllt</span>' : ''}${miss.length ? `<span class="pill warn">Am aktuellen Ort fehlt: ${esc(miss.map(e => EQUIPMENT_NAMES[e] || e).join(', '))}</span>` : ''}</div>` : ''}</a>`;
      }).join('')}</div>
      <p class="tiny" style="margin-top:12px">Steige erst auf, wenn das Kriterium sauber und ohne Schmerzen klappt. Bei Beschwerden: Pause und ärztlich abklären.</p>`;
  };
  draw();
  const offS = store.on(c => { if (['meta', 'sessions', '*'].includes(c)) draw(); });
  return () => offS();
}

export function skillView(el, id) {
  const path = SKILL_PATHS.find(p => p.id === id);
  if (!path) { el.innerHTML = `${pageHead('Skill-Weg', '', '', { r: 'skills', label: 'Skill-Wege' })}<div class="empty">${icon('info')}<p>Diesen Skill-Weg gibt es nicht.</p><a class="btn" href="#skills">Zur Übersicht</a></div>`; return; }
  let open = null;
  const draw = () => {
    const pr = progressOf(path.id), n = path.steps.length, cur = Math.min(pr.step, n);
    const ss = sessions(), miss = missingEquipment(path), eq = placesState().place.equipment || [];
    if (open == null) open = cur;
    el.innerHTML = `${pageHead(path.name, esc(path.goal), '', { r: 'skills', label: 'Skill-Wege' })}
      <div class="card"><p class="small">${esc(path.intro)}</p>
        <div class="progress" style="margin-top:10px"><i style="width:${Math.round(cur / n * 100)}%"></i></div><p class="tiny" style="margin-top:6px">${cur >= n ? 'Alle Stufen geschafft.' : `Stufe ${cur + 1} von ${n}`}</p>
        ${miss.length ? `<p class="note warn" style="margin-top:8px">Für diesen Weg brauchst du: ${esc(miss.map(e => EQUIPMENT_NAMES[e] || e).join(', '))} – an deinem aktuellen Ort nicht eingetragen.</p>` : ''}</div>
      <ol class="xr-steps">${path.steps.map((s, i) => {
        const state = i < cur ? 'done' : i === cur ? 'current' : 'next';
        const ev = state === 'current' ? stepEvidence(s, ss) : null;
        const logged = pr.log.filter(l => l.step === s.id).pop();
        const isOpen = open === i;
        return `<li class="xr-step ${state}" data-i="${i}"><button class="xr-step-head" data-act="toggle" aria-expanded="${isOpen}"><span class="xr-dot">${state === 'done' ? icon('check', 'width="14" height="14"') : i + 1}</span><span class="grow"><b>${esc(s.title)}</b><br><span class="small muted">${esc(s.criterionText)}</span></span>${icon(isOpen ? 'up' : 'down', 'width="16" height="16"')}</button>
          ${isOpen ? `<div class="xr-step-body">
            <p class="small">${esc(s.how)}</p>
            <p class="label" style="margin-top:10px">Übungen</p><div class="chips" style="margin-top:4px">${[...new Set([...s.variants, ...s.practice.map(p => p.variant_id)])].filter(v => V(v)).map(v => `<a class="chip" href="#ex-${esc(v)}">${esc(vname(v))}${fitsEquipment(V(v), eq) ? '' : ` ${icon('warn', 'width="13" height="13" aria-label="Ausrüstung fehlt am aktuellen Ort"')}`}</a>`).join('')}</div>
            <p class="label" style="margin-top:10px">Kriterium zum Aufsteigen</p><p class="small">${esc(s.criterionText)}${s.criterion.sets > 1 ? ' – in einer Einheit' : ''}</p>
            ${state === 'done' && logged ? `<p class="tiny" style="margin-top:6px">Abgeschlossen am ${fmtDate(logged.date)}${logged.how === 'protokoll' ? ' (laut Protokoll)' : logged.how === 'übersprungen' ? ' (übersprungen)' : ''}.</p>` : ''}
            ${ev ? `<p class="note ok" style="margin-top:8px">Dein Protokoll zeigt: erfüllt am ${fmtDate(ev.date)} (${ev.sets} ${ev.sets === 1 ? 'Satz' : 'Sätze'}). Bereit für die nächste Stufe?</p>` : ''}
            <div class="row" style="margin-top:10px">
              ${state !== 'done' ? `<button class="btn primary small" data-act="practice">${icon('play')}Jetzt üben</button>` : ''}
              ${state === 'current' ? `<button class="btn small" data-act="advance">${icon('check')}Kriterium geschafft</button>` : ''}
              ${state === 'done' ? '<button class="btn small ghost" data-act="back">Hier neu ansetzen</button>' : ''}
              ${state === 'next' ? '<button class="btn small ghost" data-act="jump">Hier einsteigen</button>' : ''}</div>
          </div>` : ''}</li>`;
      }).join('')}</ol>
      <p class="tiny" style="margin-top:12px">„Jetzt üben“ startet eine kurze Einheit mit den Übungen dieser Stufe. Als Nachweis zählen nur abgeschlossene Arbeitssätze der genannten Übungen.</p>`;
  };
  draw();
  const idx = b => Number(b.closest('[data-i]').dataset.i);
  const off = delegate(el, {
    toggle: b => { const i = idx(b); open = open === i ? -1 : i; draw(); },
    practice: b => {
      const s = path.steps[idx(b)];
      const day = { id: `x-skill-${path.id}-${s.id}`, weekday: null, type: 'strength', title: `${path.name}: ${s.title}`, budget_min: 25, warmup_min: 5, source: 'skill', notes: [],
        exercises: s.practice.filter(p => V(p.variant_id)).map(p => ({ variant_id: p.variant_id, priority: 'core', reason: `Skill-Weg ${path.name} · ${s.title}`, sets: p.sets.map(x => ({ ...x })), alternatives: [] })) };
      import('./session.js').then(S => S.startFromDay(day, `Skill-Weg ${path.name}: ${s.title}`));
    },
    advance: async b => {
      const i = idx(b), s = path.steps[i], ev = stepEvidence(s, sessions());
      if (!ev && !await confirmDialog(`Hast du „${s.criterionText}“ sauber geschafft? Dann geht es mit der nächsten Stufe weiter.`, { ok: 'Ja, aufsteigen', title: s.title })) return;
      const pr = progressOf(path.id);
      setProgress(path.id, { step: i + 1, log: [...pr.log, { step: s.id, date: ev?.date || localDate(), how: ev ? 'protokoll' : 'manuell' }].slice(-50) });
      const xp = grantXP(`skill:${path.id}:${s.id}`, 'learning');
      open = i + 1;
      toast(i + 1 >= path.steps.length ? `${path.name}: alle Stufen geschafft!${xp ? ` +${xp} XP` : ''}` : `Nächste Stufe: ${path.steps[i + 1].title}${xp ? ` · +${xp} XP` : ''}`, { type: 'ok' });
      draw();
    },
    back: async b => {
      const i = idx(b);
      if (!await confirmDialog(`Wieder bei „${path.steps[i].title}“ ansetzen? Spätere Stufen gelten dann als offen.`, { ok: 'Neu ansetzen' })) return;
      setProgress(path.id, { ...progressOf(path.id), step: i }); open = i; draw();
    },
    jump: async b => {
      const i = idx(b);
      if (!await confirmDialog(`Direkt bei „${path.steps[i].title}“ einsteigen? Die Stufen davor gelten dann als erledigt. Tipp: Prüfe vorher kurz das Kriterium der Stufe davor.`, { ok: 'Einsteigen' })) return;
      const pr = progressOf(path.id);
      setProgress(path.id, { step: i, log: [...pr.log, ...path.steps.slice(pr.step, i).map(s => ({ step: s.id, date: localDate(), how: 'übersprungen' }))].slice(-50) }); open = i; draw();
    }
  });
  const offS = store.on(c => { if (['meta', 'sessions', '*'].includes(c)) draw(); });
  return () => { off(); offS(); };
}
