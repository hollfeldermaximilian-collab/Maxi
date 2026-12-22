// STRIVON-Coach (Kap. 34, 35, 36): beantwortet Fragen zur App aus der eingebauten Hilfe (core/coachkb.js) und baut
// Trainingspläne über kurze Fragen mit der Plan-Engine – beides ohne KI. Mit KI-Dienst liefert Claude zusätzlich
// strukturierte Vorschläge (Antworten als „Antwort per KI“ gekennzeichnet); Änderungen am Plan führt ausschließlich die
// deterministische Engine aus – mit Vorschau und Bestätigung.
import { icon, esc, openSheet, toast, confirmDialog, closeSheet, reducedMotion } from '../ui.js';
import { store } from '../store.js';
import { app, V, vname, prefs, setPrefs, plan, savePlan, profile, doneSessions, plannedFor, activities, mod, regeneratePlan, schedule, setSchedule } from '../app.js';
import { localDate, addDays, WEEKDAYS_LONG, weekdayMon0, uid } from '../core/util.js';
import { shortenDay, substitutes, estimateDay, GOALS, LEVELS, EQUIPMENT_PRESETS } from '../core/plan.js';
import { sessionSummary } from '../core/stats.js';
import { goalsOf, goalLabel, locationsOf } from '../core/ziele.js';
import { totals } from '../core/nutrition.js';
import { cap, standalone, native } from '../platform.js';
import { dictate } from '../dictation.js';
import { pageHead, delegate, aiErrorText, MUSCLE_NAMES } from './common.js';
import { go, hasRoute } from '../main.js';
import { mountFigure } from '../coachfigure.js';
import { available, matchKB, isPlanRequest, focusFromText, goalFromText, kbContext } from '../core/coachkb.js';
import { stylePrompt, COACH_STYLES, normStyle } from '../core/weekly.js';

let turns = []; // nur für diese Sitzung im Speicher (nicht gespeichert)
let wiz = null;  // laufende Plan-Fragen

const kbOpts = () => ({ has: hasRoute, web: standalone(), app: native() });
const kbEntry = id => available(kbOpts()).find(e => e.id === id);

// Plan-Fragen (Ziel aus GOALS – inkl. „Abnehmen“ –, Erfahrung, Tage, Zeit, Ort, Schwerpunkt) → Vorschlag create_plan für die Plan-Engine
const FOCUS_OPTS = [['none', 'Ausgewogen', []], ['chest', 'Brust', ['chest']], ['back', 'Rücken', ['back']], ['shoulders', 'Schultern', ['shoulders']], ['arms', 'Arme', ['biceps', 'triceps']], ['legs', 'Beine & Po', ['quads', 'hamstrings', 'glutes']], ['core', 'Bauch', ['core']]];
const WIZ = [
  { k: 'goal', q: 'Was ist dein Ziel?', opts: () => Object.entries(GOALS) },
  { k: 'level', q: 'Wie viel Erfahrung hast du mit Krafttraining?', opts: () => Object.entries(LEVELS) },
  { k: 'days', q: 'An wie vielen Tagen pro Woche willst du trainieren?', opts: () => [2, 3, 4, 5, 6].map(n => [String(n), `${n} Tage`]) },
  { k: 'minutes', q: 'Wie viel Zeit hast du pro Training?', opts: () => [30, 45, 60, 90].map(n => [String(n), `${n} min`]) },
  { k: 'location', q: 'Wo trainierst du?', opts: () => [['gym', 'Fitnessstudio'], ['home', 'Zuhause'], ['travel', 'Unterwegs / ohne Geräte'], ['profile', 'Wie in meinem Profil']] },
  { k: 'focus', q: 'Gibt es einen Schwerpunkt?', opts: () => FOCUS_OPTS.map(([k, l]) => [k, l]) }
];

