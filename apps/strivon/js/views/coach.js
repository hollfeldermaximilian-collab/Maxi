// STRIVON-Coach (Kap. 34, 35, 36): beantwortet Fragen zur App aus der eingebauten Hilfe (core/coachkb.js) und baut
// Trainingspläne über kurze Fragen mit der Plan-Engine – beides ohne KI. Mit KI-Dienst liefert Claude zusätzlich
// strukturierte Vorschläge (Antworten als „Antwort per KI“ gekennzeichnet); Änderungen am Plan führt ausschließlich die
// deterministische Engine aus – mit Vorschau und Bestätigung.
import { icon, esc, openSheet, toast, confirmDialog, closeSheet } from '../ui.js';
import { store } from '../store.js';
import { app, V, vname, prefs, setPrefs, plan, savePlan, profile, doneSessions, plannedFor, activities, mod, regeneratePlan, schedule, setSchedule } from '../app.js';
import { localDate, addDays, WEEKDAYS_LONG, weekdayMon0, uid } from '../core/util.js';
import { shortenDay, substitutes, estimateDay, GOALS, LEVELS, EQUIPMENT_PRESETS } from '../core/plan.js';
import { sessionSummary } from '../core/stats.js';
import { totals } from '../core/nutrition.js';
import { cap, standalone, native } from '../platform.js';
import { dictate } from '../dictation.js';
import { pageHead, delegate, aiErrorText, MUSCLE_NAMES } from './common.js';
import { go, hasRoute } from '../main.js';
import { mountFigure, NAME } from '../coachfigure.js';
import { KB, available, matchKB, isPlanRequest, focusFromText, goalFromText, kbContext } from '../core/coachkb.js';
import { loadingBar } from '../loader.js';
import { stylePrompt, COACH_STYLES, normStyle } from '../core/weekly.js';

