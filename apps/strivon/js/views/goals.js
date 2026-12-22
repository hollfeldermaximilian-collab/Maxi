// Ernährungsziele: von der KI festlegen lassen (geprüft gegen feste Grenzen) oder als offene Formel berechnen –
// getrennt für Trainings- und Ruhetage, inkl. Wasser. Der Mensch bestätigt immer, bevor etwas gespeichert wird.
import { icon, esc, openSheet, toast } from '../ui.js';
import { store } from '../store.js';
import { prefs, setPrefs, profile } from '../app.js';
import { parseNum } from '../core/util.js';
import { fmtNum } from '../core/units.js';
import { goalEstimate, guardGoals, NUTRI_GOALS } from '../core/body.js';
import { askClaudeJSON } from '../platform.js';
import { aiAvailable, aiErrorText } from './common.js';
import { goalInputs, bodySheet } from './bodysheet.js';
import { nutriGoalFor, goalLabel, ALLERGENS, splitAllergies, allergiesText } from '../core/ziele.js';

const KEYS = [['kcal', 'Energie', 'kcal'], ['protein', 'Protein', 'g'], ['carbs', 'Kohlenhydrate', 'g'], ['fat', 'Fett', 'g'], ['water_ml', 'Wasser', 'ml']];
const LIM = { kcal: [800, 8000], protein: [10, 500], carbs: [0, 1200], fat: [10, 400], water_ml: [500, 8000] };
export const SAFETY = 'Richtwerte, keine Diät- oder medizinische Beratung. Bei Schwangerschaft, Stillzeit, Erkrankungen (z. B. Diabetes, Nierenerkrankung), Essstörung oder Medikamenten bitte nur zusammen mit Ärztin/Arzt bzw. Ernährungsfachkraft. Unter 18 Jahren schlägt STRIVON keine Kalorienziele vor.';

function baseLine(inp) {
  const parts = [];
  if (inp.weight) parts.push(`${fmtNum(inp.weight, 1)} kg`);
  if (inp.height) parts.push(`${inp.height} cm`);
  if (inp.age) parts.push(`${inp.age} J.`);
  if (inp.bodyFat != null) parts.push(`${fmtNum(inp.bodyFat, 1)} % Körperfett`);
  if (inp.muscle != null) parts.push(`${fmtNum(inp.muscle, 1)} kg Muskeln`);
  parts.push(`${inp.trainingDays} Trainingstage/Woche`);
  if (inp.avgSteps) parts.push(`Ø ${fmtNum(inp.avgSteps, 0)} Schritte`);
  return parts.join(' · ');
}

const macroLine = g => `${fmtNum(g.protein, 0)} g Protein · ${fmtNum(g.carbs, 0)} g KH · ${fmtNum(g.fat, 0)} g Fett · ${fmtNum((g.water_ml || 0) / 1000, 1)} l Wasser`;

async function aiGoals(inp, est, goal, moderate = false) {
  const np = store.meta('nutritionPrefs', {});
  const data = {
    gewicht_kg: inp.weight, groesse_cm: inp.height, alter: inp.age, geschlecht: inp.sex || 'keine Angabe',
    koerperfett_pct: inp.bodyFat, muskelmasse_kg: inp.muscle, trainingstage_pro_woche: inp.trainingDays,
    schritte_schnitt: inp.avgSteps, gewichtstrend_kg_pro_woche: inp.perWeek, ziel: NUTRI_GOALS[goal], ernaehrungsweise: np.diet || 'omni',
    trainingsziele: goalLabel(profile() || {}) || null
  };
  const prompt = `Du legst in einer Fitness-App tägliche Ernährungsziele fest (keine medizinische Beratung, keine Diagnose). Getrennt für Trainingstage und Ruhetage.
Daten der Person (null = unbekannt): ${JSON.stringify(data)}
Formel-Richtwert zum Vergleich (Grundumsatz ${est.bmr} kcal, ${est.method}): Trainingstag ${JSON.stringify(est.training)}, Ruhetag ${JSON.stringify(est.rest)}.
Regeln: nie unter dem Grundumsatz und nie unter 1200 kcal; Defizit höchstens 20 %${moderate ? ' (hier moderat, etwa 10 %, weil die Person zugleich Muskeln aufbauen bzw. stärker werden will)' : ''}, Überschuss höchstens 15 %; Protein 1,6–2,2 g je kg (bei hohem Körperfett bezogen auf die fettfreie Masse); Fett mindestens 0,8 g je kg; Rest Kohlenhydrate (an Trainingstagen mehr); Wasser 30–45 ml je kg, an Trainingstagen mehr. Passe den Richtwert begründet an (z. B. Gewichtstrend, Muskelmasse, Ziel), erfinde keine Daten.
Antworte NUR mit JSON: {"training":{"kcal":number,"protein":number,"carbs":number,"fat":number,"water_ml":number},"rest":{"kcal":number,"protein":number,"carbs":number,"fat":number,"water_ml":number},"explanation":string (2–4 Sätze, deutsch, du-Form, warum diese Werte),"tips":[string] (höchstens 3 kurze, praktische Tipps),"warnings":[string]}`;
  const r = await askClaudeJSON(prompt, { cache: false });
  const tr = guardGoals(r?.training, { weight: inp.weight, bmrKcal: est.bmr });
  const re = guardGoals(r?.rest, { weight: inp.weight, bmrKcal: est.bmr });
  if (!tr || !re) throw { code: 'parse', message: 'Die KI-Antwort war unvollständig.' };
  const fill = (g, f) => { for (const k of Object.keys(g)) if (g[k] == null) g[k] = f[k]; return g; };
  const str = v => typeof v === 'string' ? v.slice(0, 400) : '';
  return {
    source: 'ai', goal, training: fill(tr.goals, est.training), rest: fill(re.goals, est.rest),
    explain: str(r.explanation), tips: (Array.isArray(r.tips) ? r.tips : []).map(str).filter(Boolean).slice(0, 3),
    notes: [...(Array.isArray(r.warnings) ? r.warnings : []).map(str).filter(Boolean).slice(0, 3), ...tr.notes, ...re.notes, ...est.notes]
  };
}