function context() {
  const p = prefs(); const cd = p.coachData || {};
  const pr = profile(); const pl = plan(); const t = localDate();
  const lines = [`Heute: ${t} (${WEEKDAYS_LONG[weekdayMon0(t)]}).`];
  const used = [];
  if (pr) { lines.push(`Profil: ${goalsOf(pr).length > 1 ? `Ziele ${goalLabel(pr)} (erstes = Hauptziel)` : `Ziel ${GOALS[pr.goal] || pr.goal}`}, Erfahrung ${LEVELS[pr.experience] || pr.experience}, ${pr.days} Tage/Woche à ${pr.minutes} min, Ort ${locationsOf(pr).join(' + ') || pr.location}, Ausrüstung: ${(pr.equipment || []).join(', ') || 'Standard'}${pr.avoid?.length ? `, Einschränkungen: ${pr.avoid.join(', ')}` : ''}.`); used.push('Profil'); }
  if (pl) {
    lines.push(`Plan v${pl.version} (Tag-IDs in eckigen Klammern):`);
    for (const d of pl.days) lines.push(`- [${d.id}] ${WEEKDAYS_LONG[d.weekday]}: ${d.title}, ca. ${d.est_min} min${d.exercises.length ? ': ' + d.exercises.map(pe => `${vname(pe.variant_id)} {${pe.variant_id}}`).join('; ') : ''}`);
    const pf = plannedFor(t);
    lines.push(pf?.day ? `Heute geplant: [${pf.day.id}] ${pf.day.title}${pf.time ? ` um ${pf.time} Uhr` : ''}.` : 'Heute ist kein Training geplant.');
    const tm = schedule().times; if (Object.keys(tm).length) lines.push(`Trainingszeiten: ${Object.entries(tm).map(([w, t]) => `${WEEKDAYS_LONG[w]} ${t}`).join(', ')}.`);
    used.push('Plan');
  }
  if (cd.training !== false) {
    const ss = doneSessions().slice(0, 5);
    if (ss.length) { lines.push('Letzte Krafteinheiten:'); for (const s of ss) { const sm = sessionSummary(s, app.byId); lines.push(`- ${s.date} ${s.title}: ${sm.work_sets} Arbeitssätze, ${Math.round(sm.duration_sec / 60)} min${s.rpe ? `, RPE ${s.rpe}` : ''}`); } }
    const ac = activities().slice(0, 5);
    if (ac.length) { lines.push('Letzte Ausdauer:'); for (const a of ac) lines.push(`- ${a.date} ${a.sport} ${a.distance_m ? Math.round(a.distance_m / 100) / 10 + ' km' : ''} ${a.duration_sec ? Math.round(a.duration_sec / 60) + ' min' : ''}${a.rpe ? ` RPE ${a.rpe}` : ''}`); }
    used.push('Trainingsverlauf');
  }
  if (cd.nutrition) {
    const days = [0, 1, 2].map(i => addDays(t, -i));
    const fl = store.all('foodlog');
    const ds = days.map(d => { const tt = totals(fl.filter(e => e.date === d)); return `${d}: ${tt.kcal.value == null ? 'keine Einträge' : `${tt.kcal.partial ? '≥' : ''}${Math.round(tt.kcal.value)} kcal, Protein ${tt.protein.value == null ? '?' : Math.round(tt.protein.value)} g`}`; });
    lines.push(`Ernährung (Journal): ${ds.join('; ')}.`); used.push('Ernährung (3 Tage)');
  }
  if (cd.health) {
    const ms = store.all('metrics').filter(m => m.date >= addDays(t, -6)).sort((a, b) => a.date.localeCompare(b.date));
    if (ms.length) { lines.push(`Tageswerte (7 Tage): ${ms.map(m => `${m.date}: Schlaf ${m.sleep_min != null ? Math.round(m.sleep_min / 6) / 10 + ' h' : '?'}, Ruhepuls ${m.rhr ?? '?'}, HRV ${m.hrv ?? '?'}, Bereitschaft ${m.readiness ?? '?'}`).join('; ')}.`); used.push('Gesundheitswerte (7 Tage)'); }
  }
  const mem = p.coachMemory ? store.meta('coach', {}).memory || [] : [];
  if (mem.length) { lines.push(`Gemerkte Hinweise der Person: ${mem.map(m => m.text).join(' | ')}`); used.push('Coach-Gedächtnis'); }
  return { text: lines.join('\n'), used };
}

const RULES = `Du bist der STRIVON-Coach in der App STRIVON. Antworte auf Deutsch, knapp, freundlich, konkret.
Regeln:
- Keine Diagnosen, keine Medikamente, keine Diätpläne oder Kalorienvorgaben, keine Gewichtsziele vorschreiben (Ziel „Abnehmen“ = Trainingsplan mit Ziel fatloss und allgemeine Hinweise). Bei Brustschmerz, Atemnot, Ohnmacht, starkem/akutem Schmerz, Schwellung, Taubheit: Training abbrechen und ärztliche Hilfe empfehlen (Notfall: 112).
- Erfinde keine Daten. Nutze nur den Kontext unten; sage offen, wenn etwas fehlt.
- Fragen zur Bedienung beantwortest du nur mit dem APP-WISSEN unten; erfinde keine Funktionen, Menüs oder Preise.
- Du änderst den Plan NICHT selbst. Du kannst höchstens EINE Aktion vorschlagen; die App führt sie regelbasiert aus und zeigt eine Vorschau.
- Erlaubte Aktionen: shorten_day {day_id, minutes 10–180}, swap_exercise {day_id, variant_id (aus dem Plan, in geschweiften Klammern)}, skip_day {date YYYY-MM-DD}, move_day {date, to_date},
  create_plan {focus: [Muskel-IDs aus chest, back, shoulders, biceps, triceps, forearms, core, glutes, quads, hamstrings, calves], days: 1–7 optional, minutes: 15–180 optional, goal: ${Object.keys(GOALS).join('|')} optional (fatloss = Abnehmen), experience: ${Object.keys(LEVELS).join('|')} optional, location: gym|home|travel optional} – wenn die Person einen neuen Plan, einen Schwerpunkt oder „wie trainiere ich am besten X?“ fragt: erkläre kurz die Grundsätze (Übungsauswahl, Wiederholungen, Sätze pro Woche, Progression) und schlage create_plan mit passendem focus vor,
  set_schedule {times: {"0".."6" (0 = Montag): "HH:MM"}} – wenn die Person sagt, wann sie trainiert,
  regenerate {} (Angaben komplett neu machen), none.
- Wenn die Person etwas Dauerhaftes über sich sagt (z. B. Einschränkung, Vorliebe), darfst du memory_add mit einem kurzen Satz füllen.
Antworte NUR mit JSON:
{"reply": string (max. 120 Wörter), "intent": string, "reasoning_summary": string (1 Satz, warum), "inputs_used": [string], "proposed_action": {"type": string, ...} | null, "warnings": [string], "confidence": "niedrig"|"mittel"|"hoch", "memory_add": string|null}`;

