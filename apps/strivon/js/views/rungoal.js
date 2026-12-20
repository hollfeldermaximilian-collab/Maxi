// Lauf-Ziel-Planer: Ziel setzen → Prognose, Machbarkeit, Tempobereiche, Wochenplan, Fortschritt.
// Gespeichert nur in meta „runPlan“; Läufe kommen aus „activities“. Alle Zeiten sind Schätzungen.
import { icon, esc, toast, confirmDialog } from '../ui.js';
import { store } from '../store.js';
import { activities, prefs } from '../app.js';
import { askClaudeJSON } from '../platform.js';
import { localDate, addDays, parseLocalDate, WEEKDAYS } from '../core/util.js';
import { fmtNum, M_PER_MI } from '../core/units.js';
import {
  DISTANCES, parseTime, fmtTime, fmtPaceSec, distanceLabel, fitnessFromActivities, buildRunPlan, progressFor,
  sessionsOn, nextSession, daysLeftText, isValidDate, PAIN_NOTE
} from '../core/runplan.js';
import { pageHead, delegate, aiAvailable, aiErrorText, aiMissingNote } from './common.js';
import { loadingBar } from '../loader.js';

const KEY = 'runPlan';
const getPlan = () => store.meta(KEY, null);
const fmtDate = (s, o = { weekday: 'short', day: 'numeric', month: 'short' }) => parseLocalDate(s).toLocaleDateString('de-DE', o);
const km = v => v == null ? '–' : `${fmtNum(v, v % 1 ? 1 : 0)} km`;
const LEVEL = {
  gut: ['ok', 'Gut machbar'], realistisch: ['acc', 'Realistisch'], offen: ['', 'Noch offen'],
  ambitioniert: ['warn', 'Ambitioniert'], unrealistisch: ['err', 'Kaum machbar']
};
const KIND_ICON = { easy: 'run', strides: 'run', long: 'route', intervals: 'bolt', tempo: 'flame', race: 'trophy' };
/** Pace in Nutzer-Einheit (km oder Meile) */
const pace = spk => { const mi = prefs().dist === 'mi'; return spk ? `${fmtPaceSec(mi ? spk * M_PER_MI / 1000 : spk)}/${mi ? 'mi' : 'km'}` : '–'; };
const zoneTxt = (z) => z.lo == null ? z.rpe : (Math.abs(z.lo - z.hi) < 2 ? pace(z.lo) : `${pace(z.lo).split('/')[0]}–${pace(z.hi)}`);

// ------------------------------------------------------------------ Karte für „Heute“
/** Laufplan-Karte für die Heute-Ansicht ('' wenn kein Laufziel aktiv). */
export function runPlanTodayCard() {
  const p = getPlan(); if (!p?.weeks) return '';
  const t = localDate();
  const left = Math.round((parseLocalDate(p.goal.race_date) - parseLocalDate(t)) / 864e5);
  const goalTxt = `${distanceLabel(p.goal.distance_km)}${p.goal.target_sec ? ` in ${fmtTime(p.goal.target_sec)}` : ''}`;
  if (left < -7) return '';
  const today = sessionsOn(p, t)[0];
  const ran = activities().some(a => a.sport === 'run' && a.date === t);
  const nx = today ? null : nextSession(p, t);
  const z = s => p.zones?.zones?.[s.zone];
  const body = today
    ? `<div class="row between nowrap" style="margin-top:6px"><div class="grow"><h3>${esc(today.title)}${today.km ? ` · ${km(today.km)}` : ''}</h3><p class="small muted" style="margin-top:4px">${esc(today.detail)}${z(today) && z(today).lo ? ` · ${esc(zoneTxt(z(today)))}` : ''}</p></div>${ran ? `<span class="pill ok">${icon('check', 'width="12" height="12"')}erledigt</span>` : `<a class="btn small" href="#endurance-add" aria-label="Lauf eintragen">${icon('plus')}Eintragen</a>`}</div>`
    : nx ? `<p class="small muted" style="margin-top:6px">Heute kein Lauf geplant. Nächster: <b>${fmtDate(nx.date, { weekday: 'long' })}</b> – ${esc(nx.title)}${nx.km ? ` · ${km(nx.km)}` : ''}</p>`
    : `<p class="small muted" style="margin-top:6px">${left < 0 ? 'Dein Wettkampf ist vorbei – trag dein Ergebnis unter Ausdauer ein.' : 'Keine weiteren Einheiten geplant.'}</p>`;
  return `<a class="card link rg-today" href="#laufziel"><div class="row between nowrap"><p class="kicker">${icon('run', 'width="13" height="13"')} LAUFZIEL · ${esc(goalTxt.toUpperCase())}</p><span class="small muted">${esc(daysLeftText(left))}</span></div>${body}</a>`;
}

