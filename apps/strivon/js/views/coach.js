// KI-Coach (Kap. 34, 35, 36): Claude liefert strukturierte Vorschläge; Änderungen am Plan führt
// ausschließlich die deterministische Engine aus – mit Vorschau und Bestätigung.
import { icon, esc, openSheet, toast, confirmDialog } from '../ui.js';
import { store } from '../store.js';
import { app, V, vname, prefs, setPrefs, plan, savePlan, profile, doneSessions, plannedFor, activities, mod, regeneratePlan, schedule, setSchedule } from '../app.js';
import { localDate, addDays, WEEKDAYS_LONG, weekdayMon0, uid } from '../core/util.js';
import { shortenDay, substitutes, estimateDay, GOALS, LEVELS, EQUIPMENT_NAMES } from '../core/plan.js';
import { sessionSummary } from '../core/stats.js';
import { totals } from '../core/nutrition.js';
import { cap, standalone } from '../platform.js';
import { pageHead, delegate, aiErrorText, MUSCLE_NAMES } from './common.js';
import { go } from '../main.js';
import { loadingBar } from '../loader.js';
import { stylePrompt, COACH_STYLES, normStyle } from '../core/weekly.js';

const COACH_VERSION = 'coach-1.0';
const QUICK = ['Wie trainiere ich am effektivsten Brust?', 'Erstelle mir einen Plan mit Fokus Rücken und Schultern.', 'Ich trainiere Mo, Mi, Fr um 18 Uhr.', 'Ich habe heute nur 20 Minuten.', 'Ein Gerät ist besetzt – Alternative für die erste Übung?', 'Warum ist mein Plan so aufgebaut?', 'Wann soll ich das Gewicht steigern?', 'Ich bin heute sehr müde. Was tun?', 'Verschiebe mein Training von heute auf morgen.'];
let turns = []; // nur für diese Sitzung im Speicher (nicht gespeichert)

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