const COACH_VERSION = 'coach-2.0';
// Schnellfragen, die immer gehen (ohne KI): [Text, Aktion] – kb: Antwort aus der Hilfe, wiz: Plan-Fragen
const QUICK_BASE = [['Wie funktioniert die App?', 'kb:overview'], ['Erstelle mir einen Trainingsplan', 'wiz'], ['Wie trage ich Essen ein?', 'kb:food_log'], ['Was bringt mir Premium?', 'kb:premium', 'premium'], ['Einführung nochmal', 'kb:tour']];
// Zusätzlich mit KI-Dienst: freie Trainingsfragen
const QUICK_AI = ['Wie trainiere ich am effektivsten Brust?', 'Ich habe heute nur 20 Minuten.', 'Ein Gerät ist besetzt – Alternative für die erste Übung?', 'Wann soll ich das Gewicht steigern?', 'Ich bin heute sehr müde. Was tun?', 'Verschiebe mein Training von heute auf morgen.', 'Ich trainiere Mo, Mi, Fr um 18 Uhr.'];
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
  if (pr) { lines.push(`Profil: Ziel ${GOALS[pr.goal] || pr.goal}, Erfahrung ${LEVELS[pr.experience] || pr.experience}, ${pr.days} Tage/Woche à ${pr.minutes} min, Ort ${pr.location}, Ausrüstung: ${(pr.equipment || []).join(', ') || 'Standard'}${pr.avoid?.length ? `, Einschränkungen: ${pr.avoid.join(', ')}` : ''}.`); used.push('Profil'); }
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
export function coach(el, param, { compact = false, ask = '' } = {}) {
  if (!mod('coach')) { el.innerHTML = `${compact ? '' : pageHead('STRIVON-Coach')}<div class="empty">${icon('chat')}<p>Der STRIVON-Coach ist ausgeschaltet.</p><a class="btn" href="#einstellungen">In Einstellungen aktivieren</a></div>`; return; }
  let ctl = null, busy = false, figTimer = 0;
  const ai = () => !!cap.sample;
  const quick = () => [...QUICK_BASE.filter(q => !q[2] || hasRoute(q[2])).map(([t, a]) => [t, a]), ...(ai() ? QUICK_AI.map(t => [t, 'ai']) : [])];
  // Kopf mit Strivon bleibt stehen (Figur wird einmal eingehängt); draw() zeichnet nur den Bereich darunter neu
  el.innerHTML = `${compact ? '' : pageHead('STRIVON-Coach', 'Fragen zur App, Trainingsplan erstellen und anpassen – mit Vorschau', `<button class="btn icon ghost" data-act="settings" aria-label="Einstellungen des STRIVON-Coach">${icon('settings')}</button>`)}
    <div class="cc-head"><div class="cc-fig"></div><div><b>${NAME}</b><span class="small muted">${ai() ? 'Fragen zur App und zum Training · Trainingsplan · Antworten zum Training per KI' : 'Fragen zur App · Trainingsplan erstellen'}</span></div></div>
    <div class="cc-main"></div>`;
  const main = el.querySelector('.cc-main');
  const fig = mountFigure(el.querySelector('.cc-fig'), { deco: true });
  if (!turns.length) fig.set('hallo', 2200);
  const draw = () => {
    const p = prefs(); const cd = p.coachData || {};
    const mem = store.meta('coach', {}).memory || [];
    main.innerHTML = `${!ai() ? `<p class="note" style="margin-bottom:12px">Fragen zur App beantworte ich aus der eingebauten STRIVON-Hilfe, Trainingspläne baue ich mit der Plan-Engine – das geht immer. Freie Trainingsfragen brauchen einen KI-Dienst: ${standalone() ? 'der ist auf dieser Webseite noch nicht eingerichtet' : 'der nutzt Claude und ist nur verfügbar, wenn STRIVON angemeldet in Claude geöffnet ist'}. Regelbasierte Anpassungen findest du direkt im Plan (Weniger Zeit, Übung ersetzen, Verschieben).</p>` : ''}
      ${ai() ? `<div class="row" style="margin-bottom:10px;gap:6px"><span class="small muted">KI sieht:</span>${[['training', 'Training'], ['nutrition', 'Ernährung'], ['health', 'Gesundheit']].map(([k, l]) => `<button class="chip" data-act="consent" data-k="${k}" aria-pressed="${k === 'training' ? cd.training !== false : !!cd[k]}">${l}</button>`).join('')}${mem.length && p.coachMemory ? `<span class="pill">${mem.length} gemerkt</span>` : ''}</div>` : ''}
      ${compact ? '' : `<div class="row cx-coach-extras" style="margin-bottom:10px;gap:6px"><button class="chip" data-act="cstyle" aria-label="Coach-Stil ändern">${icon('settings', 'width="15" height="15"')}Stil: ${COACH_STYLES[normStyle(p.coachStyle)].name}</button><a class="chip" href="#technik">${icon('camera', 'width="15" height="15"')}Technik-Check</a><a class="chip" href="#wochenfazit">${icon('calendar', 'width="15" height="15"')}Wochenfazit</a></div>`}
      <div class="chatlog" id="log" aria-live="polite">${turns.length ? turns.map(msgHTML).join('') : `<div class="msg ai"><p>Hi, ich bin Strivon, dein STRIVON-Coach! Frag mich, wie die App funktioniert, oder lass dir einen Trainingsplan bauen.${ai() ? ` Bei Trainingsfragen kenne ich deinen Plan${cd.training !== false ? ' und deine letzten Einheiten' : ''}. Änderungen schlage ich nur vor – du bestätigst sie.` : ''}</p></div>`}</div>
      <div class="chips" style="margin:12px 0" id="quick">${quick().map(([t, a]) => `<button class="chip" data-act="q" data-q="${esc(a)}">${esc(t)}</button>`).join('')}</div>
      <form id="cf" class="row nowrap coach-form${compact ? ' in-sheet' : ''}">
        ${cap.dictation && p.voice ? `<button type="button" class="btn icon" data-act="mic" aria-label="Diktieren">${icon('mic')}</button>` : ''}
        <input class="input grow" id="ci" placeholder="${ai() ? 'Frag deinen Coach …' : 'Frag mich zur App oder zum Trainingsplan …'}" maxlength="1000" autocomplete="off" aria-label="Nachricht an den STRIVON-Coach">
        <button class="btn primary" id="cs">${busy ? 'Stopp' : 'Senden'}</button></form>
      <p class="tiny" style="margin-top:6px">Keine medizinische Beratung. Verlauf wird nicht gespeichert (nur diese Sitzung). ${COACH_VERSION}${compact ? ' · <a href="#coach" data-act="nav">Vollansicht &amp; Einstellungen</a>' : ''}</p>`;
    // Ladebalken laufender/fehlgeschlagener Antworten in die neu gezeichneten Blasen hängen (Zustand bleibt)
    turns.forEach((m, i) => { if (m.bar) m.bar.mount(el.querySelector(`[data-ldb-slot="${i}"]`)); });
    el.querySelector('#log').lastElementChild?.scrollIntoView({ block: 'end' });
  };
  // Figur reagiert: denkt beim Warten, spricht bei der Antwort, jubelt beim übernommenen Plan
  const react = mood => {
    clearTimeout(figTimer);
    if (mood === 'spricht') { fig.set('idle'); fig.talk(true); figTimer = setTimeout(() => fig.talk(false), 1800); }
    else if (mood === 'jubelt') fig.set('jubelt', 2400);
    else fig.set(mood); // 'denkt' bleibt, bis die Antwort da ist
  };

  function linksHTML(links) {
    return links.filter(([h]) => hasRoute(h.slice(1).split('/')[0])).map(([h, l]) => `<a class="chip" href="${esc(h)}" data-act="nav">${esc(l)}</a>`).join('');
  }

  function msgHTML(m, i) {
    if (m.role === 'user') return `<div class="msg me">${esc(m.content)}</div>`;
    if (m.kb) { // Antwort aus der STRIVON-Hilfe (ohne KI)
      const e = kbEntry(m.kb); if (!e) return '';
      const extra = `${e.tour ? '<button class="chip" data-act="tour">Einführung starten</button>' : ''}${e.plan && GOALS[e.plan] ? `<button class="chip" data-act="wiz" data-goal="${esc(e.plan)}"${e.level ? ` data-level="${esc(e.level)}"` : ''}>Plan „${esc(GOALS[e.plan])}“ erstellen</button>` : ''}${e.id === 'plan_create' ? '<button class="chip" data-act="wiz">Jetzt Plan erstellen</button>' : ''}`;
      return `<div class="msg ai"><p>${esc(e.answer)}</p>${(e.links?.length || extra) ? `<div class="cc-links">${linksHTML(e.links || [])}${extra}</div>` : ''}<span class="cc-src">Aus der STRIVON-Hilfe</span></div>`;
    }
    if (m.fallback) {
      const topics = ['overview', 'food_log', 'plan_adjust', 'start_training', 'history'].map(kbEntry).filter(Boolean);
      return `<div class="msg ai"><p>Dazu habe ich ohne KI-Dienst keine Antwort – ich erfinde nichts. Hierzu kann ich dir helfen:</p><div class="cc-links"><button class="chip" data-act="wiz">Trainingsplan erstellen</button>${topics.map(e => `<button class="chip" data-act="kb" data-id="${esc(e.id)}">${esc(e.title)}</button>`).join('')}</div><span class="cc-src">Aus der STRIVON-Hilfe</span></div>`;
    }
    if (m.wq) { // Frage des Plan-Assistenten
      const st = WIZ.find(w => w.k === m.wq); const live = wiz && wiz.at === i;
      return `<div class="msg ai"><p>${esc(st.q)}</p>${live ? `<div class="cc-pick" role="group" aria-label="${esc(st.q)}">${st.opts().map(([v, l]) => `<button class="chip" data-act="pick" data-v="${esc(v)}">${esc(l)}</button>`).join('')}<button class="chip" data-act="wizstop">Abbrechen</button></div>` : ''}</div>`;
    }
    if (m.pending || (m.error && m.bar)) return `<div class="msg ai msg-load" data-ldb-slot="${i}"></div>`;
    if (m.error) return `<div class="msg ai"><span class="muted">${esc(m.error)}</span></div>`;
    const d = m.data || {};
    const prev = d.proposed_action ? actionPreview(d.proposed_action) : null;
    const src = m.engine ? 'Erstellt mit der STRIVON-Plan-Engine' : 'Antwort per KI';
    return `<div class="msg ai"><p>${esc(d.reply || m.content)}</p>${(d.warnings || []).map(w => `<p class="note warn" style="margin-top:6px">${esc(w)}</p>`).join('')}${prev ? `<div class="proposal" data-i="${i}" style="margin-top:8px"><b>${esc(prev.title)}</b>${prev.html}<div class="row" style="margin-top:6px">${prev.buttons.map(([k, l]) => `<button class="btn small ${k === 'save' || k === 'ok' ? 'primary' : ''}" data-act="apply" data-k="${esc(k)}" data-i="${i}">${esc(l)}</button>`).join('')}</div>${m.applied ? '<p class="tiny">✓ übernommen</p>' : ''}</div>` : ''}${m.engine ? '' : `<details style="margin-top:6px"><summary class="tiny">Warum? · Sicherheit ${esc(d.confidence || '–')}</summary><p class="tiny">${esc(d.reasoning_summary || '')}</p><p class="tiny">Genutzt: ${esc((d.inputs_used || []).join(', ') || '–')} · Freigegeben: ${esc((m.used || []).join(', '))}</p></details>`}${d.memory_add && prefs().coachMemory && !m.memSaved ? `<div class="row" style="margin-top:6px"><span class="tiny grow">Merken: „${esc(d.memory_add)}“?</span><button class="btn small ghost" data-act="mem" data-i="${i}">Merken</button></div>` : ''}<span class="cc-src">${src}</span></div>`;
  }

  // ---- Plan-Assistent: nutzt die bestehende Plan-Erstellung (actionPreview create_plan → regeneratePlan)
  function wizAsk() {
    const st = WIZ.find(w => wiz[w.k] === undefined);
    if (st) { turns.push({ role: 'assistant', wq: st.k }); wiz.at = turns.length - 1; draw(); react('spricht'); return; }
    const f = FOCUS_OPTS.find(x => x[0] === wiz.focus);
    const focus = Array.isArray(wiz.focus) ? wiz.focus : (f ? f[2] : []);
    const action = { type: 'create_plan', goal: wiz.goal, experience: wiz.level, days: Number(wiz.days), minutes: Number(wiz.minutes), focus, balanced: !focus.length };
    if (wiz.location !== 'profile') action.location = wiz.location;
    const fat = wiz.goal === 'fatloss' && hasRoute('nutrition') && mod('nutrition');
    turns.push({ role: 'assistant', engine: true, data: { reply: `Hier ist dein Vorschlag – ${GOALS[wiz.goal] || 'dein Ziel'}, ${wiz.days} Tage pro Woche, je ca. ${wiz.minutes} Minuten. Schau ihn dir an und übernimm ihn, wenn er passt.${fat ? ' Tipp: Im Essen-Reiter kannst du unter Ziele „Fett verlieren“ wählen.' : ''}`, proposed_action: action } });
    wiz = null; draw(); react('spricht');
  }
  function startWizard(pre = {}) {
    wiz = { at: -1 };
    if (pre.goal && GOALS[pre.goal]) wiz.goal = pre.goal;
    if (pre.level && LEVELS[pre.level]) wiz.level = pre.level;
    if (pre.focus?.length) wiz.focus = pre.focus;
    wizAsk();
  }

  function answerKB(id) {
    const e = kbEntry(id); if (!e) { turns.push({ role: 'assistant', fallback: true }); draw(); return; }
    turns.push({ role: 'assistant', kb: e.id }); draw(); react('spricht');
    if (e.action === 'tour') setTimeout(startTourNow, 700);
  }
  function startTourNow() { import('../coachtour.js').then(m => m.startTour({ force: true })); }

  async function send(text, how = '') {
    if (busy) return;
    text = String(text || '').trim(); if (!text) return;
    turns.push({ role: 'user', content: text });
    if (wiz) { // getippte Antwort auf die offene Plan-Frage (z. B. „4“, „4 Tage“, „Abnehmen“)?
      const st = WIZ.find(w => w.k === turns[wiz.at]?.wq), t = text.toLowerCase().replace(/[.!]+$/, '');
      const o = st?.opts().find(([v, l]) => v === t || l.toLowerCase() === t || l.toLowerCase().startsWith(`${t} `) || t.startsWith(`${v} `));
      if (o) { wiz[st.k] = o[0]; wizAsk(); return; }
      wiz = null; // sonst: freie Eingabe beendet die Plan-Fragen
    }
    if (how === 'wiz') { startWizard({}); return; }
    if (how.startsWith('kb:')) { answerKB(how.slice(3)); return; }
    // 1) Plan-Wunsch → Fragen-Assistent (Ziel/Schwerpunkt aus dem Text vorbelegt)
    if (how !== 'ai' && isPlanRequest(text)) { startWizard({ goal: goalFromText(text), focus: focusFromText(text) }); return; }
    // 2) Frage zur App → Antwort aus der Hilfe (mit KI nur bei eindeutigen Treffern, Sicherheit immer)
    const hit = how === 'ai' ? null : matchKB(text, { ...kbOpts(), min: ai() ? 6 : 3 });
    if (hit) { answerKB(hit.entry.id); return; }
    // 3) KI-Dienst
    if (ai()) { await askAI(text); return; }
    // 4) ohne KI: ehrlich sagen, was geht
    turns.push({ role: 'assistant', fallback: true }); draw(); clearTimeout(figTimer); fig.set('denkt', 1800);
  }

  async function askAI(text) {
    const ctx = context();
    // Antwortzeit ist nicht messbar: Balken kriecht Richtung 90 % und wird erst grün, wenn die Antwort da ist
    const pending = { role: 'assistant', pending: true, bar: loadingBar(null, { label: 'STRIVON-Coach antwortet …', expect: 9000, className: 'ldb-inmsg' }) };
    turns.push(pending);
    busy = true; draw(); react('denkt');
    ctl = new AbortController();
    const hist = turns.filter(t => !t.pending && !t.error && !t.wq && !t.fallback).slice(-12).map(t => ({ role: t.role, content: t.role === 'user' ? t.content : (t.kb ? kbEntry(t.kb)?.answer || '…' : t.data?.reply || t.content || '…') }));
    while (hist.length && hist[0].role !== 'user') hist.shift();
    try {
      const data = await cap.sample.json([{ role: 'user', content: `${RULES}\n${stylePrompt(prefs().coachStyle)}\n\nAPP-WISSEN (eingebaute STRIVON-Hilfe):\n${kbContext(kbOpts())}\n\nKONTEXT (nur freigegebene Daten):\n${ctx.text}` }, ...hist], { cache: false, signal: ctl.signal });
      await pending.bar.done();
      Object.assign(pending, { pending: false, bar: null, data: data && typeof data === 'object' ? data : { reply: String(data) }, content: data?.reply || '', used: ctx.used });
    } catch (e) {
      const error = e?.code === 'cancelled' ? 'Abgebrochen.' : aiErrorText(e);
      pending.bar.fail(error); // Balken bleibt stehen und nennt den Grund
      Object.assign(pending, { pending: false, error });
    }
    busy = false; ctl = null; draw(); react(pending.error ? 'idle' : 'spricht');
  }

  draw();
  el.addEventListener('submit', e => { if (e.target.id !== 'cf') return; e.preventDefault(); if (busy) { ctl?.abort(); return; } const i = el.querySelector('#ci'); const v = i.value; i.value = ''; send(v); });
  const off = delegate(el, {
    q: b => send(b.textContent, b.dataset.q || ''),
    kb: b => { turns.push({ role: 'user', content: b.textContent }); answerKB(b.dataset.id); },
    wiz: b => { turns.push({ role: 'user', content: b.textContent }); startWizard({ goal: b.dataset.goal, level: b.dataset.level }); },
    pick: b => { if (!wiz) return; const st = WIZ.find(w => w.k === turns[wiz.at]?.wq); if (!st) return; wiz[st.k] = b.dataset.v; turns.push({ role: 'user', content: b.textContent }); wizAsk(); },
    wizstop: () => { wiz = null; turns.push({ role: 'user', content: 'Abbrechen' }); turns.push({ role: 'assistant', engine: true, data: { reply: 'Alles klar, kein neuer Plan. Frag mich einfach, wenn du es dir anders überlegst.' } }); draw(); },
    tour: () => startTourNow(),
    nav: () => { if (compact) closeSheet(); },
    consent: b => { const k = b.dataset.k; const cd = { training: true, ...(prefs().coachData || {}) }; cd[k] = !(k === 'training' ? cd.training !== false : cd[k]); setPrefs({ coachData: cd }); draw(); },
    apply: async b => {
      const m = turns[Number(b.dataset.i)]; const prev = actionPreview(m.data.proposed_action); if (!prev) return;
      if (!compact && !await confirmDialog(`${prev.title} – übernehmen?`, { ok: 'Übernehmen' })) return;
      await prev.run(b.dataset.k); m.applied = true; draw(); react('jubelt');
    },
    mem: b => { const m = turns[Number(b.dataset.i)]; const c = store.meta('coach', {}); const memory = [...(c.memory || []), { id: uid('mem'), text: String(m.data.memory_add).slice(0, 200), at: new Date().toISOString() }].slice(-30); store.setMeta('coach', { ...c, memory }); m.memSaved = true; toast('Gemerkt. Verwalten unter Coach-Einstellungen.'); draw(); },
    settings: () => coachSettings(draw),
    cstyle: () => import('./coachx.js').then(m => m.styleSheet(draw)),
    // Diktat (dictation.js): hängt an den getippten Text an, endet nach dem Satz bzw. kurzer Pause
    mic: () => dictate({ once: true, maxMs: 45000, base: el.querySelector('#ci')?.value || '', button: () => el.querySelector('[data-act=mic]'),
      onText: t => { const i = el.querySelector('#ci'); if (i) i.value = t; },
      onDone: () => el.querySelector('#ci')?.focus() })
  });
  if (ask) send(ask);
  return () => { off(); ctl?.abort(); clearTimeout(figTimer); fig.destroy(); };
}