/** Einträge für den Kalender (Tagesdetail): geplante Laufeinheiten an einem Datum. */
export function runPlanCalendarItems(date) {
  const p = getPlan(); if (!p?.weeks) return '';
  return sessionsOn(p, date).map(s => `<a class="li" href="#laufziel"><span class="thumb">${icon(KIND_ICON[s.kind] || 'run')}</span><span class="grow"><span class="ttl">${esc(s.title)}</span><br><span class="sub">Laufplan${s.km ? ` · ${km(s.km)}` : ''}</span></span>${icon('right')}</a>`).join('');
}
export function hasRunSession(date) { const p = getPlan(); return !!(p?.weeks && sessionsOn(p, date).length); }

// ------------------------------------------------------------------ Ansicht
export function runGoalView(el) {
  const t = localDate();
  const existing = getPlan();
  const fitAuto = fitnessFromActivities(activities(), t);
  const g0 = existing?.goal;
  const f = {
    dist: g0 ? (DISTANCES.some(d => Math.abs(d.km - g0.distance_km) < 0.05) ? String(g0.distance_km) : 'custom') : '10',
    custom: g0 && !DISTANCES.some(d => Math.abs(d.km - g0.distance_km) < 0.05) ? String(g0.distance_km).replace('.', ',') : '',
    target: g0?.target_sec ? fmtTime(g0.target_sec) : '',
    date: g0?.race_date || addDays(t, 84),
    days: g0?.days_per_week || 3,
    wd: g0?.weekdays && g0.weekdays.length === g0.days_per_week ? [...g0.weekdays] : null,
    src: existing?.fitness?.source === 'manual' || !fitAuto ? 'manual' : 'auto',
    m_km: existing?.fitness?.source === 'manual' && existing.fitness.ref ? String(existing.fitness.ref.km).replace('.', ',') : '5',
    m_time: existing?.fitness?.source === 'manual' && existing.fitness.ref ? fmtTime(existing.fitness.ref.sec) : '',
    m_week: existing?.fitness?.source === 'manual' ? String(existing.fitness.weekly_km || '') : '',
    m_long: existing?.fitness?.source === 'manual' ? String(existing.fitness.long_km || '') : '',
    none: existing?.fitness?.source === 'manual' && !existing.fitness.ref && !existing.fitness.weekly_km
  };
  let mode = existing ? 'plan' : 'form';
  let draft = null; // berechnet, noch nicht gespeichert
  let aiBusy = false;

  const goalKm = () => f.dist === 'custom' ? Number(String(f.custom).replace(',', '.')) : Number(f.dist);
  function manualFitness() {
    if (f.none) return { source: 'manual', ref: null, weekly_km: 0, long_km: 0 };
    const rk = Number(String(f.m_km).replace(',', '.')), rs = parseTime(f.m_time);
    const ref = rk >= 1 && rk <= 50 && rs && rs / rk >= 150 && rs / rk <= 900 ? { km: rk, sec: rs, date: null, id: null } : null;
    const wk = Number(String(f.m_week).replace(',', '.')) || 0, lg = Number(String(f.m_long).replace(',', '.')) || 0;
    return { source: 'manual', ref, weekly_km: Math.max(0, Math.min(200, wk)), long_km: Math.max(0, Math.min(60, lg || (ref ? ref.km : 0))) };
  }
  function validate() {
    const gk = goalKm();
    if (!(gk >= 1 && gk <= 100)) return 'Distanz zwischen 1 und 100 km angeben.';
    if (!isValidDate(f.date)) return 'Bitte ein gültiges Datum wählen.';
    if (f.date < addDays(t, 7)) return 'Der Termin sollte mindestens eine Woche entfernt sein.';
    if (f.date > addDays(t, 730)) return 'Termin bitte innerhalb der nächsten zwei Jahre.';
    if (f.target && !parseTime(f.target)) return 'Zielzeit z. B. als 50:00 oder 1:45:00 angeben.';
    if (f.target && parseTime(f.target) / gk < 150) return 'Diese Zielzeit ist schneller als der Weltrekord – bitte prüfen.';
    if (f.wd && f.wd.length !== f.days) return `Bitte genau ${f.days} Lauftage auswählen – oder die Auswahl leeren.`;
    return null;
  }
  function compute() {
    const err = validate(); if (err) { toast(err, { type: 'err' }); return; }
    const fit = f.src === 'auto' && fitAuto ? fitAuto : manualFitness();
    draft = buildRunPlan({ distance_km: goalKm(), target_sec: f.target ? parseTime(f.target) : null, race_date: f.date, days_per_week: f.days, weekdays: f.wd }, fit, { today: t });
    mode = 'preview'; draw(); window.scrollTo({ top: 0 });
  }

  // ------------------------------------------------------------ Formular
  function formHTML() {
    const gk = goalKm(); const ts = parseTime(f.target);
    return `${pageHead(existing ? 'Laufziel ändern' : 'Laufziel', 'Ziel, Termin und dein aktueller Stand → ein Plan, der vorsichtig aufbaut', '', { r: existing ? 'laufziel' : 'training', label: existing ? 'Laufziel' : 'Training' })}
      ${existing ? '<button class="back" data-act="cancel" style="margin-top:-6px">Abbrechen</button>' : ''}
      <div class="stack">
      <section class="card"><h3>Distanz</h3>
        <div class="seg wrap" style="margin-top:10px" role="group" aria-label="Distanz">${DISTANCES.map(d => `<button data-act="dist" data-v="${d.km}" aria-pressed="${f.dist === String(d.km)}">${d.label}</button>`).join('')}<button data-act="dist" data-v="custom" aria-pressed="${f.dist === 'custom'}">Andere</button></div>
        ${f.dist === 'custom' ? `<label class="field" style="margin-top:10px"><span>Distanz in km</span><input class="input" id="rg-custom" inputmode="decimal" value="${esc(f.custom)}" placeholder="z. B. 15"></label>` : ''}</section>
      <section class="card"><h3>Zielzeit <span class="small muted">(optional)</span></h3>
        <label class="field" style="margin-top:8px"><span>Zeit, z. B. 50:00 oder 1:45:00</span><input class="input" id="rg-target" inputmode="numeric" value="${esc(f.target)}" placeholder="einfach ankommen" autocomplete="off"></label>
        <p class="tiny" id="rg-tpace" style="margin-top:6px">${ts && gk ? `entspricht ${pace(ts / gk)}` : 'Ohne Zielzeit plant STRIVON fürs Ankommen.'}</p></section>
      <section class="card"><h3>Termin</h3>
        <input class="input" type="date" id="rg-date" value="${esc(f.date)}" min="${addDays(t, 7)}" max="${addDays(t, 730)}" style="margin-top:8px" aria-label="Wettkampfdatum">
        <p class="tiny" style="margin-top:6px">${isValidDate(f.date) && f.date > t ? `in ${Math.round((parseLocalDate(f.date) - parseLocalDate(t)) / 864e5 / 7 * 10) / 10} Wochen · ${fmtDate(f.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}` : ''}</p></section>
      <section class="card"><div class="row between"><h3>Lauftage pro Woche</h3><div class="stepper"><button data-act="days" data-d="-1" aria-label="weniger">−</button><input id="rg-days" inputmode="numeric" value="${f.days}" aria-label="Lauftage pro Woche" readonly><button data-act="days" data-d="1" aria-label="mehr">+</button></div></div>
        <p class="small muted" style="margin-top:8px">Welche Tage? <span class="tiny">(optional – sonst verteilt STRIVON, langer Lauf am Wochenende)</span></p>
        <div class="chips" style="margin-top:6px">${WEEKDAYS.map((n, i) => `<button class="chip" data-act="wd" data-i="${i}" aria-pressed="${!!f.wd?.includes(i)}">${n}</button>`).join('')}</div></section>
      <section class="card"><h3>Dein aktueller Stand</h3>
        ${fitAuto ? `<div class="seg" style="margin-top:10px" role="group" aria-label="Quelle"><button data-act="src" data-v="auto" aria-pressed="${f.src === 'auto'}">Aus meinen Läufen</button><button data-act="src" data-v="manual" aria-pressed="${f.src === 'manual'}">Selbst angeben</button></div>` : '<p class="small muted" style="margin-top:6px">Noch keine Läufe aus den letzten 8 Wochen erfasst – gib deinen Stand kurz an.</p>'}
        ${f.src === 'auto' && fitAuto ? `<ul class="rg-facts small">
            ${fitAuto.ref ? `<li>Stärkster Lauf: <b>${km(fitAuto.ref.km)} in ${fmtTime(fitAuto.ref.sec)}</b> (${fmtDate(fitAuto.ref.date)})</li>` : '<li>Kein Lauf ab 3 km mit Zeit – Zielzeit lässt sich noch nicht einschätzen.</li>'}
            <li>Ø Umfang: <b>${km(fitAuto.weekly_km)}/Woche</b> · längster Lauf: <b>${km(fitAuto.long_km)}</b></li>
            <li class="tiny">Quelle: deine ${fitAuto.n} Läufe der letzten 8 Wochen. Lockere Läufe unterschätzen deine Form eher.</li></ul>`
          : `<label class="row nowrap" style="margin-top:10px;gap:8px"><input type="checkbox" id="rg-none" ${f.none ? 'checked' : ''}><span class="small">Ich laufe noch nicht regelmäßig</span></label>
            ${f.none ? '' : `<div class="grid2" style="margin-top:10px">
              <label class="field"><span>Letzter Lauf/Test (km)</span><input class="input" id="rg-mkm" inputmode="decimal" value="${esc(f.m_km)}"></label>
              <label class="field"><span>Zeit dafür</span><input class="input" id="rg-mtime" inputmode="numeric" value="${esc(f.m_time)}" placeholder="z. B. 28:30"></label>
              <label class="field"><span>km pro Woche (ca.)</span><input class="input" id="rg-mweek" inputmode="decimal" value="${esc(f.m_week)}" placeholder="z. B. 12"></label>
              <label class="field"><span>Längster Lauf zuletzt (km)</span><input class="input" id="rg-mlong" inputmode="decimal" value="${esc(f.m_long)}" placeholder="z. B. 8"></label></div>`}`}
      </section>
      <button class="btn primary block" data-act="compute">${icon('spark')}Plan berechnen</button>
      <p class="tiny">Prognosen sind Schätzungen (Riegel-Formel) – sie ersetzen keinen Leistungstest.</p></div>`;
  }

  // ------------------------------------------------------------ Bausteine
  function feasHTML(p) {
    const [cls, label] = LEVEL[p.feasibility.level] || LEVEL.realistisch;
    const sg = p.feasibility.suggest || {};
    const sugg = [
      sg.target_sec ? `Realistischere Zielzeit: <b>${fmtTime(sg.target_sec)}</b>` : '',
      sg.weeks ? `Mehr Vorlauf: Termin ab etwa <b>${fmtDate(addDays(t, sg.weeks * 7), { day: 'numeric', month: 'long', year: 'numeric' })}</b>` : '',
      sg.distance_km ? `Oder als Zwischenziel: <b>${distanceLabel(sg.distance_km)}</b>` : ''
    ].filter(Boolean);
    return `<section class="card rg-feas ${cls}"><div class="row between"><h3>Machbarkeit</h3><span class="pill ${cls}">${label}</span></div>
      ${p.feasibility.messages.map(m => `<p class="small" style="margin-top:8px">${esc(m)}</p>`).join('')}
      ${sugg.length ? `<ul class="small rg-sugg">${sugg.map(s => `<li>${s}</li>`).join('')}</ul>` : ''}
      <p class="tiny" style="margin-top:8px">Einschätzung aus Zeitraum, Grundlage und Prognose – kein Leistungstest.</p></section>`;
  }
  function predHTML(p, pr) {
    if (!p.prediction) return `<section class="card"><h3>Prognose</h3><p class="small muted" style="margin-top:6px">Ohne Lauf ab 3 km mit Zeit gibt es noch keine Prognose. Sobald du Läufe einträgst, rechnet STRIVON sie aus.</p></section>`;
    const sp = Math.round(p.prediction.spread * 100);
    const now = pr?.prediction_now;
    return `<section class="card"><div class="row between"><h3>Prognose</h3><span class="tiny">Schätzung · Riegel-Formel</span></div>
      <div class="grid2" style="margin-top:10px">
        <div class="tile metric"><b>${fmtTime(p.prediction.sec)}</b><span>bei Planstart (±${sp} %)</span></div>
        ${now && now !== p.prediction.sec ? `<div class="tile metric"><b>${fmtTime(now)}</b><span>mit deinen neuesten Läufen</span></div>` : p.goal.target_sec ? `<div class="tile metric"><b>${fmtTime(p.goal.target_sec)}</b><span>dein Ziel</span></div>` : ''}
      </div>
      <p class="tiny" style="margin-top:8px">Hochgerechnet aus ${km(p.prediction.ref.km)} in ${fmtTime(p.prediction.ref.sec)}. Je weiter Referenz- und Zieldistanz auseinander liegen, desto ungenauer.</p></section>`;
  }
  function zonesHTML(p) {
    const Z = p.zones.zones;
    return `<section class="card"><div class="row between"><h3>Tempobereiche</h3><span class="tiny">${p.zones.basis === 'riegel' ? 'geschätzt' : 'nach Gefühl'}</span></div>
      <div class="rg-zones">${['easy', 'threshold', 'interval', 'race'].map(k => `<div class="rg-zone z-${k}"><b>${esc(Z[k].name)}</b><span class="tnum">${esc(zoneTxt(Z[k]))}</span><span class="tiny">${esc(Z[k].feel)}${Z[k].lo != null && k !== 'race' ? ` · ${esc(Z[k].rpe)}` : ''}</span></div>`).join('')}</div>
      ${p.zones.basis === 'feel' ? '<p class="tiny" style="margin-top:8px">Ohne aktuelle Laufzeit gibt es keine Pace-Werte – orientiere dich an Atmung und Gefühl (RPE 1–10).</p>' : '<p class="tiny" style="margin-top:8px">Pace-Angaben sind Richtwerte. Hitze, Hügel und Tagesform verschieben sie – im Zweifel nach Gefühl laufen.</p>'}</section>`;
  }
  function sessionLi(s, prog) {
    const st = prog?.weeks.flatMap(w => w.sessions).find(x => x.id === s.id);
    const z = p => p.zones?.zones?.[s.zone];
    const zz = z(draft || getPlan());
    return `<div class="li rg-sess ${s.date === t ? 'today' : ''} ${st?.done ? 'done' : st?.missed ? 'missed' : ''}"><span class="thumb">${icon(st?.done ? 'check' : KIND_ICON[s.kind] || 'run')}</span>
      <span class="grow"><span class="ttl">${esc(s.title)}${s.km ? ` · ${km(s.km)}` : ''}</span><br><span class="sub">${fmtDate(s.date)}${s.date === t ? ' · heute' : ''} · ${esc(s.detail)}${zz && zz.lo != null && s.kind !== 'race' ? ` · ${esc(zoneTxt(zz))}` : ''}${st?.missed ? ' · verpasst – nicht nachholen' : ''}</span></span></div>`;
  }
  function weeksHTML(p, prog) {
    const cur = p.weeks.find(w => t >= w.start && t < addDays(w.start, 7));
    return `<section class="card"><h3>Alle Wochen</h3><div class="rg-weeks">${p.weeks.map(w => {
      const pw = prog?.weeks.find(x => x.n === w.n);
      return `<details class="rg-week ${w === cur ? 'cur' : ''}" ${w === cur ? 'open' : ''}><summary><span class="rg-wn">W${w.n}</span><span class="grow"><b>${esc(w.phase)}</b> <span class="tiny">ab ${fmtDate(w.start, { day: 'numeric', month: 'short' })}</span></span><span class="small tnum">${pw && pw.done_km ? `${fmtNum(pw.done_km, 1)} / ` : ''}${km(w.km)}</span></summary>
        <div class="list">${w.sessions.map(s => sessionLi(s, prog)).join('') || '<p class="small muted" style="padding:8px 0">Keine Einheiten (vor Planstart).</p>'}</div></details>`;
    }).join('')}</div></section>`;
  }
  function tipsHTML(p) {
    const ai = p.ai_tips;
    return `<section class="card"><h3>Tipps</h3><ul class="small rg-tips">${p.tips.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
      ${ai?.tips?.length ? `<div class="rg-ai"><p class="kicker">${icon('spark', 'width="12" height="12"')} PERSÖNLICHE TIPPS (KI)</p><ul class="small rg-tips">${ai.tips.map(x => `<li>${esc(x)}</li>`).join('')}</ul><p class="tiny">KI-Vorschläge vom ${fmtDate(ai.date, { day: 'numeric', month: 'short' })} – allgemeine Trainingshinweise, keine Beratung.</p></div>` : ''}
      ${mode === 'plan' ? (aiAvailable() ? `<div data-slot="ai"></div><button class="btn small ghost" data-act="aitips" style="margin-top:10px" ${aiBusy ? 'disabled' : ''}>${icon('spark')}${ai?.tips?.length ? 'Tipps aktualisieren' : 'Persönliche Tipps (KI)'}</button>` : `<div style="margin-top:10px">${aiMissingNote('Persönliche KI-Tipps')}</div>`) : ''}
      <p class="note warn" style="margin-top:12px">${icon('warn', 'width="14" height="14"')} ${esc(PAIN_NOTE)}</p></section>`;
  }
  function rulesHTML(p) { return `<details class="card"><summary class="small"><b>So ist der Plan aufgebaut</b></summary><ul class="small muted" style="margin:8px 0 0 18px">${p.rules.map(r => `<li>${esc(r)}</li>`).join('')}</ul></details>`; }
  function headHTML(p) {
    const left = Math.round((parseLocalDate(p.goal.race_date) - parseLocalDate(t)) / 864e5);
    return `<section class="card hero rg-hero"><p class="kicker">ZIEL</p><h2 style="margin-top:4px">${esc(distanceLabel(p.goal.distance_km))}${p.goal.target_sec ? ` in ${fmtTime(p.goal.target_sec)}` : ''}</h2>
      <p class="small muted" style="margin-top:4px">${fmtDate(p.goal.race_date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ${esc(daysLeftText(left))} · ${p.goal.days_per_week} Lauftage/Woche (${p.goal.weekdays.map(i => WEEKDAYS[i]).join(', ')})</p>
      ${p.goal.target_sec ? `<p class="tiny" style="margin-top:4px">Zieltempo ${pace(p.goal.target_sec / p.goal.distance_km)}</p>` : ''}
      ${p.deferred ? `<p class="small" style="margin-top:8px">${icon('info', 'width="14" height="14"')} Der Plan beginnt am ${fmtDate(p.start, { day: 'numeric', month: 'long' })}. Bis dahin: 2–3 lockere Läufe pro Woche halten.</p>` : ''}</section>`;
  }

  // ------------------------------------------------------------ Vorschau & Plan
  function previewHTML() {
    const p = draft;
    return `${pageHead('Dein Laufplan', 'Vorschau – noch nicht gespeichert', '', null)}
      <button class="back" data-act="edit">${icon('left', 'width="16" height="16"')}Angaben ändern</button>
      <div class="stack">${headHTML(p)}${feasHTML(p)}${predHTML(p, null)}${zonesHTML(p)}${weeksHTML(p, null)}${tipsHTML(p)}${rulesHTML(p)}
      <div class="row between"><button class="btn ghost" data-act="edit">Zurück</button><button class="btn primary" data-act="save">${icon('check')}Plan speichern</button></div></div>`;
  }
  function planHTML() {
    const p = getPlan();
    const prog = progressFor(p, activities(), t);
    const cw = prog.current ? p.weeks.find(w => w.n === prog.current.n) : null;
    const nx = nextSession(p, t);
    const maxKm = Math.max(1, ...p.weeks.map(w => w.km), ...prog.weeks.map(w => w.done_km));
    return `${pageHead('Laufziel', 'Dein Plan, Fortschritt und Tempobereiche', `<button class="btn small ghost" data-act="edit">${icon('edit')}Ändern</button>`, { r: 'training', label: 'Training' })}
      <div class="stack">${headHTML(p)}
      <section class="card"><div class="row between"><h3>${cw ? `Diese Woche · ${esc(cw.phase)}` : 'Als Nächstes'}</h3>${cw ? `<span class="small muted tnum">${fmtNum(prog.current.done_km, 1)} / ${km(cw.km)}</span>` : ''}</div>
        <div class="list" style="margin-top:6px">${cw ? cw.sessions.map(s => sessionLi(s, prog)).join('') : nx ? sessionLi(nx, prog) : '<p class="small muted" style="padding:8px 0">Keine Einheiten mehr geplant.</p>'}</div>
        <div class="row" style="margin-top:10px"><a class="btn small" href="#endurance-add">${icon('plus')}Lauf eintragen</a><span class="tiny grow">Erledigt = ein Lauf am selben Tag (aus „Ausdauer“).</span></div></section>
      <section class="card"><div class="row between"><h3>Fortschritt</h3><span class="small muted">${prog.adherence != null ? `${prog.done}/${prog.due} Einheiten (${prog.adherence} %)` : 'noch keine fällige Einheit'}</span></div>
        <div class="rg-bars" role="img" aria-label="Geplante und gelaufene Kilometer je Woche">${prog.weeks.map(w => `<div class="rg-bar ${w.current ? 'cur' : ''}" title="Woche ${w.n}: ${fmtNum(w.done_km, 1)} von ${fmtNum(w.planned_km, 1)} km"><i class="pl" style="height:${Math.round(w.planned_km / maxKm * 100)}%"></i><i class="dn" style="height:${Math.round(w.done_km / maxKm * 100)}%"></i><span>${w.n}</span></div>`).join('')}</div>
        <div class="legend" style="margin-top:8px"><span><i class="rg-lg pl"></i>geplant</span><span><i class="rg-lg dn"></i>gelaufen</span></div></section>
      ${predHTML(p, prog)}${feasHTML(p)}${zonesHTML(p)}${weeksHTML(p, prog)}${tipsHTML(p)}${rulesHTML(p)}
      <button class="btn ghost danger" data-act="del" style="align-self:flex-start">${icon('trash')}Laufziel löschen</button></div>`;
  }

  const draw = () => { el.innerHTML = mode === 'form' ? formHTML() : mode === 'preview' ? previewHTML() : planHTML(); };

  async function aiTips() {
    const p = getPlan(); if (!p || aiBusy) return;
    aiBusy = true;
    const btn = el.querySelector('[data-act="aitips"]'); if (btn) btn.disabled = true;
    const bar = loadingBar(el.querySelector('[data-slot="ai"]'), { label: 'Tipps werden erstellt …', expect: 12000 });
    const prog = progressFor(p, activities(), t);
    const facts = [
      `Ziel: ${distanceLabel(p.goal.distance_km)}${p.goal.target_sec ? ` in ${fmtTime(p.goal.target_sec)}` : ' (ankommen)'}, noch ${prog.days_left} Tage, ${p.goal.days_per_week} Lauftage pro Woche.`,
      p.prediction ? `Geschätzte aktuelle Zeit (Riegel): ${fmtTime(prog.prediction_now || p.prediction.sec)}.` : 'Keine aktuelle Laufzeit bekannt.',
      `Machbarkeit laut App: ${LEVEL[p.feasibility.level]?.[1] || p.feasibility.level}.`,
      prog.adherence != null ? `Bisher ${prog.done} von ${prog.due} fälligen Einheiten erledigt.` : 'Plan hat gerade erst begonnen.',
      prog.current ? `Diese Woche ${fmtNum(prog.current.done_km, 1)} von ${fmtNum(prog.current.planned_km, 1)} km.` : ''
    ].filter(Boolean).join('\n');
    const prompt = `Du bist Lauf-Coach in der Fitness-App STRIVON. Gib 3 bis 5 kurze, konkrete Trainingstipps (je max. 25 Wörter, Deutsch, Du-Form) passend zu dieser Situation:
${facts}
Regeln: Keine medizinischen Aussagen, keine Diagnosen, keine Ernährungs- oder Supplement-Dosierungen. Nicht den Plan umbauen, nur Hinweise zur Umsetzung (Tempo, Regelmäßigkeit, Erholung, Wettkampftag). Bei Rückstand ermutigen, nichts nachholen lassen.
Antworte NUR mit JSON: {"tips":[string]}`;
    try {
      const res = await askClaudeJSON(prompt, { cache: false });
      const tips = (Array.isArray(res?.tips) ? res.tips : []).map(x => String(x || '').trim().slice(0, 220)).filter(Boolean).slice(0, 5);
      if (!tips.length) throw { code: 'invalid_json' };
      await bar.done();
      aiBusy = false;
      store.setMeta(KEY, { ...getPlan(), ai_tips: { tips, date: t } });
      draw();
      toast('Tipps aktualisiert.', { type: 'ok' });
    } catch (e) { aiBusy = false; bar.fail(aiErrorText(e)); const b = el.querySelector('[data-act="aitips"]'); if (b) b.disabled = false; }
  }

  draw();
  const off = delegate(el, {
    dist: b => { f.dist = b.dataset.v; draw(); },
    days: b => { f.days = Math.max(2, Math.min(6, f.days + Number(b.dataset.d))); if (f.wd && f.wd.length !== f.days) f.wd = null; draw(); },
    wd: b => { const i = Number(b.dataset.i); const s = new Set(f.wd || []); if (s.has(i)) s.delete(i); else s.add(i); f.wd = s.size ? [...s].sort((a, c) => a - c) : null; if (f.wd && f.wd.length > 6) f.wd = f.wd.slice(0, 6); if (f.wd && f.wd.length >= 2 && f.wd.length !== f.days) f.days = f.wd.length; draw(); },
    src: b => { f.src = b.dataset.v; draw(); },
    compute: () => compute(),
    edit: () => { mode = 'form'; draw(); window.scrollTo({ top: 0 }); },
    cancel: () => { mode = 'plan'; draw(); },
    save: () => { store.setMeta(KEY, { ...draft, saved_at: new Date().toISOString(), ai_tips: null }); toast('Laufplan gespeichert. Die Einheiten erscheinen unter „Heute“ und im Kalender.', { type: 'ok' }); draft = null; mode = 'plan'; draw(); window.scrollTo({ top: 0 }); },
    del: async () => { if (await confirmDialog('Laufziel und Plan löschen? Deine erfassten Läufe bleiben erhalten.', { ok: 'Löschen', danger: true, title: 'Laufziel löschen' })) { store.setMeta(KEY, null); mode = 'form'; draw(); } },
    aitips: () => aiTips()
  });
  const map = { 'rg-custom': 'custom', 'rg-target': 'target', 'rg-date': 'date', 'rg-mkm': 'm_km', 'rg-mtime': 'm_time', 'rg-mweek': 'm_week', 'rg-mlong': 'm_long' };
  const onInput = e => {
    const k = map[e.target.id]; if (!k) return;
    f[k] = e.target.value;
    if (k === 'target' || k === 'custom') { const ts = parseTime(f.target), gk = goalKm(); const pEl = el.querySelector('#rg-tpace'); if (pEl) pEl.textContent = ts && gk ? `entspricht ${pace(ts / gk)}` : 'Ohne Zielzeit plant STRIVON fürs Ankommen.'; }
  };
  const onChange = e => {
    if (e.target.id === 'rg-date') { f.date = e.target.value; draw(); }
    if (e.target.id === 'rg-none') { f.none = e.target.checked; draw(); }
  };
  el.addEventListener('input', onInput);
  el.addEventListener('change', onChange);
  const offStore = store.on(c => { if (mode === 'plan' && ['activities', 'meta', '*'].includes(c) && !aiBusy) draw(); });
  return () => { off(); offStore(); el.removeEventListener('input', onInput); el.removeEventListener('change', onChange); };
}