export function goalsSheet() {
  const g = store.meta('nutritionGoals', {}) || {};
  const gr = store.meta('nutritionGoalsRest', null);
  const gm = store.meta('nutritionGoalsMeta', {}) || {};
  const np = store.meta('nutritionPrefs', {});
  const p = prefs();
  // Trainingsziele → Ernährungsziel vorgewählt (änderbar): Abnehmen → Fett verlieren (moderat, wenn zugleich Muskelaufbau/Kraft)
  const ng = nutriGoalFor(profile() || {});
  let goal = gm.goal || ng.goal;
  const moderate = () => goal === 'lose' && ng.moderate;
  const al = splitAllergies(np.allergies, np.allergyTags);
  let tags = al.tags;
  let result = null;
  const ai = aiAvailable();
  const fields = (pre, src) => `<div class="grid2">${KEYS.map(([k, l, u]) => `<label class="field"><span>${l} (${u})</span><input class="input" name="${pre}${k}" inputmode="numeric" value="${src?.[k] ?? (k === 'water_ml' && pre === 't_' ? (p.waterGoal || '') : '')}" placeholder="kein Ziel"></label>`).join('')}</div>`;
  const sh = openSheet(`<div class="stack">
    <div class="card tight goal-ai">
      <h3>${icon('spark')}Ziele festlegen lassen</h3>
      <p class="small muted" id="g-base" style="margin-top:4px"></p>
      <button class="btn small ghost" data-g="body" style="margin-top:4px">${icon('edit')}Körperwerte ändern</button>
      <div class="field" style="margin-top:8px"><span>Dein Ziel</span><div class="seg" role="radiogroup" id="g-goal">${Object.entries(NUTRI_GOALS).map(([k, l]) => `<button type="button" data-goal="${k}" aria-pressed="${goal === k}">${l}</button>`).join('')}</div></div>
      <div class="row" style="margin-top:10px">${ai ? `<button type="button" class="btn primary grow" data-g="ai">${icon('spark')}Mit KI festlegen</button>` : ''}<button type="button" class="btn grow${ai ? '' : ' primary'}" data-g="calc">${icon('list')}Richtwert berechnen</button></div>
      <p class="tiny" style="margin-top:6px">${ai ? 'KI: Claude schlägt Werte aus deinen Daten vor; STRIVON prüft sie gegen feste Grenzen. Richtwert: offene Formel ohne KI.' : 'KI ist hier gerade nicht verfügbar. Der Richtwert nutzt eine offene Formel (Grundumsatz × Aktivität), ganz ohne KI.'}</p>
      <div id="g-out" aria-live="polite"></div>
    </div>
    <form class="stack" id="g-form">
      <h3 id="g-th">${gr ? 'Trainingstage' : 'Tagesziele'}</h3>
      ${fields('t_', g)}
      <label class="switch"><span><b>Eigene Ziele für Ruhetage</b><br><span class="tiny">Trainingstag = Training laut Plan, erledigte Einheit oder erfasste Aktivität.</span></span><input type="checkbox" name="restOn" ${gr ? 'checked' : ''}></label>
      <div id="g-rest" ${gr ? '' : 'hidden'}><h3>Ruhetage</h3>${fields('r_', gr)}</div>
      <label class="switch"><span>Kalorien anzeigen</span><input type="checkbox" name="se" ${p.showEnergy ? 'checked' : ''}></label>
      <label class="switch"><span><b>Verbrannte Kalorien anrechnen</b><br><span class="tiny">Ziel + Bewegung = dein Budget für den Tag (aktive Energie oder Trainings mit Verbrauch – nie doppelt).</span></span><input type="checkbox" name="bc" ${p.burnCredit !== false ? 'checked' : ''}></label>
      <label class="switch"><span>Makros anzeigen</span><input type="checkbox" name="sm" ${p.showMacros ? 'checked' : ''}></label>
      <label class="switch"><span>Wasser-Tracker</span><input type="checkbox" name="sw" ${p.water ? 'checked' : ''}></label>
      <label class="switch"><span>Nahrungsergänzung abhaken</span><input type="checkbox" name="ss" ${p.supps !== false ? 'checked' : ''}></label>
      <label class="switch"><span><b>Aus Korrekturen lernen</b><br><span class="tiny">Foto-Analyse merkt sich bestätigte Portionen, Marken, Tellergröße, wiederkehrende Mahlzeiten und gewogene Abweichungen – nur als Hinweis, das Foto hat Vorrang. Aus = Gelerntes wird gelöscht.</span></span><input type="checkbox" name="ml" ${p.mealLearn ? 'checked' : ''}></label>
      <label class="field"><span>Ernährungsweise</span><select class="input" name="diet">${[['omni', 'Alles'], ['vegetarian', 'Vegetarisch'], ['vegan', 'Vegan']].map(([k, l]) => `<option value="${k}" ${np.diet === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <div class="field"><span>Unverträglichkeiten <span class="ob-multi">Mehrere möglich</span></span><div class="chips" id="g-all">${Object.entries(ALLERGENS).map(([k, a]) => `<button type="button" class="chip" data-all="${k}" aria-pressed="${tags.includes(k)}">${esc(a.label)}</button>`).join('')}</div></div>
      <label class="field"><span>Weitere Stichwörter (kommagetrennt)</span><input class="input" name="all" value="${esc(al.custom.join(', '))}" placeholder="z. B. Kiwi, Koriander"></label>
      <p class="tiny">Stichwörter werden nur mit Lebensmittelnamen abgeglichen. Das ersetzt keine Prüfung der Zutatenliste.</p>
      ${gm.source ? `<p class="tiny">Aktuelle Ziele: ${gm.source === 'ai' ? 'KI-Vorschlag' : gm.source === 'formula' ? 'Formel-Richtwert' : 'selbst eingetragen'}${gm.goal ? ` · ${esc(NUTRI_GOALS[gm.goal] || '')}` : ''}${gm.at ? ` · ${esc(new Date(gm.at).toLocaleDateString('de-DE'))}` : ''}</p>` : ''}
      <button class="btn primary">Speichern</button>
      <p class="tiny">${esc(SAFETY)}</p>
    </form></div>`, { title: 'Ziele & Anzeige' });
  const $ = q => sh.el.querySelector(q);
  const form = $('#g-form');
  const showBase = () => { $('#g-base').textContent = `Basis: ${baseLine(goalInputs())}`; };
  showBase();
  form.restOn.onchange = () => { $('#g-rest').hidden = !form.restOn.checked; $('#g-th').textContent = form.restOn.checked ? 'Trainingstage' : 'Tagesziele'; };

  const save = (source) => {
    const fd = new FormData(form);
    const read = pre => {
      const o = {};
      for (const [k, l] of KEYS) {
        const v = parseNum(fd.get(pre + k));
        if (v == null || v === 0) continue;
        if (v < LIM[k][0] || v > LIM[k][1]) { toast(`${l}: Wert außerhalb ${LIM[k][0]}–${LIM[k][1]} – bitte prüfen.`, { type: 'err' }); return null; }
        o[k] = Math.round(v);
      }
      return o;
    };
    const t = read('t_'); if (!t) return;
    const restOn = !!fd.get('restOn');
    const r = restOn ? read('r_') : null; if (restOn && !r) return;
    store.setMeta('nutritionGoals', t);
    store.setMeta('nutritionGoalsRest', restOn && r.kcal != null ? r : null);
    const changed = source || (JSON.stringify(t) !== JSON.stringify(g) ? 'manual' : gm.source || 'manual');
    store.setMeta('nutritionGoalsMeta', { ...gm, source: changed, goal, at: source || changed !== gm.source ? new Date().toISOString() : gm.at, explain: result && source ? result.explain || result.explainFormula || '' : gm.explain || '' });
    store.setMeta('nutritionPrefs', { diet: fd.get('diet') || 'omni', allergies: allergiesText(tags, String(fd.get('all') || '')), allergyTags: tags });
    setPrefs({ waterGoal: t.water_ml || p.waterGoal || 2000, showEnergy: !!fd.get('se'), burnCredit: !!fd.get('bc'), showMacros: !!fd.get('sm'), water: !!fd.get('sw'), supps: !!fd.get('ss'), mealLearn: !!fd.get('ml') });
    if (!fd.get('ml') && p.mealLearn) store.setMeta('mealMemory', null);
    sh.close(); toast(source ? 'Ziele übernommen.' : 'Gespeichert.', { type: 'ok' });
  };
  form.onsubmit = e => { e.preventDefault(); save(null); };

  const out = $('#g-out');
  const render = () => {
    if (!result) { out.innerHTML = ''; return; }
    if (result.error) { out.innerHTML = `<p class="note" style="margin-top:10px">${esc(result.error)}</p>`; return; }
    const card = (lbl, x) => `<div class="tile goal-tile"><span class="kicker">${lbl}</span><b class="tnum">${fmtNum(x.kcal, 0)} <small>kcal</small></b><span class="tiny">${esc(macroLine(x))}</span></div>`;
    out.innerHTML = `<div class="goal-res" style="margin-top:12px">
      <div class="grid2">${card('Trainingstag', result.training)}${card('Ruhetag', result.rest)}</div>
      ${result.explain ? `<p class="small" style="margin-top:8px">${esc(result.explain)}</p>` : ''}
      ${result.tips?.length ? `<ul class="small" style="margin-top:6px">${result.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      ${result.notes?.length ? `<ul class="tiny" style="margin-top:6px">${result.notes.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      <p class="tiny" style="margin-top:6px">${result.source === 'ai' ? `KI-Vorschlag (Claude), von STRIVON gegen feste Grenzen geprüft. Zum Vergleich Formel: ${esc(result.explainFormula)}` : `Formel ohne KI: ${esc(result.explainFormula)}`}</p>
      <div class="row" style="margin-top:8px"><button type="button" class="btn primary grow" data-g="apply">${icon('check')}Übernehmen</button><button type="button" class="btn ghost" data-g="fill">Nur eintragen</button></div></div>`;
  };
  const fillForm = () => {
    for (const [k] of KEYS) { form['t_' + k].value = result.training[k] ?? ''; form['r_' + k].value = result.rest[k] ?? ''; }
    form.restOn.checked = true; form.restOn.onchange();
  };
  const estimate = () => {
    const inp = goalInputs();
    const est = goalEstimate({ ...inp, goal, moderate: moderate() });
    if (!est.ok) { result = { error: est.reason }; render(); return null; }
    if (est.goal !== goal) { goal = est.goal; sh.el.querySelectorAll('[data-goal]').forEach(x => x.setAttribute('aria-pressed', x.dataset.goal === goal)); }
    return { inp, est };
  };
  sh.el.addEventListener('click', async e => {
    const ab = e.target.closest('[data-all]');
    if (ab) { const k = ab.dataset.all; tags = tags.includes(k) ? tags.filter(x => x !== k) : [...tags, k]; ab.setAttribute('aria-pressed', tags.includes(k)); return; }
    const gb = e.target.closest('[data-goal]');
    if (gb) { goal = gb.dataset.goal; sh.el.querySelectorAll('[data-goal]').forEach(x => x.setAttribute('aria-pressed', x === gb)); result = null; render(); return; }
    const b = e.target.closest('[data-g]'); if (!b) return;
    const act = b.dataset.g;
    if (act === 'body') { bodySheet(undefined, { onSaved: () => goalsSheet() }); return; }
    if (act === 'calc') {
      const r = estimate(); if (!r) return;
      result = { source: 'formula', goal, training: r.est.training, rest: r.est.rest, explainFormula: r.est.explain, notes: r.est.notes };
      render(); return;
    }
    if (act === 'ai') {
      const r = estimate(); if (!r) return;
      b.disabled = true; b.classList.add('loading');
      out.innerHTML = '<p class="small muted" style="margin-top:10px">Claude rechnet … (meist 5–20 s)</p>';
      try { result = { ...(await aiGoals(r.inp, r.est, goal, moderate())), explainFormula: r.est.explain }; }
      catch (err) { result = { error: aiErrorText(err) }; }
      b.disabled = false; b.classList.remove('loading');
      render(); return;
    }
    if (act === 'fill' && result?.training) { fillForm(); toast('Eingetragen – prüfen und speichern.', { type: 'ok' }); return; }
    if (act === 'apply' && result?.training) { fillForm(); save(result.source); }
  });
}