const RULES = `Du bist der Trainings-Coach in der App STRIVON. Antworte auf Deutsch, knapp, freundlich, konkret.
Regeln:
- Keine Diagnosen, keine Medikamente, keine Diät- oder Gewichtsziele vorschreiben. Bei Brustschmerz, Atemnot, Ohnmacht, starkem/akutem Schmerz, Schwellung, Taubheit: Training abbrechen und ärztliche Hilfe empfehlen (Notfall: 112).
- Erfinde keine Daten. Nutze nur den Kontext unten; sage offen, wenn etwas fehlt.
- Du änderst den Plan NICHT selbst. Du kannst höchstens EINE Aktion vorschlagen; die App führt sie regelbasiert aus und zeigt eine Vorschau.
- Erlaubte Aktionen: shorten_day {day_id, minutes 10–180}, swap_exercise {day_id, variant_id (aus dem Plan, in geschweiften Klammern)}, skip_day {date YYYY-MM-DD}, move_day {date, to_date},
  create_plan {focus: [Muskel-IDs aus chest, back, shoulders, biceps, triceps, forearms, core, glutes, quads, hamstrings, calves], days: 1–7 optional, minutes: 15–180 optional, goal: strength|hypertrophy|endurance|general|hybrid optional} – wenn die Person einen neuen Plan, einen Schwerpunkt oder „wie trainiere ich am besten X?“ fragt: erkläre kurz die Grundsätze (Übungsauswahl, Wiederholungen, Sätze pro Woche, Progression) und schlage create_plan mit passendem focus vor,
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
    const np = { ...pr, focus: focus.length ? focus : (pr.focus || []) };
    if (Number(a.days) >= 1 && Number(a.days) <= 7) np.days = Math.round(Number(a.days));
    if (Number(a.minutes) >= 15 && Number(a.minutes) <= 180) np.minutes = Math.round(Number(a.minutes));
    if (GOALS[a.goal]) np.goal = a.goal;
    let gen; try { gen = regeneratePlan(np); } catch (e) { return { title: 'Plan nicht möglich', html: `<p class="small">${esc(e.message || 'Mit diesen Angaben lässt sich kein Plan erzeugen.')}</p>`, buttons: [] }; }
    const fl = focus.map(f => MUSCLE_NAMES[f] || f).join(', ');
    return { title: `Neuer Plan${fl ? ` · Schwerpunkt ${fl}` : ''}`, html: `<p class="small muted">${np.days} Tage/Woche · ca. ${np.minutes} min · ${esc(GOALS[np.goal] || '')} · deine Ausrüstung</p><div class="list" style="margin-top:4px">${gen.days.map(d => `<div class="li static" style="min-height:0;padding:6px 0"><span class="grow small"><b>${WEEKDAYS_LONG[d.weekday]}: ${esc(d.title)}</b> · ca. ${d.est_min} min<br><span class="muted">${d.exercises.slice(0, 6).map(pe => esc(vname(pe.variant_id))).join(', ')}${d.exercises.length > 6 ? ' …' : ''}</span></span></div>`).join('')}</div><p class="tiny">Erzeugt von der regelbasierten Plan-Engine; dein bisheriger Plan bleibt als Version erhalten.</p>`,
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
export function coach(el, param, { compact = false } = {}) {
  if (!mod('coach')) { el.innerHTML = `${pageHead('Coach')}<div class="empty">${icon('chat')}<p>Der Coach ist ausgeschaltet.</p><a class="btn" href="#einstellungen">In Einstellungen aktivieren</a></div>`; return; }
  let ctl = null, busy = false;
  const draw = () => {
    const p = prefs(); const cd = p.coachData || {};
    const mem = store.meta('coach', {}).memory || [];
    el.innerHTML = `${compact ? '' : pageHead('Coach', 'Fragen, Trainingsplan erstellen und anpassen – mit Vorschau', `<button class="btn icon ghost" data-act="settings" aria-label="Coach-Einstellungen">${icon('settings')}</button>`)}
      ${!cap.sample ? `<p class="note" style="margin-bottom:12px">${standalone() ? 'Der KI-Coach ist auf der Webseite noch nicht verfügbar (dafür fehlt noch ein KI-Dienst).' : 'Der KI-Coach nutzt Claude und ist nur verfügbar, wenn STRIVON angemeldet in Claude geöffnet ist.'} Regelbasierte Anpassungen findest du direkt im Plan (Weniger Zeit, Übung ersetzen, Verschieben).</p>` : ''}
      <div class="row" style="margin-bottom:10px;gap:6px"><span class="small muted">Coach sieht:</span>${[['training', 'Training'], ['nutrition', 'Ernährung'], ['health', 'Gesundheit']].map(([k, l]) => `<button class="chip" data-act="consent" data-k="${k}" aria-pressed="${k === 'training' ? cd.training !== false : !!cd[k]}">${l}</button>`).join('')}${mem.length && p.coachMemory ? `<span class="pill">${mem.length} gemerkt</span>` : ''}</div>
      ${compact ? '' : `<div class="row cx-coach-extras" style="margin-bottom:10px;gap:6px"><button class="chip" data-act="cstyle" aria-label="Coach-Stil ändern">${icon('settings', 'width="15" height="15"')}Stil: ${COACH_STYLES[normStyle(p.coachStyle)].name}</button><a class="chip" href="#technik">${icon('camera', 'width="15" height="15"')}Technik-Check</a><a class="chip" href="#wochenfazit">${icon('calendar', 'width="15" height="15"')}Wochenfazit</a></div>`}
      <div class="chatlog" id="log" aria-live="polite">${turns.length ? turns.map(msgHTML).join('') : `<div class="card"><p>Hallo! Ich kenne deinen Plan${cd.training !== false ? ' und deine letzten Einheiten' : ''}. Änderungen schlage ich nur vor – du bestätigst sie.</p></div>`}</div>
      <div class="chips" style="margin:12px 0" id="quick">${QUICK.map(q => `<button class="chip" data-act="q">${esc(q)}</button>`).join('')}</div>
      <form id="cf" class="row nowrap coach-form${compact ? ' in-sheet' : ''}">
        ${cap.dictation && p.voice ? `<button type="button" class="btn icon" data-act="mic" aria-label="Diktieren">${icon('mic')}</button>` : ''}
        <input class="input grow" id="ci" placeholder="Frag deinen Coach …" maxlength="1000" autocomplete="off" aria-label="Nachricht an den Coach" ${cap.sample ? '' : 'disabled'}>
        <button class="btn primary" id="cs" ${cap.sample ? '' : 'disabled'}>${busy ? 'Stopp' : 'Senden'}</button></form>
      <p class="tiny" style="margin-top:6px">Keine medizinische Beratung. Verlauf wird nicht gespeichert (nur diese Sitzung). ${COACH_VERSION}${compact ? ' · <a href="#coach">Vollansicht &amp; Einstellungen</a>' : ''}</p>`;
    // Ladebalken laufender/fehlgeschlagener Antworten in die neu gezeichneten Blasen hängen (Zustand bleibt)
    turns.forEach((m, i) => { if (m.bar) m.bar.mount(el.querySelector(`[data-ldb-slot="${i}"]`)); });
    el.querySelector('#log').lastElementChild?.scrollIntoView({ block: 'end' });
  };

  function msgHTML(m, i) {
    if (m.role === 'user') return `<div class="msg me">${esc(m.content)}</div>`;
    if (m.pending || (m.error && m.bar)) return `<div class="msg ai msg-load" data-ldb-slot="${i}"></div>`;
    if (m.error) return `<div class="msg ai"><span class="muted">${esc(m.error)}</span></div>`;
    const d = m.data || {};
    const prev = d.proposed_action ? actionPreview(d.proposed_action) : null;
    return `<div class="msg ai"><p>${esc(d.reply || m.content)}</p>${(d.warnings || []).map(w => `<p class="note warn" style="margin-top:6px">${esc(w)}</p>`).join('')}${prev ? `<div class="proposal" data-i="${i}" style="margin-top:8px"><b>${esc(prev.title)}</b>${prev.html}<div class="row" style="margin-top:6px">${prev.buttons.map(([k, l]) => `<button class="btn small ${k === 'save' || k === 'ok' ? 'primary' : ''}" data-act="apply" data-k="${esc(k)}" data-i="${i}">${esc(l)}</button>`).join('')}</div>${m.applied ? '<p class="tiny">✓ übernommen</p>' : ''}</div>` : ''}<details style="margin-top:6px"><summary class="tiny">Warum? · Sicherheit ${esc(d.confidence || '–')}</summary><p class="tiny">${esc(d.reasoning_summary || '')}</p><p class="tiny">Genutzt: ${esc((d.inputs_used || []).join(', ') || '–')} · Freigegeben: ${esc((m.used || []).join(', '))}</p></details>${d.memory_add && prefs().coachMemory && !m.memSaved ? `<div class="row" style="margin-top:6px"><span class="tiny grow">Merken: „${esc(d.memory_add)}“?</span><button class="btn small ghost" data-act="mem" data-i="${i}">Merken</button></div>` : ''}</div>`;
  }

  async function send(text) {
    if (!cap.sample || busy) return;
    text = text.trim(); if (!text) return;
    const ctx = context();
    turns.push({ role: 'user', content: text });
    // Antwortzeit ist nicht messbar: Balken kriecht Richtung 90 % und wird erst grün, wenn die Antwort da ist
    const pending = { role: 'assistant', pending: true, bar: loadingBar(null, { label: 'Coach antwortet …', expect: 9000, className: 'ldb-inmsg' }) };
    turns.push(pending);
    busy = true; draw();
    ctl = new AbortController();
    const hist = turns.filter(t => !t.pending && !t.error).slice(-12).map(t => ({ role: t.role, content: t.role === 'user' ? t.content : (t.data?.reply || t.content || '…') }));
    try {
      const data = await cap.sample.json([{ role: 'user', content: `${RULES}\n${stylePrompt(prefs().coachStyle)}\n\nKONTEXT (nur freigegebene Daten):\n${ctx.text}` }, ...hist], { cache: false, signal: ctl.signal });
      await pending.bar.done();
      Object.assign(pending, { pending: false, bar: null, data: data && typeof data === 'object' ? data : { reply: String(data) }, content: data?.reply || '', used: ctx.used });
    } catch (e) {
      const error = e?.code === 'cancelled' ? 'Abgebrochen.' : aiErrorText(e);
      pending.bar.fail(error); // Balken bleibt stehen und nennt den Grund
      Object.assign(pending, { pending: false, error });
    }
    busy = false; ctl = null; draw();
  }

  draw();
  el.addEventListener('submit', e => { if (e.target.id !== 'cf') return; e.preventDefault(); if (busy) { ctl?.abort(); return; } const i = el.querySelector('#ci'); const v = i.value; i.value = ''; send(v); });
  const off = delegate(el, {
    q: b => send(b.textContent),
    consent: b => { const k = b.dataset.k; const cd = { training: true, ...(prefs().coachData || {}) }; cd[k] = !(k === 'training' ? cd.training !== false : cd[k]); setPrefs({ coachData: cd }); draw(); },
    apply: async b => {
      const m = turns[Number(b.dataset.i)]; const prev = actionPreview(m.data.proposed_action); if (!prev) return;
      if (!compact && !await confirmDialog(`${prev.title} – übernehmen?`, { ok: 'Übernehmen' })) return;
      await prev.run(b.dataset.k); m.applied = true; draw();
    },
    mem: b => { const m = turns[Number(b.dataset.i)]; const c = store.meta('coach', {}); const memory = [...(c.memory || []), { id: uid('mem'), text: String(m.data.memory_add).slice(0, 200), at: new Date().toISOString() }].slice(-30); store.setMeta('coach', { ...c, memory }); m.memSaved = true; toast('Gemerkt. Verwalten unter Coach-Einstellungen.'); draw(); },
    settings: () => coachSettings(draw),
    cstyle: () => import('./coachx.js').then(m => m.styleSheet(draw)),
    mic: async b => {
      try { const d = cap.dictation; const i = el.querySelector('#ci'); d.onPartial(({ text }) => { i.value = text; }); d.onFinal(({ text }) => { i.value = text; d.stop(); }); await d.start(); b.classList.add('primary'); d.onState(({ state }) => { if (state !== 'listening') b.classList.remove('primary'); }); }
      catch { toast('Diktat nicht verfügbar.', { type: 'err' }); }
    }
  });
  return () => { off(); ctl?.abort(); };
}

function coachSettings(redraw) {
  const p = prefs(); const mem = store.meta('coach', {}).memory || [];
  const sh = openSheet(`<div class="stack">
    <label class="switch"><span>Coach-Gedächtnis<br><span class="tiny">Kurze Hinweise, die du bestätigst, fließen in künftige Antworten ein.</span></span><input type="checkbox" id="cm" ${p.coachMemory ? 'checked' : ''}></label>
    <div class="list">${mem.map(m => `<div class="li static"><span class="grow small">${esc(m.text)}</span><button class="btn icon small ghost" data-del="${esc(m.id)}" aria-label="Vergessen">${icon('trash')}</button></div>`).join('') || '<p class="small muted">Nichts gemerkt.</p>'}</div>
    ${mem.length ? '<button class="btn ghost" data-all style="color:var(--err)">Alles vergessen</button>' : ''}
    <button class="btn ghost" data-clear>Chatverlauf dieser Sitzung leeren</button>
    <p class="tiny">An Claude gesendet werden nur die oben freigegebenen Bereiche und nur bei einer Frage. Antworten nutzen dein eigenes Claude-Kontingent.</p>
    <div class="card tight"><b>WhatsApp-Coach</b> <span class="pill">kommt mit der Server-Version</span><p class="small muted" style="margin-top:4px">Geplant: täglich um 12:00 eine kurze Nachricht (Uhrzeit änderbar, abschaltbar), Fragen per WhatsApp und Pläne, die direkt in der App landen. Dafür braucht STRIVON einen eigenen Server mit WhatsApp-Business-Anbindung – ${standalone() ? 'das ist noch nicht eingerichtet' : 'in dieser Claude-Version ist das noch nicht möglich'}.</p></div></div>`, { title: 'Coach-Einstellungen' });
  sh.el.querySelector('#cm').onchange = e => setPrefs({ coachMemory: e.target.checked });
  sh.el.onclick = e => {
    const d = e.target.closest('[data-del]'); const c = store.meta('coach', {});
    if (d) { store.setMeta('coach', { ...c, memory: (c.memory || []).filter(m => m.id !== d.dataset.del) }); d.closest('.li').remove(); }
    if (e.target.closest('[data-all]')) { store.setMeta('coach', { ...c, memory: [] }); sh.close(); toast('Gedächtnis geleert.'); }
    if (e.target.closest('[data-clear]')) { turns = []; sh.close(); redraw(); }
  };
}