// ------------------------------------------------------------------ Aktionen (deterministisch)
function actionPreview(a) {
  const pl = plan(); if (!pl || !a?.type || a.type === 'none') return null;
  const day = a.day_id ? pl.days.find(d => d.id === a.day_id) : null;
  if (a.type === 'shorten_day' && day) {
    const min = Math.max(10, Math.min(180, Number(a.minutes) || 30));
    const r = shortenDay(day, min, app.catalog);
    return { title: `${day.title} auf ca. ${min} min kürzen`, html: `<p class="small">Neu: ca. ${r.day.est_min} min · ${r.day.exercises.length ? r.day.exercises.map(pe => esc(vname(pe.variant_id))).join(', ') : esc(r.day.endurance?.segments.map(s => `${s.label} ${s.min} min`).join(', '))}</p>${r.tradeoffs.length ? `<ul class="tiny">${r.tradeoffs.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`,
      buttons: [['today', 'Nur heute so trainieren'], ['save', 'Dauerhaft im Plan']], run: async kind => {
        if (kind === 'today') { const m = await import('./session.js'); m.startFromDay(r.day, `Gekürzt auf ${min} min (Coach-Vorschlag)`); }
        else { const np = JSON.parse(JSON.stringify(pl)); const i = np.days.findIndex(d => d.id === day.id); np.days[i] = { ...r.day, budget_min: day.budget_min }; savePlan(np, `Coach: ${day.title} gekürzt`); toast('Plan aktualisiert.', { type: 'ok' }); }
      } };
  }
  if (a.type === 'swap_exercise' && day) {
    const pe = day.exercises.find(x => x.variant_id === a.variant_id) || day.exercises[0]; if (!pe) return null;
    const subs = substitutes(V(pe.variant_id), app.catalog, profile() || {}, { limit: 4 });
    if (!subs.length) return { title: 'Keine Alternative', html: '<p class="small">Mit deiner Ausrüstung gibt es keine passende Alternative.</p>', buttons: [] };
    return { title: `${vname(pe.variant_id)} ersetzen`, html: `<p class="small">Regelbasierte Alternativen (Muster, Zielmuskeln, Ausrüstung):</p>`, buttons: subs.map(s => [`sub:${s.id}`, vname(s.id)]), run: kind => {
      const to = kind.slice(4); const np = JSON.parse(JSON.stringify(pl)); const q = np.days.find(d => d.id === day.id).exercises.find(x => x.variant_id === pe.variant_id);
      q.variant_id = to; q.reason = `Ersatz für ${vname(pe.variant_id)} (Coach-Vorschlag, bestätigt)`; for (const d of np.days) d.est_min = Math.round(estimateDay(d, app.byId) / 60);
      savePlan(np, `Coach: ${vname(pe.variant_id)} → ${vname(to)}`); toast('Plan aktualisiert.', { type: 'ok' });
    } };
  }
  if (a.type === 'skip_day' && /^\d{4}-\d{2}-\d{2}$/.test(a.date || '')) {
    return { title: `Training am ${a.date} auslassen`, html: '<p class="small">Ohne Strafe – deine Serie nutzt bei Bedarf einen Freeze.</p>', buttons: [['ok', 'Auslassen']], run: () => { const ov = { ...store.meta('overrides', {}) }; ov[a.date] = { skip: true, reason: 'Coach-Vorschlag' }; store.setMeta('overrides', ov); toast('Ausgelassen.', { type: 'ok' }); } };
  }
  if (a.type === 'move_day' && /^\d{4}-\d{2}-\d{2}$/.test(a.date || '') && /^\d{4}-\d{2}-\d{2}$/.test(a.to_date || '')) {
    const pf = plannedFor(a.date); if (!pf?.day) return null;
    return { title: `${pf.day.title}: ${a.date} → ${a.to_date}`, html: '<p class="small">Nur diese Woche, der Wochenplan bleibt gleich.</p>', buttons: [['ok', 'Verschieben']], run: () => { const ov = { ...store.meta('overrides', {}) }; ov[a.date] = { skip: true, reason: 'verschoben' }; ov[a.to_date] = { day_id: pf.day.id, from: a.date }; store.setMeta('overrides', ov); toast('Verschoben.', { type: 'ok' }); } };
  }
  if (a.type === 'create_plan') {
    const pr = profile(); if (!pr) return { title: 'Erst Profil anlegen', html: '<p class="small">Für einen Plan brauche ich dein Profil (Erfahrung, Ausrüstung, Tage).</p>', buttons: [['ok', 'Profil anlegen']], run: () => go('onboarding') };
    const ALLOWED = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'forearms', 'core', 'glutes', 'quads', 'hamstrings', 'calves'];
    const focus = (Array.isArray(a.focus) ? a.focus : [a.focus]).filter(f => ALLOWED.includes(f)).slice(0, 3);
    const np = { ...pr, focus: focus.length ? focus : (a.balanced ? [] : (pr.focus || [])) };
    if (Number(a.days) >= 1 && Number(a.days) <= 7) np.days = Math.round(Number(a.days));
    if (Number(a.minutes) >= 15 && Number(a.minutes) <= 180) np.minutes = Math.round(Number(a.minutes));
    if (GOALS[a.goal]) np.goal = a.goal;
    if (LEVELS[a.experience]) np.experience = a.experience;
    // Ort wie im Onboarding: Studio/Zuhause → Ausrüstungs-Vorlage, unterwegs → ohne Geräte
    const LOC = { gym: 'Fitnessstudio', home: 'Zuhause', travel: 'unterwegs ohne Geräte' };
    if (LOC[a.location]) { np.location = a.location; np.equipment = a.location === 'gym' ? [...EQUIPMENT_PRESETS.gym] : a.location === 'home' ? [...EQUIPMENT_PRESETS.home] : []; }
    let gen; try { gen = regeneratePlan(np); } catch (e) { return { title: 'Plan nicht möglich', html: `<p class="small">${esc(e.message || 'Mit diesen Angaben lässt sich kein Plan erzeugen.')}</p>`, buttons: [] }; }
    const fl = focus.map(f => MUSCLE_NAMES[f] || f).join(', ');
    return { title: `Neuer Plan${fl ? ` · Schwerpunkt ${fl}` : ''}`, html: `<p class="small muted">${np.days} Tage/Woche · ca. ${np.minutes} min · ${esc(GOALS[np.goal] || '')} · ${esc(LEVELS[np.experience] || '')} · ${LOC[a.location] ? esc(LOC[a.location]) : 'deine Ausrüstung'}</p><div class="list" style="margin-top:4px">${gen.days.map(d => `<div class="li static" style="min-height:0;padding:6px 0"><span class="grow small"><b>${WEEKDAYS_LONG[d.weekday]}: ${esc(d.title)}</b> · ca. ${d.est_min} min<br><span class="muted">${d.exercises.slice(0, 6).map(pe => esc(vname(pe.variant_id))).join(', ')}${d.exercises.length > 6 ? ' …' : ''}</span></span></div>`).join('')}</div><p class="tiny">Erzeugt von der regelbasierten Plan-Engine; dein bisheriger Plan bleibt als Version erhalten.</p>`,
      buttons: [['save', 'Plan übernehmen']], run: () => { store.setMeta('profile', { ...np, updated_at: new Date().toISOString() }); savePlan(gen, `Coach: ${fl ? `Schwerpunkt ${fl}` : 'neuer Plan'}`); toast('Neuer Plan gespeichert – zu sehen unter „Heute“ und „Training“.', { type: 'ok' }); } };
  }
  if (a.type === 'set_schedule' && a.times && typeof a.times === 'object') {
    const times = {}; for (const [w, t] of Object.entries(a.times)) if (/^[0-6]$/.test(w) && /^\d{1,2}:\d{2}$/.test(t)) times[w] = t.padStart(5, '0');
    if (!Object.keys(times).length) return null;
    return { title: 'Trainingszeiten speichern', html: `<p class="small">${Object.entries(times).map(([w, t]) => `${WEEKDAYS_LONG[w]} ${esc(t)} Uhr`).join(' · ')}</p><p class="tiny">Erscheinen auf „Heute“, im Kalender und in der Kalenderdatei mit Erinnerung.</p>`, buttons: [['ok', 'Speichern']], run: () => { setSchedule({ times: { ...schedule().times, ...times } }); toast('Trainingszeiten gespeichert.', { type: 'ok' }); } };
  }
  if (a.type === 'regenerate') return { title: 'Angaben neu machen', html: '<p class="small">Öffnet das Onboarding; dein aktueller Plan bleibt als Version erhalten.</p>', buttons: [['ok', 'Öffnen']], run: () => go('onboarding') };
  return null;
}

// ------------------------------------------------------------------ Ansicht
// Chat wie in einer KI-App: leerer Zustand nur mit Strivon und dem Eingabefeld, Antworten mit Tipp-Anzeige und
// Wort-für-Wort-Einblendung (nicht bei „Weniger Bewegung“). Ohne KI antwortet die eingebaute Hilfe in ganzen Sätzen.
const YES = /^(ja|jo|jep|klar|gern|gerne|ok|okay|bitte|ja bitte|ja gerne|mach das|mach mal|los|leg los|los gehts)$/;
const WORD_MS = 26, WORD_MAX_MS = 1500;
const PH = 'Frag den STRIVON-Coach …';
const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const GO_ICON = {
  send: svg('<path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/>'),
  mic: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>'),
  rec: svg('<rect x="7" y="7" width="10" height="10" rx="2.5" fill="currentColor" stroke="none"/>'),
  stop: svg('<rect x="7" y="7" width="10" height="10" rx="2.5" fill="currentColor" stroke="none"/>')
};
const GO_LABEL = { send: 'Senden', mic: 'Diktieren', rec: 'Zuhören beenden', stop: 'Antwort abbrechen' };

/** Text als Wörter mit gestaffelter Einblendung (nur für frisch erschienene Antworten). */
function revealHTML(text) {
  const parts = String(text || '').split(/(\s+)/);
  const n = parts.filter(x => x && !/^\s+$/.test(x)).length || 1;
  const step = Math.min(WORD_MS, WORD_MAX_MS / n);
  let k = 0;
  return { n, ms: Math.round(n * step), html: parts.map(x => (!x || /^\s+$/.test(x)) ? esc(x) : `<span class="cc-w" style="animation-delay:${Math.round(k++ * step)}ms">${esc(x)}</span>`).join('') };
}

export function coach(el, param, { compact = false, ask = '' } = {}) {
  if (!mod('coach')) { el.innerHTML = `${compact ? '' : pageHead('STRIVON-Coach')}<div class="empty">${icon('chat')}<p>Der STRIVON-Coach ist ausgeschaltet.</p><a class="btn" href="#einstellungen-bereiche">In Einstellungen aktivieren</a></div>`; return; }
  let ctl = null, busy = false, typing = false, figTimer = 0, alive = true;
  const ai = () => !!cap.sample;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  // Kopf mit Strivon und Eingabefeld werden einmal gezeichnet; draw() erneuert nur den Verlauf (getippter Text bleibt stehen)
  el.innerHTML = `${compact ? '' : pageHead('STRIVON-Coach', '', `<button class="btn icon ghost" data-act="settings" aria-label="Einstellungen des STRIVON-Coach">${icon('settings')}</button>`)}
    <div class="cc-head"><div class="cc-fig"></div><div class="cc-id"><b>Strivon</b><span class="cc-sub small muted" aria-live="polite"></span></div></div>
    <div class="chatlog" id="log" aria-live="polite"></div>
    <form id="cf" class="coach-form cc-bar${compact ? ' in-sheet' : ''}">
      <label class="cc-field"><span class="cc-rec" aria-hidden="true"></span>
        <input id="ci" placeholder="${PH}" maxlength="1000" autocomplete="off" enterkeyhint="send" aria-label="Nachricht an den STRIVON-Coach"></label>
      <button type="button" class="cc-go" id="cs" data-act="go"></button></form>
    <p class="tiny cc-foot">Keine medizinische Beratung${ai() ? '' : ' · Antworten ohne KI'}${compact ? ' · <a href="#coach" data-act="nav">Vollansicht</a>' : ''}</p>`;
  const head = el.querySelector('.cc-head'), log = el.querySelector('#log');
  const fig = mountFigure(el.querySelector('.cc-fig'), { deco: true });
  // Ein runder Knopf rechts neben dem Feld wie in Messengern: leer → Mikrofon, mit Text → Senden,
  // beim Zuhören → Stopp (rot), während der Antwort → Antwort abbrechen. Das Zuhören zeigt das Feld selbst an.
  let rec = false;
  const canMic = () => !!(cap.dictation && prefs().voice);
  const input = () => el.querySelector('#ci');
  const setGo = () => {
    const b = el.querySelector('#cs'), i = input(); if (!b || !i) return;
    const has = !!i.value.trim();
    const mode = busy ? 'stop' : rec ? 'rec' : has || !canMic() ? 'send' : 'mic';
    el.querySelector('#cf').classList.toggle('is-rec', rec);
    b.disabled = mode === 'send' && !has;
    if (b.dataset.mode === mode) return;
    b.dataset.mode = mode;
    b.innerHTML = GO_ICON[mode];
    b.setAttribute('aria-label', GO_LABEL[mode]);
  };
  const submit = () => {
    if (busy) { ctl?.abort(); return; }
    if (typing) return;
    if (rec) { dictate(); return; } // Enter beim Zuhören: erst Diktat beenden, Text bleibt zum Prüfen stehen
    const i = input(); const v = i.value; if (!v.trim()) return;
    i.value = ''; setGo(); send(v);
  };
  const mic = () => dictate({ once: true, maxMs: 45000, base: input()?.value || '',
    status: t => { rec = !!t; const i = input(); if (i) i.placeholder = t || PH; setGo(); },
    onText: t => { const i = input(); if (i) i.value = t; },
    onDone: () => { rec = false; setGo(); input()?.focus(); } });
  input().addEventListener('input', setGo);
  const draw = () => {
    const anim = !reducedMotion();
    head.classList.toggle('is-empty', !turns.length);
    el.querySelector('.cc-sub').textContent = typing || busy ? 'schreibt …' : '';
    setGo();
    log.innerHTML = turns.map((m, i) => msgHTML(m, i, anim && m.fresh)).join('');
    turns.forEach(m => { m.fresh = false; }); // nur einmal einblenden
    log.lastElementChild?.scrollIntoView({ block: 'end' });
  };
  // Figur reagiert: denkt beim Warten, spricht bei der Antwort, jubelt beim übernommenen Plan
  const react = mood => {
    clearTimeout(figTimer);
    if (mood === 'spricht') { fig.set('idle'); fig.talk(true); figTimer = setTimeout(() => fig.talk(false), 1800); }
    else if (mood === 'jubelt') fig.set('jubelt', 2400);
    else fig.set(mood); // 'denkt' bleibt, bis die Antwort da ist
  };

  function linksHTML(links) {
    return links.filter(([h]) => hasRoute(h.slice(1).split(/[-/]/)[0])).map(([h, l]) => `<a class="chip" href="${esc(h)}" data-act="nav">${esc(l)}</a>`).join('');
  }

  // Antwortblase: Text (frisch: Wort für Wort), danach Knöpfe/Vorschau, die erst nach dem Text einblenden
  function bubble(text, after = '', fresh = false, cls = '') {
    const r = fresh ? revealHTML(text) : null;
    return `<div class="msg ai${cls}${r ? ' cc-fresh' : ''}"${r ? ` style="--cc-after:${r.ms}ms"` : ''}><p>${r ? r.html : esc(text)}</p>${after ? `<div class="cc-after">${after}</div>` : ''}</div>`;
  }

  function msgHTML(m, i, fresh) {
    if (m.role === 'user') return `<div class="msg me">${esc(m.content)}</div>`;
    if (m.typing) return '<div class="msg ai cc-typing" role="status" aria-label="STRIVON-Coach schreibt"><i></i><i></i><i></i></div>';
    if (m.kb) { // Antwort aus der eingebauten STRIVON-Hilfe (ohne KI)
      const e = kbEntry(m.kb); if (!e) return '';
      const extra = `${e.plan && GOALS[e.plan] ? `<button class="chip" data-act="wiz" data-goal="${esc(e.plan)}"${e.level ? ` data-level="${esc(e.level)}"` : ''}>Plan „${esc(GOALS[e.plan])}“ erstellen</button>` : ''}${e.id === 'plan_create' ? '<button class="chip" data-act="wiz">Jetzt Plan erstellen</button>' : ''}`;
      const links = linksHTML(e.links || []) + extra;
      return bubble(e.answer, links ? `<div class="cc-links">${links}</div>` : '', fresh);
    }
    if (m.more) { // Rückfrage zum selben Thema, zu dem die Hilfe nicht mehr weiß
      const e = kbEntry(m.more); const links = e ? linksHTML(e.links || []) : '';
      const txt = m.where && links ? 'Das findest du direkt hier:' : `Mehr als eben zu „${e?.title || 'diesem Thema'}“ weiß ich ohne KI-Anbindung nicht sicher – und raten will ich nicht.${links ? ' Direkt nachsehen kannst du hier:' : ''}`;
      return bubble(txt, links ? `<div class="cc-links">${links}</div>` : '', fresh);
    }
    if (m.fallback) return bubble('Dazu kann ich dir ohne KI-Anbindung nichts Verlässliches sagen – und ich erfinde nichts. Gut Bescheid weiß ich über die App, deinen Trainingsplan und Grundlagen zum Training. Wenn du magst, baue ich dir auch einen neuen Plan.', '', fresh);
    if (m.wq) { // Frage des Plan-Assistenten (Antwort-Knöpfe sind Teil der Antwort)
      const st = WIZ.find(w => w.k === m.wq); const live = wiz && wiz.at === i;
      return bubble(st.q, live ? `<div class="cc-pick" role="group" aria-label="${esc(st.q)}">${st.opts().map(([v, l]) => `<button class="chip" data-act="pick" data-v="${esc(v)}">${esc(l)}</button>`).join('')}<button class="chip" data-act="wizstop">Abbrechen</button></div>` : '', fresh);
    }
    if (m.error) return `<div class="msg ai"><p class="muted">${esc(m.error)}</p>${m.q && !m.cancelled ? `<div class="cc-links"><button class="chip" data-act="retry" data-i="${i}">Nochmal versuchen</button></div>` : ''}</div>`;
    const d = m.data || {};
    const prev = d.proposed_action ? actionPreview(d.proposed_action) : null;
    const src = m.engine ? 'Erstellt mit der STRIVON-Plan-Engine' : 'Antwort per KI';
    const after = `${(d.warnings || []).map(w => `<p class="note warn" style="margin-top:6px">${esc(w)}</p>`).join('')}${prev ? `<div class="proposal" data-i="${i}" style="margin-top:8px"><b>${esc(prev.title)}</b>${prev.html}<div class="row" style="margin-top:6px">${prev.buttons.map(([k, l]) => `<button class="btn small ${k === 'save' || k === 'ok' ? 'primary' : ''}" data-act="apply" data-k="${esc(k)}" data-i="${i}">${esc(l)}</button>`).join('')}</div>${m.applied ? '<p class="tiny">✓ übernommen</p>' : ''}</div>` : ''}${m.engine ? '' : `<details style="margin-top:6px"><summary class="tiny">Warum? · Sicherheit ${esc(d.confidence || '–')}</summary><p class="tiny">${esc(d.reasoning_summary || '')}</p><p class="tiny">Genutzt: ${esc((d.inputs_used || []).join(', ') || '–')} · Freigegeben: ${esc((m.used || []).join(', '))}</p></details>`}${d.memory_add && prefs().coachMemory && !m.memSaved ? `<div class="row" style="margin-top:6px"><span class="tiny grow">Merken: „${esc(d.memory_add)}“?</span><button class="btn small ghost" data-act="mem" data-i="${i}">Merken</button></div>` : ''}<span class="cc-src">${src}</span>`;
    return bubble(d.reply || m.content || '', after, fresh);
  }

  /** Lokale Antwort wie im Chat: kurz „schreibt …“, dann erscheint sie (bei „Weniger Bewegung“ sofort). */
  async function reply(t, ms = 600) {
    if (reducedMotion()) { turns.push({ role: 'assistant', ...t }); draw(); react('spricht'); return; }
    const m = { role: 'assistant', typing: true }; turns.push(m); typing = true; draw(); react('denkt');
    await wait(ms);
    typing = false; if (!alive) return;
    Object.assign(m, t, { typing: false, fresh: true }); draw(); react('spricht');
  }
  const replyMs = text => Math.min(1100, 380 + String(text || '').length * 3);

  // ---- Plan-Assistent: nutzt die bestehende Plan-Erstellung (actionPreview create_plan → regeneratePlan)
  function wizAsk() {
    const st = WIZ.find(w => wiz[w.k] === undefined);
    if (st) { wiz.at = turns.length; reply({ wq: st.k }, 450); return; }
    const f = FOCUS_OPTS.find(x => x[0] === wiz.focus);
    const focus = Array.isArray(wiz.focus) ? wiz.focus : (f ? f[2] : []);
    const action = { type: 'create_plan', goal: wiz.goal, experience: wiz.level, days: Number(wiz.days), minutes: Number(wiz.minutes), focus, balanced: !focus.length };
    if (wiz.location !== 'profile') action.location = wiz.location;
    const fat = wiz.goal === 'fatloss' && hasRoute('nutrition') && mod('nutrition');
    const text = `Hier ist dein Vorschlag – ${GOALS[wiz.goal] || 'dein Ziel'}, ${wiz.days} Tage pro Woche, je ca. ${wiz.minutes} Minuten. Schau ihn dir an und übernimm ihn, wenn er passt.${fat ? ' Tipp: Im Essen-Reiter kannst du unter Ziele „Fett verlieren“ wählen.' : ''}`;
    wiz = null; reply({ engine: true, data: { reply: text, proposed_action: action } }, 800);
  }
  function startWizard(pre = {}) {
    wiz = { at: -1 };
    if (pre.goal && GOALS[pre.goal]) wiz.goal = pre.goal;
    if (pre.level && LEVELS[pre.level]) wiz.level = pre.level;
    if (pre.focus?.length) wiz.focus = pre.focus;
    wizAsk();
  }

  function answerKB(id) {
    const e = kbEntry(id); if (!e) { reply({ fallback: true }); return; }
    reply({ kb: e.id }, replyMs(e.answer));
  }
  const lastAnswer = () => turns.slice(0, -1).reverse().find(t => t.role !== 'user') || null; // vor der neuen Frage
  const lastQuestion = () => turns.slice(0, -1).reverse().find(t => t.role === 'user')?.content || '';

  async function send(text) {
    if (busy || typing) return;
    text = String(text || '').trim(); if (!text) return;
    turns.push({ role: 'user', content: text });
    const low = text.toLowerCase().replace(/[.!?]+$/, '').trim();
    if (wiz) { // getippte Antwort auf die offene Plan-Frage (z. B. „4“, „4 Tage“, „Abnehmen“)?
      const st = WIZ.find(w => w.k === turns[wiz.at]?.wq);
      const o = st?.opts().find(([v, l]) => v === low || l.toLowerCase() === low || l.toLowerCase().startsWith(`${low} `) || low.startsWith(`${v} `));
      if (o) { wiz[st.k] = o[0]; wizAsk(); return; }
      wiz = null; // sonst: freie Eingabe beendet die Plan-Fragen
    }
    // „Ja“ auf ein Plan-Angebot in der letzten Antwort → Plan-Fragen
    const prevE = lastAnswer()?.kb ? kbEntry(lastAnswer().kb) : null;
    if (prevE && (prevE.plan || prevE.id === 'plan_create') && YES.test(low)) { startWizard({ goal: prevE.plan, level: prevE.level }); return; }
    // 1) Plan-Wunsch → Fragen-Assistent (Ziel/Schwerpunkt aus dem Text vorbelegt)
    if (isPlanRequest(text)) { startWizard({ goal: goalFromText(text), focus: focusFromText(text) }); return; }
    // 2) Frage zur App → Antwort aus der Hilfe (mit KI nur bei eindeutigen Treffern, Sicherheit immer)
    const opts = { ...kbOpts(), min: ai() ? 6 : 3 };
    const hit = matchKB(text, opts);
    if (hit) { answerKB(hit.entry.id); return; }
    // 3) KI-Dienst (bekommt den Verlauf und versteht Folgefragen selbst)
    if (ai()) { await askAI(text); return; }
    // 4) ohne KI: kurze Folgefrage („und wo sehe ich das?“) zusammen mit der vorigen Frage verstehen
    const prevQ = lastQuestion();
    if (prevQ && low.split(/\s+/).length <= 8) {
      const h2 = matchKB(`${prevQ} ${text}`, opts);
      if (h2) { if (h2.entry.id === lastAnswer()?.kb) reply({ more: h2.entry.id, where: /\b(wo|wohin|finde\w*|zeig\w*)\b/.test(low) }); else answerKB(h2.entry.id); return; }
    }
    // 5) ehrlich sagen, dass es dazu ohne KI keine verlässliche Antwort gibt
    reply({ fallback: true });
  }

  async function askAI(text) {
    const ctx = context();
    const m = { role: 'assistant', typing: true, q: text };
    turns.push(m);
    busy = true; draw(); react('denkt');
    ctl = new AbortController();
    const hist = turns.filter(t => !t.typing && !t.error && !t.wq && !t.fallback && !t.more).slice(-12).map(t => ({ role: t.role, content: t.role === 'user' ? t.content : (t.kb ? kbEntry(t.kb)?.answer || '…' : t.data?.reply || t.content || '…') }));
    while (hist.length && hist[0].role !== 'user') hist.shift();
    try {
      const data = await cap.sample.json([{ role: 'user', content: `${RULES}\n${stylePrompt(prefs().coachStyle)}\n\nAPP-WISSEN (eingebaute STRIVON-Hilfe):\n${kbContext(kbOpts())}\n\nKONTEXT (nur freigegebene Daten):\n${ctx.text}` }, ...hist], { cache: false, signal: ctl.signal });
      Object.assign(m, { typing: false, fresh: true, data: data && typeof data === 'object' ? data : { reply: String(data) }, content: data?.reply || '', used: ctx.used });
    } catch (e) {
      const cancelled = e?.code === 'cancelled';
      Object.assign(m, { typing: false, cancelled, error: cancelled ? 'Abgebrochen.' : aiErrorText(e) });
    }
    busy = false; ctl = null; if (!alive) return;
    draw(); react(m.error ? 'idle' : 'spricht');
  }

  draw();
  el.addEventListener('submit', e => {
    if (e.target.id !== 'cf') return; e.preventDefault(); submit();
  });
  const off = delegate(el, {
    wiz: b => { if (busy || typing) return; turns.push({ role: 'user', content: b.textContent }); startWizard({ goal: b.dataset.goal, level: b.dataset.level }); },
    pick: b => { if (!wiz || typing) return; const st = WIZ.find(w => w.k === turns[wiz.at]?.wq); if (!st) return; wiz[st.k] = b.dataset.v; turns.push({ role: 'user', content: b.textContent }); wizAsk(); },
    wizstop: () => { if (typing) return; wiz = null; turns.push({ role: 'user', content: 'Abbrechen' }); reply({ engine: true, data: { reply: 'Alles klar, kein neuer Plan. Sag einfach Bescheid, wenn du es dir anders überlegst.' } }, 450); },
    retry: b => { const i = Number(b.dataset.i), m = turns[i]; if (busy || typing || !m?.q) return; turns.splice(i, 1); askAI(m.q); },
    nav: () => { if (compact) closeSheet(); },
    apply: async b => {
      const m = turns[Number(b.dataset.i)]; const prev = actionPreview(m.data.proposed_action); if (!prev) return;
      if (!compact && !await confirmDialog(`${prev.title} – übernehmen?`, { ok: 'Übernehmen' })) return;
      await prev.run(b.dataset.k); m.applied = true; draw(); react('jubelt');
    },
    mem: b => { const m = turns[Number(b.dataset.i)]; const c = store.meta('coach', {}); const memory = [...(c.memory || []), { id: uid('mem'), text: String(m.data.memory_add).slice(0, 200), at: new Date().toISOString() }].slice(-30); store.setMeta('coach', { ...c, memory }); m.memSaved = true; toast('Gemerkt. Verwalten unter Coach-Einstellungen.'); draw(); },
    settings: () => coachSettings(draw),
    // runder Knopf: Mikrofon (Diktat hängt an den getippten Text an, endet nach dem Satz bzw. kurzer Pause),
    // Diktat beenden, Senden oder Antwort abbrechen
    go: b => { const m = b.dataset.mode; if (m === 'mic' || m === 'rec') mic(); else submit(); }
  });
  if (ask) send(ask);
  return () => { alive = false; off(); ctl?.abort(); clearTimeout(figTimer); fig.destroy(); };
}

/** Einstellungen des STRIVON-Coach: Figur & Platz, Stil, KI-Freigaben, Gedächtnis, Verlauf. */
export function coachSettings(redraw = () => {}) {
  const p = prefs(); const mem = store.meta('coach', {}).memory || [];
  const cd = p.coachData || {};
  const posv = p.coachPos === 'bl' || p.coachPos === 'tr' ? p.coachPos : 'auto';
  const sh = openSheet(`<div class="stack">
    <label class="switch"><span>STRIVON-Coach anzeigen<br><span class="tiny">Die Figur gibt dir auf den Seiten kurze Tipps; antippen öffnet den Chat.</span></span><input type="checkbox" id="cb-on" ${p.coachBuddy !== false ? 'checked' : ''}></label>
    <div class="stack" style="gap:6px"><span>Position</span><div class="seg" role="group" aria-label="Position der Figur">${[['auto', 'Wechselnd'], ['bl', 'Unten links'], ['tr', 'Oben rechts']].map(([k, l]) => `<button type="button" data-pos="${k}" aria-pressed="${posv === k}">${l}</button>`).join('')}</div><span class="tiny">Wechselnd: Ich tauche auf jeder Seite woanders auf. Unten links / Oben rechts: fester Platz.</span></div>
    <button class="btn" data-style>${icon('settings')} Stil: ${esc(COACH_STYLES[normStyle(p.coachStyle)].name)}</button>
    ${cap.sample ? `<div class="stack" style="gap:6px"><span>Das darf die KI sehen</span>${[['training', 'Training', 'Plan und letzte Einheiten'], ['nutrition', 'Ernährung', 'Kalorien und Protein der letzten 3 Tage'], ['health', 'Gesundheit', 'Schlaf, Ruhepuls, HRV der letzten 7 Tage']].map(([k, l, t]) => `<label class="switch"><span>${l}<br><span class="tiny">${t}</span></span><input type="checkbox" data-consent="${k}" ${(k === 'training' ? cd.training !== false : !!cd[k]) ? 'checked' : ''}></label>`).join('')}</div>` : ''}
    <label class="switch"><span>Coach-Gedächtnis<br><span class="tiny">Kurze Hinweise, die du bestätigst, fließen in künftige KI-Antworten ein.</span></span><input type="checkbox" id="cm" ${p.coachMemory ? 'checked' : ''}></label>
    <div class="list">${mem.map(m => `<div class="li static"><span class="grow small">${esc(m.text)}</span><button class="btn icon small ghost" data-del="${esc(m.id)}" aria-label="Vergessen">${icon('trash')}</button></div>`).join('') || '<p class="small muted">Nichts gemerkt.</p>'}</div>
    ${mem.length ? '<button class="btn ghost" data-all style="color:var(--err)">Alles vergessen</button>' : ''}
    <button class="btn ghost" data-clear>Chatverlauf dieser Sitzung leeren</button>
    <p class="tiny">Fragen zur App und Trainingspläne laufen ohne KI direkt auf deinem Gerät. An Claude gesendet werden nur die freigegebenen Bereiche und nur bei einer freien Frage, wenn ein KI-Dienst verfügbar ist.</p></div>`, { title: 'STRIVON-Coach · Einstellungen' });
  sh.el.querySelector('#cm').onchange = e => setPrefs({ coachMemory: e.target.checked });
  sh.el.querySelector('#cb-on').onchange = e => setPrefs({ coachBuddy: e.target.checked });
  sh.el.querySelectorAll('[data-consent]').forEach(c => { c.onchange = () => setPrefs({ coachData: { training: true, ...(prefs().coachData || {}), [c.dataset.consent]: c.checked } }); });
  sh.el.onclick = e => {
    const d = e.target.closest('[data-del]'); const c = store.meta('coach', {});
    if (d) { store.setMeta('coach', { ...c, memory: (c.memory || []).filter(m => m.id !== d.dataset.del) }); d.closest('.li').remove(); }
    const ps = e.target.closest('[data-pos]');
    if (ps) { setPrefs({ coachPos: ps.dataset.pos }); sh.el.querySelectorAll('[data-pos]').forEach(b => b.setAttribute('aria-pressed', String(b === ps))); }
    if (e.target.closest('[data-style]')) { sh.close(); import('./coachx.js').then(m => m.styleSheet(redraw)); }
    if (e.target.closest('[data-all]')) { store.setMeta('coach', { ...c, memory: [] }); sh.close(); toast('Gedächtnis geleert.'); }
    if (e.target.closest('[data-clear]')) { turns = []; wiz = null; sh.close(); redraw(); }
  };
}