/** Einstellungen des STRIVON-Coach: Figur & Platz, Einführung, Gedächtnis, Verlauf. */
export function coachSettings(redraw = () => {}) {
  const p = prefs(); const mem = store.meta('coach', {}).memory || [];
  const posv = p.coachPos === 'bl' || p.coachPos === 'tr' ? p.coachPos : 'auto';
  const sh = openSheet(`<div class="stack">
    <label class="switch"><span>STRIVON-Coach anzeigen<br><span class="tiny">Die Figur gibt dir auf den Seiten kurze Tipps; antippen öffnet den Chat.</span></span><input type="checkbox" id="cb-on" ${p.coachBuddy !== false ? 'checked' : ''}></label>
    <div class="stack" style="gap:6px"><span>Position</span><div class="seg" role="group" aria-label="Position der Figur">${[['auto', 'Wechselnd'], ['bl', 'Unten links'], ['tr', 'Oben rechts']].map(([k, l]) => `<button type="button" data-pos="${k}" aria-pressed="${posv === k}">${l}</button>`).join('')}</div><span class="tiny">Wechselnd: Ich tauche auf jeder Seite woanders auf. Unten links / Oben rechts: fester Platz.</span></div>
    <button class="btn" data-tour>${icon('play')} Einführung nochmal ansehen</button>
    <label class="switch"><span>Coach-Gedächtnis<br><span class="tiny">Kurze Hinweise, die du bestätigst, fließen in künftige KI-Antworten ein.</span></span><input type="checkbox" id="cm" ${p.coachMemory ? 'checked' : ''}></label>
    <div class="list">${mem.map(m => `<div class="li static"><span class="grow small">${esc(m.text)}</span><button class="btn icon small ghost" data-del="${esc(m.id)}" aria-label="Vergessen">${icon('trash')}</button></div>`).join('') || '<p class="small muted">Nichts gemerkt.</p>'}</div>
    ${mem.length ? '<button class="btn ghost" data-all style="color:var(--err)">Alles vergessen</button>' : ''}
    <button class="btn ghost" data-clear>Chatverlauf dieser Sitzung leeren</button>
    <p class="tiny">Fragen zur App und Trainingspläne laufen ohne KI direkt auf deinem Gerät. An Claude gesendet werden nur die freigegebenen Bereiche und nur bei einer freien Frage, wenn ein KI-Dienst verfügbar ist.</p>
    <div class="card tight"><b>WhatsApp-Coach</b> <span class="pill">kommt mit der Server-Version</span><p class="small muted" style="margin-top:4px">Geplant: täglich um 12:00 eine kurze Nachricht (Uhrzeit änderbar, abschaltbar), Fragen per WhatsApp und Pläne, die direkt in der App landen. Dafür braucht STRIVON einen eigenen Server mit WhatsApp-Business-Anbindung – ${standalone() ? 'das ist noch nicht eingerichtet' : 'in dieser Claude-Version ist das noch nicht möglich'}.</p></div></div>`, { title: 'STRIVON-Coach · Einstellungen' });
  sh.el.querySelector('#cm').onchange = e => setPrefs({ coachMemory: e.target.checked });
  sh.el.querySelector('#cb-on').onchange = e => setPrefs({ coachBuddy: e.target.checked });
  sh.el.onclick = e => {
    const d = e.target.closest('[data-del]'); const c = store.meta('coach', {});
    if (d) { store.setMeta('coach', { ...c, memory: (c.memory || []).filter(m => m.id !== d.dataset.del) }); d.closest('.li').remove(); }
    const ps = e.target.closest('[data-pos]');
    if (ps) { setPrefs({ coachPos: ps.dataset.pos }); sh.el.querySelectorAll('[data-pos]').forEach(b => b.setAttribute('aria-pressed', String(b === ps))); }
    if (e.target.closest('[data-tour]')) { sh.close(); import('../coachtour.js').then(m => m.startTour({ force: true })); }
    if (e.target.closest('[data-all]')) { store.setMeta('coach', { ...c, memory: [] }); sh.close(); toast('Gedächtnis geleert.'); }
    if (e.target.closest('[data-clear]')) { turns = []; wiz = null; sh.close(); redraw(); }
  };
}
